"use client";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Prisma } from "@/generated/prisma/browser";
import type { ExpenseMoneyView, SplitKind } from "@/lib/contracts";
import { money } from "@/lib/money";
import { share } from "@/server/services/split-math";
import { Field } from "./primitives";

/** "Who paid?" and "Divide between", used by team fund expenses and group records. */
export type MoneyDraft = {
  payers: { member_id: string; amount: string }[];
  kind: SplitKind;
  groupId: string;
  memberIds: string[];
};
export const emptyDraft = (kind: SplitKind = "everyone"): MoneyDraft => ({
  payers: [],
  kind,
  groupId: "",
  memberIds: [],
});
export const draftFrom = (view: ExpenseMoneyView): MoneyDraft => ({
  payers: view.paid_by.map((p) => ({
    member_id: p.member_id,
    amount: p.amount,
  })),
  // A group whose members have changed since is kept as the same chosen members.
  kind: view.kind === "group" && !view.group_id ? "members" : view.kind,
  groupId: view.group_id ?? "",
  memberIds: view.kind === "everyone" ? [] : view.member_ids,
});

const AMOUNT = /^\d{1,12}(\.\d{1,2})?$/;
const decimal = (value: string) =>
  new Prisma.Decimal(AMOUNT.test(value.trim()) ? value.trim() : 0);

function ownTotal(draft: MoneyDraft) {
  return draft.payers.reduce(
    (sum, p) => sum.plus(decimal(p.amount)),
    new Prisma.Decimal(0),
  );
}
/** A message when the draft cannot be saved, otherwise "". */
export function draftError(draft: MoneyDraft, amount: string) {
  if (
    draft.payers.some(
      (p) =>
        !p.member_id ||
        !AMOUNT.test(p.amount.trim()) ||
        !decimal(p.amount).gt(0),
    )
  )
    return "Choose a member and a positive amount for each person who paid.";
  if (new Set(draft.payers.map((p) => p.member_id)).size < draft.payers.length)
    return "Each member can be listed only once under Who paid.";
  if (ownTotal(draft).gt(decimal(amount)))
    return "Own money cannot be more than the amount.";
  if (draft.kind === "group" && !draft.groupId) return "Choose a group.";
  if (draft.kind === "members" && !draft.memberIds.length)
    return "Choose at least one member to divide between.";
  return "";
}
export const payerPayload = (draft: MoneyDraft) =>
  draft.payers.map((p) => ({
    member_id: p.member_id,
    amount: p.amount.trim(),
  }));
export const splitPayload = (draft: MoneyDraft) =>
  draft.kind === "everyone"
    ? { kind: draft.kind }
    : draft.kind === "group"
      ? { kind: draft.kind, group_id: draft.groupId }
      : { kind: draft.kind, member_ids: draft.memberIds };

export function eachLabel(amount: string, divisor: number) {
  const value = decimal(amount);
  if (divisor < 1 || !value.gt(0)) return "";
  const high = share(value, divisor, 0).toFixed(2);
  const low = share(value, divisor, divisor - 1).toFixed(2);
  return high === low
    ? `${money(high)} each`
    : `${money(low)} to ${money(high)} each`;
}

