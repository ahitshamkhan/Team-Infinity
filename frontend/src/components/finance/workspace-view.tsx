"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import {
  ArrowDown,
  Heart,
  ReceiptText,
  Wallet,
  RefreshCw,
  ArrowRight,
  Clock,
  Plus,
  Users,
  Search,
  UserCheck,
  UsersRound,
  Layers,
  History,
  Coins,
} from "lucide-react";
import type {
  ApprovalsTab,
  Audience,
  FeedbackStatus,
  PreviewAudience,
  Screen,
  SelfView,
  TransactionView,
  WorkspaceData,
} from "@/lib/contracts";
import { screenTitles } from "@/lib/contracts";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { PortalShell } from "./portal-shell";
import {
  Panel,
  PageHeading,
  SummaryCard,
  Field,
  Pagination,
  EmptyState,
  IconBadge,
  MoneyText,
  Avatar,
  Badge,
} from "./primitives";
import { businessToday, displayDate, money } from "@/lib/money";
import { TransactionTable } from "./transaction-table";
import { TransactionFilters, type Filters } from "./transaction-filters";
import { MemberTable, GroupTable, TeamLead } from "./roster-tables";
import { ApprovalTable, AuditTable } from "./admin-tables";
import { AdminActionDialog, type AdminAction } from "./admin-dialogs";
import {
  CorrectionDialog,
  FinancialFormPanel,
  type WriteAttempt,
} from "./financial-forms";
import { AccountPanel } from "./account-panel";
import { ActivityTimeline } from "./activity-timeline";
import {
  CollectionsCard,
  FundDetailScreen,
  FundsScreen,
  MemberDuesSection,
  MyDuesCard,
  PeopleDuesScreen,
} from "./fund-screens";
import { ManageFundsPanel } from "./fund-admin";
import { NoticeCards, NoticeSlim } from "./notice-banner";
import { UpcomingPurchasesCard } from "./upcoming-purchases";
import { NotificationBell, NotificationsScreen } from "./notifications-ui";
import { ManageNoticesPanel } from "./notice-admin";
import { ExtensionsPanel } from "./extension-admin";
import { FeedbackScreen } from "./feedback-ui";
import { FeedbackInboxPanel } from "./feedback-admin";
import { ManagedGroupsScreen, RolesPanel } from "./roles-ui";
import {
  MemberBalancesScreen,
  MyBalanceCard,
  MyBalanceScreen,
} from "./balance-screens";
import { GroupApprovalsScreen, GroupRecordsSection } from "./group-records";

