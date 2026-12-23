"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import {
  Bell,
  BellRing,
  CalendarClock,
  CircleCheck,
  Megaphone,
  MessageSquareText,
  ShieldCheck,
  Wallet,
  Layers3,
  type LucideIcon,
} from "lucide-react";
import { api } from "@/lib/api";
import type { NotificationView, PageResult } from "@/lib/contracts";
import { safeNotificationLink, timeAgo } from "@/lib/notice-format";
import { Button } from "@/components/ui/button";
import {
  EmptyState,
  IconBadge,
  Pagination,
  Panel,
  type Tone,
} from "./primitives";

const typeIcon: Record<
  NotificationView["type"],
  { icon: LucideIcon; tone: Tone }
> = {
  notice: { icon: Megaphone, tone: "amber" },
  due_reminder: { icon: CalendarClock, tone: "orange" },
  payment_recorded: { icon: Wallet, tone: "green" },
  extension_decision: { icon: CircleCheck, tone: "blue" },
  extension_request: { icon: CalendarClock, tone: "blue" },
  feedback_new: { icon: MessageSquareText, tone: "blue" },
  feedback_reply: { icon: MessageSquareText, tone: "green" },
  role_update: { icon: ShieldCheck, tone: "blue" },
  group_record: { icon: Layers3, tone: "amber" },
};
const CHANGED = "portal:notifications-changed";
const announce = () => window.dispatchEvent(new Event(CHANGED));

function Row({
  n,
  href,
  onOpen,
}: {
  n: NotificationView;
  href: (p: string) => string;
  onOpen: (n: NotificationView) => void;
}) {
  const { icon, tone } = typeIcon[n.type];
  return (
    <li>
      <Link
        href={href(safeNotificationLink(n.link))}
        onClick={() => onOpen(n)}
        className="flex min-h-14 items-start gap-3 rounded-2xl px-3 py-2.5 hover:bg-background"
      >
        <IconBadge icon={icon} tone={tone} size={40} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-extrabold break-words">
            {n.title}
          </span>
          <span className="line-clamp-2 block text-[13px] font-medium break-words text-muted-foreground">
            {n.body}
          </span>
          <span className="mt-0.5 block text-xs font-semibold text-faint">
            {timeAgo(n.created_at)}
          </span>
        </span>
        {!n.read_at && (
          <span
            role="img"
            aria-label="Unread"
            className="mt-2 size-2.5 shrink-0 rounded-full bg-primary"
          />
        )}
      </Link>
    </li>
  );
}

