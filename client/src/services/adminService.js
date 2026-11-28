import api from './api.js';

/**
 * Service handling Admin-specific dashboard and directory operations.
 */
export const adminService = {
  /**
   * Fetch all approved organizers grouped/sorted by Club/Society (Admin only).
   */
  getApprovedOrganizers: async () => {
    const response = await api.get('/admin/organizers');
    return response.data?.data || response.data;
  },

  /**
   * Demote or remove an organizer back to student/participant (Admin only).
   * @param {string} userId - Target user Firebase UID
   */
  demoteOrganizer: async (userId) => {
    const response = await api.post(`/admin/organizers/${userId}/demote`);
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

