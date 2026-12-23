import "server-only";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client";
import { getPrisma } from "../db/prisma";
import { mutate, type Tx } from "../db/mutation";
import { AppError } from "../errors/app-error";
import { versionSchema } from "../http";
import { audit, authority } from "./identity";
import { notify } from "./notifications";

/** Slot 1 (super admin) is deliberately not accepted: it can never change through the API. */
export const groupAdminSlotSchema = z
  .enum(["2", "3"])
  .transform((s) => (s === "2" ? 2 : 3));
type GroupAdminSlot = z.infer<typeof groupAdminSlotSchema>;
export const setGroupAdminSchema = z
  .object({
    member_id: z.uuid().nullable(),
    /** Holder the caller saw, or null for an empty slot. Rejects a stale screen. */
    expected_member_id: z.uuid().nullable(),
  })
  .strict();
export const setTeamLeadSchema = z
  .object({ member_id: z.uuid().nullable(), expected_version: versionSchema })
  .strict();

const SLOTS = [2, 3] as const;
const scopeName = { 2: "Groups 1-5", 3: "Groups 6-10" } as const;
/** G2 before G10, the same order the migration used to assign admin_slot. */
const byCode = (a: { code: string }, b: { code: string }) =>
  a.code.length - b.code.length ||
  (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
const byName = [
  { name: "asc" },
  { id: "asc" },
] satisfies Prisma.MemberOrderByWithRelationInput[];

/** Holders, groups, leads and who can be picked. Never includes an email address. */
async function rolesView(tx: Tx) {
  const holders = await tx.authorizedAdmin.findMany({
    where: { slot: { in: [...SLOTS] } },
    include: { member: { select: { id: true, name: true } } },
  });
  const groups = await tx.group.findMany({
    include: {
      teamLead: { select: { id: true, name: true } },
      members: {
        where: { user: { status: "approved" } },
        select: {
          id: true,
          name: true,
          authorizedAdmin: { select: { slot: true } },
          user: { select: { emailVerifiedAt: true } },
        },
        orderBy: byName,
      },
    },
  });
  return {
    group_admins: SLOTS.map((slot) => ({
      slot,
      holder: holders.find((h) => h.slot === slot)?.member ?? null,
    })),
    groups: groups.sort(byCode).map((g) => ({
      id: g.id,
      code: g.code,
      name: g.name,
      admin_slot: g.adminSlot,
      team_lead: g.teamLead,
      eligible_members: g.members.map((m) => ({
        id: m.id,
        name: m.name,
        can_be_group_admin: !m.authorizedAdmin && !!m.user?.emailVerifiedAt,
      })),
      version: g.version,
    })),
  };
}
export async function getRoles() {
  return getPrisma().$transaction((tx) => rolesView(tx), {
    isolationLevel: "RepeatableRead",
    maxWait: 10000,
    timeout: 15000,
  });
}

/** Gives slot 2 or 3 to a member, or clears it. Both people are signed out. */
export async function setGroupAdmin(
  sessionId: string,
  slot: GroupAdminSlot,
  input: z.infer<typeof setGroupAdminSchema>,
  requestId: string,
) {
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "admin");
    const old = await tx.authorizedAdmin.findUnique({
      where: { slot },
      include: { member: { select: { id: true, name: true } } },
    });
    if ((old?.memberId ?? null) !== input.expected_member_id)
      throw AppError.conflict(
        "STALE_VERSION",
        "This role changed. Please reload.",
      );
    if (input.member_id === (old?.memberId ?? null)) return rolesView(tx);

    const next = input.member_id
      ? await tx.user.findUnique({ where: { memberId: input.member_id } })
      : null;
    if (input.member_id) {
      if (!next || next.status !== "approved" || !next.emailVerifiedAt)
        throw AppError.conflict(
          "MEMBER_NOT_ELIGIBLE",
          "This member needs an approved and verified account.",
        );
      const held = await tx.authorizedAdmin.findFirst({
        where: {
          OR: [
            { memberId: input.member_id },
            { emailNormalized: next.emailNormalized },
          ],
        },
      });
      if (held)
        throw AppError.conflict(
          "ROLE_ALREADY_HELD",
          "This member already holds an admin role.",
        );
    }
    const previous = old
      ? await tx.user.findUnique({ where: { memberId: old.memberId } })
      : null;

    const now = new Date();
    if (next && input.member_id) {
      // The email comes from the user row. createdAt marks this appointment: an email
      // code confirmed before it does not count (see needsRoleCode in identity.ts).
      const holder = {
        memberId: input.member_id,
        emailNormalized: next.emailNormalized,
        createdAt: now,
      };
      await tx.authorizedAdmin.upsert({
        where: { slot },
        create: { slot, ...holder },
        update: holder,
      });
    } else await tx.authorizedAdmin.delete({ where: { slot } });

    const affected = [previous, next].flatMap((u) => (u ? [u.id] : []));
    await tx.session.updateMany({
      where: { userId: { in: affected }, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.otpChallenge.updateMany({
      where: {
        userId: { in: affected },
        purpose: "admin_login",
        consumedAt: null,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });
    await audit(
      tx,
      a.user,
      next ? "group_admin.set" : "group_admin.clear",
      "authorized_admin",
      (input.member_id ?? old?.memberId) as string,
      requestId,
      { slot, member_id: old?.memberId ?? null },
      { slot, member_id: input.member_id },
    );
    await notify(tx, [
      ...(previous
        ? [
            {
              userId: previous.id,
              type: "role_update" as const,
              title: "Group admin role ended",
              body: `You are no longer the group admin of ${scopeName[slot]}.`,
              link: "/overview",
            },
          ]
        : []),
      ...(next
        ? [
            {
              userId: next.id,
              type: "role_update" as const,
              title: "You are now a group admin",
              body: `You are the group admin of ${scopeName[slot]}.`,
              link: "/overview",
            },
          ]
        : []),
    ]);
    return rolesView(tx);
  });
}

export async function setTeamLead(
  sessionId: string,
  groupId: string,
  input: z.infer<typeof setTeamLeadSchema>,
  requestId: string,
) {
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "admin");
    const group = await tx.group.findUnique({ where: { id: groupId } });
    if (!group) throw AppError.notFound();
    if (group.version !== input.expected_version)
      throw AppError.conflict("STALE_VERSION", "Group changed. Please reload.");
    if (group.teamLeadMemberId === input.member_id) return rolesView(tx);
    const next = input.member_id
      ? await tx.member.findUnique({
          where: { id: input.member_id },
          include: { user: { select: { id: true, status: true } } },
        })
      : null;
    if (
      input.member_id &&
      (next?.groupId !== groupId || next.user?.status !== "approved")
    )
      throw AppError.conflict(
        "MEMBER_NOT_ELIGIBLE",
        "The team lead must belong to this group and have an approved account.",
      );
    const previous = group.teamLeadMemberId
      ? await tx.user.findUnique({
          where: { memberId: group.teamLeadMemberId },
        })
      : null;
    await tx.group.update({
      where: { id: groupId },
      data: {
        teamLeadMemberId: input.member_id,
        version: { increment: 1 },
      },
    });
    await audit(
      tx,
      a.user,
      input.member_id ? "group.team_lead.set" : "group.team_lead.clear",
      "group",
      groupId,
      requestId,
      { team_lead_member_id: group.teamLeadMemberId },
      { team_lead_member_id: input.member_id },
    );
    await notify(tx, [
      ...(previous
        ? [
            {
              userId: previous.id,
              type: "role_update" as const,
              title: "Team lead role ended",
              body: `You are no longer the team lead of ${group.name}.`,
              link: "/overview",
            },
          ]
        : []),
      ...(next?.user
        ? [
            {
              userId: next.user.id,
              type: "role_update" as const,
              title: "You are now a team lead",
              body: `You are the team lead of ${group.name}.`,
              link: "/overview",
            },
          ]
        : []),
    ]);
    return rolesView(tx);
  });
}

/** Groups in the caller's scope: all for slot 1, their own admin_slot for slots 2 and 3. */
export async function managedGroups(adminSlot: number | null) {
  if (adminSlot === null) throw AppError.forbidden();
  const groups = await getPrisma().group.findMany({
    where: adminSlot === 1 ? {} : { adminSlot },
    select: {
      id: true,
      code: true,
      name: true,
      teamLead: { select: { id: true, name: true } },
      members: {
        select: { id: true, name: true, user: { select: { id: true } } },
        orderBy: byName,
      },
    },
  });
  return groups.sort(byCode).map((g) => ({
    id: g.id,
    code: g.code,
    name: g.name,
    team_lead: g.teamLead,
    members: g.members.map((m) => ({
      id: m.id,
      name: m.name,
      has_account: !!m.user,
    })),
  }));
}
