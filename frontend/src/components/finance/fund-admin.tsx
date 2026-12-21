"use client";
import { useMemo, useState, type FormEvent } from "react";
import {
  CircleAlert,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Users,
  Wallet,
} from "lucide-react";
import type {
  FundAppliesTo,
  FundMembersInput,
  FundView,
  MemberView,
} from "@/lib/contracts";
import { api } from "@/lib/api";
import {
  appliesLabel,
  displayDue,
  dueToInput,
  inputToDue,
} from "@/lib/fund-format";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { Badge, EmptyState, Field, IconBadge, Panel } from "./primitives";
import { AmountCell, FundStatusBadge } from "./fund-tables";

type FundDialog =
  | { kind: "new" }
  | { kind: "edit"; fund: FundView }
  | { kind: "members"; fund: FundView };

const TH =
  "h-12 px-[18px] text-[12px] font-extrabold tracking-[0.04em] whitespace-nowrap text-faint uppercase";
const TD = "px-[18px] py-3 text-sm whitespace-nowrap";
const AMOUNT = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;

function ErrorBanner({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-2xl bg-soft-red p-3.5 text-sm font-semibold text-soft-red-ink"
    >
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 break-words">{message}</span>
    </p>
  );
}

export function ManageFundsPanel({
  funds,
  members,
  preview,
  onSaved,
}: {
  funds: FundView[];
  members: MemberView[];
  preview: boolean;
  onSaved: () => void;
}) {
  const [dialog, setDialog] = useState<FundDialog | null>(null);
  return (
    <>
      <Panel
        title="Funds"
        description="Create collections, set per-person amounts and choose who each applies to."
        action={
          <Button onClick={() => setDialog({ kind: "new" })}>
            <Plus aria-hidden />
            New fund
          </Button>
        }
      >
        {funds.length ? (
          <div className="relative max-w-full overflow-x-auto">
            <table className="w-full text-left">
              <caption className="sr-only">
                Funds with their amounts, audience, due date and status
              </caption>
              <thead>
                <tr>
                  <th scope="col" className={TH}>
                    Order
                  </th>
                  <th scope="col" className={TH}>
                    Fund / Collection
                  </th>
                  <th scope="col" className={`${TH} text-right`}>
                    Per-person amount
                  </th>
                  <th scope="col" className={TH}>
                    Applies to
                  </th>
                  <th scope="col" className={TH}>
                    Due
                  </th>
                  <th scope="col" className={TH}>
                    Status
                  </th>
                  <th scope="col" className={TH}>
                    In summary
                  </th>
                  <th scope="col" className={TH}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {funds.map((f) => (
                  <tr key={f.id} className="border-t border-[#eff2f0]">
                    <td className={`${TD} tabular-nums text-muted-foreground`}>
                      {f.sort_order}
                    </td>
                    <th
                      scope="row"
                      className={`${TD} text-left text-[15px] font-bold whitespace-normal`}
                    >
                      {f.name}
                    </th>
                    <td className={`${TD} text-right tabular-nums`}>
                      <AmountCell value={f.per_person_amount} />
                    </td>
                    <td className={TD}>
                      {appliesLabel[f.applies_to]}
                      {f.applies_to !== "none" && (
                        <span className="ml-1.5 text-xs text-muted-foreground">
                          · {f.member_count}
                        </span>
                      )}
                    </td>
                    <td className={TD}>
                      {f.due_at ? (
                        displayDue(f.due_at, true)
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td className={TD}>
                      <FundStatusBadge status={f.status} />
                    </td>
                    <td className={TD}>
                      <Badge tone={f.in_summary ? "success" : "neutral"}>
                        {f.in_summary ? "Shown" : "Hidden"}
                      </Badge>
                    </td>
                    <td className={TD}>
                      <div className="flex gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={`Edit ${f.name}`}
                          onClick={() => setDialog({ kind: "edit", fund: f })}
                        >
                          Edit
                        </Button>
                        {f.applies_to === "selected" && (
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`Members of ${f.name}`}
                            onClick={() =>
                              setDialog({ kind: "members", fund: f })
                            }
                          >
                            Members
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={Wallet}
            title="No funds yet"
            description="Create the first fund to start tracking dues."
            action={
              <Button onClick={() => setDialog({ kind: "new" })}>
                New fund
              </Button>
            }
          />
        )}
      </Panel>
      {dialog && dialog.kind !== "members" && (
        <FundFormDialog
          fund={dialog.kind === "edit" ? dialog.fund : undefined}
          preview={preview}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}
      {dialog?.kind === "members" && (
        <FundMembersDialog
          fund={dialog.fund}
          members={members}
          preview={preview}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}
    </>
  );
}

function FundFormDialog({
  fund,
  preview,
  onClose,
  onSaved,
}: {
  fund?: FundView;
  preview: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    const amount = get("per_person_amount");
    if (!get("name")) return setError("Enter a fund name.");
    if (amount && !AMOUNT.test(amount))
      return setError(
        "Enter a PKR amount with no more than two decimal places, or leave it blank.",
      );
    const order = Number(get("sort_order") || "0");
    if (!Number.isInteger(order))
      return setError("Order must be a whole number.");
    if (preview) return setError("Preview only. No fund was saved.");
    const body = {
      name: get("name"),
      per_person_amount: amount || null,
      applies_to: get("applies_to") as FundAppliesTo,
      in_summary: f.get("in_summary") === "on",
      sort_order: order,
      due_at: inputToDue(get("due_at")),
      status: get("status"),
      ...(fund ? { expected_version: fund.version } : {}),
    };
    setBusy(true);
    try {
      await api(fund ? `/admin/funds/${fund.id}` : "/admin/funds", {
        method: fund ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      onSaved();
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
      onOpenChange={(open) => !open && !busy && onClose()}
      title={fund ? "Edit fund" : "New fund"}
      description={
        fund
          ? fund.name
          : "A fund collects a per-person amount from everyone, selected people, or nobody."
      }
    >
      <form onSubmit={submit} className="grid gap-5">
        <IconBadge icon={fund ? Pencil : Plus} tone={fund ? "blue" : "green"} />
        <Field label="Fund name" id="fund-name">
          <Input
            id="fund-name"
            name="name"
            required
            maxLength={80}
            defaultValue={fund?.name}
          />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label="Per-person amount (PKR)"
            id="fund-amount"
            hint="Leave blank when there is no fixed amount."
          >
            <Input
              id="fund-amount"
              name="per_person_amount"
              inputMode="decimal"
              placeholder="0.00"
              defaultValue={fund?.per_person_amount ?? ""}
            />
          </Field>
          <Field label="Applies to" id="fund-applies">
            <Select
              id="fund-applies"
              name="applies_to"
              defaultValue={fund?.applies_to ?? "everyone"}
            >
              <option value="everyone">Everyone</option>
              <option value="selected">Selected people</option>
              <option value="none">Nobody (no dues)</option>
            </Select>
          </Field>
          <Field label="Order" id="fund-order" hint="Lower numbers come first.">
            <Input
              id="fund-order"
              name="sort_order"
              type="number"
              step={1}
              defaultValue={fund?.sort_order ?? 0}
            />
          </Field>
          <Field label="Status" id="fund-status">
            <Select
              id="fund-status"
              name="status"
              defaultValue={fund?.status ?? "open"}
            >
              <option value="open">Open</option>
              <option value="closed">Closed</option>
            </Select>
          </Field>
        </div>
        <Field
          label="Due date and time"
          id="fund-due"
          hint="Asia/Karachi. Optional."
        >
          <Input
            id="fund-due"
            name="due_at"
            type="datetime-local"
            defaultValue={dueToInput(fund?.due_at ?? null)}
          />
        </Field>
        <label className="flex min-h-11 items-center gap-3 text-sm font-bold">
          <input
            type="checkbox"
            name="in_summary"
            defaultChecked={fund?.in_summary ?? true}
            className="size-5 accent-primary"
          />
          Show in summary totals
        </label>
        {fund?.applies_to === "selected" && (
          <p className="text-sm text-muted-foreground">
            Use the Members button on the funds table to choose the selected
            people.
          </p>
        )}
        {error && <ErrorBanner message={error} />}
        <div className="flex justify-end">
          <Button type="submit" disabled={busy}>
            {busy && <LoaderCircle aria-hidden className="animate-spin" />}
            {busy ? "Saving…" : fund ? "Save changes" : "Create fund"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function FundMembersDialog({
  fund,
  members,
  preview,
  onClose,
  onSaved,
}: {
  fund: FundView;
  members: MemberView[];
  preview: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [picked, setPicked] = useState(() => new Set(fund.member_ids));
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const visible = useMemo(
    () =>
      members.filter((m) =>
        m.name.toLowerCase().includes(q.trim().toLowerCase()),
      ),
    [members, q],
  );
  const toggle = (id: string, on: boolean) =>
    setPicked((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const setVisible = (on: boolean) =>
    setPicked((s) => {
      const next = new Set(s);
      for (const m of visible) {
        if (on) next.add(m.id);
        else next.delete(m.id);
      }
      return next;
    });
  async function save(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (preview) return setError("Preview only. No member list was saved.");
    const body: FundMembersInput = {
      member_ids: [...picked],
      expected_version: fund.version,
    };
    setBusy(true);
    try {
      await api(`/admin/funds/${fund.id}/members`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      onSaved();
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
      onOpenChange={(open) => !open && !busy && onClose()}
      title="Fund members"
      description={`${fund.name} — choose who owes this fund.`}
    >
      <form onSubmit={save} className="grid gap-4">
        <IconBadge icon={Users} tone="blue" />
        <Field label="Search members" id="fund-member-search">
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-faint"
            />
            <Input
              id="fund-member-search"
              className="rounded-full pl-11"
              placeholder="Search by name"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p
            role="status"
            className="text-sm font-semibold text-muted-foreground"
          >
            {picked.size} of {members.length} selected
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setVisible(true)}
            >
              Select all
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setVisible(false)}
            >
              Clear
            </Button>
          </div>
        </div>
        <fieldset className="max-h-72 overflow-y-auto rounded-2xl bg-background p-1.5">
          <legend className="sr-only">Members of {fund.name}</legend>
          {visible.length ? (
            visible.map((m) => (
              <label
                key={m.id}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-[15px] font-semibold hover:bg-card"
              >
                <input
                  type="checkbox"
                  checked={picked.has(m.id)}
                  onChange={(e) => toggle(m.id, e.target.checked)}
                  className="size-5 accent-primary"
                />
                <span className="min-w-0 break-words">{m.name}</span>
              </label>
            ))
          ) : (
            <p className="p-4 text-sm text-muted-foreground">
              No members match.
            </p>
          )}
        </fieldset>
        {error && <ErrorBanner message={error} />}
        <div className="flex justify-end">
          <Button type="submit" disabled={busy}>
            {busy && <LoaderCircle aria-hidden className="animate-spin" />}
            {busy ? "Saving…" : "Save members"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
