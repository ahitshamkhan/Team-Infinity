"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, LockKeyhole, LogOut } from "lucide-react";
import { api } from "@/lib/api";
import type { SelfView } from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, Badge, Field, IconBadge, Panel } from "./primitives";
export function AccountPanel({
  profile,
  preview,
}: {
  profile: SelfView;
  preview: boolean;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function change(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("new_password") !== f.get("confirm")) {
      setMessage("The new passwords do not match.");
      return;
    }
    await action("/auth/password/change", {
      current_password: f.get("current_password"),
      new_password: f.get("new_password"),
    });
  }
  async function action(path: string, body: unknown) {
    setMessage("");
    if (preview) {
      setMessage("Preview only. No password or session was changed.");
      return;
    }
    setBusy(true);
    try {
      await api(path, { method: "POST", body: JSON.stringify(body) });
      window.dispatchEvent(new Event("portal:unauthorized"));
      router.replace("/login");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(260px,360px)_minmax(0,1fr)]">
      <Panel
        title="Account information"
        description="Your identity and workspace access."
      >
        <div className="flex justify-center px-6 pb-4">
          <Avatar name={profile.name} size={104} />
        </div>
        <dl className="grid gap-4 px-6 pb-7 text-center">
          {Object.entries({
            Name: profile.name,
            Email: profile.email,
            Access: profile.role === "admin" ? "FYP Lead" : "Read only member",
            "Linked member": profile.member_id || "Not yet linked",
          }).map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs font-semibold text-muted-foreground">
                {label}
              </dt>
              <dd
                className={`mt-1 break-words ${label === "Name" ? "text-2xl font-extrabold" : "text-sm font-semibold"}`}
              >
                {label === "Access" ? (
                  <Badge tone="success">{value}</Badge>
                ) : (
                  value
                )}
              </dd>
            </div>
          ))}
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">
              Status
            </dt>
            <dd className="mt-1">
              <Badge tone="success">{profile.status}</Badge>
            </dd>
          </div>
        </dl>
      </Panel>
      <div className="grid min-w-0 gap-6">
        <Panel
          title="Change password"
          description="Use at least 12 characters. You will sign in again after changing it."
        >
          <form onSubmit={change} className="grid gap-5 px-6 pb-6">
            <IconBadge icon={LockKeyhole} />
            <Field label="Current password" id="current-password">
              <Input
                id="current-password"
                name="current_password"
                type="password"
                autoComplete="current-password"
                required
              />
            </Field>
            <Field label="New password" id="new-password">
              <Input
                id="new-password"
                name="new_password"
                type="password"
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                required
              />
            </Field>
            <Field label="Confirm new password" id="confirm-password">
              <Input
                id="confirm-password"
                name="confirm"
                type="password"
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                required
              />
            </Field>
            <Button type="submit" disabled={busy} className="justify-self-end">
              {busy ? "Submitting…" : "Update password"}
            </Button>
          </form>
        </Panel>
        {message && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl bg-soft-red p-4 text-sm font-semibold text-soft-red-ink"
          >
            <CircleAlert aria-hidden className="mt-px size-[18px] shrink-0" />
            <p className="min-w-0 break-words">{message}</p>
          </div>
        )}
        <section className="ti-card flex flex-wrap items-center gap-4 p-6">
          <IconBadge icon={LogOut} tone="red" />
          <div className="min-w-0 flex-[1_1_220px]">
            <h2 className="text-[17px] font-extrabold">Session security</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Sign out on every device. Your next sign in will require the
              applicable verification steps.
            </p>
          </div>
          <Button
            variant="outline"
            className="border-destructive text-destructive hover:bg-soft-red"
            disabled={busy}
            onClick={() => action("/auth/logout-all", {})}
          >
            Sign out of all sessions
          </Button>
        </section>
      </div>
    </div>
  );
}
