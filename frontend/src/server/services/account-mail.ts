import "server-only";
import { after } from "next/server";
import { getEnv } from "../config/env";
import { getPrisma } from "../db/prisma";
import { sendNoticeEmails, type NoticeMailer } from "./mail";

type Person = { name: string; email: string };
type Db = Pick<ReturnType<typeof getPrisma>, "authorizedAdmin" | "user">;

/** Runs after the response is sent. Outside a request it just starts the work. Never throws. */
export function afterResponse(task: () => Promise<void>) {
  const safe = () =>
    task().catch(() => console.error("mail send failed: account UNKNOWN"));
  try {
    after(safe);
  } catch {
    void safe();
  }
}

/** Emails the super admin (approved user of authorized_admins slot 1) about a new request. */
export async function sendNewRequestEmail(
  applicant: Person,
  db: Db = getPrisma(),
  mailer: NoticeMailer = sendNoticeEmails,
  origin = getEnv().PUBLIC_ORIGIN,
) {
  try {
    const slot = await db.authorizedAdmin.findUnique({ where: { slot: 1 } });
    if (!slot) return;
    const admin = await db.user.findFirst({
      where: { emailNormalized: slot.emailNormalized, status: "approved" },
      select: { emailNormalized: true },
    });
    if (!admin) return;
    await mailer(
      [admin.emailNormalized],
      "New account request",
      `${applicant.name} (${applicant.email}) has verified their email and asked for an account.\n\nReview the request: ${origin}/admin/approvals`,
    );
  } catch {
    console.error("mail send failed: account UNKNOWN");
  }
}

/** Emails the applicant that their account was approved. */
export async function sendApprovedEmail(
  applicant: Person,
  mailer: NoticeMailer = sendNoticeEmails,
  origin = getEnv().PUBLIC_ORIGIN,
) {
  try {
    await mailer(
      [applicant.email],
      "Your account is approved",
      `Hello ${applicant.name},\n\nYour account is approved. You can now sign in: ${origin}/login`,
    );
  } catch {
    console.error("mail send failed: account UNKNOWN");
  }
}
