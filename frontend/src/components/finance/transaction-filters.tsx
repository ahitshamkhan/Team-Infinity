"use client";
import type { GroupView, MemberView } from "@/lib/contracts";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Field } from "./primitives";
export type Filters = {
  q: string;
  kind: string;
  status: string;
  group_id: string;
  member_id: string;
  date_from: string;
  date_to: string;
};
export const emptyFilters: Filters = {
  q: "",
  kind: "",
  status: "",
  group_id: "",
  member_id: "",
  date_from: "",
  date_to: "",
};
export function TransactionFilters({
  filters,
  onChange,
  members,
  groups,
  fixedKind,
  fixedMember,
  fixedGroup,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  members: MemberView[];
  groups: GroupView[];
  fixedKind?: string;
  fixedMember?: string;
  fixedGroup?: string;
}) {
  const update = (k: keyof Filters, v: string) =>
    onChange({ ...filters, [k]: v });
  return (
    <div className="flex flex-wrap items-end gap-3 border-b border-border px-6 pb-5 [&>div]:min-w-0 [&>div]:flex-[1_1_170px]">
      <div className="!flex-[2_1_240px]">
        <Field label="Search records" id="filter-search">
          <Input
            id="filter-search"
            placeholder="Title or description"
            value={filters.q}
            onChange={(e) => update("q", e.target.value)}
          />
        </Field>
      </div>
      <div>
        <Field label="Transaction type" id="filter-kind">
          <Select
            id="filter-kind"
            value={fixedKind || filters.kind}
            disabled={!!fixedKind}
            onChange={(e) => update("kind", e.target.value)}
          >
            <option value="">All types</option>
            <option value="deposit">Deposits</option>
            <option value="expense">Expenses</option>
          </Select>
        </Field>
      </div>
      <div>
        <Field label="Status" id="filter-status">
          <Select
            id="filter-status"
            value={filters.status}
            onChange={(e) => update("status", e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="active">Recorded</option>
            <option value="voided">Voided</option>
          </Select>
        </Field>
      </div>
      <div>
        <Field label="Historical group" id="filter-group">
          <Select
            id="filter-group"
            value={fixedGroup || filters.group_id}
            disabled={!!fixedGroup}
            onChange={(e) => update("group_id", e.target.value)}
          >
            <option value="">All groups</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.code} · {g.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div>
        <Field label="Member" id="filter-member">
          <Select
            id="filter-member"
            value={fixedMember || filters.member_id}
            disabled={!!fixedMember}
            onChange={(e) => update("member_id", e.target.value)}
          >
            <option value="">All members</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="ml-auto flex !flex-none justify-end">
        <Button
          variant="outline"
          className="min-h-[50px]"
          onClick={() => onChange({ ...emptyFilters })}
        >
          Clear filters
        </Button>
      </div>
    </div>
  );
}
