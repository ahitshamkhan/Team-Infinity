import "server-only";
import { randomUUID } from "node:crypto";
import type { Tx } from "../db/mutation";
import { mutate } from "../db/mutation";
import { getPrisma } from "../db/prisma";
import { AppError } from "../errors/app-error";
import { hashPassword, verifyPassword, needsRehash } from "../auth/password";
import { checkRateLimit, RATE_LIMITS } from "../auth/rate-limit";
import { signToken } from "../auth/jwt";
import { getEnv } from "../config/env";
import {
  afterResponse,
  sendApprovedEmail,
  sendNewRequestEmail,
} from "./account-mail";
import { consumeChallenge, startChallenge, throttle } from "./otp";
import type { Prisma, User } from "../../generated/prisma/client";

export async function audit(
  tx: Tx,
  actor: Pick<User, "id" | "name">,
  operation: string,
  entityType: string,
  entityId: string,
  requestId: string,
  before?: Prisma.InputJsonObject,
  after?: Prisma.InputJsonObject,
  reason?: string,
) {
  await tx.auditEvent.create({
    data: {
      id: randomUUID(),
      actorKind: "user",
      actorUserId: actor.id,
      actorLabel: actor.name,
      operation,
      entityType,
      entityId,
      requestId,
      beforeValues: before,
      afterValues: after,
      reason,
    },
  });
}
export function registrationView(u: User) {
  return {
    id: u.id,
    name: u.name,
    email: u.emailNormalized,
    status: u.status,
    email_verified_at: u.emailVerifiedAt?.toISOString() ?? null,
    member_id: u.memberId,
    version: u.version,
    created_at: u.createdAt.toISOString(),
    reviewed_by: u.reviewedBy,
    reviewed_at: u.reviewedAt?.toISOString() ?? null,
    review_reason: u.reviewReason,
  };
}
export const ALLOWED_AVATAR_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type AvatarMime = (typeof ALLOWED_AVATAR_MIMES)[number];
const MAX_AVATAR_BYTES = 300 * 1024;

export function avatarUrl(
  userId: string | null | undefined,
  version: number | null | undefined,
): string | null {
  return userId && version != null
    ? `/api/v1/avatars/${userId}?v=${version}`
    : null;
}

/** "admin" is the super admin (slot 1) only; "group_admin" also allows slots 2 and 3. */
export type Permission = "self" | "member" | "group_admin" | "admin";

/** The one place that turns an authorized_admins slot into rights. */
export function adminRights(slot: number | null) {
  return {
    adminSlot: slot,
    isAdmin: slot === 1,
    isGroupAdmin: slot === 2 || slot === 3,
  };
}
/** Permission rules for a session that already passed the validity checks. */
export function assertPermission(
  a: {
    session: { kind: string };
    isAdmin: boolean;
    isGroupAdmin: boolean;
  },
  permission: Permission,
) {
  if (permission !== "self" && a.session.kind !== "full")
    throw AppError.forbidden();
  if (permission === "admin" && !a.isAdmin) throw AppError.forbidden();
  if (permission === "group_admin" && !a.isAdmin && !a.isGroupAdmin)
    throw AppError.forbidden();
}

