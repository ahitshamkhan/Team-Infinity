"use client";
import Link from "next/link";
import { ChevronRight, Wallet } from "lucide-react";
import type { FundPersonRow, FundTotalsView, FundView } from "@/lib/contracts";
import {
  appliesLabel,
  dueCountdown,
  isNegativeAmount,
  isZeroAmount,
  progressPercent,
} from "@/lib/fund-format";
import { money } from "@/lib/money";
import { Avatar, Badge, EmptyState } from "./primitives";

const TH =
  "h-12 px-[18px] text-[12px] font-extrabold tracking-[0.04em] whitespace-nowrap text-faint uppercase";
const TD = "px-[18px] py-3.5 text-sm whitespace-nowrap tabular-nums";

/** A money cell: "—" when blank, red when negative. */
export function AmountCell({
  value,
  signed = false,
  className = "",
}: {
  value: string | null;
  signed?: boolean;
  className?: string;
}) {
  if (value === null)
    return (
      <span className={`text-faint ${className}`}>
        <span aria-hidden>—</span>
        <span className="sr-only">Not set</span>
      </span>
    );
  return (
    <span
      className={`font-bold ${signed && isNegativeAmount(value) ? "text-destructive" : ""} ${className}`}
    >
      {money(value)}
    </span>
  );
}

export function ProgressBar({
  collected,
  expected,
  label,
}: {
  collected: string;
  expected: string | null;
  label: string;
}) {
  const pct = progressPercent(collected, expected);
  if (pct === null) return null;
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <div
        role="progressbar"
        aria-label={`${label} collected`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="h-1.5 w-28 overflow-hidden rounded-full bg-soft-grey"
      >
        <div
          className="h-full rounded-full bg-brand"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs font-semibold text-muted-foreground">
        {pct}%
      </span>
    </div>
  );
}

export function FundChip({ name }: { name: string }) {
  return (
    <span className="inline-flex max-w-full items-center rounded-full bg-soft-blue px-2.5 py-0.5 text-[11px] font-bold text-soft-blue-ink">
      <span className="truncate">{name}</span>
    </span>
  );
}

export function FundStatusBadge({ status }: { status: FundView["status"] }) {
  return (
    <Badge tone={status === "open" ? "success" : "neutral"}>
      {status === "open" ? "Open" : "Closed"}
    </Badge>
  );
}

