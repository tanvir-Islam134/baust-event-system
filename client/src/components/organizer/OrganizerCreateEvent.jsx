import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../../contexts/AuthContext.jsx';
import eventService from '../../services/eventService.js';
import venueService from '../../services/venueService.js';
import { BAUST_CLUBS } from '../ClubOrganizersDirectory.jsx';
import { DEFAULT_PAYMENT_METHODS } from '../../utils/paymentOptions.js';
import PaymentMethodsConfigFields from '../events/PaymentMethodsConfigFields.jsx';

const EVENT_FIELD_LABELS = {
  title: 'Event Name / Title',
  eventName: 'Event Name / Title',
  description: 'Description & Agenda',
  bannerUrl: 'Banner / Image URL',
  date: 'Event Date',
  time: 'Start Time',
  startTime: 'Start Time',
  endTime: 'End Time',
  venue: 'Room / Venue Location',
  venueId: 'Room / Venue Location',
  capacity: 'Attendee Capacity',
  ticketPrice: 'Ticket Price',
  fee: 'Ticket Price',
  paymentMethods: 'Accepted Payment Methods',
  bkashNumber: 'bKash Account / Merchant Number',
  clubName: 'Hosting Club',
  clubAffiliation: 'Hosting Club',
};

const normalizeFieldKey = (path) => {
  if (!path) return null;
  const root = String(path).split('.')[0];
  if (root === 'eventName') return 'title';
  if (root === 'startTime') return 'time';
  if (root === 'venueId') return 'venue';
  if (root === 'fee') return 'ticketPrice';
  return root;
};

