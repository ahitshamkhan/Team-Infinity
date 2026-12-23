"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarClock,
  ChartNoAxesCombined,
  CheckCheck,
  Coins,
  Plus,
  Home,
  Scale,
  ListChecks,
  Inbox,
  Layers3,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageSquareText,
  Palette,
  ShieldCheck,
  UserCog,
  Users,
  UsersRound,
  Wallet,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import type { Audience, PreviewAudience, SelfView } from "@/lib/contracts";
import { LogoMark } from "./logo-mark";
import { ThemeDialog } from "./theme-picker";
import { Avatar } from "./primitives";

export function Brand({ tone = "dark" }: { tone?: "dark" | "light" }) {
  return (
    <span className="flex items-center gap-3">
      <LogoMark size={42} />
      <span
        className={`text-[19px] font-extrabold tracking-[-0.01em] ${tone === "light" ? "text-primary-foreground" : "text-foreground"}`}
      >
        Team Infinity
      </span>
    </span>
  );
}
const shared = [
  { href: "/overview", title: "Overview", icon: LayoutDashboard },
  { href: "/members", title: "Members", icon: Users },
  { href: "/groups", title: "Groups", icon: Layers3 },
  { href: "/funds", title: "Funds", icon: Wallet },
  { href: "/balance", title: "My balance", icon: Scale },
  { href: "/deposits", title: "Deposits", icon: ArrowDownLeft },
  { href: "/expenses", title: "Expenses", icon: ArrowUpRight },
  { href: "/ledger", title: "Transaction ledger", icon: BookOpen },
  { href: "/notifications", title: "Notifications", icon: Bell },
  { href: "/feedback", title: "Feedback", icon: MessageSquareText },
];
const admin = [
  { href: "/admin", title: "Admin overview", icon: ChartNoAxesCombined },
  { href: "/admin/approvals", title: "Approvals", icon: CheckCheck },
  { href: "/admin/deposits", title: "Record deposit", icon: Wallet },
  { href: "/admin/expenses", title: "Record expense", icon: ArrowUpRight },
  { href: "/admin/funds", title: "Manage funds", icon: Coins },
  { href: "/admin/balances", title: "Member balances", icon: Scale },
  { href: "/admin/notices", title: "Manage notices", icon: Megaphone },
  {
    href: "/admin/extensions",
    title: "Extension requests",
    icon: CalendarClock,
  },
  { href: "/admin/feedback", title: "Feedback inbox", icon: Inbox },
  { href: "/admin/members", title: "Manage members", icon: Users },
  { href: "/admin/groups", title: "Manage groups", icon: Layers3 },
  { href: "/admin/roles", title: "Roles", icon: UserCog },
  { href: "/group-approvals", title: "Group approvals", icon: ListChecks },
  { href: "/admin/audit", title: "Audit history", icon: ShieldCheck },
];
const groupAdminMenu = [
  { href: "/managed-groups", title: "Groups I manage", icon: Layers3 },
  { href: "/group-approvals", title: "Group approvals", icon: ListChecks },
];
export function PortalShell({
  children,
  path,
  title,
  profile,
  preview = false,
  audience,
  groupAdmin = false,
  roleLabel,
  onAudience,
  href,
  onLogout,
  bell,
  banner,
  pendingExtensions = 0,
  myGroupId,
  viewSwitch,
}: {
  /** Shown to the super admin and group admins. Display only; the server decides access. */
  viewSwitch?: { value: Audience; onChange: (value: Audience) => void };
  myGroupId?: string;
  bell?: ReactNode;
  banner?: ReactNode;
  pendingExtensions?: number;
  children: ReactNode;
  path: string;
  title: string;
  profile: SelfView;
  preview?: boolean;
  audience: Audience;
  /** Show the group admin menu. Display only. */
  groupAdmin?: boolean;
  /** Super admin, Group admin, Team lead or Member. */
  roleLabel: string;
  onAudience?: (value: PreviewAudience) => void;
  href: (path: string) => string;
  onLogout: () => void;
}) {
  const [mobile, setMobile] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const isAdmin = audience === "admin";
  const myGroupRoute = myGroupId ? `/groups/${myGroupId}` : undefined;
  function isActive(route: string) {
    // Own group's page highlights "My group" only, never "Groups".
    if (myGroupRoute && route === "/groups" && isActive(myGroupRoute))
      return false;
    return (
      path === route || (route !== "/admin" && path.startsWith(route + "/"))
    );
  }
  const workspace = myGroupRoute
    ? shared.flatMap((item) =>
        item.href === "/groups"
          ? [item, { href: myGroupRoute, title: "My group", icon: UsersRound }]
          : [item],
      )
    : shared;
  function renderNavItem({
    href: route,
    title: label,
    icon: Icon,
  }: (typeof shared)[number]) {
    const active = isActive(route);
    return (
      <Link
        key={route}
        href={href(route)}
        onClick={() => setMobile(false)}
        aria-current={active ? "page" : undefined}
        className={`flex min-h-12 items-center gap-3.5 rounded-full px-4 text-[15px] font-bold transition-colors ${active ? "bg-primary text-primary-foreground shadow-active" : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"}`}
      >
        <Icon aria-hidden className="size-5" strokeWidth={2} />
        <span className="min-w-0 flex-1">{label}</span>
        {route === "/admin/extensions" && pendingExtensions > 0 && (
          <span
            aria-label={`${pendingExtensions} pending`}
            className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold tabular-nums ${active ? "bg-primary-foreground text-primary" : "bg-danger-solid text-on-danger"}`}
          >
            {pendingExtensions}
          </span>
        )}
      </Link>
    );
  }
  const nav = (
    <>
      <p className="mb-2 px-4 text-[11px] font-bold tracking-[0.14em] text-faint">
        WORKSPACE
      </p>
      <nav aria-label="Workspace" className="grid gap-1.5">
        {workspace.map(renderNavItem)}
      </nav>
      {groupAdmin && (
        <>
          <p className="mt-6 mb-2 px-4 text-[11px] font-bold tracking-[0.14em] text-faint">
            GROUP ADMIN
          </p>
          <nav aria-label="Group admin" className="grid gap-1.5">
            {groupAdminMenu.map(renderNavItem)}
          </nav>
        </>
      )}
      {isAdmin && (
        <>
          <p className="mt-6 mb-2 px-4 text-[11px] font-bold tracking-[0.14em] text-faint">
            ADMINISTRATION
          </p>
          <nav aria-label="Administration" className="grid gap-1.5">
            {admin.map(renderNavItem)}
          </nav>
        </>
      )}
    </>
  );
  const switchControl = viewSwitch && (
    <div
      role="group"
      aria-label="Display mode"
      className="mb-3 grid grid-cols-2 gap-1 rounded-full bg-background p-1"
    >
      {(["admin", "member"] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={viewSwitch.value === v}
          onClick={() => viewSwitch.onChange(v)}
          className={`min-h-10 rounded-full px-2 text-xs font-bold ${viewSwitch.value === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          {v === "admin" ? "View as admin" : "View as member"}
        </button>
      ))}
    </div>
  );
  const renderUserCard = (inDialog: boolean) => (
    <div className="flex items-center gap-3 rounded-[20px] bg-background p-3.5">
      <Avatar name={profile.name} size={42} src={profile.avatar_url} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-extrabold">{profile.name}</p>
        <p className="mt-0.5 text-xs font-semibold text-muted-foreground">
          {roleLabel}
          {preview ? " · preview" : ""}
        </p>
      </div>
      {!inDialog && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onLogout}
          aria-label={preview ? "Exit preview" : "Sign out"}
          className="text-muted-foreground hover:bg-hover-strong hover:text-foreground"
        >
          <LogOut aria-hidden className="size-[18px]" />
        </Button>
      )}
    </div>
  );
  const themeButton = (open: () => void) => (
    <Button
      type="button"
      variant="outline"
      className="mt-3 w-full"
      onClick={open}
    >
      <Palette aria-hidden data-icon="inline-start" />
      Theme
    </Button>
  );
  const bottom = [
    { route: "/overview", label: "Overview", icon: Home },
    { route: "/groups", label: "Groups", icon: Layers3 },
    { route: "/ledger", label: "Ledger", icon: BookOpen },
    { route: "/account", label: "My account", icon: UserRound },
  ];
  return (
    <div className="min-h-dvh bg-background font-sans text-foreground">
      <a
        href="#main-content"
        className="sr-only z-[60] rounded-full bg-card px-4 py-3 font-bold focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] flex-col bg-card px-5 pt-7 pb-6 shadow-[1px_0_0_var(--line-soft)] lg:flex">
        <Link
          href={href("/overview")}
          className="mb-7 px-2"
          aria-label="Team Infinity overview"
        >
          <Brand />
        </Link>
        <div className="flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {nav}
        </div>
        <div className="pt-5">
          {switchControl}
          {renderUserCard(false)}
          {themeButton(() => setThemeOpen(true))}
        </div>
      </aside>
      <div className="min-w-0 lg:pl-[264px]">
        <header className="flex min-h-[76px] items-center justify-between gap-4 px-4 pt-3 sm:px-10">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-[46px] bg-card text-foreground shadow-card hover:bg-card lg:hidden"
              aria-label="Open navigation"
              onClick={() => setMobile(true)}
            >
              <Menu aria-hidden className="size-5" />
            </Button>
            <span className="lg:hidden">
              <LogoMark size={36} />
            </span>
            {viewSwitch?.value === "member" && (
              <span className="rounded-full bg-soft-amber px-3 py-1 text-xs font-bold text-soft-amber-ink">
                Viewing as member
              </span>
            )}
            <p className="hidden text-sm font-semibold text-muted-foreground sm:block">
              Workspace <span className="mx-2 text-faint">/</span>
              <span className="font-bold text-foreground">{title}</span>
            </p>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            {bell}
            <Link
              href={href("/account")}
              className="flex min-h-11 items-center gap-3 rounded-full py-1 pr-1 pl-4 hover:bg-card"
            >
              <span className="hidden text-right sm:block">
                <span className="block text-sm font-extrabold">
                  {profile.name}
                </span>
                <span className="text-xs font-semibold text-muted-foreground">
                  {roleLabel}
                  {preview ? " · preview" : ""}
                </span>
              </span>
              <Avatar name={profile.name} size={46} src={profile.avatar_url} />
              <span className="sr-only">My account</span>
            </Link>
          </div>
        </header>
        {preview && (
          <div className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-soft-amber px-5 py-3 text-sm text-soft-amber-ink sm:mx-10">
            <p>
              <strong>Development preview.</strong> All people and amounts are
              synthetic. Nothing is saved.
            </p>
            <label className="flex items-center gap-2 text-xs font-bold">
              Preview audience
              <select
                aria-label="Preview audience"
                className="min-h-11 rounded-full border-[1.5px] border-amber-line bg-card px-4 text-foreground"
                value={groupAdmin ? "group" : audience}
                onChange={(e) =>
                  onAudience?.(e.target.value as PreviewAudience)
                }
              >
                <option value="admin">Administrator UI</option>
                <option value="group">Group admin UI</option>
                <option value="member">Member UI</option>
              </select>
            </label>
          </div>
        )}
        <main
          id="main-content"
          className="mx-auto w-full max-w-[1360px] px-4 pt-6 pb-32 sm:px-10"
        >
          {banner}
          {children}
        </main>
      </div>
      {isAdmin && (
        <Link
          href={href("/admin/expenses")}
          aria-label="Add expense"
          className="fixed right-10 bottom-9 z-30 hidden h-[52px] items-center gap-3 rounded-full bg-primary pr-2 pl-5 text-[15px] font-extrabold text-primary-foreground shadow-fab hover:bg-primary-hover lg:inline-flex"
        >
          <span className="pl-2">Add</span>
          <span className="flex size-9 items-center justify-center rounded-full bg-primary-foreground text-primary">
            <Plus aria-hidden className="size-5" strokeWidth={2.6} />
          </span>
        </Link>
      )}
      <nav
        aria-label="Quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex h-[84px] items-center justify-between rounded-t-[28px] bg-card px-5 pb-3 shadow-nav lg:hidden"
      >
        {bottom.slice(0, 2).map((b) => renderBottom(b))}
        {isAdmin ? (
          <Link
            href={href("/admin/expenses")}
            aria-label="Add expense"
            className="-mt-1.5 inline-flex h-[52px] items-center gap-3 rounded-full bg-primary pr-2 pl-5 text-[15px] font-extrabold text-primary-foreground shadow-fab"
          >
            Add
            <span className="flex size-9 items-center justify-center rounded-full bg-primary-foreground text-primary">
              <Plus aria-hidden className="size-5" strokeWidth={2.6} />
            </span>
          </Link>
        ) : (
          renderBottom({ route: "/members", label: "Members", icon: Users })
        )}
        {bottom.slice(2).map((b) => renderBottom(b))}
      </nav>
      <ThemeDialog open={themeOpen} onOpenChange={setThemeOpen} />
      <Dialog open={mobile} onOpenChange={setMobile} title="Navigation">
        <div className="grid gap-5">
          <div>{nav}</div>
          <div>
            {switchControl}
            {renderUserCard(true)}
          </div>
          {themeButton(() => {
            setMobile(false);
            setThemeOpen(true);
          })}
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={onLogout}
          >
            {preview ? "Exit preview" : "Sign out"}
          </Button>
        </div>
      </Dialog>
    </div>
  );
  function renderBottom(b: {
    route: string;
    label: string;
    icon: typeof Home;
  }) {
    const active = isActive(b.route);
    return (
      <Link
        key={b.route}
        href={href(b.route)}
        aria-label={b.label}
        aria-current={active ? "page" : undefined}
        className={`flex size-12 flex-col items-center justify-center gap-0.5 rounded-full ${active ? "text-primary" : "text-faint"}`}
      >
        <b.icon aria-hidden className="size-[22px]" strokeWidth={2.2} />
        <span
          aria-hidden
          className={`size-[5px] rounded-full ${active ? "bg-primary" : "bg-transparent"}`}
        />
      </Link>
    );
  }
}
