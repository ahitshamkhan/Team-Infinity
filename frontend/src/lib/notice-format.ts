/** Presentation helpers for notices and notifications (Asia/Karachi). */
const HOUR = 36e5;
const DAY = 24 * HOUR;

/** "Fri 26 Dec, 5:00 PM" */
export function displayNoticeDue(dueAt: string) {
  const d = new Date(dueAt);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Karachi",
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.weekday} ${parts.day} ${parts.month}, ${parts.hour}:${parts.minute} ${String(parts.dayPeriod).toUpperCase()}`;
}
const karachiDay = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(d);

/** "Due in 2 days 4 h", "Due in 3 h", "Due today", "Overdue". */
export function noticeCountdown(dueAt: string | null, now: Date) {
  if (!dueAt) return null;
  const due = new Date(dueAt);
  const ms = due.getTime() - now.getTime();
  if (ms <= 0) return { text: "Overdue", overdue: true };
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  if (days >= 1)
    return {
      text: `Due in ${days} day${days === 1 ? "" : "s"}${hours ? ` ${hours} h` : ""}`,
      overdue: false,
    };
  if (karachiDay(due) === karachiDay(now))
    return { text: "Due today", overdue: false };
  return { text: `Due in ${Math.max(1, hours)} h`, overdue: false };
}

/** "5 Jan" from an ISO instant or a YYYY-MM-DD date. */
export function shortDay(value: string) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00Z`)
    : new Date(value);
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(value) ? "UTC" : "Asia/Karachi",
  }).format(d);
}
export function timeAgo(iso: string, now = new Date()) {
  const s = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return shortDay(iso);
}

/** Calendar day (YYYY-MM-DD, Asia/Karachi) shifted by whole days. */
export function karachiDayPlus(base: Date | string, days: number) {
  const d = typeof base === "string" ? new Date(base) : base;
  const [y, m, day] = karachiDay(d).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day + days)).toISOString().slice(0, 10);
}

const KNOWN = [
  /^\/(overview|members|groups|funds|funds\/people|ledger|deposits|expenses|account|notifications|feedback|managed-groups|admin)$/,
  /^\/(members|groups|funds)\/[0-9a-f-]{36}$/,
  /^\/admin\/(approvals|members|groups|funds|deposits|expenses|audit|notices|extensions|feedback|roles)$/,
];
/** Only relative links to known portal routes are followed; anything else goes to the list. */
export function safeNotificationLink(link: string | null) {
  return link && KNOWN.some((r) => r.test(link)) ? link : "/notifications";
}

/** "Today 3:00 PM" */
function clockTime(d: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Karachi",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.hour}:${parts.minute} ${String(parts.dayPeriod).toUpperCase()}`;
}

/** Live countdown for the dashboard card: "in 2 days 4 h", "Today 3:00 PM", "in 5 h", "Overdue". */
export function upcomingCountdown(when: string | null, now: Date) {
  if (!when) return null;
  const at = new Date(when);
  const ms = at.getTime() - now.getTime();
  if (ms <= 0) return { text: "Overdue", overdue: true };
  if (karachiDay(at) === karachiDay(now))
    return { text: `Today ${clockTime(at)}`, overdue: false };
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  if (days >= 1)
    return {
      text: `in ${days} day${days === 1 ? "" : "s"}${hours ? ` ${hours} h` : ""}`,
      overdue: false,
    };
  return { text: `in ${Math.max(1, hours)} h`, overdue: false };
}

/** Non-empty lines of an items list (one item per line). */
export const itemLines = (items: string | null) =>
  (items ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

/** The moment a notice is about: purchase date first, else due date. */
export const noticeWhenIso = (n: {
  purchase_at: string | null;
  due_at: string | null;
}) => n.purchase_at ?? n.due_at;

/**
 * Total cost split between people, rounded UP to the next cent so the total is always covered.
 * Returns a "123.45" string, or null when either input is not usable.
 */
export function suggestPerPerson(total: string, people: number) {
  const t = total.trim();
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(t) || !Number.isInteger(people))
    return null;
  if (people < 1) return null;
  const [whole, frac = ""] = t.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (cents === 0) return null;
  const per = Math.ceil(cents / people);
  return `${Math.floor(per / 100)}.${String(per % 100).padStart(2, "0")}`;
}
