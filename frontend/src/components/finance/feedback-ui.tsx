"use client";
import { useState, type FormEvent } from "react";
import {
  CircleAlert,
  LoaderCircle,
  MessageSquareText,
  Trash2,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  FeedbackCategory,
  FeedbackStatus,
  FeedbackView,
  PageResult,
} from "@/lib/contracts";
import { displayDate } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "./confirm-dialog";
import { Select, Textarea } from "@/components/ui/input";
import {
  Badge,
  EmptyState,
  ErrorState,
  Field,
  Pagination,
  Panel,
  Skeleton,
} from "./primitives";

export const FEEDBACK_MAX = 1000;
export const categoryLabel: Record<FeedbackCategory, string> = {
  suggestion: "Suggestion",
  problem: "Problem",
  other: "Other",
};
export const statusLabel: Record<FeedbackStatus, string> = {
  new: "New",
  reviewing: "Reviewing",
  done: "Done",
};
const statusTone = {
  new: "info",
  reviewing: "warning",
  done: "success",
} as const;
export const FeedbackBadge = ({ status }: { status: FeedbackStatus }) => (
  <Badge tone={statusTone[status]}>{statusLabel[status]}</Badge>
);
/** "24 Dec 2026", Asia/Karachi. */
export const feedbackDay = (iso: string) =>
  displayDate(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(
      new Date(iso),
    ),
  );

/** Member text, always rendered as plain text. Line breaks are kept. */
export function FeedbackText({ children }: { children: string }) {
  return (
    <p className="text-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
      {children}
    </p>
  );
}
export function FeedbackReply({ item }: { item: FeedbackView }) {
  if (!item.reply) return null;
  return (
    <div className="rounded-2xl bg-background p-4">
      <p className="mb-1 text-xs font-bold text-muted-foreground">
        Administrator reply
        {item.replied_at && ` · ${feedbackDay(item.replied_at)}`}
      </p>
      <FeedbackText>{item.reply}</FeedbackText>
    </div>
  );
}
export function FeedbackLoading() {
  return (
    <div
      role="status"
      aria-label="Loading feedback"
      className="grid gap-5 px-6 pb-6"
    >
      {[0, 1, 2].map((i) => (
        <div key={i}>
          <Skeleton className="h-[15px] w-2/5" />
          <Skeleton className="mt-2.5 h-3 w-4/5" />
        </div>
      ))}
    </div>
  );
}
export function FormError({ message }: { message: string }) {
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

function FeedbackForm({
  preview,
  onSent,
}: {
  preview: boolean;
  onSent: () => void;
}) {
  const [category, setCategory] = useState<FeedbackCategory | "">("");
  const [message, setMessage] = useState("");
  const [problems, setProblems] = useState<{
    category?: string;
    message?: string;
  }>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const found = {
      category: category ? undefined : "Choose a category.",
      message:
        [...message.trim()].length < 5
          ? "Write at least 5 characters."
          : undefined,
    };
    setProblems(found);
    if (found.category || found.message) return;
    if (preview) return setError("Preview only. No feedback was sent.");
    setBusy(true);
    try {
      await api("/me/feedback", {
        method: "POST",
        body: JSON.stringify({ category, message: message.trim() }),
      });
      setCategory("");
      setMessage("");
      onSent();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} noValidate className="grid gap-5 px-6 pb-6">
      <Field label="Category" id="feedback-category" error={problems.category}>
        <Select
          id="feedback-category"
          required
          aria-invalid={!!problems.category}
          value={category}
          onChange={(e) => setCategory(e.target.value as FeedbackCategory | "")}
        >
          <option value="">Choose a category</option>
          {Object.entries(categoryLabel).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Message" id="feedback-message" error={problems.message}>
        <Textarea
          id="feedback-message"
          required
          maxLength={FEEDBACK_MAX}
          rows={5}
          aria-invalid={!!problems.message}
          aria-describedby="feedback-message-count"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
        <p
          id="feedback-message-count"
          className="text-right text-[13px] text-muted-foreground tabular-nums"
        >
          {message.length} / {FEEDBACK_MAX} characters
        </p>
      </Field>
      {error && <FormError message={error} />}
      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          {busy && <LoaderCircle aria-hidden className="animate-spin" />}
          {busy ? "Sending…" : "Send feedback"}
        </Button>
      </div>
    </form>
  );
}

/** /feedback: the form, then the signed-in member's own feedback. */
export function FeedbackScreen({
  mine,
  page,
  preview,
  onPage,
  onSent,
  onDeleted,
  onRetry,
}: {
  /** Undefined when the list could not be loaded. */
  mine?: PageResult<FeedbackView>;
  page: number;
  preview: boolean;
  onPage: (page: number) => void;
  onSent: () => void;
  onDeleted: () => void;
  onRetry: () => void;
}) {
  const [deleting, setDeleting] = useState<FeedbackView | null>(null);
  return (
    <div className="grid gap-7">
      <Panel
        title="Send feedback"
        description="Tell the super admin about an idea or a problem. Only you and the super admin can read it."
      >
        <FeedbackForm preview={preview} onSent={onSent} />
      </Panel>
      {!mine ? (
        <ErrorState
          message="Your feedback could not be loaded. Please try again."
          retry={onRetry}
        />
      ) : (
        <Panel title="Your feedback">
          {mine.page !== page ? (
            <FeedbackLoading />
          ) : mine.items.length ? (
            <ul aria-label="Your feedback">
              {mine.items.map((f) => (
                <li
                  key={f.id}
                  className="grid gap-3 border-t border-line px-6 py-5"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="text-sm font-extrabold">
                      {categoryLabel[f.category]}
                    </span>
                    <span className="text-[13px] font-semibold text-muted-foreground">
                      {feedbackDay(f.created_at)}
                    </span>
                    <FeedbackBadge status={f.status} />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="ml-auto"
                      aria-label={`Delete feedback from ${feedbackDay(f.created_at)}`}
                      onClick={() => setDeleting(f)}
                    >
                      <Trash2 aria-hidden />
                      Delete
                    </Button>
                  </div>
                  <FeedbackText>{f.message}</FeedbackText>
                  <FeedbackReply item={f} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={MessageSquareText}
              title="No feedback yet"
              description="Feedback you send will appear here with its status and any reply."
            />
          )}
          {mine.total > 0 && (
            <Pagination page={page} total={mine.total} onChange={onPage} />
          )}
        </Panel>
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete feedback?"
          message="This removes it from your list. The super admin keeps a record."
          confirmLabel="Delete"
          destructive
          preview={preview && "Preview only. Nothing was deleted."}
          onConfirm={() =>
            api(`/me/feedback/${deleting.id}/hide`, {
              method: "POST",
              body: "{}",
            })
          }
          onDone={onDeleted}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
