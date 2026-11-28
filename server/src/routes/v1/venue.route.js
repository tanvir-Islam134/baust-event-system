import { Router } from 'express';
import * as venueController from '../../controllers/venue.controller.js';
import { optionalAuth, requireAuth, requireRole } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.js';
import { CreateVenueSchema, UpdateVenueSchema } from '../../schemas/venue.schema.js';

const router = Router();

// GET /api/v1/venues - Fetch active campus rooms/venues & seating capacities
router.get('/', optionalAuth, venueController.list);

// GET /api/v1/venues/:id - Fetch single room/venue details
router.get('/:id', optionalAuth, venueController.getById);

// POST /api/v1/venues - Admin only: Define a new room/venue and seating capacity
router.post(
  '/',
  requireAuth,
  requireRole(['admin']),
  validate(CreateVenueSchema),
  venueController.create
);

// PUT / PATCH /api/v1/venues/:id - Admin only: Edit room/venue details or seating capacity
router.put(
  '/:id',
  requireAuth,
  requireRole(['admin']),
  validate(UpdateVenueSchema),
  venueController.update
);

router.patch(
  '/:id',
  requireAuth,
  requireRole(['admin']),
  validate(UpdateVenueSchema),
  venueController.update
);

// DELETE /api/v1/venues/:id - Admin only: Remove a room/venue
router.delete(
  '/:id',
  requireAuth,
  requireRole(['admin']),
  venueController.remove
);

export default router;
