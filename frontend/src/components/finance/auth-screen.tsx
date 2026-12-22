"use client";
import Link from "next/link";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  CircleAlert,
  Hourglass,
  LockKeyhole,
  Mail,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import {
  PASSWORD_HINT,
  PASSWORD_MAX,
  PASSWORD_MIN,
} from "@/lib/password-rules";
import type { SelfView } from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Badge } from "./primitives";
import { Brand } from "./portal-shell";
type Challenge = {
  next_step: string;
  expires_in_seconds: number;
  resend_after_seconds: number;
};
type Timing = { expires: number; resend: number };
const ChallengeContext = createContext<{
  timing: Timing | null;
  setTiming: (t: Timing) => void;
}>({ timing: null, setTiming: () => {} });
export function AuthLayout({ children }: { children: ReactNode }) {
  const [timing, setTiming] = useState<Timing | null>(null);
  return (
    <ChallengeContext.Provider value={{ timing, setTiming }}>
      <main className="flex min-h-dvh flex-col bg-background font-sans lg:flex-row lg:flex-wrap">
        <aside className="relative flex flex-col overflow-hidden bg-primary px-5 py-4 text-white lg:min-h-dvh lg:flex-[1_1_480px] lg:p-12">
          <span
            aria-hidden
            className="absolute -top-[140px] -right-[160px] size-[520px] rounded-full bg-brand opacity-55"
          />
          <span
            aria-hidden
            className="absolute -bottom-[120px] -left-[120px] size-[360px] rounded-full bg-brand opacity-45"
          />
          <Link
            href="/"
            className="relative w-fit"
            aria-label="Team Infinity home"
          >
            <Brand tone="light" />
          </Link>
          <div className="relative mt-auto hidden max-w-[440px] lg:block">
            <p className="text-[34px] leading-[1.08] font-extrabold tracking-[-0.02em] sm:text-[44px]">
              Every contribution.
              <br />
              One collective.
            </p>
            <p className="mt-4 text-[17px] leading-relaxed font-medium text-[#e7f7ee]">
              A private workspace for transparent team finances. Keep
              contributions, expenses and decisions together in one clear
              record.
            </p>
            <div className="mt-7 grid gap-3 rounded-[22px] bg-white/12 p-[18px]">
              {[
                "One shared collective fund",
                "Clear records for approved members",
                "Verified administrator access",
              ].map((t) => (
                <p
                  key={t}
                  className="flex items-center gap-3 text-[15px] font-bold"
                >
                  <span className="flex size-9 items-center justify-center rounded-full bg-white text-primary">
                    <CheckCheck
                      aria-hidden
                      className="size-[17px]"
                      strokeWidth={2.2}
                    />
                  </span>
                  {t}
                </p>
              ))}
            </div>
          </div>
        </aside>
        <section className="flex flex-1 items-start justify-center px-4 py-6 sm:px-6 sm:py-12 lg:flex-[1_1_520px] lg:items-center">
          <div className="w-full max-w-[460px] rounded-[28px] bg-card p-7 shadow-card sm:p-10">
            {children}
          </div>
        </section>
      </main>
    </ChallengeContext.Provider>
  );
}
export type AuthMode =
  | "login"
  | "register"
  | "verify"
  | "pending"
  | "forgot-password"
  | "reset-password";
