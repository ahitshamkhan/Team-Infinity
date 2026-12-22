import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma, PrismaClient } from "../../src/generated/prisma/client";
import { hashPassword } from "../../src/server/auth/password-crypto";
import { PASSWORD_MAX, PASSWORD_MIN } from "../../src/lib/password-rules";

export class OperatorError extends Error {}

export const bootstrapInput = z
  .object({
    email: z
      .string()
      .trim()
      .pipe(z.email().max(254))
      .transform((v) => v.toLowerCase()),
    operator: z.string().trim().min(1).max(140),
  })
  .strict();

/** Check effective permissions, not just the name in a connection URL. */
export async function verifyProvisioningRole(tx: Prisma.TransactionClient) {
  const [role] = await tx.$queryRaw<Array<{ allowed: boolean }>>`
    SELECT (
      current_user = 'cfp_provisioning'
      AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls
      AND has_schema_privilege(current_user, current_schema(), 'USAGE')
      AND NOT has_schema_privilege(current_user, current_schema(), 'CREATE')
      AND has_table_privilege(current_user, format('%I.authorized_admins', current_schema()), 'SELECT')
      AND has_table_privilege(current_user, format('%I.members', current_schema()), 'SELECT')
      AND has_table_privilege(current_user, format('%I.users', current_schema()), 'SELECT')
      AND has_table_privilege(current_user, format('%I.users', current_schema()), 'INSERT')
      AND has_table_privilege(current_user, format('%I.audit_events', current_schema()), 'INSERT')
      AND has_table_privilege(current_user, format('%I.audit_events', current_schema()), 'SELECT')
      AND NOT has_table_privilege(current_user, format('%I.audit_events', current_schema()), 'UPDATE,DELETE,TRUNCATE')
      AND NOT has_table_privilege(current_user, format('%I.sessions', current_schema()), 'INSERT')
      AND NOT has_table_privilege(current_user, format('%I.transactions', current_schema()), 'INSERT,UPDATE,DELETE,TRUNCATE')
    ) AS allowed FROM pg_roles WHERE rolname = current_user
  `;
  if (!role?.allowed)
    throw new OperatorError(
      "Bootstrap requires the restricted cfp_provisioning role with roster reads, user creation and append-only audit permissions.",
    );
}

async function eligible(tx: Prisma.TransactionClient, email: string) {
  const slot = await tx.authorizedAdmin.findUnique({
    where: { emailNormalized: email },
    include: { member: true },
  });
  if (!slot || ![1, 2, 3].includes(slot.slot) || !slot.member)
    throw new OperatorError("Email is not an authorized roster administrator.");
  const existing = await tx.user.findFirst({
    where: { OR: [{ emailNormalized: email }, { memberId: slot.memberId }] },
    select: { status: true },
  });
  if (existing)
    throw new OperatorError(
      existing.status === "suspended"
        ? "Suspended administrator cannot be bootstrapped."
        : "An account already uses this email or roster member. Bootstrap cannot overwrite or relink accounts.",
    );
  return slot;
}

export async function bootstrapAdmin(
  db: PrismaClient,
  input: { email: string; operator: string },
  apply: boolean,
  readPassword: (prompt: string) => Promise<string>,
) {
  const parsed = bootstrapInput.safeParse(input);
  if (!parsed.success)
    throw new OperatorError(
      "A valid authorized email and an operator label of 1 to 140 characters are required.",
    );
  const { email, operator } = parsed.data;
  const expected = await db.$transaction(async (tx) => {
    await verifyProvisioningRole(tx);
    return eligible(tx, email);
  });
  if (!apply) return { applied: false };

  // Never wait for terminal input or Argon2 while holding a database lock.
  let password = "";
  let confirmation = "";
  let passwordHash: string;
  try {
    password = await readPassword(
      `Initial password (${PASSWORD_MIN} to ${PASSWORD_MAX} characters): `,
    );
    confirmation = await readPassword("Confirm initial password: ");
    if (password !== confirmation)
      throw new OperatorError("Passwords do not match.");
    passwordHash = await hashPassword(password);
  } finally {
    password = "";
    confirmation = "";
  }
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(260010)`;
    await verifyProvisioningRole(tx);
    const slot = await eligible(tx, email);
    if (slot.slot !== expected.slot || slot.memberId !== expected.memberId)
      throw new OperatorError(
        "Authorized identity changed during password entry. Retry after operator review.",
      );
    const id = randomUUID();
    await tx.user.create({
      data: {
        id,
        emailNormalized: email,
        name: slot.member.name,
        memberId: slot.memberId,
        passwordHash,
        status: "approved",
        emailVerifiedAt: null,
      },
    });
    await tx.auditEvent.create({
      data: {
        id: randomUUID(),
        actorKind: "operator",
        actorLabel: operator,
        operation: "admin.bootstrap",
        entityType: "user",
        entityId: id,
        requestId: randomUUID(),
        afterValues: {
          slot: slot.slot,
          member_id: slot.memberId,
          status: "approved",
        },
      },
    });
  });
  return { applied: true };
}

export function assertAdminIdentityMatch(
  existing: Array<{ slot: number; emailNormalized: string; memberId: string }>,
  expected: Array<{ slot: number; emailNormalized: string; memberId: string }>,
) {
  if (
    existing.length !== 3 ||
    expected.length !== 3 ||
    expected.some(
      (entry) =>
        !existing.some(
          (row) =>
            row.slot === entry.slot &&
            row.emailNormalized === entry.emailNormalized &&
            row.memberId === entry.memberId,
        ),
    )
  )
    throw new OperatorError(
      "Existing administrator slots do not exactly match the manifest. No identities were changed.",
    );
}
