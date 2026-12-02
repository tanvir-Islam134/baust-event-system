import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import notificationService from '../../services/notificationService.js';

function getNotificationStyle(type) {
  switch (type) {
    case 'registration_approved':
    case 'payment_verified':
    case 'event_approved':
    case 'organizer_request_approved':
      return {
        icon: '✅',
        badge: 'Approved',
        badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        iconBg: 'bg-emerald-100 text-emerald-700',
      };
    case 'registration_rejected':
    case 'event_declined':
    case 'event_rejected':
    case 'organizer_request_rejected':
      return {
        icon: '⚠️',
        badge: 'Attention',
        badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
        iconBg: 'bg-rose-100 text-rose-700',
      };
    case 'payment_verification_pending':
    case 'registration_submitted':
      return {
        icon: '🎫',
        badge: 'Registration',
        badgeClass: 'bg-amber-100 text-amber-900 border-amber-200',
        iconBg: 'bg-[#FCA311]/20 text-[#14213D]',
      };
    case 'event_updated':
      return {
        icon: '🔄',
        badge: 'Schedule Update',
        badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
        iconBg: 'bg-sky-100 text-sky-700',
      };
    case 'new_event_published':
    case 'event_pending_approval':
      return {
        icon: '📅',
        badge: 'Event',
        badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
        iconBg: 'bg-indigo-100 text-indigo-700',
      };
    case 'event_feedback':
      return {
        icon: '⭐',
        badge: 'Feedback',
        badgeClass: 'bg-amber-100 text-amber-900 border-amber-200',
        iconBg: 'bg-[#FCA311]/25 text-[#14213D]',
      };
    default:
      return {
        icon: '🔔',
        badge: 'Update',
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
        iconBg: 'bg-[#14213D] text-[#FCA311]',
      };
  }
}

function formatRelativeTime(createdAt) {
  if (!createdAt) return 'Just now';
  try {
    const date = createdAt._seconds
      ? new Date(createdAt._seconds * 1000)
      : new Date(createdAt);
    if (isNaN(date.getTime())) return 'Recently';
    const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
    if (diffSec < 60) return 'Just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return 'Recently';
  }
}