const blankNotices = { items: [], total: 0, page: 1, page_size: 25 };
export type ViewQuery = {
  filters: Filters;
  page: number;
  search: string;
  group: string;
  registrationStatus: string;
  feedbackStatus: FeedbackStatus;
  operation: string;
  entityType: string;
  actorId: string;
  entityId: string;
  auditFrom: string;
  auditTo: string;
  approvalsView: ApprovalsTab;
};
export function WorkspaceView({
  screen,
  id,
  path,
  data,
  profile,
  preview = false,
  audience,
  groupAdmin = false,
  href,
  onAudience,
  onLogout,
  onRefresh,
  query,
  onQuery,
  viewSwitch,
}: {
  viewSwitch?: { value: Audience; onChange: (value: Audience) => void };
  screen: Screen;
  id?: string;
  path: string;
  data: WorkspaceData;
  profile: SelfView;
  preview?: boolean;
  audience: Audience;
  /** The viewer is a group admin and is not in member view. */
  groupAdmin?: boolean;
  href: (s: string) => string;
  onAudience?: (a: PreviewAudience) => void;
  onLogout: () => void;
  onRefresh: () => void;
  query: ViewQuery;
  onQuery: (q: ViewQuery) => void;
}) {
  const correctionAttempts = useRef(new Map<string, WriteAttempt>());
  function getCorrectionAttempt(id: string, operation: string) {
    const key = `${id}:${operation}`;
    let attempt = correctionAttempts.current.get(key);
    if (!attempt) {
      attempt = { key: null, body: "", uncertain: false };
      correctionAttempts.current.set(key, attempt);
    }
    return attempt;
  }
  const [correction, setCorrection] = useState<TransactionView | null>(null);
  const [action, setAction] = useState<AdminAction | null>(null);
  const [notice, setNotice] = useState("");
  const saved = (message?: string) => {
    setNotice(message ?? "Changes saved.");
    onRefresh();
  };
  const admin = audience === "admin";
  const roleLabel = admin
    ? "Super admin"
    : groupAdmin
      ? "Group admin"
      : data.groups.some((g) => g.team_lead?.id === profile.member_id)
        ? "Team lead"
        : "Member";
  const update = (changes: Partial<ViewQuery>) =>
    onQuery({ ...query, ...changes, page: changes.page ?? 1 });
  const member = data.members.find((m) => m.id === id);
  const group = data.groups.find((g) => g.id === id);
  const members = data.members.filter(
    (m) =>
      m.name.toLowerCase().includes(query.search.toLowerCase()) &&
      (!query.group || m.current_group.id === query.group),
  );
  const groups = data.groups.filter((g) =>
    (g.name + " " + g.code).toLowerCase().includes(query.search.toLowerCase()),
  );
  const financial = [
    "ledger",
    "deposits",
    "expenses",
    "record-deposit",
    "record-expense",
    "member-detail",
    "group-detail",
    "fund-detail",
  ].includes(screen);
  const kind = screen.includes("deposit")
    ? "deposit"
    : screen.includes("expense")
      ? "expense"
      : undefined;
  const overview = screen === "overview" || screen === "admin";
  const description = overview
    ? "One shared fund. A clear view of contributions, expenditure and the balance available to the team."
    : screen === "funds"
      ? "Every fund and collection with what is expected, collected, spent and still to collect."
      : screen === "fund-detail"
        ? "Who owes this fund, what has been paid and every record that belongs to it."
        : screen === "people-dues"
          ? "What each person still owes, fund by fund."
          : screen === "manage-funds"
            ? "Create and adjust funds, per-person amounts, due dates and who each one applies to."
            : screen === "notifications"
              ? "Notices, payments and extension decisions sent to you."
              : screen === "manage-notices"
                ? "Post reminders about payments and purchases, and archive them when they are done."
                : screen === "extensions"
                  ? "Review requests for more time to pay a fund."
                  : screen === "feedback"
                    ? "Send feedback to the super admin and follow the replies."
                    : screen === "feedback-inbox"
                      ? "Feedback sent by members, with your status and reply."
                      : screen === "roles"
                        ? "Choose the two group admins and a team lead for each group."
                        : screen === "managed-groups"
                          ? "The groups in your care, with their team lead and members."
                          : screen === "my-balance"
                            ? "What you have left, or need to pay, after your share of team purchases."
                            : screen === "member-balances"
                              ? "What every member has left or needs to pay."
                              : screen === "group-approvals"
                                ? "Deposits and purchases that team leads sent for approval."
                                : screen === "members" ||
                                    screen === "manage-members"
                                  ? "Current roster assignments and active contributions. Expenses never reduce individual contributions."
                                  : screen === "groups" ||
                                      screen === "manage-groups"
                                    ? "Ten technical groups, one collective fund. Historical attribution stays with each transaction."
                                    : screen === "approvals"
                                      ? "Review verified applicants and link each approved account to one authorized roster member."
                                      : screen === "audit"
                                        ? "Trace account, roster and financial changes. Audit records cannot be edited here."
                                        : screen === "account"
                                          ? "Manage your password and sessions securely."
                                          : "Shared financial records, with original attribution and a traceable correction history.";
  const isZero = (value: string) => /^-?0+(\.0+)?$/.test(value);
  const karachi = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", {
      ...options,
      timeZone: "Asia/Karachi",
    }).format(new Date());
  const hour = Number(karachi({ hour: "2-digit", hourCycle: "h23" }));
  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const faces = data.members.slice(0, 4);
  const others = data.summary.member_count - faces.length;
  const mine = data.members.find((m) => m.id === profile.member_id);
  const fundList = data.funds?.funds ?? [];
  const fund =
    screen === "fund-detail" ? fundList.find((f) => f.id === id) : undefined;
  const myDeposits = data.transactions.items
    .filter(
      (t) =>
        t.kind === "deposit" &&
        t.status === "active" &&
        t.member_id === mine?.id,
    )
    .slice(0, 3);
  const greetingRow = (
    <section className="ti-card mb-7 flex flex-wrap items-center justify-between gap-3 p-6">
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-muted-foreground">
          {karachi({ weekday: "long" })}, {displayDate(businessToday())}
        </p>
        <p className="mt-1.5 text-[22px] font-extrabold break-words">
          {greeting}, {profile.name.trim().split(/\s+/)[0]}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2.5 text-[13px] font-bold text-muted-foreground">
        {faces.length > 0 && (
          <span aria-hidden className="flex items-center pl-2">
            {faces.map((m) => (
              <span
                key={m.id}
                title={m.name}
                className="-ml-2 flex rounded-full ring-[3px] ring-card"
              >
                <Avatar name={m.name} size={32} src={m.avatar_url} />
              </span>
            ))}
            {others > 0 && (
              <span className="-ml-2 flex size-8 items-center justify-center rounded-full bg-soft-grey text-[11px] font-extrabold ring-[3px] ring-card">
                +{others}
              </span>
            )}
          </span>
        )}
        <span>
          {data.summary.member_count} members · {data.summary.group_count}{" "}
          groups
        </span>
      </div>
    </section>
  );
  const metrics = (
    <div className="mb-7 grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-5">
      <SummaryCard
        label="Total deposits"
        value={data.summary.total_deposits}
        note={
          isZero(data.summary.total_deposits)
            ? "No deposits yet"
            : "Active verified contributions"
        }
        icon={ArrowDown}
      />
      <section
        aria-label="Total expenses"
        className="ti-card ti-card-hover flex min-w-0 flex-col gap-[18px] p-6"
      >
        <IconBadge icon={ReceiptText} tone="orange" />
        <div>
          <p className="text-[13px] font-semibold text-muted-foreground">
            Total expenses
          </p>
          <p className="mt-1.5 text-[28px] leading-tight font-extrabold tracking-[-0.02em] whitespace-nowrap tabular-nums">
            {money(data.summary.total_expenses)}
          </p>
          <p className="mt-1.5 text-[13px] font-semibold text-muted-foreground">
            {isZero(data.summary.total_expenses)
              ? "No expenses yet"
              : "Active collective and group expenses"}
          </p>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            incl. {money(data.summary.collective_category_expenses)} collective
          </p>
        </div>
      </section>
      <SummaryCard
        label="Collective balance"
        value={data.summary.collective_balance}
        note="Deposits minus expenses paid by the team fund"
        icon={Wallet}
        featured
      />
    </div>
  );
  const contribution = mine && (
    <section
      aria-label="My contribution"
      className="ti-card min-w-0 p-6 xl:order-last"
    >
      {!myDeposits.length && isZero(mine.contribution) ? (
        <EmptyState
          icon={Heart}
          title="No deposits from you yet"
          description="Hand your contribution to an admin. They record it and it shows up here."
        />
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            {(mine.avatar_url ?? profile.avatar_url) ? (
              <Avatar
                name={mine.name}
                size={48}
                src={mine.avatar_url ?? profile.avatar_url}
              />
            ) : (
              <IconBadge icon={Heart} />
            )}
            <Badge tone="success">{mine.current_group.name}</Badge>
          </div>
          <h2 className="mt-[18px] text-[13px] font-semibold text-muted-foreground">
            My contribution
          </h2>
          <p className="mt-1.5 text-[32px] leading-tight font-extrabold tracking-[-0.02em] break-words text-brand-ink tabular-nums">
            {money(mine.contribution)}
          </p>
          {myDeposits.length ? (
            <ol className="mt-[18px] grid gap-4">
              {myDeposits.map((t) => (
                <li key={t.id} className="flex items-center gap-3.5">
                  <IconBadge icon={ArrowDown} size={36} />
                  <div className="min-w-0">
                    <p className="text-[15px] font-bold tabular-nums">
                      {money(t.amount)}
                    </p>
                    <p className="text-[13px] font-medium text-muted-foreground">
                      {displayDate(t.business_date)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-[18px] text-[13px] font-medium text-muted-foreground">
              None of your deposits are among the latest records. See the ledger
              for earlier ones.
            </p>
          )}
        </>
      )}
    </section>
  );
  // The server sends null totals for a group whose money is private to you.
  const privateGroup = group?.contribution === null;
  const groupMembers = data.members.filter(
    (m) => m.current_group.id === group?.id,
  );
  // The loaded rows follow the history filters and page, so "newest" can only
  // be claimed for the unfiltered first page.
  const filtered = query.page > 1 || Object.values(query.filters).some(Boolean);
  const lastExpense = filtered
    ? undefined
    : data.transactions.items
        .filter((t) => t.kind === "expense" && t.status === "active")
        .sort(
          (a, b) =>
            b.business_date.localeCompare(a.business_date) ||
            b.created_at.localeCompare(a.created_at),
        )[0];
  const addExpense = admin && (
    <Link href={href("/admin/expenses")} className={buttonVariants()}>
      <Plus aria-hidden />
      Add group expense
    </Link>
  );
  const history = financial && (
    <Panel
      title={
        kind === "deposit"
          ? "Deposit history"
          : kind === "expense"
            ? "Expense history"
            : "Transaction history"
      }
      description="Dates use Asia/Karachi. Totals are not recalculated from filtered or paginated rows."
    >
      <TransactionFilters
        filters={query.filters}
        onChange={(filters) => update({ filters })}
        members={data.members}
        groups={data.groups.filter((g) => g.contribution !== null)}
        fixedKind={kind}
        fixedMember={screen === "member-detail" ? id : undefined}
        fixedGroup={screen === "group-detail" ? id : undefined}
      />
      <TransactionTable
        rows={data.transactions.items}
        canCorrect={admin}
        onCorrect={setCorrection}
      />
      <Pagination
        page={query.page}
        total={data.transactions.total}
        onChange={(page) => update({ page })}
      />
    </Panel>
  );
  return (
    <PortalShell
      path={path}
      title={screenTitles[screen]}
      profile={profile}
      audience={audience}
      groupAdmin={groupAdmin}
      roleLabel={roleLabel}
      preview={preview}
      href={href}
      onAudience={onAudience}
      onLogout={onLogout}
      viewSwitch={viewSwitch}
      myGroupId={mine?.current_group.id}
      pendingExtensions={
        data.pendingExtensions ??
        data.extensions?.items.filter((r) => r.status === "pending").length ??
        0
      }
      bell={
        <NotificationBell
          href={href}
          preview={preview}
          sample={data.notifications?.items}
        />
      }
      banner={
        !overview && screen !== "notifications" ? (
          <NoticeSlim data={data} memberId={profile.member_id} href={href} />
        ) : undefined
      }
    >
      <PageHeading
        title={
          screen === "member-detail"
            ? member?.name || "Member record"
            : screen === "group-detail"
              ? group?.name || "Group record"
              : screen === "fund-detail"
                ? fund?.name || "Fund record"
                : screenTitles[screen]
        }
        description={description}
        action={
          <div className="flex flex-wrap gap-3">
            {screen === "group-detail" && group && addExpense}
            <Button variant="outline" onClick={onRefresh}>
              <RefreshCw aria-hidden className="size-4" />
              Refresh
            </Button>
          </div>
        }
      />
      {overview && (
        <>
          <NoticeCards data={data} memberId={profile.member_id} />
          {greetingRow}
          {metrics}
          {screen === "overview" && data.myBalance && (
            <MyBalanceCard balance={data.myBalance} href={href} />
          )}
          {screen === "admin" && (
            <Panel
              title="Administration"
              description="Verify evidence externally before recording financial changes."
              className="mb-7"
            >
              <div className="grid gap-4 px-6 pb-6 sm:grid-cols-2 xl:grid-cols-3">
                {(
                  [
                    [
                      "/admin/approvals",
                      "Review registrations",
                      UserCheck,
                      "amber",
                    ],
                    ["/admin/deposits", "Record deposit", ArrowDown, "green"],
                    [
                      "/admin/expenses",
                      "Record expense",
                      ReceiptText,
                      "orange",
                    ],
                    ["/admin/funds", "Manage funds", Coins, "green"],
                    ["/admin/members", "Manage roster", UsersRound, "blue"],
                    ["/admin/groups", "Manage groups", Layers, "grey"],
                    ["/admin/audit", "Inspect audit history", History, "blue"],
                  ] as const
                ).map(([route, label, icon, tone]) => (
                  <Link
                    key={route}
                    href={href(route)}
                    className="ti-card ti-card-hover flex min-w-0 items-center gap-4 border border-line p-5 text-[15px] font-bold text-foreground"
                  >
                    <IconBadge icon={icon} tone={tone} />
                    <span className="min-w-0 flex-1 break-words">{label}</span>
                    <ArrowRight
                      aria-hidden
                      className="size-4 shrink-0 text-faint"
                    />
                  </Link>
                ))}
              </div>
            </Panel>
          )}
          <UpcomingPurchasesCard
            notices={data.notices?.items ?? []}
            dues={data.dues}
            preview={preview}
            onChanged={onRefresh}
          />
          {((profile.member_id && data.dues) || (admin && data.funds)) && (
            <div
              className={`mb-7 grid items-start gap-5 ${
                profile.member_id && data.dues && admin && data.funds
                  ? "lg:grid-cols-2"
                  : ""
              }`}
            >
              {profile.member_id && data.dues && (
                <MyDuesCard
                  dues={data.dues}
                  hasFunds={fundList.length > 0}
                  href={href}
                  requests={data.myExtensions?.items ?? []}
                  preview={preview}
                  onChanged={onRefresh}
                />
              )}
              {admin && data.funds && (
                <CollectionsCard funds={data.funds} href={href} />
              )}
            </div>
          )}
          <div
            className={`mb-7 grid items-start gap-5 ${
              mine ? "xl:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]" : ""
            }`}
          >
            {contribution}
            <Panel
              title="Recent activity"
              description="Latest records, including corrections. Summary cards include active records only."
              action={
                <Link
                  href={href("/ledger")}
                  className="inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline"
                >
                  View ledger
                </Link>
              }
            >
              <ActivityTimeline
                rows={data.transactions.items.slice(0, 5)}
                members={data.members}
              />
            </Panel>
          </div>
          <Panel
            title="Group finance"
            description="Contributions and expenditure in the team fund. Each group's totals are private to that group."
          >
            <GroupTable groups={data.groups} href={href} />
          </Panel>
        </>
      )}
      {notice && (
        <p
          role="status"
          className="mb-5 rounded-[18px] bg-soft-green px-5 py-3.5 text-sm font-semibold text-brand-ink"
        >
          {notice}
        </p>
      )}
      {(screen === "groups" || screen === "manage-groups") && (
        <div className="grid gap-5">
          <h2 className="text-xl font-extrabold tracking-tight">
            {screenTitles[screen]}
          </h2>
          <div className="max-w-sm">
            <Field label="Search groups" id="roster-search">
              <Input
                id="roster-search"
                placeholder="Search by name"
                value={query.search}
                onChange={(e) => update({ search: e.target.value })}
              />
            </Field>
          </div>
          <GroupTable
            groups={groups}
            href={href}
            members={data.members}
            ownGroupId={mine?.current_group.id}
            onEdit={
              admin && screen === "manage-groups"
                ? (g) => setAction({ kind: "group", record: g })
                : undefined
            }
            emptyAction={
              screen === "groups" && admin && !data.groups.length ? (
                <Link href={href("/admin/groups")} className={buttonVariants()}>
                  <Plus aria-hidden />
                  Create group
                </Link>
              ) : undefined
            }
          />
        </div>
      )}
      {["members", "manage-members"].includes(screen) && (
        <Panel title={screenTitles[screen]}>
          <div className="grid gap-4 px-6 pb-5 sm:grid-cols-2">
            <Field label="Search members" id="roster-search">
              <div className="relative">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-faint"
                />
                <Input
                  id="roster-search"
                  className="rounded-full pl-11"
                  placeholder="Search by name"
                  value={query.search}
                  onChange={(e) => update({ search: e.target.value })}
                />
              </div>
            </Field>
            <Field label="Current group" id="roster-group">
              <Select
                id="roster-group"
                value={query.group}
                onChange={(e) => update({ group: e.target.value })}
              >
                <option value="">All groups</option>
                {data.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.code} · {g.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <MemberTable
            members={members}
            href={href}
            onEdit={
              admin && screen === "manage-members"
                ? (m) => setAction({ kind: "member", record: m })
                : undefined
            }
            onRemove={
              admin && screen === "manage-members"
                ? (m) => setAction({ kind: "remove", record: m })
                : undefined
            }
            showAccount={admin}
          />
          {screen === "manage-members" && (
            <div className="border-t border-line px-6 py-5 text-sm text-muted-foreground">
              Account suspension and restoration are available in{" "}
              <Link
                className="font-medium text-primary underline"
                href={href("/admin/approvals")}
              >
                registration and account administration
              </Link>
              . Group admins and team leads are chosen on the{" "}
              <Link
                className="font-medium text-primary underline"
                href={href("/admin/roles")}
              >
                Roles page
              </Link>
              .
            </div>
          )}
        </Panel>
      )}
      {screen === "member-detail" &&
        (member ? (
          <>
            <Panel title="Member contribution" className="mb-5">
              <div className="flex flex-col items-center gap-3 px-6 pb-6 text-center">
                <Avatar name={member.name} size={96} src={member.avatar_url} />
                <p className="text-2xl font-extrabold break-words">
                  {member.name}
                </p>
                <div>
                  <p className="text-[13px] font-semibold text-muted-foreground">
                    Current group
                  </p>
                  <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                    <Link
                      className="text-[15px] font-bold text-primary hover:underline"
                      href={href(`/groups/${member.current_group.id}`)}
                    >
                      {member.current_group.name}
                    </Link>
                    <Badge>{member.current_group.code}</Badge>
                  </div>
                </div>
              </div>
            </Panel>
            <section className="ti-card mb-6 flex flex-wrap items-center gap-4 p-6">
              <IconBadge icon={ArrowDown} size={52} />
              <div className="min-w-0 flex-[1_1_220px]">
                <p className="text-[13px] font-semibold text-muted-foreground">
                  Active contributions
                </p>
                <p className="mt-1 text-[32px] leading-tight font-extrabold tracking-[-0.02em] break-words text-brand-ink tabular-nums">
                  {money(member.contribution)}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Expenses shown below are associated context only. They are
                  never deducted from this contribution.
                </p>
              </div>
            </section>
            {data.funds && (
              <MemberDuesSection
                person={data.peopleDues?.people.find(
                  (p) => p.member_id === member.id,
                )}
                funds={data.funds.funds}
                href={href}
              />
            )}
          </>
        ) : (
          <div className="ti-card mb-6">
            <EmptyState
              title="Member not found"
              action={
                <Link
                  href={href("/members")}
                  className={buttonVariants({ variant: "outline" })}
                >
                  Back to members
                </Link>
              }
            />
          </div>
        ))}
      {screen === "group-detail" &&
        (group ? (
          <>
            <div className="-mt-4 mb-6">
              <TeamLead lead={group.team_lead} />
            </div>
            <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-4">
              {[
                {
                  label: "Historical group contributions",
                  value:
                    group.contribution === null
                      ? "Private"
                      : money(group.contribution),
                  note: "Active deposits attributed at recording",
                  icon: ArrowDown,
                  tone: "green" as const,
                  valueClass: "text-brand-ink",
                },
                {
                  label: "Historical group expenditure",
                  value:
                    group.expenditure === null
                      ? "Private"
                      : money(group.expenditure),
                  note: "Active expenses assigned to this group",
                  icon: ReceiptText,
                  tone: "orange" as const,
                },
                {
                  label: "Members",
                  value: String(groupMembers.length),
                  note: "in this group",
                  icon: Users,
                  tone: "blue" as const,
                },
                {
                  label: "Last expense",
                  value: lastExpense
                    ? displayDate(lastExpense.business_date)
                    : "—",
                  note: privateGroup
                    ? "private"
                    : lastExpense
                      ? lastExpense.title || "Expense"
                      : filtered
                        ? "clear history filters to see"
                        : isZero(group.expenditure ?? "0")
                          ? "none yet"
                          : "not in the latest records",
                  icon: Clock,
                  tone: "grey" as const,
                },
              ].map((tile) => (
                <section
                  key={tile.label}
                  aria-label={tile.label}
                  className="ti-card flex min-w-0 flex-col items-start gap-3 p-4 sm:flex-row sm:items-center sm:p-5"
                >
                  <IconBadge icon={tile.icon} tone={tile.tone} />
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-muted-foreground">
                      {tile.label}
                    </p>
                    <p
                      className={`mt-1 text-[17px] font-extrabold break-words tabular-nums sm:text-[20px] ${tile.valueClass ?? ""}`}
                    >
                      {tile.value}
                    </p>
                    <p className="mt-0.5 text-xs font-semibold break-words text-muted-foreground">
                      {tile.note}
                    </p>
                  </div>
                </section>
              ))}
            </div>
            {data.groupRecords === null && (
              <Panel title="Group money" className="mb-6">
                <div className="flex flex-wrap items-center gap-3 px-6 pb-6">
                  <p role="alert" className="text-sm font-semibold">
                    Group money and records could not be loaded.
                  </p>
                  <Button variant="outline" size="sm" onClick={onRefresh}>
                    Retry
                  </Button>
                </div>
              </Panel>
            )}
            {data.groupRecords?.group_id === group.id && (
              <GroupRecordsSection
                data={data.groupRecords}
                preview={preview}
                onSaved={saved}
              />
            )}
            <div className="mb-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(300px,1fr)]">
              <div className="min-w-0">
                {privateGroup ? (
                  <Panel title="Transaction history">
                    <EmptyState
                      title="Private"
                      description="Only this group, its group admin and the super admin can see its money."
                    />
                  </Panel>
                ) : (
                  history
                )}
              </div>
              <Panel title="Current group members">
                {groupMembers.length ? (
                  <ul className="px-3.5 pb-4">
                    {groupMembers.map((m) => (
                      <li key={m.id}>
                        <Link
                          href={href(`/members/${m.id}`)}
                          className="flex min-h-11 flex-wrap items-center gap-3 rounded-2xl p-2.5 hover:bg-row-hover"
                        >
                          <Avatar name={m.name} size={42} src={m.avatar_url} />
                          <span className="min-w-0 flex-1 text-[15px] font-bold break-words">
                            {m.name}
                          </span>
                          {!privateGroup && (
                            <span className="text-[15px] text-brand-ink">
                              <MoneyText value={m.contribution} />
                            </span>
                          )}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    title="No members found"
                    description="Try a first name or another group."
                  />
                )}
              </Panel>
            </div>
          </>
        ) : (
          <div className="ti-card">
            <EmptyState
              title="Group not found"
              action={
                <Link
                  href={href("/groups")}
                  className={buttonVariants({ variant: "outline" })}
                >
                  Back to groups
                </Link>
              }
            />
          </div>
        ))}
      {screen === "funds" &&
        (data.funds ? (
          <FundsScreen
            funds={data.funds}
            summary={data.summary}
            href={href}
            preview={preview}
          />
        ) : null)}
      {screen === "people-dues" && data.peopleDues && (
        <PeopleDuesScreen
          data={data.peopleDues}
          href={href}
          preview={preview}
        />
      )}
      {screen === "fund-detail" && (
        <FundDetailScreen
          fund={fund}
          people={data.peopleDues?.people ?? []}
          href={href}
          history={history}
        />
      )}
      {admin && screen === "manage-funds" && (
        <ManageFundsPanel
          funds={fundList}
          members={data.members}
          preview={preview}
          onSaved={saved}
        />
      )}
      {screen === "notifications" && (
        <NotificationsScreen
          href={href}
          preview={preview}
          sample={data.notifications?.items}
        />
      )}
      {admin && screen === "manage-notices" && (
        <ManageNoticesPanel
          notices={data.notices ?? blankNotices}
          funds={fundList}
          groups={data.groups}
          memberTotal={data.members.length}
          preview={preview}
          onSaved={saved}
        />
      )}
      {admin && screen === "extensions" && (
        <ExtensionsPanel
          requests={data.extensions ?? blankNotices}
          funds={fundList}
          peopleDues={data.peopleDues}
          avatars={Object.fromEntries(
            data.members.map((m) => [m.id, m.avatar_url]),
          )}
          preview={preview}
          onSaved={saved}
        />
      )}
      {screen === "feedback" && (
        <FeedbackScreen
          mine={data.myFeedback}
          page={query.page}
          preview={preview}
          onPage={(page) => update({ page })}
          onSent={() => {
            if (query.page > 1) update({ page: 1 });
            saved("Feedback sent.");
          }}
          onDeleted={() => {
            // The last row of a later page is gone: step back one page.
            if (query.page > 1 && data.myFeedback?.items.length === 1)
              update({ page: query.page - 1 });
            saved("Feedback deleted.");
          }}
          onRetry={onRefresh}
        />
      )}
      {admin && screen === "roles" && data.roles && (
        <RolesPanel roles={data.roles} preview={preview} onSaved={saved} />
      )}
      {(admin || groupAdmin) &&
        screen === "managed-groups" &&
        data.managedGroups && (
          <ManagedGroupsScreen groups={data.managedGroups} href={href} />
        )}
      {screen === "my-balance" && data.myBalance && (
        <MyBalanceScreen
          balance={data.myBalance}
          page={query.page}
          onPage={(page) => update({ page })}
        />
      )}
      {(admin || groupAdmin) &&
        screen === "group-approvals" &&
        data.approvals && (
          <GroupApprovalsScreen
            data={data.approvals}
            tab={query.approvalsView}
            page={query.page}
            href={href}
            preview={preview}
            onView={(approvalsView, page) => update({ approvalsView, page })}
            onSaved={saved}
          />
        )}
      {admin && screen === "member-balances" && data.adminBalances && (
        <MemberBalancesScreen data={data.adminBalances} preview={preview} />
      )}
      {admin && screen === "feedback-inbox" && (
        <FeedbackInboxPanel
          inbox={data.feedbackInbox}
          status={query.feedbackStatus}
          page={query.page}
          preview={preview}
          onView={(feedbackStatus, page) => update({ feedbackStatus, page })}
          onSaved={() => saved("Feedback updated.")}
          onRetry={onRefresh}
        />
      )}
      {admin &&
        (screen === "record-deposit" || screen === "record-expense") && (
          <div className="mb-7 max-w-3xl">
            <FinancialFormPanel
              kind={screen === "record-deposit" ? "deposit" : "expense"}
              members={data.members}
              groups={data.groups}
              funds={fundList}
              preview={preview}
              onSaved={onRefresh}
            />
          </div>
        )}
      {screen !== "group-detail" &&
        screen !== "fund-detail" &&
        screen !== "funds" &&
        screen !== "people-dues" &&
        screen !== "notifications" &&
        screen !== "manage-notices" &&
        screen !== "extensions" &&
        screen !== "my-balance" &&
        screen !== "member-balances" &&
        screen !== "group-approvals" &&
        history}
      {screen === "approvals" && admin && (
        <Panel title="Registrations and account access">
          <div className="grid gap-4 px-6 pb-5 sm:grid-cols-2">
            <Field label="Search applicants" id="applicant-search">
              <div className="relative">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-faint"
                />
                <Input
                  id="applicant-search"
                  className="rounded-full pl-11"
                  value={query.search}
                  onChange={(e) => update({ search: e.target.value })}
                  placeholder="Name or email"
                />
              </div>
            </Field>
            <Field label="Account status" id="registration-status">
              <Select
                id="registration-status"
                value={query.registrationStatus}
                onChange={(e) => update({ registrationStatus: e.target.value })}
              >
                {[
                  "pending",
                  "unverified",
                  "approved",
                  "rejected",
                  "suspended",
                ].map((s) => (
                  <option key={s} value={s}>
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <ApprovalTable rows={data.registrations.items} onAction={setAction} />
          <Pagination
            page={query.page}
            total={data.registrations.total}
            onChange={(page) => update({ page })}
          />
        </Panel>
      )}
      {screen === "audit" && admin && (
        <Panel title="Audit events">
          <div className="grid gap-4 px-6 pb-5 sm:grid-cols-2 xl:grid-cols-3">
            {(
              [
                {
                  key: "operation",
                  label: "Operation",
                  placeholder: "Exact operation",
                },
                {
                  key: "entityType",
                  label: "Entity type",
                  placeholder: "Exact entity type",
                },
                {
                  key: "actorId",
                  label: "Actor ID",
                  placeholder: "Exact actor UUID",
                },
                {
                  key: "entityId",
                  label: "Entity ID",
                  placeholder: "Exact entity UUID",
                },
                { key: "auditFrom", label: "From (UTC)", placeholder: "" },
                { key: "auditTo", label: "To (UTC)", placeholder: "" },
              ] as const
            ).map((f) => (
              <Field key={f.key} id={f.key} label={f.label}>
                <Input
                  id={f.key}
                  value={query[f.key]}
                  placeholder={f.placeholder}
                  type={f.key.startsWith("audit") ? "datetime-local" : "text"}
                  onChange={(e) => update({ [f.key]: e.target.value })}
                />
              </Field>
            ))}
          </div>
          <AuditTable rows={data.audits.items} />
          <Pagination
            page={query.page}
            total={data.audits.total}
            onChange={(page) => update({ page })}
          />
        </Panel>
      )}
      {screen === "account" && (
        <AccountPanel
          profile={profile}
          preview={preview}
          onRefresh={onRefresh}
          onLogout={onLogout}
        />
      )}
      {admin && correction && (
        <CorrectionDialog
          getAttempt={(operation) =>
            getCorrectionAttempt(correction.id, operation)
          }
          transaction={correction}
          onClose={() => setCorrection(null)}
          members={data.members}
          groups={data.groups}
          funds={fundList}
          preview={preview}
          onSaved={saved}
        />
      )}
      {admin && action && (
        <AdminActionDialog
          action={action}
          data={data}
          preview={preview}
          onClose={() => setAction(null)}
          onSaved={saved}
        />
      )}
    </PortalShell>
  );
}
