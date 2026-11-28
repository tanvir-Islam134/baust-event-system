import { eventRepository } from '../repositories/event.repository.js';
import { userRepository } from '../repositories/user.repository.js';
import { registrationRepository } from '../repositories/registration.repository.js';
import { venueRepository, normalizeVenueKey } from '../repositories/venue.repository.js';
import { AppError } from '../middlewares/errorHandler.js';
import { CreateEventInputSchema, UpdateEventStatusSchema, UpdateEventSchema } from '../schemas/event.schema.js';
import { attachConflictFlags, isEventInPast } from '../utils/conflictDetector.js';
import {
  createAdminNotification,
  createParticipantNotification,
} from './notification.service.js';

/**
 * Service handling event creation, discovery, conflict management, and status updates.
 */

/**
 * Helper to fetch all active future events for cross-schedule conflict evaluation.
 * Concluded / past events or rejected / declined events are excluded from conflict calculation.
 */
const getAllActiveEvents = async () => {
  try {
    const all = await eventRepository.findAll();
    return all.filter((e) => e.status !== 'rejected' && e.status !== 'declined' && e.status !== 'completed' && !isEventInPast(e));
  } catch {
    return [];
  }
};

/**
 * Attach live room/venue seating limit metadata onto event documents so organizers and admins
 * see current room limits even if an admin adjusts room seating capacity later.
 */
const attachVenueMetadata = async (events = []) => {
  if (!Array.isArray(events) || events.length === 0) return [];
  let venues = [];
  try {
    venues = await venueRepository.findAllSorted({ includeInactive: true });
  } catch {
    return events;
  }

  const byId = new Map();
  const byName = new Map();
  for (const v of venues) {
    if (v?.id) byId.set(v.id, v);
    const key = normalizeVenueKey(v?.name);
    if (key) byName.set(key, v);
  }

  return events.map((ev) => {
    const matched =
      (ev.venueId && byId.get(ev.venueId)) ||
      byName.get(normalizeVenueKey(ev.venue)) ||
      null;

    if (!matched) {
      return {
        ...ev,
        venueMaxCapacity: ev.venueMaxCapacity ? Number(ev.venueMaxCapacity) : null,
        venueCapacityExceeded: false,
      };
    }

    const roomMax = Number(matched.maxCapacity);
    const configuredCap = Number(ev.capacity) || roomMax;
    return {
      ...ev,
      venueId: ev.venueId || matched.id,
      venueMaxCapacity: roomMax,
      venueBuilding: matched.building || null,
      venueRoomNumber: matched.roomNumber || null,
      venueCapacityExceeded: configuredCap > roomMax,
      effectiveCapacity: Math.min(configuredCap, roomMax),
    };
  });
};

/**
 * Create a new event under pending review.
 * Allows approved Organizers or Admins.
 * Strictly links event to creator's UID as organizerId/createdBy
 * and organizer's assigned Club as clubName/clubId/clubAffiliation.
 *
 * @param {string} creatorUid
 * @param {object} rawEventData
 */
