import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { auth as firebaseAuth } from '../config/firebase.js';
import { userRepository } from '../repositories/user.repository.js';
import {
  authCredentialRepository,
  passwordResetOtpRepository,
} from '../repositories/authCredential.repository.js';
import { formatUserResponse } from './user.service.js';
import { isSmtpConfigured, sendPasswordResetOtpEmail } from './email.service.js';
import { AppError } from '../middlewares/errorHandler.js';
import { isQuotaOrTimeoutError } from '../utils/firestoreResilience.js';
import {
  sha256Hex,
  constantTimeEqualText,
  hashPassword,
  verifyPassword,
  generateSixDigitOtp,
} from '../utils/passwordAuth.js';
import {
  FIXED_ADMIN_EMAILS,
  DEMO_ADMIN_EMAIL,
  DEMO_ADMIN_PASSWORD,
  DEMO_ADMIN_UID,
  normalizeEmail,
  isAuthorizedAdminEmail,
  enforceAdminRoleEligibility,
} from '../config/admin.js';

const OTP_EXPIRES_MINUTES = 10;
const OTP_EXPIRES_MS = OTP_EXPIRES_MINUTES * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const RESET_TOKEN_EXPIRES_MS = 15 * 60 * 1000;

const toEpochMs = (val) => {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (val instanceof Date) return val.getTime();
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val.toDate === 'function') return val.toDate().getTime();
  if (typeof val._seconds === 'number') return val._seconds * 1000;
  const parsed = new Date(val).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
};

const assertAdminPortalEligibility = (email, targetRole) => {
  const requestedRole = targetRole ? String(targetRole).trim().toLowerCase() : null;
  if (requestedRole === 'admin' && !isAuthorizedAdminEmail(email)) {
    throw new AppError(
      'You are not eligible for admin. Please sign in or sign up as a Participant.',
      403,
      {
        code: 'NOT_ELIGIBLE_FOR_ADMIN',
        attemptedEmail: email,
      }
    );
  }
};

const buildDefaultUserPayload = ({
  email,
  name = null,
  role = 'participant',
  photoURL = null,
  department = null,
  studentId = null,
  mobileNumber = null,
  batch = null,
  section = null,
  level = null,
  term = null,
  clubAffiliation = null,
  organizerRequestStatus = 'none',
  organizerStatus = 'none',
}) => ({
  name: name?.trim() || (email ? email.split('@')[0] : 'BAUST User'),
  email,
  role,
  photoURL,
  department,
  studentId,
  mobileNumber,
  batch,
  section,
  level,
  term,
  clubAffiliation,
  organizerRequestStatus,
  organizerStatus,
  organizerRejectionReason: null,
});

const syncUserRoleAndPhoto = async (user, targetUid, { isAdminEmail, picture = null }) => {
  const updates = {};
  if (isAdminEmail && user.role !== 'admin') {
    updates.role = 'admin';
    user.role = 'admin';
  }
  if (!isAdminEmail && user.role === 'admin') {
    updates.role = 'participant';
    user.role = 'participant';
    if (!user.clubAffiliation && (user.organizerRequestStatus === 'approved' || user.organizerStatus === 'approved')) {
      updates.organizerRequestStatus = 'none';
      updates.organizerStatus = 'none';
      user.organizerRequestStatus = 'none';
      user.organizerStatus = 'none';
    }
  }
  if (!user.photoURL && picture) {
    updates.photoURL = picture;
    user.photoURL = picture;
  }
  if (Object.keys(updates).length > 0) {
    return userRepository.update(targetUid, updates);
  }
  return user;
};

const ensureDemoAdminAccount = async () => {
  const existing =
    (await userRepository.findByEmail(DEMO_ADMIN_EMAIL)) ||
    (await userRepository.findById(DEMO_ADMIN_UID));
  if (existing) {
    const synced = await syncUserRoleAndPhoto(existing, existing.id, { isAdminEmail: true });
    return synced;
  }
  return userRepository.upsertUser(
    DEMO_ADMIN_UID,
    buildDefaultUserPayload({
      email: DEMO_ADMIN_EMAIL,
      name: 'BAUST Demo Admin',
      role: 'admin',
      organizerRequestStatus: 'approved',
      organizerStatus: 'approved',
    })
  );
};

export { FIXED_ADMIN_EMAILS, isAuthorizedAdminEmail };

