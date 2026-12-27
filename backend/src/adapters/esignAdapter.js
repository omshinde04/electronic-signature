import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from '../utils/appError.js';

/**
 * Returns honest CCA Aadhaar eSign provider readiness and onboarding checklist.
 */
export function getEsignProviderStatus() {
  const driver = env.ESIGN_DRIVER;
  const aspId = process.env.ESIGN_ASP_ID || '';
  const espUrl = process.env.ESIGN_ESP_URL || '';
  const hasCertConfig = Boolean(
    aspId && espUrl && process.env.ESIGN_PRIVATE_KEY_PATH && process.env.ESIGN_ESP_PUBLIC_CERT_PATH
  );

  return {
    driver,
    model: 'CCA eSign Service Model (ASP -> Licensed ESP/CA)',
    liveReady: ['protean', 'emudhra'].includes(driver) && hasCertConfig,
    credentialsPresent: {
      aspId: Boolean(aspId),
      espUrl: Boolean(espUrl),
      aspPrivateKey: Boolean(process.env.ESIGN_PRIVATE_KEY_PATH),
      espPublicCert: Boolean(process.env.ESIGN_ESP_PUBLIC_CERT_PATH),
    },
    onboardingRequirements: [
      'Select one CCA-licensed ESP (e.g., Protean / eMudhra) and execute ASP agreement.',
      'Obtain assigned aspId and sandbox/production gateway endpoints.',
      'Generate ASP RSA/ECC keypair and exchange X.509 public certificates with ESP.',
      'Whitelist backend server static IP(s) and HTTPS callback URL with the ESP.',
    ],
    disclaimer:
      'Aadhaar eSign is executed exclusively by a licensed ESP. Drawn or typed signatures are never represented as Aadhaar eSign.',
  };
}

class PendingOnboardingEsignAdapter {
  async initiateSigning() {
    throw new AppError(
      503,
      'Aadhaar eSign requires an authorized CCA ESP onboarding (aspId, X.509 certificate exchange, and IP whitelisting). Production eSign is never simulated.',
      'ESIGN_PROVIDER_ONBOARDING_REQUIRED',
      { provider: getEsignProviderStatus() }
    );
  }

  async verifyCallback() {
    throw new AppError(
      503,
      'Cannot validate Aadhaar eSign callbacks while provider onboarding is pending',
      'ESIGN_PROVIDER_ONBOARDING_REQUIRED'
    );
  }
}

class SandboxBoundaryEsignAdapter {
  async initiateSigning({ txnRef, inputDocSha256, callbackUrl }) {
    return {
      mode: 'sandbox',
      providerName: 'sandbox_cca_boundary',
      txnRef,
      inputDocSha256,
      callbackUrl,
      ccaRequestPreview: {
        ver: '2.1',
        txn: txnRef,
        hashAlgorithm: 'SHA256',
        docType: 'PDF',
        note: 'Sandbox boundary only: awaits genuine licensed ESP redirect/callback; never auto-completes Aadhaar eSign.',
      },
    };
  }

  async verifyCallback(rawBodyBuffer, headers) {
    const secret = process.env.ESIGN_CALLBACK_HMAC_SECRET;
    if (!secret) {
      throw new AppError(
        503,
        'ESIGN_CALLBACK_HMAC_SECRET is not configured for sandbox callback verification',
        'ESIGN_CALLBACK_UNCONFIGURED'
      );
    }

    const providedSig = String(headers['x-esign-signature'] || '');
    const expectedSig = crypto.createHmac('sha256', secret).update(rawBodyBuffer).digest('hex');

    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length === 0 || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new AppError(401, 'Invalid eSign provider callback signature', 'INVALID_ESIGN_CALLBACK');
    }

    const parsed = JSON.parse(rawBodyBuffer.toString('utf8'));
    return {
      txnRef: parsed.txnRef,
      status: parsed.status,
      responseCode: parsed.responseCode || '000',
      certSubject: parsed.certSubject || null,
      sanitizedMeta: {
        provider: 'sandbox_cca_boundary',
        responseCode: parsed.responseCode || null,
        hasSignedPayload: Boolean(parsed.signedDocSha256),
      },
    };
  }
}

class LicensedEspPlaceholderAdapter {
  async initiateSigning() {
    throw new AppError(
      503,
      `Selected ESP driver (${env.ESIGN_DRIVER}) requires live aspId, ASP private key, and ESP public certificate configured by the Client.`,
      'ESIGN_PROVIDER_CREDENTIALS_MISSING',
      { provider: getEsignProviderStatus() }
    );
  }

  async verifyCallback() {
    throw new AppError(
      503,
      `Selected ESP driver (${env.ESIGN_DRIVER}) requires ESP X.509 public certificate to verify XML-DSig callbacks.`,
      'ESIGN_PROVIDER_CREDENTIALS_MISSING'
    );
  }
}

/**
 * Active Aadhaar eSign adapter resolved from ESIGN_DRIVER.
 */
export const esignAdapter =
  env.ESIGN_DRIVER === 'sandbox'
    ? new SandboxBoundaryEsignAdapter()
    : ['protean', 'emudhra'].includes(env.ESIGN_DRIVER)
      ? new LicensedEspPlaceholderAdapter()
      : new PendingOnboardingEsignAdapter();
