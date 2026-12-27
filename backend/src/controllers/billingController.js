import {
  getBillingOverview,
  initiateProPlanCheckout,
  applyVerifiedBillingWebhook,
} from '../services/billingService.js';
import {
  verifyRazorpayWebhookSignature,
  verifyStripeWebhookSignature,
} from '../adapters/billingAdapter.js';
import { AppError } from '../utils/appError.js';

export async function getBillingController(req, res, next) {
  try {
    const overview = await getBillingOverview(req.auth.organizationId);
    res.status(200).json({ success: true, data: overview });
  } catch (err) {
    next(err);
  }
}

export async function checkoutProPlanController(req, res, next) {
  try {
    const result = await initiateProPlanCheckout(req.auth.organizationId);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function razorpayWebhookController(req, res, next) {
  try {
    const signature = req.get('x-razorpay-signature');
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const valid = verifyRazorpayWebhookSignature(req.body, signature, secret);
    if (!valid) {
      throw new AppError(401, 'Invalid Razorpay webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
    }

    const payload = JSON.parse(req.body.toString('utf8'));
    const subEntity = payload?.payload?.subscription?.entity || {};
    const paymentEntity = payload?.payload?.payment?.entity || {};

    const result = await applyVerifiedBillingWebhook({
      providerName: 'razorpay',
      eventType: payload.event || 'subscription.activated',
      organizationId: subEntity.notes?.organizationId || payload.notes?.organizationId,
      providerCustomerId: subEntity.customer_id || paymentEntity.customer_id || null,
      providerSubscriptionId: subEntity.id || null,
      providerInvoiceId: paymentEntity.invoice_id || paymentEntity.id || payload.id || null,
      amountPaise: paymentEntity.amount || 0,
      currency: paymentEntity.currency || 'INR',
    });

    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function stripeWebhookController(req, res, next) {
  try {
    const signature = req.get('stripe-signature');
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    const valid = verifyStripeWebhookSignature(req.body, signature, secret);
    if (!valid) {
      throw new AppError(401, 'Invalid Stripe webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
    }

    const event = JSON.parse(req.body.toString('utf8'));
    const obj = event?.data?.object || {};

    const result = await applyVerifiedBillingWebhook({
      providerName: 'stripe',
      eventType: event.type || 'invoice.paid',
      organizationId: obj.metadata?.organizationId,
      providerCustomerId: obj.customer || null,
      providerSubscriptionId: obj.subscription || obj.id || null,
      providerInvoiceId: obj.id || event.id || null,
      amountPaise: obj.amount_paid || 0,
      currency: String(obj.currency || 'inr').toUpperCase(),
    });

    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}
