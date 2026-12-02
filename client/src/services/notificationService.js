import api from './api.js';

/**
 * Service for fetching and managing admin notifications.
 */
const NOTIFICATION_CACHE_TTL_MS = 15_000;
const inflightNotificationRequests = new Map();
const notificationResponseCache = new Map();

const getNotificationCacheKey = (unreadOnly) => {
  const tokenTail =
    (typeof window !== 'undefined' ? window.sessionStorage?.getItem('token') : '')?.slice(-12) || 'anon';
  return `${tokenTail}:${unreadOnly ? 'unread' : 'all'}`;
};

export const clearNotificationCache = () => {
  notificationResponseCache.clear();
};

export const notificationService = {
  /**
   * Fetch notifications with request deduplication and short TTL cache so
   * multiple mounted dashboard notification widgets share one API call.
   * @param {boolean|{unreadOnly?: boolean, force?: boolean}} [unreadOnlyOrOptions=false]
   */
  getNotifications: async (unreadOnlyOrOptions = false) => {
    const { unreadOnly = false, force = false } =
      typeof unreadOnlyOrOptions === 'object' && unreadOnlyOrOptions !== null
        ? unreadOnlyOrOptions
        : { unreadOnly: Boolean(unreadOnlyOrOptions), force: false };

    const cacheKey = getNotificationCacheKey(unreadOnly);

    if (!force) {
      const cached = notificationResponseCache.get(cacheKey);
      if (cached && Date.now() - cached.fetchedAt < NOTIFICATION_CACHE_TTL_MS) {
        return cached.data;
      }
    }

    if (inflightNotificationRequests.has(cacheKey)) {
      return inflightNotificationRequests.get(cacheKey);
    }

    const request = api
      .get('/notifications', { params: { unreadOnly } })
      .then((res) => {
        notificationResponseCache.set(cacheKey, {
          data: res.data,
          fetchedAt: Date.now(),
        });
        return res.data;
      })
      .finally(() => {
        inflightNotificationRequests.delete(cacheKey);
      });

    inflightNotificationRequests.set(cacheKey, request);
    return request;
  },

  /**
   * Mark single notification as read
   * @param {string} id
   */
  markAsRead: async (id) => {
    const res = await api.patch(`/notifications/${id}/read`);
    clearNotificationCache();
    return res.data?.data;
  },

  /**
   * Mark all notifications as read
   */
  markAllAsRead: async () => {
    const res = await api.patch('/notifications/read-all');
    clearNotificationCache();
    return res.data;
  },
};

export default notificationService;