export function FundSummaryTable({
  funds,
  totals,
  href,
}: {
  funds: FundView[];
  totals: FundTotalsView;
  href: (path: string) => string;
}) {
  if (!funds.length)
    return (
      <EmptyState
        icon={Wallet}
        title="No funds yet"
        description="Funds and collections appear here once an administrator creates them."
      />
    );
  return (
    <div className="relative max-w-full overflow-x-auto">
      <table className="w-full text-left">
        <caption className="sr-only">
          Funds and collections with expected, collected and spent amounts
        </caption>
        <thead>
          <tr>
            <th scope="col" className={TH}>
              Fund / Collection
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Per-person amount
            </th>
            <th scope="col" className={TH}>
              Applies to
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Expected total
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Collected
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Still to collect
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Spent
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Balance left
            </th>
            <th scope="col" className={TH}>
              <span className="sr-only">Open</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {funds.map((f) => (
            <tr
              key={f.id}
              className="border-t border-[#eff2f0] transition-colors hover:bg-[#f7faf8]"
            >
              <th scope="row" className={`${TD} min-w-52 text-left`}>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={href(`/funds/${f.id}`)}
                    className="text-[15px] font-bold whitespace-normal text-foreground hover:underline"
                  >
                    {f.name}
                  </Link>
                  {f.status === "closed" && <FundStatusBadge status="closed" />}
                  {!f.in_summary && <Badge>Outside summary</Badge>}
                </div>
                <ProgressBar
                  collected={f.collected}
                  expected={f.expected_total}
                  label={f.name}
                />
              </th>
              <td className={`${TD} text-right`}>
                <AmountCell value={f.per_person_amount} />
              </td>
              <td className={TD}>
                {appliesLabel[f.applies_to]}
                {f.applies_to === "selected" && (
                  <span className="ml-1.5 text-xs text-muted-foreground">
                    · {f.member_count}
                  </span>
                )}
              </td>
              <td className={`${TD} text-right`}>
                <AmountCell value={f.expected_total} />
              </td>
              <td className={`${TD} text-right text-brand-ink`}>
                <AmountCell value={f.collected} />
              </td>
              <td className={`${TD} text-right`}>
                <AmountCell value={f.still_to_collect} />
              </td>
              <td className={`${TD} text-right`}>
                <AmountCell value={f.spent} />
              </td>
              <td className={`${TD} text-right`}>
                <AmountCell value={f.balance_left} signed />
              </td>
              <td className={TD}>
                <Link
                  href={href(`/funds/${f.id}`)}
                  aria-label={`Open ${f.name}`}
                  className="inline-flex size-11 items-center justify-center rounded-full text-faint hover:bg-[#eef3f0] hover:text-foreground"
                >
                  <ChevronRight aria-hidden className="size-[18px]" />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-[#dde3e0] bg-[#f7faf8]">
            <th scope="row" className={`${TD} text-left font-extrabold`}>
              TOTAL
            </th>
            <td className={TD} />
            <td className={TD} />
            <td className={`${TD} text-right`}>
              <AmountCell value={totals.expected_total} />
            </td>
            <td className={`${TD} text-right text-brand-ink`}>
              <AmountCell value={totals.collected} />
            </td>
            <td className={`${TD} text-right`}>
              <AmountCell value={totals.still_to_collect} />
            </td>
            <td className={`${TD} text-right`}>
              <AmountCell value={totals.spent} />
            </td>
            <td className={`${TD} text-right`}>
              <AmountCell value={totals.balance_left} signed />
            </td>
            <td className={TD} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Owed cell: "Paid" badge, an amount, or "—" when the person is not part of the fund. */
export function OwedCell({ value }: { value: string | null | undefined }) {
  if (value === null || value === undefined) return <AmountCell value={null} />;
  if (isZeroAmount(value)) return <Badge tone="success">Paid</Badge>;
  return <AmountCell value={value} />;
}

/** People table of one fund. */
export function FundPeopleTable({
  fundId,
  people,
  href,
}: {
  fundId: string;
  people: FundPersonRow[];
  href: (path: string) => string;
}) {
  if (!people.length)
    return (
      <EmptyState
        icon={Wallet}
        title="Nobody owes this fund"
        description="No members are part of this fund yet."
      />
    );
  return (
    <div className="relative max-w-full overflow-x-auto">
      <table className="w-full text-left">
        <caption className="sr-only">
          People in this fund, what each still owes and what each has paid
        </caption>
        <thead>
          <tr>
            <th scope="col" className={TH}>
              Person
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Owed
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Paid in this fund
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Total paid
            </th>
          </tr>
        </thead>
        <tbody>
          {people.map((p) => (
            <tr key={p.member_id} className="border-t border-[#eff2f0]">
              <th scope="row" className={`${TD} text-left`}>
                <Link
                  href={href(`/members/${p.member_id}`)}
                  className="flex min-h-11 items-center gap-3 text-[15px] font-bold whitespace-normal text-foreground hover:underline"
                >
                  <Avatar name={p.name} size={36} />
                  <span className="min-w-0 break-words">{p.name}</span>
                </Link>
              </th>
              <td className={`${TD} text-right`}>
                <OwedCell value={p.owed[fundId]} />
              </td>
              <td className={`${TD} text-right`}>
                <AmountCell value={p.paid[fundId] ?? "0.00"} />
              </td>
              <td className={`${TD} text-right text-brand-ink`}>
                <AmountCell value={p.total_paid} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The whole Excel "People" sheet: one column per fund, sticky first column. */
export function PeopleDuesTable({
  funds,
  people,
  href,
}: {
  funds: { id: string; name: string }[];
  people: FundPersonRow[];
  href: (path: string) => string;
}) {
  if (!people.length)
    return (
      <EmptyState title="No people found" description="Try a different name." />
    );
  const sticky =
    "sticky left-0 z-10 bg-card shadow-[1px_0_0_#eff2f0] min-w-44 text-left";
  return (
    <div className="relative max-w-full overflow-x-auto">
      <table className="w-full text-left">
        <caption className="sr-only">
          What each person still owes in every fund, with totals
        </caption>
        <thead>
          <tr>
            <th scope="col" className={`${TH} ${sticky}`}>
              Name
            </th>
            {funds.map((f) => (
              <th key={f.id} scope="col" className={`${TH} text-right`}>
                <Link href={href(`/funds/${f.id}`)} className="hover:underline">
                  {f.name}
                </Link>
              </th>
            ))}
            <th scope="col" className={`${TH} text-right`}>
              Total Paid
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Still Owed
            </th>
          </tr>
        </thead>
        <tbody>
          {people.map((p) => (
            <tr key={p.member_id} className="group border-t border-[#eff2f0]">
              <th scope="row" className={`${TD} ${sticky}`}>
                <Link
                  href={href(`/members/${p.member_id}`)}
                  className="flex min-h-11 items-center gap-2.5 text-sm font-bold whitespace-normal text-foreground hover:underline"
                >
                  <Avatar name={p.name} size={30} />
                  <span className="min-w-0 break-words">{p.name}</span>
                </Link>
              </th>
              {funds.map((f) => (
                <td key={f.id} className={`${TD} text-right`}>
                  <OwedCell value={p.owed[f.id]} />
                </td>
              ))}
              <td className={`${TD} text-right text-brand-ink`}>
                <AmountCell value={p.total_paid} />
              </td>
              <td className={`${TD} text-right`}>
                {isZeroAmount(p.still_owed) &&
                Object.values(p.owed).some((v) => v !== null) ? (
                  <Badge tone="success">Paid</Badge>
                ) : (
                  <AmountCell
                    value={p.still_owed}
                    className="text-destructive"
                  />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "Due in 3 days" / "Overdue" chip. */
export function DueBadge({ dueAt }: { dueAt: string | null }) {
  const due = dueCountdown(dueAt);
  if (!due) return null;
  return <Badge tone={due.overdue ? "danger" : "warning"}>{due.text}</Badge>;
}
