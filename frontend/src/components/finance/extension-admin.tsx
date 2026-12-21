"use client";
import { useState } from "react";
import { CalendarClock, CircleAlert, LoaderCircle } from "lucide-react";
import { api } from "@/lib/api";
import type {
  ExtensionRequestView,
  FundView,
  PageResult,
  PeopleDuesData,
} from "@/lib/contracts";
import { displayDue } from "@/lib/fund-format";
import { money } from "@/lib/money";
import { shortDay } from "@/lib/notice-format";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import {
  Avatar,
  Badge,
  EmptyState,
  Field,
  IconBadge,
  Pagination,
  Panel,
} from "./primitives";

const TH =
  "h-12 px-[18px] text-[12px] font-extrabold tracking-[0.04em] whitespace-nowrap text-faint uppercase";
const TD = "px-[18px] py-3 text-sm";
const statusTone = {
  pending: "warning",
  approved: "success",
  rejected: "danger",
  cancelled: "neutral",
} as const;

export function ExtensionsPanel({
  requests,
  funds,
  peopleDues,
  avatars,
  preview,
  onSaved,
}: {
  requests: PageResult<ExtensionRequestView>;
  funds: FundView[];
  peopleDues?: PeopleDuesData;
  avatars: Record<string, string | null>;
  preview: boolean;
  onSaved: () => void;
}) {
  const [tab, setTab] = useState<"pending" | "history">("pending");
  const [page, setPage] = useState(1);
  const [decision, setDecision] = useState<{
    request: ExtensionRequestView;
    value: "approved" | "rejected";
  } | null>(null);
  const rows = requests.items.filter((r) =>
    tab === "pending" ? r.status === "pending" : r.status !== "pending",
  );
  const shown =
    tab === "history" ? rows.slice((page - 1) * 25, page * 25) : rows;
  const fundOf = (id: string) => funds.find((f) => f.id === id);
  const owedOf = (r: ExtensionRequestView) =>
    peopleDues?.people.find((p) => p.member_id === r.member_id)?.owed[
      r.fund_id
    ] ?? null;
  return (
    <>
      <Panel
        title="Extension requests"
        description="Members who cannot pay by a fund's due date can ask for more time."
      >
        <div
          role="tablist"
          aria-label="Request filter"
          className="flex gap-2 px-6 pb-4"
        >
          {(["pending", "history"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => {
                setTab(t);
                setPage(1);
              }}
              className={`min-h-11 rounded-full px-5 text-sm font-bold ${tab === t ? "bg-primary text-white" : "bg-background text-muted-foreground hover:text-foreground"}`}
            >
              {t === "pending" ? "Pending" : "History"}
            </button>
          ))}
        </div>
        {shown.length ? (
          <div className="relative max-w-full overflow-x-auto">
            <table className="w-full text-left">
              <caption className="sr-only">Extension requests</caption>
              <thead>
                <tr>
                  <th scope="col" className={TH}>
                    Member
                  </th>
                  <th scope="col" className={TH}>
                    Fund
                  </th>
                  <th scope="col" className={`${TH} text-right`}>
                    Owed
                  </th>
                  <th scope="col" className={TH}>
                    Original due
                  </th>
                  <th scope="col" className={TH}>
                    Requested date
                  </th>
                  <th scope="col" className={TH}>
                    Reason
                  </th>
                  <th scope="col" className={TH}>
                    {tab === "pending" ? (
                      <span className="sr-only">Actions</span>
                    ) : (
                      "Decision"
                    )}
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const due = fundOf(r.fund_id)?.due_at;
                  const owed = owedOf(r);
                  return (
                    <tr
                      key={r.id}
                      className="border-t border-[#eff2f0] align-top"
                    >
                      <th
                        scope="row"
                        className={`${TD} min-w-[180px] text-left`}
                      >
                        <span className="flex items-center gap-3">
                          <Avatar
                            name={r.member_name}
                            size={36}
                            src={avatars[r.member_id]}
                          />
                          <span className="font-bold">{r.member_name}</span>
                        </span>
                      </th>
                      <td className={`${TD} min-w-[140px] font-semibold`}>
                        {r.fund_name}
                      </td>
                      <td
                        className={`${TD} text-right whitespace-nowrap tabular-nums`}
                      >
                        {owed ? (
                          money(owed)
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                      </td>
                      <td className={`${TD} whitespace-nowrap`}>
                        {due ? (
                          displayDue(due, true)
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                      </td>
                      <td className={`${TD} whitespace-nowrap font-bold`}>
                        {shortDay(r.requested_date)}
                      </td>
                      <td
                        className={`${TD} min-w-[220px] max-w-[320px] break-words`}
                      >
                        {r.reason}
                      </td>
                      <td className={`${TD} whitespace-nowrap`}>
                        {tab === "pending" ? (
                          <div className="flex gap-1.5">
                            <Button
                              size="sm"
                              aria-label={`Approve request from ${r.member_name}`}
                              onClick={() =>
                                setDecision({ request: r, value: "approved" })
                              }
                            >
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              aria-label={`Reject request from ${r.member_name}`}
                              onClick={() =>
                                setDecision({ request: r, value: "rejected" })
                              }
                            >
                              Reject
                            </Button>
                          </div>
                        ) : (
                          <div className="grid gap-1 whitespace-normal">
                            <Badge tone={statusTone[r.status]}>
                              {r.status.charAt(0).toUpperCase() +
                                r.status.slice(1)}
                            </Badge>
                            {r.decision_note && (
                              <span className="text-xs text-muted-foreground">
                                {r.decision_note}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={CalendarClock}
            title={
              tab === "pending" ? "No pending requests" : "No past requests"
            }
            description={
              tab === "pending"
                ? "New requests from members will appear here."
                : "Decided and cancelled requests will appear here."
            }
          />
        )}
        {tab === "history" && rows.length > 0 && (
          <Pagination page={page} total={rows.length} onChange={setPage} />
        )}
      </Panel>
      {decision && (
        <DecisionDialog
          request={decision.request}
          value={decision.value}
          preview={preview}
          onClose={() => setDecision(null)}
          onSaved={onSaved}
        />
      )}
    </>
  );
}

function DecisionDialog({
  request,
  value,
  preview,
  onClose,
  onSaved,
}: {
  request: ExtensionRequestView;
  value: "approved" | "rejected";
  preview: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const approve = value === "approved";
  async function submit() {
    setError("");
    if (preview) return setError("Preview only. No decision was saved.");
    setBusy(true);
    try {
      await api(`/admin/extensions/${request.id}/decide`, {
        method: "POST",
        body: JSON.stringify({
          decision: value,
          note: note.trim() || null,
          expected_version: request.version,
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
      title={approve ? "Approve extension" : "Reject extension"}
      description={`${request.member_name} — ${request.fund_name}, until ${shortDay(request.requested_date)}.`}
    >
      <div className="grid gap-5">
        <IconBadge icon={CalendarClock} tone={approve ? "green" : "red"} />
        <Field label="Note (optional)" id="decision-note">
          <Textarea
            id="decision-note"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        {error && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-2xl bg-soft-red p-3.5 text-sm font-semibold text-soft-red-ink"
          >
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        )}
        <div className="flex justify-end">
          <Button
            variant={approve ? "default" : "destructive"}
            onClick={submit}
            disabled={busy}
          >
            {busy && <LoaderCircle aria-hidden className="animate-spin" />}
            {busy ? "Saving…" : approve ? "Approve" : "Reject"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
