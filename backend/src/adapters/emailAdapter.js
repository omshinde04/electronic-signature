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
 * Active EmailAdapter resolved via EMAIL_DRIVER ("smtp" | "console").
 */
export const emailAdapter =
  env.EMAIL_DRIVER === 'smtp' ? new SmtpEmailAdapter() : new ConsoleEmailAdapter();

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

  return emailAdapter.send({ to, subject, text, html });
}
