export const NAV_HISTORY_STORAGE_KEY = 'baust_nav_history_v1';
const MAX_HISTORY_ENTRIES = 25;

// Auth / transient routes should never become "Back to ..." targets from inside the app shell.
export const IGNORED_HISTORY_PATHS = new Set([
  '/login',
  '/register',
  '/onboarding',
  '/pending-approval',
]);

// Protected routes that unauthenticated guests cannot return to.
const PROTECTED_PATH_PREFIXES = [
  '/dashboard',
  '/my-events',
  '/profile',
  '/finances',
  '/users',
  '/events/create',
];

const DASHBOARD_TAB_META = {
  overview: {
    label: 'Dashboard',
    parentPath: '/',
    parentLabel: 'Home',
    isDashboardOverview: true,
  },
  'create-event': {
    label: 'Create Event',
    parentPath: '/dashboard',
    parentLabel: 'Dashboard',
  },
  'manage-events': {
    label: 'Manage My Events',
    parentPath: '/dashboard',
    parentLabel: 'Dashboard',
  },
  'review-queue': {
    label: 'Event Approval Queue',
    parentPath: '/dashboard',
    parentLabel: 'Dashboard',
  },
  'pending-registrations': {
    label: 'Pending Registrations',
    parentPath: '/dashboard',
    parentLabel: 'Dashboard',
  },
  budget: {
    label: 'Budget & Finances',
    parentPath: '/dashboard',
    parentLabel: 'Dashboard',
  },
  'gate-scanner': {
    label: 'Gate QR Scanner',
    parentPath: '/dashboard',
    parentLabel: 'Dashboard',
  },
  analytics: {
    label: 'Campus Analytics',
    parentPath: '/dashboard',
    parentLabel: 'Dashboard',
  },
  'activity-log': {
    label: 'Admin Activity Log',
    parentPath: '/dashboard',
    parentLabel: 'Dashboard',
  },
  venues: {
    label: 'Venues & Rooms',
    parentPath: '/dashboard',
    parentLabel: 'Dashboard',
  },
};

export function normalizePathname(pathname = '/') {
  if (!pathname || pathname === '/') return '/';
  return pathname.replace(/\/+$/, '') || '/';
}

