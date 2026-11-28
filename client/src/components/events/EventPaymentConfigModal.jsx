import React, { useState } from 'react';
import eventService from '../../services/eventService.js';
import PaymentMethodsConfigFields from './PaymentMethodsConfigFields.jsx';
import {
  DEFAULT_PAYMENT_METHODS,
  getAllowedPaymentMethods,
} from '../../utils/paymentOptions.js';

export default function EventPaymentConfigModal({ event, isAdmin = false, onClose, onSaved }) {
  const initialPrice = Number(event?.ticketPrice ?? event?.fee ?? 0) || 0;
  const initialMethods =
    initialPrice > 0 ? getAllowedPaymentMethods(event) : [...DEFAULT_PAYMENT_METHODS];

  const [ticketPrice, setTicketPrice] = useState(initialPrice);
  const [paymentMethods, setPaymentMethods] = useState(initialMethods);
  const [bkashNumber, setBkashNumber] = useState(event?.bkashNumber || '');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [methodsError, setMethodsError] = useState(null);
  const [bkashError, setBkashError] = useState(null);

  const handleSave = async (e) => {
    e.preventDefault();
    setErrorMsg(null);
    setMethodsError(null);
    setBkashError(null);

    if (ticketPrice === '' || Number(ticketPrice) < 0) {
      setErrorMsg('Ticket price cannot be negative.');
      return;
    }

    const numericPrice = Number(ticketPrice) || 0;
    const isPaid = numericPrice > 0;

    if (isPaid && paymentMethods.length === 0) {
      setMethodsError(
        'Please select at least one accepted payment method for paid events.'
      );
      return;
    }

    const cleanedPhoneDigits = bkashNumber.trim().replace(/[^0-9]/g, '');
    if (isPaid && paymentMethods.includes('bkash') && cleanedPhoneDigits.length < 11) {
      setBkashError(
        'Please enter a valid bKash merchant or personal number (at least 11 digits, e.g. 01712345678) for Manual TrxID.'
      );
      return;
    }

    try {
      setSaving(true);
      const allowsBkashAccount =
        paymentMethods.includes('bkash') || paymentMethods.includes('bkash_gateway');
      const payload = {
        ticketPrice: numericPrice,
        fee: numericPrice,
        paymentMethods: isPaid ? paymentMethods : [],
        bkashNumber:
          isPaid && allowsBkashAccount && bkashNumber.trim()
            ? bkashNumber.trim()
            : null,
      };

      const updated = await eventService.updateEvent(event.id, payload);
      if (onSaved) onSaved(updated);
      if (onClose) onClose();
    } catch (err) {
      setErrorMsg(
        err.response?.data?.error?.message ||
          err.response?.data?.message ||
          err.message ||
          'Failed to update event payment settings.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#14213D] to-[#1e3158] text-white flex items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-[#FCA311] text-[#14213D] mb-1">
              {isAdmin ? '🛡️ Admin Payment Control' : '🏛️ Organizer Payment Settings'}
            </span>
            <h3 className="text-base sm:text-lg font-extrabold truncate max-w-md">
              Configure Payment Options
            </h3>
            <p className="text-xs text-slate-300 truncate max-w-md">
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

        <form onSubmit={handleSave} className="p-6 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
              ⚠️ {errorMsg}
            </div>
          )}

          {!isAdmin && event?.status === 'approved' && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-medium">
              Note: Modifying accepted payment options or bKash account keeps this event live. Changing the Ticket Fee reverts approved events to Pending Admin Review.
            </div>
          )}

          <PaymentMethodsConfigFields
            ticketPrice={ticketPrice}
            onTicketPriceChange={(val) => {
              setTicketPrice(val);
              setErrorMsg(null);
            }}
            allowPriceEdit={true}
            paymentMethods={paymentMethods}
            onChangePaymentMethods={(methods) => {
              setPaymentMethods(methods);
              setMethodsError(null);
            }}
            bkashNumber={bkashNumber}
            onChangeBkashNumber={(val) => {
              setBkashNumber(val);
              setBkashError(null);
            }}
            error={methodsError}
            bkashNumberError={bkashError}
          />

          <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-[#FCA311] hover:bg-[#e5920d] text-[#14213D] rounded-xl text-xs font-black shadow-md shadow-[#FCA311]/20 transition cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving Payment Options...' : 'Save Payment Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
