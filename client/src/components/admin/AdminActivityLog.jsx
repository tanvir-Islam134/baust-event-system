import React, { useState, useEffect, useCallback } from 'react';
import adminService from '../../services/adminService.js';

const CATEGORY_META = {
  event: {
    label: 'Events',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    dotClass: 'bg-blue-500',
  },
  organizer: {
    label: 'Organizers',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  user: {
    label: 'Users & Roles',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    dotClass: 'bg-indigo-500',
  },
  payment: {
    label: 'Payments & Finance',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  registration: {
    label: 'Registrations',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    dotClass: 'bg-rose-500',
  },
  system: {
    label: 'System',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    dotClass: 'bg-slate-500',
  },
};

const FILTER_TABS = [
  { id: 'all', label: 'All Activities' },
  { id: 'event', label: 'Events' },
  { id: 'organizer', label: 'Organizers' },
  { id: 'user', label: 'Users & Roles' },
  { id: 'payment', label: 'Payments & Finance' },
  { id: 'registration', label: 'Registrations' },
  { id: 'system', label: 'System' },
];

const formatDateTime = (iso) => {
  if (!iso) return 'Just now';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatRelativeTime = (iso) => {
  if (!iso) return '';
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
};

const csvEscape = (value) => {
  const str = value == null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export default function AdminActivityLog() {
  const [logs, setLogs] = useState([]);
  const [stats, setStats] = useState({ total: 0, byCategory: {} });
  const [totalMatched, setTotalMatched] = useState(0);
  const [category, setCategory] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [limit, setLimit] = useState(100);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [expandedIds, setExpandedIds] = useState(() => new Set());

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchLogs = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const result = await adminService.getActivityLogs({
        category,
        search: debouncedSearch || undefined,
        limit,
      });
      setLogs(result.logs || []);
      setStats(result.stats || { total: 0, byCategory: {} });
      setTotalMatched(result.totalMatched ?? (result.logs?.length || 0));
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          err.message ||
          'Failed to load admin activity log'
      );
    } finally {
      setLoading(false);
    }
  }, [category, debouncedSearch, limit]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const toggleExpanded = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExportCsv = () => {
    const headers = [
      'Timestamp',
      'Category',
      'Action',
      'Actor Name',
      'Actor Email',
      'Target Type',
      'Target Label',
      'Target ID',
      'Summary',
      'Details',
    ];
    const rows = logs.map((log) => [
      csvEscape(log.createdAt || ''),
      csvEscape(log.category || ''),
      csvEscape(log.action || ''),
      csvEscape(log.actor?.name || ''),
      csvEscape(log.actor?.email || ''),
      csvEscape(log.targetType || ''),
      csvEscape(log.targetLabel || ''),
      csvEscape(log.targetId || ''),
      csvEscape(log.summary || ''),
      csvEscape(JSON.stringify(log.details || {})),
    ]);

    const csv = [headers.map(csvEscape).join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `baust-admin-activity-log-${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const byCat = stats?.byCategory || {};
  const eventCount = byCat.event || 0;
  const organizerAndUserCount = (byCat.organizer || 0) + (byCat.user || 0);
  const paymentAndRegCount = (byCat.payment || 0) + (byCat.registration || 0);

  return (
    <div className="space-y-6">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Total Audit Records
          </p>
          <p className="text-3xl font-extrabold text-[#14213D] mt-1">{stats?.total ?? 0}</p>
          <p className="text-xs text-slate-500 mt-1">Stored separately from notifications</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Event Moderation
          </p>
          <p className="text-3xl font-extrabold text-blue-700 mt-1">{eventCount}</p>
          <p className="text-xs text-slate-500 mt-1">Approvals, declines, updates, deletions</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Organizers & Roles
          </p>
          <p className="text-3xl font-extrabold text-amber-600 mt-1">{organizerAndUserCount}</p>
          <p className="text-xs text-slate-500 mt-1">Promotions, demotions, role changes</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Payments & Registrations
          </p>
          <p className="text-3xl font-extrabold text-emerald-600 mt-1">{paymentAndRegCount}</p>
          <p className="text-xs text-slate-500 mt-1">Payment config edits, finance, cancels</p>
        </div>
      </div>

      {/* Controls & Category Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="relative flex-1 max-w-xl">
            <svg
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z"
              />
            </svg>
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search admin name, action, target event/user, or ID..."
              className="w-full pl-10 pr-9 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FCA311]/40 focus:border-[#FCA311] text-slate-800 placeholder:text-slate-400"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold cursor-pointer"
                aria-label="Clear search"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <span>Show:</span>
              <select
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value))}
                className="border border-slate-200 rounded-lg px-2.5 py-2 text-xs font-bold text-[#14213D] bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#FCA311]/40"
              >
                <option value={50}>Latest 50</option>
                <option value={100}>Latest 100</option>
                <option value={250}>Latest 250</option>
                <option value={500}>Latest 500</option>
              </select>
            </label>

            <button
              type="button"
              onClick={fetchLogs}
              disabled={loading}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-[#14213D] text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <svg
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={logs.length === 0}
              className="px-3.5 py-2 bg-[#14213D] hover:bg-[#1e2f52] text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <span>⬇</span>
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {FILTER_TABS.map((tab) => {
            const count = tab.id === 'all' ? stats?.total ?? 0 : byCat[tab.id] || 0;
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border transition flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? 'bg-[#14213D] text-white border-[#14213D] shadow-sm'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300 hover:bg-slate-100'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                    active ? 'bg-[#FCA311] text-[#14213D]' : 'bg-white text-slate-600'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
          <span className="ml-auto text-xs text-slate-500 font-medium">
            Showing {logs.length} of {totalMatched} matched
          </span>
        </div>
      </div>

      {/* Content Area */}
      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 flex items-center justify-between gap-4">
          <div className="text-sm text-rose-800 font-medium">{error}</div>
          <button
            type="button"
            onClick={fetchLogs}
            className="px-3.5 py-1.5 bg-rose-600 text-white text-xs font-bold rounded-lg hover:bg-rose-700 transition cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {loading && logs.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="bg-white rounded-2xl border border-slate-200 p-5 h-24 animate-pulse"
            />
          ))}
        </div>
      ) : logs.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-sm">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center text-2xl mb-3">
            📜
          </div>
          <h3 className="text-lg font-bold text-[#14213D]">No matching admin activity logs</h3>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            {debouncedSearch || category !== 'all'
              ? 'Try clearing your search term or switching back to All Activities.'
              : 'Administrative actions (event approvals, payment config updates, organizer reviews, and role changes) will automatically appear here.'}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden divide-y divide-slate-100">
          {logs.map((log, index) => {
            const logKey = log.id || `${log.action}-${log.createdAt}-${index}`;
            const meta = CATEGORY_META[log.category] || CATEGORY_META.system;
            const hasDetails =
              log.details &&
              typeof log.details === 'object' &&
              Object.values(log.details).some((v) => v !== null && v !== undefined && v !== '');
            const isExpanded = expandedIds.has(logKey);

            return (
              <div key={logKey} className="p-4 sm:p-5 hover:bg-slate-50/70 transition-colors">
                <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${meta.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                        {meta.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[11px] font-semibold">
                        {log.action}
                      </span>
                      {log.targetType && (
                        <span className="text-[11px] font-semibold text-slate-500">
                          Target: <span className="text-[#14213D]">{log.targetType}</span>
                          {log.targetId ? ` (#${String(log.targetId).slice(0, 10)})` : ''}
                        </span>
                      )}
                    </div>

                    <p className="text-sm sm:text-base font-bold text-[#14213D] break-words">
                      {log.summary}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>
                        Admin:{' '}
                        <strong className="text-slate-700">
                          {log.actor?.name || 'Administrator'}
                        </strong>
                        {log.actor?.email ? ` (${log.actor.email})` : ''}
                      </span>
                      {log.targetLabel && (
                        <span>
                          Entity: <strong className="text-slate-700">{log.targetLabel}</strong>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex md:flex-col items-center md:items-end justify-between gap-2 flex-shrink-0">
                    <div className="text-left md:text-right">
                      <p className="text-xs font-bold text-slate-700">
                        {formatDateTime(log.createdAt)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {formatRelativeTime(log.createdAt)}
                      </p>
                    </div>

                    {hasDetails && (
                      <button
                        type="button"
                        onClick={() => toggleExpanded(logKey)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-bold text-[#14213D] transition cursor-pointer"
                      >
                        {isExpanded ? 'Hide Details' : 'View Details'}
                      </button>
                    )}
                  </div>
                </div>

                {hasDetails && isExpanded && (
                  <div className="mt-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {Object.entries(log.details)
                        .filter(([, val]) => val !== null && val !== undefined && val !== '')
                        .map(([key, val]) => (
                          <div key={key} className="bg-white px-3 py-2 rounded-lg border border-slate-200/70">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              {key}
                            </p>
                            <p className="text-slate-800 font-medium mt-0.5 break-all">
                              {typeof val === 'object' ? JSON.stringify(val) : String(val)}
                            </p>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
