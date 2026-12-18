export const DEFAULT_GUEST_COMMISSION = 324;
export const DEFAULT_PG_COMMISSION = 150;

export const isWalkInBooking = (booking) => {
  const bt = String(booking?.bookingType || '').trim().toLowerCase();
  return bt === 'walk-in' || bt === 'walk in' || bt === 'walkin' || bt.includes('walk-in') || bt.includes('walk in');
};

export const countDaysInclusive = (fromStr, toStr) => {
  if (!fromStr || !toStr) return 1;
  const start = new Date(`${String(fromStr).slice(0, 10)}T00:00:00`);
  const end = new Date(`${String(toStr).slice(0, 10)}T00:00:00`);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return 1;
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1);
};

export const computeFinancialBreakdown = ({
  bookings = [],
  expenses = [],
  roomsDetails = [],
  commissionSettings = null,
  daysCount = 1
}) => {
  const guestRate = Number(commissionSettings?.guestCommission ?? DEFAULT_GUEST_COMMISSION);
  const pgRate = Number(commissionSettings?.pgCommission ?? DEFAULT_PG_COMMISSION);

  const validBookings = (bookings || []).filter(
    (b) => !b.isHidden && !['Draft', 'Cancelled'].includes(b.status)
  );

  const grossIncome = validBookings.reduce((sum, b) => sum + (parseFloat(b.amountPaid) || 0), 0);
  const onlineBookingsCount = validBookings.filter((b) => !isWalkInBooking(b)).length;
  const walkInBookingsCount = validBookings.length - onlineBookingsCount;

  const guestCommission = onlineBookingsCount * (Number.isFinite(guestRate) ? guestRate : DEFAULT_GUEST_COMMISSION);
  const pgRoomsCount = (roomsDetails || []).filter((r) => Boolean(r.isStaffRoom)).length;
  const effectiveDays = Math.max(1, Number(daysCount) || 1);
  const pgCommission = pgRoomsCount * (Number.isFinite(pgRate) ? pgRate : DEFAULT_PG_COMMISSION) * effectiveDays;

  const totalCommission = guestCommission + pgCommission;
  const netAfterCommission = grossIncome - totalCommission;
  const totalExpenses = (expenses || []).reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);
  const netProfit = netAfterCommission - totalExpenses;

  return {
    guestRate,
    pgRate,
    grossIncome,
    onlineBookingsCount,
    walkInBookingsCount,
    pgRoomsCount,
    guestCommission,
    pgCommission,
    totalCommission,
    netAfterCommission,
    totalExpenses,
    netProfit
  };
};

export const formatGuestPgSplit = (guestCount, pgCount) => {
  const g = Number(guestCount) || 0;
  const p = Number(pgCount) || 0;
  return {
    shortLabel: p > 0 ? `${g} + ${p}` : `${g}`,
    detailLabel: `${g} Guest + ${p} PG/Staff`
  };
};
