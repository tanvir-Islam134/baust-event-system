export const DEFAULT_PAYMENT_METHODS = ['bkash_gateway', 'bkash', 'cash'];

export const PAYMENT_METHOD_OPTIONS = [
  {
    id: 'bkash_gateway',
    label: 'bKash Online',
    shortLabel: 'bKash Online',
    badge: 'Instant',
    description: 'Auto-approved QR pass via bKash Checkout window',
    icon: '📱',
    activeCardClass: 'border-[#E2136E] bg-pink-50/80 text-pink-900 shadow-sm ring-2 ring-[#E2136E]',
    titleClass: 'text-[#E2136E] font-black',
    badgeClass: 'bg-[#E2136E] text-white',
    pillClass: 'bg-pink-50 text-[#E2136E] border-pink-200',
  },
  {
    id: 'bkash',
    label: 'Manual TrxID',
    shortLabel: 'Manual TrxID',
    badge: 'Verify',
    description: 'Send fee & enter transaction ID for organizer approval',
    icon: '📝',
    activeCardClass: 'border-pink-500 bg-pink-50/50 text-pink-900 shadow-sm ring-1 ring-pink-500',
    titleClass: 'text-slate-900 font-bold',
    badgeClass: 'bg-amber-100 text-amber-800 border border-amber-200',
    pillClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  {
    id: 'cash',
    label: 'Cash in Gate',
    shortLabel: 'Cash in Gate',
    badge: 'On Arrival',
    description: 'Pay in cash physically upon event arrival',
    icon: '💵',
    activeCardClass: 'border-[#14213D] bg-slate-100 text-[#14213D] shadow-sm ring-1 ring-[#14213D]',
    titleClass: 'text-[#14213D] font-bold',
    badgeClass: 'bg-[#14213D] text-[#FCA311]',
    pillClass: 'bg-slate-100 text-[#14213D] border-slate-200',
  },
];

export const getAllowedPaymentMethods = (event) => {
  if (Array.isArray(event?.paymentMethods) && event.paymentMethods.length > 0) {
    const validIds = PAYMENT_METHOD_OPTIONS.map((opt) => opt.id);
    const filtered = event.paymentMethods.filter((id) => validIds.includes(id));
    if (filtered.length > 0) return filtered;
  }
  return [...DEFAULT_PAYMENT_METHODS];
};

export const getAllowedPaymentOptionDetails = (event) => {
  const allowedIds = getAllowedPaymentMethods(event);
  return PAYMENT_METHOD_OPTIONS.filter((opt) => allowedIds.includes(opt.id));
};
