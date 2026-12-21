// Pure rules for notices and due-date extensions. No database, no "server-only": unit tested directly.

export type NoticeAudience = "everyone" | "groups" | "fund_members";
export type ExtensionStatus = "pending" | "approved" | "rejected" | "cancelled";
export type MyNoticeStatus = "owes" | "paid" | "not_included" | "extended";

export interface NoticeLike {
  audience: string;
  fundId: string | null;
  archivedAt: Date | null;
  dueAt: Date | null;
  createdAt: Date;
  /** Reminder date for purchases; takes the place of dueAt when sorting. */
  purchaseAt?: Date | null;
  /** Groups an audience "groups" notice is for. */
  groupIds?: readonly string[];
}
export interface Viewer {
  isAdmin: boolean;
  /** Funds the viewer belongs to (everyone-funds included). */
  fundIds: ReadonlySet<string>;
  /** The viewer's own group, when they have a member record. */
  groupId?: string | null;
}

/** Whether the viewer is part of the notice's audience (administrator rights ignored). */
export function noticeAppliesTo(
  n: Pick<NoticeLike, "audience" | "fundId" | "groupIds">,
  v: Pick<Viewer, "fundIds" | "groupId">,
): boolean {
  if (n.audience === "everyone") return true;
  const inFund = n.fundId !== null && v.fundIds.has(n.fundId);
  if (n.audience === "groups")
    return (!!v.groupId && (n.groupIds ?? []).includes(v.groupId)) || inFund;
  return inFund;
}

/** Active notices only. Admins see every audience; members only their own group's, everyone's and their funds'. */
export function noticeVisibleTo(n: NoticeLike, v: Viewer): boolean {
  if (n.archivedAt) return false;
  return v.isAdmin || noticeAppliesTo(n, v);
}

/** The moment a notice is about: purchase date first, else due date. */
export const noticeWhen = (n: Pick<NoticeLike, "dueAt" | "purchaseAt">) =>
  n.purchaseAt ?? n.dueAt ?? null;

/** Date ascending (undated last), then newest first. */
export function sortNotices<T extends NoticeLike>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const x = noticeWhen(a);
    const y = noticeWhen(b);
    if (x && y) {
      const d = x.getTime() - y.getTime();
      if (d) return d;
    } else if (x || y) return x ? -1 : 1;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });
}

const isZero = (v: string) => /^0+(\.0+)?$/.test(v);
/**
 * The viewer's own position in a notice. `owed` is what they still owe into the linked fund
 * (null = no fund, or not part of it). An approved extension on an unpaid fund reads "extended".
 */
export function myNoticeStatus(
  appliesToMe: boolean,
  owed: string | null,
  extension: ExtensionStatus | null,
): MyNoticeStatus {
  if (!appliesToMe || owed === null) return "not_included";
  if (isZero(owed)) return "paid";
  return extension === "approved" ? "extended" : "owes";
}

/** Fund name for a notice title: at most 80 characters, " (2)", " (3)" ... added until it is free. */
export function uniqueFundName(title: string, taken: ReadonlySet<string>) {
  const clean = title.trim().replace(/\s+/g, " ");
  const base = clean.slice(0, 80).trimEnd() || "Notice fund";
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const suffix = ` (${n})`;
    const name = `${base.slice(0, 80 - suffix.length).trimEnd()}${suffix}`;
    if (!taken.has(name)) return name;
  }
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
