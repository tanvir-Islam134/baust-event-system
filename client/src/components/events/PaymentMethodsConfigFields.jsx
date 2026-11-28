import React from 'react';
import {
  PAYMENT_METHOD_OPTIONS,
  DEFAULT_PAYMENT_METHODS,
} from '../../utils/paymentOptions.js';

export default function PaymentMethodsConfigFields({
  ticketPrice = 0,
  onTicketPriceChange = null,
  allowPriceEdit = false,
  paymentMethods = DEFAULT_PAYMENT_METHODS,
  onChangePaymentMethods,
  bkashNumber = '',
  onChangeBkashNumber,
  error = null,
  bkashNumberError = null,
}) {
  const numericPrice = Number(ticketPrice) || 0;
  const isPaid = numericPrice > 0;
  const selectedList = Array.isArray(paymentMethods) ? paymentMethods : [];
  const showsBkashAccount =
    selectedList.includes('bkash') || selectedList.includes('bkash_gateway');
  const requiresBkashNumber = selectedList.includes('bkash');

  const handleToggle = (methodId) => {
    const exists = selectedList.includes(methodId);
    const updated = exists
      ? selectedList.filter((m) => m !== methodId)
      : [...selectedList, methodId];
    onChangePaymentMethods(updated);
  };

  return (
    <div className="space-y-4">
      {allowPriceEdit && onTicketPriceChange && (
        <div>
          <div className="flex items-center justify-between mb-1">
            <label
              htmlFor="paymentModalTicketPrice"
              className="block text-xs font-bold text-slate-700"
            >
              Ticket Price (BDT ৳)
            </label>
            <button
              type="button"
              onClick={() => onTicketPriceChange(0)}
              className="text-[11px] font-bold text-[#14213D] hover:text-[#FCA311] underline cursor-pointer"
            >
              Set Free (৳0)
            </button>
          </div>
          <div className="relative">
            <span className="absolute left-3 top-2.5 text-xs text-slate-400 font-bold">
              ৳
            </span>
            <input
              id="paymentModalTicketPrice"
              type="number"
              min="0"
              step="10"
              value={ticketPrice}
              onChange={(e) =>
                onTicketPriceChange(e.target.value === '' ? '' : Number(e.target.value))
              }
              className="w-full pl-7 pr-3.5 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#FCA311]/25 focus:border-[#FCA311]"
            />
          </div>
        </div>
      )}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Accepted Payment Methods & Account Details
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Select which payment methods students can use during event registration.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            {onTicketPriceChange && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => onTicketPriceChange(0)}
                  className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                    !isPaid
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Free (৳0)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!isPaid) onTicketPriceChange(100);
                  }}
                  className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                    isPaid
                      ? 'bg-[#14213D] text-[#FCA311] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Paid Ticket
                </button>
              </div>
            )}

            {isPaid && (
              <>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                  {selectedList.length} of {PAYMENT_METHOD_OPTIONS.length} enabled
                </span>
                <button
                  type="button"
                  onClick={() => onChangePaymentMethods([...DEFAULT_PAYMENT_METHODS])}
                  className="text-[#14213D] hover:text-[#FCA311] underline cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => onChangePaymentMethods([])}
                  className="text-slate-500 hover:text-rose-600 underline cursor-pointer"
                >
                  Clear
                </button>
              </>
            )}
          </div>
        </div>

        {isPaid ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {PAYMENT_METHOD_OPTIONS.map((opt) => {
                const isSelected = selectedList.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleToggle(opt.id)}
                    aria-pressed={isSelected}
                    className={`text-left flex flex-col justify-between p-3.5 rounded-xl border transition cursor-pointer select-none ${
                      isSelected
                        ? opt.activeCardClass
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600 opacity-85'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs flex items-center gap-1.5 ${opt.titleClass}`}>
                          <span>{opt.icon}</span>
                          <span>{opt.label}</span>
                        </span>
                        <span
                          className={`w-5 h-5 rounded-md flex items-center justify-center text-[11px] font-black border transition ${
                            isSelected
                              ? 'bg-[#14213D] text-[#FCA311] border-[#14213D]'
                              : 'bg-white text-transparent border-slate-300'
                          }`}
                        >
                          ✓
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1.5 leading-snug">
                        {opt.description}
                      </p>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between">
                      <span
                        className={`text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-full ${opt.badgeClass}`}
                      >
                        {opt.badge}
                      </span>
                      <span className="text-[10px] font-bold text-slate-500">
                        {isSelected ? 'Enabled' : 'Disabled'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {error && <p className="text-xs text-rose-600 font-semibold">{error}</p>}

            {showsBkashAccount && (
              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1.5">
                <label
                  htmlFor="eventBkashAccountNumber"
                  className="block text-xs font-bold text-slate-800"
                >
                  bKash Merchant / Personal Number{' '}
                  {requiresBkashNumber ? (
                    <span className="text-rose-600">*</span>
                  ) : (
                    <span className="text-slate-500 font-normal">(Optional)</span>
                  )}
                </label>
                <input
                  id="eventBkashAccountNumber"
                  name="bkashNumber"
                  type="text"
                  value={bkashNumber}
                  onChange={(e) => onChangeBkashNumber(e.target.value)}
                  placeholder="e.g. 01712345678 (Club bKash merchant or personal number)"
                  className={`w-full px-3 py-2 rounded-lg border bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 ${
                    bkashNumberError
                      ? 'border-rose-400 focus:ring-rose-500/20'
                      : 'border-amber-300 focus:ring-[#FCA311]/30 focus:border-[#FCA311]'
                  }`}
                />
                {bkashNumberError ? (
                  <p className="text-xs text-rose-600 font-semibold">{bkashNumberError}</p>
                ) : (
                  <p className="text-[11px] text-slate-600">
                    {requiresBkashNumber
                      ? 'Students paying via Manual TrxID will send money to this number.'
                      : 'Optional reference number displayed for club bKash transactions.'}
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <span>🎟️</span>
              <span>
                This event is set as <strong>Free (৳0)</strong>. Enter a Ticket Price above{' '}
                <strong>৳0</strong> or switch to Paid Ticket to configure bKash Online, Manual TrxID, or Cash in Gate.
              </span>
            </div>
            {onTicketPriceChange && (
              <button
                type="button"
                onClick={() => onTicketPriceChange(100)}
                className="px-3 py-1.5 bg-[#FCA311] hover:bg-[#e5920d] text-[#14213D] rounded-lg text-[11px] font-black transition cursor-pointer whitespace-nowrap self-start sm:self-auto"
              >
                Configure Paid Payment Options &rarr;
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
