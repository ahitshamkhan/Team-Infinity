import { z } from "zod";
const id = z.string().uuid();
const amount = z.string().regex(/^-?\d+\.\d{2}$/);
const person = z.object({ id, name: z.string() }).strict();
const group = z
  .object({
    id,
    code: z.string(),
    name: z.string(),
    contribution: amount.nullable(),
    expenditure: amount.nullable(),
    member_count: z.number().int().nonnegative(),
    version: z.number().int(),
    team_lead: person.nullable(),
  })
  .strict();
const roles = z
  .object({
    group_admins: z.array(
      z
        .object({
          slot: z.union([z.literal(2), z.literal(3)]),
          holder: person.nullable(),
        })
        .strict(),
    ),
    groups: z.array(
      z
        .object({
          id,
          code: z.string(),
          name: z.string(),
          admin_slot: z.union([z.literal(2), z.literal(3)]).nullable(),
          team_lead: person.nullable(),
          eligible_members: z.array(
            person.extend({ can_be_group_admin: z.boolean() }).strict(),
          ),
          version: z.number().int(),
        })
        .strict(),
    ),
  })
  .strict();
const managedGroup = z
  .object({
    id,
    code: z.string(),
    name: z.string(),
    team_lead: person.nullable(),
    members: z.array(person.extend({ has_account: z.boolean() }).strict()),
  })
  .strict();
const member = z
  .object({
    id,
    name: z.string(),
    current_group: group.pick({ id: true, code: true, name: true }),
    contribution: amount,
    avatar_url: z.string().nullable(),
    version: z.number().int(),
    has_account: z.boolean().optional(),
    is_admin: z.boolean().optional(),
  })
  .strict();
const self = z
  .object({
    user_id: id,
    name: z.string(),
    email: z.string(),
    role: z.enum(["admin", "member"]),
    admin_role: z.enum(["super", "group"]).nullable(),
    status: z.enum([
      "unverified",
      "pending",
      "approved",
      "rejected",
      "suspended",
    ]),
    member_id: id.nullable(),
    avatar_url: z.string().nullable(),
    session_kind: z.enum(["full", "status"]),
    session_expires_at: z.string(),
  })
  .strict();
const challenge = z
  .object({
    next_step: z.string(),
    expires_in_seconds: z.number().nonnegative(),
    resend_after_seconds: z.number().nonnegative(),
  })
  .strict();
const transaction = z
  .object({
    id,
    kind: z.enum(["deposit", "expense"]),
    amount,
    currency: z.literal("PKR"),
    business_date: z.string(),
    title: z.string().nullable(),
    description: z.string(),
    member_id: id.nullable(),
    member_name_snapshot: z.string().nullable(),
    group_id: id.nullable(),
    group_code_snapshot: z.string().nullable(),
    group_name_snapshot: z.string().nullable(),
    fund_id: id.nullable(),
    fund_name: z.string().nullable(),
    expense_category: z.enum(["group", "collective"]).nullable(),
    recorded_by: id,
    recorded_by_name_snapshot: z.string(),
    created_at: z.string(),
    status: z.enum(["active", "voided"]),
    voided_by: id.nullable(),
    voided_at: z.string().nullable(),
    void_reason: z.string().nullable(),
    replaces_id: id.nullable(),
    replacement_id: id.nullable(),
  })
  .strict();
const nullableAmount = amount.nullable();
const fund = z
  .object({
    id,
    name: z.string(),
    per_person_amount: nullableAmount,
    applies_to: z.enum(["everyone", "selected", "none"]),
    in_summary: z.boolean(),
    sort_order: z.number().int(),
    due_at: z.string().nullable(),
    status: z.enum(["open", "closed"]),
    version: z.number().int(),
    member_count: z.number().int().nonnegative(),
    member_ids: z.array(id),
    expected_total: nullableAmount,
    collected: amount,
    still_to_collect: nullableAmount,
    spent: amount,
    balance_left: amount,
  })
  .strict();
const extensionStatus = z.enum([
  "pending",
  "approved",
  "rejected",
  "cancelled",
]);
const fundPerson = z
  .object({
    member_id: id,
    name: z.string(),
    owed: z.record(z.string(), nullableAmount),
    paid: z.record(z.string(), amount),
    total_paid: amount,
    still_owed: amount,
    effective_due_at: z.record(z.string(), z.string().nullable()),
    extension_status: z.record(z.string(), extensionStatus.nullable()),
  })
  .strict();