export async function authority(
  tx: Tx,
  sessionId: string,
  permission: Permission,
) {
  const s = await tx.session.findUnique({
    where: { id: sessionId },
    include: {
      user: {
        include: {
          avatar: { select: { version: true } },
        },
      },
    },
  });
  if (
    !s ||
    s.revokedAt ||
    s.expiresAt <= new Date() ||
    s.user.status === "suspended"
  )
    throw AppError.unauthorized();
  const u = s.user;
  const reserved = await tx.authorizedAdmin.findFirst({
    where: {
      OR: [
        { emailNormalized: u.emailNormalized },
        ...(u.memberId ? [{ memberId: u.memberId }] : []),
      ],
    },
  });
  const rights = adminRights(
    reserved &&
      reserved.emailNormalized === u.emailNormalized &&
      reserved.memberId === u.memberId &&
      s.adminOtpAt
      ? reserved.slot
      : null,
  );
  if (
    s.kind === "full" &&
    (u.status !== "approved" ||
      !u.emailVerifiedAt ||
      !u.memberId ||
      (reserved && !(rights.isAdmin || rights.isGroupAdmin)))
  )
    throw AppError.unauthorized();
  if (
    s.kind === "status" &&
    !["pending", "rejected", "approved"].includes(u.status)
  )
    throw AppError.unauthorized();
  const access = { session: s, user: u, ...rights };
  assertPermission(access, permission);
  return access;
}
export function selfView(a: Awaited<ReturnType<typeof authority>>) {
  return {
    user_id: a.user.id,
    name: a.user.name,
    email: a.user.emailNormalized,
    status: a.user.status,
    role: a.isAdmin ? "admin" : "member",
    admin_role: a.isAdmin ? "super" : a.isGroupAdmin ? "group" : null,
    member_id: a.user.memberId,
    avatar_url: avatarUrl(a.user.id, a.user.avatar?.version),
    session_kind: a.session.kind,
    session_expires_at: a.session.expiresAt.toISOString(),
  };
}
async function establish(
  tx: Tx,
  u: User & { avatar: { version: number } | null },
  /** Slot the user signs in with (1 to 3), or null for a member. */
  adminSlot: number | null,
  previousSession?: string,
) {
  const admin = adminSlot !== null;
  const kind = u.status === "approved" ? "full" : "status";
  const env = getEnv();
  const seconds =
    kind === "status"
      ? env.STATUS_SESSION_SECONDS
      : admin
        ? env.ADMIN_SESSION_SECONDS
        : env.MEMBER_SESSION_SECONDS;
  const now = new Date();
  if (previousSession)
    await tx.session.updateMany({
      where: { id: previousSession, revokedAt: null },
      data: { revokedAt: now },
    });
  const session = await tx.session.create({
    data: {
      id: randomUUID(),
      userId: u.id,
      kind,
      expiresAt: new Date(now.getTime() + seconds * 1000),
      adminOtpAt: admin ? now : null,
    },
  });
  const token = await signToken({ sub: u.id, sid: session.id }, seconds);
  return {
    token,
    seconds,
    sessionId: session.id,
    view: selfView({
      user: u,
      session: { ...session, user: u },
      ...adminRights(adminSlot),
    }),
  };
}
export async function register(
  input: { name: string; email: string; password: string },
  ip: string,
) {
  await throttle("registration", input.email, ip);
  const passwordHash = await hashPassword(input.password);
  const user = await mutate(async (tx) => {
    if (
      await tx.authorizedAdmin.findUnique({
        where: { emailNormalized: input.email },
      })
    )
      throw AppError.conflict(
        "EMAIL_RESERVED",
        "This email belongs to an administrator. Please sign in instead.",
      );
    if (await tx.user.findUnique({ where: { emailNormalized: input.email } }))
      throw AppError.conflict(
        "EMAIL_TAKEN",
        "An account with this email already exists. Sign in or use Forgot password.",
      );
    return tx.user.create({
      data: {
        id: randomUUID(),
        emailNormalized: input.email,
        name: input.name,
        passwordHash,
        status: "unverified",
      },
    });
  });
  return startChallenge(user.id, input.email, "registration", ip);
}
/**
 * Group admins are appointed from existing members, whose email is already verified.
 * They still confirm one email code after each appointment before the role takes effect.
 */
