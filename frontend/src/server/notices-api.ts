import "server-only";
import { type Context, authorized, body, json, uuid } from "./http";
import {
  createNotice,
  createNoticeSchema,
  listNotices,
  noticeQuerySchema,
  updateNotice,
  updateNoticeSchema,
} from "./services/notices";
import {
  listNotifications,
  markAllRead,
  markRead,
  notificationQuerySchema,
  unreadCount,
} from "./services/notifications";
import {
  cancelExtension,
  decideExtension,
  decideExtensionSchema,
  extensionQuerySchema,
  listExtensions,
  listMyExtensions,
  myExtensionQuerySchema,
  requestExtension,
  requestExtensionSchema,
} from "./services/extensions";
import {
  feedbackQuerySchema,
  hideFeedback,
  listFeedback,
  listMyFeedback,
  myFeedbackQuerySchema,
  sendFeedback,
  sendFeedbackSchema,
  updateFeedback,
  updateFeedbackSchema,
} from "./services/feedback";
import { emptySchema } from "./http";
import { assertCronAuthorized, runReminders } from "./services/reminders";

const query = (c: Context) =>
  Object.fromEntries(c.request.nextUrl.searchParams);
const idAt = (path: string, i: number) => uuid.parse(path.split("/")[i]);

/** Notices, notifications, extension and feedback routes. Returns null when the path is not one of them. */
export async function noticesApi(c: Context, path: string) {
  const method = c.request.method;
  if (method === "GET") {
    if (path === "cron/reminders") {
      assertCronAuthorized(c.request.headers.get("authorization"));
      return json(await runReminders());
    }
    if (path === "notices") {
      const a = await authorized(c, "member");
      return json(
        await listNotices(a.session.id, noticeQuerySchema.parse(query(c)), a),
      );
    }
    if (path === "me/notifications") {
      const a = await authorized(c, "member");
      return json(
        await listNotifications(
          a.user.id,
          notificationQuerySchema.parse(query(c)),
        ),
      );
    }
    if (path === "me/notifications/count") {
      const a = await authorized(c, "member");
      return json(await unreadCount(a.user.id));
    }
    if (path === "me/extensions") {
      const a = await authorized(c, "member");
      return json(
        await listMyExtensions(
          a.user.id,
          myExtensionQuerySchema.parse(query(c)),
        ),
      );
    }
    if (path === "admin/extensions") {
      await authorized(c, "admin");
      return json(await listExtensions(extensionQuerySchema.parse(query(c))));
    }
    if (path === "me/feedback") {
      const a = await authorized(c, "member");
      return json(
        await listMyFeedback(a.user.id, myFeedbackQuerySchema.parse(query(c))),
      );
    }
    if (path === "admin/feedback") {
      await authorized(c, "admin");
      return json(await listFeedback(feedbackQuerySchema.parse(query(c))));
    }
    return null;
  }
  if (method === "POST") {
    if (path === "admin/notices") {
      const a = await authorized(c, "admin");
      const input = await body(c, createNoticeSchema);
      return json(await createNotice(a.session.id, input, c.requestId), 201);
    }
    if (path === "me/notifications/read-all") {
      const a = await authorized(c, "member");
      await body(c, emptySchema);
      return json(await markAllRead(a.session.id));
    }
    if (/^me\/notifications\/[^/]+\/read$/.test(path)) {
      const a = await authorized(c, "member");
      await body(c, emptySchema);
      return json(await markRead(a.session.id, idAt(path, 2)));
    }
    if (path === "me/extensions") {
      const a = await authorized(c, "member");
      const input = await body(c, requestExtensionSchema);
      return json(
        await requestExtension(a.session.id, input, c.requestId),
        201,
      );
    }
    if (/^me\/extensions\/[^/]+\/cancel$/.test(path)) {
      const a = await authorized(c, "member");
      await body(c, emptySchema);
      return json(
        await cancelExtension(a.session.id, idAt(path, 2), c.requestId),
      );
    }
    if (/^admin\/extensions\/[^/]+\/decide$/.test(path)) {
      const a = await authorized(c, "admin");
      const input = await body(c, decideExtensionSchema);
      return json(
        await decideExtension(a.session.id, idAt(path, 2), input, c.requestId),
      );
    }
    if (path === "me/feedback") {
      const a = await authorized(c, "member");
      const input = await body(c, sendFeedbackSchema);
      return json(await sendFeedback(a.session.id, input, c.requestId), 201);
    }
    if (/^me\/feedback\/[^/]+\/hide$/.test(path)) {
      const a = await authorized(c, "member");
      await body(c, emptySchema);
      return json(await hideFeedback(a.session.id, idAt(path, 2), c.requestId));
    }
    if (/^admin\/feedback\/[^/]+\/update$/.test(path)) {
      const a = await authorized(c, "admin");
      const input = await body(c, updateFeedbackSchema);
      return json(
        await updateFeedback(a.session.id, idAt(path, 2), input, c.requestId),
      );
    }
    return null;
  }
  if (method === "PATCH" && /^admin\/notices\/[^/]+$/.test(path)) {
    const a = await authorized(c, "admin");
    const id = idAt(path, 2);
    const input = await body(c, updateNoticeSchema);
    return json(await updateNotice(a.session.id, id, input, c.requestId));
  }
  return null;
}
