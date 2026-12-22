import "server-only";
import nodemailer from "nodemailer";
import { z } from "zod";

const smtpSchema = z.object({
  SMTP_HOST: z.literal("smtp.gmail.com"),
  SMTP_PORT: z.coerce.number().pipe(z.literal(587)),
  SMTP_USERNAME: z.email(),
  SMTP_APP_PASSWORD: z.string().min(1),
  SMTP_FROM: z.email(),
  SMTP_FROM_NAME: z.string().max(60).optional(),
  SMTP_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(10).default(10),
});
type SmtpEnv = z.infer<typeof smtpSchema>;

const BRAND = "Team Infinity";
const FOOTER = "Team Infinity Finance Portal · BEE-7B";

function loadEnv(): SmtpEnv {
  const parsed = smtpSchema.safeParse(process.env);
  if (!parsed.success)
    throw new Error("SMTP configuration is missing or invalid");
  return parsed.data;
}

function createTransport(env: SmtpEnv) {
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: false,
    requireTLS: true,
    auth: { user: env.SMTP_USERNAME, pass: env.SMTP_APP_PASSWORD },
    tls: { rejectUnauthorized: true, minVersion: "TLSv1.2" },
    connectionTimeout: env.SMTP_TIMEOUT_SECONDS * 1000,
    greetingTimeout: env.SMTP_TIMEOUT_SECONDS * 1000,
    socketTimeout: env.SMTP_TIMEOUT_SECONDS * 1000,
  });
}

function identity(env: SmtpEnv) {
  return {
    from: {
      name: env.SMTP_FROM_NAME?.trim() || BRAND,
      address: env.SMTP_FROM,
    },
    replyTo: env.SMTP_FROM,
  };
}

/** Logs one safe line: flow name and SMTP code only, never recipient, code or SMTP text. */
function logSendFailure(flow: string, err: unknown) {
  const e = err as { code?: unknown; responseCode?: unknown } | null;
  const parts = [e?.code, e?.responseCode]
    .filter((v) => typeof v === "string" || typeof v === "number")
    .map((v) => String(v).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32))
    .filter(Boolean);
  console.error(`mail send failed: ${flow} ${parts.join(" ") || "UNKNOWN"}`);
}

function esc(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function htmlShell(body: string) {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
<div style="max-width:480px;margin:0 auto;">
<div style="font-size:14px;font-weight:bold;color:#0C7F45;margin-bottom:16px;">${BRAND}</div>
${body}
<div style="margin-top:24px;font-size:12px;color:#6b7280;">${esc(FOOTER)}</div>
</div></body></html>`;
}

function otpContent(code: string) {
  const text = `Hi,\n\nYour Team Infinity verification code is ${code}.\nIt expires in 5 minutes. If you didn't request it, you can ignore this email.\n\n— Team Infinity Finance Portal`;
  const html = htmlShell(
    `<p style="margin:0 0 12px;font-size:14px;">Hi,</p>
<p style="margin:0 0 12px;font-size:14px;">Your Team Infinity verification code is:</p>
<div style="margin:0 0 16px;padding:16px;background:#f3f4f6;border-radius:6px;text-align:center;font-size:32px;font-weight:bold;letter-spacing:8px;font-family:'Courier New',monospace;">${esc(code)}</div>
<p style="margin:0;font-size:14px;">It expires in 5 minutes. If you didn't request it, you can ignore this email.</p>`,
  );
  return { text, html };
}

function noticeContent(text: string) {
  const body = text
    .split(/\n{2,}/)
    .map(
      (p) =>
        `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;">${esc(p).replace(/\n/g, "<br>")}</p>`,
    )
    .join("\n");
  return {
    text: `${text}\n\n— Team Infinity Finance Portal`,
    html: htmlShell(body),
  };
}

export type OtpMailer = (email: string, code: string) => Promise<void>;
export const sendOtp: OtpMailer = async (email, code) => {
  const env = loadEnv();
  const transport = createTransport(env);
  try {
    await transport.sendMail({
      ...identity(env),
      to: email,
      subject: `Team Infinity: your verification code is ${code}`,
      ...otpContent(code),
    });
  } catch (err) {
    logSendFailure("otp", err);
    throw err;
  } finally {
    transport.close();
  }
};

export type NoticeMailer = (
  recipients: string[],
  subject: string,
  text: string,
) => Promise<{ sent: number; failed: number }>;
/** Sends one message per recipient over a single connection. Never throws for a bad recipient. */
export const sendNoticeEmails: NoticeMailer = async (
  recipients,
  subject,
  text,
) => {
  const env = loadEnv();
  const transport = createTransport(env);
  const content = noticeContent(text);
  const fullSubject = subject.startsWith(`${BRAND}: `)
    ? subject
    : `${BRAND}: ${subject}`;
  let sent = 0;
  let failed = 0;
  try {
    for (const to of recipients) {
      try {
        await transport.sendMail({
          ...identity(env),
          to,
          subject: fullSubject,
          ...content,
        });
        sent += 1;
      } catch (err) {
        failed += 1;
        logSendFailure("notice", err);
      }
    }
  } finally {
    transport.close();
  }
  return { sent, failed };
};
