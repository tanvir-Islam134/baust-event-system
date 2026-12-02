import jwt from 'jsonwebtoken';
import { AppError } from './errorHandler.js';
import { admin } from '../config/firebase.js';
import { userRepository } from '../repositories/user.repository.js';
import { isUserProfileComplete } from '../services/user.service.js';
import { enforceAdminRoleEligibility } from '../config/admin.js';
import { isQuotaOrTimeoutError } from '../utils/firestoreResilience.js';

export const hasConfiguredFirebase = () =>
  Boolean(
    process.env.FIRESTORE_EMULATOR_HOST ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS ||
      process.env.FIREBASE_SERVICE_ACCOUNT ||
      admin.apps?.[0]?.options?.credential ||
      (process.env.FIREBASE_PROJECT_ID &&
        process.env.FIREBASE_CLIENT_EMAIL &&
        process.env.FIREBASE_PRIVATE_KEY &&
        !process.env.FIREBASE_PRIVATE_KEY.includes('YOUR_PRIVATE_KEY_HERE'))
  );

const normalizeRole = (role) => String(role || 'participant').trim().toLowerCase() || 'participant';

const defaultFindUserById = async (uid) => {
  const byId = await userRepository.findById(uid);
  if (byId) return byId;
  // Defensive fallback if a user record was stored with an alternate document ID
  const byUidField = await userRepository.find([['uid', '==', uid]], { limit: 1 });
  return byUidField?.[0] || null;
};

/**
 * Synchronize decoded JWT user payload against live Firestore user record and issue a
 * fresh `X-Refreshed-Token` response header whenever the DB role differs from the token claim.
 */
const syncPayloadWithDatabase = async (
  decoded,
  findUserById,
  isDbConfigured,
  res = null
) => {
  if (!isDbConfigured() || !decoded?.uid) {
    return {
      ...decoded,
      role: enforceAdminRoleEligibility(decoded?.email, normalizeRole(decoded?.role)),
      _dbSynced: false,
    };
  }

  let dbUser;
  try {
    dbUser = await findUserById(decoded.uid);
  } catch (err) {
    if (!isQuotaOrTimeoutError(err)) {
      throw err;
    }
    const safeRole = enforceAdminRoleEligibility(decoded?.email, normalizeRole(decoded?.role));
    return {
      ...decoded,
      role: safeRole,
      _dbSynced: false,
      _quotaDegraded: true,
    };
  }
  if (!dbUser) {
    return null;
  }

  const rawDbRole = normalizeRole(dbUser.role || decoded.role);
  const dbRole = enforceAdminRoleEligibility(dbUser.email || decoded.email, rawDbRole);
  const tokenRole = normalizeRole(decoded.role);

  if (res && dbRole !== tokenRole && process.env.JWT_SECRET) {
    try {
      const freshToken = jwt.sign(
        {
          uid: dbUser.id || decoded.uid,
          email: dbUser.email || decoded.email,
          role: dbRole,
        },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
      );
      res.setHeader('X-Refreshed-Token', freshToken);
    } catch (signErr) {
      console.warn('[AuthMiddleware] Failed to sign refreshed token header:', signErr.message);
    }
  }

  return {
    ...decoded,
    uid: dbUser.id || decoded.uid,
    email: dbUser.email || decoded.email,
    name: dbUser.name || decoded.name || null,
    role: dbRole,
    clubAffiliation: dbUser.clubAffiliation || null,
    organizerStatus: dbUser.organizerStatus || null,
    organizerRequestStatus: dbUser.organizerRequestStatus || null,
    profileComplete: isUserProfileComplete(dbUser, dbRole),
    _dbSynced: true,
  };
};

/**
 * Factory for authentication middleware so DB role lookups can also be tested cleanly.
 */
export const createRequireAuth = (
  findUserById = defaultFindUserById,
  isDbConfigured = hasConfiguredFirebase
) => {
  return async (req, res, next) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next(new AppError('Authentication required: Bearer token missing', 401));
    }

    const token = authHeader.split(' ')[1];
    const jwtSecret = process.env.JWT_SECRET;

    if (!jwtSecret) {
      return next(new AppError('Server configuration error: JWT_SECRET not configured', 500));
    }

    try {
      const decoded = jwt.verify(token, jwtSecret);
      const resolvedUser = await syncPayloadWithDatabase(
        decoded,
        findUserById,
        isDbConfigured,
        res
      );

      if (!resolvedUser) {
        return next(new AppError('User account not found. Please log in again.', 401));
      }

      // Attach synchronized user payload { uid, email, role, clubAffiliation, ... }
      req.user = resolvedUser;
      next();
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        return next(new AppError('Session expired. Please log in again.', 401));
      }
      if (error.name === 'JsonWebTokenError' || error.name === 'NotBeforeError') {
        return next(new AppError('Invalid authentication token', 401));
      }
      return next(error);
    }
  };
};

/**
 * Middleware to authenticate requests via our custom JWT in Authorization header.
 */
export const requireAuth = createRequireAuth();

/**
 * Optional authentication middleware:
 * Populates req.user if a valid token is present; otherwise proceeds with req.user = null.
 */
export const optionalAuth = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    req.user = null;
    return next();
  }

  const token = authHeader.split(' ')[1];
  const jwtSecret = process.env.JWT_SECRET;

  if (!jwtSecret) {
    req.user = null;
    return next();
  }

  try {
    const decoded = jwt.verify(token, jwtSecret);
    const resolvedUser = await syncPayloadWithDatabase(
      decoded,
      defaultFindUserById,
      hasConfiguredFirebase,
      res
    );
    req.user = resolvedUser;
  } catch {
    req.user = null;
  }

  next();
};

/**
 * Factory for DB-verified role authorization middleware.
 * Ensures the permission check always verifies the user's current role from the database
 * before evaluating allowedRoles.
 */
export const createRequireRole = (
  allowedRoles,
  findUserById = defaultFindUserById,
  isDbConfigured = hasConfiguredFirebase
) => {
  const roles = (Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles]).map((r) =>
    normalizeRole(r)
  );

  return async (req, res, next) => {
    try {
      if (!req.user) {
        return next(new AppError('Authentication required before role verification', 401));
      }

      if (!req.user._dbSynced && isDbConfigured() && req.user.uid) {
        const synced = await syncPayloadWithDatabase(
          req.user,
          findUserById,
          isDbConfigured,
          res
        );
        if (!synced) {
          return next(new AppError('User account not found. Please log in again.', 401));
        }
        req.user = synced;
      }

      const currentRole = normalizeRole(req.user.role);
      req.user.role = currentRole;

      if (!roles.includes(currentRole)) {
        return next(
          new AppError(
            `Forbidden: Role '${currentRole}' lacks permissions for this action. Required: [${roles.join(', ')}]`,
            403
          )
        );
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};

/**
 * Middleware to authorize requests based on user roles.
 * Allowed roles: 'admin' | 'organizer' | 'participant' | 'guest'
 * @param {string | string[]} allowedRoles - Single role or array of allowed roles
 */
export const requireRole = (allowedRoles) => createRequireRole(allowedRoles);
