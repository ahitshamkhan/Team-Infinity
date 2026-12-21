import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
import { getPrisma } from "../db/prisma";
import { mutate, type Tx } from "../db/mutation";
import { AppError } from "../errors/app-error";
import { checkRateLimit, RATE_LIMITS } from "../auth/rate-limit";
import { pageSchema, reasonSchema } from "../http";
import { audit, authority } from "./identity";
import { today } from "./finance";
import { loadFundTable } from "./funds";
import { adminUserIds, notify } from "./notifications";
import { extensionDateError, type ExtensionStatus } from "./notice-rules";

export const requestExtensionSchema = z
  .object({
    fund_id: z.uuid(),
    requested_date: z.iso.date(),
    reason: reasonSchema,
  })
  .strict();
export const decideExtensionSchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    note: z.string().trim().max(500).nullable().optional(),
    expected_version: z.number().int().positive().optional(),
  })
  .strict();
export const extensionQuerySchema = pageSchema
  .extend({
    status: z.enum(["pending", "approved", "rejected", "cancelled"]).optional(),
  })
  .strict();
export const myExtensionQuerySchema = pageSchema.strict();

const include = {
  member: { select: { name: true } },
  fund: { select: { name: true } },
} as const;
type Row = Prisma.ExtensionRequestGetPayload<{ include: typeof include }>;
export const extensionView = (r: Row) => ({
  id: r.id,
  member_id: r.memberId,
  member_name: r.member.name,
  user_id: r.userId,
  fund_id: r.fundId,
  fund_name: r.fund.name,
  requested_date: r.requestedDate.toISOString().slice(0, 10),
  reason: r.reason,
  status: r.status as ExtensionStatus,
  decided_by: r.decidedBy,
  decided_at: r.decidedAt?.toISOString() ?? null,
  decision_note: r.decisionNote,
  created_at: r.createdAt.toISOString(),
  version: r.version,
});
const auditView = (r: Row): Prisma.InputJsonObject => ({
  fund_id: r.fundId,
  member_id: r.memberId,
  requested_date: r.requestedDate.toISOString().slice(0, 10),
  status: r.status,
  decision_note: r.decisionNote,
  version: r.version,
});

async function throttle(userId: string) {
  const r = await checkRateLimit(RATE_LIMITS.extensionWrite.account, userId);
  if (!r.allowed) throw AppError.rateLimited(r.retryAfterSeconds);
}
const pending = () =>
  AppError.conflict(
    "EXTENSION_PENDING",
    "You already have a pending request for this fund.",
  );

export async function requestExtension(
  sessionId: string,
  input: z.infer<typeof requestExtensionSchema>,
  requestId: string,
) {
  await throttle((await authority(getPrisma(), sessionId, "member")).user.id);
  try {
    return await mutate(async (tx) => {
      const a = await authority(tx, sessionId, "member");
      const memberId = a.user.memberId;
      if (!memberId) throw AppError.forbidden();
      const table = await loadFundTable(tx);
      const fund = table.funds.find((f) => f.id === input.fund_id);
      if (!fund) throw AppError.notFound();
      const owed = table.people.find((p) => p.member_id === memberId)?.owed[
        fund.id
      ];
      if (!owed || new Prisma.Decimal(owed).lte(0))
        throw AppError.conflict(
          "NOTHING_OWED",
          "You do not owe anything in this fund.",
        );
      const problem = extensionDateError(
        input.requested_date,
        fund.due_at ? new Date(fund.due_at) : null,
        today(),
      );
      if (problem)
        throw AppError.validation(
          { requested_date: [problem] },
          "Validation failed.",
        );
      if (
        await tx.extensionRequest.findFirst({
          where: { memberId, fundId: fund.id, status: "pending" },
        })
      )
        throw pending();
      const row = await tx.extensionRequest.create({
        data: {
          id: randomUUID(),
          memberId,
          userId: a.user.id,
          fundId: fund.id,
          requestedDate: new Date(`${input.requested_date}T00:00:00Z`),
          reason: input.reason,
          status: "pending",
        },
        include,
      });
      await audit(
        tx,
        a.user,
        "extension.request",
        "extension_request",
        row.id,
        requestId,
        undefined,
        auditView(row),
        input.reason,
      );
      await notify(
        tx,
        (await adminUserIds(tx)).map((userId) => ({
          userId,
          type: "extension_request" as const,
          title: "Extension requested",
          body: `${a.user.name} asked to pay ${fund.name} by ${input.requested_date}.`,
          link: "/admin/extensions",
          dedupeKey: `ext-req:${row.id}:${userId}`,
        })),
      );
      return extensionView(row);
    });
  } catch (e) {
    // The partial unique index catches two requests racing past the check above.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      throw pending();
    throw e;
  }
}

