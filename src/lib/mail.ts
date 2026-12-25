import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import nodemailer, { type Transporter } from "nodemailer";
import { prisma } from "./db";
import { env } from "./env";

export type MailInput = {
  type: string;
  to: string;
  subject: string;
  body: string;
  /** Sensitive bodies (OTP, reset links) are delivered immediately and never persisted in the outbox. */
  sensitive?: boolean;
};

export interface MailTransport {
  send(msg: {
    to: string;
    subject: string;
    body: string;
    html?: string;
    from: string;
    replyTo?: string;
    refId?: string;
  }): Promise<void>;
}

export const DEV_MAIL_DIR = path.join(process.cwd(), "storage", "dev-mail");

export function assertSafeEmailHeader(value: string, label: string): string {
  if (/[\r\n\0]/.test(value)) {
    throw new Error(`Invalid ${label}: newline characters are not permitted`);
  }
  return value.trim();
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function antiPhishingNotice(): string {
  return `\n\n---\nOfficial portal: ${env().APP_URL}\nSecurity notice: Never share your password, OTP code, or password-reset link. CampusShield staff will never ask for them.`;
}

/**
 * Renders a crisp, spam-filter-friendly multipart HTML email using only escaped text
 * and inline styles (no external images, tracking pixels, or scripts).
 */
export function renderHtmlEmail(input: { type: string; subject: string; body: string }): string {
  const [rawMain, rawNotice] = input.body.split("\n\n---\n");
  const safeSubject = escapeHtml(input.subject);
  const appUrl = escapeHtml(env().APP_URL);

  const otpMatch = input.type.startsWith("OTP_") ? /\b(\d{6})\b/.exec(rawMain) : null;
  const resetMatch =
    input.type === "PASSWORD_RESET" ? /(https?:\/\/[^\s]+\/reset-password\?token=[A-Za-z0-9_-]+)/.exec(rawMain) : null;

  const paragraphs = rawMain
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p style="margin:0 0 14px;color:#334155;font-size:15px;line-height:1.6;">${escapeHtml(line)}</p>`)
    .join("");

  const highlightBlock = otpMatch
    ? `<div style="margin:20px 0;padding:16px 20px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:10px;text-align:center;">
         <div style="font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#475569;margin-bottom:6px;">One-Time Verification Code</div>
         <div style="font-family:'Courier New',Courier,monospace;font-size:30px;font-weight:700;letter-spacing:8px;color:#0f172a;">${escapeHtml(otpMatch[1])}</div>
       </div>`
    : resetMatch
      ? `<div style="margin:20px 0;text-align:center;">
           <a href="${escapeHtml(resetMatch[1])}" style="display:inline-block;padding:12px 24px;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;border-radius:8px;">Reset CampusShield Password</a>
         </div>`
      : "";

  const noticeHtml = rawNotice
    ? rawNotice
        .split(/\n+/)
        .map((line) => `<div style="margin:0 0 4px;">${escapeHtml(line)}</div>`)
        .join("")
    : `<div>Official portal: ${appUrl}</div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeSubject}</title></head>
<body style="margin:0;padding:24px 12px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background:#0f172a;padding:18px 24px;color:#ffffff;">
        <div style="font-size:16px;font-weight:700;letter-spacing:0.2px;">CampusShield</div>
        <div style="font-size:12px;color:#94a3b8;margin-top:2px;">University &amp; Hostel Complaint Management Portal</div>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <h1 style="margin:0 0 16px;font-size:18px;font-weight:700;color:#0f172a;line-height:1.35;">${safeSubject}</h1>
        ${paragraphs}
        ${highlightBlock}
      </td>
    </tr>
    <tr>
      <td style="padding:16px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;line-height:1.5;">
        ${noticeHtml}
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/** Development-only "mail catcher": writes messages to storage/dev-mail instead of sending. */
const devTransport: MailTransport = {
  async send(msg) {
    await mkdir(DEV_MAIL_DIR, { recursive: true });
    const file = path.join(DEV_MAIL_DIR, `${Date.now()}-${randomUUID()}.json`);
    await writeFile(file, JSON.stringify({ ...msg, at: new Date().toISOString() }, null, 2));
  },
};

let smtpClient: Transporter | null = null;
function getSmtpClient() {
  if (smtpClient) return smtpClient;
  const cfg = env();
  const port = cfg.SMTP_PORT!;
  const secure = cfg.SMTP_SECURE ? cfg.SMTP_SECURE === "true" : port === 465;
  smtpClient = nodemailer.createTransport({
    host: cfg.SMTP_HOST!,
    port,
    secure,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    tls: { minVersion: "TLSv1.2" },
    auth: {
      user: cfg.SMTP_USER!,
      pass: cfg.SMTP_PASSWORD!,
    },
  });
  return smtpClient;
}

const smtpTransport: MailTransport = {
  async send(msg) {
    await getSmtpClient().sendMail({
      from: msg.from,
      to: msg.to,
      replyTo: msg.replyTo || undefined,
      subject: msg.subject,
      text: msg.body,
      html: msg.html,
      headers: {
        "Auto-Submitted": "auto-generated",
        ...(msg.refId ? { "X-Entity-Ref-ID": msg.refId } : {}),
      },
    });
  },
};

let override: MailTransport | null = null;
export function setMailTransportForTests(t: MailTransport | null) {
  override = t;
}
function transport(): MailTransport {
  if (override) return override;
  return env().EMAIL_PROVIDER === "smtp" ? smtpTransport : devTransport;
}

/** Queue + attempt delivery. Rejects header injection; records delivery outcomes honestly. */
export async function sendMail(input: MailInput): Promise<{ id: string; status: "SENT" | "FAILED" }> {
  const cfg = env();
  const to = assertSafeEmailHeader(input.to, "recipient");
  const subject = assertSafeEmailHeader(input.subject, "subject");
  const from = assertSafeEmailHeader(cfg.EMAIL_FROM, "from");
  const replyTo = cfg.SMTP_REPLY_TO ? assertSafeEmailHeader(cfg.SMTP_REPLY_TO, "replyTo") : undefined;
  const html = renderHtmlEmail({ type: input.type, subject, body: input.body });
  const row = await prisma.notificationOutbox.create({
    data: {
      type: input.type,
      recipient: to,
      subject,
      body: input.sensitive ? "[sensitive content - delivered directly, not stored]" : input.body,
    },
  });
  try {
    await transport().send({ to, subject, body: input.body, html, from, replyTo, refId: row.id });
    await prisma.notificationOutbox.update({
      where: { id: row.id },
      data: { status: "SENT", sentAt: new Date(), attemptCount: 1 },
    });
    return { id: row.id, status: "SENT" };
  } catch (e) {
    await prisma.notificationOutbox.update({
      where: { id: row.id },
      data: {
        status: "FAILED",
        attemptCount: 1,
        lastError: (e as Error).message.slice(0, 300),
        nextAttemptAt: new Date(Date.now() + 5 * 60_000),
      },
    });
    return { id: row.id, status: "FAILED" };
  }
}

/** Retry failed non-sensitive messages (call from a cron/Admin action). */
export async function retryFailedMail(limit = 20): Promise<number> {
  const rows = await prisma.notificationOutbox.findMany({
    where: {
      status: "FAILED",
      attemptCount: { lt: 5 },
      nextAttemptAt: { lte: new Date() },
      NOT: { body: { startsWith: "[sensitive" } },
    },
    take: limit,
  });
  let sent = 0;
  for (const r of rows) {
    try {
      const cfg = env();
      await transport().send({
        to: assertSafeEmailHeader(r.recipient, "recipient"),
        subject: assertSafeEmailHeader(r.subject, "subject"),
        body: r.body,
        html: renderHtmlEmail({ type: r.type, subject: r.subject, body: r.body }),
        from: assertSafeEmailHeader(cfg.EMAIL_FROM, "from"),
        replyTo: cfg.SMTP_REPLY_TO ? assertSafeEmailHeader(cfg.SMTP_REPLY_TO, "replyTo") : undefined,
        refId: r.id,
      });
      await prisma.notificationOutbox.update({
        where: { id: r.id },
        data: { status: "SENT", sentAt: new Date(), attemptCount: { increment: 1 } },
      });
      sent++;
    } catch (e) {
      await prisma.notificationOutbox.update({
        where: { id: r.id },
        data: {
          attemptCount: { increment: 1 },
          lastError: (e as Error).message.slice(0, 300),
          nextAttemptAt: new Date(Date.now() + 15 * 60_000),
        },
      });
    }
  }
  return sent;
}
