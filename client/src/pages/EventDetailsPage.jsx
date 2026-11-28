import React, { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';
import eventService from '../services/eventService.js';
import registrationService from '../services/registrationService.js';
import paymentService from '../services/paymentService.js';
import DigitalTicketModal from '../components/events/DigitalTicketModal.jsx';
import LiveQRScannerModal from '../components/events/LiveQRScannerModal.jsx';
import BkashCheckoutModal from '../components/payments/BkashCheckoutModal.jsx';
import EventFeedbackSection from '../components/events/EventFeedbackSection.jsx';
import EventPaymentConfigModal from '../components/events/EventPaymentConfigModal.jsx';
import { isEventConcluded } from '../utils/dateUtils.js';
import { getAllowedPaymentOptionDetails } from '../utils/paymentOptions.js';

export default function EventDetailsPage() {
  const { id } = useParams();
  const { user } = useAuth();

  const [event, setEvent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Modal & registration state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [regError, setRegError] = useState(null);
  const [regSuccess, setRegSuccess] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);

  // Digital Ticket & Live QR Scanner state
  const [myRegistration, setMyRegistration] = useState(null);
  const [showTicketModal, setShowTicketModal] = useState(false);
  const [ticketDetails, setTicketDetails] = useState(null);
  const [loadingTicket, setLoadingTicket] = useState(false);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);

  // bKash PGW Checkout state
  const [showBkashModal, setShowBkashModal] = useState(false);
  const [bkashSession, setBkashSession] = useState(null);

  const initialFormState = {
    guestName: '',
    guestEmail: '',
    guestPhone: '',
    tshirtSize: 'M',
    foodType: 'standard',
    paymentMethod: 'bkash_gateway',
    trxId: '',
  };

  const [formData, setFormData] = useState(initialFormState);

  const fetchEvent = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await eventService.getEventById(id);
      setEvent(data);
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message || 'Failed to load event details');
    } finally {
      setLoading(false);
    }
  }, [id]);

  const fetchUserRegistration = useCallback(async () => {
    if (!user || !id) {
      setMyRegistration(null);
      return;
    }
    try {
      const registrations = await registrationService.getMyRegistrations();
      const found = (registrations || []).find(
        (r) => r.eventId === id || r.id === `${id}_${user.uid || user.id}`
      );
      if (found) {
        setMyRegistration(found);
      }
    } catch {
      // Ignored if user not registered
    }
  }, [user, id]);

  useEffect(() => {
    fetchEvent();
    fetchUserRegistration();
  }, [fetchEvent, fetchUserRegistration]);

  useEffect(() => {
    if (!loading && event && typeof window !== 'undefined' && window.location.hash === '#event-feedback') {
      setTimeout(() => {
        const el = document.getElementById('event-feedback');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }
  }, [loading, event]);

  useEffect(() => {
    if (!event) return;
    const allowedIds = getAllowedPaymentOptionDetails(event).map((opt) => opt.id);
    if (allowedIds.length > 0) {
      setFormData((prev) =>
        allowedIds.includes(prev.paymentMethod)
          ? prev
          : { ...prev, paymentMethod: allowedIds[0], trxId: '' }
      );
    }
  }, [event]);

  const handleOpenTicket = async (regObj) => {
    try {
      setLoadingTicket(true);
      const regId = regObj?.id || `${id}_${user?.uid || user?.id}`;
      const details = await registrationService.getTicket(regId);
      setTicketDetails(details);
      setShowTicketModal(true);
    } catch {
      // Fallback constructing ticketData with available client-side payload
      const target = regObj || myRegistration || {};
      setTicketDetails({
        registration: {
          ...target,
          ticketCode: target.ticketCode || 'TKT-PENDING',
        },
        event: event || {},
        attendee: {
          name: user?.name || target.guest?.name || 'Attendee',
          email: user?.email || target.guest?.email || '',
          studentId: user?.studentId || null,
          department: user?.department || null,
          batch: user?.batch || target.batch || null,
          section: user?.section || target.section || null,
        },
      });
      setShowTicketModal(true);
    } finally {
      setLoadingTicket(false);
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    if (isPastEvent) {
      setRegError('Registration is closed for past events.');
      return;
    }
    try {
      setRegistering(true);
      setRegError(null);

      const allowedIds = getAllowedPaymentOptionDetails(event).map((opt) => opt.id);
      const chosenPaymentMethod = isFree
        ? 'cash'
        : allowedIds.includes(formData.paymentMethod)
        ? formData.paymentMethod
        : allowedIds[0];

      if (!isFree && (!chosenPaymentMethod || !allowedIds.includes(chosenPaymentMethod))) {
        throw new Error('No valid payment method is enabled for this event.');
      }

      // Handle Instant bKash Payment Gateway for paid events
      if (!isFree && chosenPaymentMethod === 'bkash_gateway') {
        const checkoutPayload = {
          eventId: id,
          tshirtSize: event.items?.tshirt ? formData.tshirtSize : null,
          foodType: event.items?.food ? formData.foodType : null,
        };

        if (!user) {
          if (!formData.guestName.trim() || !formData.guestEmail.trim() || !formData.guestPhone.trim()) {
            throw new Error('Please fill in your name, email, and phone number to register as a guest.');
          }
          checkoutPayload.guest = {
            name: formData.guestName.trim(),
            email: formData.guestEmail.trim().toLowerCase(),
            phone: formData.guestPhone.trim(),
          };
        } else {
          checkoutPayload.batch = user.batch || null;
          checkoutPayload.section = user.section || null;
          checkoutPayload.level = user.level || null;
          checkoutPayload.term = user.term || null;
        }

        const session = await paymentService.createBkashPayment(checkoutPayload);
        setIsModalOpen(false);
        setBkashSession(session);
        setShowBkashModal(true);
        return;
      }

      if (!isFree && chosenPaymentMethod === 'bkash') {
        const cleanedTrx = formData.trxId.trim().toUpperCase();
        if (cleanedTrx.length < 4) {
          throw new Error('Please enter a valid bKash Transaction ID (TrxID, at least 4 characters).');
        }
      }

      const payload = {
        eventId: id,
        tshirtSize: event.items?.tshirt ? formData.tshirtSize : null,
        foodType: event.items?.food ? formData.foodType : null,
        paymentMethod: chosenPaymentMethod === 'bkash_gateway' ? 'cash' : chosenPaymentMethod,
        trxId: chosenPaymentMethod === 'bkash' ? formData.trxId.trim().toUpperCase() : null,
      };

      if (!user) {
        if (!formData.guestName.trim() || !formData.guestEmail.trim() || !formData.guestPhone.trim()) {
          throw new Error('Please fill in your name, email, and phone number to register as a guest.');
        }
        payload.guest = {
          name: formData.guestName.trim(),
          email: formData.guestEmail.trim().toLowerCase(),
          phone: formData.guestPhone.trim(),
        };
      } else {
        payload.batch = user.batch || null;
        payload.section = user.section || null;
        payload.level = user.level || null;
        payload.term = user.term || null;
      }

      const response = await registrationService.createRegistration(payload);
      const createdReg = response?.data || response;
      window.dispatchEvent(new Event('baust:notifications-updated'));

      setIsModalOpen(false);
      setFormData(initialFormState);
      setRegSuccess(createdReg);
      setMyRegistration(createdReg);
      setToastMessage(
        `Registration submitted! Status: ${createdReg?.status || 'Pending Organizer Approval'} (Ticket Code: ${createdReg?.ticketCode || 'Generated'})`
      );
      setTimeout(() => setToastMessage(null), 8000);

      // Refresh capacity count and status
      fetchEvent();
      fetchUserRegistration();
    } catch (err) {
      setRegError(
        err.response?.data?.error?.message ||
          (err.response?.data?.error?.details
            ? err.response.data.error.details.map((d) => d.message).join(', ')
            : err.message) ||
          'Failed to complete registration'
      );
    } finally {
      setRegistering(false);
    }
  };

  if (loading) {
    return (
      <div className="py-20 flex flex-col items-center justify-center gap-3">
        <div className="w-10 h-10 border-4 border-[#FCA311] border-t-transparent rounded-full animate-spin"></div>
        <p className="text-sm font-medium text-slate-500">Loading event details...</p>
      </div>
    );
  }

  if (error || !event) {
    return (
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-8 text-center max-w-lg mx-auto">
        <div className="inline-flex p-3 rounded-full bg-rose-100 text-rose-600 mb-3">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
        </div>
        <h2 className="text-xl font-bold text-slate-800">Event Not Found</h2>
        <p className="text-sm text-slate-500 mt-1">{error || 'This event does not exist or has been removed.'}</p>
        <div className="mt-6 flex justify-center gap-3">
          <Link
            to="/events"
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-semibold transition"
          >
            &larr; Back to Events
          </Link>
          <button
            onClick={fetchEvent}
            className="px-4 py-2 border border-slate-300 text-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 transition"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const regCount = event.registeredCount || 0;
  const rawCapacity = Number(event.capacity) || 100;
  const capacity = event.venueMaxCapacity
    ? Math.min(rawCapacity, Number(event.venueMaxCapacity))
    : rawCapacity;
  const isFull = regCount >= capacity;
  const isApproved = event.status === 'approved';
  const capacityPercent = Math.min(100, Math.round((regCount / capacity) * 100));
  const eventFee = Number(event.ticketPrice ?? event.fee ?? 0) || 0;
  const isFree = eventFee === 0;
  const allowedPaymentOptions = getAllowedPaymentOptionDetails(event);
  const allowedPaymentIds = allowedPaymentOptions.map((opt) => opt.id);
  const effectivePaymentMethod = allowedPaymentIds.includes(formData.paymentMethod)
    ? formData.paymentMethod
    : allowedPaymentIds[0] || 'cash';
  const isPastEvent = isEventConcluded(event);
  const hasActiveRegistration =
    Boolean(myRegistration) &&
    myRegistration.status !== 'rejected' &&
    myRegistration.status !== 'cancelled';

  const isOrganizerForEvent =
    user?.role === 'organizer' &&
    (user?.clubAffiliation === event?.clubName ||
      user?.clubAffiliation === event?.clubId ||
      event?.createdBy === (user?.uid || user?.id));
  const canGateScan = user?.role === 'admin' || isOrganizerForEvent;

  return (
    <div className="space-y-6">
      {/* Toast Alert */}
      {toastMessage && (
        <div className="fixed top-20 right-4 sm:right-6 z-50 max-w-md bg-emerald-600 text-white p-4 rounded-xl shadow-xl flex items-start gap-3 animate-fade-in border border-emerald-700">
          <svg className="w-5 h-5 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
          </svg>
          <div className="flex-1 text-sm font-medium">{toastMessage}</div>
          <button onClick={() => setToastMessage(null)} className="text-white/80 hover:text-white">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {/* Breadcrumb Back Link */}
      <div className="flex items-center justify-between">
        <Link
          to="/events"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#14213D] hover:text-[#FCA311] transition"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          <span>Back to All Events</span>
        </Link>
      </div>

      {/* Organizer / Admin Gate Scanner Bar */}
      {canGateScan && isApproved && (
        <div className="bg-gradient-to-r from-[#14213D] via-[#1E293B] to-[#14213D] text-white p-4 sm:p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg border border-[#FCA311]/40 animate-fade-in">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#FCA311] text-[#14213D] flex items-center justify-center text-2xl font-black shadow-md flex-shrink-0">
              📷
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#FCA311] px-2 py-0.5 rounded bg-black/40 border border-[#FCA311]/30">
                  {user?.role === 'admin' ? 'Admin Gate Scanner' : 'Organizer Gate Scanner'}
                </span>
                <span className="text-xs text-slate-300 font-medium hidden sm:inline truncate max-w-xs">
                  {event.title}
                </span>
              </div>
              <h3 className="text-sm sm:text-base font-bold text-white mt-0.5">
                Live Gate Check-in & Ticket Verification
              </h3>
              <p className="text-xs text-slate-300">
                Scan attendee QR passes using your camera to record arrival and distribute items in real time.
              </p>
            </div>
          </div>

          <button
            onClick={() => setShowScannerModal(true)}
            className="px-5 py-2.5 bg-[#FCA311] hover:bg-[#e5920d] text-[#14213D] text-xs font-black rounded-xl transition shadow-md shadow-[#FCA311]/20 flex items-center justify-center gap-2 flex-shrink-0 cursor-pointer"
          >
            <span>📷</span>
            <span>Launch Gate Scanner</span>
          </button>
        </div>
      )}

      {/* Organizer / Admin Payment Configuration Shortcut */}
      {canGateScan && (
        <div className="bg-white border border-amber-200 rounded-2xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="text-xs">
            <span className="font-bold text-[#14213D]">
              💳 Event Payment Configuration ({isFree ? 'Free Admission' : `৳${eventFee}`})
            </span>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isFree
                ? 'Currently free. Switch to paid and configure payment methods anytime.'
                : `Enabled: ${allowedPaymentOptions.map((o) => o.label).join(', ')}${
                    event.bkashNumber ? ` • bKash: ${event.bkashNumber}` : ''
                  }`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPaymentModal(true)}
            className="px-4 py-2 bg-amber-50 hover:bg-amber-100 text-[#14213D] border border-amber-300 rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-1.5 cursor-pointer self-start sm:self-auto"
          >
            <span>⚙️</span>
            <span>Edit Payment Options</span>
          </button>
        </div>
      )}

      {/* Main Event Card */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        {/* Event Banner Image if present */}
        {event.bannerUrl && (
          <div className="relative h-64 sm:h-80 w-full overflow-hidden bg-slate-900 border-b border-slate-200">
            <img src={event.bannerUrl} alt={event.title} className="w-full h-full object-cover" />
          </div>
        )}

        {/* Banner Header */}
        <div className="bg-gradient-to-r from-black via-[#14213D] to-black p-6 sm:p-8 text-white">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2 flex-wrap">
              {isPastEvent && (
                <span className="px-3 py-1 text-xs font-bold rounded-full bg-slate-700/80 text-slate-200 border border-slate-600 flex items-center gap-1 shadow-xs">
                  <span>🏁</span>
                  <span>Event Ended</span>
                </span>
              )}
              <span
                className={`px-3 py-1 text-xs font-bold rounded-full ${
                  isFree ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-[#FCA311]/20 text-[#FCA311] border border-[#FCA311]/40'
                }`}
              >
                {isFree ? 'Free Admission' : `Fee: ৳ ${event.ticketPrice || event.fee}`}
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full bg-white/10 text-white border border-white/20">
                <img src="/baust-logo.png" alt="BAUST" className="w-4 h-4 rounded-full object-contain" />
                <span>{event.clubName || event.clubAffiliation || 'BAUST Club'}</span>
              </span>
              <span className="px-2.5 py-0.5 text-xs font-medium rounded-full bg-white/10 border border-white/20 capitalize">
                {event.status}
              </span>
            </div>

            <span className="text-xs text-slate-300 font-mono">
              Event ID: {event.id}
            </span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {event.title}
          </h1>

          <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <div className="flex items-center gap-1.5">
              <svg className="w-4 h-4 text-[#FCA311]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
              <span>{event.date}</span>
            </div>
            <span>•</span>
            <div className="flex items-center gap-1.5">
              <svg className="w-4 h-4 text-[#FCA311]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span>{event.startTime} - {event.endTime}</span>
            </div>
            <span>•</span>
            <div className="flex items-center gap-1.5">
              <svg className="w-4 h-4 text-[#FCA311]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <span>{event.venue}</span>
            </div>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-6 sm:p-8 space-y-8">
          {/* Registration Status Banner (Success / Already Registered) */}
          {(regSuccess || myRegistration) && (
            <div className="p-5 bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border-2 border-emerald-300 rounded-2xl text-emerald-950 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-fade-in">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center text-xl font-bold flex-shrink-0 shadow-sm">
                  ✓
                </span>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-bold text-sm sm:text-base text-emerald-900">
                      {regSuccess ? 'Registration Confirmed!' : 'You are Registered for this Event'}
                    </h4>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-emerald-200 text-emerald-800 border border-emerald-300">
                      {(regSuccess || myRegistration)?.status || 'Registered'}
                    </span>
                    {(regSuccess || myRegistration)?.attended && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-blue-100 text-blue-800 border border-blue-200">
                        Gate Checked-in ✓
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-emerald-700 mt-0.5">
                    Ticket Code: <strong className="font-mono bg-white px-2 py-0.5 rounded text-emerald-900 border border-emerald-200">{(regSuccess || myRegistration)?.ticketCode}</strong>
                  </p>
                </div>
              </div>

              <button
                onClick={() => handleOpenTicket(regSuccess || myRegistration)}
                disabled={loadingTicket}
                className="px-4 py-2.5 bg-[#14213D] hover:bg-slate-900 text-[#FCA311] border border-[#FCA311]/40 rounded-xl text-xs font-bold transition shadow flex items-center justify-center gap-2 flex-shrink-0 self-stretch sm:self-auto cursor-pointer"
              >
                <span>🎟️</span>
                <span>{loadingTicket ? 'Loading Pass...' : 'View / Print Ticket Pass'}</span>
              </button>
            </div>
          )}

          {/* Description */}
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400 mb-2">
              About This Event
            </h3>
            <p className="text-slate-700 text-sm sm:text-base leading-relaxed whitespace-pre-line">
              {event.description || 'No detailed description provided.'}
            </p>
          </div>

          {/* Included Attendee Items */}
          {(event.items?.food || event.items?.tshirt) && (
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400 mb-3">
                Items Provided
              </h3>
              <div className="flex flex-wrap gap-3">
                {event.items?.food && (
                  <div className="flex items-center gap-2.5 px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-sm font-medium">
                    <span className="text-lg">🍱</span>
                    <span>Meal / Refreshments Provided</span>
                  </div>
                )}
                {event.items?.tshirt && (
                  <div className="flex items-center gap-2.5 px-4 py-2.5 bg-purple-50 border border-purple-200 rounded-xl text-purple-900 text-sm font-medium">
                    <span className="text-lg">👕</span>
                    <span>Official Event T-Shirt</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Capacity Section */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-6">
            {!isFree && allowedPaymentOptions.length > 0 && (
              <div className="mb-4 pb-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Accepted Payment Methods
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {allowedPaymentOptions.map((opt) => (
                    <span
                      key={opt.id}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${opt.pillClass}`}
                    >
                      <span>{opt.icon}</span>
                      <span>{opt.label}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-3">
              <div>
                <h4 className="text-base font-bold text-slate-800">Registration Capacity</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Seats are assigned on a first-come, first-served basis via atomic transactions.
                  {event.venueMaxCapacity ? ` (Venue Max: ${event.venueMaxCapacity} seats)` : ''}
                </p>
              </div>
              <div className="text-right">
                <span className="text-2xl font-extrabold text-slate-800">
                  {regCount} <span className="text-sm font-normal text-slate-500">/ {capacity}</span>
                </span>
                <span className="block text-xs font-semibold text-slate-500">{capacityPercent}% Filled</span>
              </div>
            </div>

            <div className="w-full bg-slate-200 rounded-full h-3 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isFull ? 'bg-rose-500' : capacityPercent >= 80 ? 'bg-[#FCA311]' : 'bg-[#14213D]'
                }`}
                style={{ width: `${capacityPercent}%` }}
              />
            </div>

            {/* Registration Action */}
            <div className="mt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-4 border-t border-slate-200">
              <div className="text-xs text-slate-500">
                {hasActiveRegistration ? (
                  <span className="text-emerald-700 font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                    You hold an active pass for this event.
                  </span>
                ) : myRegistration?.status === 'rejected' ? (
                  <span className="text-rose-600 font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                    Previous registration was declined. You may submit a corrected registration.
                  </span>
                ) : isPastEvent ? (
                  <span className="text-slate-500 font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-slate-400"></span>
                    Event has ended. Registration is closed.
                  </span>
                ) : !isApproved ? (
                  <span className="text-amber-600 font-medium">Registration is closed (event is pending review).</span>
                ) : isFull ? (
                  <span className="text-rose-600 font-semibold">Maximum capacity reached. Registrations are closed.</span>
                ) : (
                  <span className="text-emerald-700 font-medium">Registration is open! {capacity - regCount} seats remaining.</span>
                )}
              </div>

              {hasActiveRegistration ? (
                <div className="flex items-center gap-2">
                  <span className="px-3 py-2 bg-emerald-100 text-emerald-800 rounded-xl text-xs font-bold border border-emerald-200 flex items-center gap-1.5 shadow-xs">
                    <span>✓</span>
                    <span>Already Registered</span>
                  </span>
                  <button
                    onClick={() => handleOpenTicket(myRegistration)}
                    disabled={loadingTicket}
                    className="px-4 py-2 bg-[#14213D] hover:bg-slate-900 text-[#FCA311] rounded-xl text-xs font-bold transition shadow flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>🎟️</span>
                    <span>View Pass</span>
                  </button>
                </div>
              ) : isPastEvent ? (
                <button
                  disabled
                  className="px-6 py-2.5 bg-slate-200 text-slate-500 font-bold rounded-lg text-sm cursor-not-allowed shadow-none"
                >
                  Registration Closed
                </button>
              ) : isFull ? (
                <button
                  disabled
                  className="px-6 py-2.5 bg-slate-200 text-slate-400 font-bold rounded-lg text-sm cursor-not-allowed"
                >
                  Sold Out
                </button>
              ) : isApproved ? (
                <button
                  onClick={() => {
                    setRegError(null);
                    setIsModalOpen(true);
                  }}
                  className="px-6 py-2.5 bg-[#FCA311] hover:bg-[#e5920d] text-[#14213D] font-black rounded-lg text-sm shadow-md shadow-[#FCA311]/20 transition cursor-pointer"
                >
                  Register Now
                </button>
              ) : null}
            </div>
          </div>

          {/* Verified Attendee Ratings & Feedback */}
          <EventFeedbackSection
            eventId={id}
            myRegistration={myRegistration}
            isPastEvent={isPastEvent}
          />
        </div>
      </div>

      {/* Registration Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 sm:p-8 border border-slate-200 animate-scale-in">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-xl font-bold text-slate-800">Event Registration</h2>
                <p className="text-xs text-slate-500 mt-0.5 truncate max-w-xs">{event.title}</p>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {regError && (
              <div className="mt-4 p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-xs font-medium">
                {regError}
              </div>
            )}

            <form onSubmit={handleRegisterSubmit} className="mt-4 space-y-4">
              {/* Dynamic Guest Details if not logged in */}
              {!user && (
                <div className="p-3.5 bg-slate-50 border border-[#E5E5E5] rounded-xl space-y-3">
                  <div className="text-xs font-bold text-[#14213D] uppercase tracking-wider">
                    Guest Attendee Information
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      name="guestName"
                      required
                      value={formData.guestName}
                      onChange={handleInputChange}
                      placeholder="e.g. John Doe"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#FCA311]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      name="guestEmail"
                      required
                      value={formData.guestEmail}
                      onChange={handleInputChange}
                      placeholder="e.g. john@example.com"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#FCA311]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Phone Number *
                    </label>
                    <input
                      type="tel"
                      name="guestPhone"
                      required
                      value={formData.guestPhone}
                      onChange={handleInputChange}
                      placeholder="e.g. 01700000000"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#FCA311]"
                    />
                  </div>
                </div>
              )}

              {/* T-Shirt Size (if provided) */}
              {event.items?.tshirt && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Select T-Shirt Size *
                  </label>
                  <select
                    name="tshirtSize"
                    value={formData.tshirtSize}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#FCA311]"
                  >
                    <option value="S">Small (S)</option>
                    <option value="M">Medium (M)</option>
                    <option value="L">Large (L)</option>
                    <option value="XL">Extra Large (XL)</option>
                    <option value="XXL">Double Extra Large (XXL)</option>
                  </select>
                </div>
              )}

              {/* Food Type (if provided) */}
              {event.items?.food && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Meal Preference *
                  </label>
                  <select
                    name="foodType"
                    value={formData.foodType}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#FCA311]"
                  >
                    <option value="standard">Standard Meal</option>
                    <option value="non-vegetarian">Non-Vegetarian</option>
                    <option value="vegetarian">Vegetarian</option>
                  </select>
                </div>
              )}

              {/* Payment Method (only shows organizer-selected options for paid events) */}
              {!isFree && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Select Payment Method *
                  </label>

                  <div
                    className={`grid grid-cols-1 gap-2.5 ${
                      allowedPaymentOptions.length === 1
                        ? ''
                        : allowedPaymentOptions.length === 2
                        ? 'sm:grid-cols-2'
                        : 'sm:grid-cols-3'
                    }`}
                  >
                    {allowedPaymentOptions.map((opt) => {
                      const isSelected = effectivePaymentMethod === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setFormData((prev) => ({ ...prev, paymentMethod: opt.id }))
                          }
                          aria-pressed={isSelected}
                          className={`relative text-left flex flex-col p-3 rounded-xl border text-xs cursor-pointer transition ${
                            isSelected
                              ? opt.activeCardClass
                              : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className={`flex items-center gap-1.5 ${opt.titleClass}`}>
                              <span>{opt.icon}</span>
                              <span>{opt.label}</span>
                            </span>
                            {opt.id === 'bkash_gateway' && (
                              <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-[#E2136E] text-white">
                                {opt.badge}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-slate-500 mt-1">
                            {opt.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* bKash Gateway Info Banner */}
              {!isFree && effectivePaymentMethod === 'bkash_gateway' && (
                <div className="p-3 rounded-xl bg-pink-50/90 border border-pink-200 text-xs text-pink-900 flex items-start gap-2.5 animate-fade-in">
                  <span className="text-base flex-shrink-0">⚡</span>
                  <div>
                    <div className="font-bold text-[#E2136E]">Instant Verification & Automated Pass</div>
                    <p className="text-[11px] text-pink-800 mt-0.5">
                      You will pay <strong>৳ {eventFee}</strong> via the secure official bKash Checkout window. As soon as you confirm, your seat is confirmed and your QR ticket is generated immediately!
                    </p>
                  </div>
                </div>
              )}

              {/* bKash Transaction ID (for manual bKash) */}
              {!isFree && effectivePaymentMethod === 'bkash' && (
                <div className="p-3 bg-pink-50/60 border border-pink-200 rounded-lg space-y-2 animate-fade-in">
                  <label className="block text-xs font-semibold text-pink-900">
                    bKash Transaction ID (TrxID) *
                  </label>
                  <input
                    type="text"
                    name="trxId"
                    required
                    value={formData.trxId}
                    onChange={handleInputChange}
                    placeholder="e.g. 9J45K2L9OP"
                    className="w-full px-3 py-1.5 border border-pink-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500 uppercase font-mono"
                  />
                  <p className="text-[11px] text-pink-800">
                    Send fee (৳ {eventFee}) to merchant bKash number{' '}
                    <strong>{event.bkashNumber || '01700-000000'}</strong> and enter the TrxID. Requires organizer review.
                  </p>
                </div>
              )}

              {/* Modal Actions */}
              <div className="pt-4 flex items-center justify-end gap-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-50 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={registering}
                  className={`px-5 py-2 rounded-lg text-sm font-black shadow-md transition disabled:opacity-50 flex items-center gap-1.5 cursor-pointer ${
                    !isFree && effectivePaymentMethod === 'bkash_gateway'
                      ? 'bg-[#E2136E] hover:bg-[#c70f5e] text-white shadow-[#E2136E]/20'
                      : 'bg-[#FCA311] hover:bg-[#e5920d] text-[#14213D] shadow-[#FCA311]/20'
                  }`}
                >
                  {registering ? (
                    'Processing...'
                  ) : !isFree && effectivePaymentMethod === 'bkash_gateway' ? (
                    <>
                      <span>Pay ৳ {eventFee} with bKash</span>
                      <span>&rarr;</span>
                    </>
                  ) : (
                    'Confirm Registration'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* bKash PGW Checkout Modal */}
      {showBkashModal && bkashSession && (
        <BkashCheckoutModal
          sessionData={bkashSession}
          onClose={() => {
            setShowBkashModal(false);
            setBkashSession(null);
          }}
          onSuccess={(result) => {
            setShowBkashModal(false);
            setBkashSession(null);
            if (result?.registration) {
              setMyRegistration(result.registration);
              setRegSuccess(result.registration);
              setToastMessage(
                `Payment verified! Ticket code: ${result.ticketCode}. Your pass is active!`
              );
              setTimeout(() => setToastMessage(null), 8000);
              fetchEvent();
              fetchUserRegistration();
              handleOpenTicket(result.registration);
              window.dispatchEvent(new Event('baust:notifications-updated'));
            }
          }}
        />
      )}

      {/* Digital QR Ticket Modal */}
      {showTicketModal && ticketDetails && (
        <DigitalTicketModal
          ticketData={ticketDetails}
          onClose={() => setShowTicketModal(false)}
        />
      )}

      {/* Live Camera QR Check-in Scanner Modal */}
      {showScannerModal && (
        <LiveQRScannerModal
          event={event}
          onClose={() => setShowScannerModal(false)}
          onCheckInComplete={() => {
            fetchEvent();
            fetchUserRegistration();
          }}
        />
      )}

      {/* Organizer / Admin Payment Configuration Modal */}
      {showPaymentModal && (
        <EventPaymentConfigModal
          event={event}
          isAdmin={user?.role === 'admin'}
          onClose={() => setShowPaymentModal(false)}
          onSaved={() => {
            fetchEvent();
            setToastMessage('Event payment options updated!');
            setTimeout(() => setToastMessage(null), 4000);
          }}
        />
      )}
    </div>
  );
}