/**
 * Construct a constrained profile from a verified Firebase/JWT token when Firestore
 * hits daily Spark read/write quota so login and active sessions keep working safely.
 */
const buildTokenVerifiedFallbackUser = ({ uid, email, name = null, picture = null, isAdminEmail = false }) => {
  const role = enforceAdminRoleEligibility(email, isAdminEmail ? 'admin' : 'participant');
  return {
    id: uid,
    uid,
    email,
    name: name || (email ? email.split('@')[0] : 'BAUST User'),
    role,
    photoURL: picture || null,
    department: null,
    studentId: null,
    mobileNumber: null,
    batch: null,
    section: null,
    level: null,
    term: null,
    clubAffiliation: null,
    organizerRequestStatus: 'none',
    organizerStatus: 'none',
    organizerRejectionReason: null,
    _quotaDegraded: true,
  };
};

/**
 * Demote any stored account still carrying 'admin' in Firestore if its email is no longer allowlisted.
 */
const demoteUnauthorizedAdminRecord = async (user, uid) => {
  if (!user || isAuthorizedAdminEmail(user.email) || user.role !== 'admin') {
    return user;
  }

  const updates = { role: 'participant', updatedAt: new Date() };
  if (!user.clubAffiliation && (user.organizerRequestStatus === 'approved' || user.organizerStatus === 'approved')) {
    updates.organizerRequestStatus = 'none';
    updates.organizerStatus = 'none';
  }
  try {
    return await userRepository.update(uid, updates);
  } catch (err) {
    if (!isQuotaOrTimeoutError(err)) throw err;
    console.warn(`[AuthService] Quota exceeded demoting ${user.email}; enforcing participant role in-memory.`);
    return { ...user, ...updates };
  }
};

/**
 * Shared loader for `/auth/me` profile endpoints with graceful fallback when Firestore quota is exhausted.
 */
const resolveUserProfileOrFallback = async (uid, fallbackUser = null) => {
  let user;
  try {
    user = await userRepository.findById(uid);
  } catch (err) {
    if (!isQuotaOrTimeoutError(err) || !fallbackUser) {
      throw err;
    }
    console.warn(`[AuthService] Firestore quota exceeded loading profile ${uid}; using verified token fallback.`);
    const fallbackRole = enforceAdminRoleEligibility(fallbackUser.email, fallbackUser.role);
    const normalizedEmail = fallbackUser.email ? normalizeEmail(fallbackUser.email) : fallbackUser.email;
    return {
      user: {
        ...fallbackUser,
        id: fallbackUser.uid || uid,
        uid: fallbackUser.uid || uid,
        email: normalizedEmail,
        name: fallbackUser.name || (normalizedEmail ? normalizedEmail.split('@')[0] : 'BAUST User'),
        role: fallbackRole,
        _quotaDegraded: true,
      },
      effectiveRole: fallbackRole,
    };
  }

  if (!user && uid === DEMO_ADMIN_UID && normalizeEmail(fallbackUser?.email) === DEMO_ADMIN_EMAIL) {
    user = await ensureDemoAdminAccount();
  }

  if (!user) {
    throw new AppError('User profile not found in database', 404);
  }
  const syncedUser = await demoteUnauthorizedAdminRecord(user, uid);
  const effectiveRole = enforceAdminRoleEligibility(syncedUser.email, syncedUser.role);
  return { user: syncedUser, effectiveRole };
};

/**
 * Format standard auth response with issued JWT token and sanitized profile.
 */
export const generateAuthResponse = (user, uid, activeRole = null) => {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new AppError('Server configuration error: JWT_SECRET missing', 500);
  }

  const rawRole = activeRole || user.role || 'participant';
  const role = enforceAdminRoleEligibility(user.email, rawRole);
  const tokenPayload = {
    uid: user.id || uid,
    email: user.email,
    role: role,
  };

  const token = jwt.sign(tokenPayload, jwtSecret, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });

  return {
    token,
    user: formatUserResponse(user, role),
  };
};

/**
 * Service to handle Firebase ID token verification for users (Login).
 * Verifies token via firebase-admin and manages Firestore user profile:
 * - If email belongs to FIXED_ADMIN_EMAILS: always assigns 'admin' role.
 * - If user is new: created strictly with role 'participant'.
 * - If user already exists: retains their assigned database role (e.g., approved 'organizer').
 * @param {string} firebaseToken
 */
