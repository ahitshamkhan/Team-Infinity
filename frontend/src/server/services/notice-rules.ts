// Pure rules for notices and due-date extensions. No database, no "server-only": unit tested directly.

export type NoticeAudience = "everyone" | "fund_members";
export type ExtensionStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface NoticeLike {
  audience: string;
  fundId: string | null;
  archivedAt: Date | null;
  dueAt: Date | null;
  createdAt: Date;
}
export interface Viewer {
  isAdmin: boolean;
  /** Funds the viewer belongs to (everyone-funds included). */
  fundIds: ReadonlySet<string>;
}

/** Active notices only. Admins see every audience; members only their own funds'. */
export function noticeVisibleTo(n: NoticeLike, v: Viewer): boolean {
  if (n.archivedAt) return false;
  if (v.isAdmin || n.audience === "everyone") return true;
  return n.fundId !== null && v.fundIds.has(n.fundId);
}

/** Due date ascending (undated last), then newest first. */
export function sortNotices<T extends NoticeLike>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.dueAt && b.dueAt) {
      const d = a.dueAt.getTime() - b.dueAt.getTime();
      if (d) return d;
    } else if (a.dueAt || b.dueAt) return a.dueAt ? -1 : 1;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });
}

export interface ExtensionLike {
  memberId: string;
  fundId: string;
  status: ExtensionStatus;
}
/** True when the member already has a pending request for this fund. */
export function hasPendingRequest(
  requests: ExtensionLike[],
  memberId: string,
  fundId: string,
): boolean {
  return requests.some(
    (r) =>
      r.memberId === memberId && r.fundId === fundId && r.status === "pending",
  );
}

const DAY = 86_400_000;
const dayNumber = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`) / DAY;
export const MAX_EXTENSION_DAYS = 60;

/** Calendar date (Asia/Karachi) of an instant, as YYYY-MM-DD. */
export function karachiDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/**
 * Requested date must be after the fund's due date, no more than 60 days after it,
 * and not in the past. Returns the error text, or null when acceptable.
 */
export function extensionDateError(
  requested: string,
  fundDueAt: Date | null,
  today: string,
): string | null {
  if (!fundDueAt) return "This fund has no due date to extend.";
  const due = karachiDate(fundDueAt);
  if (requested <= due) return "Date must be after the fund due date.";
  if (dayNumber(requested) - dayNumber(due) > MAX_EXTENSION_DAYS)
    return `Date must be within ${MAX_EXTENSION_DAYS} days of the fund due date.`;
  if (requested < today) return "Date cannot be in the past.";
  return null;
}

/** An approved date (YYYY-MM-DD) means the end of that day in Asia/Karachi. */
export function extensionDateToInstant(ymd: string): Date {
  return new Date(`${ymd}T23:59:59+05:00`);
}

/** Approved extension date if any (the latest one), else the fund due date. ISO string or null. */
export function effectiveDueAt(
  fundDueAt: Date | null,
  approvedDates: string[],
): string | null {
  if (approvedDates.length) {
    const latest = [...approvedDates].sort().at(-1) as string;
    return extensionDateToInstant(latest).toISOString();
  }
  return fundDueAt ? fundDueAt.toISOString() : null;
}

/** Pending beats approved beats the most recent rejected/cancelled; null when none. */
export function extensionStatusOf(
  requests: { status: ExtensionStatus; createdAt: Date }[],
): ExtensionStatus | null {
  for (const s of ["pending", "approved"] as const)
    if (requests.some((r) => r.status === s)) return s;
  const rest = requests
    .filter((r) => r.status === "rejected" || r.status === "cancelled")
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return rest[0]?.status ?? null;
}
