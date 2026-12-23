import "server-only";
import { type Context, authorized, body, json, uuid } from "./http";
import { getPrisma } from "./db/prisma";
import type { Tx } from "./db/mutation";
import { afterResponse } from "./services/account-mail";
import { announceDecision, announceWaiting } from "./services/group-mail";
import {
  approvalsQuerySchema,
  approvalsView,
  cancelRecord,
  cancelRecordSchema,
  createRecord,
  createRecordSchema,
  decideRecord,
  decideRecordSchema,
  editRecord,
  editRecordSchema,
  groupRecordsView,
  groupRecordView,
  voidRecord,
  voidRecordSchema,
  type RecordEvent,
} from "./services/group-records";

const snapshot = <T>(work: (tx: Tx) => Promise<T>) =>
  getPrisma().$transaction(work, {
    isolationLevel: "RepeatableRead",
    maxWait: 10000,
    timeout: 15000,
  });
/** Mail and notification after the change committed; never affects the response. */
function announce(event: RecordEvent | null) {
  if (event)
    afterResponse(() =>
      event.status === "pending"
        ? announceWaiting(event)
        : announceDecision(event),
    );
}

/** Private group record routes. Returns null when the path is not one of them. */
export async function groupRecordsApi(c: Context, path: string) {
  const method = c.request.method;
  const list = /^groups\/([^/]+)\/records$/.exec(path);
  const one = /^group-records\/([^/]+)$/.exec(path);
  const action = /^group-records\/([^/]+)\/(cancel|decide|void)$/.exec(path);
  if (!list && !one && !action && path !== "group-approvals") return null;
  const a = await authorized(c, "member");
  if (method === "GET") {
    if (list) {
      const id = uuid.parse(list[1]);
      return json(await snapshot((tx) => groupRecordsView(tx, a, id)));
    }
    if (one) {
      const id = uuid.parse(one[1]);
      return json(await snapshot((tx) => groupRecordView(tx, a, id)));
    }
    if (path === "group-approvals") {
      const q = approvalsQuerySchema.parse(
        Object.fromEntries(c.request.nextUrl.searchParams),
      );
      return json(await snapshot((tx) => approvalsView(tx, a, q)));
    }
    return null;
  }
  if (method === "POST" && list) {
    const result = await createRecord(
      a.session.id,
      uuid.parse(list[1]),
      uuid.parse(c.request.headers.get("idempotency-key")),
      await body(c, createRecordSchema),
      c.requestId,
    );
    announce(result.event);
    return json(result.view, 201);
  }
  if (method === "PATCH" && one) {
    const result = await editRecord(
      a.session.id,
      uuid.parse(one[1]),
      await body(c, editRecordSchema),
      c.requestId,
    );
    announce(result.event);
    return json(result.view);
  }
  if (method === "POST" && action) {
    const id = uuid.parse(action[1]);
    const session = a.session.id;
    const result =
      action[2] === "cancel"
        ? await cancelRecord(
            session,
            id,
            await body(c, cancelRecordSchema),
            c.requestId,
          )
        : action[2] === "decide"
          ? await decideRecord(
              session,
              id,
              await body(c, decideRecordSchema),
              c.requestId,
            )
          : await voidRecord(
              session,
              id,
              await body(c, voidRecordSchema),
              c.requestId,
            );
    announce(result.event);
    return json(result.view);
  }
  return null;
}
