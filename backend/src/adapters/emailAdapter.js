import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

let smtpTransport = null;

function getSmtpTransport() {
  if (!smtpTransport) {
    smtpTransport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      ...(env.SMTP_USER
        ? {
            auth: {
              user: env.SMTP_USER,
              pass: env.SMTP_PASS,
            },
          }
        : {}),
    });
  }
  return smtpTransport;
}

class SmtpEmailAdapter {
  async send({ to, subject, html, text }) {
    const transport = getSmtpTransport();
    const info = await transport.sendMail({
      from: env.EMAIL_FROM,
      to,
      subject,
      text,
      html,
    });
    logger.info('Email dispatched via SMTP', { to, subject, messageId: info.messageId });
    return { provider: 'smtp', messageId: info.messageId };
  }
}

export function parseSenderIdentity(emailFrom, fallbackName) {
  const raw = String(emailFrom || '').trim();
  const match = raw.match(/^(.*)<([^>]+)>$/);
  if (match) {
    return {
      name: match[1].trim().replace(/^["']|["']$/g, '') || fallbackName,
      email: match[2].trim(),
    };
  }
  return { name: fallbackName, email: raw };
}

export class BrevoApiEmailAdapter {
  constructor(config = {}) {
    this.apiKey = config.apiKey ?? env.BREVO_API_KEY;
    this.emailFrom = config.emailFrom ?? env.EMAIL_FROM;
    this.appName = config.appName ?? env.APP_NAME;
    this.fetchFn = config.fetchFn ?? fetch;
  }

  async send({ to, recipientName, subject, html, text }) {
    if (!this.apiKey) {
      throw new Error('BREVO_API_KEY is required when EMAIL_DRIVER=brevo');
    }
    const sender = parseSenderIdentity(this.emailFrom, this.appName);
    const response = await this.fetchFn('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': this.apiKey,
      },
      body: JSON.stringify({
        sender,
        to: [{ email: to, ...(recipientName ? { name: recipientName } : {}) }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Brevo API error (${response.status}): ${errText || response.statusText}`);
    }

    const data = await response.json().catch(() => ({}));
    logger.info('Email dispatched via Brevo HTTPS API', {
      to,
      subject,
      messageId: data?.messageId || null,
    });
    return { provider: 'brevo', messageId: data?.messageId || null };
  }
}

class ConsoleEmailAdapter {
  async send({ to, subject, text, devSigningUrl }) {
    if (env.NODE_ENV === 'development') {
      console.log(
        `\n[DEV EMAIL ADAPTER]\n  To: ${to}\n  Subject: ${subject}${
          devSigningUrl ? `\n  Signing Link: ${devSigningUrl}` : ''
        }\n`
      );
    } else if (env.NODE_ENV !== 'test') {
      logger.info('Email handled by console adapter', { to, subject });
    }
    return { provider: 'console', accepted: true, previewText: env.NODE_ENV === 'test' ? text : undefined };
  }
}

/**
 * Active EmailAdapter resolved via EMAIL_DRIVER ("brevo" | "smtp" | "console").
 */
export const emailAdapter =
  env.EMAIL_DRIVER === 'brevo'
    ? new BrevoApiEmailAdapter()
    : env.EMAIL_DRIVER === 'smtp'
      ? new SmtpEmailAdapter()
      : new ConsoleEmailAdapter();

/**
 * Sends a signing invitation or reminder email containing a magic signing link.
 */
export async function sendSigningInvitationEmail({
  to,
  recipientName,
  organizationName,
  documentTitle,
  signingUrl,
  expiresAt,
  isReminder = false,
  customMessage = '',
}) {
  const prefix = isReminder ? 'Reminder: ' : '';
  const subject = `${prefix}${organizationName} requested your signature on "${documentTitle}"`;
  const expiryText = expiresAt ? `This link expires on ${new Date(expiresAt).toUTCString()}.` : '';
  const text = [
    `Hello ${recipientName},`,
    '',
    `${organizationName} has sent you "${documentTitle}" for electronic signature.`,
    customMessage ? `Note: ${customMessage}` : '',
    '',
    `Open your secure signing link: ${signingUrl}`,
    expiryText,
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a;">
      <h2>${prefix}Signature Request</h2>
      <p>Hello ${recipientName},</p>
      <p><strong>${organizationName}</strong> has invited you to review and sign <strong>${documentTitle}</strong>.</p>
      ${customMessage ? `<p style="padding:10px;background:#f8fafc;border-left:3px solid #1d4ed8;">${customMessage}</p>` : ''}
      <p style="margin:24px 0;">
        <a href="${signingUrl}" style="background:#1d4ed8;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:600;">
          Review &amp; Sign Document
        </a>
      </p>
      <p style="font-size:12px;color:#64748b;">${expiryText}</p>
    </div>
  `;

  return emailAdapter.send({
    to,
    recipientName,
    subject,
    text,
    html,
    devSigningUrl: signingUrl,
  });
}

/**
 * Sends a completion notice email once all recipients have signed.
 */
export async function sendDocumentCompletedEmail({ to, recipientName, organizationName, documentTitle }) {
  const subject = `Completed: "${documentTitle}" has been signed by all parties`;
  const text = `Hello ${recipientName},\n\n"${documentTitle}" from ${organizationName} has been completed by all required signers.`;
  const html = `<p>Hello ${recipientName},</p><p><strong>${documentTitle}</strong> from <strong>${organizationName}</strong> has been completed by all required signers.</p>`;

  return emailAdapter.send({ to, recipientName, subject, text, html });
}
