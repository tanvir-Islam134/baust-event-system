/**
 * Exclusive allowlist of authorized administrator Gmail accounts.
 * Locked in code so environment drift or unauthorized roles cannot grant admin access.
 */
export const FIXED_ADMIN_EMAILS = Object.freeze([
  'tanvirbaust134@gmail.com',
  'tanushreebd777@gmail.com',
  'tanvir.baust34@gmail.com',
]);

export const DEMO_ADMIN_EMAIL = (
  process.env.DEMO_ADMIN_EMAIL || 'tanvir.baust34@gmail.com'
)
  .trim()
  .toLowerCase();

export const DEMO_ADMIN_PASSWORD = String(process.env.DEMO_ADMIN_PASSWORD || '12345678');

export const DEMO_ADMIN_UID = 'demo-admin-tanvir-baust34';

/**
 * Normalize an email string for consistent case-insensitive comparisons.
 * @param {string|null|undefined} email
 * @returns {string}
 */
export const normalizeEmail = (email) =>
  typeof email === 'string' ? email.trim().toLowerCase() : '';

/**
 * Check whether an email belongs to the exclusive administrator allowlist.
 * @param {string|null|undefined} email
 * @returns {boolean}
 */
export const isAuthorizedAdminEmail = (email) => {
  const normalized = normalizeEmail(email);
  return Boolean(normalized && FIXED_ADMIN_EMAILS.includes(normalized));
};

/**
 * Resolve an account's effective role after enforcing admin eligibility.
 * Any non-allowlisted account holding 'admin' is downgraded to 'participant'.
 * @param {string|null|undefined} email
 * @param {string|null|undefined} role
 * @returns {string}
 */
export const enforceAdminRoleEligibility = (email, role) => {
  const normalizedRole = String(role || 'participant').trim().toLowerCase() || 'participant';
  if (normalizedRole === 'admin' && !isAuthorizedAdminEmail(email)) {
    return 'participant';
  }
  return normalizedRole;
};
