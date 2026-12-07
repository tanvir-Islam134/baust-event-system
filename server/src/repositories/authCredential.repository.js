import { BaseRepository } from './base.repository.js';
import { emailDocId } from '../utils/passwordAuth.js';
import { normalizeEmail } from '../config/admin.js';
import { invalidateCollectionCache, clearQuotaCooldown } from '../utils/firestoreResilience.js';

export class AuthCredentialRepository extends BaseRepository {
  constructor() {
    super('auth_credentials');
  }

  /**
   * Look up private password credential record by normalized email.
   * @param {string} email
   */
  async findByEmail(email) {
    const normalized = normalizeEmail(email);
    if (!normalized) return null;
    return this.findById(emailDocId(normalized));
  }

  /**
   * Create or update a user's password credential keyed by email hash.
   * Stored outside the `users` collection so password hashes never appear in user listings.
   */
  async savePasswordHash(email, uid, passwordHash) {
    const normalized = normalizeEmail(email);
    const docId = emailDocId(normalized);
    const existing = await this.findById(docId);
    if (existing) {
      return this.update(docId, {
        uid: uid || existing.uid,
        email: normalized,
        passwordHash,
      });
    }
    return this.create(
      {
        uid,
        email: normalized,
        passwordHash,
      },
      docId
    );
  }
}

export class PasswordResetOtpRepository extends BaseRepository {
  constructor() {
    super('password_reset_otps');
  }

  async findByEmail(email) {
    const normalized = normalizeEmail(email);
    if (!normalized) return null;
    const docId = emailDocId(normalized);
    invalidateCollectionCache(this.collectionName, docId);
    return this.findById(docId);
  }

  async saveOtp(email, payload) {
    const normalized = normalizeEmail(email);
    const docId = emailDocId(normalized);
    const now = new Date();
    const record = {
      ...payload,
      email: normalized,
      createdAt: now,
      updatedAt: now,
    };
    await this.collection.doc(docId).set(record);
    clearQuotaCooldown();
    invalidateCollectionCache(this.collectionName, docId);
    return { id: docId, ...record };
  }

  async updateOtp(email, patch) {
    const normalized = normalizeEmail(email);
    const docId = emailDocId(normalized);
    const nextPatch = { ...patch, updatedAt: new Date() };
    await this.collection.doc(docId).set(nextPatch, { merge: true });
    clearQuotaCooldown();
    invalidateCollectionCache(this.collectionName, docId);
    return true;
  }
}

export const authCredentialRepository = new AuthCredentialRepository();
export const passwordResetOtpRepository = new PasswordResetOtpRepository();
