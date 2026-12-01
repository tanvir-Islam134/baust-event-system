import { userRepository } from '../repositories/user.repository.js';
import { auth as firebaseAdminAuth } from '../config/firebase.js';
import { AppError } from '../middlewares/errorHandler.js';
import { isAuthorizedAdminEmail, enforceAdminRoleEligibility } from '../config/admin.js';
import {
  UpdateStudentProfileSchema,
  AdminUpdateUserRoleSchema,
  ListUsersQuerySchema,
} from '../schemas/user.schema.js';

const hasFilledProfileValue = (val) => {
  if (val === null || val === undefined) return false;
  const cleaned = String(val).trim().toLowerCase();
  return Boolean(cleaned && cleaned !== 'null' && cleaned !== 'undefined' && cleaned !== 'n/a');
};

const normalizeKey = (val) => String(val || '').trim().toLowerCase();

/**
 * Remove explicit `undefined` properties recursively from plain objects so
 * Cloud Firestore `update()` never rejects a payload for containing `undefined`.
 */
const stripUndefinedFields = (input) => {
  if (!input || typeof input !== 'object' || input instanceof Date) {
    return input;
  }
  if (Array.isArray(input)) {
    return input.filter((item) => item !== undefined).map(stripUndefinedFields);
  }
  const clean = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    clean[key] = stripUndefinedFields(value);
  }
  return clean;
};

const findUserRecord = async (userId) => {
  if (!userId) return null;
  const direct = await userRepository.findById(userId);
  if (direct) return direct;
  const byUid = await userRepository.find([['uid', '==', userId]], { limit: 1 });
  return byUid?.[0] || null;
};

/**
 * Ensure no two active organizers within the same club share an identical designation.
 * Allows unassigned (`null` / empty) designations cleanly while blocking duplicate non-empty titles.
 */
const ensureUniqueClubDesignation = async ({
  clubAffiliation,
  designation,
  excludeUserId = null,
  clubMembers = null,
}) => {
  const cleanDesignation = designation ? String(designation).trim() : '';
  const targetDesKey = normalizeKey(cleanDesignation);
  const targetClubKey = normalizeKey(clubAffiliation);
  if (!targetDesKey || !targetClubKey) return;

  let peers = clubMembers;
  if (!Array.isArray(peers)) {
    const allOrganizers = await userRepository.findByRole('organizer');
    peers = (allOrganizers || []).filter(
      (u) => normalizeKey(u.clubAffiliation) === targetClubKey
    );
  }

  const conflict = peers.find((peer) => {
    const peerId = peer.id || peer.uid;
    if (excludeUserId && peerId === excludeUserId) return false;
    const peerDesignation =
      peer.roleProfiles?.organizer?.designation ?? peer.designation ?? null;
    return normalizeKey(peerDesignation) === targetDesKey;
  });

  if (conflict) {
    throw new AppError(
      `Duplicate Designation: "${cleanDesignation}" is already assigned to ${conflict.name || conflict.email || 'another organizer'} in "${clubAffiliation}". Please assign a unique designation.`,
      409
    );
  }
};

/**
 * Determine whether a user's profile contains all required fields for their active role.
 * Participants require name, department, studentId, mobileNumber, batch, section, level, and term.
 */
export const isUserProfileComplete = (user, activeRole = null) => {
  if (!user) return false;
  const role = activeRole || user.role || 'participant';
  if (role !== 'participant') return true;

  const p = user.roleProfiles?.participant || {};
  const department = p.department ?? user.department;
  const studentId = p.studentId ?? user.studentId;
  const mobileNumber = p.mobileNumber ?? user.mobileNumber;
  const batch = p.batch ?? user.batch;
  const section = p.section ?? user.section;
  const level = p.level ?? user.level;
  const term = p.term ?? user.term;

  return (
    hasFilledProfileValue(user.name) &&
    hasFilledProfileValue(department) &&
    hasFilledProfileValue(studentId) &&
    hasFilledProfileValue(mobileNumber) &&
    hasFilledProfileValue(batch) &&
    hasFilledProfileValue(section) &&
    hasFilledProfileValue(level) &&
    hasFilledProfileValue(term)
  );
};

/**
 * Helper to format user response by merging the active role's isolated profile data.
 * Guarantees that Participant, Organizer, and Admin profiles are completely separate.
 */