async function needsRoleCode(
  tx: Tx,
  userId: string,
  slot: { slot: number; createdAt: Date },
) {
  if (slot.slot === 1) return false;
  return !(await tx.otpChallenge.findFirst({
    where: {
      userId,
      purpose: "admin_login",
      consumedAt: { gte: slot.createdAt },
    },
    select: { id: true },
  }));
}
let dummyHash: Promise<string> | undefined;
export async function login(
  input: { email: string; password: string },
  ip: string,
  previousSession?: string,
) {
  await throttle("passwordLogin", input.email, ip);
  const user = await getPrisma().user.findUnique({
    where: { emailNormalized: input.email },
  });
  dummyHash ??= hashPassword(randomUUID());
  const valid = await verifyPassword(
    input.password,
    user?.passwordHash ?? (await dummyHash),
  );
  if (!user || !valid) throw AppError.unauthorized("Invalid credentials.");
  const rehash = needsRehash(user.passwordHash)
    ? await hashPassword(input.password)
    : undefined;
  const result = await mutate(async (tx) => {
    const u = await tx.user.findUniqueOrThrow({
      where: { id: user.id },
      include: { avatar: { select: { version: true } } },
    });
    if (u.passwordHash !== user.passwordHash)
      throw AppError.unauthorized("Invalid credentials.");
    if (u.status === "suspended")
      throw AppError.forbidden("Account unavailable.");
    const reserved = await tx.authorizedAdmin.findFirst({
      where: {
        OR: [
          { emailNormalized: u.emailNormalized },
          ...(u.memberId ? [{ memberId: u.memberId }] : []),
        ],
      },
    });
    if (rehash)
      await tx.user.update({
        where: { id: u.id },
        data: { passwordHash: rehash },
      });
    if (reserved) {
      if (
        u.status !== "approved" ||
        reserved.emailNormalized !== u.emailNormalized ||
        reserved.memberId !== u.memberId
      )
        throw AppError.forbidden("Account unavailable.");
      if (!u.emailVerifiedAt || (await needsRoleCode(tx, u.id, reserved)))
        return { purpose: "admin_login" as const };
      return {
        session: await establish(tx, u, reserved.slot, previousSession),
      };
    }
    if (u.status === "unverified") return { purpose: "registration" as const };
    if (!u.emailVerifiedAt || (u.status === "approved" && !u.memberId))
      throw AppError.forbidden("Account unavailable.");
    return { session: await establish(tx, u, null, previousSession) };
  });
  if ("purpose" in result && result.purpose)
    return {
      flow: await startChallenge(
        user.id,
        user.emailNormalized,
        result.purpose,
        ip,
        undefined,
        rehash ?? user.passwordHash,
      ),
    };
  return result;
}
export async function verifyOtp(
  flow: string | undefined,
  code: string,
  ip: string,
  requestId: string,
  previousSession?: string,
) {
  let applicant: { name: string; email: string } | undefined;
  const session = await consumeChallenge(
    flow,
    code,
    ["registration", "admin_login"],
    ip,
    async (tx, row) => {
      const u = await tx.user.findUniqueOrThrow({ where: { id: row.userId } });
      const admin = row.purpose === "admin_login";
      let adminSlot: number | null = null;
      if (admin) {
        const slot =
          u.status === "approved" && u.memberId
            ? await tx.authorizedAdmin.findFirst({
                where: {
                  memberId: u.memberId,
                  emailNormalized: u.emailNormalized,
                },
              })
            : null;
        if (!slot) throw AppError.forbidden();
        adminSlot = slot.slot;
      } else if (u.status !== "unverified") throw AppError.forbidden();
      const updated = await tx.user.update({
        where: { id: u.id },
        data: {
          emailVerifiedAt: u.emailVerifiedAt ?? new Date(),
          ...(admin ? {} : { status: "pending" }),
          version: { increment: 1 },
        },
        include: { avatar: { select: { version: true } } },
      });
      if (!admin)
        applicant = { name: updated.name, email: updated.emailNormalized };
      const session = await establish(tx, updated, adminSlot, previousSession);
      await audit(
        tx,
        updated,
        admin ? "admin.login" : "registration.verify",
        "user",
        updated.id,
        requestId,
        undefined,
        { status: updated.status },
      );
      return session;
    },
  );
  // Only after the transaction committed; a mail failure never changes the result.
  if (applicant) {
    const who = applicant;
    afterResponse(() => sendNewRequestEmail(who));
  }
  return session;
}
export async function recover(email: string, ip: string) {
  await throttle("recovery", email, ip);
  const user = await getPrisma().user.findUnique({
    where: { emailNormalized: email },
  });
  return startChallenge(user?.id ?? null, email, "recovery", ip);
}
export async function resetPassword(
  flow: string | undefined,
  code: string,
  password: string,
  ip: string,
  requestId: string,
) {
  // Throttle before expensive password hashing, independently of challenge validity.
  const { checkRateLimit, RATE_LIMITS } = await import("../auth/rate-limit");
  const limit = await checkRateLimit(RATE_LIMITS.passwordLogin.ip, ip);
  if (!limit.allowed) throw AppError.rateLimited(limit.retryAfterSeconds);
  const passwordHash = await hashPassword(password);
  return consumeChallenge(flow, code, ["recovery"], ip, async (tx, row) => {
    const u = await tx.user.update({
      where: { id: row.userId },
      data: { passwordHash, version: { increment: 1 } },
    });
    await tx.session.updateMany({
      where: { userId: u.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await tx.otpChallenge.updateMany({
      where: {
        userId: u.id,
        id: { not: row.id },
        consumedAt: null,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
    await audit(tx, u, "password.reset", "user", u.id, requestId);
  });
}
export async function changePassword(
  sessionId: string,
  current: string,
  password: string,
  ip: string,
  requestId: string,
) {
  const a = await authority(getPrisma(), sessionId, "member");
  await throttle("passwordLogin", a.user.emailNormalized, ip);
  if (!(await verifyPassword(current, a.user.passwordHash)))
    throw AppError.badRequest(
      "INVALID_PASSWORD",
      "Incorrect current password.",
    );
  const passwordHash = await hashPassword(password);
  await mutate(async (tx) => {
    const locked = await authority(tx, sessionId, "member");
    if (locked.user.passwordHash !== a.user.passwordHash)
      throw AppError.conflict(
        "STALE_VERSION",
        "Account changed. Please retry.",
      );
    await tx.user.update({
      where: { id: a.user.id },
      data: { passwordHash, version: { increment: 1 } },
    });
    await tx.session.updateMany({
      where: { userId: a.user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await tx.otpChallenge.updateMany({
      where: { userId: a.user.id, consumedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await audit(tx, a.user, "password.change", "user", a.user.id, requestId);
  });
}
/** Slot 1 belongs to the operator; slots 2 and 3 are given and taken on the Roles page. */
function slotHolderError(slot: number, message: string) {
  return slot === 1
    ? AppError.forbidden(message, "ADMIN_OPERATOR_ONLY")
    : AppError.forbidden(
        "Remove the group admin role first.",
        "GROUP_ADMIN_ROLE",
      );
}

/** Ends the member's team lead role, if they have one. Returns the group they led. */
export async function clearTeamLead(
  tx: Tx,
  actor: Pick<User, "id" | "name">,
  memberId: string,
  requestId: string,
) {
  const group = await tx.group.findUnique({
    where: { teamLeadMemberId: memberId },
  });
  if (!group) return null;
  await tx.group.update({
    where: { id: group.id },
    data: { teamLeadMemberId: null, version: { increment: 1 } },
  });
  await audit(
    tx,
    actor,
    "group.team_lead.clear",
    "group",
    group.id,
    requestId,
    { team_lead_member_id: memberId },
    { team_lead_member_id: null },
  );
  return group;
}

export async function reviewUser(
  sessionId: string,
  id: string,
  action: "approve" | "reject" | "suspend" | "restore",
  input: {
    expected_version: number;
    member_id?: string;
    group_id?: string;
    reason?: string;
  },
  requestId: string,
) {
  let approved: { name: string; email: string } | undefined;
  const view = await mutate(async (tx) => {
    const a = await authority(tx, sessionId, "admin");
    const u = await tx.user.findUnique({ where: { id } });
    if (!u) throw AppError.notFound();
    if (u.version !== input.expected_version)
      throw AppError.conflict(
        "STALE_VERSION",
        "Account changed. Please reload.",
      );
    const data: Prisma.UserUncheckedUpdateInput = { version: { increment: 1 } };
    if (action === "approve" || action === "reject") {
      if (u.status !== "pending" || !u.emailVerifiedAt)
        throw AppError.conflict(
          "INVALID_TRANSITION",
          "Only verified pending applications can be reviewed.",
        );
      if (action === "approve") {
        if (!input.member_id === !input.group_id)
          throw AppError.validation({
            _root: ["Provide exactly one of member_id or group_id."],
          });
        if (input.group_id) {
          const group = await tx.group.findUnique({
            where: { id: input.group_id },
          });
          if (!group) throw AppError.notFound("Technical group not found.");
          const memberId = randomUUID();
          const member = await tx.member.create({
            data: {
              id: memberId,
              rosterKey: `app-${memberId}`,
              name: u.name.trim().slice(0, 140),
              groupId: group.id,
            },
          });
          await audit(
            tx,
            a.user,
            "member.create",
            "member",
            member.id,
            requestId,
            undefined,
            { id: member.id, name: member.name, group_id: member.groupId },
          );
          data.memberId = member.id;
        } else {
          const member = await tx.member.findUnique({
            where: { id: input.member_id },
            include: { user: true, authorizedAdmin: true },
          });
          if (!member || member.user || member.authorizedAdmin)
            throw AppError.conflict(
              "MEMBER_UNAVAILABLE",
              "Member cannot be linked.",
            );
          data.memberId = member.id;
        }
      }
      data.status = action === "approve" ? "approved" : "rejected";
      data.reviewedBy = a.user.id;
      data.reviewedAt = new Date();
      data.reviewReason = input.reason ?? null;
    } else {
      const reserved = await tx.authorizedAdmin.findFirst({
        where: {
          OR: [
            { emailNormalized: u.emailNormalized },
            ...(u.memberId ? [{ memberId: u.memberId }] : []),
          ],
        },
      });
      if (reserved)
        throw slotHolderError(
          reserved.slot,
          "Administrator accounts can only be suspended or restored by an operator.",
        );
      if (action === "suspend") {
        if (u.status === "suspended")
          throw AppError.conflict(
            "INVALID_TRANSITION",
            "Account is already suspended.",
          );
        data.status = "suspended";
        data.statusBeforeSuspension = u.status;
        await tx.session.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.otpChallenge.updateMany({
          where: { userId: id, consumedAt: null, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (u.memberId) await clearTeamLead(tx, a.user, u.memberId, requestId);
      } else {
        if (u.status !== "suspended" || !u.statusBeforeSuspension)
          throw AppError.conflict(
            "INVALID_TRANSITION",
            "Account is not suspended.",
          );
        data.status = u.statusBeforeSuspension;
        data.statusBeforeSuspension = null;
      }
    }
    const updated = await tx.user.update({ where: { id }, data });
    await audit(
      tx,
      a.user,
      `user.${action}`,
      "user",
      id,
      requestId,
      { status: u.status, member_id: u.memberId },
      { status: updated.status, member_id: updated.memberId },
      input.reason,
    );
    if (action === "approve")
      approved = { name: updated.name, email: updated.emailNormalized };
    return registrationView(updated);
  });
  if (approved) {
    const who = approved;
    afterResponse(() => sendApprovedEmail(who));
  }
  return view;
}

export function maskEmail(email: string) {
  const at = email.lastIndexOf("@");
  return at < 1 ? "***" : `${email[0]}***${email.slice(at)}`;
}

/** Removes a member's account access; deletes the roster member only if it has no history. */
export async function removeMember(
  sessionId: string,
  id: string,
  input: { expected_version: number; reason: string },
  requestId: string,
) {
  const pre = await authority(getPrisma(), sessionId, "admin");
  const limit = await checkRateLimit(
    RATE_LIMITS.memberRemove.account,
    pre.user.id,
  );
  if (!limit.allowed) throw AppError.rateLimited(limit.retryAfterSeconds);
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "admin");
    const member = await tx.member.findUnique({
      where: { id },
      include: { group: true, user: true, authorizedAdmin: true },
    });
    if (!member) throw AppError.notFound();
    if (member.authorizedAdmin)
      throw slotHolderError(
        member.authorizedAdmin.slot,
        "Administrator members can only be changed by an operator.",
      );
    if (member.version !== input.expected_version)
      throw AppError.conflict(
        "STALE_VERSION",
        "Member changed. Please reload.",
      );
    const user = member.user;
    const maskedEmail = user ? maskEmail(user.emailNormalized) : undefined;
    if (user) {
      const now = new Date();
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.otpChallenge.updateMany({
        where: { userId: user.id, consumedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.userAvatar.deleteMany({ where: { userId: user.id } });
      await tx.notification.deleteMany({ where: { userId: user.id } });
      await tx.user.update({
        where: { id: user.id },
        data: {
          status: "rejected",
          statusBeforeSuspension: null,
          memberId: null,
          emailNormalized: `removed+${user.id}@removed.invalid`,
          reviewReason: input.reason,
          reviewedBy: a.user.id,
          reviewedAt: now,
          version: { increment: 1 },
        },
      });
    }
    // Anything that records money or history about this member keeps the row.
    const history = await Promise.all([
      tx.transaction.count({ where: { memberId: id } }),
      tx.fundMember.count({ where: { memberId: id } }),
      tx.extensionRequest.count({ where: { memberId: id } }),
      tx.expensePayer.count({ where: { memberId: id } }),
      tx.expenseSplitMember.count({ where: { memberId: id } }),
      tx.groupRecord.count({ where: { memberId: id } }),
      tx.groupRecordPayer.count({ where: { memberId: id } }),
      tx.groupRecordShare.count({ where: { memberId: id } }),
    ]);
    await clearTeamLead(tx, a.user, id, requestId);
    const memberDeleted = history.every((count) => count === 0);
    if (memberDeleted) await tx.member.delete({ where: { id } });
    await audit(
      tx,
      a.user,
      "member.remove",
      "member",
      id,
      requestId,
      {
        name: member.name,
        group: member.group.name,
        group_id: member.groupId,
        ...(user && maskedEmail
          ? { user_id: user.id, email: maskedEmail }
          : {}),
      },
      memberDeleted ? { deleted: true } : { account_removed: true },
      input.reason,
    );
    return { member_deleted: memberDeleted, account_removed: !!user };
  });
}

const MAGIC_VALIDATORS: Record<AvatarMime, (buf: Buffer) => boolean> = {
  "image/jpeg": (buf) =>
    buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  "image/png": (buf) =>
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a,
  "image/webp": (buf) =>
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP",
};

function decodeAndValidateAvatar(
  image: string,
  mime: AvatarMime,
): Uint8Array<ArrayBuffer> {
  const normalized = image.trim();
  if (
    !normalized ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      normalized,
    )
  ) {
    throw AppError.validation({
      image: ["Image must be a valid base64-encoded string."],
    });
  }
  const bytes = Buffer.from(normalized, "base64");
  if (bytes.toString("base64") !== normalized) {
    throw AppError.validation({
      image: ["Image must be a valid base64-encoded string."],
    });
  }
  if (bytes.length === 0) {
    throw AppError.validation({ image: ["Image cannot be empty."] });
  }
  if (bytes.length > MAX_AVATAR_BYTES) {
    throw AppError.validation({
      image: ["Image must be at most 300 KB."],
    });
  }
  if (!MAGIC_VALIDATORS[mime](bytes)) {
    throw AppError.validation({
      image: ["Image file signature does not match the declared MIME type."],
    });
  }
  return new Uint8Array(bytes);
}

async function throttleAvatarWrite(userId: string, ip: string) {
  const results = await Promise.all([
    checkRateLimit(RATE_LIMITS.avatarWrite.account, userId),
    checkRateLimit(RATE_LIMITS.avatarWrite.ip, ip),
  ]);
  const denied = results.find((r) => !r.allowed);
  if (denied) throw AppError.rateLimited(denied.retryAfterSeconds);
}

export async function upsertAvatar(
  sessionId: string,
  input: { image: string; mime: AvatarMime },
  ip: string,
  requestId: string,
) {
  const a = await authority(getPrisma(), sessionId, "member");
  await throttleAvatarWrite(a.user.id, ip);
  const bytes = decodeAndValidateAvatar(input.image, input.mime);
  return mutate(async (tx) => {
    const locked = await authority(tx, sessionId, "member");
    const existing = await tx.userAvatar.findUnique({
      where: { userId: locked.user.id },
      select: { mime: true, version: true },
    });
    const saved = await tx.userAvatar.upsert({
      where: { userId: locked.user.id },
      create: {
        userId: locked.user.id,
        mime: input.mime,
        bytes,
        version: 1,
      },
      update: {
        mime: input.mime,
        bytes,
        version: { increment: 1 },
      },
      select: { userId: true, mime: true, version: true },
    });
    await audit(
      tx,
      locked.user,
      "profile.avatar.update",
      "user",
      locked.user.id,
      requestId,
      existing ? { mime: existing.mime, version: existing.version } : undefined,
      { mime: saved.mime, version: saved.version },
    );
    return {
      avatar_url: avatarUrl(saved.userId, saved.version),
      version: saved.version,
    };
  });
}

export async function deleteAvatar(
  sessionId: string,
  ip: string,
  requestId: string,
) {
  const a = await authority(getPrisma(), sessionId, "member");
  await throttleAvatarWrite(a.user.id, ip);
  await mutate(async (tx) => {
    const locked = await authority(tx, sessionId, "member");
    const existing = await tx.userAvatar.findUnique({
      where: { userId: locked.user.id },
      select: { mime: true, version: true },
    });
    if (!existing) return;
    await tx.userAvatar.delete({ where: { userId: locked.user.id } });
    await audit(
      tx,
      locked.user,
      "profile.avatar.delete",
      "user",
      locked.user.id,
      requestId,
      { mime: existing.mime, version: existing.version },
      undefined,
    );
  });
}

export async function getAvatar(userId: string) {
  const avatar = await getPrisma().userAvatar.findUnique({
    where: { userId },
    select: { mime: true, bytes: true, version: true },
  });
  if (!avatar) throw AppError.notFound();
  return avatar;
}
