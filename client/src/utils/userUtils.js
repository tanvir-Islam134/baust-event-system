const hasValidValue = (val) => {
  if (val === null || val === undefined) return false;
  const cleaned = String(val).trim().toLowerCase();
  return Boolean(cleaned && cleaned !== 'null' && cleaned !== 'undefined' && cleaned !== 'n/a');
};

/**
 * Utility to verify whether a user's participant profile has all required academic cohort details.
 * A participant must have name, department, studentId, mobileNumber, batch, section, level, and term filled in.
 * Non-participant roles (organizer, admin) are exempt from student cohort details.
 *
 * @param {object|null} user - Decoded or API returned user profile
 * @returns {boolean}
 */
export const isParticipantProfileComplete = (user) => {
  if (!user) return false;
  // Non-participant roles (organizer, admin) don't need student cohort requirements
  if (user.role !== 'participant') return true;
  if (user.profileComplete === false) return false;

  const p = user.roleProfiles?.participant || {};
  const name = user.name || p.name;
  const department = p.department ?? user.department;
  const studentId = p.studentId ?? user.studentId;
  const mobileNumber = p.mobileNumber ?? user.mobileNumber;
  const batch = p.batch ?? user.batch;
  const section = p.section ?? user.section;
  const level = p.level !== null && p.level !== undefined ? p.level : user.level;
  const term = p.term !== null && p.term !== undefined ? p.term : user.term;

  return Boolean(
    hasValidValue(name) &&
    hasValidValue(department) &&
    hasValidValue(studentId) &&
    hasValidValue(mobileNumber) &&
    hasValidValue(batch) &&
    hasValidValue(section) &&
    hasValidValue(level) &&
    hasValidValue(term)
  );
};
