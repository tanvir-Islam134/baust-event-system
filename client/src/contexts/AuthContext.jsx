import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleAuthProvider } from '../firebase.js';
import api from '../services/api.js';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => {
    if (typeof window === 'undefined') return null;
    try {
      // Clear legacy localStorage token so past sessions do not auto-reconnect
      localStorage.removeItem('token');
    } catch (e) {}
    return sessionStorage.getItem('token') || null;
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const refreshInFlightRef = useRef(null);
  const lastSyncAtRef = useRef(0);
  const profileVersionRef = useRef(0);

  const applyUserUpdate = useCallback((nextUserOrUpdater, nextToken = null) => {
    profileVersionRef.current += 1;
    lastSyncAtRef.current = Date.now();
    if (nextToken && typeof window !== 'undefined') {
      sessionStorage.setItem('token', nextToken);
      setToken(nextToken);
    }
    setUser(nextUserOrUpdater);
  }, []);

  const refreshUser = useCallback(async ({ force = false } = {}) => {
    if (typeof window === 'undefined') return null;
    const activeToken = sessionStorage.getItem('token');
    if (!activeToken) return null;
    if (!force && refreshInFlightRef.current) return refreshInFlightRef.current;

    const requestVersion = profileVersionRef.current;

    const promise = (async () => {
      try {
        const res = await api.get('/auth/me', {
          params: { _t: Date.now() },
          headers: { 'Cache-Control': 'no-cache' },
        });
        const freshToken = res.data?.token;
        const profile = res.data?.data?.user || res.data?.data || res.data;
        // Ignore stale /auth/me snapshots if a newer profile mutation already committed locally
        if (profileVersionRef.current !== requestVersion) {
          return null;
        }
        if (freshToken) {
          sessionStorage.setItem('token', freshToken);
          setToken(freshToken);
        }
        if (profile) {
          setUser(profile);
        }
        lastSyncAtRef.current = Date.now();
        return profile;
      } catch (err) {
        console.warn('[AuthContext] Failed to refresh user profile:', err.message);
        return null;
      } finally {
        if (refreshInFlightRef.current === promise) {
          refreshInFlightRef.current = null;
        }
      }
    })();

    refreshInFlightRef.current = promise;
    return promise;
  }, []);

  // Initialize and verify stored session on app load
  useEffect(() => {
    const initAuth = async () => {
      // Purge any stale legacy localStorage token
      try {
        localStorage.removeItem('token');
      } catch (e) {}

      const storedToken = sessionStorage.getItem('token');
      if (storedToken) {
        try {
          const res = await api.get('/auth/me', {
            params: { _t: Date.now() },
            headers: { 'Cache-Control': 'no-cache' },
          });
          const freshToken = res.data?.token;
          const profile = res.data?.data?.user || res.data?.data || res.data;
          if (freshToken) {
            sessionStorage.setItem('token', freshToken);
            setToken(freshToken);
          } else {
            setToken(storedToken);
          }
          setUser(profile);
          lastSyncAtRef.current = Date.now();
        } catch (err) {
          console.warn('[AuthContext] Session expired or invalid:', err.message);
          sessionStorage.removeItem('token');
          setUser(null);
          setToken(null);
        }
      } else {
        // No active tab session: ensure user is null and clear lingering Firebase Auth
        setUser(null);
        setToken(null);
        try {
          await signOut(auth);
        } catch (e) {}
      }
      setLoading(false);
    };

    initAuth();

    // Listen to global 401 unauthorized events from Axios interceptor
    const handleUnauthorized = () => {
      setUser(null);
      setToken(null);
      sessionStorage.removeItem('token');
      localStorage.removeItem('token');
    };

    const handleSyncSession = () => {
      if (sessionStorage.getItem('token')) {
        refreshUser();
      }
    };

    const handleTokenRefreshed = (evt) => {
      const nextToken = evt?.detail?.token || sessionStorage.getItem('token');
      if (nextToken) {
        setToken(nextToken);
      }
      if (!evt?.detail?.skipRefresh) {
        refreshUser();
      }
    };

    const handleUserSynced = (evt) => {
      const nextToken = evt?.detail?.token;
      const nextUser = evt?.detail?.user;
      if (nextUser) {
        applyUserUpdate(nextUser, nextToken || null);
      } else if (nextToken) {
        setToken(nextToken);
      }
    };

    const handleFocusOrVisible = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      if (!sessionStorage.getItem('token')) return;
      if (Date.now() - lastSyncAtRef.current > 60000) {
        refreshUser();
      }
    };

    window.addEventListener('auth:unauthorized', handleUnauthorized);
    window.addEventListener('auth:sync-session', handleSyncSession);
    window.addEventListener('auth:token-refreshed', handleTokenRefreshed);
    window.addEventListener('auth:user-synced', handleUserSynced);
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    return () => {
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
      window.removeEventListener('auth:sync-session', handleSyncSession);
      window.removeEventListener('auth:token-refreshed', handleTokenRefreshed);
      window.removeEventListener('auth:user-synced', handleUserSynced);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, [refreshUser, applyUserUpdate]);

  /**
   * Google Sign-in flow (Existing users only):
   * 1. Trigger Firebase Web SDK Google Auth popup
   * 2. Obtain Firebase ID token
   * 3. Exchange with backend /api/v1/auth/login for custom JWT and user profile
   * 4. Persist custom JWT to sessionStorage and state
   */
  const loginWithGoogle = async (targetRole = null, targetClub = null) => {
    try {
      setError(null);
      setLoading(true);

      const result = await signInWithPopup(auth, googleAuthProvider);
      const firebaseToken = await result.user.getIdToken();

      const payload = { firebaseToken };
      if (targetRole) payload.targetRole = targetRole;
      if (targetClub) payload.targetClub = targetClub;

      const response = await api.post('/auth/login', payload);
      const { token: customToken, user: userProfile } = response.data.data;

      sessionStorage.setItem('token', customToken);
      localStorage.removeItem('token');
      setToken(customToken);
      setUser(userProfile);

      return { success: true, user: userProfile };
    } catch (err) {
      // Immediately clear Firebase session on failure
      try {
        await signOut(auth);
      } catch (signOutErr) {
        // ignore
      }
      sessionStorage.removeItem('token');
      localStorage.removeItem('token');
      setToken(null);
      setUser(null);

      const errorMessage =
        err.response?.data?.error?.message ||
        err.response?.data?.message ||
        err.message ||
        'Login failed';
      setError(errorMessage);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const extractAuthError = (err, fallback) =>
    err.response?.data?.error?.message ||
    err.response?.data?.message ||
    err.message ||
    fallback;

  /**
   * Email + Password Sign In (Participant / Organizer / Demo Admin).
   */
  const loginWithPassword = async ({ email, password, targetRole = null }) => {
    try {
      setError(null);
      setLoading(true);

      const payload = { email, password };
      if (targetRole) payload.targetRole = targetRole;

      const response = await api.post('/auth/password/login', payload);
      const { token: customToken, user: userProfile } = response.data.data;

      sessionStorage.setItem('token', customToken);
      localStorage.removeItem('token');
      setToken(customToken);
      setUser(userProfile);

      return { success: true, user: userProfile };
    } catch (err) {
      sessionStorage.removeItem('token');
      localStorage.removeItem('token');
      setToken(null);
      setUser(null);
      setError(extractAuthError(err, 'Email sign in failed'));
      throw err;
    } finally {
      setLoading(false);
    }
  };

  /**
   * Email + Password Account Registration (starts as Participant unless fixed Admin).
   */
  const registerWithPassword = async ({ name, email, password }) => {
    try {
      setError(null);
      setLoading(true);

      const response = await api.post('/auth/password/register', { name, email, password });
      const { token: customToken, user: userProfile } = response.data.data;

      sessionStorage.setItem('token', customToken);
      localStorage.removeItem('token');
      setToken(customToken);
      setUser(userProfile);

      return { success: true, user: userProfile };
    } catch (err) {
      sessionStorage.removeItem('token');
      localStorage.removeItem('token');
      setToken(null);
      setUser(null);
      setError(extractAuthError(err, 'Account registration failed'));
      throw err;
    } finally {
      setLoading(false);
    }
  };

  /**
   * Forgot Password Step 1: Send 6-digit OTP to user's Gmail/email.
   */
  const requestPasswordOtp = async (email) => {
    const response = await api.post('/auth/password/forgot', { email });
    return response.data;
  };

  /**
   * Forgot Password Step 2: Verify 6-digit OTP code.
   */
  const verifyPasswordOtp = async ({ email, otp }) => {
    const response = await api.post('/auth/password/verify-otp', { email, otp });
    return response.data;
  };

  /**
   * Forgot Password Step 3: Set new password using verified reset token or OTP.
   */
  const resetPasswordWithOtp = async ({ email, resetToken, otp, newPassword }) => {
    const response = await api.post('/auth/password/reset', {
      email,
      resetToken,
      otp,
      newPassword,
    });
    return response.data;
  };

  /**
   * Google Sign-up / Registration flow (New user creation):
   * 1. Trigger Firebase Web SDK Google Auth popup
   * 2. Obtain Firebase ID token
   * 3. Call backend /api/v1/auth/register to create user in database
   * 4. Persist custom JWT to sessionStorage and state
   */
  const registerWithGoogle = async () => {
    try {
      setError(null);
      setLoading(true);

      const result = await signInWithPopup(auth, googleAuthProvider);
      const firebaseToken = await result.user.getIdToken();

      const response = await api.post('/auth/register', { firebaseToken });
      const { token: customToken, user: userProfile } = response.data.data;

      sessionStorage.setItem('token', customToken);
      localStorage.removeItem('token');
      setToken(customToken);
      setUser(userProfile);

      return { success: true, user: userProfile };
    } catch (err) {
      try {
        await signOut(auth);
      } catch (signOutErr) {
        // ignore
      }
      sessionStorage.removeItem('token');
      localStorage.removeItem('token');
      setToken(null);
      setUser(null);

      const errorMessage =
        err.response?.data?.error?.message ||
        err.response?.data?.message ||
        err.message ||
        'Registration failed';
      setError(errorMessage);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  /**
   * Complete registration with student/organizer profile form data.
   * Sends { firebaseToken, ...details } to /api/v1/auth/register,
   * stores custom JWT, and sets user state.
   */
  const completeRegistration = async (registrationPayload) => {
    try {
      setError(null);
      setLoading(true);

      const response = await api.post('/auth/register', registrationPayload);
      const { token: customToken, user: userProfile } = response.data.data;

      sessionStorage.setItem('token', customToken);
      localStorage.removeItem('token');
      setToken(customToken);
      setUser(userProfile);

      return { success: true, user: userProfile };
    } catch (err) {
      try {
        await signOut(auth);
      } catch (signOutErr) {
        // ignore
      }
      sessionStorage.removeItem('token');
      localStorage.removeItem('token');
      setToken(null);
      setUser(null);

      const errorMessage =
        err.response?.data?.error?.message ||
        err.response?.data?.message ||
        err.message ||
        'Registration failed';
      setError(errorMessage);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  /**
   * Logout flow:
   * Cleans up Firebase Auth session, sessionStorage/localStorage custom JWT, and React state.
   * Directs user immediately to the 1st interface page (Home Page '/').
   */
  const logout = async () => {
    try {
      await signOut(auth);
    } catch (err) {
      console.warn('[AuthContext] Firebase signOut warning:', err.message);
    } finally {
      sessionStorage.removeItem('token');
      localStorage.removeItem('token');
      setUser(null);
      setToken(null);
      if (typeof window !== 'undefined' && window.location.pathname !== '/') {
        window.location.href = '/';
      }
    }
  };

  /**
   * Account Deletion flow:
   * Calls backend DELETE /users/me, cleans up Firebase Auth session,
   * removes sessionStorage/localStorage custom JWT, and clears React state.
   */
  const deleteAccount = async () => {
    try {
      await api.delete('/users/me');
    } finally {
      try {
        await signOut(auth);
      } catch (err) {
        console.warn('[AuthContext] Firebase signOut warning after delete:', err.message);
      }
      sessionStorage.removeItem('token');
      localStorage.removeItem('token');
      setUser(null);
      setToken(null);
      if (typeof window !== 'undefined' && window.location.pathname !== '/') {
        window.location.href = '/';
      }
    }
  };

  /**
   * Switch active user role on the fly for project testing/evaluation.
   */
  const switchRole = async (targetRole, targetClub = null) => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.post('/auth/switch-role', {
        role: targetRole,
        clubAffiliation: targetClub,
      });
      const { token: customToken, user: userProfile } = res.data.data;

      sessionStorage.setItem('token', customToken);
      localStorage.removeItem('token');
      setToken(customToken);
      setUser(userProfile);
      return { success: true, user: userProfile };
    } catch (err) {
      const errorMessage =
        err.response?.data?.error?.message ||
        err.response?.data?.message ||
        err.message ||
        'Role switch failed';
      setError(errorMessage);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const isPendingOrganizer =
    !!user &&
    (user.organizerRequestStatus === 'pending' || user.organizerStatus === 'pending') &&
    user.role !== 'organizer' &&
    user.role !== 'admin';

  const value = {
    user,
    token,
    loading,
    error,
    isAuthenticated: !!token && !!user,
    isPendingOrganizer,
    loginWithGoogle,
    loginWithPassword,
    registerWithPassword,
    requestPasswordOtp,
    verifyPasswordOtp,
    resetPasswordWithOtp,
    registerWithGoogle,
    completeRegistration,
    switchRole,
    logout,
    deleteAccount,
    refreshUser,
    setUser: applyUserUpdate,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