export const createEvent = async (creatorUid, rawEventData) => {
  const validatedInput = CreateEventInputSchema.parse(rawEventData);

  const creator = await userRepository.findById(creatorUid);
  if (!creator) {
    throw new AppError('Authenticated user account not found', 404);
  }

  const isAdmin = creator.role === 'admin';
  const isOrganizer = creator.role === 'organizer';

  if (!isAdmin && !isOrganizer) {
    throw new AppError('Forbidden: Only approved club organizers or administrators can create events', 403);
  }

  if (isOrganizer) {
    const isApproved =
      creator.organizerStatus === 'approved' ||
      creator.organizerRequestStatus === 'approved';

    if (!isApproved) {
      throw new AppError(
        'Forbidden: Only approved organizers are authorized to create events. Your organizer status is pending or not approved.',
        403
      );
    }

    if (!creator.clubAffiliation) {
      throw new AppError(
        'Organizer must be assigned to an active club affiliation to create events. Please contact the administrator.',
        400
      );
    }

    // STRICT CLUB ISOLATION:
    // Organizers are strictly forbidden from creating events for any club other than their assigned club
    const requestedClub =
      validatedInput.clubName ||
      validatedInput.clubAffiliation ||
      validatedInput.clubId ||
      rawEventData?.clubName ||
      rawEventData?.clubAffiliation ||
      rawEventData?.clubId;

    if (
      requestedClub &&
      requestedClub.trim().toLowerCase() !== creator.clubAffiliation.trim().toLowerCase()
    ) {
      throw new AppError(
        `Forbidden: You are an appointed organizer for "${creator.clubAffiliation}". You are strictly prohibited from creating events for "${requestedClub}".`,
        403
      );
    }
  }

  // Strictly link the event to the organizer's assigned club
  const assignedClub = isOrganizer
    ? creator.clubAffiliation
    : (validatedInput.clubName ||
       validatedInput.clubAffiliation ||
       validatedInput.clubId ||
       creator.clubAffiliation ||
       'Central BAUST Event Management');

  // Resolve room/venue seating capacity limit
  const resolvedVenue = await venueRepository.resolveVenue(
    validatedInput.venueId || null,
    validatedInput.venue
  );

  if (validatedInput.venueId && !resolvedVenue) {
    throw new AppError('Selected room or venue was not found.', 404);
  }

  let finalVenueName = validatedInput.venue;
  let finalVenueId = null;
  let finalVenueMaxCapacity = null;
  let finalCapacity =
    validatedInput.capacity !== undefined ? Number(validatedInput.capacity) : 100;

  if (resolvedVenue) {
    if (resolvedVenue.isActive === false) {
      throw new AppError(
        `Selected room/venue "${resolvedVenue.name}" is currently inactive or unavailable.`,
        400
      );
    }
    finalVenueMaxCapacity = Number(resolvedVenue.maxCapacity);
    finalVenueId = resolvedVenue.id;
    finalVenueName = resolvedVenue.name;

    if (validatedInput.capacity === undefined) {
      finalCapacity = finalVenueMaxCapacity;
    } else if (finalCapacity > finalVenueMaxCapacity) {
      throw new AppError(
        `Attendee capacity (${finalCapacity}) exceeds "${resolvedVenue.name}" maximum seating capacity of ${finalVenueMaxCapacity} seats.`,
        400
      );
    }
  }

  const eventPayload = {
    ...validatedInput,
    venue: finalVenueName,
    venueId: finalVenueId,
    venueMaxCapacity: finalVenueMaxCapacity,
    capacity: finalCapacity,
    createdBy: creatorUid,
    organizerId: creatorUid,
    clubName: assignedClub,
    clubId: assignedClub,
    clubAffiliation: assignedClub,
    status: 'pending',
    registeredCount: 0,
    rejectionReason: null,
  };

  const created = await eventRepository.createEvent(eventPayload);
  return created;
};

/**
 * List events with role-aware privacy protection against data leakage:
 * - By default (or for students/unauthenticated users): strictly returns events where status === 'approved'.
 * - If status === 'pending' is requested:
 *    * Admin: returns the administrative review queue.
 *    * Organizer: returns ONLY the organizer's own pending events.
 *    * Others: returns an empty list to prevent unapproved event leakage.
 * @param {object} [filters={}]
 * @param {object|null} [requestingUser=null] - Decoded JWT user payload
 */
export const getEvents = async (filters = {}, requestingUser = null) => {
  const statusFilter = filters.status;

  // 1. By default, or explicitly requesting approved events:
  if (!statusFilter || statusFilter === 'approved') {
    const events = await eventRepository.findApproved(filters);
    const activeEvents = await getAllActiveEvents();
    return attachVenueMetadata(attachConflictFlags(events, activeEvents));
  }

  // 2. Requesting 'pending' events:
  if (statusFilter === 'pending') {
    if (requestingUser?.role === 'admin') {
      return getAdminQueue();
    }
    if (requestingUser?.role === 'organizer' && requestingUser.uid) {
      const myEvents = await eventRepository.findByCreator(requestingUser.uid);
      const myPending = myEvents.filter((ev) => ev.status === 'pending');
      const activeEvents = await getAllActiveEvents();
      return attachVenueMetadata(attachConflictFlags(myPending, activeEvents));
    }
    // Regular students or guests cannot access unapproved events
    return [];
  }

  // 3. Admin requesting specific custom status:
  if (requestingUser?.role === 'admin') {
    const all = await eventRepository.findAll();
    const filtered = all.filter((ev) => ev.status === statusFilter);
    const activeEvents = await getAllActiveEvents();
    return attachVenueMetadata(attachConflictFlags(filtered, activeEvents));
  }

  // Default fallback for safe public visibility:
  const events = await eventRepository.findApproved(filters);
  const activeEvents = await getAllActiveEvents();
  return attachVenueMetadata(attachConflictFlags(events, activeEvents));
};

export const getApprovedEvents = getEvents;

/**
 * List events for organizer/admin management:
 * - Organizers receive their own club events.
 * - Admins receive all campus events so they can manage approvals & payment settings across clubs.
 * @param {string} creatorUid
 * @param {object|null} [requestingUser=null]
 */
