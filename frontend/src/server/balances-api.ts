import "server-only";
import { NextResponse } from "next/server";
import { type Context, authorized, json, pageSchema, uuid } from "./http";
import { getPrisma } from "./db/prisma";
import type { Tx } from "./db/mutation";
import { allBalances, balancesCsv, myBalance } from "./services/balances";
import { expenseMoneyView } from "./services/expense-money";

/** One consistent snapshot for every figure in a response. */
const snapshot = <T>(work: (tx: Tx) => Promise<T>) =>
  getPrisma().$transaction(work, {
    isolationLevel: "RepeatableRead",
    maxWait: 10000,
    timeout: 15000,
  });

/** Member balance routes. Returns null when the path is not one of them. */
export async function balancesApi(c: Context, path: string) {
  if (c.request.method !== "GET") return null;
  if (path === "me/balance") {
    const a = await authorized(c, "member");
    // The member is taken from the session; no member id is accepted.
    const p = pageSchema
      .strict()
      .parse(Object.fromEntries(c.request.nextUrl.searchParams));
    return json(
      await snapshot((tx) =>
        myBalance(tx, a.user.memberId, p.page, p.page_size),
      ),
    );
  }
  if (path === "admin/balances") {
    await authorized(c, "admin");
    return json(await snapshot(allBalances));
  }
  if (path === "admin/balances/export.csv") {
    await authorized(c, "admin");
    return new NextResponse(balancesCsv(await snapshot(allBalances)), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="member-balances.csv"',
        "Cache-Control": "no-store",
      },
    });
  }
  const split = /^admin\/expenses\/([^/]+)\/split$/.exec(path);
  if (split) {
    await authorized(c, "admin");
    const id = uuid.parse(split[1]);
    return json(await snapshot((tx) => expenseMoneyView(tx, id)));
  }
  return null;
}