const notice = z
  .object({
    id,
    title: z.string(),
    body: z.string(),
    kind: z.enum(["payment_due", "purchase", "general"]),
    items: z.string().nullable(),
    fund_id: id.nullable(),
    fund_name: z.string().nullable(),
    amount: amount.nullable(),
    total_cost: amount.nullable(),
    per_person_amount: amount.nullable(),
    purchase_at: z.string().nullable(),
    due_at: z.string().nullable(),
    audience: z.enum(["everyone", "groups", "fund_members"]),
    groups: z.array(
      z.object({ id, code: z.string(), name: z.string() }).strict(),
    ),
    important: z.boolean(),
    email_sent_at: z.string().nullable(),
    created_by: id,
    created_at: z.string(),
    archived_at: z.string().nullable(),
    version: z.number().int(),
    applies_to_me: z.boolean(),
    my_owed: amount.nullable(),
    my_status: z.enum(["owes", "paid", "not_included", "extended"]),
    progress: z
      .object({ collected: amount, expected: amount })
      .strict()
      .nullable(),
  })
  .strict();
const notification = z
  .object({
    id,
    type: z.enum([
      "notice",
      "due_reminder",
      "payment_recorded",
      "extension_decision",
      "extension_request",
      "feedback_new",
      "feedback_reply",
      "role_update",
      "group_record",
    ]),
    title: z.string(),
    body: z.string(),
    link: z.string().nullable(),
    created_at: z.string(),
    read_at: z.string().nullable(),
  })
  .strict();
const extension = z
  .object({
    id,
    member_id: id,
    member_name: z.string(),
    user_id: id,
    fund_id: id,
    fund_name: z.string(),
    requested_date: z.string(),
    reason: z.string(),
    status: extensionStatus,
    decided_by: id.nullable(),
    decided_at: z.string().nullable(),
    decision_note: z.string().nullable(),
    created_at: z.string(),
    version: z.number().int(),
  })
  .strict();
const feedback = z
  .object({
    id,
    category: z.enum(["suggestion", "problem", "other"]),
    message: z.string(),
    status: z.enum(["new", "reviewing", "done"]),
    reply: z.string().nullable(),
    replied_at: z.string().nullable(),
    created_at: z.string(),
    version: z.number().int(),
  })
  .strict();
const adminFeedback = feedback
  .extend({ user_name: z.string(), hidden_by_sender: z.boolean() })
  .strict();
const registration = z
  .object({
    id,
    name: z.string(),
    email: z.string(),
    status: z.string(),
    email_verified_at: z.string().nullable(),
    member_id: id.nullable(),
    version: z.number().int(),
    created_at: z.string(),
    reviewed_by: id.nullable().optional(),
    reviewed_at: z.string().nullable().optional(),
    review_reason: z.string().nullable().optional(),
  })
  .strict();
const audit = z
  .object({
    id,
    actor_user_id: id.nullable().optional(),
    actor_kind: z.enum(["user", "operator"]).optional(),
    actor_label: z.string(),
    operation: z.string(),
    entity_type: z.string(),
    entity_id: id.nullable(),
    occurred_at: z.string(),
    request_id: id.optional(),
    before_values: z.record(z.string(), z.unknown()).nullable(),
    after_values: z.record(z.string(), z.unknown()).nullable(),
    reason: z.string().nullable(),
  })
  .strict();
const page = (schema: z.ZodType) =>
  z
    .object({
      items: z.array(schema),
      total: z.number().int().nonnegative(),
      page: z.number().int().positive(),
      page_size: z.number().int().positive().max(100),
    })
    .strict();
const figures = {
  balance: amount,
  deposits: amount,
  own_money: amount,
  shares: amount,
};
const myBalance = z
  .object({
    ...figures,
    purchases: page(
      z
        .object({
          id,
          title: z.string(),
          business_date: z.string(),
          cost: amount,
          my_share: amount,
          my_paid: amount,
        })
        .strict(),
    ),
  })
  .strict();