export default function DashboardNotificationBar({ user, onTabChange }) {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const syncedRoleNotifIdsRef = useRef(new Set());
  const lastFocusSyncAtRef = useRef(0);
  const userRef = useRef(user);
  userRef.current = user;

  const userId = user?.uid || user?.id;
  const role = user?.role || 'participant';

  const fetchNotifications = useCallback(async (force = false) => {
    if (!userId && !role) return;
    try {
      const res = await notificationService.getNotifications({ unreadOnly: false, force: force === true });
      const list = Array.isArray(res?.data) ? res.data : [];
      setNotifications(list);
      setUnreadCount(
        typeof res?.unreadCount === 'number'
          ? res.unreadCount
          : list.filter((n) => !n.isRead).length
      );

      // Refresh auth session & JWT automatically when role-change notifications arrive
      const roleNotifs = list.filter(
        (n) =>
          !n.isRead &&
          ['organizer_request_approved', 'organizer_request_rejected', 'organizer_demoted', 'role_updated'].includes(
            n.type
          )
      );
      let shouldSync = false;
      for (const n of roleNotifs) {
        const nid = n._id || n.id || `${n.type}:${n.createdAt}`;
        if (!syncedRoleNotifIdsRef.current.has(nid)) {
          syncedRoleNotifIdsRef.current.add(nid);
          shouldSync = true;
        }
      }
      if (shouldSync) {
        window.dispatchEvent(new Event('auth:sync-session'));
      }
    } catch (err) {
      console.warn('[DashboardNotificationBar] Fetch warning:', err.message);
    } finally {
      setLoading(false);
    }
  }, [userId, role]);

  useEffect(() => {
    if (!userId) return;
    fetchNotifications(false);

    const handleSync = () => fetchNotifications(true);
    const handleFocusOrVisibility = () => {
      if (document.hidden) return;
      if (Date.now() - lastFocusSyncAtRef.current < 30_000) return;
      lastFocusSyncAtRef.current = Date.now();
      fetchNotifications(false);
    };
    window.addEventListener('baust:notifications-updated', handleSync);
    window.addEventListener('focus', handleFocusOrVisibility);
    document.addEventListener('visibilitychange', handleFocusOrVisibility);

    let socket = null;
    let isMounted = true;

    const shouldConnectSocket =
      typeof window !== 'undefined' &&
      (window.location.hostname.includes('localhost') || Boolean(import.meta.env.VITE_SERVER_URL));

    if (shouldConnectSocket) {
      import('socket.io-client')
        .then(({ io }) => {
          if (!isMounted || !io) return;
          const socketUrl = import.meta.env.VITE_SERVER_URL || 'http://localhost:5000';
          socket = io(socketUrl, { withCredentials: true, autoConnect: true });
          const currentUser = userRef.current || { uid: userId, id: userId, role };

          if (role === 'admin') {
            socket.emit('join_admin_room', currentUser);
          }
          socket.emit('join_user_room', currentUser);

          const events = [
            'new_organizer_request',
            'new_event_request',
            'organizer_request_processed',
            'event_request_processed',
            'event_status_updated',
            'organizer_status_updated',
            'notification_created',
          ];

          events.forEach((evt) => {
            socket.on(evt, () => {
              if (!isMounted) return;
              fetchNotifications(true);
              if (evt === 'organizer_status_updated') {
                window.dispatchEvent(new Event('auth:sync-session'));
              }
            });
          });
        })
        .catch(() => {});
    }

    const interval = setInterval(() => {
      if (!document.hidden) fetchNotifications(false);
    }, 120_000);
    return () => {
      isMounted = false;
      clearInterval(interval);
      window.removeEventListener('baust:notifications-updated', handleSync);
      window.removeEventListener('focus', handleFocusOrVisibility);
      document.removeEventListener('visibilitychange', handleFocusOrVisibility);
      if (socket) socket.disconnect();
    };
  }, [userId, role, fetchNotifications]);

  const handleMarkAsRead = async (id, e) => {
    if (e) e.stopPropagation();
    if (!id) return;

    setNotifications((prev) =>
      prev.map((n) => ((n._id || n.id) === id ? { ...n, isRead: true } : n))
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));

    if (!String(id).startsWith('temp_')) {
      try {
        await notificationService.markAsRead(id);
        window.dispatchEvent(new Event('baust:notifications-updated'));
      } catch (err) {
        console.warn('[DashboardNotificationBar] markAsRead error:', err);
      }
    }
  };

  const handleMarkAllAsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);

    try {
      await notificationService.markAllAsRead();
      window.dispatchEvent(new Event('baust:notifications-updated'));
    } catch (err) {
      console.warn('[DashboardNotificationBar] markAllAsRead error:', err);
    } finally {
      fetchNotifications();
    }
  };

  const handleOpenNotification = (notif) => {
    const id = notif._id || notif.id;
    if (id && !notif.isRead) {
      handleMarkAsRead(id);
    }

    if (role === 'admin') {
      if (notif.type === 'event_pending_approval') {
        if (onTabChange) onTabChange('review-queue');
        else navigate('/dashboard?tab=review-queue');
      } else {
        const applicantId = notif.senderId || notif.data?.applicantId || notif.data?.userId;
        navigate(applicantId ? `/users?tab=requests&userId=${applicantId}` : '/users?tab=requests');
      }
      return;
    }

    if (role === 'organizer') {
      if (notif.type === 'registration_submitted') {
        if (onTabChange) onTabChange('pending-registrations');
        else navigate('/dashboard?tab=pending-registrations');
      } else if (notif.type === 'event_feedback' && notif.data?.eventId) {
        navigate(`/events/${notif.data.eventId}#event-feedback`);
      } else if (notif.type === 'organizer_request_approved') {
        if (onTabChange) onTabChange('create-event');
        else navigate('/dashboard?tab=create-event');
      } else {
        if (onTabChange) onTabChange('manage-events');
        else navigate('/dashboard?tab=manage-events');
      }
      return;
    }

    // Participant navigation
    if (notif.data?.eventId) {
      navigate(`/events/${notif.data.eventId}`);
    } else {
      navigate('/my-events');
    }
  };

  const sectionTitle =
    role === 'admin'
      ? 'Administration Alerts & Notifications'
      : role === 'organizer'
      ? 'Organizer Notifications & Approval Updates'
      : 'Student Notifications & Event Alerts';

  const emptyMessage =
    role === 'admin'
      ? 'No notifications yet. Pending club event submissions and organizer applications appear here.'
      : role === 'organizer'
      ? 'No notifications yet. Event approval decisions and new student registrations appear here.'
      : 'No notifications yet. Registration confirmations, bKash payment verifications, and schedule changes appear here.';

  const visibleNotifications = showAll ? notifications : notifications.slice(0, 4);

  return (
    <section
      aria-label="Dashboard Notification Bar"
      className="bg-white rounded-2xl border border-[#E5E5E5] shadow-sm overflow-hidden"
    >
      {/* Top Bar Header */}
      <div className="px-5 py-3.5 bg-gradient-to-r from-[#14213D] to-[#1e3158] text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#FCA311] text-[#14213D] flex items-center justify-center shadow-sm flex-shrink-0">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2.2"
                d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
              />
            </svg>
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-extrabold tracking-tight text-white">
                {sectionTitle}
              </h3>
              {unreadCount > 0 ? (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-[#FCA311] text-[#14213D] shadow-xs">
                  {unreadCount} Unread
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/10 text-emerald-300 border border-emerald-400/30">
                  All Caught Up
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Real-time updates synced for your <span className="capitalize font-semibold text-[#FCA311]">{role}</span> workspace
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchNotifications}
            className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-slate-100 transition cursor-pointer"
            title="Refresh notifications"
          >
            Refresh
          </button>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllAsRead}
              className="px-3 py-1.5 rounded-lg bg-[#FCA311] hover:bg-[#e5920d] text-[#14213D] text-xs font-extrabold transition cursor-pointer"
            >
              Mark All Read
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-slate-100 transition cursor-pointer"
          >
            {collapsed ? 'Show' : 'Hide'}
          </button>
        </div>
      </div>

      {/* Collapsible Body */}
      {!collapsed && (
        <div className="divide-y divide-slate-100">
          {loading ? (
            <div className="px-5 py-6 flex items-center gap-3 text-sm text-slate-500">
              <div className="w-4 h-4 border-2 border-[#FCA311] border-t-transparent rounded-full animate-spin" />
              <span>Loading latest updates...</span>
            </div>
          ) : visibleNotifications.length === 0 ? (
            <div className="px-5 py-5 text-xs sm:text-sm text-slate-500 flex items-center gap-2.5 bg-slate-50/50">
              <span className="text-base">📭</span>
              <span>{emptyMessage}</span>
            </div>
          ) : (
            visibleNotifications.map((notif) => {
              const id = notif._id || notif.id;
              const style = getNotificationStyle(notif.type);
              const isUnread = !notif.isRead;

              return (
                <div
                  key={id}
                  onClick={() => handleOpenNotification(notif)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenNotification(notif);
                    }
                  }}
                  className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition cursor-pointer ${
                    isUnread
                      ? 'bg-amber-50/70 hover:bg-amber-50 border-l-4 border-l-[#FCA311]'
                      : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center text-base flex-shrink-0 ${style.iconBg}`}
                    >
                      {style.icon}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4
                          className={`text-sm font-bold truncate ${
                            isUnread ? 'text-[#14213D]' : 'text-slate-800'
                          }`}
                        >
                          {notif.title}
                        </h4>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${style.badgeClass}`}
                        >
                          {style.badge}
                        </span>
                        {isUnread && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#FCA311] text-[#14213D]">
                            New
                          </span>
                        )}
                        <span className="text-[11px] text-slate-400 font-medium">
                          • {formatRelativeTime(notif.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {notif.message}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center flex-shrink-0">
                    {isUnread && (
                      <button
                        type="button"
                        onClick={(e) => handleMarkAsRead(id, e)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 transition cursor-pointer"
                      >
                        Mark read
                      </button>
                    )}
                    <span className="px-3 py-1.5 rounded-lg bg-[#14213D] text-[#FCA311] text-[11px] font-bold">
                      View &rarr;
                    </span>
                  </div>
                </div>
              );
            })
          )}

          {notifications.length > 4 && (
            <div className="px-5 py-2.5 bg-slate-50 text-center">
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="text-xs font-bold text-[#14213D] hover:text-[#FCA311] transition cursor-pointer"
              >
                {showAll
                  ? 'Show fewer notifications'
                  : `View all ${notifications.length} notifications`}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