export const formatUserResponse = (user, activeRole = null) => {
  if (!user) return null;
  const role = enforceAdminRoleEligibility(user.email, activeRole || user.role || 'participant');
  const roleProfiles = user.roleProfiles || {};
  const currentRoleData = roleProfiles[role] || {};

  const resolvedName = hasFilledProfileValue(currentRoleData.name)
    ? currentRoleData.name
    : user.name;

  const formatted = {
    uid: user.id || user.uid,
    id: user.id || user.uid,
    name: resolvedName,
    email: user.email,
    role,
    photoURL: user.photoURL || null,
    roleProfiles,
    // Active role specific values merged
    department: currentRoleData.department !== undefined ? currentRoleData.department : (role === 'participant' ? user.department : null),
    studentId: currentRoleData.studentId !== undefined ? currentRoleData.studentId : (role === 'participant' ? user.studentId : null),
    mobileNumber: currentRoleData.mobileNumber !== undefined ? currentRoleData.mobileNumber : (user.mobileNumber || null),
    batch: currentRoleData.batch !== undefined ? currentRoleData.batch : (role === 'participant' ? user.batch : null),
    section: currentRoleData.section !== undefined ? currentRoleData.section : (role === 'participant' ? user.section : null),
    level: currentRoleData.level !== undefined ? currentRoleData.level : (role === 'participant' ? user.level : null),
    term: currentRoleData.term !== undefined ? currentRoleData.term : (role === 'participant' ? user.term : null),
    clubAffiliation: role === 'organizer'
      ? (user.clubAffiliation || currentRoleData.clubAffiliation || null)
      : null,
    designation: currentRoleData.designation !== undefined ? currentRoleData.designation : (user.designation || null),
    office: currentRoleData.office !== undefined ? currentRoleData.office : (user.office || null),
    officeLocation: currentRoleData.officeLocation !== undefined ? currentRoleData.officeLocation : (user.officeLocation || null),
    authorityScope: currentRoleData.authorityScope !== undefined ? currentRoleData.authorityScope : (user.authorityScope || null),
    bio: currentRoleData.bio !== undefined ? currentRoleData.bio : (user.bio || null),
    organizerRequestStatus: user.organizerRequestStatus || user.organizerStatus || 'none',
    organizerStatus: user.organizerRequestStatus || user.organizerStatus || 'none',
    organizerRejectionReason: user.organizerRejectionReason || null,
    organizerApplicationDetails: user.organizerApplicationDetails || null,
  };

  formatted.profileComplete = isUserProfileComplete({ ...user, ...formatted }, role);
  return formatted;
};

/**
 * Update the logged-in user's profile strictly for their active role.
 * Guarantees that updating information in one role NEVER modifies other roles' data.
 * @param {string} userId - Firebase UID
 * @param {object} profileData
 * @param {string} [callerRole] - Active role from req.user.role
 */
