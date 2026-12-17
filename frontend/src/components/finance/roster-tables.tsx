"use client";
import Link from "next/link";
import { ChevronRight, Layers3, Search } from "lucide-react";
import type { GroupView, MemberView } from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import {
  Avatar,
  EmptyState,
  IconBadge,
  MoneyText,
  type Tone,
} from "./primitives";

const TH =
  "h-12 px-[22px] text-[12px] font-extrabold tracking-[0.04em] whitespace-nowrap text-faint uppercase";

export function MemberTable({
  members,
  href,
  onEdit,
}: {
  members: MemberView[];
  href: (path: string) => string;
  onEdit?: (m: MemberView) => void;
}) {
  if (!members.length)
    return (
      <EmptyState
        icon={Search}
        title="No members found"
        description="Try a first name or another group."
      />
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-sm">
        <caption className="sr-only">Members and active contributions</caption>
        <thead>
          <tr>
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
        <tbody>
          {members.map((m) => (
            <tr
              key={m.id}
              className="border-t border-[#eff2f0] transition-colors hover:bg-[#f7faf8]"
            >
              <td className="min-w-56 px-[22px] py-3.5">
                <Link
                  className="flex items-center gap-3 text-[15px] font-bold text-foreground hover:underline"
                  href={href(`/members/${m.id}`)}
                >
                  <Avatar name={m.name} size={42} />
                  {m.name}
                </Link>
              </td>
              <td className="min-w-40 px-[22px] py-3.5">
                <Link
                  href={href(`/groups/${m.current_group.id}`)}
                  className="text-sm font-semibold text-muted-foreground hover:underline"
                >
                  {m.current_group.code} · {m.current_group.name}
                </Link>
              </td>
              <td className="px-[22px] py-3.5 text-right text-[15px] text-brand-ink">
                <MoneyText value={m.contribution} />
              </td>
              <td className="px-[22px] py-3.5 text-right">
                {onEdit ? (
                  <Button variant="outline" size="sm" onClick={() => onEdit(m)}>
                    Edit member
                  </Button>
                ) : (
                  <Link
                    aria-label={`View ${m.name}`}
                    className="inline-flex size-11 items-center justify-center rounded-full text-faint hover:bg-[#eef3f0] hover:text-foreground"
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
    </div>
  );
}

const groupTones: Tone[] = ["green", "blue", "orange"];

export function GroupTable({
  groups,
  href,
  onEdit,
}: {
  groups: GroupView[];
  href: (path: string) => string;
  onEdit?: (g: GroupView) => void;
}) {
  if (!groups.length)
    return (
      <EmptyState
        icon={Layers3}
        title="No groups yet"
        description="Groups keep their own contribution and expense history."
      />
    );
  return (
    <ul className="grid gap-5 p-6 pt-2 sm:grid-cols-2 xl:grid-cols-3">
      {groups.map((g, i) => (
        <li
          key={g.id}
          className="flex flex-col gap-[18px] rounded-[22px] bg-card p-6 shadow-card transition-shadow hover:shadow-card-hover"
        >
          <div className="flex items-center justify-between gap-2.5">
            <IconBadge icon={Layers3} tone={groupTones[i % 3]} />
            <span className="inline-flex h-[26px] items-center rounded-full bg-soft-grey px-[11px] text-xs font-bold text-muted-foreground">
              {g.code}
            </span>
          </div>
          <div>
            <Link
              href={href(`/groups/${g.id}`)}
              className="text-[19px] font-extrabold text-foreground hover:underline"
            >
              {g.name}
            </Link>
            <p className="mt-1 text-[13px] font-semibold text-muted-foreground">
              {g.member_count} {g.member_count === 1 ? "member" : "members"}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 rounded-2xl bg-background p-3.5">
            <div>
              <p className="text-[13px] font-semibold text-muted-foreground">
                Contribution
              </p>
              <p className="mt-1 text-[15px] text-brand-ink">
                <MoneyText value={g.contribution} />
              </p>
            </div>
            <div>
              <p className="text-[13px] font-semibold text-muted-foreground">
                Expenditure
              </p>
              <p className="mt-1 text-[15px]">
                <MoneyText value={g.expenditure} />
              </p>
            </div>
          </div>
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
