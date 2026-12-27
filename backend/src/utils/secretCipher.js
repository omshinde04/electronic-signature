import crypto from 'node:crypto';
import { env } from '../config/env.js';

const KEY_BUF = Buffer.from(env.WEBHOOK_ENCRYPTION_KEY, 'hex');

/**
 * Encrypts a plaintext secret with AES-256-GCM using WEBHOOK_ENCRYPTION_KEY.
 */
export function encryptSecret(plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY_BUF, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64url')}:${authTag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

/**
 * Decrypts an AES-256-GCM secret payload stored as iv:authTag:ciphertext.
 */
export function decryptSecret(serialized) {
  const [ivB64, tagB64, dataB64] = String(serialized || '').split(':');
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error('Malformed encrypted secret payload');
  }
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(dataB64, 'base64url');

  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY_BUF, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}
