"use client";
import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  CircleCheck,
  Download,
  HandCoins,
  Landmark,
  PiggyBank,
  Search,
  Users,
  Wallet,
} from "lucide-react";
import type {
  DuesView,
  ExtensionRequestView,
  FundPersonRow,
  FundView,
  FundsData,
  PeopleDuesData,
  SummaryView,
} from "@/lib/contracts";
import {
  appliesLabel,
  displayDue,
  isNegativeAmount,
  isZeroAmount,
} from "@/lib/fund-format";
import { money } from "@/lib/money";
import { ExtensionControl } from "./extension-ui";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Badge,
  EmptyState,
  Field,
  IconBadge,
  Panel,
  type Tone,
} from "./primitives";
import {
  AmountCell,
  DueBadge,
  FundPeopleTable,
  FundStatusBadge,
  FundSummaryTable,
  OwedCell,
  PeopleDuesTable,
  ProgressBar,
} from "./fund-tables";

type Href = (path: string) => string;

function ExportButton({
  table,
  preview,
  children,
}: {
  table: "summary" | "people";
  preview: boolean;
  children: string;
}) {
  if (preview)
    return (
      <Button variant="outline" disabled title="Not available in preview">
        <Download aria-hidden />
        {children}
      </Button>
    );
  return (
    <a
      href={`/api/v1/funds/export.csv?table=${table}`}
      download
      className={buttonVariants({ variant: "outline" })}
    >
      <Download aria-hidden />
      {children}
    </a>
  );
}

/** The Excel "Summary" sheet. */
export function FundsScreen({
  funds,
  summary,
  href,
  preview,
}: {
  funds: FundsData;
  summary: SummaryView;
  href: Href;
  preview: boolean;
}) {
  const out = funds.outside_summary;
  return (
    <div className="grid gap-5">
      <Panel
        title="Summary"
        description="Every fund and collection. Negative balances are shown in red."
        action={
          <div className="flex flex-wrap gap-2.5">
            <ExportButton table="summary" preview={preview}>
              Export summary (CSV)
            </ExportButton>
            <ExportButton table="people" preview={preview}>
              Export people (CSV)
            </ExportButton>
          </div>
        }
      >
        <FundSummaryTable
          funds={funds.funds}
          totals={funds.totals}
          href={href}
        />
        <div className="grid gap-2 border-t border-[#eff2f0] px-6 py-5 text-sm sm:grid-cols-2">
          <p>
            <span className="font-bold">Not in any fund</span>
            <span className="text-muted-foreground">
              {" "}
              (no fund, or funds outside the summary):{" "}
            </span>
            collected <AmountCell value={out.collected} />, spent{" "}
            <AmountCell value={out.spent} />, balance{" "}
            <AmountCell value={out.balance_left} signed />
          </p>
          <p className="sm:text-right">
            <span className="font-bold">Overall ledger balance</span>
            <span className="text-muted-foreground">
              {" "}
              (summary balance + not in any fund):{" "}
            </span>
            <AmountCell value={summary.collective_balance} signed />
          </p>
        </div>
      </Panel>
      <Link
        href={href("/funds/people")}
        className="ti-card ti-card-hover flex min-h-11 items-center gap-4 p-5 text-[15px] font-bold text-foreground"
      >
        <IconBadge icon={Users} tone="blue" />
        <span className="min-w-0 flex-1">
          See who owes what — the People table
        </span>
        <ArrowRight aria-hidden className="size-4 shrink-0 text-faint" />
      </Link>
    </div>
  );
}

function StatTile({
  label,
  value,
  note,
  icon,
  tone,
  negative = false,
}: {
  label: string;
  value: string | null;
  note: string;
  icon: typeof Wallet;
  tone: Tone;
  negative?: boolean;
}) {
  return (
    <section
      aria-label={label}
      className="ti-card flex min-w-0 flex-col items-start gap-3 p-4 sm:flex-row sm:items-center sm:p-5"
    >
      <IconBadge icon={icon} tone={tone} />
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-muted-foreground">
          {label}
        </p>
        <p
          className={`mt-1 text-[17px] font-extrabold break-words tabular-nums sm:text-[20px] ${negative && value && isNegativeAmount(value) ? "text-destructive" : ""}`}
        >
          {value === null ? "—" : money(value)}
        </p>
        <p className="mt-0.5 text-xs font-semibold break-words text-muted-foreground">
          {note}
        </p>
      </div>
    </section>
  );
}

