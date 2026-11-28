import React, { useState, useEffect, useCallback, useMemo } from 'react';
import venueService from '../../services/venueService.js';

const EMPTY_FORM = {
  name: '',
  building: '',
  roomNumber: '',
  maxCapacity: 100,
  notes: '',
  isActive: true,
};

export default function AdminVenueCapacityManager() {
  const [venues, setVenues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [warningEvents, setWarningEvents] = useState([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'inactive'

  const [showAddForm, setShowAddForm] = useState(false);
  const [addForm, setAddForm] = useState(EMPTY_FORM);
  const [savingAdd, setSavingAdd] = useState(false);

  const [editingVenue, setEditingVenue] = useState(null);
  const [editForm, setEditForm] = useState(EMPTY_FORM);
  const [savingEdit, setSavingEdit] = useState(false);

  const [deletingId, setDeletingId] = useState(null);

  const fetchVenues = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await venueService.getVenues({ includeInactive: true });
      setVenues(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          err.message ||
          'Failed to load campus rooms & venues'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchVenues();
  }, [fetchVenues]);

  const stats = useMemo(() => {
    const total = venues.length;
    const active = venues.filter((v) => v.isActive !== false).length;
    const totalSeats = venues
      .filter((v) => v.isActive !== false)
      .reduce((sum, v) => sum + (Number(v.maxCapacity) || 0), 0);
    const largest = venues.reduce(
      (max, v) => Math.max(max, Number(v.maxCapacity) || 0),
      0
    );
    return { total, active, totalSeats, largest };
  }, [venues]);

  const filteredVenues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return venues.filter((v) => {
      const activeMatch =
        statusFilter === 'all' ||
        (statusFilter === 'active' && v.isActive !== false) ||
        (statusFilter === 'inactive' && v.isActive === false);
      if (!activeMatch) return false;
      if (!q) return true;
      const haystack = [v.name, v.building, v.roomNumber, v.notes]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [venues, searchQuery, statusFilter]);

  const showTempSuccess = (msg) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 5000);
  };

  const handleCreateVenue = async (e) => {
    e.preventDefault();
    setError(null);
    setWarningEvents([]);

    if (!addForm.name.trim()) {
      setError('Room or venue name is required.');
      return;
    }
    const maxCap = Number(addForm.maxCapacity);
    if (!Number.isInteger(maxCap) || maxCap < 1) {
      setError('Maximum seating capacity must be a positive whole number.');
      return;
    }

    try {
      setSavingAdd(true);
      await venueService.createVenue({
        name: addForm.name.trim(),
        building: addForm.building.trim(),
        roomNumber: addForm.roomNumber.trim(),
        maxCapacity: maxCap,
        notes: addForm.notes.trim(),
        isActive: addForm.isActive,
      });
      setAddForm(EMPTY_FORM);
      setShowAddForm(false);
      showTempSuccess(`Added "${addForm.name.trim()}" (${maxCap} seats).`);
      await fetchVenues();
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          err.message ||
          'Failed to create room/venue'
      );
    } finally {
      setSavingAdd(false);
    }
  };

  const openEditModal = (venue) => {
    setEditingVenue(venue);
    setEditForm({
      name: venue.name || '',
      building: venue.building || '',
      roomNumber: venue.roomNumber || '',
      maxCapacity: Number(venue.maxCapacity) || 100,
      notes: venue.notes || '',
      isActive: venue.isActive !== false,
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingVenue) return;
    setError(null);

    const maxCap = Number(editForm.maxCapacity);
    if (!editForm.name.trim()) {
      setError('Room or venue name is required.');
      return;
    }
    if (!Number.isInteger(maxCap) || maxCap < 1) {
      setError('Maximum seating capacity must be a positive whole number.');
      return;
    }

    try {
      setSavingEdit(true);
      const { venue: updated, overCapacityEvents } = await venueService.updateVenue(
        editingVenue.id,
        {
          name: editForm.name.trim(),
          building: editForm.building.trim(),
          roomNumber: editForm.roomNumber.trim(),
          maxCapacity: maxCap,
          notes: editForm.notes.trim(),
          isActive: editForm.isActive,
        }
      );

      setEditingVenue(null);
      setWarningEvents(Array.isArray(overCapacityEvents) ? overCapacityEvents : []);
      showTempSuccess(
        `Updated "${updated.name}" capacity to ${updated.maxCapacity} seats.`
      );
      await fetchVenues();
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          err.message ||
          'Failed to update room/venue'
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (venue) => {
    try {
      setError(null);
      const nextActive = venue.isActive === false;
      await venueService.updateVenue(venue.id, { isActive: nextActive });
      showTempSuccess(
        `"${venue.name}" marked as ${nextActive ? 'Active' : 'Inactive'}.`
      );
      await fetchVenues();
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          err.message ||
          'Failed to toggle room availability'
      );
    }
  };

  const handleDeleteVenue = async (venue) => {
    if (
      !window.confirm(
        `Remove room/venue "${venue.name}"? Existing event records will retain their saved text venue name.`
      )
    ) {
      return;
    }

    try {
      setDeletingId(venue.id);
      setError(null);
      await venueService.deleteVenue(venue.id);
      showTempSuccess(`Removed room/venue "${venue.name}".`);
      await fetchVenues();
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          err.message ||
          'Failed to delete room/venue'
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Alerts */}
      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs sm:text-sm font-semibold flex items-center justify-between shadow-sm">
          <span>✓ {successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-semibold flex items-center justify-between shadow-sm">
          <span>⚠️ {error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-rose-700 hover:text-rose-900 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {warningEvents.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-1.5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="font-bold">
              ⚠️ {warningEvents.length} upcoming event(s) currently have a higher participant limit than the new seating capacity
            </p>
            <button
              type="button"
              onClick={() => setWarningEvents([])}
              className="text-amber-700 hover:text-amber-900 font-bold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <p className="text-amber-800">
            New registrations are automatically capped at the updated room capacity for safety. Affected events:
          </p>
          <ul className="list-disc pl-5 space-y-0.5 text-amber-900 font-medium">
            {warningEvents.map((ev) => (
              <li key={ev.id}>
                {ev.title} (Configured: {ev.eventCapacity} seats, Registered: {ev.registeredCount}, Room Max: {ev.newMaxCapacity})
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-extrabold text-[#14213D]">
              Room &amp; Venue Seating Capacities
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#14213D] text-[#FCA311]">
              Admin Control
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Define and update maximum seating capacities for BAUST halls, labs, and grounds. Organizers view these limits during event setup and cannot exceed room capacity.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={fetchVenues}
            disabled={loading}
            className="px-3.5 py-2 border border-slate-300 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 transition cursor-pointer disabled:opacity-50"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="px-4 py-2 bg-[#FCA311] hover:bg-[#e5920d] text-[#14213D] rounded-xl text-xs font-black shadow-sm transition flex items-center gap-1.5 cursor-pointer"
          >
            <span>{showAddForm ? '✕ Close' : '➕ Add Room / Venue'}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Defined Venues
          </p>
          <p className="text-2xl font-extrabold text-[#14213D] mt-1">{stats.total}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">
            Active for Booking
          </p>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1">{stats.active}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Total Active Seating
          </p>
          <p className="text-2xl font-extrabold text-[#14213D] mt-1">
            {stats.totalSeats.toLocaleString()}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600">
            Largest Venue
          </p>
          <p className="text-2xl font-extrabold text-amber-700 mt-1">
            {stats.largest.toLocaleString()} seats
          </p>
        </div>
      </div>

      {/* Add Room Form */}
      {showAddForm && (
        <form
          onSubmit={handleCreateVenue}
          className="bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-[#14213D]">
              Add New Campus Room or Venue
            </h3>
            <span className="text-[11px] text-slate-500">
              Immediately available to event organizers
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Room / Venue Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={addForm.name}
                onChange={(e) => setAddForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Academic Building 3 - Gallery Room 205"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#FCA311]/30 focus:border-[#FCA311]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Building / Block
              </label>
              <input
                type="text"
                value={addForm.building}
                onChange={(e) => setAddForm((p) => ({ ...p, building: e.target.value }))}
                placeholder="e.g. Academic Building 3"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#FCA311]/30 focus:border-[#FCA311]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Room # / Zone
              </label>
              <input
                type="text"
                value={addForm.roomNumber}
                onChange={(e) => setAddForm((p) => ({ ...p, roomNumber: e.target.value }))}
                placeholder="e.g. Room 205"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#FCA311]/30 focus:border-[#FCA311]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Max Seating Capacity <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                min="1"
                max="50000"
                required
                value={addForm.maxCapacity}
                onChange={(e) =>
                  setAddForm((p) => ({
                    ...p,
                    maxCapacity: e.target.value === '' ? '' : Number(e.target.value),
                  }))
                }
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-bold text-[#14213D] focus:outline-none focus:ring-2 focus:ring-[#FCA311]/30 focus:border-[#FCA311]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Facility Notes
              </label>
              <input
                type="text"
                value={addForm.notes}
                onChange={(e) => setAddForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder="e.g. Projector, AC, 2 microphones available"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#FCA311]/30 focus:border-[#FCA311]"
              />
            </div>

            <div className="flex items-end">
              <label className="flex items-center gap-2 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-700 cursor-pointer w-full">
                <input
                  type="checkbox"
                  checked={addForm.isActive}
                  onChange={(e) => setAddForm((p) => ({ ...p, isActive: e.target.checked }))}
                  className="w-4 h-4 accent-[#FCA311]"
                />
                <span>Active for Event Creation</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingAdd}
              className="px-5 py-2 bg-[#14213D] hover:bg-black text-[#FCA311] rounded-xl text-xs font-extrabold transition cursor-pointer disabled:opacity-50"
            >
              {savingAdd ? 'Saving Room...' : 'Save Room & Capacity'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-1.5">
          {[
            { id: 'all', label: `All (${venues.length})` },
            { id: 'active', label: `Active (${stats.active})` },
            { id: 'inactive', label: `Inactive (${venues.length - stats.active})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-[#14213D] text-[#FCA311]'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search room, building, or notes..."
          className="w-full sm:w-72 px-3.5 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#FCA311]/30 focus:border-[#FCA311]"
        />
      </div>

      {/* Rooms Table */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs font-semibold text-slate-500">
          Loading campus rooms and seating capacities...
        </div>
      ) : filteredVenues.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-sm">
          <h3 className="text-base font-bold text-slate-800">No Matching Rooms or Venues</h3>
          <p className="text-xs text-slate-500 mt-1">
            Add a room above or adjust your search/filter settings.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 px-5">Room / Venue</th>
                  <th className="py-3.5 px-4">Building &amp; Room #</th>
                  <th className="py-3.5 px-4">Max Capacity</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {filteredVenues.map((venue) => {
                  const isActive = venue.isActive !== false;
                  return (
                    <tr key={venue.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-4 px-5">
                        <div className="font-bold text-[#14213D]">{venue.name}</div>
                        {venue.notes && (
                          <div className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                            {venue.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-4 px-4 text-xs text-slate-600">
                        <div>{venue.building || '—'}</div>
                        {venue.roomNumber && (
                          <div className="text-[11px] text-slate-400">
                            Room: {venue.roomNumber}
                          </div>
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-[#14213D]/10 text-[#14213D] border border-[#14213D]/15">
                          <span>🪑</span>
                          <span>{Number(venue.maxCapacity || 0).toLocaleString()} seats</span>
                        </span>
                      </td>
                      <td className="py-4 px-4">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(venue)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition ${
                            isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                          }`}
                          title="Click to toggle room availability"
                        >
                          {isActive ? '✓ Active' : 'Paused'}
                        </button>
                      </td>
                      <td className="py-4 px-5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(venue)}
                            className="px-3 py-1.5 bg-[#FCA311]/15 hover:bg-[#FCA311] text-[#14213D] border border-[#FCA311]/40 rounded-lg text-xs font-bold transition cursor-pointer"
                          >
                            Edit Capacity
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === venue.id}
                            onClick={() => handleDeleteVenue(venue)}
                            className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-bold transition cursor-pointer disabled:opacity-50"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Edit Room / Capacity Modal */}
      {editingVenue && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 bg-[#14213D] text-white flex items-center justify-between">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-[#FCA311]">
                  Update Seating Limit
                </span>
                <h3 className="text-base font-extrabold truncate max-w-sm">
                  {editingVenue.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingVenue(null)}
                className="text-slate-300 hover:text-white p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Room / Venue Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#FCA311]/30 focus:border-[#FCA311]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Building / Block
                  </label>
                  <input
                    type="text"
                    value={editForm.building}
                    onChange={(e) => setEditForm((p) => ({ ...p, building: e.target.value }))}
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#FCA311]/30 focus:border-[#FCA311]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Room Number
                  </label>
                  <input
                    type="text"
                    value={editForm.roomNumber}
                    onChange={(e) => setEditForm((p) => ({ ...p, roomNumber: e.target.value }))}
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#FCA311]/30 focus:border-[#FCA311]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Maximum Seating Capacity <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  max="50000"
                  required
                  value={editForm.maxCapacity}
                  onChange={(e) =>
                    setEditForm((p) => ({
                      ...p,
                      maxCapacity: e.target.value === '' ? '' : Number(e.target.value),
                    }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-extrabold text-[#14213D] focus:outline-none focus:ring-2 focus:ring-[#FCA311]/30 focus:border-[#FCA311]"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Organizers cannot set an event capacity or accept registrations beyond this limit.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Facility Notes
                </label>
                <textarea
                  rows={2}
                  value={editForm.notes}
                  onChange={(e) => setEditForm((p) => ({ ...p, notes: e.target.value }))}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-[#FCA311]/30 focus:border-[#FCA311]"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.isActive}
                  onChange={(e) => setEditForm((p) => ({ ...p, isActive: e.target.checked }))}
                  className="w-4 h-4 accent-[#FCA311]"
                />
                <span>Room active and selectable during event creation</span>
              </label>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingVenue(null)}
                  disabled={savingEdit}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 bg-[#FCA311] hover:bg-[#e5920d] text-[#14213D] rounded-xl text-xs font-black shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {savingEdit ? 'Saving...' : 'Save Capacity Update'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