export const updateStudentProfile = async (userId, profileData, callerRole = null) => {
  const parsed = UpdateStudentProfileSchema.parse(profileData);
  const validated = stripUndefinedFields(parsed);

  const user = await findUserRecord(userId);
  if (!user) {
    throw new AppError('User not found', 404);
  }
  const targetDocId = user.id || userId;

  const role = callerRole || user.role || 'participant';
  const roleProfiles = { ...(user.roleProfiles || {}) };
  const currentRoleProfile = stripUndefinedFields({ ...(roleProfiles[role] || {}) });

  // Filter out top-level metadata like photoURL
  const roleSpecificFields = stripUndefinedFields({ ...validated });
  delete roleSpecificFields.photoURL;
  if (role === 'organizer') {
    // Preserve admin-assigned club affiliation & designation against accidental self-edit overrides
    delete roleSpecificFields.clubAffiliation;
    delete roleSpecificFields.designation;
  }

  // Build the updated sub-profile for this specific role
  const updatedRoleProfile = {
    ...currentRoleProfile,
    ...roleSpecificFields,
    updatedAt: new Date().toISOString(),
  };

  roleProfiles[role] = updatedRoleProfile;

  const topLevelUpdates = {
    roleProfiles,
    updatedAt: new Date(),
  };

  if (validated.name) {
    topLevelUpdates.name = validated.name.trim();
    updatedRoleProfile.name = validated.name.trim();
  }
  if (validated.photoURL !== undefined) {
    topLevelUpdates.photoURL = validated.photoURL;
  }

  // Update top-level mirror for whichever role is currently active
  if (role === 'participant') {
    topLevelUpdates.department = validated.department !== undefined ? validated.department : (currentRoleProfile.department ?? null);
    topLevelUpdates.studentId = validated.studentId !== undefined ? validated.studentId : (currentRoleProfile.studentId ?? null);
    topLevelUpdates.mobileNumber = validated.mobileNumber !== undefined ? validated.mobileNumber : (currentRoleProfile.mobileNumber ?? null);
    topLevelUpdates.batch = validated.batch !== undefined ? validated.batch : (currentRoleProfile.batch ?? null);
    topLevelUpdates.section = validated.section !== undefined ? validated.section : (currentRoleProfile.section ?? null);
    topLevelUpdates.level = validated.level !== undefined ? validated.level : (currentRoleProfile.level ?? null);
    topLevelUpdates.term = validated.term !== undefined ? validated.term : (currentRoleProfile.term ?? null);
  } else if (role === 'organizer') {
    const existingDesignation =
      currentRoleProfile.designation !== undefined
        ? currentRoleProfile.designation
        : (user.designation || null);
    if (
      validated.designation !== undefined &&
      validated.designation !== null &&
      normalizeKey(validated.designation) !== normalizeKey(existingDesignation)
    ) {
      throw new AppError(
        'Forbidden: Organizer designations can only be assigned or modified by an administrator.',
        403
      );
    }
    const canonicalClub = user.clubAffiliation || currentRoleProfile.clubAffiliation || null;
    updatedRoleProfile.designation = existingDesignation;
    updatedRoleProfile.clubAffiliation = canonicalClub;

    topLevelUpdates.clubAffiliation = canonicalClub;
    topLevelUpdates.department = validated.department !== undefined ? validated.department : (currentRoleProfile.department ?? null);
    topLevelUpdates.designation = existingDesignation;
    topLevelUpdates.mobileNumber = validated.mobileNumber !== undefined ? validated.mobileNumber : (currentRoleProfile.mobileNumber ?? null);
    topLevelUpdates.officeLocation = validated.officeLocation !== undefined ? validated.officeLocation : (currentRoleProfile.officeLocation ?? null);
    topLevelUpdates.bio = validated.bio !== undefined ? validated.bio : (currentRoleProfile.bio ?? null);
  } else if (role === 'admin') {
    topLevelUpdates.office = validated.office !== undefined ? validated.office : (currentRoleProfile.office ?? null);
    topLevelUpdates.designation = validated.designation !== undefined ? validated.designation : (currentRoleProfile.designation ?? null);
    topLevelUpdates.mobileNumber = validated.mobileNumber !== undefined ? validated.mobileNumber : (currentRoleProfile.mobileNumber ?? null);
    topLevelUpdates.officeLocation = validated.officeLocation !== undefined ? validated.officeLocation : (currentRoleProfile.officeLocation ?? null);
    topLevelUpdates.authorityScope = validated.authorityScope !== undefined ? validated.authorityScope : (currentRoleProfile.authorityScope ?? null);
  }

  const updated = await userRepository.update(targetDocId, stripUndefinedFields(topLevelUpdates));
  return formatUserResponse(updated, role);
};

/**
 * Allow a logged-in user to submit an organizer request with club selection.
 * Sets organizerRequestStatus and organizerStatus to 'pending'.
 * @param {string} userId - Firebase UID
 * @param {{ clubAffiliation?: string, club?: string }} data
 */
