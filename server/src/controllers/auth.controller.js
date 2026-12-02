import * as authService from '../services/auth.service.js';

/**
 * Handle Firebase token authentication for existing users (Login).
 */
export const login = async (req, res, next) => {
  try {
    const { firebaseToken, targetRole, targetClub } = req.body;
    const authData = await authService.verifyFirebaseTokenAndLogin(firebaseToken, { targetRole, targetClub });

    res.status(200).json({
      success: true,
      message: 'Authentication successful',
      data: authData,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Handle Firebase token verification and new user creation (Register).
 */
export const register = async (req, res, next) => {
  try {
    const { firebaseToken, ...registrationData } = req.body;
    const authData = await authService.verifyFirebaseTokenAndRegister(firebaseToken, registrationData);

    res.status(201).json({
      success: true,
      message: 'Registration successful',
      data: authData,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Switch current user's role on the fly (Demo / Supervisor testing mode).
 */
export const switchRole = async (req, res, next) => {
  try {
    const { role, clubAffiliation } = req.body;
    const authData = await authService.switchUserRole(req.user.uid, role, clubAffiliation);

    res.status(200).json({
      success: true,
      message: `Switched to ${authData.user.role} role successfully`,
      data: authData,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get current authenticated user profile.
 */
export const getMe = async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    const authData = await authService.getCurrentUserProfileWithToken(req.user.uid, req.user);

    res.status(200).json({
      success: true,
      data: authData.user,
      token: authData.token,
    });
  } catch (error) {
    next(error);
  }
};
