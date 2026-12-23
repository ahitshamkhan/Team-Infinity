// Synthetic development data. Loaded only behind the server development route gate.
import type {
  WorkspaceData,
  SelfView,
  TransactionView,
  DuesView,
  FundView,
  FundPersonRow,
  FundTotalsView,
  FundOutsideSummaryView,
  NoticeView,
  NotificationView,
  ExtensionRequestView,
  AdminFeedbackView,
  FeedbackView,
  ManagedGroupView,
  MyBalanceView,
  AdminBalancesView,
  GroupRecordsView,
  GroupRecordView,
  RolesView,
} from "@/lib/contracts";
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const amounts = [
  "30000.00",
  "25000.00",
  "20000.00",
  "15000.00",
  "25000.00",
  "20000.00",
];
const groups = Array.from({ length: 10 }, (_, i) => ({
  id: uuid(100 + i),
  code: `G${String(i + 1).padStart(2, "0")}`,
  name: `Technical group ${String(i + 1).padStart(2, "0")}`,
  contribution: amounts[i] || "0.00",
  expenditure: i === 0 ? "24500.00" : "0.00",
  member_count: i < 6 ? 3 : 2,
  version: 1,
  // Members 6 to 15 lead groups 6-10 and 1-5; group 4 has no team lead.
  team_lead:
    i === 3
      ? null
      : {
          id: uuid((i < 5 ? i + 10 : i) + 1),
          name: `Sample Member ${String((i < 5 ? i + 10 : i) + 1).padStart(2, "0")}`,
        },
}));
const members = Array.from({ length: 26 }, (_, i) => ({
  id: uuid(i + 1),
  name: `Sample Member ${String(i + 1).padStart(2, "0")}`,
  current_group: {
    id: groups[i % 10].id,
    code: groups[i % 10].code,
    name: groups[i % 10].name,
  },
  contribution: amounts[i] || "0.00",
  avatar_url: null,
  version: 1,
  // Members from index 15 are the unlinked "available" roster entries.
  has_account: i < 15,
  is_admin: i === 0,
}));
// Fund definitions mirror the Excel tracker. Money is held as integer cents so the
// synthetic totals stay exact; these figures are display data, never authoritative.
const fundDefs = [
  { name: "First Payment", per: 250, applies: "everyone", inSummary: true },
  { name: "Second Payment", per: 60, applies: "everyone", inSummary: true },
  { name: "Third Payment", per: 1000, applies: "everyone", inSummary: true },
  {
    name: "Fourth Payment (6K)",
    per: 6000,
    applies: "selected",
    inSummary: true,
  },
  {
    name: "Fifth Payment (10K)",
    per: 10000,
    applies: "selected",
    inSummary: true,
  },
  { name: "Unassigned", per: null, applies: "none", inSummary: true },
  { name: "Extra", per: null, applies: "none", inSummary: false },
] as const;
const fundIds = fundDefs.map((_, i) => uuid(800 + i));
// Which deposit / expense belongs to which fund (index into fundDefs).
const depositFund = [2, 2, 3, 4, 1, 6];
const expenseFund = [3, 2];
const selectedMembers: Record<number, number[]> = {
  3: [0, 1, 2, 3, 4, 5],
  4: [0, 1, 2],
};
const base = {
  currency: "PKR" as const,
  recorded_by: uuid(501),
  recorded_by_name_snapshot: "Sample Administrator",
  created_at: "2026-11-24T09:00:00Z",
  status: "active" as const,
  void_reason: null,
  voided_by: null,
  voided_at: null,
  replaces_id: null,
  replacement_id: null,
};
const deposits: TransactionView[] = amounts.map((amount, i) => ({
  ...base,
  id: uuid(200 + i),
  kind: "deposit",
  amount,
  business_date: `2026-11-${24 - i}`,
  description: "Externally verified sample contribution",
  title: null,
  member_id: members[i].id,
  member_name_snapshot: members[i].name,
  group_id: groups[i].id,
  group_code_snapshot: groups[i].code,
  group_name_snapshot: groups[i].name,
  fund_id: fundIds[depositFund[i]],
  fund_name: fundDefs[depositFund[i]].name,
  expense_category: null,
}));
const expenses: TransactionView[] = [
  {
    ...base,
    id: uuid(300),
    kind: "expense",
    amount: "24500.00",
    business_date: "2026-11-24",
    title: "Sample technical supplies",
    description: "Synthetic supplies expense for interface review",
    member_id: null,
    member_name_snapshot: null,
    group_id: groups[0].id,
    group_code_snapshot: groups[0].code,
    group_name_snapshot: groups[0].name,
    fund_id: fundIds[expenseFund[0]],
    fund_name: fundDefs[expenseFund[0]].name,
    expense_category: "group",
  },
  {
    ...base,
    id: uuid(301),
    kind: "expense",
    amount: "14000.00",
    business_date: "2026-11-23",
    title: "Sample shared equipment",
    description: "Synthetic collective expense for interface review",
    member_id: null,
    member_name_snapshot: null,
    group_id: null,
    group_code_snapshot: null,
    group_name_snapshot: null,
    fund_id: fundIds[expenseFund[1]],
    fund_name: fundDefs[expenseFund[1]].name,
    expense_category: "collective",
  },
];
const voided: TransactionView = {
  ...deposits[0],
  id: uuid(299),
  amount: "31000.00",
  status: "voided",
  void_reason: "Sample entry corrected after verification",
  voided_by: uuid(501),
  voided_at: "2026-11-24T09:00:00Z",
  replacement_id: deposits[0].id,
};
deposits[0].replaces_id = voided.id;
const transactions = [...deposits, ...expenses, voided].sort(
  (a, b) =>
    b.business_date.localeCompare(a.business_date) || b.id.localeCompare(a.id),
);
const cents = (amount: string) => Math.round(Number(amount) * 100);
const money = (c: number) => (c / 100).toFixed(2);
const memberIdsOf = (f: number) =>
  fundDefs[f].applies === "everyone"
    ? members.map((m) => m.id)
    : fundDefs[f].applies === "selected"
      ? selectedMembers[f].map((i) => members[i].id)
      : [];
