import { activityLogRepository } from '../repositories/activityLog.repository.js';

export const ACTIVITY_CATEGORIES = [
  'event',
  'organizer',
  'user',
  'payment',
  'registration',
  'system',
];

/**
 * Recursively strip `undefined` properties so Firestore persistence never rejects nested metadata.
 */
const sanitizeDetails = (value, depth = 0) => {
  if (depth > 4 || value === undefined || typeof value === 'function' || typeof value === 'symbol') {
    return null;
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeDetails(item, depth + 1));
  }
  const clean = {};
  for (const [key, val] of Object.entries(value)) {
    if (val !== undefined) {
      clean[key] = sanitizeDetails(val, depth + 1);
    }
  }
  return clean;
};

/**
 * Extract consistent actor metadata from `req.user` or a custom actor object.
 */
const buildActorPayload = (actor = {}) => ({
  uid: actor?.uid || actor?.id || 'system',
  name: actor?.name || actor?.displayName || actor?.email || 'Administrator',
  email: actor?.email || null,
  role: actor?.role || 'admin',
});

/**
 * Record an administrative action into `admin_activity_logs`.
 * Designed to be non-blocking: failures are logged cleanly without failing the primary API action.
 *
 * @param {Object} params
 * @param {Object} [params.actor] - Express `req.user` object representing acting administrator
 * @param {string} params.action - Machine-readable action identifier (e.g. EVENT_APPROVED)
 * @param {string} [params.category='system'] - Category key (`event` | `organizer` | `user` | `payment` | `registration` | `system`)
 * @param {string|null} [params.targetType=null] - Target entity type (`event` | `user` | `registration`)
 * @param {string|null} [params.targetId=null] - Target document ID
 * @param {string|null} [params.targetLabel=null] - Human-readable label for target entity
 * @param {string} [params.summary] - Concise human-readable description of the action
 * @param {Object} [params.details={}] - Additional audit metadata / field changes
 * @param {Object} [repository=activityLogRepository] - Optional repository override for testing
 */
export const recordAdminActivity = async (
  {
    actor = {},
    action,
    category = 'system',
    targetType = null,
    targetId = null,
    targetLabel = null,
    summary,
    details = {},
  },
  repository = activityLogRepository
) => {
  try {
    const normalizedAction = String(action || 'ADMIN_ACTION').trim().toUpperCase();
    const rawCategory = String(category || 'system').trim().toLowerCase();
    const normalizedCategory = ACTIVITY_CATEGORIES.includes(rawCategory) ? rawCategory : 'system';
    const actorPayload = buildActorPayload(actor);

    const entry = {
      actorId: actorPayload.uid,
      actor: actorPayload,
      action: normalizedAction,
      category: normalizedCategory,
      targetType: targetType || null,
      targetId: targetId ? String(targetId) : null,
      targetLabel: targetLabel ? String(targetLabel) : null,
      summary:
        summary ||
        `${normalizedAction}${targetLabel ? `: ${targetLabel}` : targetId ? ` (${targetId})` : ''}`,
      details: sanitizeDetails(details) || {},
      createdAt: new Date().toISOString(),
    };

    return await repository.createLog(entry);
  } catch (err) {
    console.warn('[ActivityLogService] Failed to record admin activity:', err.message);
    return null;
  }
};

/**
 * Retrieve filtered admin activity logs alongside category distribution counts.
 *
 * @param {Object} [query]
 * @param {Object} [repository=activityLogRepository]
 */
export const getAdminActivityLogs = async (query = {}, repository = activityLogRepository) => {
  const { category, action, actorId, search, limit } = query;
  const result = await repository.findLogs({
    category,
    action,
    actorId,
    search,
    limit,
  });

  const defaultCounts = ACTIVITY_CATEGORIES.reduce((acc, cat) => {
    acc[cat] = result.stats?.byCategory?.[cat] || 0;
    return acc;
  }, {});

  return {
    logs: result.logs || [],
    totalMatched: result.totalMatched ?? (result.logs ? result.logs.length : 0),
    stats: {
      total: result.stats?.total ?? (result.logs ? result.logs.length : 0),
      byCategory: defaultCounts,
    },
  };
};
