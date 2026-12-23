"use client";
import Link from "next/link";
import { useState } from "react";
import { Download, Search, Wallet } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  AdminBalancesView,
  BalanceFigures,
  MyBalanceView,
} from "@/lib/contracts";
import { displayDate, money } from "@/lib/money";
import {
  Badge,
  EmptyState,
  Field,
  IconBadge,
  MoneyText,
  Pagination,
  Panel,
} from "./primitives";

const unsigned = (value: string) => value.replace(/^-/, "");

/** The balance in words; the colour only repeats what the text says. */
export function balanceSentence(value: string) {
  return value.startsWith("-")
    ? `You need to pay ${money(unsigned(value))}`
    : `You have ${money(value)} left`;
}

/** Another member's balance, for tables: "PKR 100.00 left" or "To pay PKR 100.00". */
export function BalanceText({ value }: { value: string }) {
  return value.startsWith("-") ? (
    <span className="font-extrabold text-soft-red-ink tabular-nums">
      To pay {money(unsigned(value))}
    </span>
  ) : (
    <span className="font-extrabold text-brand-ink tabular-nums">
      {money(value)} left
    </span>
  );
}

function Figures({ figures }: { figures: BalanceFigures }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-3">
      {(
        [
          ["Deposits", figures.deposits],
          ["Own money paid", figures.own_money],
          ["My shares", figures.shares],
        ] as const
      ).map(([label, value]) => (
        <div key={label} className="min-w-0 rounded-2xl bg-soft-grey p-3.5">
          <dt className="text-xs font-semibold text-muted-foreground">
            {label}
          </dt>
          <dd className="mt-1 text-[17px] break-words">
            <MoneyText value={value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function MyBalanceCard({
  balance,
  href,
}: {
  balance: MyBalanceView;
  href?: (path: string) => string;
}) {
  const owes = balance.balance.startsWith("-");
  return (
    <section aria-label="My balance" className="ti-card mb-7 min-w-0 p-6">
      <div className="mb-5 flex flex-wrap items-center gap-4">
        <IconBadge icon={Wallet} tone={owes ? "red" : "green"} />
        <div className="min-w-0 flex-[1_1_200px]">
          <h2 className="text-[13px] font-semibold text-muted-foreground">
            My balance
          </h2>
          <p
            className={`mt-1 text-[24px] leading-tight font-extrabold break-words tabular-nums ${owes ? "text-soft-red-ink" : "text-brand-ink"}`}
          >
            {balanceSentence(balance.balance)}
          </p>
        </div>
        {href && (
          <Link
            href={href("/balance")}
            className="inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline"
          >
            View details
          </Link>
        )}
      </div>
      <Figures figures={balance} />
    </section>
  );
}

export function MyBalanceScreen({
  balance,
  page,
  onPage,
}: {
  balance: MyBalanceView;
  page: number;
  onPage: (page: number) => void;
}) {
  const { purchases } = balance;
  return (
    <>
      <MyBalanceCard balance={balance} />
      <Panel
        title="My purchases"
        description="Team purchases you have a share of or paid for."
      >
        {purchases.items.length ? (
          <ul className="grid gap-3 px-6 pb-5">
            {purchases.items.map((p) => (
              <li key={p.id} className="rounded-2xl border border-line p-4">
                <p className="font-bold break-words">{p.title}</p>
                <p className="text-[13px] text-muted-foreground">
                  {displayDate(p.business_date)}
                </p>
                <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
                  {(
                    [
                      ["Cost", p.cost],
                      ["My share", p.my_share],
                      ["I paid", p.my_paid],
                    ] as const
                  ).map(([label, value]) => (
                    <div
                      key={label}
                      className="flex justify-between gap-3 sm:block"
                    >
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd>
                        <MoneyText value={value} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No purchases yet"
            description="Purchases you share or pay for will appear here."
          />
        )}
        <Pagination page={page} total={purchases.total} onChange={onPage} />
      </Panel>
    </>
  );
}

export function MemberBalancesScreen({
  data,
  preview,
}: {
  data: AdminBalancesView;
  preview: boolean;
}) {
  const [search, setSearch] = useState("");
  const rows = data.members.filter((m) =>
    `${m.name} ${m.group_name}`.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <dl className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-4">
        {(
          [
            ["Team fund cash", money(data.team_fund_cash)],
            ["All member balances", money(data.totals.balance)],
            ["Total shares", money(data.totals.shares)],
            [
              "Waiting for members",
              `${data.waiting.count} not joined · ${money(data.waiting.shares)}`,
            ],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="ti-card min-w-0 p-5">
            <dt className="text-[13px] font-semibold text-muted-foreground">
              {label}
            </dt>
            <dd className="mt-1 text-[18px] font-extrabold break-words tabular-nums">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <Panel
        title="Member balances"
        description="Deposits plus own money paid, minus shares of purchases."
        action={
          preview ? (
            <Button variant="outline" disabled title="Not available in preview">
              <Download aria-hidden />
              Export (CSV)
            </Button>
          ) : (
            <a
              href="/api/v1/admin/balances/export.csv"
              download
              className={buttonVariants({ variant: "outline" })}
            >
              <Download aria-hidden />
              Export (CSV)
            </a>
          )
        }
      >
        <div className="max-w-sm px-6 pb-4">
          <Field id="balance-search" label="Search members">
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-faint"
              />
              <Input
                id="balance-search"
                className="rounded-full pl-11"
                placeholder="Name or group"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </Field>
        </div>
        {rows.length ? (
          <ul className="grid gap-3 px-6 pb-6">
            {rows.map((m) => (
              <li
                key={m.member_id}
                className="rounded-2xl border border-line p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 font-bold break-words">{m.name}</p>
                  <BalanceText value={m.balance} />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  <Badge>{m.group_name}</Badge>
                  <span>Deposits {money(m.deposits)}</span>
                  <span>Own money {money(m.own_money)}</span>
                  <span>Shares {money(m.shares)}</span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No members found"
            description="Try another name."
          />
        )}
      </Panel>
    </>
  );
}