const active = [...deposits, ...expenses];
const sumFund = (kind: string, f: number) =>
  active
    .filter((t) => t.kind === kind && t.fund_id === fundIds[f])
    .reduce((s, t) => s + cents(t.amount), 0);
export const fixtureFunds: FundView[] = fundDefs.map((d, f) => {
  const ids = memberIdsOf(f);
  const expected = d.per ? d.per * 100 * ids.length : null;
  const collected = sumFund("deposit", f);
  const spent = sumFund("expense", f);
  return {
    id: fundIds[f],
    name: d.name,
    per_person_amount: d.per ? money(d.per * 100) : null,
    applies_to: d.applies,
    in_summary: d.inSummary,
    sort_order: f,
    due_at: d.per ? "2026-12-31T00:00:00Z" : null,
    status: "open",
    version: 1,
    member_count: ids.length,
    member_ids: d.applies === "selected" ? ids : [],
    expected_total: expected === null ? null : money(expected),
    collected: money(collected),
    still_to_collect:
      expected === null ? null : money(Math.max(0, expected - collected)),
    spent: money(spent),
    balance_left: money(collected - spent),
  };
});
const inSummary = fundDefs.map((d) => d.inSummary);
const totalOf = (pick: (f: FundView) => string | null) =>
  fixtureFunds.reduce(
    (s, f, i) => (inSummary[i] ? s + cents(pick(f) ?? "0") : s),
    0,
  );
export const fixtureFundTotals: FundTotalsView = {
  expected_total: money(totalOf((f) => f.expected_total)),
  collected: money(totalOf((f) => f.collected)),
  still_to_collect: money(totalOf((f) => f.still_to_collect)),
  spent: money(totalOf((f) => f.spent)),
  balance_left: money(totalOf((f) => f.balance_left)),
};
const outCollected =
  deposits.reduce((s, t) => s + cents(t.amount), 0) -
  cents(fixtureFundTotals.collected);
const outSpent =
  expenses.reduce((s, t) => s + cents(t.amount), 0) -
  cents(fixtureFundTotals.spent);
