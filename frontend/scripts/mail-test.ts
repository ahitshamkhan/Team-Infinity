import "dotenv/config";
import nodemailer from "nodemailer";

async function main() {
  const to = process.argv[2];
  if (!to || !to.includes("@")) {
    console.error("Usage: npm run mail:test -- <recipient-email>");
    process.exit(1);
  }
  const { SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_APP_PASSWORD, SMTP_FROM } =
    process.env;
  if (!SMTP_HOST || !SMTP_USERNAME || !SMTP_APP_PASSWORD || !SMTP_FROM) {
    console.error("Missing SMTP_* settings in .env");
    process.exit(1);
  }
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT) || 587,
    secure: false,
    requireTLS: true,
    auth: { user: SMTP_USERNAME, pass: SMTP_APP_PASSWORD },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000,
  });
  try {
    await transport.sendMail({
      from: {
        name: process.env.SMTP_FROM_NAME?.trim() || "Team Infinity",
        address: SMTP_FROM,
      },
      replyTo: SMTP_FROM,
      to,
      subject: "Team Infinity: test email",
      text: "This is a test email from the Team Infinity Finance Portal.",
    });
    console.log("sent");
  } catch (err) {
    const e = err as { code?: unknown; responseCode?: unknown };
    console.error(
      [e?.code, e?.responseCode].filter(Boolean).join(" ") || "UNKNOWN",
    );
    process.exitCode = 1;
  } finally {
    transport.close();
  }
}

main().catch((e) => {
  console.error(e?.code ?? "error");
  process.exit(1);
});
