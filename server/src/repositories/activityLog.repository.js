import { BaseRepository } from './base.repository.js';

/**
 * Safely convert supported timestamp values (Date, ISO string, number, Firestore Timestamp)
 * to epoch milliseconds for reliable sorting.
 */
export const toEpochMillis = (value) => {
  if (!value) return 0;
  if (typeof value?.toDate === 'function') return value.toDate().getTime();
  if (typeof value?._seconds === 'number') return value._seconds * 1000;
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? 0 : ms;
};

/**
 * Safely normalize timestamp values to ISO-8601 strings.
 */
export const toIsoTimestamp = (value) => {
  const ms = toEpochMillis(value);
  return ms > 0 ? new Date(ms).toISOString() : null;
};

/**
 * Repository managing the dedicated `admin_activity_logs` Firestore collection.
 * Kept strictly separate from `notifications` so administrative audit history stays
 * independent of user notification feeds.
 */
export class ActivityLogRepository extends BaseRepository {
  constructor() {
    super('admin_activity_logs');
  }

  /**
   * Persist a new admin audit log entry.
   * @param {Object} entry
   */
  async createLog(entry) {
    const payload = {
      ...entry,
      createdAt: entry.createdAt || new Date().toISOString(),
    };
    return this.create(payload);
  }

  /**
   * Query admin activity logs newest-first with optional filtering.
   * Performs filtering and sorting in memory to avoid Firestore composite index coupling.
   *
   * @param {{ category?: string, action?: string, actorId?: string, search?: string, limit?: number }} options
   */
  async findLogs({ category, action, actorId, search, limit = 100 } = {}) {
    const all = await this.findAll();

    const normalizedCategory =
      typeof category === 'string' && category.trim() && category.trim().toLowerCase() !== 'all'
        ? category.trim().toLowerCase()
        : null;

    const normalizedAction =
      typeof action === 'string' && action.trim() && action.trim().toLowerCase() !== 'all'
        ? action.trim().toLowerCase()
        : null;

    const normalizedActorId =
      typeof actorId === 'string' && actorId.trim() ? actorId.trim() : null;

    const searchTerm =
      typeof search === 'string' && search.trim() ? search.trim().toLowerCase() : null;

    const numericLimit = Number(limit);
    const parsedLimit =
      Number.isFinite(numericLimit) && numericLimit > 0 ? Math.min(numericLimit, 500) : 100;

    const normalized = all.map((entry) => ({
      ...entry,
      createdAt: toIsoTimestamp(entry.createdAt) || entry.createdAt || null,
    }));

    normalized.sort((a, b) => toEpochMillis(b.createdAt) - toEpochMillis(a.createdAt));

    const stats = {
      total: normalized.length,
      byCategory: normalized.reduce((acc, item) => {
        const key = String(item.category || 'system').toLowerCase();
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {}),
    };

    const filtered = normalized.filter((entry) => {
      if (normalizedCategory && String(entry.category || '').toLowerCase() !== normalizedCategory) {
        return false;
      }
      if (normalizedAction && String(entry.action || '').toLowerCase() !== normalizedAction) {
        return false;
      }
      if (
        normalizedActorId &&
        String(entry.actor?.uid || entry.actorId || '') !== normalizedActorId
      ) {
        return false;
      }
      if (searchTerm) {
        const haystack = [
          entry.action,
          entry.category,
          entry.summary,
          entry.targetType,
          entry.targetId,
          entry.targetLabel,
          entry.actor?.name,
          entry.actor?.email,
          entry.actor?.uid,
          JSON.stringify(entry.details || {}),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();

        if (!haystack.includes(searchTerm)) {
          return false;
        }
      }
      return true;
    });

    return {
      logs: filtered.slice(0, parsedLimit),
      totalMatched: filtered.length,
      stats,
    };
  }
}

export const activityLogRepository = new ActivityLogRepository();