export const verifyFirebaseTokenAndLogin = async (firebaseToken, options = {}) => {
  if (!firebaseAuth) {
    throw new AppError('Firebase Auth service is uninitialized on server', 500);
  }

  let decodedToken;
  try {
    decodedToken = await firebaseAuth.verifyIdToken(firebaseToken);
  } catch (error) {
    throw new AppError(`Firebase token verification failed: ${error.message}`, 401);
  }

  const { uid, email, name: tokenName, picture: tokenPicture } = decodedToken;

  if (!email) {
    throw new AppError('Authenticated Firebase account does not have an associated email address', 400);
  }

  const normalizedEmail = normalizeEmail(email);
  const isAdminEmail = isAuthorizedAdminEmail(normalizedEmail);

  // If client is attempting to log in through the Admin portal:
  assertAdminPortalEligibility(normalizedEmail, options.targetRole);

  // Check if user already exists in Firestore by UID or linked email
  let user = null;
  let targetUid = uid;
  try {
    user = (await userRepository.findById(uid)) || (await userRepository.findByEmail(normalizedEmail));
    targetUid = user?.id || uid;

    if (!user) {
      const finalRole = isAdminEmail ? 'admin' : 'participant';
      user = await userRepository.upsertUser(
        uid,
        buildDefaultUserPayload({
          email: normalizedEmail,
          name: tokenName,
          role: finalRole,
          photoURL: tokenPicture || null,
        })
      );
    } else {
      user = await syncUserRoleAndPhoto(user, targetUid, {
        isAdminEmail,
        picture: tokenPicture,
      });
    }
  } catch (dbError) {
    if (!isQuotaOrTimeoutError(dbError)) {
      throw dbError;
    }
    console.warn(`[AuthService] Firestore quota exceeded during login for ${normalizedEmail}; using token-verified fallback profile.`);
    if (!user) {
      user = buildTokenVerifiedFallbackUser({
        uid: targetUid,
        email: normalizedEmail,
        name: tokenName,
        picture: tokenPicture,
        isAdminEmail,
      });
    }
  }

  return generateAuthResponse(user, targetUid);
};

/**
 * Switch authenticated user's role on the fly.
 * Strictly verifies permissions to prevent unauthorized privilege escalation.
 * @param {string} userId - Firebase UID
 * @param {string} targetRole - 'participant' | 'organizer' | 'admin'
 * @param {string|null} [targetClub] - Club affiliation for organizer role
 */
export const switchUserRole = async (userId, targetRole, targetClub = null) => {
  let user = await userRepository.findById(userId);
  if (!user && userId === DEMO_ADMIN_UID) {
    user = await ensureDemoAdminAccount();
  }

  if (!user) {
    throw new AppError('User profile not found in database', 404);
  }

  const normalizedEmail = normalizeEmail(user.email);
  const isAdmin = isAuthorizedAdminEmail(normalizedEmail);

  let requestedRole = 'participant';
  const rawRole = targetRole ? String(targetRole).trim().toLowerCase() : 'participant';
  if (rawRole === 'admin') {
    if (!isAdmin) {
      throw new AppError('Unauthorized: Admin access is strictly reserved for authorized university accounts.', 403);
    }
    requestedRole = 'admin';
  } else if (rawRole === 'organizer') {
    if (!isAdmin && user.organizerStatus !== 'approved' && user.organizerRequestStatus !== 'approved' && user.role !== 'organizer') {
      throw new AppError('Unauthorized: You must submit an Organizer request and be approved by administration first.', 403);
    }
    requestedRole = 'organizer';
  } else {
    requestedRole = 'participant';
  }

  const updates = { 
    role: requestedRole,
    updatedAt: new Date(),
  };

  if (requestedRole === 'organizer') {
    const assignedClub = (targetClub && targetClub.trim()) || user.clubAffiliation || null;
    if (assignedClub) {
      updates.clubAffiliation = assignedClub;
    }
  }

  const updatedUser = await userRepository.update(userId, updates);
  return generateAuthResponse(updatedUser, userId, requestedRole);
};

/**
 * Service to handle Firebase ID token verification and user creation (Register).
 * Verifies Firebase token, records student cohort info, handles organizer requests,
 * and creates new user in Firestore database with default base role 'participant'.
 * @param {string} firebaseToken
 * @param {object} registrationData
 */