export default function OrganizerCreateEvent({ onEventCreated, onCancel }) {
  const { user } = useAuth();

  const isOrganizer = user?.role === 'organizer';
  const isAdmin = user?.role === 'admin';
  const [adminSelectedClub, setAdminSelectedClub] = useState('Central BAUST Event Management');
  const clubName = isOrganizer ? (user?.clubAffiliation || null) : adminSelectedClub;

  const isApproved =
    isAdmin ||
    user?.organizerStatus === 'approved' ||
    user?.organizerRequestStatus === 'approved';

  const todayStr = new Date().toISOString().split('T')[0];

  const initialFormState = {
    title: '',
    category: 'General',
    description: '',
    bannerUrl: '',
    date: '',
    time: '10:00 AM',
    endTime: '12:00 PM',
    venue: '',
    venueId: '',
    ticketPrice: 0,
    capacity: 100,
    paymentMethods: [...DEFAULT_PAYMENT_METHODS],
    bkashNumber: '',
    items: {
      food: false,
      tshirt: false,
    },
  };

  const [formData, setFormData] = useState(initialFormState);
  const [venues, setVenues] = useState([]);
  const [loadingVenues, setLoadingVenues] = useState(true);
  const [venueFetchError, setVenueFetchError] = useState(false);
  const [useCustomVenue, setUseCustomVenue] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submissionFeedback, setSubmissionFeedback] = useState(null);
  const [previewError, setPreviewError] = useState(false);
  const feedbackRef = useRef(null);

  const scrollToErrorTarget = (firstFieldKey = null) => {
    setTimeout(() => {
      if (firstFieldKey && typeof document !== 'undefined') {
        const el = document.getElementById(firstFieldKey);
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          if (typeof el.focus === 'function') el.focus();
          return;
        }
      }
      if (feedbackRef.current && typeof feedbackRef.current.scrollIntoView === 'function') {
        feedbackRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 30);
  };

  useEffect(() => {
    let mounted = true;
    setLoadingVenues(true);
    setVenueFetchError(false);
    venueService
      .getVenues()
      .then((list) => {
        if (!mounted) return;
        const rows = Array.isArray(list) ? list : [];
        setVenues(rows);
        if (rows.length === 0) {
          setUseCustomVenue(true);
        }
      })
      .catch(() => {
        if (!mounted) return;
        setVenueFetchError(true);
        setUseCustomVenue(true);
      })
      .finally(() => {
        if (mounted) setLoadingVenues(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const selectedVenue = useMemo(() => {
    if (!formData.venueId) return null;
    return venues.find((v) => v.id === formData.venueId) || null;
  }, [venues, formData.venueId]);

  const handleVenueSelect = (e) => {
    const id = e.target.value;
    if (id === '__custom__') {
      setUseCustomVenue(true);
      setFormData((prev) => ({ ...prev, venueId: '', venue: '' }));
      return;
    }

    setUseCustomVenue(false);
    const matched = venues.find((v) => v.id === id) || null;
    setFormData((prev) => {
      if (!matched) {
        return { ...prev, venueId: '', venue: '' };
      }
      const prevVenue = venues.find((v) => v.id === prev.venueId);
      const roomMax = Number(matched.maxCapacity);
      const currentCap = Number(prev.capacity);
      const shouldResetToRoomMax =
        !prev.venueId ||
        prev.capacity === '' ||
        currentCap > roomMax ||
        (prevVenue && currentCap === Number(prevVenue.maxCapacity));

      return {
        ...prev,
        venueId: matched.id,
        venue: matched.name,
        capacity: shouldResetToRoomMax ? roomMax : currentCap,
      };
    });

    if (fieldErrors.venue || fieldErrors.capacity) {
      setFieldErrors((prev) => ({ ...prev, venue: null, capacity: null }));
    }
    if (submissionFeedback) {
      setSubmissionFeedback(null);
    }
  };

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;
    if (name.startsWith('item_')) {
      const itemKey = name.replace('item_', '');
      setFormData((prev) => ({
        ...prev,
        items: {
          ...prev.items,
          [itemKey]: checked,
        },
      }));
    } else {
      setFormData((prev) => ({
        ...prev,
        [name]: type === 'number' ? (value === '' ? '' : Number(value)) : value,
      }));
    }

    if (name === 'bannerUrl') {
      setPreviewError(false);
    }

    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: null }));
    }
    if (name === 'ticketPrice' && fieldErrors.paymentMethods) {
      setFieldErrors((prev) => ({ ...prev, paymentMethods: null }));
    }
    if (submissionFeedback) {
      setSubmissionFeedback(null);
    }
  };

  const handleUpdatePaymentMethods = (methods) => {
    setFormData((prev) => ({ ...prev, paymentMethods: methods }));
    if (fieldErrors.paymentMethods || fieldErrors.bkashNumber) {
      setFieldErrors((prev) => ({ ...prev, paymentMethods: null, bkashNumber: null }));
    }
    if (submissionFeedback) {
      setSubmissionFeedback(null);
    }
  };

  const validateForm = () => {
    const errors = {};
    if (!formData.title.trim()) {
      errors.title = 'Event Name / Title is required';
    }
    if (!formData.description.trim()) {
      errors.description = 'Event Description is required';
    }
    if (formData.bannerUrl && formData.bannerUrl.trim()) {
      const trimmedBanner = formData.bannerUrl.trim();
      if (!/^https?:\/\/\S+/i.test(trimmedBanner) && !trimmedBanner.startsWith('/')) {
        errors.bannerUrl = 'Banner URL must start with http:// or https://';
      }
    }
    if (!formData.date.trim()) {
      errors.date = 'Event Date is required';
    } else {
      const year = parseInt(formData.date.split('-')[0], 10);
      if (isNaN(year) || year < 2020 || year > 2035) {
        errors.date = 'Please select a valid event date between 2020 and 2035';
      }
    }
    if (!formData.time.trim()) {
      errors.time = 'Event Time is required';
    }
    if (!formData.venue.trim()) {
      errors.venue = 'Event Venue is required';
    }
    if (formData.ticketPrice === '' || formData.ticketPrice < 0) {
      errors.ticketPrice = 'Ticket price cannot be negative';
    }
    if (
      Number(formData.ticketPrice) > 0 &&
      (!Array.isArray(formData.paymentMethods) || formData.paymentMethods.length === 0)
    ) {
      errors.paymentMethods =
        'Please select at least one accepted payment method for this paid event.';
    }
    if (
      Number(formData.ticketPrice) > 0 &&
      Array.isArray(formData.paymentMethods) &&
      formData.paymentMethods.includes('bkash') &&
      String(formData.bkashNumber || '')
        .replace(/[^0-9]/g, '')
        .trim().length < 11
    ) {
      errors.bkashNumber =
        'Please enter a valid 11-digit bKash merchant or personal number for Manual TrxID.';
    }
    if (formData.capacity !== '' && formData.capacity < 1) {
      errors.capacity = 'Capacity must be at least 1';
    } else if (
      selectedVenue &&
      formData.capacity !== '' &&
      Number(formData.capacity) > Number(selectedVenue.maxCapacity)
    ) {
      errors.capacity = `Capacity (${formData.capacity}) exceeds "${selectedVenue.name}" maximum limit of ${selectedVenue.maxCapacity} seats.`;
    }
    return errors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmissionFeedback(null);

    if (!isApproved) {
      setSubmissionFeedback({
        type: 'error',
        title: 'Event Not Submitted — Approval Required',
        summary:
          'Your organizer account is pending administrator approval, so no event was created or queued. Only approved organizers can submit events.',
      });
      scrollToErrorTarget();
      return;
    }

    if (isOrganizer && !clubName) {
      setSubmissionFeedback({
        type: 'error',
        title: 'Event Not Submitted — Missing Club Affiliation',
        summary:
          'No campus club is assigned to your organizer account. Please contact an administrator before submitting events.',
      });
      scrollToErrorTarget();
      return;
    }

    const errors = validateForm();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      const issues = Object.entries(errors).map(([field, message]) => ({
        field,
        label: EVENT_FIELD_LABELS[field] || field,
        message,
      }));
      setSubmissionFeedback({
        type: 'error',
        title: `Cannot Submit Event — Please Fix ${issues.length} ${issues.length === 1 ? 'Issue' : 'Issues'}`,
        summary:
          'Your event was not submitted yet and no changes were saved. Review the highlighted fields below and try again.',
        issues,
      });
      scrollToErrorTarget(issues[0]?.field);
      return;
    }

    try {
      setSubmitting(true);
      const numericPrice = Number(formData.ticketPrice) || 0;
      const isPaidEvent = numericPrice > 0;
      const selectedMethods = isPaidEvent
        ? Array.isArray(formData.paymentMethods)
          ? formData.paymentMethods
          : []
        : [];

      const payload = {
        title: formData.title.trim(),
        eventName: formData.title.trim(),
        category: formData.category || 'General',
        description: formData.description.trim(),
        bannerUrl: formData.bannerUrl.trim(),
        date: formData.date,
        time: formData.time.trim(),
        startTime: formData.time.trim(),
        endTime: formData.endTime ? formData.endTime.trim() : '',
        venue: selectedVenue?.name || formData.venue.trim(),
        venueId: selectedVenue?.id || null,
        venueMaxCapacity: selectedVenue ? Number(selectedVenue.maxCapacity) : null,
        ticketPrice: numericPrice,
        fee: numericPrice,
        paymentMethods: selectedMethods,
        bkashNumber:
          isPaidEvent &&
          (selectedMethods.includes('bkash') || selectedMethods.includes('bkash_gateway')) &&
          formData.bkashNumber.trim()
            ? formData.bkashNumber.trim()
            : null,
        capacity: Number(formData.capacity) || (selectedVenue ? Number(selectedVenue.maxCapacity) : 100),
        items: formData.items,
        clubName: clubName,
        clubAffiliation: clubName,
      };

      const created = await eventService.createEvent(payload);

      // Reset form
      setFormData(initialFormState);
      setFieldErrors({});

      if (onEventCreated) {
        onEventCreated(created);
      } else {
        const createdTitle = created?.title || created?.eventName || payload.title;
        setSubmissionFeedback({
          type: 'success',
          title: `Event Submitted for Approval: "${createdTitle}"`,
          summary: `Your event for ${created?.clubName || clubName || 'your club'} was saved with status "Pending Admin Review" and sent to university administrators for review. It will appear in the student catalog once approved.`,
          event: created,
        });
        scrollToErrorTarget();
      }
    } catch (err) {
      const errData = err.response?.data?.error || err.response?.data || {};
      const detailsList = Array.isArray(errData?.details) ? errData.details : [];
      const nextFieldErrors = {};
      const issues = [];

      detailsList.forEach((detail) => {
        const key = normalizeFieldKey(detail?.path);
        const detailMsg = detail?.message || 'Invalid value';
        if (key && !nextFieldErrors[key]) {
          nextFieldErrors[key] = detailMsg;
        }
        issues.push({
          field: key || 'general',
          label: EVENT_FIELD_LABELS[key] || detail?.path || 'Field',
          message: detailMsg,
        });
      });

      if (Object.keys(nextFieldErrors).length > 0) {
        setFieldErrors((prev) => ({ ...prev, ...nextFieldErrors }));
      }

      const rawMsg =
        errData?.message ||
        err.response?.data?.message ||
        err.message ||
        'Failed to create event';

      const isGenericValidation =
        issues.length > 0 && /^validation error$/i.test(String(rawMsg).trim());

      setSubmissionFeedback({
        type: 'error',
        title:
          issues.length > 0
            ? 'Event Submission Failed — Validation Issues Found'
            : 'Event Submission Failed — No Changes Were Saved',
        summary: isGenericValidation
          ? 'The server could not submit your event due to invalid or missing fields below. No event was saved.'
          : `${rawMsg}. No event was created or submitted for approval.`,
        issues,
      });
      scrollToErrorTarget(issues[0]?.field && issues[0].field !== 'general' ? issues[0].field : null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
      {/* Top Banner Header */}
      <div className="p-6 bg-gradient-to-r from-black via-[#14213D] to-black text-white relative">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#14213D] backdrop-blur-md text-xs font-bold text-[#FCA311] mb-2 border border-[#FCA311]/40 shadow-xs">
            <span>🏛️ {clubName || 'Organizer Portal'}</span>
            <span>•</span>
            <span>Event Creator</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">Create New Campus Event</h2>
          <p className="mt-1 text-xs sm:text-sm text-slate-300 leading-relaxed">
            Fill in the details below to publish an official event. Upon creation, it will be submitted for
            review and linked directly to{' '}
            <strong className="text-[#FCA311] font-bold">{clubName || 'your assigned club'}</strong>.
          </p>
        </div>
      </div>

      {/* Main Form Container */}
      <div className="p-6 sm:p-8">
        {/* Organizer Authorization Check Warning */}
        {!isApproved && (
          <div className="mb-6 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-3">
            <span className="text-lg">⚠️</span>
            <div className="text-xs">
              <p className="font-bold">Pending Approval Required</p>
              <p className="mt-0.5 text-amber-800">
                Your organizer registration is currently pending review. An administrator must approve your
                organizer status before you can publish events to the university portal.
              </p>
            </div>
          </div>
        )}

        {/* Detailed Submission Feedback Banner (Errors or Standalone Success) */}
        {submissionFeedback && (
          <div
            ref={feedbackRef}
            role="alert"
            className={`mb-6 p-4 rounded-xl border animate-fade-in ${
              submissionFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}
          >
            <div className="flex items-start gap-3">
              <span className="text-lg leading-none mt-0.5">
                {submissionFeedback.type === 'success' ? '✅' : '❌'}
              </span>
              <div className="flex-1 text-xs space-y-1.5">
                <p className="font-extrabold text-sm">{submissionFeedback.title}</p>
                <p
                  className={
                    submissionFeedback.type === 'success' ? 'text-emerald-800' : 'text-rose-800'
                  }
                >
                  {submissionFeedback.summary}
                </p>
                {Array.isArray(submissionFeedback.issues) && submissionFeedback.issues.length > 0 && (
                  <ul className="mt-2 space-y-1 list-disc list-inside text-rose-800 font-medium">
                    {submissionFeedback.issues.map((issue, idx) => (
                      <li key={`${issue.field}-${idx}`}>
                        <strong className="font-bold">{issue.label}:</strong> {issue.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSubmissionFeedback(null)}
                className="text-slate-400 hover:text-slate-700 text-xs font-bold px-1.5 py-0.5 cursor-pointer"
                aria-label="Dismiss message"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-6">
          {/* Section 1: Event Identity */}
          <div className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Basic Event Information
            </h3>

            {/* Host Organization / Campus Club (Locked for Organizers, Selectable for Admin) */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <label className="block text-xs font-bold text-slate-700">
                  Hosting Organization / Campus Club <span className="text-rose-500">*</span>
                </label>
                {isOrganizer ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 shadow-xs">
                    <span>🔒</span>
                    <span>Locked to Assigned Club</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#14213D] text-[#FCA311] border border-[#FCA311]/40 shadow-xs">
                    <span>🛡️</span>
                    <span>Admin Club Selector</span>
                  </span>
                )}
              </div>

              {isOrganizer ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-3 p-3 bg-white rounded-lg border border-slate-300 shadow-xs">
                    <div className="w-9 h-9 rounded-lg bg-[#14213D] text-[#FCA311] ring-1 ring-[#FCA311]/30 flex items-center justify-center text-lg flex-shrink-0">
                      🏛️
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-extrabold text-sm text-slate-900 truncate">
                        {user?.clubAffiliation || 'No Club Affiliation Assigned'}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {user?.clubAffiliation ? (
                          <>
                            Official Organizer Account: You are authorized to create and manage events exclusively for{' '}
                            <strong className="text-slate-800">{user.clubAffiliation}</strong>.
                          </>
                        ) : (
                          <span className="text-rose-600 font-semibold">
                            ⚠️ No campus club is assigned to your account. You cannot create events until an admin assigns you to a club.
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="text-slate-400 text-xs font-semibold flex items-center gap-1 pr-2 select-none">
                      <span>🔒 Fixed</span>
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-400 italic">
                    Note: Organizers cannot publish events on behalf of any other campus club or society.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <select
                    value={adminSelectedClub}
                    onChange={(e) => setAdminSelectedClub(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white font-medium focus:outline-none focus:ring-2 focus:ring-[#FCA311]/25 focus:border-[#FCA311] transition"
                  >
                    <option value="Central BAUST Event Management">Central BAUST Event Management</option>
                    {BAUST_CLUBS.map((club) => (
                      <option key={club} value={club}>
                        {club}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500">
                    Administrator privilege: Select which official campus club or university department is hosting this event.
                  </p>
                </div>
              )}
            </div>

            {/* Event Name & Category */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="title" className="block text-xs font-semibold text-slate-700 mb-1">
                  Event Name / Title <span className="text-rose-500">*</span>
                </label>
                <input
                  id="title"
                  name="title"
                  type="text"
                  value={formData.title}
                  onChange={handleInputChange}
                  placeholder="e.g. BAUST CSE Fest 2026 - Hackathon & Game Jam"
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs sm:text-sm transition focus:outline-none focus:ring-2 ${
                    fieldErrors.title
                      ? 'border-rose-400 focus:ring-rose-500/20 bg-rose-50/30'
                      : 'border-slate-300 focus:ring-[#FCA311]/25 focus:border-[#FCA311]'
                  }`}
                />
                {fieldErrors.title && (
                  <p className="mt-1 text-xs text-rose-600 font-medium">{fieldErrors.title}</p>
                )}
              </div>

              <div>
                <label htmlFor="category" className="block text-xs font-semibold text-slate-700 mb-1">
                  Event Category
                </label>
                <select
                  id="category"
                  name="category"
                  value={formData.category}
                  onChange={handleInputChange}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#FCA311]/25 focus:border-[#FCA311]"
                >
                  <option value="Tech">Tech / Hackathon</option>
                  <option value="Workshop">Workshop</option>
                  <option value="Seminar">Seminar</option>
                  <option value="Cultural">Cultural</option>
                  <option value="Sports">Sports</option>
                  <option value="Competition">Competition</option>
                  <option value="General">General</option>
                </select>
              </div>
            </div>

            {/* Event Description */}
            <div>
              <label htmlFor="description" className="block text-xs font-semibold text-slate-700 mb-1">
                Description & Agenda <span className="text-rose-500">*</span>
              </label>
              <textarea
                id="description"
                name="description"
                rows={4}
                value={formData.description}
                onChange={handleInputChange}
                placeholder="Provide event details, objectives, guest speakers, eligibility rules, schedule, prizes, and contact instructions..."
                className={`w-full px-3.5 py-2.5 rounded-lg border text-xs sm:text-sm transition focus:outline-none focus:ring-2 ${
                  fieldErrors.description
                    ? 'border-rose-400 focus:ring-rose-500/20 bg-rose-50/30'
                    : 'border-slate-300 focus:ring-[#FCA311]/25 focus:border-[#FCA311]'
                }`}
              />
              {fieldErrors.description && (
                <p className="mt-1 text-xs text-rose-600 font-medium">{fieldErrors.description}</p>
              )}
            </div>

            {/* Banner / Image URL */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="bannerUrl" className="block text-xs font-semibold text-slate-700">
                  Banner / Image URL <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <span className="text-[11px] text-slate-400">Direct image link (JPG, PNG, WebP)</span>
              </div>
              <div className="relative">
                <input
                  id="bannerUrl"
                  name="bannerUrl"
                  type="url"
                  value={formData.bannerUrl}
                  onChange={handleInputChange}
                  placeholder="https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=1200"
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs sm:text-sm focus:outline-none focus:ring-2 transition ${
                    fieldErrors.bannerUrl
                      ? 'border-rose-400 focus:ring-rose-500/20 bg-rose-50/30'
                      : 'border-slate-300 focus:ring-[#FCA311]/25 focus:border-[#FCA311]'
                  }`}
                />
              </div>
              {fieldErrors.bannerUrl && (
                <p className="mt-1 text-xs text-rose-600 font-medium">{fieldErrors.bannerUrl}</p>
              )}

              {/* Live Banner Preview */}
              {formData.bannerUrl && !previewError && (
                <div className="mt-3 relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 max-h-48 group">
                  <img
                    src={formData.bannerUrl}
                    alt="Banner preview"
                    onError={() => setPreviewError(true)}
                    className="w-full h-48 object-cover object-center"
                  />
                  <div className="absolute top-2 right-2 px-2 py-0.5 rounded bg-slate-900/70 text-white text-[10px] font-semibold backdrop-blur-sm">
                    Banner Preview
                  </div>
                </div>
              )}
              {previewError && formData.bannerUrl && (
                <p className="mt-1 text-xs text-amber-600">
                  ⚠️ Image URL could not be previewed. Please verify the link is accessible.
                </p>
              )}
            </div>
          </div>

          {/* Section 2: Logistics & Schedule */}
          <div className="pt-4 border-t border-slate-100 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Schedule, Venue & Pricing
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Date */}
              <div>
                <label htmlFor="date" className="block text-xs font-semibold text-slate-700 mb-1">
                  Event Date <span className="text-rose-500">*</span>
                </label>
                <input
                  id="date"
                  name="date"
                  type="date"
                  min={todayStr}
                  max="2035-12-31"
                  value={formData.date}
                  onChange={handleInputChange}
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs sm:text-sm transition focus:outline-none focus:ring-2 ${
                    fieldErrors.date
                      ? 'border-rose-400 focus:ring-rose-500/20 bg-rose-50/30'
                      : 'border-slate-300 focus:ring-[#FCA311]/25 focus:border-[#FCA311]'
                  }`}
                />
                {fieldErrors.date && (
                  <p className="mt-1 text-xs text-rose-600 font-medium">{fieldErrors.date}</p>
                )}
              </div>

              {/* Start Time */}
              <div>
                <label htmlFor="time" className="block text-xs font-semibold text-slate-700 mb-1">
                  Start Time <span className="text-rose-500">*</span>
                </label>
                <input
                  id="time"
                  name="time"
                  type="text"
                  value={formData.time}
                  onChange={handleInputChange}
                  placeholder="e.g. 10:00 AM or 02:30 PM"
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs sm:text-sm transition focus:outline-none focus:ring-2 ${
                    fieldErrors.time
                      ? 'border-rose-400 focus:ring-rose-500/20 bg-rose-50/30'
                      : 'border-slate-300 focus:ring-[#FCA311]/25 focus:border-[#FCA311]'
                  }`}
                />
                {fieldErrors.time && (
                  <p className="mt-1 text-xs text-rose-600 font-medium">{fieldErrors.time}</p>
                )}
              </div>

              {/* End Time (Optional for Conflict Detection) */}
              <div>
                <label htmlFor="endTime" className="block text-xs font-semibold text-slate-700 mb-1">
                  End Time
                </label>
                <input
                  id="endTime"
                  name="endTime"
                  type="text"
                  value={formData.endTime}
                  onChange={handleInputChange}
                  placeholder="e.g. 12:00 PM or 04:30 PM"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm transition focus:outline-none focus:ring-2 focus:ring-[#FCA311]/25 focus:border-[#FCA311]"
                />
              </div>

              {/* Ticket Price */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="ticketPrice" className="block text-xs font-semibold text-slate-700">
                    Ticket Price (BDT ৳) <span className="text-rose-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        ticketPrice: 0,
                      }))
                    }
                    className="text-[11px] font-bold text-[#14213D] hover:text-[#FCA311] underline"
                  >
                    Set Free (৳0)
                  </button>
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs text-slate-400 font-bold">৳</span>
                  <input
                    id="ticketPrice"
                    name="ticketPrice"
                    type="number"
                    min="0"
                    step="10"
                    value={formData.ticketPrice}
                    onChange={handleInputChange}
                    placeholder="0"
                    className={`w-full pl-7 pr-3.5 py-2.5 rounded-lg border text-xs sm:text-sm transition focus:outline-none focus:ring-2 ${
                      fieldErrors.ticketPrice
                        ? 'border-rose-400 focus:ring-rose-500/20 bg-rose-50/30'
                        : 'border-slate-300 focus:ring-[#FCA311]/25 focus:border-[#FCA311]'
                    }`}
                  />
                </div>
                {fieldErrors.ticketPrice && (
                  <p className="mt-1 text-xs text-rose-600 font-medium">{fieldErrors.ticketPrice}</p>
                )}
              </div>
            </div>

            {/* Venue & Capacity */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="venue" className="block text-xs font-semibold text-slate-700">
                    Room / Venue Location <span className="text-rose-500">*</span>
                  </label>
                  {venues.length > 0 && useCustomVenue && (
                    <button
                      type="button"
                      onClick={() => {
                        setUseCustomVenue(false);
                        setFormData((p) => ({ ...p, venueId: '', venue: '' }));
                      }}
                      className="text-[11px] font-bold text-[#14213D] hover:text-[#FCA311] underline cursor-pointer"
                    >
                      Select Campus Room List
                    </button>
                  )}
                </div>

                {loadingVenues ? (
                  <div className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-500">
                    Loading campus rooms &amp; seating capacities...
                  </div>
                ) : !useCustomVenue && venues.length > 0 ? (
                  <select
                    id="venue"
                    name="venueId"
                    value={formData.venueId}
                    onChange={handleVenueSelect}
                    className={`w-full px-3.5 py-2.5 rounded-lg border text-xs sm:text-sm bg-white transition focus:outline-none focus:ring-2 ${
                      fieldErrors.venue
                        ? 'border-rose-400 focus:ring-rose-500/20 bg-rose-50/30'
                        : 'border-slate-300 focus:ring-[#FCA311]/25 focus:border-[#FCA311]'
                    }`}
                  >
                    <option value="">-- Select a Campus Room / Venue --</option>
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} — Max {Number(v.maxCapacity).toLocaleString()} seats
                      </option>
                    ))}
                    <option value="__custom__">+ Enter custom off-list venue</option>
                  </select>
                ) : (
                  <input
                    id="venue"
                    name="venue"
                    type="text"
                    value={formData.venue}
                    onChange={handleInputChange}
                    placeholder="e.g. Central Auditorium, BAUST / Academic Building 2, Room 304"
                    className={`w-full px-3.5 py-2.5 rounded-lg border text-xs sm:text-sm transition focus:outline-none focus:ring-2 ${
                      fieldErrors.venue
                        ? 'border-rose-400 focus:ring-rose-500/20 bg-rose-50/30'
                        : 'border-slate-300 focus:ring-[#FCA311]/25 focus:border-[#FCA311]'
                    }`}
                  />
                )}

                {venueFetchError && (
                  <p className="mt-1 text-[11px] text-amber-700 font-medium">
                    Could not load admin room catalog; manual venue entry enabled.
                  </p>
                )}

                {fieldErrors.venue && (
                  <p className="mt-1 text-xs text-rose-600 font-medium">{fieldErrors.venue}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="capacity" className="block text-xs font-semibold text-slate-700">
                    Attendee Capacity
                  </label>
                  {selectedVenue && (
                    <button
                      type="button"
                      onClick={() => {
                        setFormData((p) => ({
                          ...p,
                          capacity: Number(selectedVenue.maxCapacity),
                        }));
                        setFieldErrors((p) => ({ ...p, capacity: null }));
                      }}
                      className="text-[11px] font-bold text-[#14213D] hover:text-[#FCA311] underline cursor-pointer"
                    >
                      Max ({selectedVenue.maxCapacity})
                    </button>
                  )}
                </div>
                <input
                  id="capacity"
                  name="capacity"
                  type="number"
                  min="1"
                  max={selectedVenue ? Number(selectedVenue.maxCapacity) : undefined}
                  value={formData.capacity}
                  onChange={handleInputChange}
                  placeholder={selectedVenue ? String(selectedVenue.maxCapacity) : '100'}
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs sm:text-sm focus:outline-none focus:ring-2 transition ${
                    fieldErrors.capacity ||
                    (selectedVenue &&
                      formData.capacity !== '' &&
                      Number(formData.capacity) > Number(selectedVenue.maxCapacity))
                      ? 'border-rose-400 focus:ring-rose-500/20 bg-rose-50/30 text-rose-800'
                      : 'border-slate-300 focus:ring-[#FCA311]/25 focus:border-[#FCA311]'
                  }`}
                />
                {selectedVenue && (
                  <p className="mt-1 text-[11px] font-medium text-slate-500">
                    Room seating limit: <strong className="text-[#14213D]">{selectedVenue.maxCapacity} seats</strong>
                  </p>
                )}
                {fieldErrors.capacity && (
                  <p className="mt-1 text-xs text-rose-600 font-medium">{fieldErrors.capacity}</p>
                )}
              </div>
            </div>

            {/* Selected Room Capacity Overview Card */}
            {selectedVenue && (
              <div className="p-3.5 rounded-xl bg-[#14213D]/5 border border-[#14213D]/15 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <span className="text-lg leading-none mt-0.5">🪑</span>
                  <div className="text-xs">
                    <p className="font-extrabold text-[#14213D]">
                      {selectedVenue.name} — Maximum Seating Capacity: {Number(selectedVenue.maxCapacity).toLocaleString()} seats
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {selectedVenue.building ? `${selectedVenue.building}` : 'BAUST Campus'}
                      {selectedVenue.roomNumber ? ` • ${selectedVenue.roomNumber}` : ''}
                      {selectedVenue.notes ? ` — ${selectedVenue.notes}` : ''}
                    </p>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold self-start sm:self-center flex-shrink-0 ${
                    Number(formData.capacity || 0) > Number(selectedVenue.maxCapacity)
                      ? 'bg-rose-100 text-rose-800 border border-rose-200'
                      : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  }`}
                >
                  {Number(formData.capacity || 0) > Number(selectedVenue.maxCapacity)
                    ? 'Exceeds Room Limit'
                    : `Limit: ${formData.capacity || 0} / ${selectedVenue.maxCapacity} seats`}
                </span>
              </div>
            )}
          </div>

          {/* Section 2b: Accepted Payment Methods & Account Details */}
          <div className="pt-4 border-t border-slate-100">
            <PaymentMethodsConfigFields
              ticketPrice={formData.ticketPrice}
              onTicketPriceChange={(val) => {
                setFormData((prev) => ({ ...prev, ticketPrice: val }));
                if (fieldErrors.ticketPrice || fieldErrors.paymentMethods || fieldErrors.bkashNumber) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    ticketPrice: null,
                    paymentMethods: null,
                    bkashNumber: null,
                  }));
                }
              }}
              paymentMethods={formData.paymentMethods}
              onChangePaymentMethods={handleUpdatePaymentMethods}
              bkashNumber={formData.bkashNumber}
              onChangeBkashNumber={(val) => {
                setFormData((prev) => ({ ...prev, bkashNumber: val }));
                if (fieldErrors.bkashNumber) {
                  setFieldErrors((prev) => ({ ...prev, bkashNumber: null }));
                }
              }}
              error={fieldErrors.paymentMethods}
              bkashNumberError={fieldErrors.bkashNumber}
            />
          </div>

          {/* Section 3: Perks / Items Checkboxes */}
          <div className="pt-4 border-t border-slate-100">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">
              Included Perks & Items
            </h3>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer transition select-none">
                <input
                  type="checkbox"
                  name="item_food"
                  checked={formData.items.food}
                  onChange={handleInputChange}
                  className="w-4 h-4 accent-[#FCA311] rounded border-slate-300"
                />
                <span className="text-xs font-medium text-slate-700">🍲 Food / Refreshments Provided</span>
              </label>

              <label className="flex items-center gap-2 p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer transition select-none">
                <input
                  type="checkbox"
                  name="item_tshirt"
                  checked={formData.items.tshirt}
                  onChange={handleInputChange}
                  className="w-4 h-4 accent-[#FCA311] rounded border-slate-300"
                />
                <span className="text-xs font-medium text-slate-700">👕 Event T-Shirt / Kit Included</span>
              </label>
            </div>
          </div>

          {/* Bottom Pre-Submit Error Callout (immediately visible near Submit button) */}
          {submissionFeedback && submissionFeedback.type === 'error' && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start gap-2.5">
              <span className="text-sm leading-none mt-0.5">⚠️</span>
              <div className="flex-1">
                <p className="font-bold">{submissionFeedback.title}</p>
                <p className="text-rose-700 mt-0.5">{submissionFeedback.summary}</p>
                {Array.isArray(submissionFeedback.issues) && submissionFeedback.issues.length > 0 && (
                  <p className="text-rose-800 font-semibold mt-1">
                    {submissionFeedback.issues.map((i) => `${i.label}: ${i.message}`).join(' • ')}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Form Actions */}
          <div className="pt-6 border-t border-slate-200 flex flex-col-reverse sm:flex-row items-center justify-between gap-3">
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="w-full sm:w-auto px-5 py-2.5 border border-slate-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 transition"
            >
              Cancel & Back to Manage Events
            </button>

            <button
              type="submit"
              disabled={submitting || !isApproved || (isOrganizer && !user?.clubAffiliation)}
              className="w-full sm:w-auto px-6 py-2.5 bg-[#FCA311] hover:bg-[#e5920d] text-[#14213D] rounded-xl text-xs sm:text-sm font-black shadow-md shadow-[#FCA311]/20 hover:shadow-lg transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <svg className="w-4 h-4 animate-spin text-white" fill="none" viewBox="0 0 24 24">
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                    />
                  </svg>
                  <span>Publishing Event...</span>
                </>
              ) : (
                <>
                  <span>🚀</span>
                  <span>Publish Event for Approval</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

