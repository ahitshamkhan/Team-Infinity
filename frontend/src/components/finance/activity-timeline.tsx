import { ArrowDownLeft, ArrowUpRight, Ban, Clock } from "lucide-react";
import type { TransactionView } from "@/lib/contracts";
import { displayDate, money } from "@/lib/money";
import { Badge, EmptyState, IconBadge } from "./primitives";

/** Vertical timeline of recent records (design: "Recent activity"). */
export function ActivityTimeline({ rows }: { rows: TransactionView[] }) {
  if (!rows.length)
    return (
      <EmptyState
        icon={Clock}
        title="No activity yet"
        description="Deposits and expenses will appear here as a timeline."
      />
    );
  return (
    <ol className="px-6 pb-4">
      {rows.map((row, i) => {
        const voided = row.status !== "active";
        const deposit = row.kind === "deposit";
        const who =
          row.member_name_snapshot ||
          (row.expense_category === "collective"
            ? "Collective fund"
            : row.group_name_snapshot) ||
          "";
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
            <IconBadge
              icon={voided ? Ban : deposit ? ArrowDownLeft : ArrowUpRight}
              tone={voided ? "grey" : deposit ? "green" : "orange"}
              size={44}
            />
            <div className="min-w-0 flex-1 pt-[3px]">
              <p className="text-[15px] font-bold">
                {deposit ? `${who} deposited` : row.title || "Expense"}
              </p>
              <p className="mt-[3px] text-[13px] font-medium text-muted-foreground">
                {deposit
                  ? row.group_name_snapshot || "Collective"
                  : `${row.group_name_snapshot || "Collective fund"}`}{" "}
                · recorded by {row.recorded_by_name_snapshot}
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
                  displayDate(row.business_date)
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
