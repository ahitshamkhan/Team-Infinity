"use client";
import { Dialog as Primitive } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Primitive.Root open={open} onOpenChange={onOpenChange}>
      <Primitive.Portal>
        <Primitive.Backdrop className="fixed inset-0 z-50 bg-[rgba(17,24,20,0.32)] backdrop-blur-[3px]" />
        <Primitive.Popup className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[28px] bg-card px-8 pt-3.5 pb-7 shadow-[0_30px_80px_rgba(16,24,20,0.22)] outline-none max-sm:top-auto max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-b-none max-sm:px-5">
          <div
            aria-hidden
            className="mx-auto mb-3.5 h-[5px] w-11 rounded-full bg-[#dde3e0]"
          />
          <div className="pr-12">
            <Primitive.Title className="text-[22px] font-extrabold tracking-tight">
              {title}
            </Primitive.Title>
            {description && (
              <Primitive.Description className="mt-1.5 text-sm text-muted-foreground">
                {description}
              </Primitive.Description>
            )}
          </div>
          <Primitive.Close
            aria-label="Close dialog"
            className="absolute top-7 right-7 flex size-10 items-center justify-center rounded-full bg-background text-foreground hover:bg-[#e9eeeb] max-sm:right-4"
          >
            <X className="size-5" />
          </Primitive.Close>
          <div className="mt-5">{children}</div>
        </Primitive.Popup>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
