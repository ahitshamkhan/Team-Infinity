/** "admin" is the super admin's display; group admins and members use "member". */
export type Audience = "admin" | "member";
/** Development preview only: "group" shows the group admin display. */
export type PreviewAudience = Audience | "group";
export type AdminRole = "super" | "group";
export interface PersonRef {
  id: string;
  name: string;
}
export interface SelfView {
  user_id: string;
  name: string;
  email: string;
  /** "admin" for the super admin only. */
  role: Audience;
  admin_role: AdminRole | null;
  status: string;
  member_id: string | null;
  avatar_url: string | null;
  session_kind: "full" | "status";
  session_expires_at: string;
}
export interface GroupView {
  id: string;
  code: string;
  name: string;
  /** null: this group's money is private to you. */
  contribution: string | null;
  expenditure: string | null;
  member_count: number;
  version: number;
  team_lead: PersonRef | null;
}
/** Super admin's Roles page. */
export interface RolesView {
  group_admins: { slot: 2 | 3; holder: PersonRef | null }[];
  groups: RoleGroupView[];
}
export interface RoleGroupView {
  id: string;
  code: string;
  name: string;
  admin_slot: 2 | 3 | null;
  team_lead: PersonRef | null;
  /** Members of this group with an approved account. */
  eligible_members: (PersonRef & { can_be_group_admin: boolean })[];
  version: number;
}
/** One group in a group admin's scope. */
export interface ManagedGroupView {
  id: string;
  code: string;
  name: string;
  team_lead: PersonRef | null;
  members: (PersonRef & { has_account: boolean })[];
}
export interface MemberView {
  id: string;
  name: string;
  current_group: Pick<GroupView, "id" | "code" | "name">;
  contribution: string;
  avatar_url: string | null;
  version: number;
  /** Admin views only. */
  has_account?: boolean;
  is_admin?: boolean;
}
export interface TransactionView {
  id: string;
  kind: "deposit" | "expense";
  amount: string;
  currency: "PKR";
  business_date: string;
  description: string;
  title: string | null;
  member_id: string | null;
  member_name_snapshot: string | null;
  group_id: string | null;
  group_code_snapshot: string | null;
  group_name_snapshot: string | null;
  fund_id: string | null;
  fund_name: string | null;
  expense_category: "group" | "collective" | null;
  recorded_by: string;
  recorded_by_name_snapshot: string;
  created_at: string;
  status: "active" | "voided";
  void_reason: string | null;
  voided_by: string | null;
  voided_at: string | null;
  replaces_id: string | null;
  replacement_id: string | null;
}
export type FundAppliesTo = "everyone" | "selected" | "none";
export interface FundView {
  id: string;
  name: string;
  per_person_amount: string | null;
  applies_to: FundAppliesTo;
  in_summary: boolean;
  sort_order: number;
  due_at: string | null;
  status: "open" | "closed";
  version: number;
  member_count: number;
  /** Explicit member list; empty unless applies_to is "selected". */
  member_ids: string[];
  expected_total: string | null;
  collected: string;
  still_to_collect: string | null;
  spent: string;
  balance_left: string;
}
/** Body of PUT /admin/funds/:id/members; the response is the updated FundView (version bumped). */
export interface FundMembersInput {
  member_ids: string[];
  expected_version: number;
}
export interface FundTotalsView {
  expected_total: string;
  collected: string;
  still_to_collect: string;
  spent: string;
  balance_left: string;
}
export interface FundOutsideSummaryView {
  collected: string;
  spent: string;
  balance_left: string;
}
export interface FundPersonRow {
  member_id: string;
  name: string;
  /** fund id -> amount still owed; null = not part of that fund; "0.00" = paid. */
  owed: Record<string, string | null>;
  /** fund id -> active deposits into that fund. */
  paid: Record<string, string>;
  total_paid: string;
  still_owed: string;
  /** fund id -> approved extension date if any, else the fund due date; null when not in the fund. */
  effective_due_at: Record<string, string | null>;
  /** fund id -> extension request state; null when the member never asked. */
  extension_status: Record<string, ExtensionStatus | null>;
}
export type ExtensionStatus = "pending" | "approved" | "rejected" | "cancelled";
export interface DuesView {
  rows: {
    fund_id: string;
    fund_name: string;
    owed: string;
    due_at: string | null;
    effective_due_at: string | null;
    extension_status: ExtensionStatus | null;
  }[];
  still_owed: string;
}
export interface NoticeView {
  id: string;
  title: string;
  body: string;
  kind: "payment_due" | "purchase" | "general";
  /** One item per line. */
  items: string | null;
  fund_id: string | null;
  fund_name: string | null;
  amount: string | null;
  total_cost: string | null;
  per_person_amount: string | null;
  purchase_at: string | null;
  due_at: string | null;
  audience: "everyone" | "groups" | "fund_members";
  groups: { id: string; code: string; name: string }[];
  important: boolean;
  email_sent_at: string | null;
  created_by: string;
  created_at: string;
  archived_at: string | null;
  version: number;
  /** The signed-in member is part of the audience (administrator rights ignored). */
  applies_to_me: boolean;
  /** Still owed into the linked fund; null when there is no fund or the member is not in it. */
  my_owed: string | null;
  my_status: "owes" | "paid" | "not_included" | "extended";
  progress: { collected: string; expected: string } | null;
}
export interface NotificationView {
  id: string;
  type:
    | "notice"
    | "due_reminder"
    | "payment_recorded"
    | "extension_decision"
    | "extension_request"
    | "feedback_new"
    | "feedback_reply"
    | "role_update"
    | "group_record";
  title: string;
  body: string;
  link: string | null;
  created_at: string;
  read_at: string | null;
}
export interface ExtensionRequestView {
  id: string;
  member_id: string;
  member_name: string;
  user_id: string;
  fund_id: string;
  fund_name: string;
  requested_date: string;
  reason: string;
  status: ExtensionStatus;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
  version: number;
}
export type FeedbackCategory = "suggestion" | "problem" | "other";
export type FeedbackStatus = "new" | "reviewing" | "done";
export interface FeedbackView {
  id: string;
  category: FeedbackCategory;
  message: string;
  status: FeedbackStatus;
  reply: string | null;
  replied_at: string | null;
  created_at: string;
  version: number;
}
/** Administrator views add who sent it. */
export interface AdminFeedbackView extends FeedbackView {
  user_name: string;
  hidden_by_sender: boolean;
}
/** One page of the administrator inbox, with the tab it was loaded for. */
export interface FeedbackInbox extends PageResult<AdminFeedbackView> {
  status: FeedbackStatus;
}
export interface SummaryView {
  currency: "PKR";
  total_deposits: string;
  total_expenses: string;
  collective_balance: string;
  collective_category_expenses: string;
  member_count: number;
  group_count: number;
}
export interface RegistrationView {
  id: string;
  name: string;
  email: string;
  status: string;
  email_verified_at: string | null;
  member_id: string | null;
  version: number;
  created_at: string;
}
export interface AuditView {
  id: string;
  actor_label: string;
  operation: string;
  entity_type: string;
  entity_id: string | null;
  occurred_at: string;
  reason: string | null;
  before_values: Record<string, unknown> | null;
  after_values: Record<string, unknown> | null;
}
export interface BalanceFigures {
  /** deposits + own money - shares. Negative: the member has to pay. */
  balance: string;
  deposits: string;
  own_money: string;
  shares: string;
}
export interface BalancePurchase {
  id: string;
  title: string;
  business_date: string;
  cost: string;
  my_share: string;
  my_paid: string;
}
/** The signed-in member's own balance. */
export interface MyBalanceView extends BalanceFigures {
  purchases: PageResult<BalancePurchase>;
}
export interface MemberBalanceRow extends BalanceFigures {
  member_id: string;
  name: string;
  group_name: string;
}
/** Super admin only. */
export interface AdminBalancesView {
  members: MemberBalanceRow[];
  totals: BalanceFigures;
  /** Seats of the team that nobody has joined yet, and their shares. */
  waiting: { count: number; shares: string };
  team_fund_cash: string;
}
export type SplitKind = "everyone" | "group" | "members";
/** Super admin only: current split and payers of one expense. */
export interface ExpenseMoneyView {
  kind: SplitKind;
  divisor: number;
  member_ids: string[];
  group_id: string | null;
  paid_by: { member_id: string; name: string; amount: string }[];
}
export type GroupRecordStatus =
  "pending" | "approved" | "rejected" | "cancelled" | "replaced" | "voided";
