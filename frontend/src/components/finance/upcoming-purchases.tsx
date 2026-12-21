"use client";
import { useState } from "react";
import { CalendarClock, Megaphone, ShoppingCart, Wallet } from "lucide-react";
import type { DuesView, NoticeView } from "@/lib/contracts";
import { progressPercent } from "@/lib/fund-format";
import { money } from "@/lib/money";
import {
  displayNoticeDue,
  itemLines,
  noticeWhenIso,
  shortDay,
  upcomingCountdown,
} from "@/lib/notice-format";
import { Button } from "@/components/ui/button";
import { ExtensionDialog } from "./extension-ui";
import { useNow } from "./notice-banner";
import { Badge, IconBadge } from "./primitives";

const MAX_SHOWN = 5;
const kindIcon = {
  purchase: [ShoppingCart, "orange"],
  payment_due: [Wallet, "green"],
  general: [Megaphone, "grey"],
} as const;
const rs = (v: string) => money(v).replace(/^PKR /, "Rs ");
const shortName = (name: string) =>
  name.length > 18 ? `${name.slice(0, 17).trimEnd()}…` : name;

function Chip({ children }: { children: string }) {
  return (
    <span className="inline-flex max-w-full items-center rounded-full bg-soft-blue px-2.5 py-0.5 text-[11px] font-bold text-soft-blue-ink">
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Dated notices only, soonest first. */
export function upcomingNotices(all: NoticeView[]) {
  return all
    .filter((n) => !n.archived_at && noticeWhenIso(n))
    .sort(
      (a, b) =>
        Date.parse(noticeWhenIso(a) as string) -
        Date.parse(noticeWhenIso(b) as string),
    );
}

/** One purchase or payment. `due` is the member's own dues row for the linked fund, if any. */
export function UpcomingItem({
  n,
  now,
  due,
  onCantPay,
}: {
  n: NoticeView;
  now: Date | null;
  due?: DuesView["rows"][number];
  onCantPay?: () => void;
}) {
  const [Icon, tone] = kindIcon[n.kind];
  const when = noticeWhenIso(n);
  const count = now ? upcomingCountdown(when, now) : null;
  const lines = itemLines(n.items);
  const pct = n.progress
    ? progressPercent(n.progress.collected, n.progress.expected)
    : null;
  const each = n.per_person_amount ?? n.amount;
  return (
    <li className="flex min-w-0 gap-4 border-t border-[#eff2f0] py-5 first:border-t-0 first:pt-0 last:pb-0">
      <IconBadge icon={Icon} tone={tone} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <h3 className="min-w-0 text-[15px] font-extrabold break-words">
            {n.title}
          </h3>
          {count && (
            <Badge tone={count.overdue ? "danger" : "info"}>{count.text}</Badge>
          )}
        </div>
        {when && (
          <p className="mt-0.5 flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground">
            <CalendarClock aria-hidden className="size-3.5 shrink-0" />
            {displayNoticeDue(when)}
          </p>
        )}
        {lines.length > 0 && (
          <ul className="mt-2 list-disc pl-5 text-sm font-medium">
            {lines.slice(0, 3).map((l, i) => (
              <li key={i} className="break-words">
                {l}
              </li>
            ))}
            {lines.length > 3 && (
              <li className="list-none text-muted-foreground">
                +{lines.length - 3} more
              </li>
            )}
          </ul>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {n.audience === "groups" ? (
            n.groups.map((g) => (
              <Chip key={g.id}>{`${g.code} ${shortName(g.name)}`}</Chip>
            ))
          ) : n.audience === "fund_members" ? (
            <Chip>{n.fund_name ?? "Fund members"}</Chip>
          ) : (
            <Chip>Everyone</Chip>
          )}
        </div>
        {(n.total_cost || each) && (
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-bold tabular-nums">
            {n.total_cost && <span>Total {rs(n.total_cost)}</span>}
            {each && <span>Each pays {rs(each)}</span>}
          </p>
        )}
        {n.progress && (
          <div className="mt-2">
            <div
              role="progressbar"
              aria-label={`${n.title} collected`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct ?? 0}
              className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-soft-grey"
            >
              <div
                className="h-full rounded-full bg-brand"
                style={{ width: `${pct ?? 0}%` }}
              />
            </div>
            <p className="mt-1 text-xs font-semibold text-muted-foreground tabular-nums">
              Collected {rs(n.progress.collected)} of {rs(n.progress.expected)}
            </p>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!n.applies_to_me ? (
            <Badge>Not for your group</Badge>
          ) : n.my_status === "paid" ? (
            <Badge tone="success">Paid ✓</Badge>
          ) : n.my_status === "extended" ? (
            <Badge tone="info">
              {due?.effective_due_at
                ? `Extended to ${shortDay(due.effective_due_at)}`
                : "Extended"}
            </Badge>
          ) : n.my_status === "owes" && n.my_owed ? (
            <>
              <Badge tone="warning">You owe {rs(n.my_owed)}</Badge>
              {due?.extension_status === "pending" ? (
                <Badge tone="warning">Extension pending</Badge>
              ) : (
                due?.due_at &&
                onCantPay && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={onCantPay}
                  >
                    I can&apos;t pay by then
                  </Button>
                )
              )}
            </>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/** Overview card for members and administrators, above "My dues". */
export function UpcomingPurchasesCard({
  notices,
  dues,
  preview = false,
  onChanged = () => undefined,
}: {
  notices: NoticeView[];
  dues?: DuesView;
  preview?: boolean;
  onChanged?: () => void;
}) {
  const now = useNow(30_000);
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState<DuesView["rows"][number] | null>(null);
  const items = upcomingNotices(notices);
  const shown = all ? items : items.slice(0, MAX_SHOWN);
  return (
    <section
      aria-label="Upcoming purchases & payments"
      className="ti-card mb-7 min-w-0 p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[17px] font-extrabold">
          Upcoming purchases &amp; payments
        </h2>
        {items.length > MAX_SHOWN && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={all}
            onClick={() => setAll(!all)}
          >
            {all ? "Show less" : `View all (${items.length})`}
          </Button>
        )}
      </div>
      {items.length ? (
        <ul className="mt-5">
          {shown.map((n) => {
            const row = n.fund_id
              ? dues?.rows.find((r) => r.fund_id === n.fund_id)
              : undefined;
            return (
              <UpcomingItem
                key={n.id}
                n={n}
                now={now}
                due={row}
                onCantPay={row ? () => setAsking(row) : undefined}
              />
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-sm font-medium text-muted-foreground">
          No upcoming purchases or payments
        </p>
      )}
      {asking && (
        <ExtensionDialog
          row={asking}
          preview={preview}
          onClose={() => setAsking(null)}
          onSaved={onChanged}
        />
      )}
    </section>
  );
}
