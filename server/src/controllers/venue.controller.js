import * as venueService from '../services/venue.service.js';
import { recordAdminActivity } from '../services/activityLog.service.js';

/**
 * GET /api/v1/venues
 * Fetch all active campus rooms & venues with defined seating capacities.
 * Admins may pass `?includeInactive=true` to view inactive rooms too.
 */
export const list = async (req, res, next) => {
  try {
    const includeInactive =
      req.user?.role === 'admin' && String(req.query?.includeInactive || '') === 'true';
    const venues = await venueService.listVenues({ includeInactive });
    res.status(200).json({
      success: true,
      count: venues.length,
      data: venues,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/venues/:id
 * Fetch a specific room / venue by ID.
 */
export const getById = async (req, res, next) => {
  try {
    const venue = await venueService.getVenueById(req.params.id);
    res.status(200).json({
      success: true,
      data: venue,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/venues
 * Admin only: Create a new campus room/venue with seating capacity.
 */
export const create = async (req, res, next) => {
  try {
    const created = await venueService.createVenue(req.body, req.user?.uid);

    await recordAdminActivity({
      actor: req.user,
      action: 'VENUE_CREATED',
      category: 'event',
      targetType: 'venue',
      targetId: created.id,
      targetLabel: created.name,
      summary: `Created room/venue "${created.name}" with max capacity ${created.maxCapacity} seats`,
      details: {
        building: created.building || null,
        roomNumber: created.roomNumber || null,
        maxCapacity: created.maxCapacity,
        isActive: created.isActive,
      },
    });

    res.status(201).json({
      success: true,
      message: 'Room / venue created successfully',
      data: created,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT / PATCH /api/v1/venues/:id
 * Admin only: Update room seating capacity or details.
 */
export const update = async (req, res, next) => {
  try {
    const { venue, previousMaxCapacity, overCapacityEvents } = await venueService.updateVenue(
      req.params.id,
      req.body,
      req.user?.uid
    );

    const capacityChanged =
      req.body?.maxCapacity !== undefined && Number(venue.maxCapacity) !== previousMaxCapacity;

    await recordAdminActivity({
      actor: req.user,
      action: capacityChanged ? 'VENUE_CAPACITY_UPDATED' : 'VENUE_UPDATED',
      category: 'event',
      targetType: 'venue',
      targetId: venue.id,
      targetLabel: venue.name,
      summary: capacityChanged
        ? `Updated seating capacity for "${venue.name}" from ${previousMaxCapacity} to ${venue.maxCapacity} seats`
        : `Updated details for room/venue "${venue.name}"`,
      details: {
        previousMaxCapacity,
        newMaxCapacity: venue.maxCapacity,
        isActive: venue.isActive,
        overCapacityEventsCount: overCapacityEvents.length,
      },
    });

    res.status(200).json({
      success: true,
      message: 'Room / venue updated successfully',
      data: venue,
      overCapacityEvents,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/venues/:id
 * Admin only: Delete a room / venue.
 */
export const remove = async (req, res, next) => {
  try {
    const result = await venueService.deleteVenue(req.params.id);

    await recordAdminActivity({
      actor: req.user,
      action: 'VENUE_DELETED',
      category: 'event',
      targetType: 'venue',
      targetId: req.params.id,
      targetLabel: result.deletedVenue?.name || req.params.id,
      summary: `Deleted room/venue "${result.deletedVenue?.name || req.params.id}"`,
      details: {
        previousMaxCapacity: result.deletedVenue?.maxCapacity || null,
      },
    });

    res.status(200).json({
      success: true,
      message: 'Room / venue deleted successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};