/** A private group record, with what the viewer may do to it. */
export interface GroupRecordView {
  id: string;
  group_id: string;
  group_name: string;
  kind: "deposit" | "purchase";
  member_id: string | null;
  member_name: string | null;
  title: string;
  amount: string;
  business_date: string;
  note: string;
  status: GroupRecordStatus;
  version: number;
  created_at: string;
  created_by_name: string;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  replaces_id: string | null;
  pending_change_id: string | null;
  paid_by: { member_id: string; name: string; amount: string }[];
  shares: { member_id: string; name: string; share: string }[];
  can_edit: boolean;
  can_cancel: boolean;
  can_request_change: boolean;
  can_decide: boolean;
  can_void: boolean;
}
export interface GroupRecordsView {
  group_id: string;
  /** Approved deposits minus what the group paid. */
  money: string;
  can_add: boolean;
  members: PersonRef[];
  balances: (BalanceFigures & {
    member_id: string;
    name: string;
    current: boolean;
  })[];
  records: GroupRecordView[];
}
export type ApprovalsTab = "pending" | "history";
export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}
export interface FundsData {
  funds: FundView[];
  totals: FundTotalsView;
  outside_summary: FundOutsideSummaryView;
}
export interface PeopleDuesData {
  funds: { id: string; name: string }[];
  people: FundPersonRow[];
}
export interface WorkspaceData {
  summary: SummaryView;
  /** Loaded for screens that show or pick funds. */
  funds?: FundsData;
  /** Loaded for the People table, fund pages and member dues. */
  peopleDues?: PeopleDuesData;
  /** The signed-in member's own dues (overview screens). */
  dues?: DuesView;
  notices?: PageResult<NoticeView>;
  notifications?: PageResult<NotificationView>;
  /** The signed-in member's own extension requests (overview). */
  myExtensions?: PageResult<ExtensionRequestView>;
  /** Administrator list of all extension requests (extensions screen). */
  extensions?: PageResult<ExtensionRequestView>;
  /** Pending extension requests, for the administrator sidebar badge. */
  pendingExtensions?: number;
  /** The signed-in member's own feedback (feedback screen only). */
  myFeedback?: PageResult<FeedbackView>;
  /** Administrator feedback list (feedback inbox only). */
  feedbackInbox?: FeedbackInbox;
  /** Roles page only. */
  roles?: RolesView;
  /** "Groups I manage" page only. */
  managedGroups?: ManagedGroupView[];
  /** Overview and the My balance page only. */
  myBalance?: MyBalanceView;
  /** Group page, for people who may see that group. Null if it did not load. */
  groupRecords?: GroupRecordsView | null;
  /** Group approvals page only. */
  approvals?: PageResult<GroupRecordView>;
  /** Member balances page only. */
  adminBalances?: AdminBalancesView;
  members: MemberView[];
  groups: GroupView[];
  transactions: PageResult<TransactionView>;
  registrations: PageResult<RegistrationView>;
  audits: PageResult<AuditView>;
  available: { id: string; name: string; group_id: string }[];
}
export type Screen =
  | "overview"
  | "members"
  | "member-detail"
  | "groups"
  | "group-detail"
  | "ledger"
  | "deposits"
  | "expenses"
  | "account"
  | "admin"
  | "approvals"
  | "manage-members"
  | "manage-groups"
  | "record-deposit"
  | "record-expense"
  | "audit"
  | "funds"
  | "fund-detail"
  | "people-dues"
  | "manage-funds"
  | "notifications"
  | "manage-notices"
  | "extensions"
  | "feedback"
  | "feedback-inbox"
  | "roles"
  | "managed-groups"
  | "my-balance"
  | "member-balances"
  | "group-approvals";
export const screenTitles: Record<Screen, string> = {
  overview: "Finance overview",
  members: "Members",
  "member-detail": "Member record",
  groups: "Groups",
  "group-detail": "Group record",
  ledger: "Transaction ledger",
  deposits: "Deposit history",
  expenses: "Expense history",
  account: "My account",
  admin: "Admin overview",
  approvals: "Registration approvals",
  "manage-members": "Member management",
  "manage-groups": "Group management",
  "record-deposit": "Deposit management",
  "record-expense": "Expense management",
  audit: "Audit history",
  funds: "Funds & dues",
  "fund-detail": "Fund record",
  "people-dues": "People & dues",
  "manage-funds": "Fund management",
  notifications: "Notifications",
  "manage-notices": "Notice management",
  extensions: "Extension requests",
  feedback: "Feedback",
  "feedback-inbox": "Feedback inbox",
  roles: "Roles",
  "managed-groups": "Groups I manage",
  "my-balance": "My balance",
  "member-balances": "Member balances",
  "group-approvals": "Group approvals",
};