/** Header, tiles and people table of one fund. The history panel is passed in. */
export function FundDetailScreen({
  fund,
  people,
  href,
  history,
}: {
  fund: FundView | undefined;
  people: FundPersonRow[];
  href: Href;
  history: React.ReactNode;
}) {
  if (!fund)
    return (
      <div className="ti-card">
        <EmptyState
          title="Fund not found"
          action={
            <Link
              href={href("/funds")}
              className={buttonVariants({ variant: "outline" })}
            >
              Back to funds
            </Link>
          }
        />
      </div>
    );
  const members = people.filter((p) => p.owed[fund.id] != null);
  return (
    <>
      <section className="ti-card mb-6 flex flex-wrap items-center gap-x-8 gap-y-4 p-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <FundStatusBadge status={fund.status} />
          {!fund.in_summary && <Badge>Outside summary</Badge>}
        </div>
        <dl className="flex flex-wrap gap-x-10 gap-y-3 text-sm">
          <div>
            <dt className="text-[13px] font-semibold text-muted-foreground">
              Per-person amount
            </dt>
            <dd className="mt-0.5 font-extrabold tabular-nums">
              <AmountCell value={fund.per_person_amount} />
            </dd>
          </div>
          <div>
            <dt className="text-[13px] font-semibold text-muted-foreground">
              Applies to
            </dt>
            <dd className="mt-0.5 font-extrabold">
              {appliesLabel[fund.applies_to]}
              {fund.applies_to !== "none" && ` · ${fund.member_count} people`}
            </dd>
          </div>
          {fund.due_at && (
            <div>
              <dt className="text-[13px] font-semibold text-muted-foreground">
                Due date
              </dt>
              <dd className="mt-0.5 flex flex-wrap items-center gap-2 font-extrabold">
                {displayDue(fund.due_at)}
                {fund.status === "open" && <DueBadge dueAt={fund.due_at} />}
              </dd>
            </div>
          )}
        </dl>
        <div className="min-w-0 basis-full">
          <ProgressBar
            collected={fund.collected}
            expected={fund.expected_total}
            label={fund.name}
          />
        </div>
      </section>
      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-4">
        <StatTile
          label="Expected"
          value={fund.expected_total}
          note={fund.expected_total ? "Per person × people" : "No amount set"}
          icon={Landmark}
          tone="blue"
        />
        <StatTile
          label="Collected"
          value={fund.collected}
          note="Active deposits in this fund"
          icon={PiggyBank}
          tone="green"
        />
        <StatTile
          label="Still to collect"
          value={fund.still_to_collect}
          note="Expected minus collected"
          icon={HandCoins}
          tone="amber"
        />
        <StatTile
          label="Balance left"
          value={fund.balance_left}
          note={`Collected minus spent (${money(fund.spent)})`}
          icon={Wallet}
          tone="grey"
          negative
        />
      </div>
      <div className="mb-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <Panel
          title="People"
          description="What each person still owes in this fund."
        >
          <FundPeopleTable fundId={fund.id} people={members} href={href} />
        </Panel>
        <div className="min-w-0">{history}</div>
      </div>
    </>
  );
}

/** The Excel "People" sheet with a name search. */
export function PeopleDuesScreen({
  data,
  href,
  preview,
}: {
  data: PeopleDuesData;
  href: Href;
  preview: boolean;
}) {
  const [q, setQ] = useState("");
  const people = data.people.filter((p) =>
    p.name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <Panel
      title="People"
      description="One row per member. A dash means the person is not part of that fund."
      action={
        <ExportButton table="people" preview={preview}>
          Export people (CSV)
        </ExportButton>
      }
    >
      <div className="max-w-sm px-6 pb-5">
        <Field label="Search people" id="people-search">
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-faint"
            />
            <Input
              id="people-search"
              className="rounded-full pl-11"
              placeholder="Search by name"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </Field>
      </div>
      <PeopleDuesTable funds={data.funds} people={people} href={href} />
    </Panel>
  );
}

