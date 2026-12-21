import type { ReactNode } from "react";
import { CircleAlert, Inbox, WifiOff, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { money } from "@/lib/money";
import { AvatarImage } from "./avatar-image";

/* Team Infinity design: white 22px cards, soft shadows, pastel icon badges. */

export type Tone = "green" | "blue" | "orange" | "amber" | "grey" | "red";
const toneClass: Record<Tone, string> = {
  green: "bg-soft-green text-brand-ink",
  blue: "bg-soft-blue text-soft-blue-ink",
  orange: "bg-soft-orange text-soft-orange-ink",
  amber: "bg-soft-amber text-soft-amber-ink",
  grey: "bg-soft-grey text-muted-foreground",
  red: "bg-soft-red text-soft-red-ink",
};

export function IconBadge({
  icon: Icon,
  tone = "green",
  size = 48,
}: {
  icon: LucideIcon;
  tone?: Tone;
  size?: number;
}) {
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full ${toneClass[tone]}`}
      style={{ width: size, height: size }}
    >
      <Icon className="size-[45%]" strokeWidth={2} />
    </span>
  );
}

export function Avatar({
  name,
  size = 40,
  src,
}: {
  name: string;
  size?: number;
  src?: string | null;
}) {
  const tones: Tone[] = ["green", "blue", "orange", "amber", "grey"];
  const tone =
    tones[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % tones.length];
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full font-extrabold ${toneClass[tone]}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(11, Math.round(size / 3)),
      }}
    >
      {src ? <AvatarImage src={src} fallback={initials} /> : initials}
    </span>
  );
}

export function Panel({
  title,
  description,
  action,
  children,
  className = "",
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`ti-card min-w-0 overflow-hidden ${className}`}>
      {title && (
        <div className="flex flex-wrap items-start justify-between gap-3 px-6 pt-6 pb-4">
          <div>
            <h2 className="text-xl font-extrabold tracking-tight">{title}</h2>
            {description && (
              <p className="mt-1 text-sm font-medium text-muted-foreground">
                {description}
              </p>
            )}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeading({
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[30px] leading-tight font-extrabold tracking-[-0.02em]">
          {title}
        </h1>
        <p className="mt-1 max-w-2xl text-sm font-medium text-muted-foreground">
          {description}
        </p>
      </div>
      {action}
    </div>
  );
}

export function MoneyText({ value }: { value: string }) {
  return (
    <span className="font-extrabold whitespace-nowrap tabular-nums">
      {money(value)}
    </span>
  );
}

export function SummaryCard({
  label,
  value,
  note,
  icon,
  featured = false,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  icon: LucideIcon;
  featured?: boolean;
  tone?: Tone;
}) {
  return (
    <section
      aria-label={label}
      className="ti-card ti-card-hover flex min-w-0 flex-col gap-[18px] p-6"
    >
      <IconBadge icon={icon} tone={tone ?? (featured ? "blue" : "green")} />
      <div>
        <p className="text-[13px] font-semibold text-muted-foreground">
          {label}
        </p>
        <p className="mt-1.5 text-[28px] leading-tight font-extrabold tracking-[-0.02em] whitespace-nowrap tabular-nums">
          {money(value)}
        </p>
        <p className="mt-1.5 text-[13px] font-semibold text-muted-foreground">
          {note}
        </p>
      </div>
    </section>
  );
}

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "success" | "warning" | "danger" | "info";
}) {
  const cls =
    tone === "success"
      ? toneClass.green
      : tone === "warning"
        ? toneClass.amber
        : tone === "danger"
          ? toneClass.red
          : tone === "info"
            ? toneClass.blue
            : toneClass.grey;
  return (
    <span
      className={`inline-flex h-[26px] items-center rounded-full px-[11px] text-xs font-bold whitespace-nowrap ${cls}`}
    >
      {children}
    </span>
  );
}

export function EmptyState({
  title = "No records found",
  description = "Try adjusting your filters. Records will appear here when available.",
  icon: Icon = Inbox,
  action,
}: {
  title?: string;
  description?: string;
  icon?: LucideIcon;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span
        aria-hidden
        className="flex size-[72px] items-center justify-center rounded-full bg-soft-green text-primary"
      >
        <Icon className="size-[30px]" strokeWidth={1.8} />
      </span>
      <h2 className="mt-1.5 text-[17px] font-extrabold">{title}</h2>
      <p className="max-w-[360px] text-sm leading-relaxed text-muted-foreground">
        {description}
      </p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Skeleton({
  className = "",
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div aria-hidden className={`ti-skeleton ${className}`} style={style} />
  );
}

export function LoadingState() {
  return (
    <div
      role="status"
      aria-label="Loading your workspace"
      className="grid gap-7 p-1"
    >
      <Skeleton className="h-[26px] w-80" />
      <div className="grid gap-5 md:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="ti-card p-6">
            <Skeleton className="size-12 rounded-full" />
            <Skeleton className="mt-[18px] h-[13px] w-[45%]" />
            <Skeleton className="mt-2.5 h-[30px] w-[75%]" />
            <Skeleton className="mt-2.5 h-[13px] w-[55%]" />
          </div>
        ))}
      </div>
      <div className="ti-card p-6">
        <Skeleton className="h-[22px] w-[30%]" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="mt-5 flex items-center gap-3.5">
            <Skeleton className="size-11 rounded-full" />
            <div className="flex-1">
              <Skeleton className="h-[15px] w-1/2" />
              <Skeleton className="mt-2 h-3 w-[35%]" />
            </div>
            <Skeleton className="h-[15px] w-28" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading your workspace…</span>
    </div>
  );
}

export function ErrorState({
  message,
  retry,
}: {
  message: string;
  retry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="ti-card flex flex-col items-center gap-3 px-6 py-12 text-center"
    >
      <span
        aria-hidden
        className="flex size-[72px] items-center justify-center rounded-full bg-soft-red text-soft-red-ink"
      >
        <WifiOff className="size-[30px]" strokeWidth={1.8} />
      </span>
      <h2 className="mt-1.5 text-[17px] font-extrabold">
        We couldn’t load this
      </h2>
      <p className="max-w-[420px] text-sm leading-relaxed text-muted-foreground">
        {message}
      </p>
      {retry && (
        <Button onClick={retry} variant="outline" className="mt-2">
          Try again
        </Button>
      )}
    </div>
  );
}

export function Field({
  label,
  id,
  hint,
  error,
  children,
}: {
  label: string;
  id: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm font-bold">
        {label}
      </label>
      {children}
      {error ? (
        <p
          role="alert"
          className="flex items-center gap-1.5 text-[13px] font-semibold text-soft-red-ink"
        >
          <CircleAlert aria-hidden className="size-3.5" />
          {error}
        </p>
      ) : (
        hint && (
          <p
            id={`${id}-hint`}
            className="text-[13px] leading-5 text-muted-foreground"
          >
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function Pagination({
  page,
  total,
  pageSize = 25,
  onChange,
}: {
  page: number;
  total: number;
  pageSize?: number;
  onChange: (page: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#eff2f0] px-6 py-4">
      <p className="text-sm font-semibold text-muted-foreground">
        {total === 0
          ? "0 entries"
          : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total} entries`}
      </p>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={page * pageSize >= total}
          onClick={() => onChange(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
