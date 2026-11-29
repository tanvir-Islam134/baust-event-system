import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext.jsx';
import eventService from '../../services/eventService.js';
import LiveQRScannerModal from '../events/LiveQRScannerModal.jsx';
import EventPaymentConfigModal from '../events/EventPaymentConfigModal.jsx';
import EventVenueCapacityModal from '../events/EventVenueCapacityModal.jsx';
import { getAllowedPaymentOptionDetails } from '../../utils/paymentOptions.js';

export default function OrganizerManageEvents({
  events = [],
  loading = false,
  onRefresh,
  onCreateClick,
  recentSubmission = null,
  onDismissSubmission = null,
}) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'pending' | 'approved' | 'rejected'
  const [searchQuery, setSearchQuery] = useState('');
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [decliningEvent, setDecliningEvent] = useState(null);
  const [declineReason, setDeclineReason] = useState('');
  const [scanningEvent, setScanningEvent] = useState(null);
  const [editingPaymentEvent, setEditingPaymentEvent] = useState(null);
  const [editingVenueEvent, setEditingVenueEvent] = useState(null);

  const handleApprove = async (eventId) => {
    try {
      setActionLoadingId(eventId);
      await eventService.updateEventStatus(eventId, { status: 'approved' });
      if (onRefresh) onRefresh();
    } catch (err) {
      alert(err.response?.data?.error?.message || err.message || 'Failed to approve event');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleConfirmDecline = async (e) => {
    e.preventDefault();
    if (!decliningEvent) return;
    if (!declineReason.trim()) {
      alert('Please provide a decline reason');
      return;
    }
    try {
      setActionLoadingId(decliningEvent.id);
      await eventService.updateEventStatus(decliningEvent.id, {
        status: 'declined',
        reason: declineReason.trim(),
        rejectionReason: declineReason.trim(),
      });
      setDecliningEvent(null);
      setDeclineReason('');
      if (onRefresh) onRefresh();
    } catch (err) {
      alert(err.response?.data?.error?.message || err.message || 'Failed to decline event');
    } finally {
      setActionLoadingId(null);
    }
  };

  const clubName = user?.clubAffiliation || 'Your Club';

  // Metrics
  const stats = useMemo(() => {
    const total = events.length;
    const pending = events.filter((e) => e.status === 'pending').length;
    const approved = events.filter((e) => e.status === 'approved').length;
    const rejected = events.filter((e) => e.status === 'rejected').length;
    return { total, pending, approved, rejected };
  }, [events]);

  const submittedEvent = recentSubmission?.event || null;
  const submittedEventId = submittedEvent?.id || null;
  const submittedFee = submittedEvent
    ? Number(submittedEvent.ticketPrice ?? submittedEvent.fee ?? 0) || 0
    : 0;
  const submittedStatus = submittedEvent?.status || 'pending';

  // Filtered and sorted list: just-submitted event first, then upcoming events, then past events
  const filteredEvents = useMemo(() => {
    const list = events.filter((ev) => {
      const matchesStatus = statusFilter === 'all' || ev.status === statusFilter;
      const title = (ev.title || ev.eventName || '').toLowerCase();
      const venue = (ev.venue || '').toLowerCase();
      const query = searchQuery.toLowerCase().trim();
      const matchesSearch = !query || title.includes(query) || venue.includes(query);
      return matchesStatus && matchesSearch;
    });

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const isPast = (ev) => {
      if (!ev) return false;
      if (ev.status === 'completed') return true;
      const d = (ev.date || '').slice(0, 10);
      if (!d) return false;
      return d < todayStr;
    };

    return list.sort((a, b) => {
      if (submittedEventId) {
        if (a.id === submittedEventId && b.id !== submittedEventId) return -1;
        if (b.id === submittedEventId && a.id !== submittedEventId) return 1;
      }
      const aPast = isPast(a);
      const bPast = isPast(b);
      // Upcoming events come first
      if (!aPast && bPast) return -1;
      if (aPast && !bPast) return 1;
      // Both are upcoming: earliest date first (ascending)
      if (!aPast && !bPast) {
        return (a.date || '').localeCompare(b.date || '');
      }
      // Both are past: most recently ended first (descending)
      return (b.date || '').localeCompare(a.date || '');
    });
  }, [events, statusFilter, searchQuery, submittedEventId]);

  const getStatusBadge = (status) => {
    switch (status) {
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
            <span>✓</span> Approved & Live
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-200">
            <span>⚠️</span> Rejected
          </span>
        );
      case 'completed':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
            <span>🏁</span> Completed
          </span>
        );
      default: // 'pending'
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
            <span>⏳</span> Pending Admin Review
          </span>
        );
    }
  };

  const handleApproveAndUpdateBanner = async (eventId) => {
    await handleApprove(eventId);
    if (onDismissSubmission) onDismissSubmission();
  };

  return (
    <div className="space-y-6">
      {/* Persistent Post-Creation Submission Outcome Banner */}
      {recentSubmission && submittedEvent && (
        <div
          role="status"
          className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-5 sm:p-6 shadow-sm animate-in fade-in"
        >
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="space-y-2.5 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-extrabold bg-emerald-600 text-white shadow-xs">
                  <span>✅</span>
                  <span>Submission Confirmed</span>
                </span>
                {getStatusBadge(submittedStatus)}
                {submittedEventId && (
                  <span className="font-mono text-[11px] font-semibold text-emerald-900 bg-white/80 px-2 py-0.5 rounded border border-emerald-200">
                    ID: {submittedEventId}
                  </span>
                )}
              </div>

              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-[#14213D]">
                  &ldquo;{submittedEvent.title || submittedEvent.eventName}&rdquo; has been submitted for approval
                </h3>
                <p className="text-xs text-emerald-900 mt-1 leading-relaxed">
                  <strong>What changed:</strong> Your event was saved under{' '}
                  <strong>{submittedEvent.clubName || submittedEvent.clubAffiliation || clubName}</strong> and set to{' '}
                  <strong>
                    {submittedStatus === 'approved' ? 'Approved & Live' : 'Pending Admin Review'}
                  </strong>
                  .{' '}
                  {submittedStatus === 'approved'
                    ? 'It is now visible to students in the campus events feed.'
                    : 'University administrators have been notified to review it. It will stay hidden from the public student catalog until an administrator approves it.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1 text-xs">
                <div className="bg-white/90 rounded-xl px-3 py-2 border border-emerald-200">
                  <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">
                    Schedule
                  </span>
                  <span className="font-bold text-[#14213D]">
                    {submittedEvent.date || 'TBA'} • {submittedEvent.time || submittedEvent.startTime || 'TBA'}
                    {submittedEvent.endTime ? ` – ${submittedEvent.endTime}` : ''}
                  </span>
                </div>
                <div className="bg-white/90 rounded-xl px-3 py-2 border border-emerald-200">
                  <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">
                    Venue
                  </span>
                  <span className="font-bold text-[#14213D] truncate block">
                    {submittedEvent.venue || 'TBA'}
                  </span>
                </div>
                <div className="bg-white/90 rounded-xl px-3 py-2 border border-emerald-200">
                  <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">
                    Capacity Limit
                  </span>
                  <span className="font-bold text-[#14213D]">
                    {Number(submittedEvent.capacity) || 100} seats
                    {submittedEvent.venueMaxCapacity
                      ? ` (Room max ${submittedEvent.venueMaxCapacity})`
                      : ''}
                  </span>
                </div>
                <div className="bg-white/90 rounded-xl px-3 py-2 border border-emerald-200">
                  <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">
                    Admission Fee
                  </span>
                  <span className="font-bold text-[#14213D]">
                    {submittedFee > 0 ? `৳${submittedFee}` : 'Free Entry'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap lg:flex-col items-center lg:items-end gap-2 flex-shrink-0">
              {isAdmin && submittedStatus === 'pending' && submittedEventId && (
                <button
                  type="button"
                  disabled={actionLoadingId === submittedEventId}
                  onClick={() => handleApproveAndUpdateBanner(submittedEventId)}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold shadow-xs transition cursor-pointer disabled:opacity-50"
                >
                  Approve &amp; Publish Now
                </button>
              )}
              {onCreateClick && (
                <button
                  type="button"
                  onClick={onCreateClick}
                  className="px-3.5 py-2 bg-[#14213D] hover:bg-black text-[#FCA311] rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  + Create Another Event
                </button>
              )}
              {onDismissSubmission && (
                <button
                  type="button"
                  onClick={onDismissSubmission}
                  className="px-3 py-1.5 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-semibold transition cursor-pointer"
                >
                  Dismiss Notice
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Top Header & Actions Bar */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-800">
              {isAdmin ? 'All Campus Events (Admin Management)' : 'Published Club Events'}
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#14213D] text-[#FCA311] border border-[#FCA311]/40">
              {events.length} Total
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isAdmin
              ? 'Manage approvals, capacities, and accepted payment options across all BAUST campus clubs.'
              : (
                <>
                  Manage, monitor approvals, and view participant metrics for events created for{' '}
                  <strong className="text-[#14213D] font-bold">🏛️ {clubName}</strong>.
                </>
              )}
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-stretch sm:self-auto">
          <button
            onClick={onRefresh}
            disabled={loading}
            className="px-3.5 py-2 border border-slate-300 hover:bg-slate-50 rounded-xl text-xs font-semibold text-slate-700 transition flex items-center justify-center gap-1.5 disabled:opacity-50"
            title="Refresh event list"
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
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            onClick={onCreateClick}
            className="flex-1 sm:flex-none px-4 py-2 bg-[#FCA311] hover:bg-[#e5920d] text-[#14213D] rounded-xl text-xs font-black shadow-md shadow-[#FCA311]/20 transition flex items-center justify-center gap-1.5"
          >
            <span>➕</span>
            <span>Create New Event</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm">
          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
            All Events
          </span>
          <span className="text-2xl font-bold text-slate-800 block mt-1">{stats.total}</span>
        </div>

        <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm">
          <span className="text-[11px] font-semibold text-emerald-600 uppercase tracking-wider block">
            Approved & Live
          </span>
          <span className="text-2xl font-bold text-emerald-700 block mt-1">{stats.approved}</span>
        </div>

        <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm">
          <span className="text-[11px] font-semibold text-amber-600 uppercase tracking-wider block">
            Pending Review
          </span>
          <span className="text-2xl font-bold text-amber-700 block mt-1">{stats.pending}</span>
        </div>

        <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm">
          <span className="text-[11px] font-semibold text-rose-600 uppercase tracking-wider block">
            Rejected
          </span>
          <span className="text-2xl font-bold text-rose-700 block mt-1">{stats.rejected}</span>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
        {/* Status Filter Pills */}
        <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
          {[
            { id: 'all', label: `All (${stats.total})` },
            { id: 'approved', label: `Approved (${stats.approved})` },
            { id: 'pending', label: `Pending (${stats.pending})` },
            { id: 'rejected', label: `Rejected (${stats.rejected})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                statusFilter === tab.id
                  ? 'bg-[#14213D] text-[#FCA311] shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-64">
          <span className="absolute left-3 top-2.5 text-slate-400 text-xs">🔍</span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title or venue..."
            className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#FCA311]/20 focus:border-[#FCA311] transition"
          />
        </div>
      </div>

      {/* Events Grid / List */}
      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 bg-white rounded-2xl border border-slate-200">
          <div className="w-9 h-9 border-3 border-[#FCA311] border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs font-semibold text-slate-500">Loading your published events...</p>
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-sm">
          <div className="w-16 h-16 rounded-2xl bg-slate-100 text-[#14213D] flex items-center justify-center text-3xl mx-auto mb-3 shadow-inner">
            📅
          </div>
          <h3 className="text-base font-bold text-slate-800">
            {events.length === 0 ? 'No Events Published Yet' : 'No Events Match Filter'}
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto leading-relaxed">
            {events.length === 0
              ? `You haven't submitted any campus events for ${clubName} yet. Create your first workshop, tournament, or seminar to get started!`
              : 'Try clearing your search query or switching to the "All" status filter.'}
          </p>
          {events.length === 0 && (
            <div className="mt-5">
              <button
                onClick={onCreateClick}
                className="px-5 py-2.5 bg-[#FCA311] hover:bg-[#e5920d] text-[#14213D] rounded-xl text-xs font-black shadow-md shadow-[#FCA311]/20 transition inline-flex items-center gap-1.5"
              >
                <span>➕</span>
                <span>Create Your First Event</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredEvents.map((event) => {
            const registered = Number(event.registeredCount) || 0;
            const capacity = Number(event.capacity) || 100;
            const percentFilled = Math.min(Math.round((registered / capacity) * 100), 100);
            const ticketPrice =
              event.ticketPrice !== undefined ? event.ticketPrice : event.fee !== undefined ? event.fee : 0;

            const isJustSubmitted = Boolean(submittedEventId && event.id === submittedEventId);

            return (
              <div
                key={event.id}
                className={`bg-white rounded-2xl shadow-sm overflow-hidden hover:shadow-md transition flex flex-col ${
                  isJustSubmitted
                    ? 'border-2 border-[#FCA311] ring-2 ring-[#FCA311]/30'
                    : 'border border-slate-200'
                }`}
              >
                {/* Event Banner Image or Fallback Header */}
                <div className="relative h-40 bg-slate-900 overflow-hidden group">
                  {event.bannerUrl ? (
                    <img
                      src={event.bannerUrl}
                      alt={event.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-black via-[#14213D] to-black flex flex-col items-center justify-center p-4 text-center">
                      <span className="text-3xl mb-1">🏛️</span>
                      <span className="text-xs font-bold text-white uppercase tracking-wider line-clamp-1">
                        {event.clubName || clubName}
                      </span>
                    </div>
                  )}

                  {/* Top Badges */}
                  <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {getStatusBadge(event.status)}
                      {isJustSubmitted && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide bg-[#FCA311] text-[#14213D] shadow-xs">
                          Just Submitted
                        </span>
                      )}
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-900/80 text-white backdrop-blur-md shadow">
                      {ticketPrice > 0 ? `৳${ticketPrice}` : 'Free'}
                    </span>
                  </div>
                </div>

                {/* Card Content Body */}
                <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  <div>
                    {/* Club Tag */}
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#14213D] mb-1.5">
                      <span>🏛️</span>
                      <span className="truncate">{event.clubName || clubName}</span>
                    </div>

                    {/* Title */}
                    <h3 className="text-sm font-bold text-slate-900 line-clamp-2 leading-snug">
                      {event.title || event.eventName}
                    </h3>

                    {/* Description preview */}
                    {event.description && (
                      <p className="mt-1 text-xs text-slate-500 line-clamp-2 leading-relaxed">
                        {event.description}
                      </p>
                    )}

                    {/* Rejection Alert Callout */}
                    {event.status === 'rejected' && event.rejectionReason && (
                      <div className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                        <p className="font-bold flex items-center gap-1 text-[11px]">
                          <span>⚠️</span>
                          <span>Admin Rejection Note:</span>
                        </p>
                        <p className="mt-0.5 text-rose-700 leading-normal">{event.rejectionReason}</p>
                      </div>
                    )}

                    {/* Logistics metadata */}
                    <div className="mt-3.5 space-y-1.5 text-xs text-slate-600">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-400">📅</span>
                        <span>{event.date || 'TBA'}</span>
                        <span className="text-slate-300">•</span>
                        <span className="text-slate-400">⏰</span>
                        <span>{event.time || event.startTime || 'TBA'}</span>
                      </div>
                      <div className="flex items-center gap-2 truncate">
                        <span className="text-slate-400 flex-shrink-0">📍</span>
                        <span className="truncate">{event.venue || 'TBA'}</span>
                        {event.venueMaxCapacity && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 text-[#14213D] font-bold text-[10px] border border-slate-200 flex-shrink-0">
                            Room Max: {event.venueMaxCapacity}
                          </span>
                        )}
                      </div>
                      {(event.venueCapacityExceeded ||
                        (event.venueMaxCapacity && Number(event.capacity) > Number(event.venueMaxCapacity))) && (
                        <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-900">
                          ⚠️ Event limit ({event.capacity}) exceeds room capacity ({event.venueMaxCapacity}). Registrations cap at {event.venueMaxCapacity}.
                        </div>
                      )}
                      {ticketPrice > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          {getAllowedPaymentOptionDetails(event).map((opt) => (
                            <span
                              key={opt.id}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${opt.pillClass}`}
                            >
                              <span>{opt.icon}</span>
                              <span>{opt.shortLabel}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Bottom Stats & Actions */}
                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    {/* Capacity Progress Bar */}
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 mb-1">
                        <span>Registration Capacity</span>
                        <span className="font-bold text-slate-700">
                          {registered} / {capacity}
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#FCA311] rounded-full transition-all duration-300"
                          style={{ width: `${percentFilled}%` }}
                        />
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex flex-col gap-2 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        {event.status === 'approved' ? (
                          <div className="flex items-center gap-2 w-full">
                            <Link
                              to={`/events/${event.id}`}
                              className="flex-1 text-center px-3 py-2 bg-slate-100 hover:bg-[#14213D] hover:text-[#FCA311] text-[#14213D] rounded-lg text-xs font-bold border border-[#E5E5E5] transition"
                            >
                              View Page &rarr;
                            </Link>
                            <button
                              type="button"
                              onClick={() => setScanningEvent(event)}
                              className="px-3 py-2 bg-[#14213D] hover:bg-black text-[#FCA311] border border-[#FCA311]/40 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                              title="Launch Gate QR Scanner for this event"
                            >
                              <span>📷</span>
                              <span>Scanner</span>
                            </button>
                          </div>
                        ) : isAdmin && event.status === 'pending' ? (
                          <div className="flex items-center gap-2 w-full">
                            <button
                              disabled={actionLoadingId === event.id}
                              onClick={() => handleApprove(event.id)}
                              className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white rounded-lg text-xs font-bold transition shadow-xs disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              disabled={actionLoadingId === event.id}
                              onClick={() => {
                                setDecliningEvent(event);
                                setDeclineReason('');
                              }}
                              className="flex-1 py-1.5 bg-rose-50 hover:bg-rose-100 active:bg-rose-200 text-rose-700 border border-rose-200 rounded-lg text-xs font-bold transition disabled:opacity-50"
                            >
                              Decline
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">
                            {event.status === 'pending'
                              ? 'Awaiting review before public listing'
                              : 'Updates require resubmission'}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingVenueEvent(event)}
                          className="w-full px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-[#14213D] border border-slate-200 rounded-lg text-[11px] font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <span>🪑</span>
                          <span>Room &amp; Limit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPaymentEvent(event)}
                          className="w-full px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-[#14213D] border border-amber-200 rounded-lg text-[11px] font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <span>💳</span>
                          <span>Payments</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Admin Decline Modal */}
      {decliningEvent && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Decline Event Proposal</h3>
            <p className="text-xs text-slate-500">
              Provide feedback for <strong className="text-slate-800">{decliningEvent.title || decliningEvent.eventName}</strong>.
            </p>
            <form onSubmit={handleConfirmDecline} className="space-y-4">
              <textarea
                required
                rows={3}
                value={declineReason}
                onChange={(e) => setDeclineReason(e.target.value)}
                placeholder="Reason for declining..."
                className="w-full text-xs p-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-rose-500 focus:outline-none"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDecliningEvent(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoadingId === decliningEvent.id}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl"
                >
                  Confirm Decline
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Live QR Scanner Modal */}
      {scanningEvent && (
        <LiveQRScannerModal
          event={scanningEvent}
          onClose={() => setScanningEvent(null)}
          onCheckInComplete={() => {
            if (onRefresh) onRefresh();
          }}
        />
      )}

      {/* Payment Options Configuration Modal */}
      {editingPaymentEvent && (
        <EventPaymentConfigModal
          event={editingPaymentEvent}
          isAdmin={isAdmin}
          onClose={() => setEditingPaymentEvent(null)}
          onSaved={() => {
            if (onRefresh) onRefresh();
          }}
        />
      )}

      {/* Room & Capacity Configuration Modal */}
      {editingVenueEvent && (
        <EventVenueCapacityModal
          event={editingVenueEvent}
          isAdmin={isAdmin}
          onClose={() => setEditingVenueEvent(null)}
          onSaved={() => {
            if (onRefresh) onRefresh();
          }}
        />
      )}
    </div>
  );
}

