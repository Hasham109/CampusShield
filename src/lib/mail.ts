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
  send(msg: { to: string; subject: string; body: string; from: string }): Promise<void>;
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
      subject: msg.subject,
      text: msg.body,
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
  const to = assertSafeEmailHeader(input.to, "recipient");
  const subject = assertSafeEmailHeader(input.subject, "subject");
  const row = await prisma.notificationOutbox.create({
    data: {
      type: input.type,
      recipient: to,
      subject,
      body: input.sensitive ? "[sensitive content - delivered directly, not stored]" : input.body,
    },
  });
  try {
    await transport().send({ to, subject, body: input.body, from: env().EMAIL_FROM });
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
      await transport().send({
        to: assertSafeEmailHeader(r.recipient, "recipient"),
        subject: assertSafeEmailHeader(r.subject, "subject"),
        body: r.body,
        from: env().EMAIL_FROM,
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
