"use client";
import { useState, type FormEvent } from "react";
import { CalendarClock, CircleAlert, LoaderCircle } from "lucide-react";
import { api } from "@/lib/api";
import type { DuesView, ExtensionRequestView } from "@/lib/contracts";
import { businessToday } from "@/lib/money";
import { karachiDayPlus, shortDay } from "@/lib/notice-format";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Badge, Field, IconBadge } from "./primitives";

type Row = DuesView["rows"][number];

/** Status chip plus action for one owed fund in the My dues card. */
export function ExtensionControl({
  row,
  requests,
  preview,
  onChanged,
}: {
  row: Row;
  requests: ExtensionRequestView[];
  preview: boolean;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = requests.find(
    (r) => r.fund_id === row.fund_id && r.status === "pending",
  );
  async function cancel() {
    if (!pending) return;
    if (preview) return setError("Preview only. Nothing was cancelled.");
    setBusy(true);
    try {
      await api(`/me/extensions/${pending.id}/cancel`, {
        method: "POST",
        body: "{}",
      });
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const status = row.extension_status;
  return (
    <div className="flex basis-full flex-wrap items-center gap-2">
      {status === "pending" && (
        <>
          <Badge tone="warning">Extension pending</Badge>
          {pending && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={cancel}
            >
              Cancel request
            </Button>
          )}
        </>
      )}
      {status === "approved" && row.effective_due_at && (
        <Badge tone="success">
          Extended to {shortDay(row.effective_due_at)}
        </Badge>
      )}
      {status === "rejected" && <Badge tone="danger">Extension declined</Badge>}
      {row.due_at && status !== "pending" && status !== "approved" && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setOpen(true)}
        >
          I can&apos;t pay by the due date
        </Button>
      )}
      {error && (
        <p
          role="alert"
          className="basis-full text-xs font-semibold text-soft-red-ink"
        >
          {error}
        </p>
      )}
      {open && (
        <ExtensionDialog
          row={row}
          preview={preview}
          onClose={() => setOpen(false)}
          onSaved={onChanged}
        />
      )}
    </div>
  );
}

export function ExtensionDialog({
  row,
  preview,
  onClose,
  onSaved,
}: {
  row: Row;
  preview: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const due = row.due_at as string;
  const min = [karachiDayPlus(due, 1), businessToday()].sort().at(-1) as string;
  const max = karachiDayPlus(due, 60);
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!date || date < min || date > max)
      return setError(
        `Choose a date between ${shortDay(min)} and ${shortDay(max)}.`,
      );
    if (reason.trim().length < 5)
      return setError("Please give a reason of at least 5 characters.");
    if (preview) return setError("Preview only. No request was sent.");
    setBusy(true);
    try {
      await api("/me/extensions", {
        method: "POST",
        body: JSON.stringify({
          fund_id: row.fund_id,
          requested_date: date,
          reason: reason.trim(),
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
      onOpenChange={(o) => !o && !busy && onClose()}
      title="Ask for more time"
      description={`${row.fund_name} — currently due ${shortDay(row.effective_due_at ?? due)}.`}
    >
      <form onSubmit={submit} className="grid gap-5">
        <IconBadge icon={CalendarClock} tone="amber" />
        <Field
          label="New date"
          id="ext-date"
          hint={`Between ${shortDay(min)} and ${shortDay(max)}.`}
        >
          <Input
            id="ext-date"
            type="date"
            required
            min={min}
            max={max}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Field label="Reason" id="ext-reason" hint="At least 5 characters.">
          <Textarea
            id="ext-reason"
            required
            minLength={5}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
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
          <Button type="submit" disabled={busy}>
            {busy && <LoaderCircle aria-hidden className="animate-spin" />}
            {busy ? "Sending…" : "Send request"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
