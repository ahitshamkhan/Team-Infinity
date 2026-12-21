import { ArrowDownLeft, ArrowUpRight, Ban, Clock } from "lucide-react";
import type { MemberView, TransactionView } from "@/lib/contracts";
import { displayDate, money } from "@/lib/money";
import { Avatar, Badge, EmptyState, IconBadge } from "./primitives";

/** Entry time, shown only when the record was made on its business date. */
function entryTime(row: TransactionView) {
  const created = new Date(row.created_at);
  if (Number.isNaN(created.getTime())) return "";
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(created);
  if (day !== row.business_date) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Karachi",
    hour: "numeric",
    minute: "2-digit",
  }).format(created);
}

/** Vertical timeline of recent records (design: "Recent activity"). */
export function ActivityTimeline({
  rows,
  members,
}: {
  rows: TransactionView[];
  members?: MemberView[];
}) {
  if (!rows.length)
    return (
      <EmptyState
        icon={Clock}
        title="No activity yet"
        description="Deposits and expenses will appear here as a timeline."
      />
    );
  const memberById = new Map(members?.map((m) => [m.id, m]) ?? []);
  return (
    <ol className="px-6 pb-4">
      {rows.map((row, i) => {
        const voided = row.status !== "active";
        const deposit = row.kind === "deposit";
        const member = row.member_id
          ? memberById.get(row.member_id)
          : undefined;
        const who =
          row.member_name_snapshot ||
          (row.expense_category === "collective"
            ? "Collective fund"
            : row.group_name_snapshot) ||
          "";
        const time = entryTime(row);
        return (
          <li
            key={row.id}
            className="relative flex items-start gap-3.5 pt-2 pb-3.5"
          >
            {i < rows.length - 1 && (
              <span
                aria-hidden
                className="absolute top-[52px] -bottom-1.5 left-[21px] w-0.5 bg-[#edf0ee]"
              />
            )}
            {!voided && member?.avatar_url ? (
              <Avatar name={member.name} size={44} src={member.avatar_url} />
            ) : (
              <IconBadge
                icon={voided ? Ban : deposit ? ArrowDownLeft : ArrowUpRight}
                tone={voided ? "grey" : deposit ? "green" : "orange"}
                size={44}
              />
            )}
            <div className="min-w-0 flex-1 pt-[3px]">
              <p className="text-[15px] font-bold break-words">
                {deposit ? `${who} deposited` : row.title || "Expense"}
              </p>
              <p className="mt-[3px] text-[13px] font-medium break-words text-muted-foreground">
                {row.group_name_snapshot ||
                  (deposit ? "Collective" : "Collective fund")}
                {row.group_code_snapshot && ` · ${row.group_code_snapshot}`}
              </p>
            </div>
            <div className="pt-[3px] text-right">
              <p
                className={`text-[15px] font-extrabold whitespace-nowrap tabular-nums ${voided ? "text-faint line-through" : deposit ? "text-brand-ink" : "text-foreground"}`}
              >
                {deposit ? "" : "−"}
                {money(row.amount)}
              </p>
              <div className="mt-[3px] text-xs font-semibold text-muted-foreground">
                {voided ? (
                  <Badge>Voided</Badge>
                ) : (
                  <>
                    {displayDate(row.business_date)}
                    {time && <span className="block">{time}</span>}
                  </>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
