import api from './api.js';

const ORGANIZERS_CACHE_TTL_MS = 15_000;
let inflightOrganizersReq = null;
let organizersCache = null;

export const clearOrganizersCache = () => {
  organizersCache = null;
};

/**
 * Service handling Admin-specific dashboard and directory operations.
 */
export const adminService = {
  /**
   * Fetch all approved organizers grouped/sorted by Club/Society (Admin only).
   * Deduplicates simultaneous requests from Dashboard cards and Directory view.
   * @param {boolean} [force=false]
   */
  getApprovedOrganizers: async (force = false) => {
    if (!force && organizersCache && Date.now() - organizersCache.fetchedAt < ORGANIZERS_CACHE_TTL_MS) {
      return organizersCache.data;
    }
    if (inflightOrganizersReq) {
      return inflightOrganizersReq;
    }
    const request = api
      .get('/admin/organizers')
      .then((response) => {
        const list = response.data?.data || response.data;
        organizersCache = { data: list, fetchedAt: Date.now() };
        return list;
      })
      .finally(() => {
        inflightOrganizersReq = null;
      });
    inflightOrganizersReq = request;
    return request;
  },

  /**
   * Demote or remove an organizer back to student/participant (Admin only).
   * @param {string} userId - Target user Firebase UID
   */
  demoteOrganizer: async (userId) => {
    const response = await api.post(`/admin/organizers/${userId}/demote`);
    clearOrganizersCache();
    return response.data?.data || response.data;
  },

  /**
   * Fetch university-wide analytics datasets (Admin only).
   */
  getAnalytics: async () => {
    const response = await api.get('/admin/analytics');
    return response.data?.data || response.data;
  },

  /**
   * Fetch standalone admin activity log / audit trail (Admin only).
   * @param {{ category?: string, action?: string, actorId?: string, search?: string, limit?: number }} params
   */
  getActivityLogs: async (params = {}) => {
    const response = await api.get('/admin/activity-logs', { params });
    return {
      logs: response.data?.data || [],
      stats: response.data?.stats || { total: 0, byCategory: {} },
      totalMatched: response.data?.totalMatched ?? (response.data?.data?.length || 0),
    };
  },
};

export default adminService;

