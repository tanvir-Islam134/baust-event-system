import api from './api.js';

/**
 * Service for fetching campus rooms/venues and managing room seating capacities (Admin).
 */
export const venueService = {
  /**
   * Fetch all campus rooms/venues with defined maximum seating capacities.
   * @param {{ includeInactive?: boolean }} [params={}]
   */
  getVenues: async (params = {}) => {
    const response = await api.get('/venues', { params });
    return response.data?.data || [];
  },

  /**
   * Fetch single room/venue details by ID.
   * @param {string} id
   */
  getVenueById: async (id) => {
    const response = await api.get(`/venues/${id}`);
    return response.data?.data || response.data;
  },

  /**
   * Create a new room/venue with max seating capacity (Admin only).
   * @param {object} data
   */
  createVenue: async (data) => {
    const response = await api.post('/venues', data);
    return response.data?.data || response.data;
  },

  /**
   * Update a room/venue seating capacity or metadata (Admin only).
   * Returns `{ venue, overCapacityEvents }`.
   * @param {string} id
   * @param {object} data
   */
  updateVenue: async (id, data) => {
    const response = await api.put(`/venues/${id}`, data);
    return {
      venue: response.data?.data || response.data,
      overCapacityEvents: response.data?.overCapacityEvents || [],
    };
  },

  /**
   * Delete a room/venue (Admin only).
   * @param {string} id
   */
  deleteVenue: async (id) => {
    const response = await api.delete(`/venues/${id}`);
    return response.data?.data || response.data;
  },
};

export default venueService;
