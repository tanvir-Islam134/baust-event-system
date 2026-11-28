import { Router } from 'express';
import * as userController from '../../controllers/user.controller.js';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.js';
import {
  UpdateStudentProfileSchema,
  AdminUpdateUserRoleSchema,
  ListUsersQuerySchema,
  RequestOrganizerSchema,
  ApproveOrganizerSchema,
  RejectOrganizerSchema,
} from '../../schemas/user.schema.js';

const router = Router();

// Protect all /users routes with authentication
router.use(requireAuth);

// PATCH /api/v1/users/me - Update student profile
router.patch('/me', validate(UpdateStudentProfileSchema), userController.updateProfile);

// DELETE /api/v1/users/me - Permanently delete current user account
router.delete('/me', userController.deleteMyAccount);

// POST /api/v1/users/me/dismiss-rejection - Dismiss and acknowledge organizer application decline notice
router.post('/me/dismiss-rejection', userController.dismissOrganizerRejection);

// POST /api/v1/users/request-organizer - Allows logged-in users to submit their club selection (sets organizerRequestStatus to pending)
router.post(
  '/request-organizer',
  validate(RequestOrganizerSchema),
  userController.requestOrganizer
);

// POST /api/v1/users/me/request-organizer - Backwards-compatible alias
router.post(
  '/me/request-organizer',
  validate(RequestOrganizerSchema),
  userController.requestOrganizer
);

// DELETE /api/v1/users/me/request-organizer (+ POST withdraw aliases) - Withdraw pending organizer request
router.delete('/me/request-organizer', userController.withdrawOrganizerRequest);
router.post('/me/withdraw-organizer', userController.withdrawOrganizerRequest);
router.post('/withdraw-organizer', userController.withdrawOrganizerRequest);

// GET /api/v1/users/organizer-requests - Fetches all users where organizerRequestStatus === 'pending' (Admin only)
router.get(
  '/organizer-requests',
  requireRole(['admin']),
  userController.getOrganizerRequests
);

// POST /api/v1/users/approve-organizer - Admin only: Approve with strict max 2 organizers per club check
router.post(
  '/approve-organizer',
  requireRole(['admin']),
  validate(ApproveOrganizerSchema),
  userController.approveOrganizer
);

// POST /api/v1/users/reject-organizer - Admin only: Reject organizer request
router.post(
  '/reject-organizer',
  requireRole(['admin']),
  validate(RejectOrganizerSchema),
  userController.rejectOrganizer
);

// GET /api/v1/users/organizers - List approved organizers (Admin only)
router.get(
  '/organizers',
  requireRole(['admin']),
  userController.getApprovedOrganizers
);

// GET /api/v1/users - List users (Admin only)
router.get(
  '/',
  requireRole(['admin']),
  validate(ListUsersQuerySchema, 'query'),
  userController.listUsers
);

// PATCH /api/v1/users/:id/role - Update user role & organizerStatus (Admin only)
router.patch(
  '/:id/role',
  requireRole(['admin']),
  validate(AdminUpdateUserRoleSchema),
  userController.updateUserRole
);

export default router;
