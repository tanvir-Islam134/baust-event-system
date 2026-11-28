import * as adminService from '../services/admin.service.js';
import * as notifService from '../services/notification.service.js';
import { getAdminActivityLogs, recordAdminActivity } from '../services/activityLog.service.js';

/**
 * GET /api/v1/admin/organizers
 * Admin-only: Fetch all approved organizers grouped/sorted by Club/Society.
 */
export const getApprovedOrganizers = async (req, res, next) => {
  try {
    const organizers = await adminService.getApprovedOrganizers();
    res.status(200).json({
      success: true,
      count: organizers.length,
      data: organizers,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/admin/organizers/:id/demote
 * DELETE /api/v1/admin/organizers/:id
 * Admin-only: Demote an organizer back to participant and remove club assignment.
 */
export const demoteOrganizer = async (req, res, next) => {
  try {
    const targetUserId = req.params.id;
    const updatedUser = await adminService.demoteOrganizer(targetUserId);

    try {
      await notifService.createParticipantNotification({
        recipientId: targetUserId,
        senderId: req.user?.uid || 'admin',
        senderName: req.user?.name || 'BAUST Administration',
        senderEmail: req.user?.email || 'admin@baust.edu.bd',
        type: 'role_updated',
        title: 'Organizer Role Removed',
        message: 'Your organizer privileges have been reverted to Participant by administration.',
        data: { role: 'participant', clubAffiliation: null },
      });
    } catch {
      // ignore non-critical notification failure
    }

    const io = req.app?.get?.('io');
    if (io) {
      try {
        io.to(`user_${targetUserId}`).emit('organizer_status_updated', {
          status: 'none',
          role: 'participant',
          clubAffiliation: null,
        });
      } catch {
        // ignore socket error
      }
    }

    await recordAdminActivity({
      actor: req.user,
      action: 'ORGANIZER_DEMOTED',
      category: 'organizer',
      targetType: 'user',
      targetId: targetUserId,
      targetLabel: updatedUser?.name || updatedUser?.email || targetUserId,
      summary: `Demoted organizer ${updatedUser?.name || updatedUser?.email || targetUserId} back to participant`,
      details: {
        previousClub: updatedUser?.clubAffiliation || null,
        newRole: updatedUser?.role || 'participant',
        targetEmail: updatedUser?.email || null,
      },
    });
    res.status(200).json({
      success: true,
      message: 'Organizer demoted to student successfully',
      data: updatedUser,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/analytics
 * Admin-only: Aggregate university-wide performance, attendance, and financial analytics.
 */
export const getAnalytics = async (req, res, next) => {
  try {
    const analytics = await adminService.getUniversityAnalytics();
    res.status(200).json({
      success: true,
      data: analytics,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/activity-logs
 * Admin-only: Retrieve chronological admin activity logs with optional filters.
 */
export const getActivityLogs = async (req, res, next) => {
  try {
    const result = await getAdminActivityLogs({
      category: req.query?.category,
      action: req.query?.action,
      actorId: req.query?.actorId,
      search: req.query?.search,
      limit: req.query?.limit,
    });
    res.status(200).json({
      success: true,
      count: result.logs.length,
      totalMatched: result.totalMatched,
      stats: result.stats,
      data: result.logs,
    });
  } catch (error) {
    next(error);
  }
};

