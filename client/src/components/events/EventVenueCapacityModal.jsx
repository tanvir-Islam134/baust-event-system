import React, { useState, useEffect, useMemo } from 'react';
import eventService from '../../services/eventService.js';
import venueService from '../../services/venueService.js';

export default function EventVenueCapacityModal({ event, isAdmin = false, onClose, onSaved }) {
  const [venues, setVenues] = useState([]);
  const [loadingVenues, setLoadingVenues] = useState(true);

  const [selectedVenueId, setSelectedVenueId] = useState(event?.venueId || '');
  const [venueName, setVenueName] = useState(event?.venue || '');
  const [capacity, setCapacity] = useState(Number(event?.capacity) || 100);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  const registeredCount = Number(event?.registeredCount) || 0;

  useEffect(() => {
    let active = true;
    setLoadingVenues(true);
    venueService
      .getVenues()
      .then((list) => {
        if (!active) return;
        const rows = Array.isArray(list) ? list : [];
        setVenues(rows);

        const match =
          rows.find((v) => event?.venueId && v.id === event.venueId) ||
          rows.find(
            (v) =>
              v.name?.trim().toLowerCase() ===
              String(event?.venue || '').trim().toLowerCase()
          );

        if (match) {
          setSelectedVenueId(match.id);
          setVenueName(match.name);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingVenues(false);
      });

    return () => {
      active = false;
    };
  }, [event?.venueId, event?.venue]);

  const selectedVenue = useMemo(() => {
    if (selectedVenueId) {
      return venues.find((v) => v.id === selectedVenueId) || null;
    }
    return (
      venues.find(
        (v) =>
          v.name?.trim().toLowerCase() === String(venueName || '').trim().toLowerCase()
      ) || null
    );
  }, [venues, selectedVenueId, venueName]);

  const roomMax = selectedVenue
    ? Number(selectedVenue.maxCapacity)
    : event?.venueMaxCapacity
    ? Number(event.venueMaxCapacity)
    : null;

  const handleVenueChange = (e) => {
    const id = e.target.value;
    setErrorMsg(null);
    const matched = venues.find((v) => v.id === id);
    if (!matched) {
      setSelectedVenueId('');
      return;
    }
    setSelectedVenueId(matched.id);
    setVenueName(matched.name);
    const maxSeats = Number(matched.maxCapacity);
    if (Number(capacity) > maxSeats) {
      setCapacity(Math.max(registeredCount || 1, maxSeats));
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!venueName.trim()) {
      setErrorMsg('Please select a room or venue.');
      return;
    }

    const numericCapacity = Number(capacity);
    if (!Number.isInteger(numericCapacity) || numericCapacity < 1) {
      setErrorMsg('Attendee capacity must be a positive whole number.');
      return;
    }

    if (numericCapacity < registeredCount) {
      setErrorMsg(
        `Capacity (${numericCapacity}) cannot be less than currently registered participants (${registeredCount}).`
      );
      return;
    }

    if (roomMax !== null && numericCapacity > roomMax) {
      setErrorMsg(
        `Participant limit (${numericCapacity}) exceeds "${selectedVenue?.name || venueName}" maximum seating capacity of ${roomMax} seats.`
      );
      return;
    }

    try {
      setSaving(true);
      const updated = await eventService.updateEvent(event.id, {
        venueId: selectedVenue?.id || null,
        venue: selectedVenue?.name || venueName.trim(),
        capacity: numericCapacity,
      });
      if (onSaved) onSaved(updated);
      if (onClose) onClose();
    } catch (err) {
      setErrorMsg(
        err.response?.data?.error?.message ||
          err.response?.data?.message ||
          err.message ||
          'Failed to update room & capacity settings.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden">
        <div className="px-6 py-4 bg-gradient-to-r from-[#14213D] to-[#1e3158] text-white flex items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-[#FCA311] text-[#14213D] mb-1">
              {isAdmin ? '🛡️ Admin Venue Control' : '🏛️ Room & Capacity Settings'}
            </span>
            <h3 className="text-base font-extrabold truncate max-w-sm">
              Manage Room &amp; Participant Limit
            </h3>
            <p className="text-xs text-slate-300 truncate max-w-sm">
              {event?.title || event?.eventName || 'Campus Event'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-300 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition cursor-pointer"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
              ⚠️ {errorMsg}
            </div>
          )}

          {!isAdmin && event?.status === 'approved' && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-medium">
              Note: Changing the venue room reverts live approved events back to Pending Admin Review for conflict verification. Adjusting attendee limit keeps the event live.
            </div>
          )}

          {/* Room Selector */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Room / Venue <span className="text-rose-500">*</span>
            </label>
            {loadingVenues ? (
              <div className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-500">
                Loading campus rooms...
              </div>
            ) : venues.length > 0 ? (
              <select
                value={selectedVenueId}
                onChange={handleVenueChange}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#FCA311]/30 focus:border-[#FCA311]"
              >
                {!selectedVenueId && venueName && (
                  <option value="">{venueName} (Legacy/Unlisted Venue)</option>
                )}
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} — Max {v.maxCapacity} seats
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={venueName}
                onChange={(e) => setVenueName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm"
              />
            )}
          </div>

          {/* Room Capacity Info Callout */}
          {roomMax !== null && (
            <div className="p-3.5 rounded-xl bg-[#14213D]/5 border border-[#14213D]/15 flex items-center justify-between gap-3">
              <div className="text-xs">
                <p className="font-extrabold text-[#14213D]">
                  🪑 Venue Seating Capacity: {roomMax.toLocaleString()} seats
                </p>
                {selectedVenue?.building && (
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {selectedVenue.building}
                    {selectedVenue.roomNumber ? ` • ${selectedVenue.roomNumber}` : ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setCapacity(Math.max(registeredCount || 1, roomMax));
                  setErrorMsg(null);
                }}
                className="px-2.5 py-1 bg-[#14213D] text-[#FCA311] rounded-lg text-[11px] font-bold hover:bg-black transition cursor-pointer flex-shrink-0"
              >
                Use Room Max
              </button>
            </div>
          )}

          {/* Capacity Limit Input */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-bold text-slate-700">
                Registration Limit (Seats) <span className="text-rose-500">*</span>
              </label>
              <span className="text-[11px] text-slate-500 font-medium">
                Registered: <strong className="text-[#14213D]">{registeredCount}</strong>
                {roomMax !== null ? ` • Room Max: ${roomMax}` : ''}
              </span>
            </div>
            <input
              type="number"
              min={Math.max(1, registeredCount)}
              max={roomMax || undefined}
              value={capacity}
              onChange={(e) => {
                setCapacity(e.target.value === '' ? '' : Number(e.target.value));
                setErrorMsg(null);
              }}
              className={`w-full px-3.5 py-2.5 rounded-lg border text-sm font-bold focus:outline-none focus:ring-2 ${
                roomMax !== null && Number(capacity) > roomMax
                  ? 'border-rose-400 bg-rose-50/40 text-rose-800 focus:ring-rose-500/20'
                  : 'border-slate-300 text-[#14213D] focus:ring-[#FCA311]/30 focus:border-[#FCA311]'
              }`}
            />
            {roomMax !== null && Number(capacity) > roomMax && (
              <p className="mt-1 text-xs font-semibold text-rose-600">
                Exceeds room capacity ({roomMax} seats). Reduce limit to {roomMax} or fewer.
              </p>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-[#FCA311] hover:bg-[#e5920d] text-[#14213D] rounded-xl text-xs font-black shadow-sm cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Venue & Limit'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
