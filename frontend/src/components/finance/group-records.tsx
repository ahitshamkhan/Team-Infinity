"use client";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { ArrowDown, LoaderCircle, Plus, ReceiptText } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { api } from "@/lib/api";
import type {
  ApprovalsTab,
  GroupRecordStatus,
  GroupRecordsView,
  GroupRecordView,
  PageResult,
  PersonRef,
} from "@/lib/contracts";
import { businessToday, displayDate, money } from "@/lib/money";
import { BalanceText } from "./balance-screens";
import { ConfirmDialog } from "./confirm-dialog";
import {
  Badge,
  EmptyState,
  Field,
  MoneyText,
  Pagination,
  Panel,
} from "./primitives";
import {
  MoneySplitFields,
  draftError,
  emptyDraft,
  payerPayload,
  type MoneyDraft,
} from "./split-controls";

const PREVIEW = "Preview only. Nothing was saved.";

const statusBadge: Record<
  GroupRecordStatus,
  { label: string; tone: "success" | "warning" | "danger" | "neutral" }
> = {
  pending: { label: "Waiting", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  replaced: { label: "Replaced", tone: "neutral" },
  voided: { label: "Voided", tone: "danger" },
};

type Action = {
  kind: "approve" | "reject" | "void" | "cancel";
  record: GroupRecordView;
} | null;
type Editing =
  | { mode: "add"; type: "deposit" | "purchase" }
  | { mode: "edit" | "change"; record: GroupRecordView }
  | null;

function RecordCard({
  record,
  showGroup = false,
  href,
  onAction,
  onEdit,
}: {
  record: GroupRecordView;
  showGroup?: boolean;
  href?: (path: string) => string;
  onAction: (action: Action) => void;
  onEdit?: (editing: Editing) => void;
}) {
  const status = statusBadge[record.status];
  const act = (kind: NonNullable<Action>["kind"]) => onAction({ kind, record });
  return (
    <li
      aria-label={record.title}
      className="min-w-0 rounded-2xl border border-line p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-bold break-words">{record.title}</p>
          <p className="text-[13px] text-muted-foreground">
            {record.kind === "deposit"
              ? `Deposit by ${record.member_name}`
              : "Purchase"}{" "}
            · {displayDate(record.business_date)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MoneyText value={record.amount} />
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
      </div>
      {showGroup && (
        <p className="mt-2 text-sm">
          {href ? (
            <Link
              className="font-bold text-primary hover:underline"
              href={href(`/groups/${record.group_id}`)}
            >
              {record.group_name}
            </Link>
          ) : (
            record.group_name
          )}
        </p>
      )}
      {record.note && <p className="mt-2 text-sm break-words">{record.note}</p>}
      {record.kind === "purchase" && (
        <p className="mt-2 text-sm break-words text-muted-foreground">
          {record.paid_by.length
            ? `Own money: ${record.paid_by.map((p) => `${p.name} ${money(p.amount)}`).join(", ")}. `
            : "Paid by group money. "}
          Divided between {record.shares.length}.
        </p>
      )}
      <p className="mt-2 text-[13px] break-words text-muted-foreground">
        {record.replaces_id ? "Change request. " : ""}
        {record.pending_change_id ? "A change is waiting. " : ""}
        Added by {record.created_by_name} on{" "}
        {displayDate(record.created_at.slice(0, 10))}
        {record.decided_by_name && record.decided_at
          ? `. ${status.label} · ${record.decided_by_name}, ${displayDate(record.decided_at.slice(0, 10))}`
          : ""}
        {record.decision_note ? `. Note: ${record.decision_note}` : ""}
      </p>
      <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
        {record.can_decide && (
          <>
            <Button size="sm" onClick={() => act("approve")}>
              Approve
            </Button>
            <Button size="sm" variant="outline" onClick={() => act("reject")}>
              Reject
            </Button>
          </>
        )}
        {onEdit && record.can_edit && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => onEdit({ mode: "edit", record })}
          >
            {record.status === "rejected" ? "Edit and send again" : "Edit"}
          </Button>
        )}
        {onEdit && record.can_request_change && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => onEdit({ mode: "change", record })}
          >
            Request a change
          </Button>
        )}
        {record.can_cancel && (
          <Button size="sm" variant="ghost" onClick={() => act("cancel")}>
            Cancel record
          </Button>
        )}
        {record.can_void && (
          <Button size="sm" variant="ghost" onClick={() => act("void")}>
            Void
          </Button>
        )}
      </div>
    </li>
  );
}

