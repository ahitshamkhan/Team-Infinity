import "server-only";
import type { Tx } from "../db/mutation";

/**
 * Who may see and act on a group's private money. Always worked out on the server
 * from the current session, role, group and team lead.
 */
export interface Viewer {
  user: { id: string; memberId: string | null };
  isAdmin: boolean;
  isGroupAdmin: boolean;
  adminSlot: number | null;
}
export interface ScopedGroup {
  id: string;
  adminSlot: number | null;
  teamLeadMemberId: string | null;
}

/** The group admin whose slot looks after this group. */
export const looksAfter = (a: Viewer, group: { adminSlot: number | null }) =>
  a.isGroupAdmin && group.adminSlot !== null && group.adminSlot === a.adminSlot;

/**
 * A test for "may this viewer read this group's money": the super admin all groups,
 * a group admin the groups of their slot, everyone their own current group.
 */
export async function groupVisibility(tx: Tx, a: Viewer) {
  if (a.isAdmin) return () => true;
  const visible = new Set<string>();
  if (a.user.memberId) {
    const me = await tx.member.findUnique({
      where: { id: a.user.memberId },
      select: { groupId: true },
    });
    if (me) visible.add(me.groupId);
  }
  if (a.isGroupAdmin && a.adminSlot !== null)
    for (const g of await tx.group.findMany({
      where: { adminSlot: a.adminSlot },
      select: { id: true },
    }))
      visible.add(g.id);
  return (groupId: string) => visible.has(groupId);
}

/** Only the group's current team lead adds and edits records. */
export const leads = (a: Viewer, group: ScopedGroup) =>
  !!a.user.memberId && group.teamLeadMemberId === a.user.memberId;

/**
 * Approve, reject or void. Never your own record. The group admin of the group may
 * not decide for a group they lead; the super admin covers those and empty slots.
 */
export const canDecide = (
  a: Viewer,
  group: ScopedGroup,
  record: { createdBy: string },
) =>
  record.createdBy !== a.user.id &&
  (a.isAdmin || (looksAfter(a, group) && !leads(a, group)));
