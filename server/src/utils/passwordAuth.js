import crypto from 'node:crypto';
import { normalizeEmail } from '../config/admin.js';

const SCRYPT_KEYLEN = 64;

/**
 * Compute SHA-256 hex digest for OTP hashing, email keys, and constant-time checks.
 */
export const sha256Hex = (value) =>
  crypto.createHash('sha256').update(String(value ?? '')).digest('hex');

/**
 * Derive a deterministic Firestore-safe document ID from a normalized email address.
 */
export const emailDocId = (email) => sha256Hex(normalizeEmail(email));

/**
 * Compare two strings in constant time without leaking length differences.
 */
export const constantTimeEqualText = (a, b) => {
  const hashA = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const hashB = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(hashA, hashB);
};

/**
 * Hash a plaintext password with a random 16-byte salt using scrypt.
 * @param {string} plainPassword
 * @returns {string} `${saltHex}:${derivedKeyHex}`
 */
export const hashPassword = (plainPassword) => {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plainPassword), salt, SCRYPT_KEYLEN).toString('hex');
  return `${salt}:${derived}`;
};

/**
 * Verify a plaintext password against a stored `${saltHex}:${derivedKeyHex}` hash.
 * @param {string} plainPassword
 * @param {string} storedHash
 * @returns {boolean}
 */
export const verifyPassword = (plainPassword, storedHash) => {
  if (!plainPassword || !storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const derivedBuf = crypto.scryptSync(String(plainPassword), salt, SCRYPT_KEYLEN);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
};

/**
 * Generate a cryptographically random 6-digit numeric OTP string.
 */
export const generateSixDigitOtp = () => String(crypto.randomInt(100000, 1000000));
