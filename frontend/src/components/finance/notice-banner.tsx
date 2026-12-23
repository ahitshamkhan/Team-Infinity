"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Megaphone,
  ShoppingCart,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import type { NoticeView, WorkspaceData } from "@/lib/contracts";
import { money } from "@/lib/money";
import { displayNoticeDue, noticeCountdown } from "@/lib/notice-format";
import { Badge, IconBadge } from "./primitives";

const kindIcon: Record<NoticeView["kind"], LucideIcon> = {
  payment_due: Wallet,
  purchase: ShoppingCart,
  general: Megaphone,
};
const DISMISS_KEY = "ti-dismissed-notices";

/** Re-renders on an interval, only after mount so server and client markup agree. */
export function useNow(ms: number) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const t = setInterval(tick, ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
function readDismissed(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(DISMISS_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function useDismissed() {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    const t = setTimeout(() => setIds(readDismissed()), 0);
    return () => clearTimeout(t);
  }, []);
  function dismiss(id: string) {
    const next = [...new Set([...readDismissed(), id])].slice(-100);
    setIds(next);
    try {
      localStorage.setItem(DISMISS_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable: hidden for this page view only */
    }
  }
  return { ids, dismiss };
}

/** What the signed-in member still owes into the notice's fund: "paid", "owes" or null (no fund / not part of it). */
export function noticePayState(
  n: NoticeView,
  data: WorkspaceData,
  memberId: string | null,
): "paid" | "owes" | null {
  if (!n.fund_id || !memberId) return null;
  const owed = data.peopleDues?.people.find((p) => p.member_id === memberId)
    ?.owed[n.fund_id];
  if (owed === undefined || owed === null) return null;
  return /^0+(\.0+)?$/.test(owed) ? "paid" : "owes";
}

function Status({
  n,
  pay,
  now,
}: {
  n: NoticeView;
  pay: "paid" | "owes" | null;
  now: Date | null;
}) {
  if (pay === "paid")
    return (
      <span className="inline-flex h-[26px] items-center rounded-full bg-soft-green px-[11px] text-xs font-bold whitespace-nowrap text-brand-ink">
        Paid ✓
      </span>
    );
  const c = now ? noticeCountdown(n.due_at, now) : null;
  if (!c) return null;
  return <Badge tone={c.overdue ? "danger" : "warning"}>{c.text}</Badge>;
}

function NoticeCard({
  n,
  pay,
  now,
}: {
  n: NoticeView;
  pay: "paid" | "owes" | null;
  now: Date | null;
}) {
  const [open, setOpen] = useState(false);
  const Icon = kindIcon[n.kind];
  const long = n.body.length > 140 || n.body.includes("\n");
  return (
    <article
      aria-label={n.title}
      className={`flex min-w-0 gap-4 rounded-[22px] p-5 ${n.important ? "bg-soft-amber text-soft-amber-ink" : "ti-card text-foreground"}`}
    >
      <IconBadge icon={Icon} tone={n.important ? "orange" : "grey"} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <h2 className="min-w-0 text-[16px] font-extrabold break-words text-foreground">
            {n.title}
          </h2>
          <Status n={n} pay={pay} now={now} />
        </div>
        <p
          className={`mt-1 text-sm leading-relaxed font-medium break-words whitespace-pre-line ${open ? "" : "line-clamp-2"}`}
        >
          {n.body}
        </p>
        {long && (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            className="mt-1 inline-flex min-h-8 items-center text-sm font-bold text-foreground underline"
          >
            {open ? "Show less" : "Read more"}
          </button>
        )}
        {(n.amount || n.due_at) && (
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-bold">
            {n.amount && (
              <span className="tabular-nums">{money(n.amount)}</span>
            )}
            {n.due_at && <span>{displayNoticeDue(n.due_at)}</span>}
          </p>
        )}
      </div>
    </article>
  );
}

/** Full cards at the top of Overview. They stay until the notice is archived. */
export function NoticeCards({
  data,
  memberId,
}: {
  data: WorkspaceData;
  memberId: string | null;
}) {
  const now = useNow(30_000);
  const items = data.notices?.items ?? [];
  if (!items.length) return null;
  return (
    <section aria-label="Notices" className="mb-7 grid gap-3">
      {items.map((n) => (
        <NoticeCard
          key={n.id}
          n={n}
          pay={noticePayState(n, data, memberId)}
          now={now}
        />
      ))}
    </section>
  );
}

/** Slim, dismissible strip for every other portal page (important notices only). */
export function NoticeSlim({
  data,
  memberId,
  href,
}: {
  data: WorkspaceData;
  memberId: string | null;
  href: (path: string) => string;
}) {
  const now = useNow(30_000);
  const { ids, dismiss } = useDismissed();
  const shown = (data.notices?.items ?? []).filter(
    (n) => n.important && !ids.includes(n.id),
  );
  if (!shown.length) return null;
  return (
    <section aria-label="Important notices" className="mb-5 grid gap-2">
      {shown.slice(0, 3).map((n) => {
        const Icon = kindIcon[n.kind];
        return (
          <div
            key={n.id}
            className="flex min-w-0 items-center gap-3 rounded-full bg-soft-amber py-1.5 pr-1.5 pl-4 text-sm text-soft-amber-ink"
          >
            <Icon aria-hidden className="size-4 shrink-0" />
            <Link
              href={href("/overview")}
              className="min-w-0 flex-1 truncate font-bold hover:underline"
            >
              {n.title}
              {n.due_at && (
                <span className="font-medium">
                  {" · "}
                  {displayNoticeDue(n.due_at)}
                </span>
              )}
            </Link>
            <span className="hidden shrink-0 sm:block">
              <Status n={n} pay={noticePayState(n, data, memberId)} now={now} />
            </span>
            <button
              type="button"
              onClick={() => dismiss(n.id)}
              aria-label={`Dismiss notice: ${n.title}`}
              className="flex size-9 shrink-0 items-center justify-center rounded-full hover:bg-hover-faint"
            >
              <X aria-hidden className="size-4" />
            </button>
          </div>
        );
      })}
      {shown.length > 3 && (
        <Link
          href={href("/overview")}
          className="px-4 text-sm font-bold text-primary hover:underline"
        >
          +{shown.length - 3} more on Overview
        </Link>
      )}
    </section>
  );
}