const titles: Record<AuthMode, string> = {
  login: "Welcome back",
  register: "Request your account",
  verify: "Check your email",
  pending: "Your account status",
  "forgot-password": "Recover your account",
  "reset-password": "Set a new password",
};
const descriptions: Record<AuthMode, string> = {
  login: "Sign in to your collective finance workspace.",
  register:
    "Verify your email, then wait for an administrator to match your account to the authorized roster.",
  verify:
    "Enter the six digit code sent for your current verification request. Never share this code.",
  pending:
    "Only your own account status is available until access is approved.",
  "forgot-password":
    "If an eligible account exists, a recovery code will be sent to its email address.",
  "reset-password":
    "Enter your recovery code and a new password. Existing sessions will be revoked.",
};
export function AuthScreen({
  mode,
  development = false,
}: {
  mode: AuthMode;
  development?: boolean;
}) {
  const router = useRouter();
  const { timing, setTiming } = useContext(ChallengeContext);
  const [now, setNow] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState<SelfView | null>(null);
  const [cooldown, setCooldown] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);
  const resendSeconds = now
    ? Math.max(0, Math.ceil(((timing?.resend || 0) - now) / 1000))
    : 0;
  const blocked = now && cooldown > now;
  function challenge(result: Challenge) {
    if (
      !Number.isFinite(result.expires_in_seconds) ||
      !Number.isFinite(result.resend_after_seconds)
    )
      throw new Error("The verification service returned an invalid response.");
    setTiming({
      expires: Date.now() + result.expires_in_seconds * 1000,
      resend: Date.now() + result.resend_after_seconds * 1000,
    });
  }
  function signedIn(result: SelfView) {
    if (!result.user_id || !["full", "status"].includes(result.session_kind))
      throw new Error("The sign in service returned an invalid response.");
    router.replace(
      result.status === "approved" && result.session_kind === "full"
        ? "/overview"
        : "/pending",
    );
  }
  function failed(e: unknown) {
    setError((e as Error).message);
    if (e instanceof ApiError && e.retryAfter)
      setCooldown(Date.now() + e.retryAfter * 1000);
  }
  async function status() {
    setBusy(true);
    setError("");
    try {
      setProfile(await api<SelfView>("/auth/me"));
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (mode !== "pending") return;
    const abort = new AbortController();
    const unauthorized = () => {
      abort.abort();
      setProfile(null);
      router.replace("/login");
    };
    window.addEventListener("portal:unauthorized", unauthorized);
    api<SelfView>("/auth/me", { signal: abort.signal })
      .then((p) => {
        if (!abort.signal.aborted) setProfile(p);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError((e as Error).message);
      });
    return () => {
      abort.abort();
      window.removeEventListener("portal:unauthorized", unauthorized);
    };
  }, [mode, router]);
  async function resend() {
    setBusy(true);
    setError("");
    try {
      const result = await api<Challenge>("/auth/otp/resend", {
        method: "POST",
        body: "{}",
      });
      challenge(result);
      setNotice(
        "A new verification request was accepted. If delivered, use the latest code.",
      );
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setError("");
    setNotice("");
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) || "");
    if (
      (mode === "register" || mode === "reset-password") &&
      get("password") !== get("confirm")
    ) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "login") {
        const result = await api<SelfView | Challenge>("/auth/login", {
          method: "POST",
          body: JSON.stringify({
            email: get("email").trim(),
            password: get("password"),
          }),
        });
        if ("next_step" in result) {
          challenge(result);
          router.push("/verify");
        } else signedIn(result);
      }
      if (mode === "register") {
        challenge(
          await api<Challenge>("/auth/register", {
            method: "POST",
            body: JSON.stringify({
              name: get("name").trim(),
              email: get("email").trim(),
              password: get("password"),
            }),
          }),
        );
        router.push("/verify");
      }
      if (mode === "verify")
        signedIn(
          await api<SelfView>("/auth/otp/verify", {
            method: "POST",
            body: JSON.stringify({ code: get("code") }),
          }),
        );
      if (mode === "forgot-password") {
        challenge(
          await api<Challenge>("/auth/password/recovery", {
            method: "POST",
            body: JSON.stringify({ email: get("email").trim() }),
          }),
        );
        router.push("/reset-password");
      }
      if (mode === "reset-password") {
        await api("/auth/password/reset", {
          method: "POST",
          body: JSON.stringify({
            code: get("code"),
            new_password: get("password"),
          }),
        });
        form.reset();
        setNotice(
          "Your password has been reset. Sign in with your new password.",
        );
      }
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      await api("/auth/logout", { method: "POST", body: "{}" });
      setProfile(null);
      router.replace("/login");
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  }
  const mismatch = error === "The passwords do not match.";
  const invalidInput = "border-[#e5484d] ring-4 ring-[#e5484d]/10";
  const credentialClass =
    mode === "login" && error && !blocked ? invalidInput : undefined;
  const closed =
    profile?.status === "rejected" || profile?.status === "suspended";
  const approved = profile?.status === "approved";
  const errorBox = error ? (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-2xl bg-soft-red px-3.5 py-3 text-sm font-semibold text-soft-red-ink"
    >
      <CircleAlert aria-hidden className="mt-px size-[18px] shrink-0" />
      <span>{error}</span>
    </div>
  ) : null;
  return (
    <>
      <div className={mode === "pending" ? "mb-6 text-center" : "mb-6"}>
        {mode === "pending" ? (
          <span
            className={`mb-[18px] inline-flex size-[76px] items-center justify-center rounded-full ${
              approved
                ? "bg-soft-green text-brand-ink"
                : closed
                  ? "bg-soft-red text-soft-red-ink"
                  : "bg-soft-amber text-soft-amber-ink"
            }`}
          >
            {approved ? (
              <ShieldCheck aria-hidden className="size-[34px]" />
            ) : closed ? (
              <CircleAlert aria-hidden className="size-[34px]" />
            ) : (
              <Hourglass aria-hidden className="size-[34px]" />
            )}
          </span>
        ) : (
          <span className="mb-[18px] flex size-16 items-center justify-center rounded-full bg-soft-green text-brand-ink">
            {mode === "verify" ? (
              <Mail aria-hidden className="size-7" />
            ) : (
              <LockKeyhole aria-hidden className="size-7" />
            )}
          </span>
        )}
        <h2 className="text-[28px] font-extrabold tracking-[-0.02em]">
          {titles[mode]}
        </h2>
        <p className="mt-2 text-[15px] leading-6 text-muted-foreground">
          {mode === "pending" &&
            (profile?.name
              ? `Thanks, ${profile.name}. `
              : "Thanks for registering. ")}
          {descriptions[mode]}
        </p>
      </div>
      {mode === "pending" ? (
        <div className="grid gap-5">
          {profile ? (
            <div className="rounded-[20px] bg-background p-[18px]">
              {!approved && !closed && (
                <ol className="mb-4">
                  {["Account created", "Email verified"].map((step) => (
                    <li key={step} className="relative flex gap-3.5 pb-5">
                      <span
                        aria-hidden
                        className="absolute top-10 bottom-0 left-[19px] w-0.5 bg-input"
                      />
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-soft-green text-brand-ink">
                        <Check aria-hidden className="size-[18px]" />
                      </span>
                      <p className="self-center text-[15px] font-bold">
                        {step}
                      </p>
                    </li>
                  ))}
                  <li className="flex gap-3.5">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-soft-amber">
                      <span
                        aria-hidden
                        className="ti-pulse size-3 rounded-full bg-soft-amber-ink"
                      />
                    </span>
                    <div className="self-center">
                      <p className="text-[15px] font-bold">Admin approval</p>
                      <p className="text-[13px] font-medium text-muted-foreground">
                        Waiting
                      </p>
                    </div>
                  </li>
                </ol>
              )}
              <Badge tone={approved ? "success" : "warning"}>
                {profile.status}
              </Badge>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                {profile.status === "approved"
                  ? "Your account is approved. Sign out and sign in again to open a full session."
                  : profile.status === "rejected"
                    ? "Your request was not approved. Contact your administrator for guidance."
                    : profile.status === "suspended"
                      ? "Access is suspended. Contact your administrator."
                      : "Your account does not yet have access to shared financial records. You can refresh this status after administrator review."}
              </p>
            </div>
          ) : (
            <p className="text-center text-sm text-muted-foreground">
              Account status is shown only after the secure service confirms
              your session.
            </p>
          )}
          {errorBox}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button variant="outline" onClick={status} disabled={busy}>
              <RefreshCw aria-hidden />
              Refresh account status
            </Button>
            <Button variant="ghost" onClick={logout} disabled={busy}>
              Sign out
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="grid gap-5">
          {mode === "register" && (
            <Field label="Full name" id="auth-name">
              <Input
                id="auth-name"
                name="name"
                autoComplete="name"
                required
                maxLength={140}
              />
            </Field>
          )}
          {["login", "register", "forgot-password"].includes(mode) && (
            <Field label="Email address" id="auth-email">
              <Input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                required
                maxLength={254}
                className={credentialClass}
              />
            </Field>
          )}
          {["verify", "reset-password"].includes(mode) && (
            <>
              <Field
                label="Verification code"
                id="auth-code"
                hint="Paste the code or type it in."
                error={mode === "verify" && error ? error : undefined}
              >
                <div className="relative h-16 overflow-clip [--box:min(44px,calc((100vw-118px)/6))] [--gap:6px] sm:[--box:56px] sm:[--gap:8px]">
                  <Input
                    id="auth-code"
                    name="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    minLength={6}
                    maxLength={6}
                    required
                    placeholder="000000"
                    className="peer absolute inset-y-0 left-0 z-10 h-16 w-[calc(var(--box)*7+var(--gap)*6)] rounded-none border-0 bg-transparent py-0 pr-0 pl-[calc((var(--box)-1ch)/2)] font-mono text-[26px] font-extrabold tracking-[calc(var(--box)+var(--gap)-1ch)] placeholder:text-transparent focus-visible:ring-0"
                  />
                  <div
                    aria-hidden
                    className={`flex gap-[var(--gap)] ${
                      mode === "verify" && error
                        ? "[&>span]:border-[#e5484d]"
                        : "peer-focus-visible:[&>span]:border-brand"
                    }`}
                  >
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <span
                        key={i}
                        className="h-16 w-[var(--box)] rounded-2xl border-2 border-input bg-card"
                      />
                    ))}
                  </div>
                </div>
              </Field>
              {timing && now > 0 && (
                <p className="text-xs text-muted-foreground">
                  {timing.expires > now
                    ? `Code request expires in ${Math.ceil((timing.expires - now) / 1000)} seconds.`
                    : "This code request has expired. Request another code."}
                </p>
              )}
            </>
          )}
          {["login", "register", "reset-password"].includes(mode) && (
            <div
              className={
                mode === "register"
                  ? "grid items-start gap-x-3 gap-y-5 sm:grid-cols-2"
                  : "grid gap-5"
              }
            >
              <Field
                label={mode === "reset-password" ? "New password" : "Password"}
                id="auth-password"
                hint={mode !== "login" ? PASSWORD_HINT : undefined}
              >
                <Input
                  id="auth-password"
                  name="password"
                  type="password"
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  required
                  minLength={mode === "login" ? 1 : PASSWORD_MIN}
                  maxLength={PASSWORD_MAX}
                  className={credentialClass}
                />
              </Field>
              {["register", "reset-password"].includes(mode) && (
                <Field
                  label="Confirm password"
                  id="auth-confirm"
                  error={mismatch ? error : undefined}
                >
                  <Input
                    id="auth-confirm"
                    name="confirm"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={PASSWORD_MIN}
                    maxLength={PASSWORD_MAX}
                    className={mismatch ? invalidInput : undefined}
                  />
                </Field>
              )}
            </div>
          )}
          {mode === "login" && (
            <Link
              href="/forgot-password"
              className="-mt-2 justify-self-end text-sm font-semibold text-primary hover:underline"
            >
              Forgot password?
            </Link>
          )}
          {mode !== "verify" && !mismatch && errorBox}
          <Button
            type="submit"
            size="lg"
            className={`min-h-[54px] w-full ${busy ? "disabled:opacity-80" : ""}`}
            disabled={busy || !!blocked}
          >
            {busy && <RefreshCw aria-hidden className="animate-spin" />}
            {busy
              ? mode === "login"
                ? "Signing in…"
                : "Please wait…"
              : mode === "login"
                ? "Sign in"
                : mode === "register"
                  ? "Request account"
                  : mode === "verify"
                    ? "Verify code"
                    : mode === "forgot-password"
                      ? "Request recovery code"
                      : "Reset password"}
          </Button>
          {["verify", "reset-password"].includes(mode) && (
            <div className="flex flex-wrap items-center justify-center gap-x-1.5 text-sm text-muted-foreground">
              <span>Didn’t get it?</span>
              <Button
                type="button"
                variant="link"
                className="px-0"
                disabled={busy || !!blocked || resendSeconds > 0}
                onClick={resend}
              >
                {resendSeconds > 0
                  ? `Resend available in ${resendSeconds}s`
                  : "Resend code"}
              </Button>
            </div>
          )}
        </form>
      )}
      {!!blocked && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          Please wait {Math.ceil((cooldown - now) / 1000)} seconds before trying
          again.
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mt-5 rounded-2xl bg-soft-green px-3.5 py-3 text-sm font-semibold text-brand-ink"
        >
          {notice}
        </p>
      )}
      <div className="mt-6 text-center text-sm text-muted-foreground">
        {mode === "login" ? (
          <>
            New to the workspace?{" "}
            <Link
              className="font-bold text-primary hover:underline"
              href="/register"
            >
              Request an account
            </Link>
          </>
        ) : (
          <Link
            className="inline-flex min-h-11 items-center gap-2 font-medium text-primary hover:underline"
            href="/login"
          >
            <ArrowLeft aria-hidden className="size-4" />
            Back to sign in
          </Link>
        )}
      </div>
      {development && mode === "login" && (
        <Link
          href="/dev/preview/overview"
          className="mt-5 block rounded-full border-[1.5px] border-dashed border-[#dde3e0] p-3 text-center text-xs font-semibold text-muted-foreground hover:bg-background"
        >
          Open synthetic interface preview (development only)
        </Link>
      )}
    </>
  );
}
