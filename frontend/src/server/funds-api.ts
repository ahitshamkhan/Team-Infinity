import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { type Context, authorized, body, json, uuid } from "./http";
import { getPrisma } from "./db/prisma";
import { AppError } from "./errors/app-error";
import { authority } from "./services/identity";
import type { Tx } from "./db/mutation";
import {
  createFundSchema,
  createFund,
  updateFund,
  fundDetail,
  fundMembersSchema,
  loadFundTable,
  memberDues,
  replaceFundMembers,
  updateFundSchema,
} from "./services/funds";
import { peopleCsv, summaryCsv } from "./services/fund-math";

const READ = /^(funds|funds\/people|funds\/export\.csv|funds\/[^/]+|me\/dues)$/;
type Authority = Awaited<ReturnType<typeof authority>>;
async function snapshot<T>(
  sessionId: string,
  work: (tx: Tx, a: Authority) => Promise<T>,
) {
  return getPrisma().$transaction(
    async (tx) => work(tx, await authority(tx, sessionId, "member")),
    { isolationLevel: "RepeatableRead" },
  );
}

/** Funds and dues routes. Returns null when the path is not one of them. */
export async function fundsApi(c: Context, path: string) {
  const method = c.request.method;
  if (method === "POST" && path === "admin/funds") {
    const a = await authorized(c, "admin");
    const input = await body(c, createFundSchema);
    return json(await createFund(a.session.id, input, c.requestId), 201);
  }
  if (method === "PATCH" && /^admin\/funds\/[^/]+$/.test(path)) {
    const a = await authorized(c, "admin");
    const id = uuid.parse(path.split("/")[2]);
    const input = await body(c, updateFundSchema);
    return json(await updateFund(a.session.id, id, input, c.requestId));
  }
  if (method === "PUT" && /^admin\/funds\/[^/]+\/members$/.test(path)) {
    const a = await authorized(c, "admin");
    const id = uuid.parse(path.split("/")[2]);
    const input = await body(c, fundMembersSchema);
    return json(await replaceFundMembers(a.session.id, id, input, c.requestId));
  }
  if (method !== "GET" || !READ.test(path)) return null;
  const a = await authorized(c, "member");
  if (path === "funds/export.csv") {
    const p = z
      .object({ table: z.enum(["summary", "people"]) })
      .strict()
      .parse(Object.fromEntries(c.request.nextUrl.searchParams));
    const t = await snapshot(a.session.id, (tx) => loadFundTable(tx));
    return new NextResponse(
      p.table === "summary" ? summaryCsv(t) : peopleCsv(t),
      {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="funds-${p.table}.csv"`,
          "Cache-Control": "no-store",
        },
      },
    );
  }
  const result = await snapshot(a.session.id, async (tx, auth) => {
    if (path === "me/dues") return memberDues(tx, auth.user.memberId);
    if (path === "funds/people") {
      const t = await loadFundTable(tx);
      return {
        funds: t.funds.map((f) => ({ id: f.id, name: f.name })),
        people: t.people,
      };
    }
    if (path === "funds") {
      const t = await loadFundTable(tx);
      return {
        funds: t.funds,
        totals: t.totals,
        outside_summary: t.outside_summary,
      };
    }
    return fundDetail(tx, uuid.parse(path.split("/")[1]));
  });
  if (!result) throw AppError.notFound();
  return json(result);
}
