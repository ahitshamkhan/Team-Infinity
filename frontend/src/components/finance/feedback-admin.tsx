"use client";
import { useState, type FormEvent } from "react";
import { LoaderCircle, MessageSquareText } from "lucide-react";
import { api } from "@/lib/api";
import type {
  AdminFeedbackView,
  FeedbackInbox,
  FeedbackStatus,
} from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select, Textarea } from "@/components/ui/input";
import {
  Avatar,
  Badge,
  EmptyState,
  ErrorState,
  Field,
  Pagination,
  Panel,
} from "./primitives";
import {
  categoryLabel,
  feedbackDay,
  FeedbackBadge,
  FeedbackLoading,
  FeedbackReply,
  FeedbackText,
  FormError,
  statusLabel,
} from "./feedback-ui";

const REPLY_MAX = 500;
const statuses = ["new", "reviewing", "done"] as const;

export function FeedbackInboxPanel({
  inbox,
  status,
  page,
  preview,
  onView,
  onSaved,
  onRetry,
}: {
  /** Undefined when the list could not be loaded. */
  inbox?: FeedbackInbox;
  status: FeedbackStatus;
  page: number;
  preview: boolean;
  onView: (status: FeedbackStatus, page: number) => void;
  onSaved: () => void;
  onRetry: () => void;
}) {
  const [editing, setEditing] = useState<AdminFeedbackView | null>(null);
  // Rows of the previous tab or page stay hidden until the new ones arrive.
  const current = inbox?.status === status && inbox.page === page;
  function saved(next: FeedbackStatus) {
    // The last row of a later page moved to another tab: step back one page.
    if (next !== status && page > 1 && inbox?.items.length === 1)
      onView(status, page - 1);
    onSaved();
  }
  return (
    <>
      <Panel
        title="Feedback from members"
        description="Read each message, set its status and reply to the sender."
      >
        <div
          role="tablist"
          aria-label="Feedback status"
          className="flex flex-wrap gap-2 px-6 pb-4"
        >
          {statuses.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={status === s}
              onClick={() => onView(s, 1)}
              className={`min-h-11 rounded-full px-5 text-sm font-bold ${status === s ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:text-foreground"}`}
            >
              {statusLabel[s]}
            </button>
          ))}
        </div>
        {!inbox ? (
          <ErrorState
            message="Feedback could not be loaded. Please try again."
            retry={onRetry}
          />
        ) : !current ? (
          <FeedbackLoading />
        ) : inbox.items.length ? (
          <ul aria-label="Feedback">
            {inbox.items.map((f) => (
              <li
                key={f.id}
                className="grid gap-3 border-t border-line px-6 py-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={f.user_name} size={40} />
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold break-words">
                        {f.user_name}
                      </p>
                      <p className="text-[13px] font-semibold text-muted-foreground">
                        {categoryLabel[f.category]} ·{" "}
                        {feedbackDay(f.created_at)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {f.hidden_by_sender && <Badge>Deleted by sender</Badge>}
                    <FeedbackBadge status={f.status} />
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`${f.reply ? "Update" : "Reply to"} feedback from ${f.user_name}`}
                      onClick={() => setEditing(f)}
                    >
                      {f.reply ? "Update" : "Reply"}
                    </Button>
                  </div>
                </div>
                <FeedbackText>{f.message}</FeedbackText>
                <FeedbackReply item={f} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={MessageSquareText}
            title={`No feedback in ${statusLabel[status]}`}
            description="Feedback from members will appear here."
          />
        )}
        {inbox && current && (inbox.total > 0 || page > 1) && (
          <Pagination
            page={page}
            total={inbox.total}
            onChange={(p) => onView(status, p)}
          />
        )}
      </Panel>
      {editing && (
        <FeedbackDialog
          item={editing}
          preview={preview}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      )}
    </>
  );
}

function FeedbackDialog({
  item,
  preview,
  onClose,
  onSaved,
}: {
  item: AdminFeedbackView;
  preview: boolean;
  onClose: () => void;
  onSaved: (status: FeedbackStatus) => void;
}) {
  const [status, setStatus] = useState<FeedbackStatus>(item.status);
  const [reply, setReply] = useState(item.reply ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (preview) return setError("Preview only. No change was saved.");
    setBusy(true);
    try {
      await api(`/admin/feedback/${item.id}/update`, {
        method: "POST",
        body: JSON.stringify({
          status,
          reply: reply.trim() || null,
          expected_version: item.version,
        }),
      });
      onSaved(status);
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
      title="Update feedback"
      description={`${item.user_name} — ${categoryLabel[item.category]}, ${feedbackDay(item.created_at)}.`}
    >
      <form onSubmit={submit} className="grid gap-5">
        <div className="max-h-48 overflow-y-auto rounded-2xl bg-background p-4">
          <FeedbackText>{item.message}</FeedbackText>
        </div>
        <Field label="Status" id="feedback-status">
          <Select
            id="feedback-status"
            value={status}
            onChange={(e) => setStatus(e.target.value as FeedbackStatus)}
          >
            {statuses.map((s) => (
              <option key={s} value={s}>
                {statusLabel[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Reply (optional)"
          id="feedback-reply"
          hint={`${item.hidden_by_sender ? "The sender deleted this feedback and will not see a reply." : "The sender can read this."} ${reply.length} / ${REPLY_MAX} characters`}
        >
          <Textarea
            id="feedback-reply"
            maxLength={REPLY_MAX}
            aria-describedby="feedback-reply-hint"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
        </Field>
        {error && <FormError message={error} />}
        <div className="flex justify-end">
          <Button type="submit" disabled={busy}>
            {busy && <LoaderCircle aria-hidden className="animate-spin" />}
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