export const fixtureFundsOutside: FundOutsideSummaryView = {
  collected: money(outCollected),
  spent: money(outSpent),
  balance_left: money(outCollected - outSpent),
};
export const fixtureFundPeople: FundPersonRow[] = members.map((m) => {
  const owed: Record<string, string | null> = {};
  const paid: Record<string, string> = {};
  let still = 0;
  fundDefs.forEach((d, f) => {
    const p = deposits
      .filter((t) => t.member_id === m.id && t.fund_id === fundIds[f])
      .reduce((s, t) => s + cents(t.amount), 0);
    paid[fundIds[f]] = money(p);
    if (!memberIdsOf(f).includes(m.id)) {
      owed[fundIds[f]] = null;
      return;
    }
    const o = Math.max(0, (d.per ?? 0) * 100 - p);
    owed[fundIds[f]] = money(o);
    still += o;
  });
  return {
    member_id: m.id,
    name: m.name,
    owed,
    paid,
    total_paid: money(
      deposits
        .filter((t) => t.member_id === m.id)
        .reduce((s, t) => s + cents(t.amount), 0),
    ),
    still_owed: money(still),
    effective_due_at: Object.fromEntries(
      fundIds.map((fid, f) => [
        fid,
        owed[fid] === null || !fundDefs[f].per ? null : "2026-12-31T00:00:00Z",
      ]),
    ),
    extension_status: Object.fromEntries(
      fundIds.map((fid) => [
        fid,
        m.id === members[1].id && fid === fundIds[2] ? "pending" : null,
      ]),
    ),
  };
});
export const fixtureProfile: SelfView = {
  user_id: uuid(501),
  name: "Sample Administrator",
  email: "administrator@example.invalid",
  role: "admin",
  admin_role: "super",
  status: "approved",
  member_id: members[0].id,
  avatar_url: null,
  session_kind: "full",
  session_expires_at: "2026-11-25T12:00:00Z",
};
const myPerson = fixtureFundPeople[0];
const fixtureDues: DuesView = {
  rows: fixtureFunds
    .filter((f) => {
      const owed = myPerson.owed[f.id];
      return owed !== null && owed !== "0.00";
    })
    .map((f) => ({
      fund_id: f.id,
      fund_name: f.name,
      owed: myPerson.owed[f.id] as string,
      due_at: f.due_at,
      effective_due_at: myPerson.effective_due_at[f.id],
      extension_status: myPerson.extension_status[f.id],
    })),
  still_owed: myPerson.still_owed,
};
export const fixtureNotices: NoticeView[] = [
  {
    id: uuid(900),
    title: "Second installment due",
    body: "Please clear the second installment before the due date.",
    kind: "payment_due",
    items: null,
    fund_id: fundIds[2],
    fund_name: fundDefs[2].name,
    amount: "5000.00",
    total_cost: null,
    per_person_amount: null,
    purchase_at: null,
    due_at: "2026-12-31T00:00:00Z",
    audience: "fund_members",
    important: true,
    email_sent_at: "2026-12-01T09:00:00Z",
    created_by: uuid(501),
    created_at: "2026-12-01T09:00:00Z",
    archived_at: null,
    version: 1,
    groups: [],
    applies_to_me: true,
    my_owed: myPerson.owed[fundIds[2]],
    my_status: "owes",
    progress: null,
  },
  {
    id: uuid(901),
    title: "Group purchase planned",
    body: "We plan to buy shared supplies next week.",
    kind: "purchase",
    items: null,
    fund_id: null,
    fund_name: null,
    amount: null,
    total_cost: null,
    per_person_amount: null,
    purchase_at: null,
    due_at: null,
    audience: "everyone",
    important: false,
    email_sent_at: null,
    created_by: uuid(501),
    created_at: "2026-12-05T09:00:00Z",
    archived_at: null,
    version: 1,
    groups: [],
    applies_to_me: true,
    my_owed: null,
    my_status: "not_included",
    progress: null,
  },
  {
    id: uuid(902),
    title: "Meeting on Friday",
    body: "General meeting after prayers.",
    kind: "general",
    items: null,
    fund_id: null,
    fund_name: null,
    amount: null,
    total_cost: null,
    per_person_amount: null,
    purchase_at: null,
    due_at: null,
    audience: "everyone",
    important: true,
    email_sent_at: null,
    created_by: uuid(501),
    created_at: "2026-12-10T09:00:00Z",
    archived_at: null,
    version: 1,
    groups: [],
    applies_to_me: true,
    my_owed: null,
    my_status: "not_included",
    progress: null,
  },
  {
    id: uuid(903),
    title: "Buy cleaning supplies",
    body: "We are buying shared supplies for the hall.",
    kind: "purchase",
    items: "Floor cleaner\nBroom and mop\nGarbage bags\nGloves\nSponges",
    fund_id: null,
    fund_name: null,
    amount: null,
    total_cost: "13000.00",
    per_person_amount: "500.00",
    purchase_at: "2027-03-15T10:00:00Z",
    due_at: null,
    audience: "everyone",
    groups: [],
    important: false,
    email_sent_at: null,
    created_by: uuid(501),
    created_at: "2026-12-15T09:00:00Z",
    archived_at: null,
    version: 1,
    applies_to_me: true,
    my_owed: null,
    my_status: "not_included",
    progress: null,
  },
  {
    id: uuid(904),
    title: "Projector for groups 1 and 2",
    body: "Each person in these groups pays towards the projector.",
    kind: "purchase",
    items: "Projector\nHDMI cable",
    fund_id: fundIds[3],
    fund_name: fundDefs[3].name,
    amount: null,
    total_cost: "36000.00",
    per_person_amount: "6000.00",
    purchase_at: "2027-03-20T09:00:00Z",
    due_at: null,
    audience: "groups",
    groups: [
      { id: groups[0].id, code: groups[0].code, name: groups[0].name },
      { id: groups[1].id, code: groups[1].code, name: groups[1].name },
    ],
    important: true,
    email_sent_at: "2026-12-16T09:00:00Z",
    created_by: uuid(501),
    created_at: "2026-12-16T09:00:00Z",
    archived_at: null,
    version: 1,
    applies_to_me: true,
    my_owed: "6000.00",
    my_status: "owes",
    progress: { collected: "12000.00", expected: "36000.00" },
  },
];
export const fixtureNotifications: NotificationView[] = [
  {
    id: uuid(910),
    type: "notice",
    title: "Second installment due",
    body: "Please clear the second installment before the due date.",
    link: "/overview",
    created_at: "2026-12-01T09:00:00Z",
    read_at: null,
  },
  {
    id: uuid(911),
    type: "payment_recorded",
    title: "Payment recorded",
    body: "PKR 5000.00 was recorded on 2026-12-03.",
    link: "/deposits",
    created_at: "2026-12-03T09:00:00Z",
    read_at: "2026-12-03T10:00:00Z",
  },
  {
    id: uuid(912),
    type: "extension_request",
    title: "Extension requested",
    body: "Sample Member asked to pay a fund by 2027-01-15.",
    link: "/admin/extensions",
    created_at: "2026-12-12T09:00:00Z",
    read_at: null,
  },
];
export const fixtureExtensions: ExtensionRequestView[] = [
  {
    id: uuid(920),
    member_id: members[1].id,
    member_name: members[1].name,
    user_id: uuid(502),
    fund_id: fundIds[2],
    fund_name: fundDefs[2].name,
    requested_date: "2027-01-15",
    reason: "Salary is delayed this month.",
    status: "pending",
    decided_by: null,
    decided_at: null,
    decision_note: null,
    created_at: "2026-12-12T09:00:00Z",
    version: 1,
  },
];
export const fixtureMyFeedback: FeedbackView[] = [
  {
    id: uuid(930),
    category: "suggestion",
    message:
      "Please add a monthly summary.\nIt would help when we plan the next purchase.",
    status: "done",
    reply: "Good idea. It is planned for January.",
    replied_at: "2026-12-14T09:00:00Z",
    created_at: "2026-12-13T09:00:00Z",
    version: 2,
  },
  {
    id: uuid(931),
    category: "problem",
    message: "The due date on my phone was hard to read.",
    status: "new",
    reply: null,
    replied_at: null,
    created_at: "2026-12-12T09:00:00Z",
    version: 1,
  },
];
/** 27 new items (two pages), one in review and one done. */
export const fixtureFeedbackInbox: AdminFeedbackView[] = [
  ...Array.from({ length: 27 }, (_, i): AdminFeedbackView => ({
    id: uuid(940 + i),
    category: (["suggestion", "problem", "other"] as const)[i % 3],
    message:
      i === 0
        ? `<b>Plain text only</b> ${"longword".repeat(30)}`
        : `Synthetic feedback message ${i + 1}.`,
    status: "new",
    reply: null,
    replied_at: null,
    created_at: "2026-12-12T09:00:00Z",
    version: 1,
    user_name: members[i % members.length].name,
    hidden_by_sender: i === 1,
  })),
  {
    ...fixtureMyFeedback[1],
    id: uuid(970),
    status: "reviewing",
    user_name: members[1].name,
    hidden_by_sender: false,
  },
  {
    ...fixtureMyFeedback[0],
    id: uuid(971),
    user_name: members[2].name,
    hidden_by_sender: false,
  },
];
const inGroup = (id: string) =>
  members.filter((m) => m.current_group.id === id);
