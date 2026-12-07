/**
 * Shared Cloud Firestore resilience layer:
 * - Short-TTL read caching + write-through invalidation to slash Spark quota consumption
 * - Concurrent read coalescing so parallel dashboard requests hit Firestore once
 * - Stale-cache fallback and uniform detection when gRPC 8 RESOURCE_EXHAUSTED occurs
 */

const COLLECTION_TTL_MS = {
  users: 15_000,
  auth_credentials: 5_000,
  password_reset_otps: 0,
  notifications: 15_000,
  events: 20_000,
  venues: 60_000,
  registrations: 15_000,
  admin_activity_logs: 30_000,
  expenses: 30_000,
  incomes: 30_000,
  feedbacks: 30_000,
};

const DEFAULT_TTL_MS = 15_000;
const STALE_MAX_AGE_MS = 15 * 60_000;
const MAX_CACHE_ENTRIES = 500;
const FIRESTORE_OP_TIMEOUT_MS = 5_500;
const QUOTA_COOLDOWN_MS = 30_000;

const freshCache = new Map();
const staleCache = new Map();
const inflightReads = new Map();
let quotaCooldownUntil = 0;

export const isQuotaExceededError = (err) => {
  if (!err) return false;
  if (err.code === 8 || err.code === 'resource-exhausted' || err.code === 'RESOURCE_EXHAUSTED') {
    return true;
  }
  const msg = `${err.message || ''} ${err.details || ''}`.toLowerCase();
  return msg.includes('resource_exhausted') || msg.includes('quota exceeded');
};

export const isQuotaOrTimeoutError = (err) =>
  isQuotaExceededError(err) || Boolean(err?.isFirestoreTimeout);

export const isQuotaCooldownActive = () => Date.now() < quotaCooldownUntil;

export const markQuotaExceeded = (durationMs = QUOTA_COOLDOWN_MS) => {
  quotaCooldownUntil = Math.max(quotaCooldownUntil, Date.now() + durationMs);
};

export const clearQuotaCooldown = () => {
  quotaCooldownUntil = 0;
};

export const createQuotaExceededError = (
  message = '8 RESOURCE_EXHAUSTED: Firestore daily quota cooldown active.'
) => {
  const err = new Error(message);
  err.code = 8;
  err.isQuotaCooldown = true;
  return err;
};

export const withFirestoreTimeout = (promise, timeoutMs = FIRESTORE_OP_TIMEOUT_MS, label = 'Firestore operation') => {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${timeoutMs}ms`);
      err.statusCode = 503;
      err.isFirestoreTimeout = true;
      err.details = { code: 'FIRESTORE_TIMEOUT' };
      reject(err);
    }, timeoutMs);
  });

  return Promise.race([Promise.resolve(promise), timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
};

const getTtlForCollection = (collection) => COLLECTION_TTL_MS[collection] ?? DEFAULT_TTL_MS;

const cloneValue = (val) => {
  if (val === null || val === undefined || typeof val !== 'object') {
    return val;
  }
  if (val instanceof Date) {
    return new Date(val.getTime());
  }
  if (typeof val.toDate === 'function') {
    return val;
  }
  if (Array.isArray(val)) {
    return val.map(cloneValue);
  }
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    out[k] = cloneValue(v);
  }
  return out;
};

const trimMap = (map) => {
  while (map.size > MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    map.delete(oldestKey);
  }
};

export const docCacheKey = (collection, id) => `doc:${collection}:${id}`;

export const queryCacheKey = (collection, filters = [], options = {}) =>
  `query:${collection}:${JSON.stringify({ filters, options })}`;

export const getCachedValue = (collection, key) => {
  if (getTtlForCollection(collection) <= 0) return undefined;
  const entry = freshCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    freshCache.delete(key);
    return undefined;
  }
  return cloneValue(entry.value);
};

export const getStaleValue = (key) => {
  const entry = staleCache.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.storedAt > STALE_MAX_AGE_MS) {
    staleCache.delete(key);
    return undefined;
  }
  return cloneValue(entry.value);
};

export const setCachedValue = (collection, key, value) => {
  const ttl = getTtlForCollection(collection);
  if (ttl <= 0) {
    freshCache.delete(key);
    staleCache.delete(key);
    return;
  }
  const now = Date.now();
  const cloned = cloneValue(value);

  freshCache.delete(key);
  freshCache.set(key, { value: cloned, expiresAt: now + ttl });
  trimMap(freshCache);

  staleCache.delete(key);
  staleCache.set(key, { value: cloned, storedAt: now });
  trimMap(staleCache);
};

export const invalidateCollectionCache = (collection, docId = null) => {
  const queryPrefix = `query:${collection}:`;
  for (const key of [...freshCache.keys()]) {
    if (key.startsWith(queryPrefix) || (docId && key === docCacheKey(collection, docId))) {
      freshCache.delete(key);
    }
  }
  if (!docId) {
    const docPrefix = `doc:${collection}:`;
    for (const key of [...freshCache.keys()]) {
      if (key.startsWith(docPrefix)) {
        freshCache.delete(key);
      }
    }
  }
};

export const coalesceRead = (key, loader) => {
  if (inflightReads.has(key)) {
    return inflightReads.get(key);
  }
  const promise = Promise.resolve()
    .then(loader)
    .finally(() => {
      if (inflightReads.get(key) === promise) {
        inflightReads.delete(key);
      }
    });
  inflightReads.set(key, promise);
  return promise;
};

export const clearAllFirestoreCaches = () => {
  freshCache.clear();
  staleCache.clear();
  inflightReads.clear();
  clearQuotaCooldown();
};
