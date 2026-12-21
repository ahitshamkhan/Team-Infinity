"use client";
import * as React from "react";
import { useHydrated } from "@/hooks/use-hydrated";
import { cn } from "@/lib/utils";
export function Input({ className, ...props }: React.ComponentProps<"input">) {
  const hydrated = useHydrated();
  return (
    <input
      className={cn(
        "flex min-h-[50px] py-2 w-full rounded-[14px] border-[1.5px] border-input bg-card px-4 text-[15px] font-medium text-foreground outline-none transition-shadow placeholder:font-normal placeholder:text-faint focus-visible:border-brand focus-visible:ring-4 focus-visible:ring-brand/15 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-[#e5484d] aria-invalid:ring-4 aria-invalid:ring-[#e5484d]/10",
        className,
      )}
      {...props}
      disabled={!hydrated || props.disabled}
    />
  );
}
export function Select({
  className,
  ...props
}: React.ComponentProps<"select">) {
  const hydrated = useHydrated();
  return (
    <select
      className={cn(
        "min-h-[50px] cursor-pointer py-2 w-full rounded-[14px] border-[1.5px] border-input bg-card px-4 text-[15px] font-medium text-foreground outline-none transition-shadow placeholder:font-normal placeholder:text-faint focus-visible:border-brand focus-visible:ring-4 focus-visible:ring-brand/15 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-[#e5484d] aria-invalid:ring-4 aria-invalid:ring-[#e5484d]/10",
        className,
      )}
      {...props}
      disabled={!hydrated || props.disabled}
    />
  );
}
export function Textarea({
  className,
  ...props
}: React.ComponentProps<"textarea">) {
  const hydrated = useHydrated();
  return (
    <textarea
      className={cn(
        "min-h-24 py-3 leading-relaxed w-full rounded-[14px] border-[1.5px] border-input bg-card px-4 text-[15px] font-medium text-foreground outline-none transition-shadow placeholder:font-normal placeholder:text-faint focus-visible:border-brand focus-visible:ring-4 focus-visible:ring-brand/15 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-[#e5484d] aria-invalid:ring-4 aria-invalid:ring-[#e5484d]/10",
        className,
      )}
      {...props}
      disabled={!hydrated || props.disabled}
    />
  );
}