const personOf = ({ id, name }: { id: string; name: string }) => ({ id, name });
/** Member 2 holds slot 2 (groups 1-5); slot 3 (groups 6-10) is empty. */
export const fixtureRoles: RolesView = {
  group_admins: [
    { slot: 2, holder: personOf(members[1]) },
    { slot: 3, holder: null },
  ],
  groups: groups.map((g, i) => ({
    id: g.id,
    code: g.code,
    name: g.name,
    admin_slot: i < 5 ? 2 : 3,
    team_lead: g.team_lead,
    eligible_members: inGroup(g.id)
      .filter((m) => m.has_account)
      .map((m) => ({
        ...personOf(m),
        can_be_group_admin: m !== members[0] && m !== members[1],
      })),
    version: g.version,
  })),
};
export const fixtureManagedGroups: ManagedGroupView[] = groups.map((g) => ({
  id: g.id,
  code: g.code,
  name: g.name,
  team_lead: g.team_lead,
  members: inGroup(g.id).map((m) => ({
    ...personOf(m),
    has_account: m.has_account,
  })),
}));
const onePage = <T>(items: T[]) => ({
  items,
  total: items.length,
  page: 1,
  page_size: 25,
});
// A 2,600 purchase shared by 26: Member 01 paid 1,000 and Member 02 paid 600 of it.
// Members 03 to 06 have not deposited.
const balanceRows = members.map((m, i) => ({
  member_id: m.id,
  name: m.name,
  group_name: m.current_group.name,
  balance:
    i === 0 ? "1400.00" : i === 1 ? "1000.00" : i < 6 ? "-100.00" : "400.00",
  deposits: i > 1 && i < 6 ? "0.00" : "500.00",
  own_money: i === 0 ? "1000.00" : i === 1 ? "600.00" : "0.00",
  shares: "100.00",
}));
export const fixtureMyBalance: MyBalanceView = {
  balance: "1400.00",
  deposits: "500.00",
  own_money: "1000.00",
  shares: "100.00",
  purchases: {
    items: [
      {
        id: uuid(301),
        title: "Sample shared equipment",
        business_date: "2026-11-23",
        cost: "2600.00",
        my_share: "100.00",
        my_paid: "1000.00",
      },
    ],
    total: 1,
    page: 1,
    page_size: 25,
  },
};
export const fixtureAdminBalances: AdminBalancesView = {
  members: balanceRows,
  totals: {
    balance: "10000.00",
    deposits: "11000.00",
    own_money: "1600.00",
    shares: "2600.00",
  },
  waiting: { count: 0, shares: "0.00" },
  team_fund_cash: "10000.00",
};
// Synthetic private records of the first group, as its team lead sees them.
const lead = groups[0].team_lead!;
const groupPeople = members
  .filter((m) => m.current_group.id === groups[0].id)
  .map((m) => ({ id: m.id, name: m.name }));
