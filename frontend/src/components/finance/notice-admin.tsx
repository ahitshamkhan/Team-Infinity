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
import type { FundView, NoticeView, PageResult } from "@/lib/contracts";
import { dueToInput, inputToDue } from "@/lib/fund-format";
import { money } from "@/lib/money";
import { displayNoticeDue } from "@/lib/notice-format";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Badge, EmptyState, Field, IconBadge, Panel } from "./primitives";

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
  preview,
  onSaved,
}: {
  notices: PageResult<NoticeView>;
  funds: FundView[];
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
  preview,
  onClose,
  onSaved,
}: {
  notice?: NoticeView;
  funds: FundView[];
  preview: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [audience, setAudience] = useState(notice?.audience ?? "everyone");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    const amount = get("amount");
    const fundId = get("fund_id");
    if (!get("title")) return setError("Enter a title.");
    if (!get("body")) return setError("Enter a message.");
    if (amount && (!AMOUNT.test(amount) || Number(amount) <= 0))
      return setError(
        "Enter a positive PKR amount with no more than two decimal places, or leave it blank.",
      );
    if (audience === "fund_members" && !fundId)
      return setError("Choose the fund whose members should see this notice.");
    if (preview) return setError("Preview only. No notice was saved.");
    const email = f.get("send_email") === "on";
    const body = {
      title: get("title"),
      body: get("body"),
      kind: get("kind"),
      fund_id: fundId || null,
      amount: amount || null,
      due_at: inputToDue(get("due_at")),
      audience,
      important: f.get("important") === "on",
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
              defaultValue={notice?.kind ?? "general"}
            >
              <option value="payment_due">Payment due</option>
              <option value="purchase">Purchase</option>
              <option value="general">General</option>
            </Select>
          </Field>
          <Field label="Fund (optional)" id="notice-fund">
            <Select
              id="notice-fund"
              name="fund_id"
              defaultValue={notice?.fund_id ?? ""}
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
            defaultValue={notice?.title}
          />
        </Field>
        <Field label="Message" id="notice-body">
          <Textarea
            id="notice-body"
            name="body"
            required
            maxLength={2000}
            defaultValue={notice?.body}
          />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Amount (PKR, optional)" id="notice-amount">
            <Input
              id="notice-amount"
              name="amount"
              inputMode="decimal"
              placeholder="0.00"
              defaultValue={notice?.amount ?? ""}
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
              defaultValue={dueToInput(notice?.due_at ?? null)}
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
            <option value="fund_members">Fund members only</option>
          </Select>
        </Field>
        <label className="flex min-h-11 items-center gap-3 text-sm font-bold">
          <input
            type="checkbox"
            name="important"
            defaultChecked={notice?.important ?? true}
            className="size-5 accent-primary"
          />
          Important (shown as a banner on every page)
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm font-bold">
          <input
            type="checkbox"
            name="send_email"
            disabled={!!notice?.email_sent_at}
            className="size-5 accent-primary"
          />
          {notice?.email_sent_at ? "Email already sent" : "Also send email"}
        </label>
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