const adminBalances = z
  .object({
    members: z.array(
      z
        .object({
          member_id: id,
          name: z.string(),
          group_name: z.string(),
          ...figures,
        })
        .strict(),
    ),
    totals: z.object(figures).strict(),
    waiting: z
      .object({ count: z.number().int().nonnegative(), shares: amount })
      .strict(),
    team_fund_cash: amount,
  })
  .strict();
const expenseMoney = z
  .object({
    kind: z.enum(["everyone", "group", "members"]),
    divisor: z.number().int().positive(),
    member_ids: z.array(id),
    group_id: id.nullable(),
    paid_by: z.array(
      z.object({ member_id: id, name: z.string(), amount }).strict(),
    ),
  })
  .strict();
const groupRecord = z
  .object({
    id,
    group_id: id,
    group_name: z.string(),
    kind: z.enum(["deposit", "purchase"]),
    member_id: id.nullable(),
    member_name: z.string().nullable(),
    title: z.string(),
    amount,
    business_date: z.string(),
    note: z.string(),
    status: z.enum([
      "pending",
      "approved",
      "rejected",
      "cancelled",
      "replaced",
      "voided",
    ]),
    version: z.number().int(),
    created_at: z.string(),
    created_by_name: z.string(),
    decided_by_name: z.string().nullable(),
    decided_at: z.string().nullable(),
    decision_note: z.string().nullable(),
    replaces_id: id.nullable(),
    pending_change_id: id.nullable(),
    paid_by: z.array(
      z.object({ member_id: id, name: z.string(), amount }).strict(),
    ),
    shares: z.array(
      z.object({ member_id: id, name: z.string(), share: amount }).strict(),
    ),
    can_edit: z.boolean(),
    can_cancel: z.boolean(),
    can_request_change: z.boolean(),
    can_decide: z.boolean(),
    can_void: z.boolean(),
  })
  .strict();
const groupRecords = z
  .object({
    group_id: id,
    money: amount,
    can_add: z.boolean(),
    members: z.array(person),
    balances: z.array(
      z
        .object({
          member_id: id,
          name: z.string(),
          current: z.boolean(),
          ...figures,
        })
        .strict(),
    ),
    records: z.array(groupRecord),
  })
  .strict();