/** Overview card for any member with a roster link. */
export function MyDuesCard({
  dues,
  hasFunds,
  href,
  requests = [],
  preview = false,
  onChanged = () => undefined,
}: {
  dues: DuesView;
  hasFunds: boolean;
  href: Href;
  requests?: ExtensionRequestView[];
  preview?: boolean;
  onChanged?: () => void;
}) {
  const paid = dues.rows.length === 0 && isZeroAmount(dues.still_owed);
  return (
    <section aria-label="My dues" className="ti-card min-w-0 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <IconBadge
          icon={paid ? CircleCheck : CalendarClock}
          tone={paid ? "green" : "amber"}
        />
        {!paid && <Badge tone="warning">{dues.rows.length} to pay</Badge>}
      </div>
      <h2 className="mt-[18px] text-[13px] font-semibold text-muted-foreground">
        My dues
      </h2>
      {paid ? (
        <>
          <p className="mt-1.5 text-[24px] leading-tight font-extrabold text-brand-ink">
            {hasFunds ? "All paid" : "No dues yet"}
          </p>
          <p className="mt-1.5 text-[13px] font-medium text-muted-foreground">
            {hasFunds
              ? "You do not owe anything in any fund. Thank you!"
              : "Nothing is due until an administrator sets up a fund."}
          </p>
        </>
      ) : (
        <>
          <p className="mt-1.5 text-[28px] leading-tight font-extrabold tracking-[-0.02em] tabular-nums">
            {money(dues.still_owed)}
          </p>
          <p className="mt-1 text-[13px] font-semibold text-muted-foreground">
            Total still owed
          </p>
          <ul className="mt-[18px] grid gap-3.5">
            {dues.rows.map((r) => (
              <li
                key={r.fund_id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1"
              >
                <div className="min-w-0 flex-[1_1_160px]">
                  <Link
                    href={href(`/funds/${r.fund_id}`)}
                    className="text-[15px] font-bold break-words hover:underline"
                  >
                    {r.fund_name}
                  </Link>
                  {r.due_at && (
                    <p className="text-xs font-medium text-muted-foreground">
                      {displayDue(r.effective_due_at ?? r.due_at)}
                    </p>
                  )}
                </div>
                <DueBadge dueAt={r.effective_due_at ?? r.due_at} />
                <span className="text-[15px] font-extrabold tabular-nums">
                  {money(r.owed)}
                </span>
                <ExtensionControl
                  row={r}
                  requests={requests}
                  preview={preview}
                  onChanged={onChanged}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Compact admin card: how much is still to collect and where. */
export function CollectionsCard({
  funds,
  href,
}: {
  funds: FundsData;
  href: Href;
}) {
  const top = funds.funds
    .filter(
      (f) =>
        f.in_summary &&
        f.still_to_collect !== null &&
        !isZeroAmount(f.still_to_collect),
    )
    .sort((a, b) => Number(b.still_to_collect) - Number(a.still_to_collect))
    .slice(0, 3);
  return (
    <section aria-label="Collections" className="ti-card min-w-0 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <IconBadge icon={HandCoins} tone="blue" />
        <Link
          href={href("/funds")}
          className="inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline"
        >
          View funds
        </Link>
      </div>
      <h2 className="mt-1 text-[13px] font-semibold text-muted-foreground">
        Collections
      </h2>
      <p className="mt-1.5 text-[28px] leading-tight font-extrabold tracking-[-0.02em] tabular-nums">
        {money(funds.totals.still_to_collect)}
      </p>
      <p className="mt-1 text-[13px] font-semibold text-muted-foreground">
        Total still to collect
      </p>
      {top.length ? (
        <ul className="mt-[18px] grid gap-3.5">
          {top.map((f) => (
            <li key={f.id}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <Link
                  href={href(`/funds/${f.id}`)}
                  className="min-w-0 text-[15px] font-bold break-words hover:underline"
                >
                  {f.name}
                </Link>
                <span className="text-[15px] font-extrabold tabular-nums">
                  {money(f.still_to_collect as string)}
                </span>
              </div>
              <ProgressBar
                collected={f.collected}
                expected={f.expected_total}
                label={f.name}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-[18px] text-[13px] font-medium text-muted-foreground">
          {funds.funds.length
            ? "Everything expected has been collected."
            : "No funds have been set up yet."}
        </p>
      )}
    </section>
  );
}

/** Per-fund dues of one member, for the member page. */
export function MemberDuesSection({
  person,
  funds,
  href,
}: {
  person: FundPersonRow | undefined;
  funds: FundView[];
  href: Href;
}) {
  const rows = funds.filter((f) => person && person.owed[f.id] != null);
  return (
    <Panel
      title="Dues"
      description="What this member still owes in each fund they are part of."
      className="mb-6"
    >
      {rows.length ? (
        <ul className="px-3.5 pb-4">
          {rows.map((f) => (
            <li
              key={f.id}
              className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl p-2.5 hover:bg-[#f7faf8]"
            >
              <Link
                href={href(`/funds/${f.id}`)}
                className="min-w-0 flex-1 text-[15px] font-bold break-words hover:underline"
              >
                {f.name}
              </Link>
              <OwedCell value={person?.owed[f.id]} />
            </li>
          ))}
          <li className="mt-1 flex items-center justify-between gap-3 border-t border-[#eff2f0] p-2.5 text-sm font-extrabold">
            <span>Still owed</span>
            <span className="tabular-nums">
              {money(person?.still_owed ?? "0.00")}
            </span>
          </li>
        </ul>
      ) : (
        <EmptyState
          icon={Wallet}
          title="No dues"
          description="This member is not part of any fund."
        />
      )}
    </Panel>
  );
}