export const submitOrganizerRequest = async (userId, data = {}) => {
  if (data.designation && String(data.designation).trim()) {
    throw new AppError(
      'Forbidden: Users cannot select their own designation. Designation must be assigned by an administrator.',
      403
    );
  }

  const club = data.clubAffiliation || data.club;
  if (!club || typeof club !== 'string' || !club.trim()) {
    throw new AppError('Club selection is required to request organizer privileges', 400);
  }

  const user = await userRepository.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404);
  }

  if (user.role === 'admin') {
    throw new AppError('Administrators already hold elevated management access', 400);
  }

  if (!isUserProfileComplete(user, user.role)) {
    throw new AppError(
      'Please complete your student profile (Student ID, Department, Contact, Batch) before requesting organizer access.',
      403
    );
  }

  if (user.role === 'organizer' && user.clubAffiliation === club.trim()) {
    throw new AppError(`User is already an approved organizer for '${club.trim()}'`, 400);
  }

  const currentStatus = user.organizerRequestStatus || user.organizerStatus;
  if (currentStatus === 'pending' && user.clubAffiliation === club.trim()) {
    throw new AppError('An organizer access request for this club is already pending review', 400);
  }

  const targetClub = club.trim();
  const applicationDetails = {
    name: data.name?.trim() || user.name || '',
    studentId: data.studentId?.trim() || user.studentId || '',
    batch: data.batch?.trim() || user.batch || '',
    department: data.department?.trim() || user.department || '',
    mobileNumber: data.mobileNumber?.trim() || user.mobileNumber || '',
    clubAffiliation: targetClub,
    designation: null,
    reason: data.reason?.trim() || data.statement?.trim() || '',
    appliedAt: new Date().toISOString(),
  };

  const updatePayload = {
    clubAffiliation: targetClub,
    organizerRequestStatus: 'pending',
    organizerStatus: 'pending',
    organizerRejectionReason: null,
    organizerApplicationDetails: applicationDetails,
  };

  if (data.name?.trim()) updatePayload.name = data.name.trim();
  if (data.studentId?.trim()) updatePayload.studentId = data.studentId.trim();
  if (data.batch?.trim()) updatePayload.batch = data.batch.trim();
  if (data.department?.trim()) updatePayload.department = data.department.trim();
  if (data.mobileNumber?.trim()) updatePayload.mobileNumber = data.mobileNumber.trim();

  const updated = await userRepository.update(userId, updatePayload);

  return updated;
};

/**
 * Participant action: Withdraw/cancel a currently pending organizer request.
 * Resets organizer request state back to 'none' while preserving student cohort details.
 * @param {string} userId - Firebase UID
 */
export const withdrawOrganizerRequest = async (userId) => {
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new AppError('User account not found', 404);
  }

  if (user.role === 'organizer' || user.role === 'admin') {
    throw new AppError('Cannot withdraw request because your account already holds elevated privileges.', 400);
  }

  const currentStatus = user.organizerRequestStatus || user.organizerStatus || 'none';
  if (currentStatus !== 'pending') {
    throw new AppError('You do not have a pending organizer request to withdraw.', 400);
  }

  const previousClub = user.clubAffiliation || user.organizerApplicationDetails?.clubAffiliation || null;

  const updated = await userRepository.update(userId, {
    role: 'participant',
    organizerRequestStatus: 'none',
    organizerStatus: 'none',
    organizerRejectionReason: null,
    clubAffiliation: null,
    organizerApplicationDetails: null,
    updatedAt: new Date(),
  });

  return {
    user: formatUserResponse(updated, 'participant'),
    previousClub,
  };
};

/**
 * Backwards-compatible alias for requestOrganizerAccess.
 * @param {string} userId - Firebase UID
 * @param {string} [clubAffiliation]
 */
export const requestOrganizerAccess = async (userId, clubAffiliation = null) => {
  if (clubAffiliation) {
    return submitOrganizerRequest(userId, { clubAffiliation });
  }
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404);
  }
  const updated = await userRepository.update(userId, {
    organizerRequestStatus: 'pending',
    organizerStatus: 'pending',
  });
  return updated;
};

/**
 * Admin only: Fetch all users with pending organizer status.
 */
export const getOrganizerRequests = async () => {
  return userRepository.findPendingOrganizers();
};

/**
 * Admin only: Approve an organizer request.
 * CRITICAL LOGIC:
 * 1. Checks current count of users where role === 'organizer' AND clubAffiliation === requested_club.
 * 2. If count >= 2, returns a 400 error: "Capacity Full: Maximum 2 organizers are allowed for this club."
 * 3. If < 2, updates user's role to 'organizer' and organizerRequestStatus to 'approved'.
 * @param {string} targetUserId - Target Firebase UID
 */
