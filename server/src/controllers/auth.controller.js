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

/**
 * Handle Email + Password Sign In (Participant / Organizer / Demo Admin).
 */
export const loginWithPassword = async (req, res, next) => {
  try {
    const { email, password, targetRole } = req.body;
    const authData = await authService.loginWithPassword({ email, password, targetRole });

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
 * Handle Email + Password Registration (starts as Participant unless fixed Admin).
 */
export const registerWithPassword = async (req, res, next) => {
  try {
    const { name, email, password } = req.body;
    const authData = await authService.registerWithPassword({ name, email, password });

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
 * Step 1 of Forgot Password: send 6-digit OTP to user's Gmail/email.
 */
export const forgotPassword = async (req, res, next) => {
  try {
    const result = await authService.requestPasswordResetOtp(req.body.email);

    res.status(200).json({
      success: true,
      message: `A 6-digit verification OTP has been sent to ${result.email}.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Step 2 of Forgot Password: verify 6-digit OTP and issue reset token.
 */
export const verifyPasswordOtp = async (req, res, next) => {
  try {
    const { email, otp } = req.body;
    const result = await authService.verifyPasswordResetOtp({ email, otp });

    res.status(200).json({
      success: true,
      message: 'OTP verified successfully. You can now set a new password.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Step 3 of Forgot Password: update password using verified reset token or OTP.
 */
export const resetPassword = async (req, res, next) => {
  try {
    const { email, resetToken, otp, newPassword } = req.body;
    const result = await authService.resetPasswordWithOtp({
      email,
      resetToken,
      otp,
      newPassword,
    });

    res.status(200).json({
      success: true,
      message: 'Password updated successfully. You can now sign in with your new password.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};
