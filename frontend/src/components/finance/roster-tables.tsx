"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight, Layers3, Search } from "lucide-react";
import type { GroupView, MemberView, PersonRef } from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import {
  Avatar,
  Badge,
  EmptyState,
  IconBadge,
  MoneyText,
  type Tone,
} from "./primitives";

const TH =
  "h-12 content-center text-[12px] font-extrabold tracking-[0.04em] whitespace-nowrap text-faint uppercase";

export function MemberTable({
  members,
  href,
  onEdit,
  onRemove,
  showAccount = false,
}: {
  members: MemberView[];
  href: (path: string) => string;
  onEdit?: (m: MemberView) => void;
  onRemove?: (m: MemberView) => void;
  /** Admin view: flag members that have no linked account. */
  showAccount?: boolean;
}) {
  if (!members.length)
    return (
      <EmptyState
        icon={Search}
        title="No members found"
        description="Try a first name or another group."
      />
    );
  const row =
    "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_11rem_9rem] md:px-[22px]";
  return (
    <table className="block w-full text-left text-sm">
      <caption className="sr-only">Members and active contributions</caption>
      <thead className="sr-only md:not-sr-only md:block">
        <tr className={row}>
          <th scope="col" className={TH}>
            Member
          </th>
          <th scope="col" className={TH}>
            Group
          </th>
          <th scope="col" className={`${TH} text-right`}>
            Contribution
          </th>
          <th scope="col" className={TH}>
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody className="block">
        {members.map((m) => (
          <tr
            key={m.id}
            className={`${row} relative gap-y-1 border-t border-line py-3 transition-colors hover:bg-row-hover`}
          >
            <td className="min-w-0">
              {/* The stretched pseudo element makes the whole row clickable. */}
              <Link
                className="flex items-center gap-3 text-[15px] font-bold text-foreground after:absolute after:inset-0"
                href={href(`/members/${m.id}`)}
              >
                <Avatar name={m.name} size={42} src={m.avatar_url} />
                <span className="min-w-0 break-words">{m.name}</span>
                {showAccount && m.has_account === false && (
                  <Badge>No account</Badge>
                )}
              </Link>
            </td>
            <td className="min-w-0 max-md:col-start-1 max-md:row-start-2">
              <Link
                href={href(`/groups/${m.current_group.id}`)}
                className="relative z-10 inline-flex min-h-8 flex-wrap items-center gap-2 text-sm font-semibold text-muted-foreground hover:underline"
              >
                {m.current_group.name}
                <Badge>{m.current_group.code}</Badge>
              </Link>
            </td>
            <td className="text-right text-[15px] text-brand-ink max-md:col-start-2 max-md:row-start-2">
              <MoneyText value={m.contribution} />
            </td>
            <td className="text-right max-md:col-start-2 max-md:row-start-1">
              {onEdit ? (
                <div className="relative z-10 inline-flex flex-wrap justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={() => onEdit(m)}>
                    Edit member
                  </Button>
                  {onRemove && !m.is_admin && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="border-destructive/40 text-destructive hover:bg-soft-red"
                      onClick={() => onRemove(m)}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              ) : (
                <Link
                  aria-label={`View ${m.name}`}
                  className="relative z-10 inline-flex size-11 items-center justify-center rounded-full text-faint hover:bg-hover hover:text-foreground"
                  href={href(`/members/${m.id}`)}
                >
                  <ChevronRight aria-hidden className="size-[18px]" />
                </Link>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** "Team lead: Name", shown to everyone. */
export function TeamLead({ lead }: { lead: PersonRef | null }) {
  return (
    <p className="mt-1 text-[13px] font-semibold break-words text-muted-foreground">
      Team lead:{" "}
      <span className={lead ? "font-bold text-foreground" : ""}>
        {lead?.name ?? "Not set"}
      </span>
    </p>
  );
}

const groupTones: Tone[] = ["green", "blue", "orange"];

export function GroupTable({
  groups,
  href,
  onEdit,
  members,
  ownGroupId,
  emptyAction,
}: {
  groups: GroupView[];
  href: (path: string) => string;
  onEdit?: (g: GroupView) => void;
  /** Passed by the standalone groups list, which sits outside a Panel. */
  members?: MemberView[];
  ownGroupId?: string;
  emptyAction?: ReactNode;
}) {
  if (!groups.length)
    return (
      <div className={members ? "ti-card" : undefined}>
        <EmptyState
          icon={Layers3}
          title="No groups yet"
          description="Groups keep their own contribution and expense history."
          action={emptyAction}
        />
      </div>
    );
  return (
    <ul
      className={`grid gap-5 sm:grid-cols-2 xl:grid-cols-3 ${members ? "" : "p-6 pt-2"}`}
    >
      {groups.map((g, i) => (
        <li
          key={g.id}
          className={`ti-card ti-card-hover flex min-w-0 flex-col gap-[18px] p-6 ${g.id === ownGroupId ? "outline-2 outline-brand" : ""}`}
        >
          <div className="flex items-center justify-between gap-2.5">
            <IconBadge icon={Layers3} tone={groupTones[i % 3]} />
            <div className="flex flex-wrap items-center justify-end gap-2">
              {g.id === ownGroupId && <Badge tone="success">Your group</Badge>}
              <Badge>{g.code}</Badge>
            </div>
          </div>
          <div>
            <Link
              href={href(`/groups/${g.id}`)}
              className="text-[19px] font-extrabold break-words text-foreground hover:underline"
            >
              {g.name}
            </Link>
            <p className="mt-1 text-[13px] font-semibold text-muted-foreground">
              {g.member_count} {g.member_count === 1 ? "member" : "members"}
            </p>
            <TeamLead lead={g.team_lead} />
          </div>
          <div className="grid grid-cols-2 gap-3 rounded-2xl bg-background p-3.5">
            <div>
              <p className="text-[13px] font-semibold text-muted-foreground">
                Contribution
              </p>
              <p className="mt-1 text-[15px] text-brand-ink">
                <GroupTotal value={g.contribution} />
              </p>
            </div>
            <div>
              <p className="text-[13px] font-semibold text-muted-foreground">
                Expenditure
              </p>
              <p className="mt-1 text-[15px]">
                <GroupTotal value={g.expenditure} />
              </p>
            </div>
          </div>
          {members && (
            <div aria-hidden className="flex min-h-8 items-center pl-2">
              {members
                .filter((m) => m.current_group.id === g.id)
                .slice(0, 3)
                .map((m) => (
                  <span
                    key={m.id}
                    title={m.name}
                    className="-ml-2 flex rounded-full ring-[3px] ring-card"
                  >
                    <Avatar name={m.name} size={32} src={m.avatar_url} />
                  </span>
                ))}
            </div>
          )}
          <div className="mt-auto">
            {onEdit ? (
              <Button variant="outline" size="sm" onClick={() => onEdit(g)}>
                Edit group
              </Button>
            ) : (
              <Link
                className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-primary hover:underline"
                href={href(`/groups/${g.id}`)}
              >
                Open group
                <ChevronRight aria-hidden className="size-4" />
              </Link>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A total of a group this viewer may not see arrives as null. */
function GroupTotal({ value }: { value: string | null }) {
  return value === null ? (
    <span className="font-bold text-muted-foreground">Private</span>
  ) : (
    <MoneyText value={value} />
  );
}