export function parseResponse(
  path: string,
  method: string,
  value: unknown,
): unknown {
  const route = path.split("?")[0];
  let schema: z.ZodType | undefined;
  if (route === "/auth/csrf")
    schema = z.object({ csrf_token: z.string().min(1) }).strict();
  else if (route === "/auth/me" || route === "/auth/otp/verify") schema = self;
  else if (route === "/auth/login") schema = z.union([self, challenge]);
  else if (
    ["/auth/register", "/auth/otp/resend", "/auth/password/recovery"].includes(
      route,
    )
  )
    schema = challenge;
  else if (route === "/finance/summary")
    schema = z
      .object({
        currency: z.literal("PKR"),
        total_deposits: amount,
        total_expenses: amount,
        collective_balance: amount,
        collective_category_expenses: amount,
        member_count: z.number().int(),
        group_count: z.number().int(),
      })
      .strict();
  else if (route === "/funds")
    schema = z
      .object({
        funds: z.array(fund),
        totals: z
          .object({
            expected_total: amount,
            collected: amount,
            still_to_collect: amount,
            spent: amount,
            balance_left: amount,
          })
          .strict(),
        outside_summary: z
          .object({ collected: amount, spent: amount, balance_left: amount })
          .strict(),
      })
      .strict();
  else if (route === "/funds/people")
    schema = z
      .object({
        funds: z.array(z.object({ id, name: z.string() }).strict()),
        people: z.array(fundPerson),
      })
      .strict();
  else if (/^\/funds\/[^/]+$/.test(route))
    schema = z.object({ fund, people: z.array(fundPerson) }).strict();
  else if (route === "/me/dues")
    schema = z
      .object({
        rows: z.array(
          z
            .object({
              fund_id: id,
              fund_name: z.string(),
              owed: amount,
              due_at: z.string().nullable(),
              effective_due_at: z.string().nullable(),
              extension_status: extensionStatus.nullable(),
            })
            .strict(),
        ),
        still_owed: amount,
      })
      .strict();
  else if (
    route === "/admin/funds" ||
    /^\/admin\/funds\/[^/]+(\/members)?$/.test(route)
  )
    schema = fund;
  else if (route === "/notices") schema = page(notice);
  else if (
    route === "/admin/notices" ||
    /^\/admin\/notices\/[^/]+$/.test(route)
  )
    schema = notice;
  else if (route === "/me/notifications") schema = page(notification);
  else if (route === "/me/notifications/count")
    schema = z.object({ unread: z.number().int().nonnegative() }).strict();
  else if (route === "/me/notifications/read-all")
    schema = z.object({ updated: z.number().int().nonnegative() }).strict();
  else if (/^\/me\/notifications\/[^/]+\/read$/.test(route))
    schema = notification;
  else if (route === "/admin/extensions" && method === "GET")
    schema = page(extension);
  else if (route === "/me/extensions" && method === "GET")
    schema = page(extension);
  else if (
    route === "/me/extensions" ||
    /^\/me\/extensions\/[^/]+\/cancel$/.test(route) ||
    /^\/admin\/extensions\/[^/]+\/decide$/.test(route)
  )
    schema = extension;
  else if (route === "/me/feedback")
    schema = method === "GET" ? page(feedback) : feedback;
  else if (/^\/me\/feedback\/[^/]+\/hide$/.test(route))
    schema = z.object({ id, hidden: z.literal(true) }).strict();
  else if (
    route === "/admin/roles" ||
    /^\/admin\/roles\/(group-admins|team-leads)\/[^/]+$/.test(route)
  )
    schema = roles;
  else if (route === "/me/balance") schema = myBalance;
  else if (route === "/admin/balances") schema = adminBalances;
  else if (/^\/admin\/expenses\/[^/]+\/split$/.test(route))
    schema = expenseMoney;
  else if (/^\/groups\/[^/]+\/records$/.test(route))
    schema = method === "GET" ? groupRecords : groupRecord;
  else if (/^\/group-records\/[^/]+(\/(cancel|decide|void))?$/.test(route))
    schema = groupRecord;
  else if (route === "/group-approvals") schema = page(groupRecord);
  else if (route === "/group-admin/groups") schema = z.array(managedGroup);
  else if (route === "/admin/feedback") schema = page(adminFeedback);
  else if (/^\/admin\/feedback\/[^/]+\/update$/.test(route))
    schema = adminFeedback;
  else if (route === "/members") schema = page(member);
  else if (route === "/groups") schema = z.array(group);
  else if (/^\/members\/[^/]+$/.test(route)) schema = member;
  else if (/^\/groups\/[^/]+$/.test(route))
    schema = group.extend({ members: z.array(person) }).strict();
  else if (/^\/transactions\/[^/]+$/.test(route)) schema = transaction;
  else if (route === "/transactions") schema = page(transaction);
  else if (
    route === "/deposits" ||
    route === "/expenses" ||
    /^\/transactions\/[^/]+\/void$/.test(route)
  )
    schema = transaction;
  else if (/^\/transactions\/[^/]+\/replace$/.test(route))
    schema = z
      .object({ original: transaction, replacement: transaction })
      .strict();
  else if (route === "/admin/registrations") schema = page(registration);
  else if (
    /^\/admin\/(registrations|users)\/[^/]+\/(approve|reject|suspend|restore)$/.test(
      route,
    )
  )
    schema = registration;
  else if (route === "/admin/audit-events") schema = page(audit);
  else if (route === "/admin/members/available")
    schema = z.array(z.object({ id, name: z.string(), group_id: id }).strict());
  else if (method === "POST" && /^\/admin\/members\/[^/]+\/remove$/.test(route))
    schema = z
      .object({ member_deleted: z.boolean(), account_removed: z.boolean() })
      .strict();
  else if (method === "PATCH" && route.startsWith("/admin/members/"))
    schema = z
      .object({ id, name: z.string(), group_id: id, version: z.number().int() })
      .strict();
  else if (method === "PATCH" && route.startsWith("/admin/groups/"))
    schema = group.pick({ id: true, code: true, name: true, version: true });
  else if (method === "PUT" && route === "/me/avatar")
    schema = z
      .object({
        avatar_url: z.string().nullable(),
        version: z.number().int(),
      })
      .strict();
  if (!schema) throw new Error("No response contract for this operation.");
  return schema.parse(value);
}