export const getMyEvents = async (creatorUid, requestingUser = null) => {
  const events =
    requestingUser?.role === 'admin'
      ? await eventRepository.findAll()
      : await eventRepository.findByCreator(creatorUid);
  const activeEvents = await getAllActiveEvents();
  return attachVenueMetadata(attachConflictFlags(events, activeEvents));
};

/**
 * List pending events awaiting administrative review.
 * Attaches conflict detection flags (`hasConflict: true/false`).
 */
export const getAdminQueue = async () => {
  const events = await eventRepository.findPendingEvents();
  const activeEvents = await getAllActiveEvents();
  return attachVenueMetadata(attachConflictFlags(events, activeEvents));
};

/**
 * List events for calendar view with strict protection against data leakage:
 * By default, strictly returns 'approved' events.
 * Only returns 'pending' if requestingUser is Admin, or Organizer requesting their own events.
 * @param {object} [filters={}]
 * @param {object|null} [requestingUser=null]
 */
export const getCalendarEvents = async (filters = {}, requestingUser = null) => {
  let events = [];

  // Strictly check status permissions
  if (filters.status === 'pending') {
    if (requestingUser?.role === 'admin') {
      events = await eventRepository.findPendingEvents();
    } else if (requestingUser?.role === 'organizer' && requestingUser.uid) {
      const myEvents = await eventRepository.findByCreator(requestingUser.uid);
      events = myEvents.filter((ev) => ev.status === 'pending');
    } else {
      events = [];
    }
  } else {
    // Default: strictly approved events only
    events = await eventRepository.findApproved(filters);
  }

  // Filter if club specified
  if (filters.clubName && filters.clubName !== 'all') {
    const c = filters.clubName.trim().toLowerCase();
    events = events.filter((ev) => {
      const club = (ev.clubName || ev.clubAffiliation || '').toLowerCase();
      return club.includes(c);
    });
  }

  // Filter by category if specified
  if (filters.category && filters.category !== 'all') {
    const cat = filters.category.trim().toLowerCase();
    events = events.filter((ev) => (ev.category || 'General').toLowerCase() === cat);
  }

  const allActive = await getAllActiveEvents();
  return attachVenueMetadata(attachConflictFlags(events, allActive));
};

/**
 * Retrieve public event details by ID with conflict details.
 * @param {string} eventId
 */
export const getEventById = async (eventId) => {
  const event = await eventRepository.findById(eventId);
  if (!event) {
    throw new AppError(`Event with ID '${eventId}' not found`, 404);
  }
  const activeEvents = await getAllActiveEvents();
  const [flagged] = await attachVenueMetadata(attachConflictFlags([event], activeEvents));
  return flagged;
};

/**
 * Update event review status (Admin only).
 * @param {string} eventId
 * @param {{ status: 'approved' | 'rejected' | 'completed', rejectionReason?: string | null }} statusData
 */
export const updateEventStatus = async (eventId, statusData) => {
  const validated = UpdateEventStatusSchema.parse(statusData);

  const existingEvent = await eventRepository.findById(eventId);
  if (!existingEvent) {
    throw new AppError(`Event with ID '${eventId}' not found`, 404);
  }

  const updated = await eventRepository.updateEventStatus(
    eventId,
    validated.status,
    validated.rejectionReason || null
  );

  return attachVenueMetadata([updated]).then((arr) => arr[0] || updated);
};

/**
 * Update event details (Organizer or Admin).
 * - Admin can update any event.
 * - Organizer can only update their own events.
 * @param {string} eventId
 * @param {object} updateData
 * @param {object} requestingUser
 */
