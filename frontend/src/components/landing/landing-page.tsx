"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Boxes,
  Check,
  CheckCheck,
  Flag,
  Leaf,
  Lock,
  Mail,
  Menu,
  Ruler,
  ShieldCheck,
  Users,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { CREDITS } from "@/config/credits";
import { api } from "@/lib/api";
import type { SelfView } from "@/lib/contracts";
import { ROADMAP, type MilestoneStatus } from "@/config/roadmap";
import { LogoMark } from "@/components/finance/logo-mark";
import { IconBadge, type Tone } from "@/components/finance/primitives";
import { CarIllustration, ChassisIllustration } from "./illustrations";

const INSTAGRAM = "https://instagram.com/infinity.buic";
const SECTIONS = [
  ["About", "about"],
  ["Roadmap", "roadmap"],
  ["How it works", "how"],
] as const;

function InstagramIcon({ className = "size-[18px]" }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

function Lockup({ light = true }: { light?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      <LogoMark size={44} />
      <span
        className={`text-xl font-extrabold tracking-[-0.02em] ${light ? "text-white" : "text-foreground"}`}
      >
        Team Infinity
      </span>
    </span>
  );
}

const pillBtn =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-bold whitespace-nowrap transition-colors";

function SectionHead({
  eyebrow,
  title,
  sub,
  id,
}: {
  eyebrow: string;
  title: string;
  sub?: string;
  id: string;
}) {
  return (
    <div className="max-w-[680px]">
      <p className="text-xs font-bold tracking-[0.18em] text-primary uppercase">
        {eyebrow}
      </p>
      <h2
        id={id}
        className="mt-3 text-[clamp(30px,3.4vw,42px)] leading-[1.12] font-extrabold tracking-[-0.025em]"
      >
        {title}
      </h2>
      {sub && (
        <p className="mt-3 text-base leading-[1.7] font-medium text-muted-foreground">
          {sub}
        </p>
      )}
    </div>
  );
}

const STATUS: Record<
  MilestoneStatus,
  {
    chip: string;
    chipCls: string;
    dotCls: string;
    cardCls: string;
    titleCls: string;
    textCls: string;
    bullet: string;
    line: string;
  }
> = {
  done: {
    chip: "Done",
    chipCls: "bg-soft-green text-brand-ink",
    dotCls: "bg-brand text-white border-brand",
    cardCls: "bg-card border-transparent shadow-card",
    titleCls: "text-foreground",
    textCls: "text-muted-foreground",
    bullet: "bg-brand",
    line: "bg-brand",
  },
  now: {
    chip: "Now",
    chipCls: "bg-primary text-white",
    dotCls: "bg-white text-primary border-brand ti-pulse",
    cardCls: "bg-card border-brand shadow-[0_14px_36px_rgba(12,127,69,0.18)]",
    titleCls: "text-foreground",
    textCls: "text-foreground",
    bullet: "bg-brand",
    line: "bg-[#dde3e0]",
  },
  next: {
    chip: "Next",
    chipCls: "bg-soft-blue text-soft-blue-ink",
    dotCls: "bg-white text-muted-foreground border-[#dde3e0]",
    cardCls: "bg-card border-transparent shadow-card",
    titleCls: "text-foreground",
    textCls: "text-muted-foreground",
    bullet: "bg-[#a3aba7]",
    line: "bg-[#dde3e0]",
  },
  upcoming: {
    chip: "Upcoming",
    chipCls: "bg-soft-grey text-muted-foreground",
    dotCls: "bg-soft-grey text-muted-foreground border-[#dde3e0]",
    cardCls: "bg-[#f9fbfa] border-[#edf0ee]",
    titleCls: "text-muted-foreground",
    textCls: "text-muted-foreground",
    bullet: "bg-[#a3aba7]",
    line: "bg-[#dde3e0]",
  },
  goal: {
    chip: "The goal",
    chipCls: "bg-soft-orange text-soft-orange-ink",
    dotCls: "bg-foreground text-white border-foreground",
    cardCls: "bg-card border-[#f5b36b] shadow-card",
    titleCls: "text-foreground",
    textCls: "text-muted-foreground",
    bullet: "bg-[#f08a24]",
    line: "bg-[#dde3e0]",
  },
};

function Stat({
  icon,
  tone,
  num,
  label,
  sub,
}: {
  icon: LucideIcon;
  tone: Tone;
  num: string;
  label: string;
  sub: string;
}) {
  return (
    <li className="ti-card ti-card-hover flex flex-col gap-5 p-[26px]">
      <IconBadge icon={icon} tone={tone} />
      <div>
        <p className="text-5xl leading-none font-extrabold tracking-[-0.025em]">
          {num}
        </p>
        <p className="mt-2.5 text-base font-extrabold">{label}</p>
        <p className="mt-1 text-sm font-medium text-muted-foreground">{sub}</p>
      </div>
    </li>
  );
}

export function LandingPage() {
  const router = useRouter();
  const [menu, setMenu] = useState(false);

  // Approved, fully signed-in users go straight to their overview.
  useEffect(() => {
    const abort = new AbortController();
    api<SelfView>("/auth/me", { signal: abort.signal })
      .then((me) => {
        if (
          me.status === "approved" &&
          me.session_kind === "full" &&
          me.member_id
        )
          router.replace("/overview");
      })
      .catch(() => {});
    return () => abort.abort();
  }, [router]);

  const done = ROADMAP.filter((m) => m.status === "done").length;
  const now = ROADMAP.find((m) => m.status === "now");
  const next = ROADMAP.find((m) => m.status === "next");
  const goal = ROADMAP.find((m) => m.status === "goal");
  const pct = Math.round(((done + (now ? 0.5 : 0)) / ROADMAP.length) * 100);

  return (
    <div
      id="top"
      className="relative min-h-dvh bg-background font-sans text-foreground"
    >
      <a
        href="#main"
        className="sr-only z-[60] rounded-full bg-card px-4 py-3 font-bold focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      {/* Hero */}
      <section
        aria-labelledby="hero-h"
        className="relative overflow-hidden rounded-b-[40px] bg-primary text-white [&_:focus-visible]:outline-white"
      >
        <span
          aria-hidden
          className="absolute top-[130px] -right-[180px] size-[560px] rounded-full bg-brand opacity-50"
        />
        <span
          aria-hidden
          className="absolute right-[30%] -bottom-[200px] size-[300px] rounded-full bg-brand opacity-35"
        />
        <header className="relative z-[2] mx-auto flex h-[88px] max-w-[1200px] items-center gap-4 px-5 md:px-8">
          <a href="#top" aria-label="Team Infinity home">
            <Lockup />
          </a>
          <nav aria-label="Sections" className="ml-7 hidden gap-1 md:flex">
            {SECTIONS.map(([label, id]) => (
              <a
                key={id}
                href={`#${id}`}
                className="rounded-full px-3.5 py-2.5 text-[15px] font-bold hover:bg-primary-hover"
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="ml-auto hidden items-center gap-2 md:flex">
            <Link href="/login" className={`${pillBtn} hover:bg-primary-hover`}>
              Sign in
            </Link>
            <Link
              href="/register"
              className={`${pillBtn} bg-white text-primary hover:bg-soft-green`}
            >
              Request an account
            </Link>
          </div>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={menu}
            aria-label="Open menu"
            onClick={() => setMenu(true)}
            className="ml-auto flex size-[46px] items-center justify-center rounded-full bg-primary-hover md:hidden"
          >
            <Menu aria-hidden className="size-5" />
          </button>
        </header>
        <div className="relative mx-auto grid max-w-[1200px] items-center gap-14 px-5 pt-10 pb-24 md:px-8 lg:grid-cols-[1.05fr_0.95fr]">
          <div>
            <p className="text-xs font-bold tracking-[0.18em] text-[#e7f7ee] uppercase">
              Team Infinity · Bahria University Islamabad
            </p>
            <h1
              id="hero-h"
              className="mt-5 text-[clamp(40px,5.2vw,68px)] leading-[1.05] font-extrabold tracking-[-0.025em]"
            >
              Every contribution.
              <br />
              One collective.
            </h1>
            <p className="mt-[22px] max-w-[540px] text-lg leading-[1.7] font-medium text-[#e7f7ee]">
              The private finance workspace of Team Infinity — building a
              battery-electric three-wheeler for Shell Eco-marathon 2027. Built
              to go further.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/login"
                className={`${pillBtn} min-h-[54px] bg-white px-[26px] text-base font-extrabold text-primary hover:bg-soft-green max-sm:w-full`}
              >
                Sign in
                <ArrowRight aria-hidden className="size-[18px]" />
              </Link>
              <Link
                href="/register"
                className={`${pillBtn} min-h-[54px] border-[1.5px] border-white px-[26px] text-base font-extrabold hover:bg-primary-hover max-sm:w-full`}
              >
                Request an account
              </Link>
            </div>
            <ul aria-label="Key facts" className="mt-8 flex flex-wrap gap-2.5">
              {(
                [
                  [Flag, "Shell Eco-marathon 2027"],
                  [Leaf, "Battery-electric"],
                  [Lock, "Private to the team"],
                ] as const
              ).map(([Icon, text]) => (
                <li
                  key={text}
                  className="flex h-[38px] items-center gap-2 rounded-full bg-primary-hover pr-3.5 pl-1.5 text-sm font-bold"
                >
                  <span className="flex size-7 items-center justify-center rounded-full bg-white text-primary">
                    <Icon
                      aria-hidden
                      className="size-[15px]"
                      strokeWidth={2.2}
                    />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative">
            <div className="mb-4 flex justify-center">
              <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1.5 text-[13px] font-bold text-white">
                <Zap aria-hidden className="size-3.5" />
                Developed by {CREDITS.developer}
              </span>
            </div>
            <CarIllustration />
            <p className="relative mt-2 text-center text-xs font-bold tracking-[0.18em] text-[#e7f7ee]">
              3 WHEELS · ZERO EMISSIONS
            </p>
          </div>
        </div>
      </section>

      <main id="main">
        {/* About */}
        <section
          id="about"
          aria-labelledby="about-h"
          className="mx-auto max-w-[1200px] px-5 pt-24 md:px-8"
        >
          <SectionHead
            id="about-h"
            eyebrow="About the team"
            title="One team. One car."
            sub="Team Infinity is a group of engineering students at Bahria University Islamabad, building a battery-electric car for Shell Eco-marathon 2027."
          />
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              icon={Users}
              tone="green"
              num="26"
              label="Engineers"
              sub="Students on the team"
            />
            <Stat
              icon={Boxes}
              tone="blue"
              num="10"
              label="Subsystem teams"
              sub="Each owns one part of the car"
            />
            <Stat
              icon={Flag}
              tone="orange"
              num="2"
              label="Project leads"
              sub="Run the build plan"
            />
            <Stat
              icon={Leaf}
              tone="green"
              num="1"
              label="Car"
              sub="3 wheels, zero emissions"
            />
          </ul>
          <div
            role="group"
            aria-label="Car dimensions"
            className="ti-card mt-4 flex flex-wrap items-center gap-x-8 gap-y-3 px-6 py-[18px] text-[15px]"
          >
            <span className="flex items-center gap-2.5 font-extrabold">
              <IconBadge icon={Ruler} tone="green" size={36} />
              Car dimensions
            </span>
            {[
              ["Length", "2.80 m"],
              ["Width", "0.98 m"],
              ["Height", "0.90 m"],
            ].map(([k, v]) => (
              <span key={k} className="flex items-baseline gap-2">
                <span className="text-[13px] font-semibold text-muted-foreground">
                  {k}
                </span>
                <strong className="text-[17px] font-extrabold">{v}</strong>
              </span>
            ))}
          </div>
        </section>

        {/* Roadmap */}
        <section
          id="roadmap"
          aria-labelledby="rm-h"
          className="mx-auto max-w-[1200px] px-5 pt-24 md:px-8"
        >
          <SectionHead
            id="rm-h"
            eyebrow="Roadmap"
            title="The road to 2027"
            sub="Eight stages from the start line to race day. Ticks are finished, the green ring is where we are now."
          />
          <div
            role="status"
            className="ti-card mt-8 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] items-center gap-x-7 gap-y-[18px] px-6 py-5"
          >
            <div>
              <p className="text-[13px] font-bold text-muted-foreground">
                Progress
              </p>
              <p className="mt-1 text-xl font-extrabold">
                {done} of {ROADMAP.length} stages done
              </p>
              <div
                aria-hidden
                className="mt-2.5 h-2 overflow-hidden rounded-full bg-[#edf0ee]"
              >
                <span
                  className="block h-full rounded-full bg-brand"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span
                aria-hidden
                className="ti-pulse size-3.5 shrink-0 rounded-full bg-brand"
              />
              <div>
                <p className="text-[13px] font-bold text-muted-foreground">
                  Now
                </p>
                <p className="mt-0.5 text-base font-extrabold">
                  {now ? `${now.title} · ${now.when}` : "—"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <IconBadge icon={ArrowRight} tone="grey" size={36} />
              <div>
                <p className="text-[13px] font-bold text-muted-foreground">
                  Next
                </p>
                <p className="mt-0.5 text-base font-extrabold">
                  {next ? `${next.title} · ${next.when}` : "—"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <IconBadge icon={Flag} tone="orange" size={36} />
              <div>
                <p className="text-[13px] font-bold text-muted-foreground">
                  The goal
                </p>
                <p className="mt-0.5 text-base font-extrabold">
                  {goal ? `${goal.title} · ${goal.when}` : "—"}
                </p>
              </div>
            </div>
          </div>
          <ol
            aria-label="Project milestones"
            className="mt-10 grid grid-cols-1 pt-1 pb-2 md:grid-cols-[repeat(8,minmax(200px,1fr))] md:overflow-x-auto"
          >
            {ROADMAP.map((m, i) => {
              const st = STATUS[m.status];
              const last = i === ROADMAP.length - 1;
              return (
                <li
                  key={m.title}
                  className="relative grid grid-cols-[40px_1fr] gap-4 pb-7 md:block md:px-2.5 md:pb-0"
                >
                  {!last && (
                    <span
                      aria-hidden
                      className={`absolute top-10 bottom-0 left-[19px] w-0.5 md:top-[19px] md:right-[-50%] md:bottom-auto md:left-1/2 md:h-0.5 md:w-auto ${st.line}`}
                    />
                  )}
                  <div className="flex md:justify-center">
                    <span
                      aria-hidden
                      className={`relative z-[1] flex size-10 items-center justify-center rounded-full border-2 text-[13px] font-extrabold ${st.dotCls}`}
                    >
                      {m.status === "done" ? (
                        <Check className="size-4" strokeWidth={3} />
                      ) : m.status === "goal" ? (
                        "★"
                      ) : (
                        m.no || "•"
                      )}
                    </span>
                  </div>
                  <div
                    className={`rounded-[20px] border-2 p-[18px] md:mt-[18px] md:h-[calc(100%-58px)] ${st.cardCls}`}
                  >
                    <p className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-muted-foreground">
                        {m.when}
                      </span>
                      <span
                        className={`inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-extrabold whitespace-nowrap ${st.chipCls}`}
                      >
                        {st.chip}
                      </span>
                    </p>
                    <h3
                      className={`mt-2.5 text-[17px] font-extrabold ${st.titleCls}`}
                    >
                      {m.no && (
                        <span className="font-bold text-muted-foreground">
                          {m.no}{" "}
                        </span>
                      )}
                      {m.title}
                    </h3>
                    <ul className="mt-2.5 grid gap-1.5">
                      {m.items.map((t) => (
                        <li
                          key={t}
                          className={`flex gap-2 text-[13px] leading-normal font-medium ${st.textCls}`}
                        >
                          <span
                            aria-hidden
                            className={`mt-[7px] size-1.5 shrink-0 rounded-full ${st.bullet}`}
                          />
                          {t}
                        </li>
                      ))}
                    </ul>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Latest update */}
        <section
          aria-labelledby="up-h"
          className="mx-auto max-w-[1200px] px-5 pt-24 md:px-8"
        >
          <article className="ti-card grid items-center gap-10 p-6 sm:p-10 lg:grid-cols-[1.1fr_0.9fr]">
            <div>
              <span className="inline-flex h-[30px] items-center gap-2 rounded-full bg-soft-green px-3 text-xs font-extrabold tracking-[0.08em] text-brand-ink uppercase">
                <Check aria-hidden className="size-3.5" />
                Latest update
              </span>
              <h2
                id="up-h"
                className="mt-4 text-[clamp(30px,3.4vw,42px)] leading-[1.1] font-extrabold tracking-[-0.025em]"
              >
                Prototype 01 is real.
              </h2>
              <p className="mt-3.5 text-[17px] leading-[1.7] font-medium text-muted-foreground">
                Our first hand-built chassis, a proof of concept. The real frame
                is next.
              </p>
              <a
                href={INSTAGRAM}
                className={`${pillBtn} mt-6 min-h-[50px] border-[1.5px] border-[#dde3e0] bg-card text-foreground hover:bg-[#eef3f0]`}
              >
                <InstagramIcon className="size-[18px] text-primary" />
                Follow the build on Instagram → @infinity.buic
              </a>
            </div>
            <div className="rounded-[20px] bg-background p-7">
              <ChassisIllustration />
            </div>
          </article>
        </section>

        {/* How it works */}
        <section
          id="how"
          aria-labelledby="how-h"
          className="mx-auto max-w-[1200px] px-5 pt-24 md:px-8"
        >
          <SectionHead
            id="how-h"
            eyebrow="How the portal works"
            title="Three steps to clear records."
          />
          <ol className="mt-10 grid gap-4 lg:grid-cols-3">
            {(
              [
                [
                  Mail,
                  "blue",
                  "Request an account and verify your email",
                  "You’ll get a 6-digit code at your email.",
                ],
                [
                  ShieldCheck,
                  "orange",
                  "An administrator approves you and links your member record",
                  "Only approved team members get in.",
                ],
                [
                  BookOpen,
                  "green",
                  "See every deposit, expense and the shared balance, transparently",
                  "Read-only for members. Nothing hidden.",
                ],
              ] as const
            ).map(([icon, tone, title, sub], i) => (
              <li
                key={title}
                className="ti-card ti-card-hover flex flex-col gap-[18px] p-[26px]"
              >
                <div className="flex items-center justify-between">
                  <IconBadge icon={icon} tone={tone} />
                  <span className="inline-flex h-8 items-center rounded-full bg-primary px-3.5 text-[13px] font-extrabold text-white">
                    Step {i + 1}
                  </span>
                </div>
                <div>
                  <p className="text-[17px] leading-[1.45] font-extrabold">
                    {title}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed font-medium text-muted-foreground">
                    {sub}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <div className="ti-card mt-5 p-[26px]">
            <p className="mb-4 text-base font-extrabold">
              What you can count on
            </p>
            <ul className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-x-7 gap-y-3.5">
              {[
                "One shared collective fund",
                "Read-only transparency for members",
                "Verified administrator access (email code)",
                "Every correction is recorded, never deleted",
              ].map((t) => (
                <li
                  key={t}
                  className="flex items-center gap-3 text-[15px] font-semibold"
                >
                  <IconBadge icon={CheckCheck} tone="green" size={34} />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Privacy */}
        <section
          aria-label="Privacy"
          className="mx-auto max-w-[1200px] px-5 pt-16 pb-24 md:px-8"
        >
          <p className="ti-card mx-auto flex max-w-[600px] flex-wrap items-center justify-center gap-2.5 rounded-full px-[22px] py-4 text-center text-[15px] font-semibold text-muted-foreground">
            <Lock aria-hidden className="size-[17px] text-primary" />
            Financial records are private.{" "}
            <Link
              href="/login"
              className="font-extrabold text-primary hover:underline"
            >
              Sign in
            </Link>{" "}
            to view them.
          </p>
        </section>
      </main>

      <footer className="rounded-t-[40px] bg-foreground text-white [&_:focus-visible]:outline-white">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-6 px-5 py-11 md:px-8">
          <div className="flex flex-col gap-3.5">
            <Lockup />
            <p className="text-sm font-semibold text-[#b8c2bd]">
              Team Infinity · Bahria University Islamabad
            </p>
          </div>
          <div className="flex flex-col items-start gap-2.5">
            <a
              href={INSTAGRAM}
              className="inline-flex min-h-11 items-center gap-2 text-[15px] font-bold text-white"
            >
              <InstagramIcon />
              @infinity.buic
            </a>
            <p className="text-[13px] font-semibold text-[#b8c2bd]">
              Team Infinity Finance Portal · PKR · Asia/Karachi
            </p>
          </div>
        </div>
        <div className="mx-auto max-w-[1200px] px-5 pb-11 md:px-8">
          <p className="mt-6 text-center text-[13px] text-white/60 md:text-left">
            © {CREDITS.year} {CREDITS.owner}. All rights reserved. Designed
            &amp; developed by {CREDITS.developer}.
          </p>
        </div>
      </footer>

      {menu && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          className="fixed inset-0 z-50 overflow-y-auto bg-primary p-5 text-white md:hidden"
        >
          <div className="flex items-center justify-between">
            <Lockup />
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setMenu(false)}
              className="flex size-[46px] items-center justify-center rounded-full bg-primary-hover"
            >
              <X aria-hidden className="size-5" />
            </button>
          </div>
          <nav aria-label="Sections" className="mt-8 flex flex-col">
            {SECTIONS.map(([label, id]) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={() => setMenu(false)}
                className="border-b border-[#3e9c6c] py-[18px] text-[22px] font-extrabold"
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="mt-7 flex flex-col gap-2.5">
            <Link
              href="/login"
              className={`${pillBtn} min-h-[52px] bg-white text-primary`}
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className={`${pillBtn} min-h-[52px] border-[1.5px] border-white`}
            >
              Request an account
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
