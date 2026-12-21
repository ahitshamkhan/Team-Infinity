"use client";
import { useState, type FormEvent } from "react";
import {
  Archive,
  CircleAlert,
  LoaderCircle,
  Megaphone,
  Plus,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  FundView,
  GroupView,
  NoticeView,
  PageResult,
} from "@/lib/contracts";
import { dueToInput, inputToDue } from "@/lib/fund-format";
import { money } from "@/lib/money";
import { displayNoticeDue, suggestPerPerson } from "@/lib/notice-format";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { useNow } from "./notice-banner";
import { Badge, EmptyState, Field, IconBadge, Panel } from "./primitives";
import { UpcomingItem } from "./upcoming-purchases";

const TH =
  "h-12 px-[18px] text-[12px] font-extrabold tracking-[0.04em] whitespace-nowrap text-faint uppercase";
const TD = "px-[18px] py-3 text-sm";
const AMOUNT = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;
const kindLabel: Record<NoticeView["kind"], string> = {
  payment_due: "Payment due",
  purchase: "Purchase",
  general: "General",
};

function ErrorBanner({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-2xl bg-soft-red p-3.5 text-sm font-semibold text-soft-red-ink"
    >
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 break-words">{message}</span>
    </p>
  );
}

type Dialogs =
  | { kind: "form"; notice?: NoticeView }
  | { kind: "archive"; notice: NoticeView };

