"use client";
import { useState } from "react";
import {
  ArrowDown,
  Ban,
  CircleCheck,
  Database,
  History,
  LogIn,
  MailCheck,
  Pencil,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  UserX,
  type LucideIcon,
} from "lucide-react";
import type { AuditView, RegistrationView } from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Avatar, Badge, EmptyState, IconBadge, type Tone } from "./primitives";
import type { AdminAction } from "./admin-dialogs";
const dangerOutline =
  "border-destructive/40 text-destructive hover:bg-soft-red";
export function ApprovalTable({
  rows,
  onAction,
}: {
  rows: RegistrationView[];
  onAction: (a: AdminAction) => void;
}) {
  if (!rows.length)
    return (
      <EmptyState
        icon={CircleCheck}
        title="No applications in this view"
        description="Verified applications awaiting review will appear here."
      />
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">
          Registration and account administration
        </caption>
        <thead>
          <tr>
            {["Applicant", "Verification", "Status", "Actions"].map((h) => (
              <th
                key={h}
                scope="col"
                className="h-12 px-[22px] text-[12px] font-extrabold tracking-[0.04em] whitespace-nowrap text-faint uppercase"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-[#eff2f0] [&>tr:hover]:bg-[#f7faf8]">
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="min-w-56 px-[22px] py-3.5">
                <div className="flex items-center gap-3.5">
                  <Avatar name={r.name} size={44} />
                  <div className="min-w-0">
                    <p className="text-[15px] font-extrabold">{r.name}</p>
                    <p className="mt-0.5 text-[13px] font-medium text-muted-foreground">
                      {r.email}
                    </p>
                    <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                      <time dateTime={r.created_at}>
                        {new Date(r.created_at).toLocaleDateString("en-GB", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                          timeZone: "Asia/Karachi",
                        })}
                      </time>
                    </p>
                  </div>
                </div>
              </td>
              <td className="px-[22px] py-3.5">
                {r.email_verified_at ? "Email verified" : "Not verified"}
              </td>
              <td className="px-[22px] py-3.5">
                <Badge
                  tone={
                    r.status === "approved"
                      ? "success"
                      : r.status === "pending"
                        ? "warning"
                        : "neutral"
                  }
                >
                  {r.status}
                </Badge>
              </td>
              <td className="px-[22px] py-3.5">
                <div className="flex gap-2">
                  {r.status === "pending" && (
                    <>
                      <Button
                        disabled={!r.email_verified_at}
                        onClick={() => onAction({ kind: "approve", record: r })}
                      >
                        Review & approve
                      </Button>
                      <Button
                        variant="outline"
                        className={dangerOutline}
                        onClick={() => onAction({ kind: "reject", record: r })}
                      >
                        Reject
                      </Button>
                    </>
                  )}
                  {r.status === "approved" && (
                    <Button
                      variant="outline"
                      className={dangerOutline}
                      onClick={() => onAction({ kind: "suspend", record: r })}
                    >
                      Suspend
                    </Button>
                  )}
                  {r.status === "suspended" && (
                    <Button
                      variant="outline"
                      onClick={() => onAction({ kind: "restore", record: r })}
                    >
                      Restore
                    </Button>
                  )}
                  {["unverified", "rejected"].includes(r.status) && (
                    <span className="text-muted-foreground">
                      No available action
                    </span>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const OPERATION_LABELS: Record<string, string> = {
  "deposit.create": "Deposit recorded",
  "expense.create": "Expense recorded",
  "transaction.void": "Transaction voided",
  "transaction.replace": "Transaction corrected",
  "user.approve": "Member approved",
  "user.reject": "Member rejected",
  "user.suspend": "Account suspended",
  "user.restore": "Account restored",
  "member.create": "Member created",
  "member.remove": "Member removed",
  "admin.bootstrap": "Admin account bootstrapped",
  "admin.login": "Admin verified login",
  "registration.verify": "Email verified",
  "roster.import": "Roster imported",
  "admins.provision": "Admins provisioned",
};

const FIELD_LABELS: Record<string, string> = {
  kind: "Type",
  title: "Title",
  amount: "Amount",
  status: "Status",
  currency: "Currency",
  description: "Description",
  business_date: "Business date",
  expense_category: "Category",
  member_name_snapshot: "Member",
  group_code_snapshot: "Group code",
  group_name_snapshot: "Group",
  recorded_by_name_snapshot: "Recorded by",
  void_reason: "Void reason",
  voided_at: "Voided at",
  created_at: "Created at",
  email_normalized: "Email",
  name: "Name",
  slot: "Admin slot",
  groups_count: "Groups",
  members_count: "Members",
  slots_provisioned: "Slots provisioned",
};

const TECHNICAL_KEYS = new Set([
  "id",
  "group_id",
  "member_id",
  "recorded_by",
  "voided_by",
  "replaces_id",
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function formatFieldLabel(key: string): string {
  if (FIELD_LABELS[key]) return FIELD_LABELS[key];
  return key.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatAuditValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (
    key === "amount" &&
    (typeof value === "string" || typeof value === "number")
  )
    return `PKR ${Number(value).toLocaleString("en-PK", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
      const d = new Date(value);
      if (!Number.isNaN(d.getTime())) {
        return (
          d.toLocaleString("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "UTC",
          }) + " UTC"
        );
      }
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const d = new Date(`${value}T00:00:00Z`);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        });
      }
    }
    if (["kind", "status", "expense_category"].includes(key))
      return value.charAt(0).toUpperCase() + value.slice(1);
    return value;
  }
  if (typeof value === "number") return String(value);
  return JSON.stringify(value);
}

function SnapshotCard({
  data,
  other,
  side,
}: {
  data: Record<string, unknown>;
  other: Record<string, unknown> | null;
  side: "before" | "after";
}) {
  const changed = (key: string) =>
    other !== null && JSON.stringify(data[key]) !== JSON.stringify(other[key]);
  const entries = Object.entries(data).filter(
    ([key, val]) =>
      !TECHNICAL_KEYS.has(key) && val !== null && val !== undefined,
  );
  const rows = entries.length > 0 ? entries : Object.entries(data);

  return (
    <dl className="divide-y divide-[#e9eeeb] rounded-2xl bg-background">
      {rows.map(([key, val]) => (
        <div
          key={key}
          className="grid grid-cols-1 gap-1 px-4 py-2.5 sm:grid-cols-[150px_1fr] sm:items-baseline sm:gap-4"
        >
          <dt className="text-xs font-medium text-muted-foreground">
            {formatFieldLabel(key)}
          </dt>
          <dd
            className={`min-w-0 text-sm break-words ${
              key === "amount" ? "font-semibold" : ""
            } ${
              side === "before" && changed(key)
                ? "text-soft-red-ink line-through"
                : side === "after" && (other === null || changed(key))
                  ? "font-semibold text-brand-ink"
                  : "text-foreground"
            }`}
          >
            {formatAuditValue(key, val)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function AuditDiff({ row }: { row: AuditView }) {
  const beforeObj = isPlainObject(row.before_values) ? row.before_values : null;
  const afterObj = isPlainObject(row.after_values) ? row.after_values : null;
  const opLabel = OPERATION_LABELS[row.operation] ?? row.operation;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-background px-4 py-3">
        <div className="grid gap-0.5">
          <div className="flex items-center gap-2">
            <Badge tone="neutral">{opLabel}</Badge>
            <span className="text-xs text-muted-foreground">
              {row.operation}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            By{" "}
            <span className="font-medium text-foreground">
              {row.actor_label}
            </span>
            {" · "}
            {formatAuditValue("created_at", row.occurred_at)}
          </p>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <div>
            {row.entity_type}
            {row.entity_id ? ` · ${row.entity_id.slice(0, 8)}…` : ""}
          </div>
        </div>
      </div>

      {row.reason && (
        <div className="rounded-2xl bg-soft-amber text-soft-amber-ink px-4 py-2.5 text-sm">
          <span className="text-xs font-medium text-muted-foreground">
            Reason:{" "}
          </span>
          <span className="font-medium text-foreground">{row.reason}</span>
        </div>
      )}

      {beforeObj && (
        <div>
          <h3 className="mb-2 text-sm font-semibold">Before</h3>
          <SnapshotCard data={beforeObj} other={afterObj} side="before" />
        </div>
      )}

      {afterObj ? (
        <div>
          <h3 className="mb-2 text-sm font-semibold">After</h3>
          <SnapshotCard data={afterObj} other={beforeObj} side="after" />
        </div>
      ) : (
        <div>
          <h3 className="mb-2 text-sm font-semibold">After</h3>
          <p className="rounded-2xl bg-background px-4 py-3 text-sm text-muted-foreground">
            No post-change snapshot recorded.
          </p>
        </div>
      )}

      <details className="rounded-2xl bg-background px-4 py-2.5 text-xs text-muted-foreground">
        <summary className="cursor-pointer font-medium hover:text-foreground">
          View technical JSON snapshot
        </summary>
        <div className="mt-3 grid gap-3">
          {row.before_values !== null && (
            <pre className="max-h-48 overflow-auto rounded-xl bg-card p-3 text-[11px]">
              {JSON.stringify(row.before_values, null, 2)}
            </pre>
          )}
          <pre className="max-h-48 overflow-auto rounded-xl bg-card p-3 text-[11px]">
            {JSON.stringify(row.after_values, null, 2)}
          </pre>
        </div>
      </details>
    </div>
  );
}
const OPERATION_BADGES: Record<string, { icon: LucideIcon; tone: Tone }> = {
  "deposit.create": { icon: ArrowDown, tone: "green" },
  "expense.create": { icon: ReceiptText, tone: "orange" },
  "transaction.void": { icon: Ban, tone: "red" },
  "transaction.replace": { icon: Pencil, tone: "blue" },
  "user.approve": { icon: UserCheck, tone: "green" },
  "user.reject": { icon: UserX, tone: "red" },
  "user.suspend": { icon: Ban, tone: "red" },
  "user.restore": { icon: RotateCcw, tone: "green" },
  "admin.bootstrap": { icon: ShieldCheck, tone: "blue" },
  "admin.login": { icon: LogIn, tone: "grey" },
  "registration.verify": { icon: MailCheck, tone: "green" },
  "roster.import": { icon: Database, tone: "blue" },
  "admins.provision": { icon: ShieldCheck, tone: "blue" },
};
export function AuditTable({ rows }: { rows: AuditView[] }) {
  const [detail, setDetail] = useState<AuditView | null>(null);
  if (!rows.length) return <EmptyState title="No audit events found" />;
  return (
    <>
      <ol aria-label="Administrator audit events" className="px-5 pb-3 sm:px-6">
        {rows.map((r) => {
          const badge = OPERATION_BADGES[r.operation] ?? {
            icon: History,
            tone: "grey" as const,
          };
          return (
            <li key={r.id} className="group relative flex gap-3.5 py-2.5">
              <span
                aria-hidden
                className="absolute top-[58px] -bottom-1.5 left-[21px] w-0.5 bg-[#edf0ee] group-last:hidden"
              />
              <IconBadge icon={badge.icon} tone={badge.tone} size={44} />
              <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 break-words">
                  <p className="text-[15px] font-bold">{r.actor_label}</p>
                  <p className="mt-0.5 text-sm font-medium">{r.operation}</p>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">
                    {r.occurred_at.replace("T", " ").replace("Z", " UTC")}
                    {" · "}
                    {r.entity_type}
                  </p>
                </div>
                <Button variant="outline" onClick={() => setDetail(r)}>
                  Inspect event
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
      <Dialog
        open={!!detail}
        onOpenChange={(v) => !v && setDetail(null)}
        title="Audit event"
        description={detail?.operation}
      >
        {detail && <AuditDiff row={detail} />}
      </Dialog>
    </>
  );
}