export function formatSegmentTitle(raw = '') {
  return String(raw)
    .trim()
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function isProtectedRoute(pathname = '/') {
  const normalized = normalizePathname(pathname);
  return PROTECTED_PATH_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

/**
 * Resolve human-readable label and logical parent fallback for any app route.
 */
export function getRouteMeta(pathname = '/', search = '') {
  const normalizedPath = normalizePathname(pathname);
  const fullPath = `${normalizedPath}${search || ''}`;
  const isIgnoredAuthRoute = IGNORED_HISTORY_PATHS.has(normalizedPath);

  if (normalizedPath === '/') {
    return {
      fullPath,
      pathname: normalizedPath,
      search: search || '',
      key: 'home',
      label: 'Home',
      parentPath: null,
      parentLabel: null,
      guestParentPath: null,
      guestParentLabel: null,
      isDashboardOverview: false,
      isDashboardSubtab: false,
      isIgnoredAuthRoute: false,
    };
  }

  if (normalizedPath === '/dashboard') {
    const params = new URLSearchParams(search || '');
    const rawTab = params.get('tab') || 'overview';
    const tabMeta = DASHBOARD_TAB_META[rawTab] || {
      label: formatSegmentTitle(rawTab) || 'Dashboard',
      parentPath: '/dashboard',
      parentLabel: 'Dashboard',
      isDashboardOverview: false,
    };
    const isOverview = Boolean(tabMeta.isDashboardOverview);

    return {
      fullPath,
      pathname: normalizedPath,
      search: search || '',
      key: `dashboard-${rawTab}`,
      label: tabMeta.label,
      parentPath: tabMeta.parentPath,
      parentLabel: tabMeta.parentLabel,
      guestParentPath: '/',
      guestParentLabel: 'Home',
      isDashboardOverview: isOverview,
      isDashboardSubtab: !isOverview,
      isIgnoredAuthRoute: false,
    };
  }

  if (normalizedPath === '/events') {
    return {
      fullPath,
      pathname: normalizedPath,
      search: search || '',
      key: 'events',
      label: 'All Events',
      parentPath: '/dashboard',
      parentLabel: 'Dashboard',
      guestParentPath: '/',
      guestParentLabel: 'Home',
      isDashboardOverview: false,
      isDashboardSubtab: false,
      isIgnoredAuthRoute: false,
    };
  }

  if (normalizedPath === '/events/create') {
    return {
      fullPath,
      pathname: normalizedPath,
      search: search || '',
      key: 'events-create',
      label: 'Create Event',
      parentPath: '/events',
      parentLabel: 'All Events',
      guestParentPath: '/events',
      guestParentLabel: 'All Events',
      isDashboardOverview: false,
      isDashboardSubtab: false,
      isIgnoredAuthRoute: false,
    };
  }

  if (/^\/events\/[^/]+$/.test(normalizedPath)) {
    return {
      fullPath,
      pathname: normalizedPath,
      search: search || '',
      key: 'event-details',
      label: 'Event Details',
      parentPath: '/events',
      parentLabel: 'All Events',
      guestParentPath: '/events',
      guestParentLabel: 'All Events',
      isDashboardOverview: false,
      isDashboardSubtab: false,
      isIgnoredAuthRoute: false,
    };
  }

  const staticRoutes = {
    '/calendar': {
      key: 'calendar',
      label: 'Event Calendar',
      parentPath: '/dashboard',
      parentLabel: 'Dashboard',
      guestParentPath: '/events',
      guestParentLabel: 'All Events',
    },
    '/my-events': {
      key: 'my-events',
      label: 'My Events',
      parentPath: '/dashboard',
      parentLabel: 'Dashboard',
      guestParentPath: '/',
      guestParentLabel: 'Home',
    },
    '/profile': {
      key: 'profile',
      label: 'My Profile',
      parentPath: '/dashboard',
      parentLabel: 'Dashboard',
      guestParentPath: '/',
      guestParentLabel: 'Home',
    },
    '/finances': {
      key: 'finances',
      label: 'Event Finances',
      parentPath: '/dashboard',
      parentLabel: 'Dashboard',
      guestParentPath: '/',
      guestParentLabel: 'Home',
    },
    '/users': {
      key: 'users',
      label: 'User Management',
      parentPath: '/dashboard',
      parentLabel: 'Dashboard',
      guestParentPath: '/',
      guestParentLabel: 'Home',
    },
    '/login': {
      key: 'login',
      label: 'Sign In',
      parentPath: '/',
      parentLabel: 'Home',
      guestParentPath: '/',
      guestParentLabel: 'Home',
    },
    '/register': {
      key: 'register',
      label: 'Create Account',
      parentPath: '/',
      parentLabel: 'Home',
      guestParentPath: '/',
      guestParentLabel: 'Home',
    },
    '/pending-approval': {
      key: 'pending-approval',
      label: 'Approval Status',
      parentPath: '/events',
      parentLabel: 'All Events',
      guestParentPath: '/events',
      guestParentLabel: 'All Events',
    },
    '/onboarding': {
      key: 'onboarding',
      label: 'Account Setup',
      parentPath: '/',
      parentLabel: 'Home',
      guestParentPath: '/',
      guestParentLabel: 'Home',
    },
  };

  if (staticRoutes[normalizedPath]) {
    return {
      fullPath,
      pathname: normalizedPath,
      search: search || '',
      ...staticRoutes[normalizedPath],
      isDashboardOverview: false,
      isDashboardSubtab: false,
      isIgnoredAuthRoute,
    };
  }

  return {
    fullPath,
    pathname: normalizedPath,
    search: search || '',
    key: normalizedPath,
    label: formatSegmentTitle(normalizedPath.split('/').pop()) || 'Page',
    parentPath: '/dashboard',
    parentLabel: 'Dashboard',
    guestParentPath: '/',
    guestParentLabel: 'Home',
    isDashboardOverview: false,
    isDashboardSubtab: false,
    isIgnoredAuthRoute,
  };
}

export function createHistoryEntry({ pathname = '/', search = '', idx = null }) {
  const meta = getRouteMeta(pathname, search);
  return {
    fullPath: meta.fullPath,
    pathname: meta.pathname,
    search: meta.search,
    label: meta.label,
    idx: typeof idx === 'number' ? idx : null,
  };
}

/**
 * Maintain a loop-free in-app history stack aligned with React Router's history.state.idx.
 */
export function updateNavigationStack(currentStack = [], nextEntry) {
  if (!nextEntry || IGNORED_HISTORY_PATHS.has(nextEntry.pathname)) {
    return Array.isArray(currentStack) ? currentStack : [];
  }

  const stack = Array.isArray(currentStack) ? currentStack.filter(Boolean) : [];
  if (stack.length === 0) {
    return [nextEntry];
  }

  if (typeof nextEntry.idx === 'number') {
    const existingPos = stack.findIndex((item) => item.idx === nextEntry.idx);
    if (existingPos !== -1) {
      if (stack[existingPos].fullPath === nextEntry.fullPath) {
        return stack.slice(0, existingPos + 1);
      }
      return [...stack.slice(0, existingPos), nextEntry];
    }

    const last = stack[stack.length - 1];
    if (typeof last.idx === 'number' && nextEntry.idx < last.idx) {
      const trimmed = stack.filter((item) => typeof item.idx !== 'number' || item.idx < nextEntry.idx);
      const result = [...trimmed, nextEntry];
      return result.slice(-MAX_HISTORY_ENTRIES);
    }

    if (last.fullPath === nextEntry.fullPath) {
      return [...stack.slice(0, -1), { ...last, idx: nextEntry.idx }];
    }

    return [...stack, nextEntry].slice(-MAX_HISTORY_ENTRIES);
  }

  const last = stack[stack.length - 1];
  if (last.fullPath === nextEntry.fullPath) {
    return stack;
  }

  if (stack.length >= 2 && stack[stack.length - 2].fullPath === nextEntry.fullPath) {
    return stack.slice(0, -1);
  }

  return [...stack, nextEntry].slice(-MAX_HISTORY_ENTRIES);
}

/**
 * Decide where the Back button should navigate and how it should be labeled.
 */
export function resolveBackTarget({
  stack = [],
  currentPathname = '/',
  currentSearch = '',
  isAuthenticated = false,
  currentHistoryIdx = null,
}) {
  const currentMeta = getRouteMeta(currentPathname, currentSearch);
  const currentFullPath = currentMeta.fullPath;

  let prevEntry = null;
  if (Array.isArray(stack) && stack.length > 0) {
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      const candidate = stack[i];
      if (!candidate || candidate.fullPath === currentFullPath) continue;
      if (IGNORED_HISTORY_PATHS.has(candidate.pathname)) continue;
      if (!isAuthenticated && isProtectedRoute(candidate.pathname)) continue;
      prevEntry = candidate;
      break;
    }
  }

  if (prevEntry) {
    const canStepHistoryBack =
      typeof currentHistoryIdx === 'number' &&
      typeof prevEntry.idx === 'number' &&
      prevEntry.idx === currentHistoryIdx - 1;

    return {
      type: canStepHistoryBack ? 'history' : 'route',
      delta: canStepHistoryBack ? -1 : null,
      targetPath: prevEntry.fullPath,
      label: prevEntry.label || getRouteMeta(prevEntry.pathname, prevEntry.search).label,
      isFromHistory: true,
    };
  }

  if (currentMeta.isDashboardOverview) {
    return null;
  }

  const fallbackPath = isAuthenticated
    ? currentMeta.parentPath || '/dashboard'
    : currentMeta.guestParentPath || '/';
  const fallbackLabel = isAuthenticated
    ? currentMeta.parentLabel || 'Dashboard'
    : currentMeta.guestParentLabel || 'Home';

  if (!fallbackPath || fallbackPath === currentFullPath) {
    return null;
  }

  return {
    type: 'route',
    delta: null,
    targetPath: fallbackPath,
    label: fallbackLabel,
    isFromHistory: false,
  };
}

/**
 * Build concise clickable breadcrumbs for context orientation.
 */
export function buildBreadcrumbs({
  currentPathname = '/',
  currentSearch = '',
  backTarget = null,
  isAuthenticated = false,
}) {
  const currentMeta = getRouteMeta(currentPathname, currentSearch);
  const rootItem = isAuthenticated
    ? { label: 'Dashboard', to: '/dashboard', isCurrent: currentMeta.isDashboardOverview }
    : { label: 'Home', to: '/', isCurrent: currentMeta.pathname === '/' };

  const items = [rootItem];

  if (
    backTarget &&
    backTarget.targetPath &&
    backTarget.targetPath !== rootItem.to &&
    backTarget.targetPath !== currentMeta.fullPath
  ) {
    items.push({
      label: backTarget.label,
      to: backTarget.targetPath,
      isCurrent: false,
    });
  }

  if (currentMeta.fullPath !== rootItem.to) {
    items.push({
      label: currentMeta.label,
      to: currentMeta.fullPath,
      isCurrent: true,
    });
  }

  return items;
}
