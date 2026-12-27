import crypto from 'node:crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

/**
 * Hashes a plaintext password using Argon2id.
 */
export async function hashPassword(password) {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
}

/**
 * Verifies a plaintext password against an Argon2id hash.
 */
export async function verifyPassword(hash, password) {
  return argon2.verify(hash, password);
}

/**
 * Computes a deterministic SHA-256 hex digest for tokens and API keys.
 */
export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

/**
 * Generates a cryptographically secure random hex token.
 */
export function randomTokenHex(byteLength = 32) {
  return crypto.randomBytes(byteLength).toString('hex');
}

/**
 * Signs a short-lived JWT access token for authenticated platform users.
 */
export function signAccessToken(payload) {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: '15m',
    issuer: 'arobix-sign',
  });
}

/**
 * Verifies and decodes an access token JWT.
 */
export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, {
    issuer: 'arobix-sign',
  });
}

/**
 * Produces a URL-safe organization slug with a random suffix for uniqueness.
 */
export function createOrgSlug(name) {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'org';
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base}-${suffix}`;
}