export const updateEvent = async (eventId, updateData, requestingUser) => {
  const existingEvent = await eventRepository.findById(eventId);
  if (!existingEvent) {
    throw new AppError(`Event with ID '${eventId}' not found`, 404);
  }

  const isAdmin = requestingUser?.role === 'admin';
  const isOwner =
    existingEvent.createdBy === requestingUser?.uid ||
    existingEvent.organizerId === requestingUser?.uid;

  if (!isAdmin && !isOwner) {
    throw new AppError('Forbidden: You are not authorized to update this event', 403);
  }

  // Strict club isolation for organizers during update
  if (!isAdmin && requestingUser?.role === 'organizer') {
    const userClub = requestingUser?.clubAffiliation;
    if (userClub && existingEvent.clubAffiliation && existingEvent.clubAffiliation.trim().toLowerCase() !== userClub.trim().toLowerCase()) {
      throw new AppError(
        `Forbidden: You can only manage events for your own assigned club ("${userClub}").`,
        403
      );
    }

    const requestedClub = updateData?.clubName || updateData?.clubAffiliation || updateData?.clubId;
    if (requestedClub && userClub && requestedClub.trim().toLowerCase() !== userClub.trim().toLowerCase()) {
      throw new AppError(
        `Forbidden: You cannot change the club affiliation to "${requestedClub}". You only manage "${userClub}".`,
        403
      );
    }
  }

  const validated = UpdateEventSchema.parse(updateData);

  let payloadToUpdate = { ...validated };

  // Enforce room/venue maximum seating capacity when venue or capacity changes
  const touchesVenueOrCapacity =
    validated.capacity !== undefined ||
    validated.venue !== undefined ||
    validated.venueId !== undefined;

  if (touchesVenueOrCapacity) {
    const targetVenueId =
      validated.venueId !== undefined ? validated.venueId : existingEvent.venueId || null;
    const targetVenueName =
      validated.venue !== undefined ? validated.venue : existingEvent.venue;

    const resolvedVenue = await venueRepository.resolveVenue(
      validated.venueId !== undefined ? validated.venueId : targetVenueId,
      targetVenueName
    );

    if (validated.venueId && !resolvedVenue) {
      throw new AppError('Selected room or venue was not found.', 404);
    }

    if (
      resolvedVenue &&
      resolvedVenue.isActive === false &&
      (validated.venueId !== undefined || validated.venue !== undefined)
    ) {
      throw new AppError(
        `Selected room/venue "${resolvedVenue.name}" is currently inactive or unavailable.`,
        400
      );
    }

    const currentRegistered = Number(existingEvent.registeredCount) || 0;
    const nextCapacity =
      validated.capacity !== undefined
        ? Number(validated.capacity)
        : Number(existingEvent.capacity ?? resolvedVenue?.maxCapacity ?? 100);

    if (validated.capacity !== undefined && nextCapacity < currentRegistered) {
      throw new AppError(
        `Attendee capacity (${nextCapacity}) cannot be lower than current registrations (${currentRegistered}).`,
        400
      );
    }

    if (resolvedVenue) {
      const roomMax = Number(resolvedVenue.maxCapacity);
      if (nextCapacity > roomMax) {
        throw new AppError(
          `Attendee capacity (${nextCapacity}) exceeds "${resolvedVenue.name}" maximum seating capacity of ${roomMax} seats.`,
          400
        );
      }
      payloadToUpdate.venueId = resolvedVenue.id;
      payloadToUpdate.venue = resolvedVenue.name;
      payloadToUpdate.venueMaxCapacity = roomMax;
    } else if (validated.venue !== undefined || validated.venueId !== undefined) {
      payloadToUpdate.venueId = null;
      payloadToUpdate.venueMaxCapacity = null;
    }
  }

  if (validated.ticketPrice !== undefined && validated.fee === undefined) {
    payloadToUpdate.fee = validated.ticketPrice;
  } else if (validated.fee !== undefined && validated.ticketPrice === undefined) {
    payloadToUpdate.ticketPrice = validated.fee;
  }

  const effectivePrice = Number(
    payloadToUpdate.ticketPrice ??
      payloadToUpdate.fee ??
      existingEvent.ticketPrice ??
      existingEvent.fee ??
      0
  );

  if (validated.paymentMethods !== undefined) {
    const dedupedMethods = Array.from(new Set(validated.paymentMethods));
    if (effectivePrice > 0 && dedupedMethods.length === 0) {
      throw new AppError(
        'Please select at least one accepted payment method for paid events.',
        400
      );
    }
    payloadToUpdate.paymentMethods = effectivePrice <= 0 ? [] : dedupedMethods;
    if (
      effectivePrice <= 0 ||
      (!dedupedMethods.includes('bkash') && !dedupedMethods.includes('bkash_gateway'))
    ) {
      payloadToUpdate.bkashNumber = null;
    }
  } else if (
    effectivePrice <= 0 &&
    (validated.ticketPrice !== undefined || validated.fee !== undefined)
  ) {
    payloadToUpdate.paymentMethods = [];
    payloadToUpdate.bkashNumber = null;
  }

  // Ensure organizer cannot reassign club
  if (!isAdmin && requestingUser?.role === 'organizer' && requestingUser?.clubAffiliation) {
    payloadToUpdate.clubName = requestingUser.clubAffiliation;
    payloadToUpdate.clubAffiliation = requestingUser.clubAffiliation;
    payloadToUpdate.clubId = requestingUser.clubAffiliation;
  }

  // Governance check: If an approved event has its critical schedule/venue/pricing altered by an organizer,
  // revert status to 'pending' so administrators can re-verify schedule conflicts before publishing changes.
  const isCriticalChange = Boolean(
    (validated.date && validated.date !== existingEvent.date) ||
      (validated.startTime && validated.startTime !== existingEvent.startTime) ||
      (validated.endTime && validated.endTime !== existingEvent.endTime) ||
      (validated.venue &&
        validated.venue.trim().toLowerCase() !== (existingEvent.venue || '').trim().toLowerCase()) ||
      (payloadToUpdate.fee !== undefined && payloadToUpdate.fee !== existingEvent.fee)
  );

  if (!isAdmin && existingEvent.status === 'approved' && isCriticalChange) {
    payloadToUpdate.status = 'pending';
    payloadToUpdate.rejectionReason = null;
  }

  const updated = await eventRepository.updateEvent(eventId, payloadToUpdate);

  // Dispatch schedule/venue change notifications to registered participants and admins
  if (isCriticalChange && updated) {
    const eventTitle = updated.title || existingEvent.title || 'Campus Event';
    const updatedDate = updated.date || existingEvent.date || 'TBA';
    const updatedTime = updated.startTime || existingEvent.startTime || 'TBA';
    const updatedVenue = updated.venue || existingEvent.venue || 'TBA';
    const senderName =
      requestingUser?.name ||
      updated.clubName ||
      existingEvent.clubName ||
      existingEvent.clubAffiliation ||
      'Event Organizer';

    try {
      if (!isAdmin && payloadToUpdate.status === 'pending') {
        await createAdminNotification({
          senderId: requestingUser?.uid || 'organizer',
          senderName,
          senderEmail: requestingUser?.email || 'organizer@baust.edu.bd',
          type: 'event_pending_approval',
          title: 'Modified Event Requires Re-Approval',
          message: `"${eventTitle}" schedule/venue was modified (${updatedDate} at ${updatedVenue}) and moved back to the Admin review queue.`,
          data: {
            eventId,
            title: eventTitle,
            date: updatedDate,
            venue: updatedVenue,
          },
        }).catch(() => {});
      }

      const registrations = await registrationRepository.find([['eventId', '==', eventId]]);
      const recipientIds = [
        ...new Set(
          (registrations || [])
            .filter(
              (r) =>
                r.userId &&
                r.status !== 'rejected' &&
                r.status !== 'declined' &&
                r.status !== 'cancelled'
            )
            .map((r) => r.userId)
        ),
      ];

      if (recipientIds.length > 0) {
        await Promise.allSettled(
          recipientIds.map((recipientId) =>
            createParticipantNotification({
              recipientId,
              senderId: requestingUser?.uid || 'system',
              senderName,
              senderEmail: requestingUser?.email || 'events@baust.edu.bd',
              type: 'event_updated',
              title: 'Event Schedule or Venue Updated',
              message: `Details for "${eventTitle}" were updated: ${updatedDate}${updatedTime !== 'TBA' ? ` at ${updatedTime}` : ''} — Venue: ${updatedVenue}.`,
              data: {
                eventId,
                title: eventTitle,
                date: updatedDate,
                startTime: updatedTime,
                venue: updatedVenue,
              },
            })
          )
        );
      }
    } catch (notifyErr) {
      console.warn('[EventService] Schedule-change notification warning:', notifyErr.message);
    }
  }

  return attachVenueMetadata([updated]).then((arr) => arr[0] || updated);
};

