"use client";
import { useState, type ReactNode } from "react";
import { CircleAlert, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

/** Asks before a change, keeps the dialog open with the message when it fails. */
export function ConfirmDialog({
  title,
  message,
  children,
  confirmLabel,
  destructive = false,
  preview = false,
  onConfirm,
  onDone,
  onClose,
}: {
  title: string;
  message: string;
  children?: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  /** Development preview: this text is shown instead of making the change. */
  preview?: string | false;
  onConfirm: () => Promise<unknown>;
  onDone: () => void;
  onClose: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function confirm() {
    if (preview) return setError(preview);
    setError("");
    setBusy(true);
    try {
      await onConfirm();
      onDone();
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
      title={title}
      description={message}
    >
      <div className="grid gap-5">
        {children}
        {error && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-2xl bg-soft-red p-3.5 text-sm font-semibold text-soft-red-ink"
          >
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={confirm}
          >
            {busy && <LoaderCircle aria-hidden className="animate-spin" />}
            {busy ? "Saving…" : confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