export async function cancelExtension(
  sessionId: string,
  id: string,
  requestId: string,
) {
  await throttle((await authority(getPrisma(), sessionId, "member")).user.id);
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "member");
    const old = await tx.extensionRequest.findFirst({
      where: { id, userId: a.user.id },
      include,
    });
    if (!old) throw AppError.notFound();
    if (old.status !== "pending")
      throw AppError.conflict(
        "NOT_PENDING",
        "Only a pending request can be cancelled.",
      );
    const row = await tx.extensionRequest.update({
      where: { id },
      data: { status: "cancelled", version: { increment: 1 } },
      include,
    });
    await audit(
      tx,
      a.user,
      "extension.cancel",
      "extension_request",
      id,
      requestId,
      auditView(old),
      auditView(row),
    );
    return extensionView(row);
  });
}

async function page(
  where: Prisma.ExtensionRequestWhereInput,
  q: { page: number; page_size: number },
) {
  const [total, rows] = await getPrisma().$transaction(
    [
      getPrisma().extensionRequest.count({ where }),
      getPrisma().extensionRequest.findMany({
        where,
        include,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (q.page - 1) * q.page_size,
        take: q.page_size,
      }),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  return {
    items: rows.map(extensionView),
    total,
    page: q.page,
    page_size: q.page_size,
  };
}
export const listMyExtensions = (
  userId: string,
  q: z.infer<typeof myExtensionQuerySchema>,
) => page({ userId }, q);
export const listExtensions = (q: z.infer<typeof extensionQuerySchema>) =>
  page(q.status ? { status: q.status } : {}, q);

export async function decideExtension(
  sessionId: string,
  id: string,
  input: z.infer<typeof decideExtensionSchema>,
  requestId: string,
) {
  return mutate(async (tx: Tx) => {
    const a = await authority(tx, sessionId, "admin");
    const old = await tx.extensionRequest.findUnique({
      where: { id },
      include,
    });
    if (!old) throw AppError.notFound();
    if (
      input.expected_version !== undefined &&
      old.version !== input.expected_version
    )
      throw AppError.conflict(
        "STALE_VERSION",
        "Request changed. Please reload.",
      );
    if (old.status !== "pending")
      throw AppError.conflict(
        "NOT_PENDING",
        "This request is already decided.",
      );
    const row = await tx.extensionRequest.update({
      where: { id },
      data: {
        status: input.decision,
        decidedBy: a.user.id,
        decidedAt: new Date(),
        decisionNote: input.note || null,
        version: { increment: 1 },
      },
      include,
    });
    await audit(
      tx,
      a.user,
      "extension.decide",
      "extension_request",
      id,
      requestId,
      auditView(old),
      auditView(row),
      input.note || undefined,
    );
    await notify(tx, [
      {
        userId: row.userId,
        type: "extension_decision",
        title: `Extension ${input.decision}`,
        body: `Your request for ${row.fund.name} until ${row.requestedDate
          .toISOString()
          .slice(
            0,
            10,
          )} was ${input.decision}.${input.note ? ` ${input.note}` : ""}`,
        link: "/overview",
        dedupeKey: `ext-dec:${row.id}`,
      },
    ]);
    return extensionView(row);
  });
}