/** Bell with unread badge. Polls the count every 3 minutes while visible and when the window regains focus. */
export function NotificationBell({
  href,
  preview,
  sample,
}: {
  href: (p: string) => string;
  preview: boolean;
  sample?: NotificationView[];
}) {
  const [count, setCount] = useState(
    preview ? (sample ?? []).filter((n) => !n.read_at).length : 0,
  );
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationView[]>(
    preview ? (sample ?? []).slice(0, 8) : [],
  );
  const [error, setError] = useState("");
  const refreshCount = useCallback(async () => {
    if (preview) return;
    try {
      setCount(
        (await api<{ unread: number }>("/me/notifications/count")).unread,
      );
    } catch {
      /* keep the last known count */
    }
  }, [preview]);
  const refreshList = useCallback(async () => {
    if (preview) return;
    try {
      setItems(
        (
          await api<PageResult<NotificationView>>(
            "/me/notifications?page=1&page_size=8",
          )
        ).items,
      );
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [preview]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshCount();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void refreshCount();
    }, 180_000);
    const visible = () => {
      if (document.visibilityState === "visible") void refreshCount();
    };
    document.addEventListener("visibilitychange", visible);
    const sync = () => {
      void refreshCount();
      if (open) void refreshList();
    };
    window.addEventListener("focus", sync);
    window.addEventListener(CHANGED, sync);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", sync);
      window.removeEventListener(CHANGED, sync);
    };
  }, [refreshCount, refreshList, open]);
  async function markAll() {
    if (preview) {
      setItems((l) => l.map((n) => ({ ...n, read_at: n.read_at ?? "x" })));
      return setCount(0);
    }
    try {
      await api("/me/notifications/read-all", { method: "POST", body: "{}" });
      announce();
      await Promise.all([refreshCount(), refreshList()]);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function opened(n: NotificationView) {
    setOpen(false);
    if (preview || n.read_at) return;
    void api(`/me/notifications/${n.id}/read`, {
      method: "POST",
      body: "{}",
    })
      .then(announce)
      .catch(() => undefined);
  }
  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) void refreshList();
      }}
    >
      <Popover.Trigger
        aria-label={count ? `Notifications, ${count} unread` : "Notifications"}
        className="relative flex size-[46px] shrink-0 items-center justify-center rounded-full bg-card text-foreground shadow-card outline-none hover:bg-hover focus-visible:ring-4 focus-visible:ring-ring/30"
      >
        <Bell aria-hidden className="size-5" />
        {count > 0 && (
          <span
            aria-hidden
            className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger-solid px-1 text-[11px] font-extrabold text-on-danger tabular-nums"
          >
            {count > 9 ? "9+" : count}
          </span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          align="end"
          sideOffset={10}
          collisionPadding={12}
          className="z-50"
        >
          <Popover.Popup
            aria-label="Notifications"
            className="w-[min(380px,calc(100vw-24px))] rounded-[24px] bg-card p-3 shadow-dialog outline-none"
          >
            <div className="flex items-center justify-between gap-2 px-3 pt-1 pb-2">
              <h2 className="text-base font-extrabold">Notifications</h2>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={count === 0}
                onClick={markAll}
              >
                Mark all read
              </Button>
            </div>
            {error && (
              <p role="alert" className="px-3 pb-2 text-sm text-soft-red-ink">
                {error}
              </p>
            )}
            {items.length ? (
              <ul className="max-h-[min(440px,60dvh)] overflow-y-auto">
                {items.map((n) => (
                  <Row key={n.id} n={n} href={href} onOpen={opened} />
                ))}
              </ul>
            ) : (
              <p className="px-3 py-8 text-center text-sm font-semibold text-muted-foreground">
                You&apos;re all caught up
              </p>
            )}
            <Link
              href={href("/notifications")}
              onClick={() => setOpen(false)}
              className="mt-1 flex min-h-11 items-center justify-center rounded-full text-sm font-bold text-primary hover:bg-background"
            >
              View all
            </Link>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** /notifications: All / Unread tabs, paged. */
export function NotificationsScreen({
  href,
  preview,
  sample,
}: {
  href: (p: string) => string;
  preview: boolean;
  sample?: NotificationView[];
}) {
  const [tab, setTab] = useState<"all" | "unread">("all");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<PageResult<NotificationView> | null>(
    null,
  );
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (preview) {
      const all = (sample ?? []).filter((n) => tab === "all" || !n.read_at);
      return setResult({
        items: all.slice((page - 1) * 25, page * 25),
        total: all.length,
        page,
        page_size: 25,
      });
    }
    try {
      setResult(
        await api<PageResult<NotificationView>>(
          `/me/notifications?page=${page}&page_size=25${tab === "unread" ? "&unread=1" : ""}`,
        ),
      );
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [preview, sample, tab, page]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, [load]);
  async function markAll() {
    if (preview) return;
    try {
      await api("/me/notifications/read-all", { method: "POST", body: "{}" });
      announce();
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function opened(n: NotificationView) {
    if (preview || n.read_at) return;
    void api(`/me/notifications/${n.id}/read`, {
      method: "POST",
      body: "{}",
    })
      .then(announce)
      .catch(() => undefined);
  }
  const tabs = (
    <div role="tablist" aria-label="Notification filter" className="flex gap-2">
      {(["all", "unread"] as const).map((t) => (
        <button
          key={t}
          type="button"
          role="tab"
          aria-selected={tab === t}
          onClick={() => {
            setTab(t);
            setPage(1);
          }}
          className={`min-h-11 rounded-full px-5 text-sm font-bold ${tab === t ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:text-foreground"}`}
        >
          {t === "all" ? "All" : "Unread"}
        </button>
      ))}
    </div>
  );
  return (
    <Panel
      title="Your notifications"
      action={
        <Button variant="outline" onClick={markAll}>
          Mark all read
        </Button>
      }
    >
      <div className="px-6 pb-4">{tabs}</div>
      {error && (
        <p role="alert" className="px-6 pb-4 text-sm text-soft-red-ink">
          {error}
        </p>
      )}
      {result && result.items.length === 0 && !error ? (
        <EmptyState
          icon={BellRing}
          title="You're all caught up"
          description="New notices, payments and extension decisions will appear here."
        />
      ) : (
        <ul className="grid gap-1 px-3 pb-3">
          {result?.items.map((n) => (
            <Row key={n.id} n={n} href={href} onOpen={opened} />
          ))}
        </ul>
      )}
      {result && result.total > 0 && (
        <Pagination page={page} total={result.total} onChange={setPage} />
      )}
    </Panel>
  );
}
