import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  type Context,
  body,
  json,
  noContent,
  authorized,
  clearAuth,
  csrfResponse,
  sessionResponse,
  emailSchema,
  passwordSchema,
  nameSchema,
  reasonSchema,
  versionSchema,
  uuid,
  emptySchema,
} from "./http";
import * as identity from "./services/identity";
import { challengeResult, resendChallenge } from "./services/otp";
import { flowCookie } from "./auth/cookies";
import { mutate } from "./db/mutation";

/** Approve links an existing roster member or creates one in a group: exactly one. */
export const approveSchema = z
  .object({
    member_id: uuid.optional(),
    group_id: uuid.optional(),
    expected_version: versionSchema,
  })
  .strict()
  .refine(
    (v) => (v.member_id === undefined) !== (v.group_id === undefined),
    "Provide exactly one of member_id or group_id.",
  );
function challenge(flow: string) {
  const response = json(challengeResult, 202);
  response.cookies.set(flowCookie(flow));
  return response;
}
function matchesIfNoneMatch(header: string | null, etag: string): boolean {
  if (!header) return false;
  const trimmed = header.trim();
  if (trimmed === "*") return true;
  return trimmed
    .split(",")
    .map((part) => part.trim().replace(/^W\//, ""))
    .includes(etag);
}
export async function authApi(c: Context, path: string) {
  const method = c.request.method;
  if (method === "GET" && path === "auth/csrf") return csrfResponse(c);
  if (method === "GET" && path === "auth/me")
    return json(identity.selfView(await authorized(c, "self")));
  if (method === "GET") {
    const avatarMatch = /^avatars\/([^/]+)$/.exec(path);
    if (avatarMatch) {
      await authorized(c, "member");
      const userId = uuid.parse(avatarMatch[1]);
      const avatar = await identity.getAvatar(userId);
      const etag = `"v${avatar.version}"`;
      const headers = {
        "Content-Type": avatar.mime,
        "Cache-Control": "private, max-age=300",
        ETag: etag,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
        "Content-Disposition": "inline",
      };
      if (matchesIfNoneMatch(c.request.headers.get("if-none-match"), etag)) {
        return new NextResponse(null, { status: 304, headers });
      }
      return new NextResponse(new Uint8Array(avatar.bytes), {
        status: 200,
        headers,
      });
    }
  }
  if (method === "PUT" && path === "me/avatar") {
    const a = await authorized(c, "member");
    const input = await body(
      c,
      z
        .object({
          image: z.string().min(1).max(450_000),
          mime: z.enum(identity.ALLOWED_AVATAR_MIMES),
        })
        .strict(),
    );
    return json(
      await identity.upsertAvatar(a.session.id, input, c.ip, c.requestId),
    );
  }
  if (method === "DELETE" && path === "me/avatar") {
    const a = await authorized(c, "member");
    await identity.deleteAvatar(a.session.id, c.ip, c.requestId);
    return noContent();
  }
  if (method === "POST") {
    switch (path) {
      case "auth/register":
        return challenge(
          await identity.register(
            await body(
              c,
              z
                .object({
                  name: nameSchema,
                  email: emailSchema,
                  password: passwordSchema,
                })
                .strict(),
            ),
            c.ip,
          ),
        );
      case "auth/login": {
        const result = await identity.login(
          await body(
            c,
            z.object({ email: emailSchema, password: passwordSchema }).strict(),
          ),
          c.ip,
          c.sessionId,
        );
        if ("flow" in result) return challenge(result.flow);
        if (result.session) return sessionResponse(result.session);
        break;
      }
      case "auth/otp/verify": {
        const input = await body(
          c,
          z.object({ code: z.string().regex(/^\d{6}$/) }).strict(),
        );
        return sessionResponse(
          await identity.verifyOtp(
            c.flow,
            input.code,
            c.ip,
            c.requestId,
            c.sessionId,
          ),
        );
      }
      case "auth/otp/resend":
        await body(c, emptySchema);
        return challenge(await resendChallenge(c.flow, c.ip));
      case "auth/password/recovery":
        return challenge(
          await identity.recover(
            (await body(c, z.object({ email: emailSchema }).strict())).email,
            c.ip,
          ),
        );
      case "auth/password/reset": {
        const input = await body(
          c,
          z
            .object({
              code: z.string().regex(/^\d{6}$/),
              new_password: passwordSchema,
            })
            .strict(),
        );
        await identity.resetPassword(
          c.flow,
          input.code,
          input.new_password,
          c.ip,
          c.requestId,
        );
        return clearAuth(noContent());
      }
      case "auth/password/change": {
        const a = await authorized(c, "member");
        const input = await body(
          c,
          z
            .object({
              current_password: passwordSchema,
              new_password: passwordSchema,
            })
            .strict(),
        );
        await identity.changePassword(
          a.session.id,
          input.current_password,
          input.new_password,
          c.ip,
          c.requestId,
        );
        return clearAuth(noContent());
      }
      case "auth/logout":
      case "auth/logout-all": {
        await body(c, emptySchema);
        const a = await authorized(
          c,
          path === "auth/logout" ? "self" : "member",
        );
        await mutate(async (tx) => {
          await identity.authority(
            tx,
            a.session.id,
            path === "auth/logout" ? "self" : "member",
          );
          await tx.session.updateMany({
            where:
              path === "auth/logout"
                ? { id: a.session.id }
                : { userId: a.user.id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        });
        return clearAuth(noContent());
      }
    }
    const match =
      /^admin\/(registrations|users)\/([^/]+)\/(approve|reject|suspend|restore)$/.exec(
        path,
      );
    if (
      match &&
      ((match[1] === "registrations" &&
        ["approve", "reject"].includes(match[3])) ||
        (match[1] === "users" && ["suspend", "restore"].includes(match[3])))
    ) {
      const a = await authorized(c, "admin");
      const id = uuid.parse(match[2]);
      const action = z
        .enum(["approve", "reject", "suspend", "restore"])
        .parse(match[3]);
      const input =
        action === "approve"
          ? await body(c, approveSchema)
          : await body(
              c,
              z
                .object({
                  reason: reasonSchema,
                  expected_version: versionSchema,
                })
                .strict(),
            );
      return json(
        await identity.reviewUser(a.session.id, id, action, input, c.requestId),
      );
    }
  }
  return null;
}
