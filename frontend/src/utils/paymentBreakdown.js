import { localDateStr } from './formatters.js';

// Monthly payment-type breakdown shared by the create-booking page, Bookings, Bills, Expenses, and GuestIDs.

export const BREAKDOWN_COLORS = {
  'UPI (owner upi)': '#2563eb',
  'Cash': '#10b981',
  'Pre paid': '#f59e0b',
  'Partially paid': '#8b5cf6',
  'Unpaid': '#ef4444',
  'Other UPI': '#64748b'
};

const KNOWN_OPTIONS = Object.keys(BREAKDOWN_COLORS);

const OPTION_ALIASES = {
  'upi (owner upi)': 'UPI (owner upi)',
  'owner upi': 'UPI (owner upi)',
  'other upi': 'Other UPI',
  'upi': 'Other UPI',
  'cash': 'Cash',
  'pre paid': 'Pre paid',
  'prepaid': 'Pre paid',
  'online pre-paid': 'Pre paid',
  'fully paid': 'Pre paid',
  'partially paid': 'Partially paid',
  'unpaid': 'Unpaid',
  'pending': 'Unpaid'
};

// Payment type of a booking. Uses the saved option; older/edited bookings normalize cleanly.
export const classifyPayment = (b) => {
  const total = parseFloat(b.totalAmount) || 0;
  const paid = parseFloat(b.amountPaid) || 0;
  if (total > 0 && paid > 0 && paid < total) return 'Partially paid';
  if (b.paidVia === 'Pending' || (total > 0 && paid === 0 && !b.isPrepaid)) return 'Unpaid';

  if (b.paymentOption) {
    const rawOpt = String(b.paymentOption).trim();
    if (KNOWN_OPTIONS.includes(rawOpt)) {
      if (rawOpt === 'Pre paid' && b.paidVia === 'Cash') return 'Cash';
      return rawOpt;
    }
    const alias = OPTION_ALIASES[rawOpt.toLowerCase()];
    if (alias) {
      if (alias === 'Pre paid' && b.paidVia === 'Cash') return 'Cash';
      if (alias === 'Pre paid' && b.paidVia === 'UPI (Owner UPI)') return 'UPI (owner upi)';
      if (alias === 'Pre paid' && b.paidVia === 'Other UPI') return 'Other UPI';
      return alias;
    }
  }

  if (b.paidVia === 'Cash') return 'Cash';
  if (b.paidVia === 'UPI (Owner UPI)') return 'UPI (owner upi)';
  if (b.paidVia === 'Other UPI' || String(b.paidVia || '').toLowerCase().includes('upi')) return 'Other UPI';
  return 'Pre paid';
};

// Share of this month's active stays (by local YYYY-MM check-in date, excluding Draft/Cancelled/Archived/Hidden)
export const computeMonthBreakdown = (bookings) => {
  const currentMonthPrefix = localDateStr().slice(0, 7); // YYYY-MM in local timezone
  const monthBookings = (bookings || []).filter((b) => {
    if (!b || !b.checkIn || b.isHidden || b.isConfidential) return false;
    if (['Draft', 'Cancelled', 'Archived'].includes(b.status)) return false;
    return String(b.checkIn).slice(0, 7) === currentMonthPrefix;
  });

  const totalCount = monthBookings.length;
  const counts = Object.fromEntries(KNOWN_OPTIONS.map((k) => [k, 0]));
  monthBookings.forEach((b) => { counts[classifyPayment(b)]++; });

  if (totalCount === 0) {
    return KNOWN_OPTIONS.map((key) => ({
      key,
      label: key === 'UPI (owner upi)' ? 'Owner UPI' : key,
      count: 0,
      pct: 0
    }));
  }

  // Largest Remainder Method so percentages strictly sum to 100%
  const rawShares = KNOWN_OPTIONS.map((key) => {
    const exact = (counts[key] / totalCount) * 100;
    const floored = Math.floor(exact);
    return { key, count: counts[key], floored, remainder: exact - floored };
  });

  let deficit = 100 - rawShares.reduce((acc, s) => acc + s.floored, 0);
  const byRemainder = [...rawShares].sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < deficit && i < byRemainder.length; i++) {
    byRemainder[i].floored += 1;
  }

  const pctMap = Object.fromEntries(rawShares.map((s) => [s.key, s.floored]));
  return KNOWN_OPTIONS.map((key) => ({
    key,
    label: key === 'UPI (owner upi)' ? 'Owner UPI' : key,
    count: counts[key],
    pct: pctMap[key]
  }));
};