const record: GroupRecordView = {
  id: uuid(900),
  group_id: groups[0].id,
  group_name: groups[0].name,
  kind: "deposit",
  member_id: groupPeople[0].id,
  member_name: groupPeople[0].name,
  title: "Sample group contribution",
  amount: "900.00",
  business_date: "2026-11-20",
  note: "",
  status: "approved",
  version: 2,
  created_at: "2026-11-20T09:00:00Z",
  created_by_name: lead.name,
  decided_by_name: "Sample Administrator",
  decided_at: "2026-11-21T09:00:00Z",
  decision_note: null,
  replaces_id: null,
  pending_change_id: null,
  paid_by: [],
  shares: [],
  can_edit: false,
  can_cancel: false,
  can_request_change: true,
  can_decide: false,
  can_void: false,
};
const waitingRecord: GroupRecordView = {
  ...record,
  id: uuid(901),
  kind: "purchase",
  member_id: null,
  member_name: null,
  title: "Sample group purchase",
  amount: "300.00",
  status: "pending",
  version: 1,
  decided_by_name: null,
  decided_at: null,
  shares: groupPeople.map((p) => ({
    member_id: p.id,
    name: p.name,
    share: "100.00",
  })),
  can_edit: true,
  can_cancel: true,
  can_request_change: false,
};
export const fixtureGroupRecords: GroupRecordsView = {
  group_id: groups[0].id,
  money: "900.00",
  can_add: true,
  members: groupPeople,
  balances: groupPeople.map((p, i) => ({
    member_id: p.id,
    name: p.name,
    current: true,
    deposits: i === 0 ? "900.00" : "0.00",
    own_money: "0.00",
    shares: "0.00",
    balance: i === 0 ? "900.00" : "0.00",
  })),
  records: [waitingRecord, record],
};
export const fixtureApprovals: GroupRecordView[] = [
  {
    ...waitingRecord,
    can_edit: false,
    can_cancel: false,
    can_decide: true,
  },
];
export const fixtureData: WorkspaceData = {
  groupRecords: fixtureGroupRecords,
  approvals: {
    items: fixtureApprovals,
    total: fixtureApprovals.length,
    page: 1,
    page_size: 25,
  },
  myBalance: fixtureMyBalance,
  adminBalances: fixtureAdminBalances,
  notices: onePage(fixtureNotices),
  notifications: onePage(fixtureNotifications),
  extensions: onePage(fixtureExtensions),
  myFeedback: onePage(fixtureMyFeedback),
  feedbackInbox: { ...onePage(fixtureFeedbackInbox), status: "new" },
  roles: fixtureRoles,
  managedGroups: fixtureManagedGroups,
  funds: {
    funds: fixtureFunds,
    totals: fixtureFundTotals,
    outside_summary: fixtureFundsOutside,
  },
  peopleDues: {
    funds: fixtureFunds.map((f) => ({ id: f.id, name: f.name })),
    people: fixtureFundPeople,
  },
  dues: fixtureDues,
  summary: {
    currency: "PKR",
    total_deposits: "135000.00",
    total_expenses: "38500.00",
    collective_balance: "96500.00",
    collective_category_expenses: "14000.00",
    member_count: 26,
    group_count: 10,
  },
  members,
  groups,
  transactions: {
    items: transactions,
    total: transactions.length,
    page: 1,
    page_size: 25,
  },
  registrations: {
    items: ["pending", "approved", "rejected", "suspended", "unverified"].map(
      (status, i) => ({
        id: uuid(600 + i),
        name: `Sample Applicant ${i + 1}`,
        email: `applicant${i + 1}@example.invalid`,
        status,
        email_verified_at:
          status === "unverified" ? null : "2026-11-24T08:00:00Z",
        member_id:
          status === "approved" || status === "suspended"
            ? members[i + 10].id
            : null,
        version: 1,
        created_at: "2026-11-24T08:00:00Z",
      }),
    ),
    total: 5,
    page: 1,
    page_size: 25,
  },
  available: members
    .slice(15)
    .map((m) => ({ id: m.id, name: m.name, group_id: m.current_group.id })),
  audits: {
    items: [
      {
        id: uuid(700),
        actor_label: "Sample Administrator",
        operation: "deposit.recorded",
        entity_type: "transaction",
        entity_id: deposits[0].id,
        occurred_at: "2026-11-24T09:00:00Z",
        reason: null,
        before_values: null,
        after_values: { amount: "30000.00", status: "active" },
      },
      {
        id: uuid(701),
        actor_label: "Sample Administrator",
        operation: "transaction.voided",
        entity_type: "transaction",
        entity_id: voided.id,
        occurred_at: "2026-11-24T08:00:00Z",
        reason: voided.void_reason,
        before_values: { status: "active" },
        after_values: { status: "voided" },
      },
    ],
    total: 2,
    page: 1,
    page_size: 25,
  },
};