export const approveOrganizerRequest = async (targetUserId, options = {}) => {
  return userRepository.runTransaction(async (transaction) => {
    const userRef = userRepository.collection.doc(targetUserId);
    const userSnap = await transaction.get(userRef);
    if (!userSnap.exists) {
      throw new AppError(`User with ID '${targetUserId}' not found`, 404);
    }
    const userData = userSnap.data();
    const appDetails = userData.organizerApplicationDetails || {};
    const club = userData.clubAffiliation || appDetails.clubAffiliation;
    if (!club) {
      throw new AppError('User has not specified a club affiliation for organizer approval', 400);
    }

    // Query active organizers for this club
    const activeOrganizersQuery = userRepository.collection
      .where('role', '==', 'organizer')
      .where('clubAffiliation', '==', club);
    const activeOrganizersSnap = await transaction.get(activeOrganizersQuery);

    // Count how many users currently have role === 'organizer' AND clubAffiliation === requested_club
    // Filter out target user in case they already had role organizer
    const otherOrganizers = activeOrganizersSnap.docs
      .filter((doc) => doc.id !== targetUserId)
      .map((doc) => ({ id: doc.id, ...doc.data() }));

    if (otherOrganizers.length >= 2) {
      throw new AppError('Capacity Full: Maximum 2 organizers are allowed for this club.', 400);
    }

    // Only admin-provided designation may be assigned upon approval; prevent duplicate designations within same club
    const assignedDesignation =
      options?.designation && String(options.designation).trim()
        ? String(options.designation).trim()
        : null;

    if (assignedDesignation) {
      await ensureUniqueClubDesignation({
        clubAffiliation: club,
        designation: assignedDesignation,
        excludeUserId: targetUserId,
        clubMembers: otherOrganizers,
      });
    }

    const timestamp = new Date();

    // Prepare updated roleProfiles so the organizer role has its own complete profile
    const roleProfiles = { ...(userData.roleProfiles || {}) };
    const organizerProfile = { ...(roleProfiles.organizer || {}) };
    organizerProfile.clubAffiliation = club;
    organizerProfile.designation = assignedDesignation;
    if (appDetails.department || userData.department) {
      organizerProfile.department = appDetails.department || userData.department;
    }
    if (appDetails.mobileNumber || userData.mobileNumber) {
      organizerProfile.mobileNumber = appDetails.mobileNumber || userData.mobileNumber;
    }
    if (appDetails.reason) {
      organizerProfile.bio = appDetails.reason;
    }
    organizerProfile.updatedAt = timestamp.toISOString();
    roleProfiles.organizer = organizerProfile;

    const updateFields = {
      role: 'organizer',
      clubAffiliation: club,
      designation: assignedDesignation,
      roleProfiles,
      organizerRequestStatus: 'approved',
      organizerStatus: 'approved',
      updatedAt: timestamp,
    };

    transaction.update(userRef, updateFields);

    return {
      id: targetUserId,
      ...userData,
      ...updateFields,
    };
  });
};

/**
 * Admin only: Reject an organizer request.
 * Sets organizerRequestStatus and organizerStatus to 'rejected'.
 * @param {string} targetUserId - Target Firebase UID
 * @param {string|null} [rejectionReason=null]
 */
export const rejectOrganizerRequest = async (targetUserId, rejectionReason = null) => {
  const user = await userRepository.findById(targetUserId);
  if (!user) {
    throw new AppError(`User with ID '${targetUserId}' not found`, 404);
  }

  const payload = {
    organizerRequestStatus: 'rejected',
    organizerStatus: 'rejected',
    ...(rejectionReason ? { organizerRejectionReason: rejectionReason } : {}),
  };

  const updated = await userRepository.update(targetUserId, payload);
  return updated;
};

/**
 * Acknowledge and dismiss an organizer application rejection notice.
 * Resets organizerRequestStatus and organizerStatus to 'none'.
 * @param {string} userId - Target user Firebase UID
 */
export const dismissOrganizerRejection = async (userId) => {
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new AppError(`User with ID '${userId}' not found`, 404);
  }

  const updated = await userRepository.update(userId, {
    organizerRequestStatus: 'none',
    organizerStatus: 'none',
    organizerRejectionReason: null,
  });
  return updated;
};

/**
 * List all users with optional query filtering (Admin only).
 * @param {object} queryFilters
 */
export const listUsers = async (queryFilters) => {
  const validatedFilters = ListUsersQuerySchema.parse(queryFilters);
  return userRepository.findUsers(validatedFilters);
};

/**
 * Update a user's role and/or organizer status (Admin only).
 * @param {string} targetUserId - Target Firebase UID
 * @param {object} updateData - { role, organizerRequestStatus, organizerStatus, clubAffiliation }
 */
