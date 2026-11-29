import axios from 'axios';

/**
 * Pre-configured Axios instance with base URL and JWT interceptors.
 */
const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api/v1',
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15000,
});

/**
 * Request Interceptor: Attach JWT bearer token from sessionStorage if present.
 */
api.interceptors.request.use(
  (config) => {
    const token =
      typeof window !== 'undefined'
        ? sessionStorage.getItem('token')
        : null;
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

/**
 * Response Interceptor: Handle token refresh headers, role-sync retries, and unauthorized session expirations.
 */
api.interceptors.response.use(
  (response) => {
    const headerToken =
      response?.headers?.['x-refreshed-token'] ||
      (typeof response?.headers?.get === 'function' ? response.headers.get('x-refreshed-token') : null);
    const bodyToken = response?.data?.token || null;
    const refreshedToken = headerToken || bodyToken;
    const payloadUser =
      response?.data?.data?.user ||
      (response?.data?.data &&
      typeof response.data.data === 'object' &&
      (response.data.data.uid || response.data.data.id) &&
      response.data.data.email
        ? response.data.data
        : null);

    if (typeof window !== 'undefined') {
      if (refreshedToken) {
        const current = sessionStorage.getItem('token');
        if (current !== refreshedToken) {
          sessionStorage.setItem('token', refreshedToken);
          if (payloadUser) {
            window.dispatchEvent(
              new CustomEvent('auth:user-synced', {
                detail: { token: refreshedToken, user: payloadUser },
              })
            );
          } else {
            window.dispatchEvent(
              new CustomEvent('auth:token-refreshed', { detail: { token: refreshedToken } })
            );
          }
        } else if (payloadUser) {
          window.dispatchEvent(
            new CustomEvent('auth:user-synced', {
              detail: { token: refreshedToken, user: payloadUser },
            })
          );
        }
      }
    }
    return response;
  },
  async (error) => {
    if (error.response) {
      const { status, data, config, headers } = error.response;

      const refreshedToken =
        headers?.['x-refreshed-token'] ||
        (typeof headers?.get === 'function' ? headers.get('x-refreshed-token') : null);
      if (refreshedToken && typeof window !== 'undefined') {
        sessionStorage.setItem('token', refreshedToken);
        window.dispatchEvent(
          new CustomEvent('auth:token-refreshed', { detail: { token: refreshedToken } })
        );
      }

      // Handle expired session or unauthorized token
      if (status === 401) {
        if (typeof window !== 'undefined') {
          sessionStorage.removeItem('token');
          localStorage.removeItem('token');
        }
        window.dispatchEvent(new CustomEvent('auth:unauthorized'));
      }

      // If role permission check failed with a stale client role/token, sync from /auth/me once and retry if role changed
      const errMessage = data?.error?.message || data?.message || '';
      if (
        status === 403 &&
        config &&
        !config._retriedRoleSync &&
        !String(config.url || '').includes('/auth/me') &&
        /forbidden:\s*role/i.test(errMessage) &&
        typeof window !== 'undefined' &&
        sessionStorage.getItem('token')
      ) {
        config._retriedRoleSync = true;
        try {
          const syncRes = await api.get('/auth/me', {
            params: { _t: Date.now() },
            headers: { 'Cache-Control': 'no-cache' },
          });
          const freshToken = syncRes.data?.token;
          const freshUser = syncRes.data?.data?.user || syncRes.data?.data;
          if (freshToken) {
            sessionStorage.setItem('token', freshToken);
          }
          if (freshUser) {
            window.dispatchEvent(
              new CustomEvent('auth:user-synced', {
                detail: { token: freshToken || sessionStorage.getItem('token'), user: freshUser },
              })
            );
          }
          const updatedRole = String(freshUser?.role || '').trim().toLowerCase();
          if (updatedRole && !errMessage.toLowerCase().includes(`role '${updatedRole}'`)) {
            if (config.headers) {
              config.headers.Authorization = `Bearer ${freshToken || sessionStorage.getItem('token')}`;
            }
            return api.request(config);
          }
        } catch {
          // fall through to original 403 error
        }
      }
    }
    return Promise.reject(error);
  }
);

export default api;

