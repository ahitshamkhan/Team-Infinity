"use client";
import { useState, type FormEvent } from "react";
import {
  Ban,
  CircleAlert,
  LoaderCircle,
  Pencil,
  RotateCcw,
  UserCheck,
  UserMinus,
  UserX,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { api } from "@/lib/api";
import type {
  WorkspaceData,
  MemberView,
  GroupView,
  RegistrationView,
} from "@/lib/contracts";
import { Field, IconBadge, type Tone } from "./primitives";
export type AdminAction =
  | {
      kind: "approve" | "reject" | "suspend" | "restore";
      record: RegistrationView;
    }
  | { kind: "member" | "remove"; record: MemberView }
  | { kind: "group"; record: GroupView };
export function AdminActionDialog({
  action,
  data,
  preview,
  onClose,
  onSaved,
}: {
  action: AdminAction;
  data: WorkspaceData;
  preview: boolean;
  onClose: () => void;
  onSaved: (message?: string) => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // "new" creates a roster member from the applicant; otherwise an existing member id.
  const [linkTo, setLinkTo] = useState(data.available.length ? "" : "new");
  const titles = {
    approve: "Approve registration",
    reject: "Reject registration",
    suspend: "Suspend account",
    restore: "Restore account",
    member: "Edit member",
    remove: "Remove member",
    group: "Edit group",
  };
  const badges = {
    approve: { icon: UserCheck, tone: "green" },
    reject: { icon: UserX, tone: "red" },
    suspend: { icon: Ban, tone: "red" },
    restore: { icon: RotateCcw, tone: "green" },
    member: { icon: Pencil, tone: "blue" },
    remove: { icon: UserMinus, tone: "red" },
    group: { icon: Pencil, tone: "blue" },
  } satisfies Record<AdminAction["kind"], { icon: unknown; tone: Tone }>;
  const badge = badges[action.kind];
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const f = new FormData(e.currentTarget);
    const value = (k: string) => String(f.get(k) || "").trim();
    if (preview) {
      const group = data.groups.find((g) => g.id === value("group_id"));
      const member = data.available.find((m) => m.id === linkTo);
      const simulated =
        action.kind !== "approve"
          ? ""
          : linkTo === "new" && group
            ? ` A new member "${action.record.name}" would be created in ${group.code} · ${group.name}.`
            : member
              ? ` The applicant would be linked to ${member.name}.`
              : "";
      setError(
        `Preview only.${simulated} No account or roster record was changed.`,
      );
      return;
    }
    setBusy(true);
    let path = "";
    let body: Record<string, unknown> = {
      expected_version: action.record.version,
    };
    let method = "POST";
    if (action.kind === "member") {
      path = `/admin/members/${action.record.id}`;
      method = "PATCH";
      body = { ...body, name: value("name"), group_id: value("group_id") };
    } else if (action.kind === "remove") {
      path = `/admin/members/${action.record.id}/remove`;
      body = { ...body, reason: value("reason") };
    } else if (action.kind === "group") {
      path = `/admin/groups/${action.record.id}`;
      method = "PATCH";
      body = { ...body, name: value("name") };
    } else {
      path =
        action.kind === "approve" || action.kind === "reject"
          ? `/admin/registrations/${action.record.id}/${action.kind}`
          : `/admin/users/${action.record.id}/${action.kind}`;
      body = {
        ...body,
        ...(action.kind === "approve"
          ? linkTo === "new"
            ? { group_id: value("group_id") }
            : { member_id: linkTo }
          : { reason: value("reason") }),
      };
    }
    try {
      await api(path, { method, body: JSON.stringify(body) });
      onSaved(
        action.kind === "remove"
          ? "Removed. They can request an account again."
          : undefined,
      );
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={
        action.kind === "remove"
          ? `Remove ${action.record.name}?`
          : titles[action.kind]
      }
      description={action.kind === "remove" ? undefined : action.record.name}
    >
      <form onSubmit={submit} className="grid gap-5">
        <IconBadge icon={badge.icon} tone={badge.tone} />
        {action.kind === "approve" ? (
          <>
            <p className="text-sm leading-6 text-muted-foreground">
              Link this verified applicant to an available roster member, or
              create a new member for them. This grants member access only,
              never administrator privileges.
            </p>
            <Field label="Roster member" id="approval-member">
              <Select
                id="approval-member"
                name="member_id"
                required
                value={linkTo}
                onChange={(e) => setLinkTo(e.target.value)}
              >
                {data.available.length > 0 && (
                  <option value="" disabled hidden>
                    Select a member
                  </option>
                )}
                <option value="new">Create new member</option>
                {data.available.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </Field>
            {linkTo === "new" && (
              <>
                <Field label="Technical group" id="approval-group">
                  <Select
                    id="approval-group"
                    name="group_id"
                    required
                    defaultValue=""
                  >
                    <option value="">Select a group</option>
                    {data.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.code} · {g.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <p className="text-sm text-muted-foreground">
                  Member name:{" "}
                  <span className="font-bold text-foreground">
                    {action.record.name}
                  </span>
                </p>
              </>
            )}
          </>
        ) : action.kind === "remove" ? (
          <>
            <p className="text-sm leading-6 text-muted-foreground">
              They will be signed out and must request an account again. Past
              payments stay in the ledger.
            </p>
            <Field label="Reason" id="remove-reason">
              <Textarea
                id="remove-reason"
                name="reason"
                minLength={5}
                maxLength={500}
                required
              />
            </Field>
          </>
        ) : action.kind === "member" || action.kind === "group" ? (
          <>
            <Field label="Name" id="edit-name">
              <Input
                id="edit-name"
                name="name"
                required
                maxLength={140}
                defaultValue={action.record.name}
              />
            </Field>
            {action.kind === "member" && (
              <>
                <Field label="Current group" id="edit-group">
                  <Select
                    id="edit-group"
                    name="group_id"
                    defaultValue={action.record.current_group.id}
                  >
                    {data.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.code} · {g.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <p className="text-sm text-muted-foreground">
                  Changing this assignment does not rewrite historical
                  transaction attribution.
                </p>
              </>
            )}
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {action.kind === "suspend"
                ? "Suspension revokes active sessions. Administrator suspension policies must be enforced by the secure service."
                : action.kind === "restore"
                  ? "Restore the previous account status. This does not automatically approve an applicant."
                  : "This registration will not receive access to financial records."}
            </p>
            <Field label="Reason" id="action-reason">
              <Textarea
                id="action-reason"
                name="reason"
                minLength={5}
                maxLength={500}
                required
              />
            </Field>
          </>
        )}
        {error && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-2xl bg-soft-red p-3.5 text-sm font-semibold text-soft-red-ink"
          >
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        )}
        <div className="flex justify-end gap-3">
          {action.kind === "remove" && (
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
          )}
          <Button
            type="submit"
            variant={badge.tone === "red" ? "destructive" : "default"}
            disabled={busy}
          >
            {busy && <LoaderCircle aria-hidden className="animate-spin" />}
            {busy ? "Submitting…" : titles[action.kind]}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
