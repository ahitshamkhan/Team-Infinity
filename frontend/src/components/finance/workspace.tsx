"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import type {
  AdminBalancesView,
  AdminFeedbackView,
  Audience,
  AuditView,
  DuesView,
  ExtensionRequestView,
  FeedbackView,
  NoticeView,
  FundsData,
  GroupRecordsView,
  GroupRecordView,
  GroupView,
  ManagedGroupView,
  MemberView,
  MyBalanceView,
  PageResult,
  PeopleDuesData,
  RegistrationView,
  RolesView,
  Screen,
  SelfView,
  SummaryView,
  TransactionView,
  WorkspaceData,
} from "@/lib/contracts";
import { WorkspaceView, type ViewQuery } from "./workspace-view";
import { emptyFilters } from "./transaction-filters";
import {
  cacheGeneration,
  clearReadCache,
  knownUserId,
  readCacheGet,
  readCacheKey,
  readCacheSet,
} from "@/lib/read-cache";
import { LoadingState, Skeleton } from "./primitives";
export const initialQuery: ViewQuery = {
  filters: { ...emptyFilters },
  page: 1,
  search: "",
  group: "",
  registrationStatus: "pending",
  feedbackStatus: "new",
  operation: "",
  entityType: "",
  actorId: "",
  entityId: "",
  auditFrom: "",
  auditTo: "",
  approvalsView: "pending",
};
export function transactionQuery(
  screen: Screen,
  id: string | undefined,
  query: ViewQuery,
) {
  const params = new URLSearchParams({
    page: String(query.page),
    page_size: "25",
  });
  for (const [k, v] of Object.entries(query.filters)) {
    if (v) params.set(k, v);
  }
  if (screen.includes("deposit")) params.set("kind", "deposit");
  if (screen.includes("expense")) params.set("kind", "expense");
  if (screen === "member-detail" && id) params.set("member_id", id);
  if (screen === "group-detail" && id) params.set("group_id", id);
  if (screen === "fund-detail" && id) params.set("fund_id", id);
  return params;
}
/** Screens that never show or pick a fund, so they skip the funds request. */
const screensWithoutFunds: Screen[] = [
  "members",
  "groups",
  "group-detail",
  "account",
  "approvals",
  "audit",
  "manage-members",
  "manage-groups",
  "notifications",
  "feedback",
  "feedback-inbox",
  "roles",
  "managed-groups",
  "my-balance",
  "member-balances",
  "group-approvals",
];
const NO_ADMIN_ACCESS = "You do not have administrator access to this page.";
const NO_GROUP_ADMIN_ACCESS = "Only group admins can open this page.";
const blankPage = <T,>(): PageResult<T> => ({
  items: [],
  total: 0,
  page: 1,
  page_size: 25,
});
/** Placeholder shaped like the overview page. */
function OverviewSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading your workspace"
      aria-busy="true"
      className="grid gap-7"
    >
      <div className="ti-card p-6">
        <Skeleton className="h-[13px] w-40 max-w-full" />
        <Skeleton className="mt-3 h-[26px] w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="ti-card p-6">
            <Skeleton className="size-12 rounded-full" />
            <Skeleton className="mt-[18px] h-[13px] w-[45%]" />
            <Skeleton className="mt-2.5 h-[30px] w-[75%]" />
            <Skeleton className="mt-2.5 h-[13px] w-[55%]" />
          </div>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {[0, 1].map((panel) => (
          <div key={panel} className="ti-card p-6">
            <Skeleton className="h-[22px] w-[40%]" />
            {[0, 1, 2].map((i) => (
              <div key={i} className="mt-5 flex items-center gap-3.5">
                <Skeleton className="size-11 shrink-0 rounded-full" />
                <div className="flex-1">
                  <Skeleton className="h-[15px] w-1/2" />
                  <Skeleton className="mt-2 h-3 w-[35%]" />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      <span className="sr-only">Loading your workspace…</span>
    </div>
  );
}
const VIEW_KEY = "portal:view-as";
function readView(): Audience {
  try {
    return window.sessionStorage.getItem(VIEW_KEY) === "member"
      ? "member"
      : "admin";
  } catch {
    return "admin";
  }
}
function storeView(value: Audience | null) {
  try {
    if (value) window.sessionStorage.setItem(VIEW_KEY, value);
    else window.sessionStorage.removeItem(VIEW_KEY);
  } catch {
    /* the choice just is not remembered */
  }
}
export function Workspace({ screen, id }: { screen: Screen; id?: string }) {
  const router = useRouter();
  const path = usePathname();
  const [query, setQuery] = useState(initialQuery);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{
    profile: SelfView;
    data: WorkspaceData;
  } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const activeRead = useRef<AbortController | null>(null);
  const [view, setView] = useState<Audience>("admin");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setView(readView());
  }, []);
  const changeView = useCallback((value: Audience) => {
    setView(value);
    storeView(value);
  }, []);
  const loadedAt = useRef(0);
  const profileJson = useRef("");
  const lastRun = useRef({ nav: "", query: initialQuery, revision: 0 });
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    const logout = () => {
      storeView(null);
      clearReadCache();
      activeRead.current?.abort();
      setState(null);
      // A document navigation also discards hidden pages retained by Next's
      // client router, so a previous user's private DOM cannot be restored.
      window.location.replace("/login");
    };
    window.addEventListener("portal:unauthorized", logout);
    // Always re-check the session; reload the data only when it is stale or the profile changed.
    const focus = () => {
      api<SelfView>("/auth/me")
        .then((profile) => {
          if (
            Date.now() - loadedAt.current > 60_000 ||
            JSON.stringify(profile) !== profileJson.current
          )
            refresh();
        })
        .catch(() => undefined);
    };
    window.addEventListener("focus", focus);
    return () => {
      window.removeEventListener("portal:unauthorized", logout);
      window.removeEventListener("focus", focus);
    };
  }, [router, refresh]);
  useEffect(() => {
    if (!state) return;
    const timeout = setTimeout(
      () => {
        window.dispatchEvent(new Event("portal:unauthorized"));
      },
      Math.max(0, Date.parse(state.profile.session_expires_at) - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [state]);
  useEffect(() => {
    const abort = new AbortController();
    activeRead.current = abort;
    const startedGeneration = cacheGeneration();
    const nav = `${path}|${screen}|${id ?? ""}`;
    const typing =
      lastRun.current.nav === nav &&
      lastRun.current.revision === revision &&
      lastRun.current.query !== query;
    lastRun.current = { nav, query, revision };
    const user = knownUserId();
    const key = user ? readCacheKey(user, screen, id, query) : "";
    const cached = key
      ? readCacheGet<{ profile: SelfView; data: WorkspaceData }>(key)
      : undefined;
    const read = <T,>(route: string) => api<T>(route, { signal: abort.signal });
    // Optional data never takes the page down. Aborts, expired sessions and the
    // screen's own main content still fail the whole load.
    const optional = <T,>(route: string, main = false) =>
      read<T>(route).catch((e: unknown) => {
        if (
          main ||
          abort.signal.aborted ||
          (e instanceof Error && e.name === "AbortError") ||
          (e instanceof ApiError && e.status === 401)
        )
          throw e;
        return undefined;
      });
    async function load() {
      try {
        const profile = await read<SelfView>("/auth/me");
        if (abort.signal.aborted) return;
        if (
          profile.status !== "approved" ||
          profile.session_kind !== "full" ||
          !profile.member_id
        ) {
          setState(null);
          router.replace("/pending");
          return;
        }
        if (
          (screen === "admin" || path.startsWith("/admin/")) &&
          profile.role !== "admin"
        )
          throw new ApiError(NO_ADMIN_ACCESS, 403, "FORBIDDEN");
        if (
          (screen === "managed-groups" || screen === "group-approvals") &&
          profile.role !== "admin" &&
          profile.admin_role !== "group"
        )
          throw new ApiError(NO_GROUP_ADMIN_ACCESS, 403, "FORBIDDEN");
        const admin = profile.role === "admin";
        const registrations = new URLSearchParams({
          status: query.registrationStatus,
          q: query.search,
          page: String(query.page),
        });
        const audit = new URLSearchParams({ page: String(query.page) });
        for (const [k, v] of Object.entries({
          operation: query.operation,
          entity_type: query.entityType,
          actor_id: query.actorId,
          entity_id: query.entityId,
          from: query.auditFrom ? query.auditFrom + ":00Z" : "",
          to: query.auditTo ? query.auditTo + ":00Z" : "",
        })) {
          if (v) audit.set(k, v);
        }
        const groupList = read<GroupView[]>("/groups");
        const groupVisible =
          screen === "group-detail"
            ? groupList.then(
                (list) => list.find((g) => g.id === id)?.contribution != null,
              )
            : Promise.resolve(true);
        const [
          summary,
          members,
          groups,
          transactions,
          accounts,
          audits,
          available,
          funds,
          peopleDues,
          dues,
          notices,
          myExtensions,
          extensions,
          pendingExtensions,
          myFeedback,
          feedbackInbox,
          roles,
          managedGroups,
          myBalance,
          adminBalances,
          approvals,
          groupRecords,
        ] = await Promise.all([
          read<SummaryView>("/finance/summary"),
          read<PageResult<MemberView>>("/members?page_size=100"),
          groupList,
          // A group whose money is private has no history to ask for.
          groupVisible.then((visible) =>
            visible
              ? read<PageResult<TransactionView>>(
                  `/transactions?${transactionQuery(screen, id, query)}`,
                )
              : blankPage<TransactionView>(),
          ),
          admin && screen === "approvals"
            ? read<PageResult<RegistrationView>>(
                `/admin/registrations?${registrations}`,
              )
            : Promise.resolve(blankPage<RegistrationView>()),
          admin && screen === "audit"
            ? read<PageResult<AuditView>>(`/admin/audit-events?${audit}`)
            : Promise.resolve(blankPage<AuditView>()),
          admin && screen === "approvals"
            ? read<WorkspaceData["available"]>("/admin/members/available")
            : Promise.resolve([]),
          screensWithoutFunds.includes(screen)
            ? Promise.resolve(undefined)
            : optional<FundsData>(
                "/funds",
                screen === "funds" ||
                  screen === "fund-detail" ||
                  screen === "manage-funds",
              ),
          // Notice banners need the member's own paid state on every screen.
          optional<PeopleDuesData>(
            "/funds/people",
            screen === "people-dues" || screen === "fund-detail",
          ),
          screen === "overview" || screen === "admin"
            ? optional<DuesView>("/me/dues")
            : Promise.resolve(undefined),
          optional<PageResult<NoticeView>>(
            "/notices?page_size=100",
            screen === "manage-notices",
          ),
          screen === "overview" || screen === "admin"
            ? optional<PageResult<ExtensionRequestView>>(
                "/me/extensions?page_size=100",
              )
            : Promise.resolve(undefined),
          admin && screen === "extensions"
            ? optional<PageResult<ExtensionRequestView>>(
                "/admin/extensions?page_size=100",
                true,
              )
            : Promise.resolve(undefined),
          admin
            ? optional<PageResult<ExtensionRequestView>>(
                "/admin/extensions?status=pending&page_size=1",
              ).then((r) => r?.total)
            : Promise.resolve(undefined),
          screen === "feedback"
            ? optional<PageResult<FeedbackView>>(
                `/me/feedback?page=${query.page}&page_size=25`,
              )
            : Promise.resolve(undefined),
          admin && screen === "feedback-inbox"
            ? optional<PageResult<AdminFeedbackView>>(
                `/admin/feedback?status=${query.feedbackStatus}&page=${query.page}&page_size=25`,
              ).then((r) => r && { ...r, status: query.feedbackStatus })
            : Promise.resolve(undefined),
          admin && screen === "roles"
            ? read<RolesView>("/admin/roles")
            : Promise.resolve(undefined),
          screen === "managed-groups"
            ? read<ManagedGroupView[]>("/group-admin/groups")
            : Promise.resolve(undefined),
          // The overview card needs only the figures, not the purchase list.
          screen === "overview"
            ? optional<MyBalanceView>("/me/balance?page_size=1")
            : screen === "my-balance"
              ? read<MyBalanceView>(
                  `/me/balance?page=${query.page}&page_size=25`,
                )
              : Promise.resolve(undefined),
          admin && screen === "member-balances"
            ? read<AdminBalancesView>("/admin/balances")
            : Promise.resolve(undefined),
          screen === "group-approvals"
            ? read<PageResult<GroupRecordView>>(
                `/group-approvals?view=${query.approvalsView}&page=${query.page}&page_size=25`,
              )
            : Promise.resolve(undefined),
          screen === "group-detail" && id
            ? groupVisible.then((visible) =>
                visible
                  ? optional<GroupRecordsView>(`/groups/${id}/records`).then(
                      (records) => records ?? null,
                    )
                  : undefined,
              )
            : Promise.resolve(undefined),
        ]);
        if (screen === "member-detail" && id) {
          const detail = await read<MemberView>(`/members/${id}`);
          members.items = members.items.map((member) =>
            member.id === id ? detail : member,
          );
        }
        if (screen === "group-detail" && id) {
          const detail = await read<GroupView>(`/groups/${id}`);
          const index = groups.findIndex((group) => group.id === id);
          if (index >= 0) groups[index] = detail;
        }
        if (!abort.signal.aborted) {
          const next = {
            profile,
            data: {
              summary,
              members: members.items,
              groups,
              transactions,
              registrations: accounts,
              audits,
              available,
              funds,
              peopleDues,
              dues,
              notices,
              myExtensions,
              extensions,
              pendingExtensions,
              myFeedback,
              feedbackInbox,
              roles,
              managedGroups,
              myBalance,
              adminBalances,
              approvals,
              groupRecords,
            },
          };
          readCacheSet(
            readCacheKey(profile.user_id, screen, id, query),
            profile.user_id,
            next,
            startedGeneration,
          );
          loadedAt.current = Date.now();
          profileJson.current = JSON.stringify(profile);
          setState(next);
          setError("");
        }
      } catch (e) {
        if (!abort.signal.aborted) {
          setState(null);
          setError((e as Error).message);
        }
      } finally {
        if (!abort.signal.aborted) setLoading(false);
      }
    }
    const timer = setTimeout(
      () => {
        if (cached) {
          // Show the last copy at once; the refresh below replaces it or shows the error.
          setState(cached.value);
          setError("");
          setLoading(false);
        } else setLoading(true);
        void load();
      },
      typing ? 180 : 0,
    );
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [screen, id, path, query, revision, router]);
  async function logout() {
    try {
      await api("/auth/logout", { method: "POST", body: "{}" });
      storeView(null);
      clearReadCache();
      activeRead.current?.abort();
      setState(null);
      window.location.replace("/login");
    } catch (e) {
      setState(null);
      setError((e as Error).message);
    }
  }
  const realAdmin = state?.profile.role === "admin";
  const realGroupAdmin = !realAdmin && state?.profile.admin_role === "group";
  const audience: Audience = realAdmin ? view : "member";
  const hideAdmin =
    (realAdmin || realGroupAdmin) &&
    view === "member" &&
    (screen === "admin" ||
      screen === "managed-groups" ||
      screen === "group-approvals" ||
      path.startsWith("/admin"));
  useEffect(() => {
    if (hideAdmin) router.replace("/overview");
  }, [hideAdmin, router]);
  if (!state) {
    const forbidden =
      error === NO_ADMIN_ACCESS || error === NO_GROUP_ADMIN_ACCESS;
    return (
      <main className="mx-auto w-full max-w-5xl p-4 py-10 sm:p-6 sm:py-20">
        {loading ? (
          screen === "overview" || screen === "admin" ? (
            <OverviewSkeleton />
          ) : (
            <LoadingState />
          )
        ) : (
          <>
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-[18px] bg-soft-red px-[18px] py-3.5 text-sm text-soft-red-ink"
            >
              <WifiOff aria-hidden className="size-[18px] shrink-0" />
              <div className="min-w-0 flex-[1_1_220px]">
                <p className="font-bold">
                  {forbidden
                    ? error
                    : "We couldn’t reach the server. Showing nothing rather than old numbers."}
                </p>
                {!forbidden && (
                  <p className="mt-1 text-[13px] font-medium break-words">
                    {error || "Your session is not available."}
                  </p>
                )}
              </div>
              <Button variant="outline" onClick={refresh}>
                <RefreshCw aria-hidden />
                Retry
              </Button>
            </div>
            <Link
              className="mt-5 inline-flex min-h-11 items-center text-sm text-primary underline"
              href="/login"
            >
              Return to sign in
            </Link>
          </>
        )}
      </main>
    );
  }
  return (
    <div aria-busy={loading}>
      <WorkspaceView
        key={`${path}:${state.profile.user_id}:${state.profile.role}:${state.profile.admin_role}:${view}`}
        screen={screen}
        id={id}
        path={path}
        data={state.data}
        profile={state.profile}
        audience={audience}
        groupAdmin={realGroupAdmin && view === "admin"}
        viewSwitch={
          realAdmin || realGroupAdmin
            ? { value: view, onChange: changeView }
            : undefined
        }
        href={(p) => p}
        onLogout={logout}
        onRefresh={refresh}
        query={query}
        onQuery={setQuery}
      />
    </div>
  );
}
