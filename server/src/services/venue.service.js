import { venueRepository, normalizeVenueKey } from '../repositories/venue.repository.js';
import { eventRepository } from '../repositories/event.repository.js';
import { CreateVenueSchema, UpdateVenueSchema } from '../schemas/venue.schema.js';
import { AppError } from '../middlewares/errorHandler.js';
import { isEventInPast } from '../utils/conflictDetector.js';

/**
 * List campus rooms & venues with their defined seating capacities.
 * @param {{ includeInactive?: boolean }} options
 */
export const listVenues = async ({ includeInactive = false } = {}) => {
  return venueRepository.findAllSorted({ includeInactive });
};

/**
 * Retrieve a single room/venue by ID.
 * @param {string} venueId
 */
export const getVenueById = async (venueId) => {
  const venue = await venueRepository.findById(venueId);
  if (!venue) {
    throw new AppError(`Room or venue with ID '${venueId}' not found`, 404);
  }
  return venue;
};

/**
 * Create a new campus room / venue with seating capacity (Admin only).
 * @param {Object} rawData
 * @param {string|null} [actorUid]
 */
export const createVenue = async (rawData, actorUid = null) => {
  const validated = CreateVenueSchema.parse(rawData);
  const existing = await venueRepository.findByName(validated.name);
  if (existing) {
    throw new AppError(
      `A room or venue named "${existing.name}" already exists.`,
      409
    );
  }

  return venueRepository.createVenue({
    ...validated,
    updatedBy: actorUid || null,
  });
};

/**
 * Update a room / venue's seating capacity or metadata (Admin only).
 * Also syncs `venueMaxCapacity` onto matching upcoming events and identifies any upcoming events
 * whose configured limit exceeds the updated room seating capacity.
 *
 * @param {string} venueId
 * @param {Object} rawData
 * @param {string|null} [actorUid]
 */
export const updateVenue = async (venueId, rawData, actorUid = null) => {
  const existing = await venueRepository.findById(venueId);
  if (!existing) {
    throw new AppError(`Room or venue with ID '${venueId}' not found`, 404);
  }

  const validated = UpdateVenueSchema.parse(rawData);

  if (
    validated.name &&
    normalizeVenueKey(validated.name) !== normalizeVenueKey(existing.name)
  ) {
    const conflict = await venueRepository.findByName(validated.name);
    if (conflict && conflict.id !== venueId) {
      throw new AppError(
        `A room or venue named "${conflict.name}" already exists.`,
        409
      );
    }
  }

  const updated = await venueRepository.updateVenue(venueId, {
    ...validated,
    updatedBy: actorUid || null,
  });

  const overCapacityEvents = [];
  const shouldSyncEvents =
    validated.maxCapacity !== undefined ||
    (validated.name && normalizeVenueKey(validated.name) !== normalizeVenueKey(existing.name));

  if (shouldSyncEvents) {
    try {
      const allEvents = await eventRepository.findAll();
      const prevKey = normalizeVenueKey(existing.name);
      const nextKey = normalizeVenueKey(updated.name);
      const newMax = Number(updated.maxCapacity);

      const matchingUpcomingEvents = (allEvents || []).filter((ev) => {
        if (ev.status === 'rejected' || ev.status === 'declined' || ev.status === 'completed' || isEventInPast(ev)) {
          return false;
        }
        if (ev.venueId === venueId) return true;
        const evKey = normalizeVenueKey(ev.venue);
        return evKey === prevKey || evKey === nextKey;
      });

      await Promise.allSettled(
        matchingUpcomingEvents.map(async (ev) => {
          const eventPatch = {
            venueId,
            venueMaxCapacity: newMax,
          };
          if (validated.name) {
            eventPatch.venue = updated.name;
          }
          await eventRepository.updateEvent(ev.id, eventPatch);

          if (Number(ev.capacity) > newMax) {
            overCapacityEvents.push({
              id: ev.id,
              title: ev.title || ev.eventName || 'Event',
              eventCapacity: Number(ev.capacity),
              registeredCount: Number(ev.registeredCount) || 0,
              newMaxCapacity: newMax,
            });
          }
        })
      );
    } catch (syncErr) {
      console.warn('[VenueService] Event capacity metadata sync warning:', syncErr.message);
    }
  }

  return {
    venue: updated,
    previousMaxCapacity: Number(existing.maxCapacity),
    overCapacityEvents,
  };
};

/**
 * Delete a room / venue (Admin only).
 * @param {string} venueId
 */
export const deleteVenue = async (venueId) => {
  const existing = await venueRepository.findById(venueId);
  if (!existing) {
    throw new AppError(`Room or venue with ID '${venueId}' not found`, 404);
  }

  await venueRepository.delete(venueId);
  return { id: venueId, deleted: true, deletedVenue: existing };
};
