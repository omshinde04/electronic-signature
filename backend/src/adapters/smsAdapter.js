import { env } from '../config/env.js';
import { AppError } from '../utils/appError.js';
import { logger } from '../utils/logger.js';

class SandboxSmsAdapter {
  async sendOtp({ phone, code, documentTitle }) {
    if (env.NODE_ENV === 'development') {
      console.log(`\n[DEV SANDBOX SMS OTP] Phone: ${phone} | Code: ${code} | Doc: ${documentTitle}\n`);
    } else if (env.NODE_ENV !== 'test') {
      logger.info('Sandbox SMS OTP dispatched', { phoneLast4: phone.slice(-4) });
    }
    return {
      provider: 'sandbox',
      mode: 'sandbox',
      delivered: true,
      note: 'Sandbox SMS adapter active (live telecom delivery requires DLT registration & provider credentials).',
    };
  }
}

class Msg91SmsAdapter {
  async sendOtp() {
    if (!process.env.MSG91_AUTH_KEY || !process.env.MSG91_TEMPLATE_ID) {
      throw new AppError(
        503,
        'MSG91 SMS provider is not configured (requires DLT Template ID & Auth Key)',
        'SMS_PROVIDER_UNCONFIGURED'
      );
    }
    throw new AppError(501, 'Live MSG91 transport requires verified DLT credentials', 'SMS_PROVIDER_UNCONFIGURED');
  }
}

class TwilioSmsAdapter {
  async sendOtp() {
    if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN) {
      throw new AppError(
        503,
        'Twilio SMS provider is not configured',
        'SMS_PROVIDER_UNCONFIGURED'
      );
    }
    throw new AppError(501, 'Live Twilio transport requires active credentials', 'SMS_PROVIDER_UNCONFIGURED');
  }
}

/**
 * Active SMS OTP adapter resolved via SMS_DRIVER ("sandbox" | "msg91" | "twilio").
 */
export const smsAdapter =
  env.SMS_DRIVER === 'msg91'
    ? new Msg91SmsAdapter()
    : env.SMS_DRIVER === 'twilio'
      ? new TwilioSmsAdapter()
      : new SandboxSmsAdapter();
