import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from '../utils/appError.js';

function timingSafeHexEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies Razorpay X-Razorpay-Signature (HMAC-SHA256 over unparsed raw body).
 */
export function verifyRazorpayWebhookSignature(rawBodyBuffer, signatureHeader, secret) {
  if (!secret) {
    throw new AppError(503, 'RAZORPAY_WEBHOOK_SECRET is not configured', 'BILLING_WEBHOOK_UNCONFIGURED');
  }
  const expected = crypto.createHmac('sha256', secret).update(rawBodyBuffer).digest('hex');
  return timingSafeHexEqual(expected, signatureHeader);
}

/**
 * Verifies Stripe Stripe-Signature (t=timestamp,v1=hmac over `${t}.${rawBody}`) with replay tolerance.
 */
export function verifyStripeWebhookSignature(
  rawBodyBuffer,
  signatureHeader,
  secret,
  toleranceSeconds = 300
) {
  if (!secret) {
    throw new AppError(503, 'STRIPE_WEBHOOK_SECRET is not configured', 'BILLING_WEBHOOK_UNCONFIGURED');
  }
  if (!signatureHeader || typeof signatureHeader !== 'string') return false;

  const parts = Object.fromEntries(
    signatureHeader.split(',').map((pair) => {
      const [k, ...rest] = pair.split('=');
      return [k.trim(), rest.join('=').trim()];
    })
  );

  const timestamp = Number(parts.t);
  const v1 = parts.v1;
  if (!timestamp || !v1) return false;

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    return false;
  }

  const signedPayload = `${timestamp}.${rawBodyBuffer.toString('utf8')}`;
  const expected = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
  return timingSafeHexEqual(expected, v1);
}

/**
 * Returns honest configuration metadata for the active billing provider adapter.
 */
export function getBillingAdapterStatus() {
  const driver = env.BILLING_DRIVER;
  const razorpayConfigured = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY);

  return {
    driver,
    liveCheckoutAvailable:
      (driver === 'razorpay' && razorpayConfigured) ||
      (driver === 'stripe' && stripeConfigured),
    note:
      driver === 'sandbox'
        ? 'Sandbox billing adapter active. Trial & monthly usage-limit enforcement is live; real paid upgrades require client Razorpay or Stripe merchant credentials.'
        : `Configured for ${driver} provider.`,
  };
}