export const verifyFirebaseTokenAndRegister = async (firebaseToken, registrationData = {}) => {
  if (!firebaseAuth) {
    throw new AppError('Firebase Auth service is uninitialized on server', 500);
  }

  let decodedToken;
  try {
    decodedToken = await firebaseAuth.verifyIdToken(firebaseToken);
  } catch (error) {
    throw new AppError(`Firebase token verification failed: ${error.message}`, 401);
  }

  const { uid, email, name: tokenName, picture: tokenPicture } = decodedToken;

  if (!email) {
    throw new AppError('Authenticated Firebase account does not have an associated email address', 400);
  }

  const normalizedEmail = normalizeEmail(email);
  const isAdminEmail = isAuthorizedAdminEmail(normalizedEmail);

  // Fixed admin emails get 'admin', all other accounts strictly start as 'participant'
  const finalRole = isAdminEmail ? 'admin' : 'participant';

  const isOrganizerRequested =
    registrationData.accountType === 'Organizer' ||
    registrationData.accountType === 'organizer' ||
    registrationData.requestedRole === 'Organizer' ||
    registrationData.requestedRole === 'organizer' ||
    registrationData.role === 'organizer';

  const targetClub =
    registrationData.clubAffiliation ||
    registrationData.clubId ||
    registrationData.club ||
    null;

  if (isOrganizerRequested && (!targetClub || !targetClub.trim())) {
    throw new AppError('Club selection is required when requesting an Organizer account', 400);
  }

  const finalName = registrationData.name?.trim() || tokenName || email.split('@')[0] || 'BAUST User';
  const finalDepartment = registrationData.department?.trim() || null;
  const finalStudentId = registrationData.studentId?.trim() || null;
  const finalBatch = registrationData.batch?.trim() || null;
  const finalSection = registrationData.section?.trim() || null;
  const finalLevel = registrationData.level !== undefined && registrationData.level !== null ? String(registrationData.level).trim() : null;
  const finalTerm = registrationData.term !== undefined && registrationData.term !== null ? String(registrationData.term).trim() : null;
  const finalMobileNumber = registrationData.mobileNumber?.trim() || null;
  const finalPhotoURL = registrationData.photoURL || tokenPicture || null;

  // If admin email: pre-approved. If student requested organizer: pending administrative approval.
  const organizerRequestStatus = isAdminEmail ? 'approved' : (isOrganizerRequested ? 'pending' : 'none');
  const organizerStatus = isAdminEmail ? 'approved' : (isOrganizerRequested ? 'pending' : 'none');
  const clubAffiliation = isOrganizerRequested && targetClub ? targetClub.trim() : null;

  // Check if user already exists in Firestore (by UID or linked email)
  let user = (await userRepository.findById(uid)) || (await userRepository.findByEmail(normalizedEmail));

  if (user) {
    throw new AppError('An account with this email already exists. Please log in.', 409);
  }

  const userPayload = {
    name: finalName,
    email: normalizedEmail,
    role: finalRole,
    photoURL: finalPhotoURL,
    department: finalDepartment,
    studentId: finalStudentId,
    mobileNumber: finalMobileNumber,
    batch: finalBatch,
    section: finalSection,
    level: finalLevel,
    term: finalTerm,
    clubAffiliation,
    organizerRequestStatus,
    organizerStatus,
    organizerRejectionReason: null,
  };

  user = await userRepository.upsertUser(uid, userPayload);

  return generateAuthResponse(user, uid);
};

/**
 * Retrieve current user profile by UID.
 * @param {string} uid
 * @param {object|null} [fallbackUser=null]
 */
export const getCurrentUserProfile = async (uid, fallbackUser = null) => {
  const { user, effectiveRole } = await resolveUserProfileOrFallback(uid, fallbackUser);
  return formatUserResponse(user, effectiveRole);
};

/**
 * Retrieve current user profile by UID along with a freshly signed JWT
 * reflecting the user's latest role stored in Firestore.
 * @param {string} uid
 * @param {object|null} [fallbackUser=null]
 */
export const getCurrentUserProfileWithToken = async (uid, fallbackUser = null) => {
  const { user, effectiveRole } = await resolveUserProfileOrFallback(uid, fallbackUser);
  return generateAuthResponse(user, uid, effectiveRole);
};

