// Pure rules for automatic reminders. No database, no "server-only": unit tested directly.

export type DueStage = "d-3" | "d0" | "d+1";
export type ReminderKind = "fund" | "purchase";

const dayNumber = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`) / 86_400_000;
/** Whole calendar days from `from` to `to` (YYYY-MM-DD). Positive when `to` is later. */
export const daysBetween = (from: string, to: string) =>
  Math.round(dayNumber(to) - dayNumber(from));

/**
 * Which payment reminder is owed today: 3 days before the due day, on it, or once the day after.
 * Both dates are Asia/Karachi calendar days (YYYY-MM-DD).
 */
export function dueStage(dueDay: string, today: string): DueStage | null {
  const left = daysBetween(today, dueDay);
  if (left === 3) return "d-3";
  if (left === 0) return "d0";
  if (left === -1) return "d+1";
  return null;
}

/** "Purchase tomorrow" goes out exactly one day before the purchase day. */
export const purchaseStage = (purchaseDay: string, today: string) =>
  daysBetween(today, purchaseDay) === 1 ? ("d-1" as const) : null;

/** "<kind>:<id>:<member_or_user>:<yyyy-mm-dd>:<stage>"; the date is the day being reminded about. */
export const reminderKey = (
  kind: ReminderKind,
  id: string,
  who: string,
  day: string,
  stage: string,
) => `${kind}:${id}:${who}:${day}:${stage}`;

export const stageTitle = (stage: DueStage, name: string) =>
  stage === "d-3"
    ? `Due in 3 days: ${name}`
    : stage === "d0"
      ? `Due today: ${name}`
      : `Overdue: ${name}`;
