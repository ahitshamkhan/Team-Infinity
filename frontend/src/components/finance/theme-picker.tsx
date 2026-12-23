"use client";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { THEMES, type ThemeId } from "@/lib/theme";
import { useTheme } from "./theme-provider";

/** A tiny page drawn with the theme's own variables (see globals.css). */
function Swatch({ id }: { id: ThemeId }) {
  return (
    <span
      data-theme-preview={id}
      aria-hidden
      className="flex h-16 items-stretch gap-1.5 rounded-xl border border-line-strong bg-background p-1.5"
    >
      <span className="w-4 rounded-md bg-sidebar" />
      <span className="flex flex-1 flex-col gap-1">
        <span className="h-2 w-2/3 rounded-full bg-primary" />
        <span className="flex flex-1 gap-1">
          <span className="flex-1 rounded-md bg-card shadow-card" />
          <span className="w-4 rounded-md bg-soft-green" />
        </span>
      </span>
    </span>
  );
}

export function ThemeDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { active, preview, revert, apply } = useTheme();
  // Closing by unmount (e.g. navigating away) must also drop the preview.
  useEffect(() => {
    if (!open) return;
    return () => revert();
  }, [open, revert]);
  function change(next: boolean) {
    if (!next) revert();
    onOpenChange(next);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={change}
      title="Theme"
      description="Pick a colour theme. It is shown on the whole app straight away."
    >
      <div
        role="radiogroup"
        aria-label="Theme"
        className="grid gap-3 sm:grid-cols-2"
      >
        {THEMES.map((t) => (
          <label
            key={t.id}
            className="relative flex cursor-pointer flex-col gap-2.5 rounded-2xl border-[1.5px] border-line-strong bg-card p-3 has-[:checked]:border-primary has-[:checked]:bg-accent has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-ring/30"
          >
            <input
              type="radio"
              name="portal-theme"
              value={t.id}
              checked={active === t.id}
              onChange={() => preview(t.id)}
              className="sr-only"
            />
            <Swatch id={t.id} />
            <span className="text-sm font-extrabold">{t.name}</span>
          </label>
        ))}
      </div>
      <div className="mt-6 flex justify-end gap-3">
        <Button type="button" variant="outline" onClick={() => change(false)}>
          Cancel
        </Button>
        <Button
          type="button"
          onClick={() => {
            apply(active);
            onOpenChange(false);
          }}
        >
          Apply
        </Button>
      </div>
    </Dialog>
  );
}