export const updateUserRoleAndStatus = async (targetUserId, updateData) => {
  const validated = AdminUpdateUserRoleSchema.parse(updateData);

  const user = await userRepository.findById(targetUserId);
  if (!user) {
    throw new AppError(`User with ID '${targetUserId}' not found`, 404);
  }

  if (validated.role === 'admin' && !isAuthorizedAdminEmail(user.email)) {
    throw new AppError(
      'Unauthorized: Admin access is strictly restricted to designated administrator Gmail accounts.',
      403
    );
  }

  const status = validated.organizerRequestStatus || validated.organizerStatus;

  // If promoting to organizer or approving, enforce max 2 organizers rule if club is known
  const targetClub = validated.clubAffiliation || user.clubAffiliation;
  if ((status === 'approved' || validated.role === 'organizer') && targetClub) {
    const currentOrganizersCount = await userRepository.countOrganizersByClub(targetClub);
    const isAlreadyOrganizer = user.role === 'organizer' && user.clubAffiliation === targetClub;
    if (!isAlreadyOrganizer && currentOrganizersCount >= 2) {
      throw new AppError('Capacity Full: Maximum 2 organizers are allowed for this club.', 400);
    }
  }

  const payload = {};
  const nextRole = validated.role || user.role;
  const nextClub =
    validated.clubAffiliation !== undefined
      ? validated.clubAffiliation
      : nextRole !== 'organizer'
      ? null
      : user.clubAffiliation || null;

  if (validated.role) {
    payload.role = validated.role;
    // When changing/demoting role away from organizer, automatically revoke organizer status, club & designation
    if (validated.role !== 'organizer') {
      if (validated.organizerRequestStatus === undefined && validated.organizerStatus === undefined) {
        payload.organizerRequestStatus = 'none';
        payload.organizerStatus = 'none';
      }
      if (validated.clubAffiliation === undefined) {
        payload.clubAffiliation = null;
      }
      if (validated.designation === undefined) {
        payload.designation = null;
      }
    } else {
      // If setting directly to organizer role, ensure status is approved
      if (validated.organizerRequestStatus === undefined && validated.organizerStatus === undefined) {
        payload.organizerRequestStatus = 'approved';
        payload.organizerStatus = 'approved';
      }
    }
  }
  if (validated.clubAffiliation !== undefined) {
    payload.clubAffiliation = validated.clubAffiliation;
  }
  if (status) {
    payload.organizerRequestStatus = status;
    payload.organizerStatus = status;
    if (status === 'approved' && !validated.role) {
      payload.role = 'organizer';
    } else if ((status === 'rejected' || status === 'none') && !validated.role && user.role === 'organizer') {
      payload.role = 'participant';
      payload.clubAffiliation = null;
      payload.designation = null;
    }
  }

  const effectiveRole = payload.role || user.role;
  const effectiveClub =
    payload.clubAffiliation !== undefined ? payload.clubAffiliation : user.clubAffiliation;
  const nextDesignation =
    validated.designation !== undefined
      ? validated.designation && validated.designation.trim()
        ? validated.designation.trim()
        : null
      : payload.designation !== undefined
      ? payload.designation
      : user.roleProfiles?.organizer?.designation ?? user.designation ?? null;

  if (effectiveRole === 'organizer' && effectiveClub && nextDesignation) {
    await ensureUniqueClubDesignation({
      clubAffiliation: effectiveClub,
      designation: nextDesignation,
      excludeUserId: targetUserId,
    });
  }

  if (
    validated.designation !== undefined ||
    payload.designation !== undefined ||
    (effectiveRole === 'organizer' && validated.clubAffiliation !== undefined)
  ) {
    const cleanDes = nextDesignation;
    payload.designation = cleanDes;
    const roleProfiles = { ...(user.roleProfiles || {}) };
    roleProfiles.organizer = {
      ...(roleProfiles.organizer || {}),
      designation: cleanDes,
      ...(effectiveClub !== undefined ? { clubAffiliation: effectiveClub } : {}),
      updatedAt: new Date().toISOString(),
    };
    payload.roleProfiles = roleProfiles;
  }

  const updated = await userRepository.update(targetUserId, payload);
  return updated;
};

/**
 * Permanently delete the user account from Firestore database and Firebase Auth.
 * @param {string} userId - Firebase UID
 */
export const deleteUserAccount = async (userId) => {
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404);
  }

  // 1. Delete user document from Firestore database
  await userRepository.delete(userId);

  // 2. Delete user from Firebase Auth using Firebase Admin SDK (if configured)
  if (firebaseAdminAuth) {
    try {
      await firebaseAdminAuth.deleteUser(userId);
      console.log(`[Firebase Admin Auth] Successfully deleted user account record for ${userId}`);
    } catch (authErr) {
      console.warn(`[Firebase Admin Auth] Warning deleting user ${userId}:`, authErr.message);
    }
  }

  return { success: true, message: 'Account deleted successfully' };
};

export { getApprovedOrganizers, demoteOrganizer } from './admin.service.js';

