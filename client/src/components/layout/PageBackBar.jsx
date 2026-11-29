import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext.jsx';
import {
  IGNORED_HISTORY_PATHS,
  NAV_HISTORY_STORAGE_KEY,
  buildBreadcrumbs,
  createHistoryEntry,
  getRouteMeta,
  resolveBackTarget,
  updateNavigationStack,
} from '../../utils/navigationUtils.js';

function getCurrentHistoryIdx() {
  if (typeof window === 'undefined') return null;
  const idx = window.history?.state?.idx;
  return typeof idx === 'number' ? idx : null;
}

function readStoredHistory(expectedOwnerId) {
  if (typeof window === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(NAV_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.ownerId !== expectedOwnerId || !Array.isArray(parsed.stack)) {
      return [];
    }
    return parsed.stack;
  } catch {
    return [];
  }
}

function writeStoredHistory(ownerId, stack) {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(NAV_HISTORY_STORAGE_KEY, JSON.stringify({ ownerId, stack }));
  } catch {
    // Ignore storage quota or private-mode restriction errors
  }
}

export default function PageBackBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading, isAuthenticated } = useAuth();

  const ownerId = useMemo(() => {
    if (loading) return null;
    return user?.id || user?.uid || user?._id || 'guest';
  }, [loading, user]);

  const [historyState, setHistoryState] = useState(() => ({
    ownerId: null,
    stack: [],
  }));

  useEffect(() => {
    if (!ownerId) return;

    const currentIdx = getCurrentHistoryIdx();
    const nextEntry = createHistoryEntry({
      pathname: location.pathname,
      search: location.search,
      idx: currentIdx,
    });

    setHistoryState((prev) => {
      const baseStack =
        prev.ownerId === ownerId ? prev.stack : readStoredHistory(ownerId);

      const updatedStack = IGNORED_HISTORY_PATHS.has(nextEntry.pathname)
        ? baseStack
        : updateNavigationStack(baseStack, nextEntry);

      writeStoredHistory(ownerId, updatedStack);
      return { ownerId, stack: updatedStack };
    });
  }, [ownerId, location.pathname, location.search]);

  const currentIdx = getCurrentHistoryIdx();
  const currentMeta = useMemo(
    () => getRouteMeta(location.pathname, location.search),
    [location.pathname, location.search]
  );

  const effectiveStack =
    ownerId && historyState.ownerId === ownerId
      ? historyState.stack
      : ownerId
        ? readStoredHistory(ownerId)
        : [];

  const backTarget = useMemo(
    () =>
      resolveBackTarget({
        stack: effectiveStack,
        currentPathname: location.pathname,
        currentSearch: location.search,
        isAuthenticated,
        currentHistoryIdx: currentIdx,
      }),
    [effectiveStack, location.pathname, location.search, isAuthenticated, currentIdx]
  );

  const breadcrumbs = useMemo(
    () =>
      buildBreadcrumbs({
        currentPathname: location.pathname,
        currentSearch: location.search,
        backTarget,
        isAuthenticated,
      }),
    [location.pathname, location.search, backTarget, isAuthenticated]
  );

  if (!backTarget) {
    return null;
  }

  const handleGoBack = () => {
    if (backTarget.type === 'history' && typeof backTarget.delta === 'number') {
      navigate(backTarget.delta);
      return;
    }
    navigate(backTarget.targetPath);
  };

  const showDashboardShortcut =
    isAuthenticated &&
    currentMeta.isDashboardSubtab &&
    backTarget.targetPath !== '/dashboard';

  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 shadow-xs">
      <div className="flex flex-wrap items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={handleGoBack}
          aria-label={`Back to ${backTarget.label}`}
          title={`Return to ${backTarget.label}`}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-[#14213D] hover:bg-[#1e325c] text-white text-xs sm:text-sm font-bold shadow-xs transition cursor-pointer group shrink-0"
        >
          <svg
            className="w-4 h-4 text-[#FCA311] transition-transform group-hover:-translate-x-0.5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.5"
              d="M15 19l-7-7 7-7"
            />
          </svg>
          <span>Back to {backTarget.label}</span>
        </button>

        <nav
          aria-label="Breadcrumb"
          className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 min-w-0 truncate"
        >
          {breadcrumbs.map((crumb, index) => (
            <React.Fragment key={`${crumb.to}-${index}`}>
              {index > 0 && (
                <svg
                  className="w-3.5 h-3.5 text-slate-300 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M9 5l7 7-7 7"
                  />
                </svg>
              )}
              {crumb.isCurrent ? (
                <span className="font-semibold text-slate-800 truncate">
                  {crumb.label}
                </span>
              ) : (
                <Link
                  to={crumb.to}
                  className="hover:text-[#14213D] hover:underline font-medium transition truncate"
                >
                  {crumb.label}
                </Link>
              )}
            </React.Fragment>
          ))}
        </nav>
      </div>

      {showDashboardShortcut && (
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition shrink-0"
        >
          <span>Dashboard Overview</span>
        </Link>
      )}
    </div>
  );
}
