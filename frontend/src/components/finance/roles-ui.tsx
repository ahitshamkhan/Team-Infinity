"use client";
import Link from "next/link";
import { useState } from "react";
import { Layers3, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import type {
  ManagedGroupView,
  PersonRef,
  RoleGroupView,
  RolesView,
} from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { ConfirmDialog } from "./confirm-dialog";
import {
  Avatar,
  Badge,
  EmptyState,
  Field,
  IconBadge,
  Panel,
} from "./primitives";
import { TeamLead } from "./roster-tables";

const scope = { 2: "Groups 1-5", 3: "Groups 6-10" } as const;
const PREVIEW = "Preview only. No role was changed.";
type Option = PersonRef & { label: string };

/** Member picker with its own Save button; saving always asks first. */
function RolePicker({
  id,
  label,
  emptyLabel,
  current,
  options,
  onSave,
}: {
  id: string;
  label: string;
  emptyLabel: string;
  current: PersonRef | null;
  options: Option[];
  onSave: (next: PersonRef | null) => void;
}) {
  const [value, setValue] = useState(current?.id ?? "");
  // The current holder stays selectable even when they could not be picked again.
  const all =
    current && !options.some((o) => o.id === current.id)
      ? [{ ...current, label: current.name }, ...options]
      : options;
  return (
    <Field label={label} id={id}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-[1_1_200px]">
          <Select
            id={id}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          >
            <option value="">{emptyLabel}</option>
            {all.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </Select>
        </div>
        <Button
          type="button"
          variant="outline"
          aria-label={`Save ${label}`}
          disabled={value === (current?.id ?? "")}
          onClick={() => onSave(all.find((o) => o.id === value) ?? null)}
        >
          Save
        </Button>
      </div>
    </Field>
  );
}

type Change =
  | {
      kind: "group-admin";
      slot: 2 | 3;
      current: PersonRef | null;
      next: PersonRef | null;
    }
  | { kind: "team-lead"; group: RoleGroupView; next: PersonRef | null };

export function RolesPanel({
  roles,
  preview,
  onSaved,
}: {
  roles: RolesView;
  preview: boolean;
  onSaved: (message?: string) => void;
}) {
  const [change, setChange] = useState<Change | null>(null);
  const candidates = roles.groups
    .flatMap((g) =>
      g.eligible_members
        .filter((m) => m.can_be_group_admin)
        .map((m) => ({ ...m, label: `${m.name} · ${g.code}` })),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="grid gap-7">
      <div className="grid gap-5 lg:grid-cols-2">
        {roles.group_admins.map(({ slot, holder }) => (
          <section
            key={slot}
            aria-label={`${scope[slot]} admin`}
            className="ti-card grid min-w-0 content-start gap-5 p-6"
          >
            <div className="flex items-center gap-4">
              <IconBadge icon={ShieldCheck} tone="blue" />
              <div className="min-w-0">
                <h2 className="text-xl font-extrabold tracking-tight">
                  {scope[slot]} admin
                </h2>
                <p className="mt-0.5 text-sm font-semibold break-words text-muted-foreground">
                  {holder?.name ?? "Not set"}
                </p>
              </div>
            </div>
            <RolePicker
              key={holder?.id ?? "none"}
              id={`group-admin-${slot}`}
              label={`Member for ${scope[slot]}`}
              emptyLabel="No group admin"
              current={holder}
              options={candidates}
              onSave={(next) =>
                setChange({ kind: "group-admin", slot, current: holder, next })
              }
            />
          </section>
        ))}
      </div>
      <Panel
        title="Team leads"
        description="Each lead must belong to the group and have an approved account."
      >
        <ul aria-label="Team leads">
          {roles.groups.map((g) => (
            <li
              key={g.id}
              className="grid items-center gap-4 border-t border-line px-6 py-5 md:grid-cols-2"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-extrabold break-words">
                    {g.name}
                  </span>
                  <Badge>{g.code}</Badge>
                </div>
                <TeamLead lead={g.team_lead} />
              </div>
              <RolePicker
                key={`${g.version}:${g.team_lead?.id ?? ""}`}
                id={`team-lead-${g.id}`}
                label={`Team lead for ${g.code}`}
                emptyLabel="No team lead"
                current={g.team_lead}
                options={g.eligible_members.map((m) => ({
                  ...m,
                  label: m.name,
                }))}
                onSave={(next) =>
                  setChange({ kind: "team-lead", group: g, next })
                }
              />
            </li>
          ))}
        </ul>
      </Panel>
      {change?.kind === "group-admin" && (
        <ConfirmDialog
          title={
            change.next
              ? `Make ${change.next.name} the ${scope[change.slot]} admin?`
              : `Remove ${change.current?.name}?`
          }
          message={
            change.next
              ? "They must sign in again with an email code."
              : "They lose the group admin role and must sign in again."
          }
          confirmLabel={change.next ? "Make group admin" : "Remove role"}
          destructive={!change.next}
          preview={preview && PREVIEW}
          onConfirm={() =>
            api(`/admin/roles/group-admins/${change.slot}`, {
              method: "PUT",
              body: JSON.stringify({
                member_id: change.next?.id ?? null,
                expected_member_id: change.current?.id ?? null,
              }),
            })
          }
          onDone={() => onSaved("Group admin updated.")}
          onClose={() => setChange(null)}
        >
          {change.next && change.current && (
            <p className="text-sm text-muted-foreground">
              {change.current.name} loses the role and is signed out.
            </p>
          )}
        </ConfirmDialog>
      )}
      {change?.kind === "team-lead" && (
        <ConfirmDialog
          title={
            change.next
              ? `Make ${change.next.name} the team lead?`
              : `Remove ${change.group.team_lead?.name}?`
          }
          message={
            change.next
              ? `Everyone will see them as the team lead of ${change.group.name}.`
              : `${change.group.name} will have no team lead.`
          }
          confirmLabel={change.next ? "Make team lead" : "Remove role"}
          destructive={!change.next}
          preview={preview && PREVIEW}
          onConfirm={() =>
            api(`/admin/roles/team-leads/${change.group.id}`, {
              method: "PUT",
              body: JSON.stringify({
                member_id: change.next?.id ?? null,
                expected_version: change.group.version,
              }),
            })
          }
          onDone={() => onSaved("Team lead updated.")}
          onClose={() => setChange(null)}
        />
      )}
    </div>
  );
}

/** /managed-groups: the groups the server says this admin looks after. */
export function ManagedGroupsScreen({
  groups,
  href,
}: {
  groups: ManagedGroupView[];
  href: (path: string) => string;
}) {
  if (!groups.length)
    return (
      <div className="ti-card">
        <EmptyState
          icon={Layers3}
          title="No groups yet"
          description="Groups assigned to you will appear here."
        />
      </div>
    );
  return (
    <ul
      aria-label="Groups I manage"
      className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-3"
    >
      {groups.map((g) => (
        <li key={g.id} className="ti-card min-w-0 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href={href(`/groups/${g.id}`)}
              className="min-w-0 text-[19px] font-extrabold break-words hover:underline"
            >
              {g.name}
            </Link>
            <Badge>{g.code}</Badge>
          </div>
          <TeamLead lead={g.team_lead} />
          {g.members.length ? (
            <ul aria-label={`Members of ${g.name}`} className="mt-4 grid gap-3">
              {g.members.map((m) => (
                <li key={m.id} className="flex items-center gap-3">
                  <Avatar name={m.name} size={36} />
                  <span className="min-w-0 flex-1 text-sm font-bold break-words">
                    {m.name}
                  </span>
                  <Badge tone={m.has_account ? "success" : "neutral"}>
                    {m.has_account ? "Has account" : "No account"}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-muted-foreground">
              No members in this group.
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