/**
 * Email + Password Sign In.
 * Supports:
 * - Demo Admin account (`DEMO_ADMIN_EMAIL` / `DEMO_ADMIN_PASSWORD`) with automatic admin provisioning & quota fallback
 * - Regular Participant / Organizer accounts linked seamlessly by normalized email
 */
export const loginWithPassword = async ({ email, password, targetRole = null }) => {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !password) {
    throw new AppError('Email and password are required.', 400);
  }

  const isAdminEmail = isAuthorizedAdminEmail(normalizedEmail);
  assertAdminPortalEligibility(normalizedEmail, targetRole);
  const isDemoAdminEmail = normalizedEmail === DEMO_ADMIN_EMAIL;

  let cred = null;
  let user = null;
  let dbQuotaDegraded = false;

  try {
    cred = await authCredentialRepository.findByEmail(normalizedEmail);
    user = await userRepository.findByEmail(normalizedEmail);
    if (!user && cred?.uid) {
      user = await userRepository.findById(cred.uid);
    }
  } catch (err) {
    if (!isQuotaOrTimeoutError(err)) {
      throw err;
    }
    dbQuotaDegraded = true;
    console.warn(`[AuthService] Firestore quota exceeded during password login for ${normalizedEmail}`);
  }

  const demoPasswordMatched = isDemoAdminEmail && constantTimeEqualText(password, DEMO_ADMIN_PASSWORD);
  const storedPasswordMatched = cred?.passwordHash ? verifyPassword(password, cred.passwordHash) : false;

  if (!storedPasswordMatched && !demoPasswordMatched) {
    if (user && !cred?.passwordHash && !isDemoAdminEmail) {
      throw new AppError(
        'This account uses Google Sign-In and does not have a password yet. Sign in with Google or use Forgot Password to set one.',
        401
      );
    }
    throw new AppError('Invalid email or password.', 401);
  }

  if (dbQuotaDegraded) {
    const fallbackUid = user?.id || cred?.uid || (isDemoAdminEmail ? DEMO_ADMIN_UID : null);
    if (!fallbackUid) {
      throw new AppError('Service temporarily unavailable due to database quota. Please try again shortly.', 503);
    }
    const fallbackUser =
      user ||
      buildTokenVerifiedFallbackUser({
        uid: fallbackUid,
        email: normalizedEmail,
        name: isDemoAdminEmail ? 'BAUST Demo Admin' : undefined,
        isAdminEmail,
      });
    return generateAuthResponse(fallbackUser, fallbackUid);
  }

  if (!user && isDemoAdminEmail) {
    user = await ensureDemoAdminAccount();
  }

  if (!user) {
    throw new AppError('Invalid email or password.', 401);
  }

  const targetUid = user.id || cred?.uid || DEMO_ADMIN_UID;
  user = await syncUserRoleAndPhoto(user, targetUid, { isAdminEmail });

  if (isDemoAdminEmail && !cred?.passwordHash) {
    try {
      await authCredentialRepository.savePasswordHash(
        normalizedEmail,
        targetUid,
        hashPassword(DEMO_ADMIN_PASSWORD)
      );
    } catch (seedErr) {
      console.warn(`[AuthService] Non-fatal error seeding demo admin credential: ${seedErr.message}`);
    }
  }

  return generateAuthResponse(user, targetUid);
};

/**
 * Email + Password Sign Up.
 * Always creates regular users as 'participant' (or 'admin' if on FIXED_ADMIN_EMAILS).
 */
export const registerWithPassword = async ({ name, email, password }) => {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !password || !name?.trim()) {
    throw new AppError('Full name, email, and password are required.', 400);
  }

  const [existingUser, existingCred] = await Promise.all([
    userRepository.findByEmail(normalizedEmail),
    authCredentialRepository.findByEmail(normalizedEmail),
  ]);

  if (existingUser || existingCred) {
    throw new AppError(
      'An account with this email already exists. Please sign in or use Forgot Password to set a password.',
      409
    );
  }

  const uid = `pwd_${crypto.randomUUID()}`;
  const isAdminEmail = isAuthorizedAdminEmail(normalizedEmail);
  const finalRole = isAdminEmail ? 'admin' : 'participant';

  const user = await userRepository.upsertUser(
    uid,
    buildDefaultUserPayload({
      email: normalizedEmail,
      name: name.trim(),
      role: finalRole,
      organizerRequestStatus: isAdminEmail ? 'approved' : 'none',
      organizerStatus: isAdminEmail ? 'approved' : 'none',
    })
  );

  await authCredentialRepository.savePasswordHash(normalizedEmail, uid, hashPassword(password));
  return generateAuthResponse(user, uid);
};

