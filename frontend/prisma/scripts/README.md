# Administrator account bootstrap

Run commands from `frontend/`. Bootstrap uses only an existing authorized email
and its provisioned roster member. It does not provision or replace identities.

Configure `PROVISIONING_DATABASE_URL` privately for `cfp_provisioning`. Bootstrap
does not fall back to `DATABASE_URL`. It checks effective permissions before
prompting and again inside the write transaction. The role must have roster
reads, user SELECT/INSERT and audit SELECT/INSERT. It must not be a superuser,
create roles/databases/schema objects, bypass RLS, create sessions, edit audit
history or mutate financial records. The existing provisioning grants suffice;
do not broaden them to make bootstrap pass.

For each of the three provisioned administrator emails, replace the placeholders:

```powershell
# Validate identity and database permissions, with no password prompt or writes.
npx.cmd tsx prisma/scripts/cli.ts admins bootstrap --email "AUTHORIZED_EMAIL" --operator "YOUR_OPERATOR_LABEL"

# Create this one account after reviewing the dry run.
npx.cmd tsx prisma/scripts/cli.ts admins bootstrap --email "AUTHORIZED_EMAIL" --operator "YOUR_OPERATOR_LABEL" --apply
```

Apply requires an interactive terminal for both input and output. Enter and
confirm a unique password of 6 to 128 characters. Input is hidden, including
character count. Password arguments, pipes and redirected output are rejected.
Ctrl+C cancels. Never put passwords in manifests, shell arguments or logs.
The operator label is nonsecret and becomes the audit actor label.

The command creates an approved, linked user with an Argon2id password hash and
an `admin.bootstrap` audit event in one transaction. Email verification stays
pending. It creates no session and sends no email. Duplicate accounts,
conflicting links, suspended accounts and changes to the reserved identity
during password entry are rejected. Repeating bootstrap never resets a password
or restores an account. Use the existing recovery or operator lifecycle flow for
an existing account.

Convey the initial password privately as required by the approved identity
contract. The administrator then opens `/login`, enters the exact authorized
email and password, and completes the six digit email code at `/verify`. The
first successful admin OTP verifies the email and creates the session. Every
subsequent admin login still requires OTP. Runtime Gmail SMTP and the distinct
JWT, CSRF, OTP and rate limit secrets must be configured for this to work.

`admins provision` compares slot, normalized email and member ID against all
three existing identities on both dry run and apply. A different manifest fails
without changing identities. Bootstrap does not require re-running provisioning.

## Verification

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run test
npm.cmd run build
```

PostgreSQL integration tests use a random temporary schema containing only
synthetic records. Configure `TEST_DATABASE_URL` privately with permission to
create/drop that schema and assume the existing `cfp_provisioning` role. This
test credential is not a runtime or bootstrap credential. The bootstrap suite
applies the existing provisioning grants only inside the temporary schema and
cleans up that schema. SMTP is mocked. Tests cover dry run, account creation,
mandatory first login OTP, conflicts, suspension, repeated/concurrent execution,
audit rollback, identity changes during prompting and effective permissions.

Terminal tests check hidden input, cancellation, redirected streams and forbidden
password arguments. Real Gmail delivery and private password handover remain
operator checks; automated tests never bootstrap real administrators.