function ActionDialog({
  action,
  preview,
  onClose,
  onSaved,
}: {
  action: NonNullable<Action>;
  preview: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [note, setNote] = useState("");
  const { kind, record } = action;
  const text = {
    approve: ["Approve record", "Approve"],
    reject: ["Reject record", "Reject"],
    void: ["Void record", "Void"],
    cancel: ["Cancel record", "Cancel record"],
  }[kind];
  return (
    <ConfirmDialog
      title={text[0]}
      message={`${record.title} · ${money(record.amount)} · ${record.group_name}`}
      confirmLabel={text[1]}
      destructive={kind !== "approve"}
      preview={preview && PREVIEW}
      onClose={onClose}
      onDone={onSaved}
      onConfirm={async () => {
        const version = record.version;
        if (kind !== "approve" && kind !== "cancel" && note.trim().length < 5)
          throw new Error("Give a reason of at least five characters.");
        const [path, body] =
          kind === "cancel"
            ? ["cancel", { expected_version: version }]
            : kind === "void"
              ? ["void", { expected_version: version, reason: note.trim() }]
              : [
                  "decide",
                  {
                    expected_version: version,
                    decision: kind,
                    ...(note.trim() ? { note: note.trim() } : {}),
                  },
                ];
        await api(`/group-records/${record.id}/${path}`, {
          method: "POST",
          body: JSON.stringify(body),
        });
      }}
    >
      {kind !== "cancel" && (
        <Field
          id="record-note"
          label={kind === "approve" ? "Note (optional)" : "Reason"}
        >
          <Textarea
            id="record-note"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      )}
    </ConfirmDialog>
  );
}

function initialDraft(
  record: GroupRecordView | undefined,
  members: PersonRef[],
): MoneyDraft {
  if (!record || record.kind !== "purchase") return emptyDraft();
  const ids = record.shares.map((s) => s.member_id);
  const everyone =
    ids.length === members.length && members.every((m) => ids.includes(m.id));
  return {
    ...emptyDraft(everyone ? "everyone" : "members"),
    memberIds: everyone ? [] : ids,
    payers: record.paid_by.map((p) => ({
      member_id: p.member_id,
      amount: p.amount,
    })),
  };
}

function RecordDialog({
  editing,
  groupId,
  members,
  preview,
  onClose,
  onSaved,
}: {
  editing: NonNullable<Editing>;
  groupId: string;
  members: PersonRef[];
  preview: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const record = editing.mode === "add" ? undefined : editing.record;
  const type = editing.mode === "add" ? editing.type : editing.record.kind;
  const [amount, setAmount] = useState(record?.amount ?? "");
  const [draft, setDraft] = useState(() => initialDraft(record, members));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // One key per dialog: it becomes the record id, so a repeat cannot add twice.
  const key = useRef<string | null>(null);
  const sending = useRef(false);
  const title =
    editing.mode === "add"
      ? type === "deposit"
        ? "Add deposit"
        : "Add purchase"
      : editing.mode === "change"
        ? "Request a change"
        : "Edit record";

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;
    const f = new FormData(e.currentTarget);
    const get = (name: string) => String(f.get(name) || "").trim();
    if (
      !/^\d{1,12}(\.\d{1,2})?$/.test(get("amount")) ||
      /^0+(\.0{1,2})?$/.test(get("amount"))
    )
      return setError("Enter a positive PKR amount.");
    if (!get("title")) return setError("Enter a title.");
    const problem = type === "purchase" ? draftError(draft, get("amount")) : "";
    if (problem) return setError(problem);
    if (preview) return setError(PREVIEW);
    const payload = {
      kind: type,
      title: get("title"),
      amount: get("amount"),
      business_date: get("date"),
      note: get("note"),
      ...(type === "deposit"
        ? { member_id: get("member_id") }
        : {
            paid_by: payerPayload(draft),
            split:
              draft.kind === "members"
                ? { kind: "members", member_ids: draft.memberIds }
                : { kind: "everyone" },
          }),
    };
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      if (editing.mode === "edit")
        await api(`/group-records/${record!.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            ...payload,
            expected_version: record!.version,
          }),
        });
      else {
        key.current ??= crypto.randomUUID();
        await api(`/groups/${groupId}/records`, {
          method: "POST",
          headers: { "Idempotency-Key": key.current },
          body: JSON.stringify({
            ...payload,
            ...(editing.mode === "change" ? { replaces_id: record!.id } : {}),
          }),
        });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={title}
      description={
        editing.mode === "change"
          ? "The approved record stays until this change is approved."
          : "It counts only after it is approved."
      }
    >
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="contents">
          <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            <div className="sm:col-span-2">
              <Field id="record-title" label="Title">
                <Input
                  id="record-title"
                  name="title"
                  required
                  maxLength={160}
                  defaultValue={record?.title}
                />
              </Field>
            </div>
            {type === "deposit" && (
              <div className="sm:col-span-2">
                <Field id="record-member" label="Depositing member">
                  <Select
                    id="record-member"
                    name="member_id"
                    required
                    defaultValue={record?.member_id ?? ""}
                  >
                    <option value="">Select a member</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            )}
            <Field id="record-amount" label="Amount (PKR)">
              <Input
                id="record-amount"
                name="amount"
                inputMode="decimal"
                placeholder="0.00"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
            <Field id="record-date" label="Date">
              <Input
                id="record-date"
                name="date"
                type="date"
                required
                defaultValue={record?.business_date ?? businessToday()}
              />
            </Field>
            {type === "purchase" && (
              <MoneySplitFields
                idPrefix="record"
                amount={amount}
                draft={draft}
                onChange={setDraft}
                people={members}
                everyone={members.length}
                everyoneLabel={`Everyone in the group (${members.length})`}
                fundName="Group money"
              />
            )}
            <div className="sm:col-span-2">
              <Field id="record-description" label="Note (optional)">
                <Textarea
                  id="record-description"
                  name="note"
                  maxLength={1000}
                  defaultValue={record?.note}
                />
              </Field>
            </div>
            {error && (
              <p
                role="alert"
                className="rounded-2xl bg-soft-red p-3.5 text-sm font-semibold text-soft-red-ink sm:col-span-2"
              >
                {error}
              </p>
            )}
            <div className="flex justify-end sm:col-span-2">
              <Button type="submit" disabled={busy}>
                {busy && <LoaderCircle aria-hidden className="animate-spin" />}
                {busy ? "Sending…" : "Send for approval"}
              </Button>
            </div>
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}

/** A group's own money, member balances and records. Only for allowed viewers. */
export function GroupRecordsSection({
  data,
  preview,
  onSaved,
}: {
  data: GroupRecordsView;
  preview: boolean;
  onSaved: (message: string) => void;
}) {
  const [action, setAction] = useState<Action>(null);
  const [editing, setEditing] = useState<Editing>(null);
  return (
    <div className="mb-6 grid gap-5">
      <Panel
        title="Group money"
        description="Private to this group. It is separate from the team fund."
        action={
          data.can_add && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => setEditing({ mode: "add", type: "deposit" })}
              >
                <ArrowDown aria-hidden />
                Add deposit
              </Button>
              <Button
                onClick={() => setEditing({ mode: "add", type: "purchase" })}
              >
                <Plus aria-hidden />
                Add purchase
              </Button>
            </div>
          )
        }
      >
        <p className="px-6 pb-4 text-[28px] font-extrabold break-words tabular-nums">
          {money(data.money)}
        </p>
        <h3 className="px-6 pb-2 text-sm font-bold">Member balances</h3>
        <ul className="grid gap-1 px-6 pb-6">
          {data.balances.map((b) => (
            <li
              key={b.member_id}
              className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-line-soft py-2"
            >
              <span className="min-w-0 text-sm font-bold break-words">
                {b.name}
                {b.current ? "" : " (left the group)"}
              </span>
              <span className="text-sm">
                <BalanceText value={b.balance} />
              </span>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Group records" description="Only approved records count.">
        {data.records.length ? (
          <ul className="grid gap-3 px-6 pb-6">
            {data.records.map((r) => (
              <RecordCard
                key={r.id}
                record={r}
                onAction={setAction}
                onEdit={setEditing}
              />
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={ReceiptText}
            title="No group records yet"
            description="The team lead adds deposits and purchases here."
          />
        )}
      </Panel>
      {editing && (
        <RecordDialog
          editing={editing}
          groupId={data.group_id}
          members={data.members}
          preview={preview}
          onClose={() => setEditing(null)}
          onSaved={() => onSaved("Sent for approval.")}
        />
      )}
      {action && (
        <ActionDialog
          action={action}
          preview={preview}
          onClose={() => setAction(null)}
          onSaved={() => onSaved("Record updated.")}
        />
      )}
    </div>
  );
}

export function GroupApprovalsScreen({
  data,
  tab,
  page,
  href,
  preview,
  onView,
  onSaved,
}: {
  data: PageResult<GroupRecordView>;
  tab: ApprovalsTab;
  page: number;
  href: (path: string) => string;
  preview: boolean;
  onView: (tab: ApprovalsTab, page: number) => void;
  onSaved: (message: string) => void;
}) {
  const [action, setAction] = useState<Action>(null);
  return (
    <Panel title="Group approvals">
      <div
        role="group"
        aria-label="Which records"
        className="flex gap-2 px-6 pb-4"
      >
        {(["pending", "history"] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={tab === v}
            onClick={() => onView(v, 1)}
            className={buttonVariants({
              variant: tab === v ? "default" : "outline",
              size: "sm",
            })}
          >
            {v === "pending" ? "Pending" : "History"}
          </button>
        ))}
      </div>
      {data.items.length ? (
        <ul className="grid gap-3 px-6 pb-6">
          {data.items.map((r) => (
            <RecordCard
              key={r.id}
              record={r}
              showGroup
              href={href}
              onAction={setAction}
            />
          ))}
        </ul>
      ) : (
        <EmptyState
          title={tab === "pending" ? "Nothing waiting" : "No history yet"}
          description="Records from team leads appear here."
        />
      )}
      <Pagination
        page={page}
        total={data.total}
        onChange={(next) => onView(tab, next)}
      />
      {action && (
        <ActionDialog
          action={action}
          preview={preview}
          onClose={() => setAction(null)}
          onSaved={() => onSaved("Record updated.")}
        />
      )}
    </Panel>
  );
}