const validateOtpRecord = async (normalizedEmail, otpRecord, otpCode) => {
  if (!otpRecord || otpRecord.used || !otpRecord.otpHash) {
    throw new AppError('Invalid or expired OTP code. Please request a new verification code.', 400);
  }

  const now = Date.now();
  if (now > toEpochMs(otpRecord.expiresAt)) {
    await passwordResetOtpRepository.updateOtp(normalizedEmail, { used: true });
    throw new AppError('This OTP code has expired. Please request a new verification code.', 400);
  }

  const attempts = Number(otpRecord.attempts || 0);
  if (attempts >= OTP_MAX_ATTEMPTS) {
    throw new AppError('Too many incorrect OTP attempts. Please request a new verification code.', 429);
  }

  const cleanOtp = String(otpCode || '').trim();
  const candidateHash = sha256Hex(`${normalizedEmail}:${cleanOtp}`);
  if (!constantTimeEqualText(candidateHash, otpRecord.otpHash)) {
    const nextAttempts = attempts + 1;
    await passwordResetOtpRepository.updateOtp(normalizedEmail, { attempts: nextAttempts });
    const remaining = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
    throw new AppError(
      remaining > 0
        ? `Incorrect OTP code. ${remaining} attempt(s) remaining.`
        : 'Too many incorrect OTP attempts. Please request a new verification code.',
      remaining > 0 ? 400 : 429
    );
  }
};

/**
 * Step 1 of Forgot Password: Generate 6-digit OTP and send via Gmail/SMTP.
 * @param {string} email
 * @param {{ sendOtpEmail?: Function }} [options]
 */
export const requestPasswordResetOtp = async (email, options = {}) => {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) {
    throw new AppError('Please enter a valid email address.', 400);
  }

  const sendOtpEmail = options.sendOtpEmail || sendPasswordResetOtpEmail;
  if (!options.sendOtpEmail && !isSmtpConfigured()) {
    throw new AppError(
      'Gmail OTP delivery is not configured on the server yet (missing SMTP credentials). Please use Sign In with Google or contact the administrator.',
      503,
      { code: 'SMTP_NOT_CONFIGURED' }
    );
  }

  const [existingUser, existingCred, existingOtp] = await Promise.all([
    userRepository.findByEmail(normalizedEmail),
    authCredentialRepository.findByEmail(normalizedEmail),
    passwordResetOtpRepository.findByEmail(normalizedEmail),
  ]);

  if (!existingUser && !existingCred && normalizedEmail !== DEMO_ADMIN_EMAIL) {
    throw new AppError(
      'No account found with this email address. Please create an account or Sign In with Google first.',
      404
    );
  }

  const now = Date.now();
  if (existingOtp && !existingOtp.used && existingOtp.lastSentAt) {
    const elapsedMs = now - toEpochMs(existingOtp.lastSentAt);
    if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
      const waitSeconds = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000);
      throw new AppError(`Please wait ${waitSeconds}s before requesting another OTP code.`, 429, {
        code: 'OTP_COOLDOWN',
        retryAfterSeconds: waitSeconds,
      });
    }
  }

  const otp = generateSixDigitOtp();
  const otpHash = sha256Hex(`${normalizedEmail}:${otp}`);

  const mailResult = await sendOtpEmail({
    to: normalizedEmail,
    name: existingUser?.name || (normalizedEmail === DEMO_ADMIN_EMAIL ? 'BAUST Demo Admin' : null),
    otp,
    expiresMinutes: OTP_EXPIRES_MINUTES,
  });

  if (!mailResult?.sent) {
    throw new AppError(
      mailResult?.error || 'Could not deliver OTP email right now. Please try again shortly.',
      503,
      { code: 'OTP_EMAIL_FAILED', reason: mailResult?.reason || 'unknown' }
    );
  }

  await passwordResetOtpRepository.saveOtp(normalizedEmail, {
    otpHash,
    expiresAt: new Date(now + OTP_EXPIRES_MS),
    lastSentAt: new Date(now),
    attempts: 0,
    used: false,
    verified: false,
    resetTokenHash: null,
    resetTokenExpiresAt: null,
  });

  return {
    email: normalizedEmail,
    expiresInMinutes: OTP_EXPIRES_MINUTES,
    cooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
  };
};

