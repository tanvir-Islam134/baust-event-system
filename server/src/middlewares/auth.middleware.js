import jwt from 'jsonwebtoken';
import { AppError } from './errorHandler.js';
import { userRepository } from '../repositories/user.repository.js';
import { isUserProfileComplete } from '../services/user.service.js';

const hasConfiguredFirebase = () =>
  Boolean(
    process.env.FIRESTORE_EMULATOR_HOST ||
      (process.env.FIREBASE_PROJECT_ID &&
        process.env.FIREBASE_CLIENT_EMAIL &&
        process.env.FIREBASE_PRIVATE_KEY &&
        !process.env.FIREBASE_PRIVATE_KEY.includes('YOUR_PRIVATE_KEY_HERE'))
  );

/**
 * Factory for authentication middleware so DB role lookups can also be tested cleanly.
 */
export const createRequireAuth = (
  findUserById = (uid) => userRepository.findById(uid),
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
      let resolvedUser = decoded;

      // Verify live user record from Firestore so role promotions/changes apply immediately
      if (isDbConfigured() && decoded?.uid) {
        const dbUser = await findUserById(decoded.uid);
        if (!dbUser) {
          return next(new AppError('User account not found. Please log in again.', 401));
        }

        resolvedUser = {
          ...decoded,
          email: dbUser.email || decoded.email,
          name: dbUser.name || decoded.name || null,
          role: dbUser.role || decoded.role || 'participant',
          clubAffiliation: dbUser.clubAffiliation || null,
          organizerStatus: dbUser.organizerStatus || null,
          organizerRequestStatus: dbUser.organizerRequestStatus || null,
          profileComplete: isUserProfileComplete(dbUser, dbUser.role),
        };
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
    req.user = decoded;

    if (hasConfiguredFirebase() && decoded?.uid) {
      const dbUser = await userRepository.findById(decoded.uid);
      if (dbUser) {
        req.user = {
          ...decoded,
          email: dbUser.email || decoded.email,
          name: dbUser.name || decoded.name || null,
          role: dbUser.role || decoded.role || 'participant',
          clubAffiliation: dbUser.clubAffiliation || null,
          organizerStatus: dbUser.organizerStatus || null,
          organizerRequestStatus: dbUser.organizerRequestStatus || null,
          profileComplete: isUserProfileComplete(dbUser, dbUser.role),
        };
      }
    }
  } catch {
    req.user = null;
  }

  next();
};

/**
 * Middleware to authorize requests based on user roles.
 * Allowed roles: 'admin' | 'organizer' | 'participant' | 'guest'
 * @param {string | string[]} allowedRoles - Single role or array of allowed roles
 */
export const requireRole = (allowedRoles) => {
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];

  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required before role verification', 401));
    }

    if (!roles.includes(req.user.role)) {
      return next(
        new AppError(
          `Forbidden: Role '${req.user.role}' lacks permissions for this action. Required: [${roles.join(', ')}]`,
          403
        )
      );
    }

    next();
  };
};
