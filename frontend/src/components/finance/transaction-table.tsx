"use client";
import { useState } from "react";
import { ArrowDown, ReceiptText } from "lucide-react";
import type { TransactionView } from "@/lib/contracts";
import { displayDate } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Badge, EmptyState, MoneyText } from "./primitives";
import { FundChip } from "./fund-tables";
export function TransactionTable({
  rows,
  canCorrect = false,
  onCorrect,
}: {
  rows: TransactionView[];
  canCorrect?: boolean;
  onCorrect?: (row: TransactionView) => void;
}) {
  const [detail, setDetail] = useState<TransactionView | null>(null);
  if (!rows.length) return <EmptyState icon={ReceiptText} />;
  return (
    <>
      <div className="max-w-full overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">
            Financial history, including member, amount, date, accepting or
            recording administrator and description
          </caption>
          <thead className="text-[12px] font-extrabold tracking-[0.04em] text-faint uppercase">
            <tr>
              {[
                "Transaction / description",
                "Member / group",
                "Date",
                "Administrator",
                "Amount",
                "Status",
                "Actions",
              ].map((h) => (
                <th
                  key={h}
                  scope="col"
                  className={`h-12 px-[22px] font-extrabold whitespace-nowrap ${h === "Amount" ? "text-right" : ""}`}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className="border-t border-[#eff2f0] transition-colors hover:bg-[#f7faf8]"
              >
                <td className="min-w-60 px-[22px] py-3.5">
                  <div className="flex items-center gap-3">
                    <span
                      className={`flex size-[38px] shrink-0 items-center justify-center rounded-full ${row.status !== "active" ? "bg-soft-grey text-muted-foreground" : row.kind === "deposit" ? "bg-soft-green text-brand-ink" : "bg-soft-orange text-soft-orange-ink"}`}
                    >
                      {row.kind === "deposit" ? (
                        <ArrowDown aria-hidden className="size-4" />
                      ) : (
                        <ReceiptText aria-hidden className="size-4" />
                      )}
                    </span>
                    <div>
                      <p className="text-[15px] font-bold">
                        {row.title || "Member deposit"}
                      </p>
                      <p className="mt-0.5 max-w-xs text-xs leading-5 font-semibold text-muted-foreground">
                        {row.description}
                      </p>
                      {row.fund_name && (
                        <p className="mt-1">
                          <FundChip name={row.fund_name} />
                        </p>
                      )}
                    </div>
                  </div>
                </td>
                <td className="min-w-40 px-[22px] py-3.5">
                  <p className="text-sm font-semibold">
                    {row.member_name_snapshot ||
                      (row.expense_category === "collective"
                        ? "Collective fund"
                        : row.group_name_snapshot)}
                  </p>
                  {row.group_code_snapshot && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {row.group_code_snapshot}
                    </p>
                  )}
                </td>
                <td className="px-[22px] py-3.5 text-sm font-semibold whitespace-nowrap text-muted-foreground">
                  {displayDate(row.business_date)}
                </td>
                <td className="min-w-36 px-[22px] py-3.5 text-sm font-semibold">
                  {row.recorded_by_name_snapshot}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {row.kind === "deposit"
                      ? "Accepted & recorded"
                      : "Recorded expense"}
                  </p>
                </td>
                <td
                  className={`px-[22px] py-3.5 text-right text-[15px] whitespace-nowrap ${row.status !== "active" ? "text-faint line-through" : row.kind === "deposit" ? "text-brand-ink" : "text-foreground"}`}
                >
                  {row.kind === "expense" && "−"}
                  <MoneyText value={row.amount} />
                </td>
                <td className="px-[22px] py-3.5">
                  <Badge tone={row.status === "active" ? "success" : "neutral"}>
                    {row.status === "active" ? "Recorded" : "Voided"}
                  </Badge>
                </td>
                <td className="px-[22px] py-3.5">
                  <div className="flex gap-1.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDetail(row)}
                    >
                      Details
                    </Button>
                    {canCorrect && row.status === "active" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onCorrect?.(row)}
                      >
                        Correct
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Dialog
        open={!!detail}
        onOpenChange={(open) => !open && setDetail(null)}
        title="Transaction details"
        description="Original attribution and correction history."
      >
        {detail && (
          <dl className="grid gap-2 text-sm">
            {Object.entries({
              Reference: detail.id,
              Amount: <MoneyText value={detail.amount} />,
              Date: displayDate(detail.business_date),
              Description: detail.description,
              Fund: detail.fund_name ? (
                <FundChip name={detail.fund_name} />
              ) : (
                "No fund"
              ),
              Administrator: detail.recorded_by_name_snapshot,
              Status: detail.status,
              "Historical group": detail.group_name_snapshot || "Collective",
              "Void reason": detail.void_reason || "Not voided",
              Replaces: detail.replaces_id || "None",
              Replacement: detail.replacement_id || "None",
            }).map(([key, value]) => (
              <div
                key={key}
                className="grid grid-cols-3 gap-3 rounded-2xl bg-background px-4 py-3"
              >
                <dt className="font-semibold text-muted-foreground">{key}</dt>
                <dd className="col-span-2 font-semibold break-words">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </Dialog>
    </>
  );
}