/**
 * Step 2 of Forgot Password: Verify 6-digit OTP and issue single-use reset token.
 */
export const verifyPasswordResetOtp = async ({ email, otp }) => {
  const normalizedEmail = normalizeEmail(email);
  const otpRecord = await passwordResetOtpRepository.findByEmail(normalizedEmail);
  await validateOtpRecord(normalizedEmail, otpRecord, otp);

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new AppError('Server configuration error: JWT_SECRET missing', 500);
  }

  const resetToken = jwt.sign(
    {
      email: normalizedEmail,
      purpose: 'password_reset',
      jti: crypto.randomBytes(12).toString('hex'),
    },
    jwtSecret,
    { expiresIn: '15m' }
  );

  await passwordResetOtpRepository.updateOtp(normalizedEmail, {
    verified: true,
    otpHash: null,
    resetTokenHash: sha256Hex(resetToken),
    resetTokenExpiresAt: new Date(Date.now() + RESET_TOKEN_EXPIRES_MS),
  });

  return {
    email: normalizedEmail,
    verified: true,
    resetToken,
    expiresInMinutes: 15,
  };
};

/**
 * Step 3 of Forgot Password: Verify reset token (or OTP) and store new hashed password.
 */
export const resetPasswordWithOtp = async ({ email, resetToken = null, otp = null, newPassword }) => {
  const normalizedEmail = normalizeEmail(email);
  if (!newPassword || newPassword.length < 6) {
    throw new AppError('New password must be at least 6 characters.', 400);
  }

  const otpRecord = await passwordResetOtpRepository.findByEmail(normalizedEmail);
  if (!otpRecord || otpRecord.used) {
    throw new AppError('Password reset session is invalid or expired. Please request a new OTP.', 400);
  }

  if (resetToken) {
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new AppError('Server configuration error: JWT_SECRET missing', 500);
    }
    let decoded;
    try {
      decoded = jwt.verify(resetToken, jwtSecret);
    } catch {
      throw new AppError('Reset verification token expired. Please verify a new OTP.', 400);
    }
    if (decoded?.purpose !== 'password_reset' || normalizeEmail(decoded?.email) !== normalizedEmail) {
      throw new AppError('Invalid password reset verification token.', 400);
    }
    if (
      !otpRecord.verified ||
      !otpRecord.resetTokenHash ||
      !constantTimeEqualText(sha256Hex(resetToken), otpRecord.resetTokenHash) ||
      Date.now() > toEpochMs(otpRecord.resetTokenExpiresAt)
    ) {
      throw new AppError('Reset session expired or already used. Please request a new OTP.', 400);
    }
  } else if (otp) {
    await validateOtpRecord(normalizedEmail, otpRecord, otp);
  } else {
    throw new AppError('Verification token or OTP code is required.', 400);
  }

  let existingUser = await userRepository.findByEmail(normalizedEmail);
  const existingCred = await authCredentialRepository.findByEmail(normalizedEmail);

  let targetUid = existingUser?.id || existingCred?.uid;
  if (!existingUser) {
    if (normalizedEmail === DEMO_ADMIN_EMAIL) {
      existingUser = await ensureDemoAdminAccount();
      targetUid = existingUser.id;
    } else {
      targetUid = targetUid || `pwd_${crypto.randomUUID()}`;
      const isAdminEmail = isAuthorizedAdminEmail(normalizedEmail);
      existingUser = await userRepository.upsertUser(
        targetUid,
        buildDefaultUserPayload({
          email: normalizedEmail,
          role: isAdminEmail ? 'admin' : 'participant',
        })
      );
    }
  }

  await authCredentialRepository.savePasswordHash(
    normalizedEmail,
    targetUid,
    hashPassword(newPassword)
  );

  await passwordResetOtpRepository.updateOtp(normalizedEmail, {
    used: true,
    verified: true,
    otpHash: null,
    resetTokenHash: null,
    consumedAt: new Date(),
  });

  return {
    email: normalizedEmail,
    passwordReset: true,
  };
};
