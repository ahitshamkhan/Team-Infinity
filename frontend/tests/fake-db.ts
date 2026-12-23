/** A small in-memory stand-in for the Prisma calls used by the money services. */
import { Prisma } from "../src/generated/prisma/client";

export type Row = Record<string, unknown>;
type Where = Record<string, unknown>;
type Relations = Record<string, (row: Row) => Row | Row[] | null>;

const isPlain = (v: unknown): v is Where =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  !(v instanceof Date) &&
  !(v instanceof Prisma.Decimal);

function matches(row: Row, where: Where, relations: Relations): boolean {
  return Object.entries(where ?? {}).every(([key, value]) => {
    if (value === undefined) return true;
    if (key === "OR")
      return (value as Where[]).some((w) => matches(row, w, relations));
    if (relations[key]) {
      const related = relations[key](row) as Row | null;
      return !!related && matches(related, value as Where, {});
    }
    if (!isPlain(value)) return (row[key] ?? null) === value;
    if ("in" in value) return (value.in as unknown[]).includes(row[key]);
    if ("not" in value) return row[key] !== value.not;
    if ("contains" in value)
      return String(row[key]).includes(String(value.contains ?? ""));
    // A compound unique key such as transactionId_memberId.
    if (key.includes("_")) return matches(row, value, relations);
    throw new Error(`Unsupported filter on ${key}`);
  });
}

function compare(a: unknown, b: unknown) {
  const x = a instanceof Date ? a.getTime() : (a as string | number);
  const y = b instanceof Date ? b.getTime() : (b as string | number);
  return x < y ? -1 : x > y ? 1 : 0;
}
type Order = Record<string, "asc" | "desc">;
function sorted(rows: Row[], orderBy?: Order | Order[]) {
  const list = orderBy ? [orderBy].flat() : [];
  return [...rows].sort((a, b) => {
    for (const order of list) {
      const [key, direction] = Object.entries(order)[0];
      const result = compare(a[key], b[key]);
      if (result) return direction === "asc" ? result : -result;
    }
    return 0;
  });
}

const sum = (rows: Row[]) =>
  rows.length
    ? rows.reduce(
        (total, r) => total.plus(r.amount as Prisma.Decimal),
        new Prisma.Decimal(0),
      )
    : null;

/** Like Prisma's select: only the named fields come back. */
const pick = (row: Row, select?: Record<string, unknown>) =>
  select
    ? Object.fromEntries(Object.keys(select).map((key) => [key, row[key]]))
    : row;

export function table(
  rows: Row[],
  relations: Relations = {},
  defaults: () => Row = () => ({}),
) {
  const view = (row: Row): Row => ({
    ...row,
    ...Object.fromEntries(
      Object.entries(relations).map(([key, load]) => [key, load(row)]),
    ),
  });
  const filtered = (where?: Where) =>
    rows.filter((r) => matches(r, where ?? {}, relations));
  const apply = (row: Row, data: Where) => {
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue;
      row[key] =
        isPlain(value) && "increment" in value
          ? (row[key] as number) + (value.increment as number)
          : value;
    }
    return view(row);
  };
  const first = async ({ where }: { where: Where }) => {
    const row = filtered(where)[0];
    return row ? view(row) : null;
  };
  const insert = (data: Row) => {
    // Prisma ignores undefined, so the column keeps its default.
    const given = Object.fromEntries(
      Object.entries(data).filter(([, value]) => value !== undefined),
    );
    const row: Row = { ...defaults(), ...given };
    rows.push(row);
    return row;
  };
  return {
    findUnique: first,
    findFirst: first,
    findUniqueOrThrow: async (query: { where: Where }) => (await first(query))!,
    findMany: async (
      query: {
        where?: Where;
        orderBy?: Order | Order[];
        skip?: number;
        take?: number;
        select?: Record<string, unknown>;
      } = {},
    ) =>
      sorted(filtered(query.where), query.orderBy)
        .slice(
          query.skip ?? 0,
          query.take === undefined ? undefined : (query.skip ?? 0) + query.take,
        )
        .map((row) => pick(view(row), query.select)),
    count: async ({ where }: { where?: Where } = {}) => filtered(where).length,
    create: async ({ data }: { data: Row }) => view(insert(data)),
    createMany: async ({ data }: { data: Row[] }) => {
      data.forEach(insert);
      return { count: data.length };
    },
    update: async ({ where, data }: { where: Where; data: Where }) =>
      apply(filtered(where)[0], data),
    updateMany: async ({ where, data }: { where: Where; data: Where }) => {
      const found = filtered(where);
      found.forEach((r) => apply(r, data));
      return { count: found.length };
    },
    delete: async ({ where }: { where: Where }) => {
      rows.splice(rows.indexOf(filtered(where)[0]), 1);
    },
    deleteMany: async ({ where }: { where: Where }) => {
      for (const row of filtered(where)) rows.splice(rows.indexOf(row), 1);
    },
    aggregate: async ({ where }: { where?: Where }) => ({
      _sum: { amount: sum(filtered(where)) },
    }),
    groupBy: async ({ by, where }: { by: string[]; where?: Where }) => {
      const groups = new Map<string, Row[]>();
      for (const row of filtered(where)) {
        const key = JSON.stringify(by.map((k) => row[k] ?? null));
        groups.set(key, [...(groups.get(key) ?? []), row]);
      }
      return [...groups.values()].map((items) => ({
        ...Object.fromEntries(by.map((k) => [k, items[0][k] ?? null])),
        _sum: { amount: sum(items) },
      }));
    },
  };
}