/**
 * Delete an event (Organizer or Admin).
 * - Admin can delete any event.
 * - Organizer can only delete their own events.
 * @param {string} eventId
 * @param {object} requestingUser
 */
export const deleteEvent = async (eventId, requestingUser) => {
  const existingEvent = await eventRepository.findById(eventId);
  if (!existingEvent) {
    throw new AppError(`Event with ID '${eventId}' not found`, 404);
  }

  const isAdmin = requestingUser?.role === 'admin';
  const isOwner =
    existingEvent.createdBy === requestingUser?.uid ||
    existingEvent.organizerId === requestingUser?.uid;

  if (!isAdmin && !isOwner) {
    throw new AppError('Forbidden: You are not authorized to delete this event', 403);
  }

  // Strict club isolation for organizers during deletion
  if (!isAdmin && requestingUser?.role === 'organizer') {
    const userClub = requestingUser?.clubAffiliation;
    if (userClub && existingEvent.clubAffiliation && existingEvent.clubAffiliation.trim().toLowerCase() !== userClub.trim().toLowerCase()) {
      throw new AppError(
        `Forbidden: You can only delete events belonging to your own assigned club ("${userClub}").`,
        403
      );
    }
  }

  await eventRepository.delete(eventId);
  return { id: eventId, deleted: true };
};