export function MoneySplitFields({
  idPrefix,
  amount,
  draft,
  onChange,
  people,
  groups,
  everyone,
  everyoneLabel,
  fundName,
}: {
  idPrefix: string;
  amount: string;
  draft: MoneyDraft;
  onChange: (draft: MoneyDraft) => void;
  /** Who can pay or be chosen. */
  people: { id: string; name: string; groupId?: string }[];
  /** Omit to hide the "A group" choice. */
  groups?: { id: string; name: string }[];
  /** How many "everyone" divides by. */
  everyone: number;
  everyoneLabel: string;
  /** Who pays the rest, such as "Team fund". */
  fundName: string;
}) {
  const own = ownTotal(draft);
  const rest = decimal(amount).minus(own);
  const divisor =
    draft.kind === "everyone"
      ? everyone
      : draft.kind === "group"
        ? people.filter((p) => p.groupId === draft.groupId).length
        : draft.memberIds.length;
  const each = eachLabel(amount, divisor);
  const setPayer = (
    index: number,
    change: Partial<MoneyDraft["payers"][number]>,
  ) =>
    onChange({
      ...draft,
      payers: draft.payers.map((p, i) =>
        i === index ? { ...p, ...change } : p,
      ),
    });
  return (
    <>
      <fieldset className="grid min-w-0 gap-3 sm:col-span-2">
        <legend className="mb-2 text-sm font-bold">Who paid?</legend>
        {draft.payers.map((payer, index) => (
          <div
            key={index}
            className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_160px_auto]"
          >
            <Field id={`${idPrefix}-payer-${index}`} label="Member">
              <Select
                id={`${idPrefix}-payer-${index}`}
                value={payer.member_id}
                onChange={(e) => setPayer(index, { member_id: e.target.value })}
              >
                <option value="">Select a member</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id={`${idPrefix}-paid-${index}`} label="Paid (PKR)">
              <Input
                id={`${idPrefix}-paid-${index}`}
                inputMode="decimal"
                placeholder="0.00"
                value={payer.amount}
                onChange={(e) => setPayer(index, { amount: e.target.value })}
              />
            </Field>
            <Button
              type="button"
              variant="outline"
              aria-label={`Remove payer ${index + 1}`}
              onClick={() =>
                onChange({
                  ...draft,
                  payers: draft.payers.filter((_, i) => i !== index),
                })
              }
            >
              <Trash2 aria-hidden />
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {draft.payers.length === 0
              ? `${fundName} pays the full amount.`
              : rest.lt(0)
                ? "Own money is more than the amount."
                : `${fundName} pays ${money(rest.toFixed(2))}.`}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              onChange({
                ...draft,
                payers: [...draft.payers, { member_id: "", amount: "" }],
              })
            }
          >
            <Plus aria-hidden />
            Add member
          </Button>
        </div>
      </fieldset>
      <div className="grid min-w-0 gap-3 sm:col-span-2">
        <Field id={`${idPrefix}-divide`} label="Divide between">
          <Select
            id={`${idPrefix}-divide`}
            value={draft.kind}
            onChange={(e) =>
              onChange({ ...draft, kind: e.target.value as SplitKind })
            }
          >
            <option value="everyone">{everyoneLabel}</option>
            {groups && <option value="group">A group</option>}
            <option value="members">Chosen members</option>
          </Select>
        </Field>
        {draft.kind === "group" && groups && (
          <Field
            id={`${idPrefix}-divide-group`}
            label="Group to divide between"
          >
            <Select
              id={`${idPrefix}-divide-group`}
              value={draft.groupId}
              onChange={(e) => onChange({ ...draft, groupId: e.target.value })}
            >
              <option value="">Select a group</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {draft.kind === "members" && (
          <fieldset className="min-w-0 rounded-2xl border border-line p-3">
            <legend className="px-1 text-sm font-bold">
              Chosen members ({draft.memberIds.length})
            </legend>
            <div className="grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2">
              {people.map((p) => (
                <label
                  key={p.id}
                  className="flex min-h-11 items-center gap-2.5 rounded-xl px-2 text-sm font-medium hover:bg-row-hover"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={draft.memberIds.includes(p.id)}
                    onChange={(e) =>
                      onChange({
                        ...draft,
                        memberIds: e.target.checked
                          ? [...draft.memberIds, p.id]
                          : draft.memberIds.filter((x) => x !== p.id),
                      })
                    }
                  />
                  <span className="min-w-0 break-words">{p.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <p
          role="status"
          aria-label="Share per person"
          className="text-sm font-bold text-brand-ink tabular-nums"
        >
          {each}
        </p>
      </div>
    </>
  );
}