export function ManageNoticesPanel({
  notices,
  funds,
  groups,
  memberTotal,
  preview,
  onSaved,
}: {
  notices: PageResult<NoticeView>;
  funds: FundView[];
  groups: GroupView[];
  memberTotal: number;
  preview: boolean;
  onSaved: () => void;
}) {
  const [dialog, setDialog] = useState<Dialogs | null>(null);
  return (
    <>
      <Panel
        title="Notices"
        description="Active notices appear on every member's Overview until they are archived."
        action={
          <Button onClick={() => setDialog({ kind: "form" })}>
            <Plus aria-hidden />
            New notice
          </Button>
        }
      >
        {notices.items.length ? (
          <div className="relative max-w-full overflow-x-auto">
            <table className="w-full text-left">
              <caption className="sr-only">
                Active notices with audience, amount and due date
              </caption>
              <thead>
                <tr>
                  <th scope="col" className={TH}>
                    Notice
                  </th>
                  <th scope="col" className={TH}>
                    Kind
                  </th>
                  <th scope="col" className={TH}>
                    Audience
                  </th>
                  <th scope="col" className={`${TH} text-right`}>
                    Amount
                  </th>
                  <th scope="col" className={TH}>
                    Due
                  </th>
                  <th scope="col" className={TH}>
                    Email
                  </th>
                  <th scope="col" className={TH}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {notices.items.map((n) => (
                  <tr key={n.id} className="border-t border-[#eff2f0]">
                    <th
                      scope="row"
                      className={`${TD} min-w-[220px] text-left text-[15px] font-bold`}
                    >
                      {n.title}
                      {n.important && (
                        <span className="ml-2 align-middle">
                          <Badge tone="warning">Important</Badge>
                        </span>
                      )}
                    </th>
                    <td className={`${TD} whitespace-nowrap`}>
                      {kindLabel[n.kind]}
                    </td>
                    <td className={`${TD} whitespace-nowrap`}>
                      {n.audience === "everyone"
                        ? "Everyone"
                        : n.audience === "groups"
                          ? `Groups: ${n.groups.map((g) => g.code).join(", ")}`
                          : `Members of ${n.fund_name ?? "a fund"}`}
                    </td>
                    <td
                      className={`${TD} text-right whitespace-nowrap tabular-nums`}
                    >
                      {n.amount ? (
                        money(n.amount)
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td className={`${TD} whitespace-nowrap`}>
                      {n.due_at ? (
                        displayNoticeDue(n.due_at)
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td className={`${TD} whitespace-nowrap`}>
                      <Badge tone={n.email_sent_at ? "success" : "neutral"}>
                        {n.email_sent_at ? "Sent" : "Not sent"}
                      </Badge>
                    </td>
                    <td className={`${TD} whitespace-nowrap`}>
                      <div className="flex gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={`Edit ${n.title}`}
                          onClick={() => setDialog({ kind: "form", notice: n })}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={`Archive ${n.title}`}
                          onClick={() =>
                            setDialog({ kind: "archive", notice: n })
                          }
                        >
                          Archive
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={Megaphone}
            title="No active notices"
            description="Post a notice to remind members about a payment, a purchase or anything else."
            action={
              <Button onClick={() => setDialog({ kind: "form" })}>
                New notice
              </Button>
            }
          />
        )}
      </Panel>
      {dialog?.kind === "form" && (
        <NoticeFormDialog
          notice={dialog.notice}
          funds={funds}
          groups={groups}
          memberTotal={memberTotal}
          preview={preview}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}
      {dialog?.kind === "archive" && (
        <ArchiveDialog
          notice={dialog.notice}
          preview={preview}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}
    </>
  );
}

function NoticeFormDialog({
  notice,
  funds,
  groups,
  memberTotal,
  preview,
  onClose,
  onSaved,
}: {
  notice?: NoticeView;
  funds: FundView[];
  groups: GroupView[];
  memberTotal: number;
  preview: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState<NoticeView["kind"]>(
    notice?.kind ?? "general",
  );
  const [fundId, setFundId] = useState(notice?.fund_id ?? "");
  const [title, setTitle] = useState(notice?.title ?? "");
  const [text, setText] = useState(notice?.body ?? "");
  const [items, setItems] = useState(notice?.items ?? "");
  const [amount, setAmount] = useState(notice?.amount ?? "");
  const [total, setTotal] = useState(notice?.total_cost ?? "");
  const [each, setEach] = useState(notice?.per_person_amount ?? "");
  const [eachTouched, setEachTouched] = useState(!!notice?.per_person_amount);
  const [purchaseAt, setPurchaseAt] = useState(
    dueToInput(notice?.purchase_at ?? null),
  );
  const [dueAt, setDueAt] = useState(dueToInput(notice?.due_at ?? null));
  const [audience, setAudience] = useState(notice?.audience ?? "everyone");
  const [groupIds, setGroupIds] = useState<string[]>(
    notice?.groups.map((g) => g.id) ?? [],
  );
  const [fundToggle, setFundToggle] = useState<boolean | null>(null);
  const [important, setImportant] = useState(notice?.important ?? true);
  const [email, setEmail] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const now = useNow(60_000);

  const people =
    audience === "everyone"
      ? memberTotal
      : audience === "groups"
        ? groups
            .filter((g) => groupIds.includes(g.id))
            .reduce((n, g) => n + g.member_count, 0)
        : (funds.find((f) => f.id === fundId)?.member_count ?? 0);
  const suggestion = suggestPerPerson(total, people);
  const eachValue = eachTouched ? each : (suggestion ?? each);
  const collects = kind === "purchase" || kind === "payment_due";
  const canCreateFund =
    !notice?.fund_id && collects && audience !== "fund_members" && !fundId;
  const createFund =
    canCreateFund &&
    (fundToggle ?? (AMOUNT.test(eachValue) && Number(eachValue) > 0));

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const money = (v: string) => !v || (AMOUNT.test(v) && Number(v) > 0);
    if (!title.trim()) return setError("Enter a title.");
    if (!text.trim()) return setError("Enter a message.");
    if (![amount, total, eachValue].every(money))
      return setError(
        "Enter a positive PKR amount with no more than two decimal places, or leave it blank.",
      );
    if (audience === "fund_members" && !fundId)
      return setError("Choose the fund whose members should see this notice.");
    if (audience === "groups" && !groupIds.length)
      return setError("Choose at least one group.");
    if (createFund && !eachValue)
      return setError(
        "Enter what each person pays to collect through a new fund.",
      );
    if (preview) return setError("Preview only. No notice was saved.");
    const body = {
      title: title.trim(),
      body: text.trim(),
      kind,
      items: items.trim() || null,
      fund_id: fundId || null,
      amount: amount.trim() || null,
      total_cost: total.trim() || null,
      per_person_amount: eachValue.trim() || null,
      purchase_at: inputToDue(purchaseAt),
      due_at: inputToDue(dueAt),
      audience,
      group_ids: audience === "groups" ? groupIds : [],
      important,
      ...(!notice || createFund ? { create_fund: createFund } : {}),
      ...(email && !notice?.email_sent_at ? { send_email: true } : {}),
      ...(notice ? { expected_version: notice.version } : {}),
    };
    setBusy(true);
    try {
      await api(notice ? `/admin/notices/${notice.id}` : "/admin/notices", {
        method: notice ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const draft: NoticeView = {
    id: "draft",
    title: title.trim() || "Notice title",
    body: text,
    kind,
    items: items.trim() || null,
    fund_id: fundId || null,
    fund_name: funds.find((f) => f.id === fundId)?.name ?? null,
    amount: AMOUNT.test(amount) ? amount : null,
    total_cost: AMOUNT.test(total) ? total : null,
    per_person_amount: AMOUNT.test(eachValue) ? eachValue : null,
    purchase_at: inputToDue(purchaseAt),
    due_at: inputToDue(dueAt),
    audience,
    groups: groups
      .filter((g) => groupIds.includes(g.id))
      .map((g) => ({ id: g.id, code: g.code, name: g.name })),
    important,
    email_sent_at: null,
    created_by: "",
    created_at: "",
    archived_at: null,
    version: 1,
    applies_to_me: true,
    my_owed: AMOUNT.test(eachValue) ? eachValue : null,
    my_status: AMOUNT.test(eachValue) ? "owes" : "not_included",
    progress: null,
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={notice ? "Edit notice" : "New notice"}
      description={
        notice
          ? notice.title
          : "Members see it on their Overview and in their notifications."
      }
    >
      <form onSubmit={submit} className="grid gap-5">
        <IconBadge icon={Megaphone} tone="amber" />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Kind" id="notice-kind">
            <Select
              id="notice-kind"
              name="kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as NoticeView["kind"])}
            >
              <option value="payment_due">Payment due</option>
              <option value="purchase">Purchase</option>
              <option value="general">General</option>
            </Select>
          </Field>
          <Field
            label="Fund (optional)"
            id="notice-fund"
            hint={createFund ? "A new fund will be created." : undefined}
          >
            <Select
              id="notice-fund"
              name="fund_id"
              value={fundId}
              disabled={createFund}
              onChange={(e) => setFundId(e.target.value)}
            >
              <option value="">No fund</option>
              {funds.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Title" id="notice-title">
          <Input
            id="notice-title"
            name="title"
            required
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="Message" id="notice-body">
          <Textarea
            id="notice-body"
            name="body"
            required
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
        <Field
          label="Items (one per line)"
          id="notice-items"
          hint="Optional. Shown as a short list on the dashboard."
        >
          <Textarea
            id="notice-items"
            name="items"
            maxLength={2000}
            value={items}
            onChange={(e) => setItems(e.target.value)}
          />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label="Purchase date and time"
            id="notice-purchase"
            hint="Asia/Karachi. Optional."
          >
            <Input
              id="notice-purchase"
              name="purchase_at"
              type="datetime-local"
              value={purchaseAt}
              onChange={(e) => setPurchaseAt(e.target.value)}
            />
          </Field>
          <Field
            label="Due date and time"
            id="notice-due"
            hint="Asia/Karachi. Optional."
          >
            <Input
              id="notice-due"
              name="due_at"
              type="datetime-local"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
            />
          </Field>
          <Field label="Total cost (PKR)" id="notice-total" hint="Optional.">
            <Input
              id="notice-total"
              name="total_cost"
              inputMode="decimal"
              placeholder="0.00"
              value={total}
              onChange={(e) => setTotal(e.target.value)}
            />
          </Field>
          <Field
            label="Each person pays (PKR)"
            id="notice-each"
            hint={
              suggestion && !eachTouched
                ? `Suggested: total ÷ ${people} people. You can change it.`
                : suggestion && eachValue !== suggestion
                  ? `Total ÷ ${people} people would be ${suggestion}.`
                  : "Optional."
            }
          >
            <Input
              id="notice-each"
              name="per_person_amount"
              inputMode="decimal"
              placeholder="0.00"
              value={eachValue}
              onChange={(e) => {
                setEach(e.target.value);
                setEachTouched(true);
              }}
            />
          </Field>
          <Field label="Amount (PKR, optional)" id="notice-amount">
            <Input
              id="notice-amount"
              name="amount"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Audience" id="notice-audience">
          <Select
            id="notice-audience"
            value={audience}
            onChange={(e) =>
              setAudience(e.target.value as NoticeView["audience"])
            }
          >
            <option value="everyone">Everyone</option>
            <option value="groups">Groups</option>
            <option value="fund_members">Fund members only</option>
          </Select>
        </Field>
        {audience === "groups" && (
          <fieldset className="grid gap-1 rounded-2xl bg-soft-grey p-3">
            <legend className="px-1 text-sm font-bold">Groups</legend>
            <div className="grid max-h-48 gap-0.5 overflow-y-auto sm:grid-cols-2">
              {groups.map((g) => (
                <label
                  key={g.id}
                  className="flex min-h-11 items-center gap-3 text-sm font-semibold"
                >
                  <input
                    type="checkbox"
                    checked={groupIds.includes(g.id)}
                    onChange={(e) =>
                      setGroupIds(
                        e.target.checked
                          ? [...groupIds, g.id]
                          : groupIds.filter((x) => x !== g.id),
                      )
                    }
                    className="size-5 accent-primary"
                  />
                  <span className="min-w-0 break-words">
                    {g.code} {g.name}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {canCreateFund && (
          <label className="flex min-h-11 items-center gap-3 text-sm font-bold">
            <input
              type="checkbox"
              checked={createFund}
              onChange={(e) => setFundToggle(e.target.checked)}
              className="size-5 accent-primary"
            />
            Collect through a new fund
          </label>
        )}
        <label className="flex min-h-11 items-center gap-3 text-sm font-bold">
          <input
            type="checkbox"
            name="important"
            checked={important}
            onChange={(e) => setImportant(e.target.checked)}
            className="size-5 accent-primary"
          />
          Important (shown as a banner on every page)
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm font-bold">
          <input
            type="checkbox"
            name="send_email"
            disabled={!!notice?.email_sent_at}
            checked={email}
            onChange={(e) => setEmail(e.target.checked)}
            className="size-5 accent-primary"
          />
          {notice?.email_sent_at ? "Email already sent" : "Also send email"}
        </label>
        <section aria-label="Dashboard card preview" className="ti-card p-5">
          <p className="text-[12px] font-extrabold tracking-[0.04em] text-faint uppercase">
            Preview
          </p>
          <ul className="mt-3">
            <UpcomingItem n={draft} now={now} />
          </ul>
        </section>
        {error && <ErrorBanner message={error} />}
        <div className="flex justify-end">
          <Button type="submit" disabled={busy}>
            {busy && <LoaderCircle aria-hidden className="animate-spin" />}
            {busy ? "Saving…" : notice ? "Save changes" : "Post notice"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ArchiveDialog({
  notice,
  preview,
  onClose,
  onSaved,
}: {
  notice: NoticeView;
  preview: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function archive() {
    setError("");
    if (preview) return setError("Preview only. No notice was archived.");
    setBusy(true);
    try {
      await api(`/admin/notices/${notice.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          archived: true,
          expected_version: notice.version,
        }),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title="Archive this notice?"
      description={`“${notice.title}” will disappear from every member's Overview. This is recorded in the audit history.`}
    >
      <div className="grid gap-5">
        <IconBadge icon={Archive} tone="orange" />
        {error && <ErrorBanner message={error} />}
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Keep notice
          </Button>
          <Button variant="destructive" onClick={archive} disabled={busy}>
            {busy && <LoaderCircle aria-hidden className="animate-spin" />}
            {busy ? "Archiving…" : "Archive notice"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
