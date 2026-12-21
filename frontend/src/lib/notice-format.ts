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
  /^\/(overview|members|groups|funds|funds\/people|ledger|deposits|expenses|account|notifications|admin)$/,
  /^\/(members|groups|funds)\/[0-9a-f-]{36}$/,
  /^\/admin\/(approvals|members|groups|funds|deposits|expenses|audit|notices|extensions)$/,
];
/** Only relative links to known portal routes are followed; anything else goes to the list. */
export function safeNotificationLink(link: string | null) {
  return link && KNOWN.some((r) => r.test(link)) ? link : "/notifications";
}
