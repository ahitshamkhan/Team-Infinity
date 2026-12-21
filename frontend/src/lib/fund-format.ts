/** Presentation helpers for funds and dues. Authoritative amounts come from the server. */
import type { FundAppliesTo } from "./contracts";

export const appliesLabel: Record<FundAppliesTo, string> = {
  everyone: "Everyone",
  selected: "Selected",
  none: "None",
};
export const isZeroAmount = (value: string) => /^-?0+(\.0+)?$/.test(value);
export const isNegativeAmount = (value: string) =>
  /^-/.test(value) && !isZeroAmount(value);

/** Collected / expected as a whole percentage, for a progress bar only. */
export function progressPercent(collected: string, expected: string | null) {
  const total = Number(expected);
  if (!expected || !Number.isFinite(total) || total <= 0) return null;
  const done = Number(collected);
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

const karachiParts = (date: Date) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Karachi",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return parts as Record<"year" | "month" | "day" | "hour" | "minute", string>;
};
const dayNumber = (date: Date) => {
  const p = karachiParts(date);
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)) / 864e5;
};

/** "Due in 3 days", "Due today", "Overdue" (Asia/Karachi calendar days). */
export function dueCountdown(dueAt: string | null, now = new Date()) {
  if (!dueAt) return null;
  const days = dayNumber(new Date(dueAt)) - dayNumber(now);
  if (days < 0) return { text: "Overdue", overdue: true };
  if (days === 0) return { text: "Due today", overdue: false };
  if (days === 1) return { text: "Due tomorrow", overdue: false };
  return { text: `Due in ${days} days`, overdue: false };
}
export function displayDue(dueAt: string, withTime = false) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime
      ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
      : {}),
    timeZone: "Asia/Karachi",
  }).format(new Date(dueAt));
}
/** ISO instant -> value for <input type="datetime-local"> in Asia/Karachi. */
export function dueToInput(dueAt: string | null) {
  if (!dueAt) return "";
  const p = karachiParts(new Date(dueAt));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
/** <input type="datetime-local"> value (Asia/Karachi, UTC+5, no DST) -> ISO instant. */
export function inputToDue(value: string) {
  if (!value) return null;
  const date = new Date(`${value}:00+05:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
