import React, { useState, useMemo, useEffect } from 'react';
import { useHotel } from '../context/HotelContext';
import { computeMonthBreakdown } from '../utils/paymentBreakdown';
import { PaymentBreakdownBar } from './PaymentBreakdownBar';
import { MyPropertiesStrip } from './MyPropertiesStrip';
import { localDateStr, formatCurrency, formatDate, exportToCSV } from '../utils/formatters';
import { computeFinancialBreakdown, formatGuestPgSplit } from '../utils/commission';
import { api } from '../services/api';
import { showWarning } from '../utils/toast';
import { backdropCloseProps } from '../utils/modalBackdrop';
import {
  PlusCircle,
  ShieldCheck,
  TrendingUp,
  Building2,
  CreditCard,
  Users,
  ChevronRight,
  BedDouble,
  CheckCircle2,
  Calendar,
  Clock,
  Edit2,
  X,
  Lock,
  UserCheck,
  Footprints,
  AlertTriangle,
  Key,
  DoorOpen,
  Download,
  Search,
  FileText,
  DollarSign,
  Receipt
} from 'lucide-react';
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const Overview = () => {
  const {
    currentUser,
    isRegisterOpen,
    bookings,
    expenses,
    commissionSettings,
    roomsList,
    roomsDetails,
    editCustomRoom,
    setActiveTab,
    isSuperAdmin,
    isAdmin,
    isManager,
    openNewBookingModal,
    propertiesList = [],
    activePropertyId,
    switchProperty,
    navigateToCreateBooking
  } = useHotel();

  // Multi-Property Dashboard Tabs State (Requirement 4 & 19)
  const [selectedPropertyTab, setSelectedPropertyTab] = useState(
    (isSuperAdmin || isAdmin) ? 'all' : (activePropertyId || '')
  );
  const [adminSummary, setAdminSummary] = useState(null);
  const [consolidatedLogs, setConsolidatedLogs] = useState([]);
  const [consolidatedLoading, setConsolidatedLoading] = useState(false);
  const [consolidatedSearch, setConsolidatedSearch] = useState('');
  const [consolidatedType, setConsolidatedType] = useState('all');
  const [allPropBookings, setAllPropBookings] = useState([]);

  useEffect(() => {
    if (selectedPropertyTab !== 'all' && activePropertyId && selectedPropertyTab !== activePropertyId) {
      setSelectedPropertyTab(activePropertyId);
    }
  }, [activePropertyId, selectedPropertyTab]);

  useEffect(() => {
    if ((isSuperAdmin || isAdmin) && selectedPropertyTab === 'all') {
      let cancelled = false;
      setConsolidatedLoading(true);
      Promise.all([
        api.getAdminPropertiesSummary().catch(() => null),
        api.getConsolidatedFinancialLogs().catch(() => null)
      ]).then(([summaryData, logsData]) => {
        if (cancelled) return;
        if (summaryData) setAdminSummary(summaryData);
        if (logsData) {
          if (Array.isArray(logsData.logs)) {
            setConsolidatedLogs(logsData.logs);
          } else {
            const billRows = (logsData.bills || []).map((b) => ({
              keyId: `bill-${b.id}`,
              id: b.id,
              property_code: b.propertyCode || 'PR',
              property_name: b.propertyName || 'Property',
              date: b.date,
              type: 'Folio Statement',
              description: `Bill ${b.billNumber || b.id}: ${b.guestName || 'Guest'}${b.roomNo ? ` (Room ${b.roomNo})` : ''}`,
              payment_channel: 'Receipt Issued',
              amount: parseFloat(b.amount) || 0,
            }));
            const expenseRows = (logsData.expenses || []).map((e) => ({
              keyId: `exp-${e.id}`,
              id: e.id,
              property_code: e.propertyCode || 'PR',
              property_name: e.propertyName || 'Property',
              date: e.date,
              type: 'Petty Expense',
              description: `[${e.category || 'Expense'}] ${e.description || 'Operational Expense'}`,
              payment_channel: 'Cash Outflow',
              amount: parseFloat(e.amount) || 0,
            }));
            const bookingRows = (logsData.bookingPayments || []).map((bk) => ({
              keyId: `bk-${bk.id}`,
              id: bk.id,
              property_code: bk.propertyCode || 'PR',
              property_name: bk.propertyName || 'Property',
              date: bk.date,
              type: 'Stay Revenue',
              description: `Guest Stay: ${bk.guestName || 'Guest'}${bk.roomNo ? ` (Room ${bk.roomNo})` : ''} • #${bk.manualId || bk.id}`,
              payment_channel: bk.paidVia || 'Cash',
              amount: parseFloat(bk.amountPaid) || 0,
            }));
            const merged = [...bookingRows, ...expenseRows, ...billRows].sort((a, b) =>
              String(b.date || '').slice(0, 10).localeCompare(String(a.date || '').slice(0, 10))
            );
            setConsolidatedLogs(merged);
          }
        }
        setConsolidatedLoading(false);
      });
      return () => { cancelled = true; };
    }
  }, [selectedPropertyTab, isSuperAdmin, isAdmin, bookings]);

  // All-properties bookings feed the overall payment breakdown on this page
  useEffect(() => {
    if (!(isSuperAdmin || isAdmin) || selectedPropertyTab !== 'all') return;
    let cancelled = false;
    api.getAllPropertyBookings()
      .then((data) => { if (!cancelled) setAllPropBookings(Array.isArray(data) ? data : []); })
      .catch(() => { if (!cancelled) setAllPropBookings([]); });
    return () => { cancelled = true; };
  }, [selectedPropertyTab, isSuperAdmin, isAdmin, bookings]);

  const summaryProps = useMemo(() => {
    if (Array.isArray(adminSummary)) return adminSummary;
    if (adminSummary?.properties) return adminSummary.properties;
    return propertiesList || [];
  }, [adminSummary, propertiesList]);

  const summaryTotals = useMemo(() => {
    if (adminSummary?.totals) return adminSummary.totals;
    const total_props = summaryProps.length;
    const total_rooms = summaryProps.reduce((acc, p) => acc + (p.totalRooms || p.total_rooms || 0), 0);
    const total_pg_rooms = summaryProps.reduce((acc, p) => acc + (p.pgRoomsCount || 0), 0);
    const occupied_rooms = summaryProps.reduce((acc, p) => acc + (p.occupiedRooms || p.occupied_rooms || 0), 0);
    const total_revenue = summaryProps.reduce((acc, p) => acc + (p.revenue || p.monthlyIncome || p.todayIncome || 0), 0);
    const total_commission = summaryProps.reduce((acc, p) => acc + (p.monthlyCommission || 0), 0);
    const net_after_commission = total_revenue - total_commission;
    const total_expenses = summaryProps.reduce((acc, p) => acc + (p.expenses || p.monthlyExpense || p.todayExpense || 0), 0);
    const occupancy_rate = total_rooms > 0 ? Math.round((occupied_rooms / total_rooms) * 100) : 0;
    return {
      total_properties: total_props,
      total_rooms,
      total_pg_rooms,
      occupied_rooms,
      occupancy_rate,
      total_revenue,
      total_commission,
      net_after_commission,
      total_expenses,
      net_revenue: net_after_commission - total_expenses
    };
  }, [adminSummary, summaryProps]);

  // State for room editing modal (Super Admin & Admin only)
  const [editingRoom, setEditingRoom] = useState(null);
  const [newRoomNumber, setNewRoomNumber] = useState('');
  const [isStaffRoom, setIsStaffRoom] = useState(false);
  const [roomType, setRoomType] = useState('Standard');
  const [editError, setEditError] = useState('');
  const [editLoading, setEditLoading] = useState(false);

  // Helper for guest initials
  const getInitials = (name) => {
    if (!name) return 'VIP';
    const parts = name.trim().split(' ');
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.substring(0, 2).toUpperCase();
  };

  // Date constants for daily & monthly stay calculations
  const today = new Date();
  const todayStr = localDateStr(today); // YYYY-MM-DD
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = localDateStr(tomorrow); // YYYY-MM-DD

  // Format today's date for display
  const formattedToday = `${DAY_NAMES[today.getDay()]}, ${today.getDate()} ${MONTH_NAMES[today.getMonth()]} ${today.getFullYear()}`;

  // Dynamic Greeting based on time of day
  const currentHour = today.getHours();
  let greetingPeriod = 'Morning';
  let greetingIcon = '☀️';
  if (currentHour >= 12 && currentHour < 17) {
    greetingPeriod = 'Afternoon';
    greetingIcon = '🌤️';
  } else if (currentHour >= 17) {
    greetingPeriod = 'Evening';
    greetingIcon = '🌙';
  }
  const userDisplayName = currentUser?.name || 'User';

  // --- ROOM & INVENTORY CALCULATIONS ---
  const roomDetailsMap = useMemo(() => {
    const map = {};
    (roomsDetails || []).forEach(rd => {
      map[rd.roomNumber] = rd;
    });
    return map;
  }, [roomsDetails]);

  // Drafts, Cancelled, and soft-hidden bookings must not count toward active stays, arrivals, or occupancy
  const liveBookings = useMemo(
    () => bookings.filter(b => !b.isHidden && !['Draft', 'Cancelled'].includes(b.status)),
    [bookings]
  );

  // Active operational stays (excludes Archived no-shows as well)
  const operationalBookings = useMemo(
    () => liveBookings.filter(b => b.status !== 'Archived'),
    [liveBookings]
  );

  // Active in-house bookings
  const inHouseBookings = useMemo(() => {
    return operationalBookings.filter(b => b.status === 'In-House' || b.status === 'Checked-In');
  }, [operationalBookings]);

  // Map each room to its active booking
  const roomBookingMap = useMemo(() => {
    const map = {};
    inHouseBookings.forEach(b => {
      if (b.room) map[b.room] = b;
    });
    return map;
  }, [inHouseBookings]);

  const inHouseRoomsSet = useMemo(() => {
    const validSellableRooms = new Set(roomsList.filter(r => !roomDetailsMap[r]?.isStaffRoom));
    return new Set(inHouseBookings.map(b => b.room).filter(r => r && validSellableRooms.has(r)));
  }, [inHouseBookings, roomsList, roomDetailsMap]);

  // Staff rooms (excluded from sellable inventory)
  const staffRoomsCount = useMemo(() => {
    return roomsList.filter(r => roomDetailsMap[r]?.isStaffRoom).length;
  }, [roomsList, roomDetailsMap]);

  const totalRoomsCount = roomsList.length;
  const sellableInventory = Math.max(0, totalRoomsCount - staffRoomsCount);
  const inHouseRoomsCount = inHouseRoomsSet.size;
  const availableRoomsCount = Math.max(0, sellableInventory - inHouseRoomsCount);
  const inHouseSplit = formatGuestPgSplit(inHouseRoomsCount, staffRoomsCount);

  // Daily & Monthly 3-stage Financial Breakdown (Gross -> After OYO Commission -> Net Profit after Expenses)
  const todayFinancials = useMemo(() => {
    const todaysBookings = bookings.filter((b) => String(b.checkIn || '').slice(0, 10) === todayStr);
    const todaysExpenses = (expenses || []).filter((e) => String(e.date || '').slice(0, 10) === todayStr);
    return computeFinancialBreakdown({
      bookings: todaysBookings,
      expenses: todaysExpenses,
      roomsDetails,
      commissionSettings,
      daysCount: 1
    });
  }, [bookings, expenses, roomsDetails, commissionSettings, todayStr]);

  const monthFinancials = useMemo(() => {
    const monthPrefix = todayStr.slice(0, 7);
    const monthBookings = bookings.filter((b) => String(b.checkIn || '').slice(0, 7) === monthPrefix);
    const monthExpenses = (expenses || []).filter((e) => String(e.date || '').slice(0, 7) === monthPrefix);
    const daysElapsed = Math.max(1, today.getDate());
    return computeFinancialBreakdown({
      bookings: monthBookings,
      expenses: monthExpenses,
      roomsDetails,
      commissionSettings,
      daysCount: daysElapsed
    });
  }, [bookings, expenses, roomsDetails, commissionSettings, todayStr, today]);

  // Fully Paid / Pre-paid rooms
  const fullyPaidPrepaidRoomsCount = useMemo(() => {
    return operationalBookings.filter(b => {
      const isOnlinePrepaid = b.isPrepaid || b.bookingType === 'Online Pre-paid';
      const isPaidCashOrUPI = b.amountPaid > 0 && b.paidVia && b.paidVia !== 'Pending';
      return (isOnlinePrepaid || isPaidCashOrUPI) && (b.status === 'In-House' || b.status === 'Checked-In' || b.status === 'Upcoming');
    }).length;
  }, [operationalBookings]);

  // Confirmed upcoming
  const confirmedUpcomingCount = useMemo(() => {
    return operationalBookings.filter(b => {
      return b.status === 'Upcoming' && (b.isPrepaid || b.bookingType === 'Online Pre-paid' || b.amountPaid > 0);
    }).length;
  }, [operationalBookings]);

  // Continue guest for tomorrow
  const continueGuestTomorrowCount = useMemo(() => {
    return inHouseBookings.filter(b => {
      const outDay = String(b.checkOut || '').slice(0, 10);
      return outDay && outDay > tomorrowStr;
    }).length;
  }, [inHouseBookings, tomorrowStr]);

  // Total walk-in rooms
  const totalWalkinRoomsCount = useMemo(() => {
    return operationalBookings.filter(b => {
      return b.bookingType === 'Walk-in' || (!b.bookingType && b.paidVia === 'Cash');
    }).length;
  }, [operationalBookings]);

  // Today's Overview specific counts
  const checkInsTodayCount = useMemo(() => {
    return operationalBookings.filter(b => String(b.checkIn || '').slice(0, 10) === todayStr).length;
  }, [operationalBookings, todayStr]);

  const checkOutsTodayCount = useMemo(() => {
    return operationalBookings.filter(b => String(b.checkOut || '').slice(0, 10) === todayStr).length;
  }, [operationalBookings, todayStr]);

  const overdueCheckOutsCount = useMemo(() => {
    return inHouseBookings.filter(b => {
      const outDay = String(b.checkOut || '').slice(0, 10);
      return outDay && outDay < todayStr;
    }).length;
  }, [inHouseBookings, todayStr]);

  // --- 7-DAY OCCUPANCY TREND DATA ---
  const occupancy7Days = useMemo(() => {
    const list = [];
    const totalCap = sellableInventory || 1;
    const baseDate = new Date(todayStr + 'T00:00:00');
    for (let i = 6; i >= 0; i--) {
      const d = new Date(baseDate);
      d.setDate(d.getDate() - i);
      const dStr = localDateStr(d);
      const label = `${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`;

      const occ = operationalBookings.filter(b => {
        const inD = String(b.checkIn || '').slice(0, 10);
        const outD = String(b.checkOut || '').slice(0, 10);
        if (!inD || !outD) return false;
        return dStr >= inD && (dStr < outD || (inD === outD && dStr === inD));
      }).length;

      const boundedOcc = Math.min(occ, totalCap);
      const avail = Math.max(0, totalCap - boundedOcc);
      const rate = Math.round((boundedOcc / totalCap) * 100);

      list.push({
        dateStr: dStr,
        label,
        occupied: boundedOcc,
        available: avail,
        total: totalCap,
        rate
      });
    }
    return list;
  }, [operationalBookings, sellableInventory, todayStr]);

  // Donut percentages
  const availablePct = Math.round((availableRoomsCount / Math.max(1, totalRoomsCount)) * 100);
  const occupiedPct = Math.round((inHouseRoomsCount / Math.max(1, totalRoomsCount)) * 100);
  const staffPct = Math.round((staffRoomsCount / Math.max(1, totalRoomsCount)) * 100);

  // SVG Donut calculation (circumference for radius 44 = 276.46)
  const C = 276.46;
  const availDash = (availablePct / 100) * C;
  const occDash = (occupiedPct / 100) * C;
  const staffDash = (staffPct / 100) * C;

  // --- FLOOR-WISE ROOM GROUPING ---
  const floorGroups = useMemo(() => {
    const groups = {};
    roomsList.forEach(roomNum => {
      const digits = roomNum.match(/\d+/);
      let floorKey = '1st Floor';
      if (digits) {
        const firstDigit = digits[0].length >= 3 ? digits[0][0] : '1';
        if (firstDigit === '1') floorKey = '1st Floor';
        else if (firstDigit === '2') floorKey = '2nd Floor';
        else if (firstDigit === '3') floorKey = '3rd Floor';
        else if (firstDigit === '4') floorKey = '4th Floor';
        else if (firstDigit === '5') floorKey = '5th Floor';
        else floorKey = `${firstDigit}th Floor`;
      }
      if (!groups[floorKey]) groups[floorKey] = [];
      groups[floorKey].push(roomNum);
    });

    Object.keys(groups).forEach(k => {
      groups[k].sort((a, b) => {
        const nA = parseInt(a.replace(/\D/g, ''), 10) || 0;
        const nB = parseInt(b.replace(/\D/g, ''), 10) || 0;
        return nA - nB;
      });
    });

    return groups;
  }, [roomsList]);

  // --- RECENT GUEST STAYS ---
  const recentStays = useMemo(() => {
    return [...liveBookings]
      .sort((a, b) => new Date(b.createdAt || b.checkIn || 0) - new Date(a.createdAt || a.checkIn || 0))
      .slice(0, 5);
  }, [liveBookings]);

  // Open Edit Room Modal
  const handleOpenEditRoom = (roomNum) => {
    if (isManager) return; // View-only for managers
    if (!isRegisterOpen) {
      showWarning('Shift Register Closed', 'Please open shift register to edit room inventory.');
      return;
    }
    const rd = roomDetailsMap[roomNum];
    setEditingRoom(roomNum);
    setNewRoomNumber(roomNum);
    setIsStaffRoom(Boolean(rd?.isStaffRoom));
    setRoomType(rd?.roomType || 'Standard Room');
    setEditError('');
  };

  const handleSaveRoomEdit = async (e) => {
    e.preventDefault();
    if (!newRoomNumber.trim()) {
      setEditError('Room number is required.');
      return;
    }
    setEditLoading(true);
    setEditError('');
    try {
      const res = await editCustomRoom(editingRoom, newRoomNumber.trim(), isStaffRoom, roomType);
      if (res.success) {
        setEditingRoom(null);
      } else {
        setEditError(res.message || 'Failed to update room.');
      }
    } catch (err) {
      setEditError(err.message || 'Unexpected error while updating room.');
    } finally {
      setEditLoading(false);
    }
  };

  return (
    <div className="overview-view">
      {/* 1. WELCOME GREETING BANNER (NO BACKGROUND IMAGES) */}
      <div className="welcome-banner">
        <div>
          <div className="welcome-pre">WELCOME BACK,</div>
          <div className="welcome-title">
            Good {greetingPeriod}, {userDisplayName} {greetingIcon}
          </div>
          <div className="welcome-sub">
            Here's what's happening at your property today.
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
          <div className="welcome-quote">
            &ldquo;Great Hospitality Builds Brighter Tomorrows&rdquo;
          </div>
          <button
            className="btn-main"
            onClick={() => navigateToCreateBooking ? navigateToCreateBooking() : openNewBookingModal()}
            title="Register New Stay"
            style={{ padding: '9px 18px', fontSize: '13px', whiteSpace: 'nowrap' }}
          >
            <PlusCircle size={16} /> New Booking
          </button>
        </div>
      </div>

      {/* My Properties cards: pick a property or view all (Requirement 4) */}
      {(isSuperAdmin || isAdmin) && (
        <MyPropertiesStrip
          properties={summaryProps}
          selectedId={selectedPropertyTab}
          isAllSelected={selectedPropertyTab === 'all'}
          onSelect={(id) => {
            setSelectedPropertyTab(id);
            if (activePropertyId !== id && switchProperty) switchProperty(id);
          }}
          onViewAll={() => setSelectedPropertyTab('all')}
        />
      )}

      {/* ALL PROPERTIES CONSOLIDATED DASHBOARD VIEW (Requirements 4 & 19) */}
      {(isSuperAdmin || isAdmin) && selectedPropertyTab === 'all' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>

          {/* Executive Aggregate Metrics Row */}
          <div className="metrics-row-7">
            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Total Properties</span>
                <div className="metric-icon-badge blue"><Building2 size={15} /></div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value">{summaryTotals.total_properties}</span>
                <span className="metric-tag-pill active">Estate</span>
              </div>
              <div className="metric-card-footer"><span>Active hospitality locations</span></div>
            </div>

            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Total Estate Rooms</span>
                <div className="metric-icon-badge emerald"><BedDouble size={15} /></div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value">{summaryTotals.total_rooms}</span>
                <span className="metric-tag-pill neutral">Inventory</span>
              </div>
              <div className="metric-card-footer"><span>Sellable room inventory</span></div>
            </div>

            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Lodged Stays</span>
                <div className="metric-icon-badge amber"><Users size={15} /></div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value" style={{ color: '#d97706' }}>
                  {formatGuestPgSplit(summaryTotals.occupied_rooms, summaryTotals.total_pg_rooms).shortLabel}
                </span>
                <span className="metric-tag-pill active">{summaryTotals.total_pg_rooms > 0 ? 'Guest + PG' : 'In-House'}</span>
              </div>
              <div className="metric-card-footer">
                <span>{formatGuestPgSplit(summaryTotals.occupied_rooms, summaryTotals.total_pg_rooms).detailLabel}</span>
              </div>
            </div>

            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Overall Occupancy</span>
                <div className="metric-icon-badge indigo"><TrendingUp size={15} /></div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value">{summaryTotals.occupancy_rate}%</span>
                <span className="metric-tag-pill active">Portfolio</span>
              </div>
              <div className="metric-card-footer"><span>Combined utilization</span></div>
            </div>

            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Gross Revenue</span>
                <div className="metric-icon-badge teal"><CreditCard size={15} /></div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value" style={{ color: '#047857', fontSize: '20px' }}>
                  {formatCurrency(summaryTotals.total_revenue)}
                </span>
              </div>
              <div className="metric-card-footer">
                <span>After Comm.: {formatCurrency(summaryTotals.net_after_commission)}</span>
              </div>
            </div>

            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Expenses</span>
                <div className="metric-icon-badge rose"><Receipt size={15} /></div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value" style={{ color: '#b91c1c', fontSize: '20px' }}>
                  {formatCurrency(summaryTotals.total_expenses)}
                </span>
              </div>
              <div className="metric-card-footer"><span>Outlays &amp; advances</span></div>
            </div>

            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Net Revenue</span>
                <div className="metric-icon-badge emerald"><DollarSign size={15} /></div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value" style={{ color: '#059669', fontSize: '20px' }}>
                  {formatCurrency(summaryTotals.net_revenue)}
                </span>
              </div>
              <div className="metric-card-footer"><span>After comm. &amp; expenses</span></div>
            </div>
          </div>

          {/* Overall payment breakdown across all properties */}
          <PaymentBreakdownBar items={computeMonthBreakdown(allPropBookings)} />

          {/* Properties Performance Cards Grid (Requirement 4) */}
          <div className="pro-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: 'var(--text-main)' }}>
                  Properties Portfolio &amp; Direct Switcher
                </h3>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                  Quick performance matrix across all managed properties.
                </span>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '16px' }}>
              {summaryProps.map(p => {
                const fid = p.firm_id || p.firmId;
                const matchedProp = propertiesList.find(pr => pr.firmId === fid);
                const mgrLabel = p.manager_name || p.name || matchedProp?.assignedManagerName || matchedProp?.name || 'Front Desk Managed';
                return (
                <div
                  key={fid}
                  style={{
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: 'var(--radius-lg)',
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '12px'
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
                      <div>
                        <span style={{
                          padding: '2px 6px',
                          borderRadius: '4px',
                          fontSize: '11px',
                          fontWeight: 800,
                          background: '#e0e7ff',
                          color: '#3730a3',
                          border: '1px solid #c7d2fe'
                        }}>
                          {p.property_code || p.propertyCode || 'PR'}
                        </span>
                        <h4 style={{ margin: '6px 0 2px 0', fontSize: '16px', fontWeight: 800, color: 'var(--text-main)' }}>
                          {p.firm_name || p.firmName}
                        </h4>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          Manager: {mgrLabel}
                        </div>
                      </div>

                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '18px', fontWeight: 800, color: '#047857', fontFamily: 'var(--font-mono)' }}>
                          {formatCurrency(p.monthlyIncome ?? p.revenue ?? 0)}
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Revenue</div>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', padding: '10px', background: '#ffffff', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Rooms</div>
                        <div style={{ fontSize: '14px', fontWeight: 700 }}>{p.totalRooms ?? p.total_rooms ?? 0}{(p.pgRoomsCount || 0) > 0 ? `+${p.pgRoomsCount}` : ''}</div>
                      </div>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>In-House + PG</div>
                        <div style={{ fontSize: '14px', fontWeight: 700, color: '#d97706' }}>{formatGuestPgSplit(p.occupiedRooms ?? p.occupied_rooms ?? 0, p.pgRoomsCount || 0).shortLabel}</div>
                      </div>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>After Comm.</div>
                        <div style={{ fontSize: '13px', fontWeight: 700, color: '#4f46e5' }}>{formatCurrency(p.monthlyNetAfterCommission ?? p.monthlyIncome ?? 0)}</div>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn-main"
                    onClick={() => {
                      setSelectedPropertyTab(fid);
                      if (switchProperty) switchProperty(fid);
                    }}
                    style={{ padding: '8px 14px', fontSize: '12px', width: '100%', justifyContent: 'center' }}
                  >
                    Manage This Property &rarr;
                  </button>
                </div>
                );
              })}
            </div>
          </div>

          {/* Consolidated Financial Logs Table (Requirement 19) */}
          <div className="pro-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '18px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: 'var(--text-main)' }}>
                  Consolidated Financial Logs (All Properties)
                </h3>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                  Combined financial transactions across stay registrations, front-desk expenses, and billed statements.
                </span>
              </div>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                {/* Search */}
                <div className="input-icon-wrapper" style={{ width: '220px' }}>
                  <Search size={14} className="input-icon" />
                  <input
                    type="text"
                    className="form-input icon-padded"
                    placeholder="Search logs..."
                    value={consolidatedSearch}
                    onChange={(e) => setConsolidatedSearch(e.target.value)}
                    style={{ fontSize: '12px', padding: '6px 8px 6px 30px' }}
                  />
                </div>

                {/* Type Filter */}
                <select
                  className="form-input"
                  value={consolidatedType}
                  onChange={(e) => setConsolidatedType(e.target.value)}
                  style={{ fontSize: '12px', padding: '6px 10px', width: 'auto' }}
                >
                  <option value="all">All Types</option>
                  <option value="Stay Revenue">Stay Revenue</option>
                  <option value="Petty Expense">Petty Expense</option>
                  <option value="Folio Statement">Folio Statement</option>
                </select>

                {/* CSV Export */}
                <button
                  type="button"
                  className="btn-sub"
                  onClick={() => {
                    const headers = ['Property Code', 'Property Name', 'Date', 'Type', 'Description', 'Channel', 'Amount (INR)'];
                    const rows = consolidatedLogs.map(l => [
                      l.property_code,
                      l.property_name,
                      l.date,
                      l.type,
                      l.description,
                      l.payment_channel,
                      l.amount
                    ]);
                    exportToCSV(`Consolidated_Financial_Logs_${localDateStr()}.csv`, headers, rows, { docType: 'report', folder: 'reports' });
                  }}
                  style={{ padding: '6px 12px', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px' }}
                >
                  <Download size={14} /> Export CSV
                </button>
              </div>
            </div>

            {/* Table */}
            {(() => {
              const filtered = consolidatedLogs.filter(l => {
                if (consolidatedType !== 'all' && l.type !== consolidatedType) return false;
                if (!consolidatedSearch.trim()) return true;
                const q = consolidatedSearch.toLowerCase();
                return (
                  (l.property_code && l.property_code.toLowerCase().includes(q)) ||
                  (l.property_name && l.property_name.toLowerCase().includes(q)) ||
                  (l.description && l.description.toLowerCase().includes(q)) ||
                  (l.payment_channel && l.payment_channel.toLowerCase().includes(q)) ||
                  (l.id && l.id.toLowerCase().includes(q))
                );
              });

              if (consolidatedLoading) {
                return (
                  <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                    Loading consolidated logs across all properties...
                  </div>
                );
              }

              if (filtered.length === 0) {
                return (
                  <div className="empty-state" style={{ padding: '40px 0' }}>
                    <FileText size={36} color="#94a3b8" style={{ marginBottom: '8px' }} />
                    <p style={{ margin: 0, fontWeight: 600, color: 'var(--text-secondary)' }}>No transactions found</p>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Try adjusting your filters or search term</span>
                  </div>
                );
              }

              return (
                <div className="table-responsive">
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ borderBottom: '2px solid #e2e8f0', background: '#f8fafc', color: 'var(--text-secondary)' }}>
                        <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: '11px', fontWeight: 800 }}>PROPERTY</th>
                        <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: '11px', fontWeight: 800 }}>DATE</th>
                        <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: '11px', fontWeight: 800 }}>TRANSACTION TYPE</th>
                        <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: '11px', fontWeight: 800 }}>DESCRIPTION / REF</th>
                        <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: '11px', fontWeight: 800 }}>CHANNEL</th>
                        <th style={{ textAlign: 'right', padding: '10px 12px', fontSize: '11px', fontWeight: 800 }}>AMOUNT</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map(l => {
                        const isExpense = l.type === 'Petty Expense';
                        return (
                          <tr key={l.keyId || `${l.type}-${l.id}`} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '10px 12px' }}>
                              <span style={{
                                padding: '2px 6px',
                                borderRadius: '4px',
                                fontSize: '11px',
                                fontWeight: 800,
                                background: '#f1f5f9',
                                color: '#334155'
                              }}>
                                {l.property_code || 'PR'}
                              </span>
                              <span style={{ marginLeft: '6px', fontWeight: 600 }}>{l.property_name}</span>
                            </td>
                            <td style={{ padding: '10px 12px', color: 'var(--text-muted)', fontSize: '12px' }}>
                              {formatDate(l.date)}
                            </td>
                            <td style={{ padding: '10px 12px' }}>
                              <span style={{
                                padding: '3px 8px',
                                borderRadius: '6px',
                                fontSize: '11px',
                                fontWeight: 800,
                                background: isExpense ? '#fef2f2' : (l.type === 'Stay Revenue' ? '#ecfdf5' : '#f0f9ff'),
                                color: isExpense ? '#dc2626' : (l.type === 'Stay Revenue' ? '#047857' : '#0284c7')
                              }}>
                                {l.type}
                              </span>
                            </td>
                            <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--text-main)' }}>
                              {l.description}
                            </td>
                            <td style={{ padding: '10px 12px', color: 'var(--text-secondary)' }}>
                              {l.payment_channel}
                            </td>
                            <td style={{
                              padding: '10px 12px',
                              textAlign: 'right',
                              fontWeight: 800,
                              fontFamily: 'var(--font-mono)',
                              color: isExpense ? '#dc2626' : '#047857'
                            }}>
                              {isExpense ? `−${formatCurrency(l.amount)}` : `+${formatCurrency(l.amount)}`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>
        </div>
      ) : (
        <>
          {/* 2. 7 EXECUTIVE METRIC CARDS ROW (NO BOTTOM WAVES) */}
          <div className="metrics-row-7">
            {/* Metric 1: Total Inventory */}
            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Total Inventory</span>
                <div className="metric-icon-badge blue">
                  <Building2 size={15} />
                </div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value">{sellableInventory}</span>
                <span className="metric-tag-pill neutral">Sellable</span>
              </div>
              <div className="metric-card-footer">
                <span>{totalRoomsCount} Total Rooms {staffRoomsCount > 0 ? `(−${staffRoomsCount} Staff)` : ''}</span>
              </div>
            </div>

            {/* Metric 2: In-House Stays (Guest + PG/Staff split e.g. 11 + 3) */}
            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">In-House Stays</span>
                <div className="metric-icon-badge amber">
                  <Users size={15} />
                </div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value">{inHouseSplit.shortLabel}</span>
                {staffRoomsCount > 0 && <span className="metric-tag-pill neutral">Guest + PG</span>}
              </div>
              <div className="metric-card-footer">
                <span className="metric-status-dot amber" />
                <span>{staffRoomsCount > 0 ? inHouseSplit.detailLabel : 'Active guest suites'}</span>
              </div>
            </div>

            {/* Metric 3: Available Rooms (Tasteful Emerald Highlight) */}
            <div className="metric-card highlight-available">
              <div className="metric-card-header">
                <span className="metric-card-label" style={{ color: '#047857' }}>Available Rooms</span>
                <div className="metric-icon-badge emerald">
                  <BedDouble size={15} />
                </div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value">{availableRoomsCount}</span>
                <span className="metric-tag-sub">/ {sellableInventory}</span>
              </div>
              <div className="metric-card-footer" style={{ color: '#047857' }}>
                <span className="metric-status-dot emerald" />
                <span>Vacant &amp; ready</span>
              </div>
            </div>

            {/* Metric 4: Pre-paid / Paid */}
            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Pre-Paid / Paid</span>
                <div className="metric-icon-badge teal">
                  <CreditCard size={15} />
                </div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value">{fullyPaidPrepaidRoomsCount}</span>
              </div>
              <div className="metric-card-footer">
                <span className="metric-status-dot teal" />
                <span>Online advance paid</span>
              </div>
            </div>

            {/* Metric 5: Confirmed Upcoming */}
            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Confirmed Upcoming</span>
                <div className="metric-icon-badge rose">
                  <Calendar size={15} />
                </div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value">{confirmedUpcomingCount}</span>
              </div>
              <div className="metric-card-footer">
                <span className="metric-status-dot blue" />
                <span>Guaranteed arrivals</span>
              </div>
            </div>

            {/* Metric 6: Continue Guests */}
            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Continue Guests</span>
                <div className="metric-icon-badge indigo">
                  <Clock size={15} />
                </div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value">{continueGuestTomorrowCount}</span>
              </div>
              <div className="metric-card-footer">
                <span>Stays tomorrow</span>
              </div>
            </div>

            {/* Metric 7: Walk-in Rooms */}
            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Walk-In Rooms</span>
                <div className="metric-icon-badge slate">
                  <Footprints size={15} />
                </div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value">{totalWalkinRoomsCount}</span>
              </div>
              <div className="metric-card-footer">
                <span>Instant bookings</span>
              </div>
            </div>
          </div>

          {/* 2B. TODAY & THIS MONTH 3-STAGE REVENUE BREAKDOWN (Gross -> After OYO Commission -> Net Profit) */}
          <div className="pro-card" style={{ padding: '18px 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h3 className="pro-card-title" style={{ margin: 0 }}>
                  Today&apos;s Revenue &amp; Commission Breakdown ({formattedToday})
                </h3>
                <p className="pro-card-subtitle" style={{ margin: '2px 0 0' }}>
                  Rates: ₹{todayFinancials.guestRate}/online guest booking (Walk-in ₹0) &bull; ₹{todayFinancials.pgRate}/PG staff room/day
                </p>
              </div>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#475569', background: '#f1f5f9', padding: '5px 10px', borderRadius: '8px' }}>
                Month-to-date Net Profit: <strong style={{ color: monthFinancials.netProfit >= 0 ? '#047857' : '#dc2626' }}>{formatCurrency(monthFinancials.netProfit)}</strong>
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
              <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '12px 14px' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#166534' }}>1. BOOKING INCOME (BEFORE COMM.)</div>
                <div className="mono" style={{ fontSize: '20px', fontWeight: 800, color: '#047857', marginTop: '4px' }}>
                  {formatCurrency(todayFinancials.grossIncome)}
                </div>
                <div style={{ fontSize: '11px', color: '#15803d', marginTop: '2px' }}>
                  {todayFinancials.onlineBookingsCount} online + {todayFinancials.walkInBookingsCount} walk-in today
                </div>
              </div>

              <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '12px 14px' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#1e40af' }}>2. AFTER OYO COMMISSION</div>
                <div className="mono" style={{ fontSize: '20px', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>
                  {formatCurrency(todayFinancials.netAfterCommission)}
                </div>
                <div style={{ fontSize: '11px', color: '#1e40af', marginTop: '2px' }}>
                  −{formatCurrency(todayFinancials.guestCommission)} Guest &bull; −{formatCurrency(todayFinancials.pgCommission)} PG ({staffRoomsCount} rms)
                </div>
              </div>

              <div style={{ background: '#fff1f2', border: '1px solid #fecdd3', borderRadius: '10px', padding: '12px 14px' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#9f1239' }}>3. EXPENSES &amp; SALARY ADVANCES</div>
                <div className="mono" style={{ fontSize: '20px', fontWeight: 800, color: '#be123c', marginTop: '4px' }}>
                  {formatCurrency(todayFinancials.totalExpenses)}
                </div>
                <div style={{ fontSize: '11px', color: '#9f1239', marginTop: '2px' }}>
                  Today&apos;s cash outflows deducted
                </div>
              </div>

              <div style={{ background: todayFinancials.netProfit >= 0 ? '#ecfdf5' : '#fef2f2', border: `1.5px solid ${todayFinancials.netProfit >= 0 ? '#10b981' : '#f87171'}`, borderRadius: '10px', padding: '12px 14px' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: todayFinancials.netProfit >= 0 ? '#065f46' : '#991b1b' }}>4. TODAY&apos;S FINAL NET PROFIT</div>
                <div className="mono" style={{ fontSize: '20px', fontWeight: 800, color: todayFinancials.netProfit >= 0 ? '#047857' : '#dc2626', marginTop: '4px' }}>
                  {formatCurrency(todayFinancials.netProfit)}
                </div>
                <div style={{ fontSize: '11px', color: '#475569', marginTop: '2px' }}>
                  Month After Comm.: {formatCurrency(monthFinancials.netAfterCommission)}
                </div>
              </div>
            </div>
          </div>

          {/* 3. MIDDLE ROW: OCCUPANCY OVERVIEW, ROOM STATUS DONUT, TODAY'S OVERVIEW */}
          <div className="dashboard-middle-row">
            {/* Card A: Occupancy Overview (7-Day SVG Bar & Line Chart) */}
            <div className="pro-card">
              <div>
                <div className="pro-card-header">
                  <div>
                    <h3 className="pro-card-title">Occupancy Overview</h3>
                    <p className="pro-card-subtitle">Room inventory and occupancy trend</p>
                  </div>
                  <div className="pro-card-action-btn">
                    <span>Last 7 days</span>
                    <ChevronRight size={12} />
                  </div>
                </div>

                <div className="chart-legend-row">
                  <div className="chart-legend-item">
                    <span className="chart-legend-dot" style={{ background: '#f59e0b' }} />
                    <span>Occupied</span>
                  </div>
                  <div className="chart-legend-item">
                    <span className="chart-legend-dot" style={{ background: '#10b981' }} />
                    <span>Available</span>
                  </div>
                  <div className="chart-legend-item">
                    <span className="chart-legend-dot" style={{ background: '#cbd5e1' }} />
                    <span>Total Rooms</span>
                  </div>
                </div>

                {/* Clean SVG Mixed Chart */}
                {(() => {
                  const chartMax = Math.max(4, sellableInventory || 20);
                  const tickHigh = chartMax;
                  const tickMid = Math.round(chartMax * 0.67);
                  const tickLow = Math.round(chartMax * 0.33);
                  return (
                <div className="chart-svg-container">
                  <svg viewBox="0 0 460 160" width="100%" height="100%">
                    {/* Horizontal Gridlines */}
                    <line x1="30" y1="20" x2="440" y2="20" stroke="#f1f5f9" strokeWidth="1" strokeDasharray="3 3" />
                    <line x1="30" y1="60" x2="440" y2="60" stroke="#f1f5f9" strokeWidth="1" strokeDasharray="3 3" />
                    <line x1="30" y1="100" x2="440" y2="100" stroke="#f1f5f9" strokeWidth="1" strokeDasharray="3 3" />
                    <line x1="30" y1="135" x2="440" y2="135" stroke="#e2e8f0" strokeWidth="1" />

                    {/* Y-axis Labels */}
                    <text x="24" y="24" textAnchor="end" fontSize="9" fill="#94a3b8" fontFamily="system-ui">{tickHigh}</text>
                    <text x="24" y="64" textAnchor="end" fontSize="9" fill="#94a3b8" fontFamily="system-ui">{tickMid}</text>
                    <text x="24" y="104" textAnchor="end" fontSize="9" fill="#94a3b8" fontFamily="system-ui">{tickLow}</text>
                    <text x="24" y="138" textAnchor="end" fontSize="9" fill="#94a3b8" fontFamily="system-ui">0</text>

                    {/* Bars for 7 Days */}
                    {occupancy7Days.map((d, i) => {
                      const x = 52 + i * 56;
                      const occHeight = d.occupied > 0 ? Math.max(4, Math.min(115, (d.occupied / chartMax) * 110)) : 2;
                      const availHeight = d.available > 0 ? Math.max(4, Math.min(115, (d.available / chartMax) * 110)) : 2;
                      const occY = 135 - occHeight;
                      const availY = 135 - availHeight;

                      return (
                        <g key={i}>
                          {/* Available bar (green) */}
                          <rect
                            x={x - 7}
                            y={availY}
                            width="7"
                            height={availHeight}
                            fill="#10b981"
                            rx="2"
                            opacity="0.85"
                          />
                          {/* Occupied bar (amber) */}
                          <rect
                            x={x + 1}
                            y={occY}
                            width="7"
                            height={occHeight}
                            fill="#f59e0b"
                            rx="2"
                          />
                          {/* X-axis Date label */}
                          <text
                            x={x}
                            y="152"
                            textAnchor="middle"
                            fontSize="9"
                            fill="#64748b"
                            fontWeight="600"
                            fontFamily="system-ui"
                          >
                            {d.label}
                          </text>
                        </g>
                      );
                    })}

                    {/* Line trend across days */}
                    <polyline
                      fill="none"
                      stroke="#d97706"
                      strokeWidth="2"
                      points={occupancy7Days.map((d, i) => {
                        const x = 52 + i * 56;
                        const y = 135 - (d.occupied > 0 ? Math.max(6, Math.min(115, (d.occupied / chartMax) * 110)) : 3);
                        return `${x},${y}`;
                      }).join(' ')}
                    />

                    {/* Trend dots */}
                    {occupancy7Days.map((d, i) => {
                      const x = 52 + i * 56;
                      const y = 135 - (d.occupied > 0 ? Math.max(6, Math.min(115, (d.occupied / chartMax) * 110)) : 3);
                      return (
                        <circle
                          key={i}
                          cx={x}
                          cy={y}
                          r="3.5"
                          fill="#ffffff"
                          stroke="#d97706"
                          strokeWidth="2"
                        />
                      );
                    })}
                  </svg>
                </div>
                  );
                })()}
              </div>
            </div>

            {/* Card B: Room Status (Donut Chart) */}
            <div className="pro-card">
              <div>
                <div className="pro-card-header">
                  <div>
                    <h3 className="pro-card-title">Room Status</h3>
                  </div>
                  <button
                    className="pro-card-action-btn"
                    onClick={() => setActiveTab('bookings')}
                    style={{ border: 'none', background: 'none', color: '#2563eb', padding: 0 }}
                  >
                    <span>View All Rooms</span>
                    <ChevronRight size={13} />
                  </button>
                </div>

                {/* Donut & Breakdown Stage */}
                <div className="donut-stage">
                  <div className="donut-svg-box">
                    <svg viewBox="0 0 110 110" width="100%" height="100%">
                      {/* Background Track */}
                      <circle
                        cx="55"
                        cy="55"
                        r="44"
                        fill="none"
                        stroke="#f1f5f9"
                        strokeWidth="12"
                      />
                      {/* Available Segment (Green) */}
                      <circle
                        cx="55"
                        cy="55"
                        r="44"
                        fill="none"
                        stroke="#10b981"
                        strokeWidth="12"
                        strokeDasharray={`${availDash} ${C}`}
                        strokeDashoffset="0"
                        strokeLinecap="round"
                        transform="rotate(-90 55 55)"
                      />
                      {/* Occupied Segment (Orange) */}
                      <circle
                        cx="55"
                        cy="55"
                        r="44"
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="12"
                        strokeDasharray={`${occDash} ${C}`}
                        strokeDashoffset={`${-availDash}`}
                        strokeLinecap="round"
                        transform="rotate(-90 55 55)"
                      />
                      {/* Staff Segment (Slate) */}
                      <circle
                        cx="55"
                        cy="55"
                        r="44"
                        fill="none"
                        stroke="#94a3b8"
                        strokeWidth="12"
                        strokeDasharray={`${staffDash} ${C}`}
                        strokeDashoffset={`${-(availDash + occDash)}`}
                        transform="rotate(-90 55 55)"
                      />
                    </svg>

                    <div className="donut-center-label">
                      <div className="donut-center-num">{totalRoomsCount}</div>
                      <div className="donut-center-sub">Total Rooms</div>
                    </div>
                  </div>

                  {/* Legend with percentages */}
                  <div className="donut-breakdown-list">
                    <div className="donut-breakdown-item">
                      <div className="donut-breakdown-name">
                        <span className="chart-legend-dot" style={{ background: '#10b981' }} />
                        <span>Available</span>
                      </div>
                      <div className="donut-breakdown-values">
                        <span className="donut-breakdown-count">{availableRoomsCount}</span>
                        <span className="donut-breakdown-pct">{availablePct}%</span>
                      </div>
                    </div>

                    <div className="donut-breakdown-item">
                      <div className="donut-breakdown-name">
                        <span className="chart-legend-dot" style={{ background: '#f59e0b' }} />
                        <span>Occupied</span>
                      </div>
                      <div className="donut-breakdown-values">
                        <span className="donut-breakdown-count">{inHouseRoomsCount}</span>
                        <span className="donut-breakdown-pct">{occupiedPct}%</span>
                      </div>
                    </div>

                    <div className="donut-breakdown-item">
                      <div className="donut-breakdown-name">
                        <span className="chart-legend-dot" style={{ background: '#94a3b8' }} />
                        <span>PG / Staff Room</span>
                      </div>
                      <div className="donut-breakdown-values">
                        <span className="donut-breakdown-count">{staffRoomsCount}</span>
                        <span className="donut-breakdown-pct">₹{todayFinancials.pgRate}/d</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Room Allocation Banner */}
              <div
                className="quick-alloc-banner"
                onClick={() => setActiveTab('bookings')}
                title="Open Room Allocation"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ width: '24px', height: '24px', borderRadius: '50%', background: '#fef3c7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Key size={13} color="#b45309" />
                  </div>
                  <div>
                    <div className="quick-alloc-title">Quick Room Allocation</div>
                    <div className="quick-alloc-sub">Click to allocate rooms quickly</div>
                  </div>
                </div>
                <ChevronRight size={14} color="#b45309" />
              </div>
            </div>

            {/* Card C: Today's Overview (KPI Rows) */}
            <div className="pro-card">
              <div>
                <div className="pro-card-header">
                  <div>
                    <h3 className="pro-card-title">Today's Overview</h3>
                    <p className="pro-card-subtitle">{formattedToday}</p>
                  </div>
                  <button
                    className="pro-card-action-btn"
                    onClick={() => setActiveTab('bookings')}
                    title="View Calendar Bookings"
                  >
                    View Calendar
                  </button>
                </div>

                <div className="todays-kpi-list">
                  {/* 1. Check-ins Today */}
                  <div className="todays-kpi-item">
                    <div className="todays-kpi-left">
                      <div className="todays-kpi-badge" style={{ background: '#ecfdf5', color: '#059669' }}>
                        <Users size={14} />
                      </div>
                      <div>
                        <div className="todays-kpi-title">Check-ins Today</div>
                        <div className="todays-kpi-sub">Expected arrivals</div>
                      </div>
                    </div>
                    <div className="todays-kpi-val">{checkInsTodayCount}</div>
                  </div>

                  {/* 2. Check-outs Today */}
                  <div className="todays-kpi-item">
                    <div className="todays-kpi-left">
                      <div className="todays-kpi-badge" style={{ background: '#fff1f2', color: '#e11d48' }}>
                        <BedDouble size={14} />
                      </div>
                      <div>
                        <div className="todays-kpi-title">Check-outs Today</div>
                        <div className="todays-kpi-sub">Expected departures</div>
                      </div>
                    </div>
                    <div className="todays-kpi-val">{checkOutsTodayCount}</div>
                  </div>

                  {/* 3. Confirmed Arrivals */}
                  <div className="todays-kpi-item">
                    <div className="todays-kpi-left">
                      <div className="todays-kpi-badge" style={{ background: '#eff6ff', color: '#2563eb' }}>
                        <Calendar size={14} />
                      </div>
                      <div>
                        <div className="todays-kpi-title">Confirmed Arrivals</div>
                        <div className="todays-kpi-sub">Upcoming reservations</div>
                      </div>
                    </div>
                    <div className="todays-kpi-val">{confirmedUpcomingCount}</div>
                  </div>

                  {/* 4. Overdue Check-outs */}
                  <div className="todays-kpi-item">
                    <div className="todays-kpi-left">
                      <div className="todays-kpi-badge" style={{ background: '#fffbeb', color: '#d97706' }}>
                        <AlertTriangle size={14} />
                      </div>
                      <div>
                        <div className="todays-kpi-title">Overdue Check-outs</div>
                        <div className="todays-kpi-sub">Require front desk attention</div>
                      </div>
                    </div>
                    <div className="todays-kpi-val">{overdueCheckOutsCount}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 4. LOWER ROW: ROOM AVAILABILITY (BY FLOOR) & RECENT GUEST STAYS */}
          <div className="dashboard-lower-row">
            {/* Left: Room Availability Grouped by Floor */}
            <div className="pro-card" style={{ padding: '20px' }}>
              <div>
                <div className="pro-card-header">
                  <div>
                    <h3 className="pro-card-title">Room Availability ({totalRoomsCount} Suites)</h3>
                    <p className="pro-card-subtitle">
                      Live status of all rooms. {!isManager && 'Click on a room to edit room number or staff allocation.'}
                    </p>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '11px', fontWeight: 600 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '5px', color: '#166534' }}>
                      <span className="chart-legend-dot" style={{ background: '#10b981' }} />
                      Available ({availableRoomsCount})
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '5px', color: '#9f1239' }}>
                      <span className="chart-legend-dot" style={{ background: '#f43f5e' }} />
                      Occupied ({inHouseRoomsCount})
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '5px', color: '#475569' }}>
                      <span className="chart-legend-dot" style={{ background: '#94a3b8' }} />
                      PG / Staff ({staffRoomsCount})
                    </span>
                  </div>
                </div>

                {/* Floor Group Rows */}
                <div className="floor-group-container">
                  {Object.keys(floorGroups).map(floorKey => (
                    <div key={floorKey} className="floor-group-row">
                      <div className="floor-group-label">{floorKey}</div>
                      <div className="floor-rooms-flex">
                        {floorGroups[floorKey].map(roomNum => {
                          const rd = roomDetailsMap[roomNum];
                          const isStaff = Boolean(rd?.isStaffRoom);
                          const isOccupied = inHouseRoomsSet.has(roomNum);
                          const isAvailable = (!isOccupied) && (!isStaff);
                          const activeBooking = roomBookingMap[roomNum];

                          let statusClass = 'available';
                          let statusText = 'Available';
                          if (isStaff) {
                            statusClass = 'staff';
                            statusText = 'PG/Staff';
                          } else if (isOccupied) {
                            statusClass = 'in-house';
                            statusText = activeBooking?.guestName ? 'In-House' : 'Occupied';
                          }

                          return (
                            <div
                              key={roomNum}
                              className={`room-pill ${statusClass}`}
                              onClick={() => handleOpenEditRoom(roomNum)}
                              title={isStaff ? `Staff Quarter (Room ${roomNum})` : (isOccupied ? `Occupied by: ${activeBooking?.guestName || 'Guest'}` : `Room ${roomNum} - Available for Check-in`)}
                            >
                              <BedDouble size={14} />
                              <div style={{ display: 'flex', flexDirection: 'column' }}>
                                <span className="room-pill-num">{roomNum}</span>
                                <span className="room-pill-status">{statusText}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Recent Guest Stays Table */}
            <div className="pro-card" style={{ padding: '20px' }}>
              <div>
                <div className="pro-card-header">
                  <div>
                    <h3 className="pro-card-title">Recent Guest Stays</h3>
                  </div>
                  <button
                    className="pro-card-action-btn"
                    onClick={() => setActiveTab('bookings')}
                    style={{ border: 'none', background: 'none', color: '#2563eb', padding: 0 }}
                  >
                    <span>View All</span>
                    <ChevronRight size={13} />
                  </button>
                </div>

                {recentStays.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '36px 16px', color: '#94a3b8', fontSize: '13px' }}>
                    <BedDouble size={36} style={{ margin: '0 auto 8px auto', opacity: 0.5 }} />
                    <div>No guest stays registered yet.</div>
                  </div>
                ) : (
                  <table className="recent-stays-table">
                    <thead>
                      <tr>
                        <th>GUEST</th>
                        <th>ROOM</th>
                        <th>CHECK-IN</th>
                        <th style={{ textAlign: 'right' }}>STATUS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentStays.map(b => (
                        <tr key={b.id || b.manualId}>
                          <td>
                            <div className="guest-col-content">
                              <div className="guest-avatar-circle">
                                {getInitials(b.guestName)}
                              </div>
                              <div className="guest-name-box">
                                <span className="guest-table-name">{b.guestName}</span>
                                <span className="guest-table-code">{b.manualId || `BK-${b.id?.substring(0, 6)}`}</span>
                              </div>
                            </div>
                          </td>
                          <td style={{ fontWeight: 700, color: '#0f172a' }}>
                            {b.room || '—'}
                          </td>
                          <td style={{ color: '#64748b' }}>
                            {formatDate(b.checkIn)}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <span style={{
                              fontSize: '10.5px',
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: '4px',
                              background: b.status === 'In-House' ? '#ecfdf5' : (b.status === 'Completed' ? '#f1f5f9' : '#eff6ff'),
                              color: b.status === 'In-House' ? '#047857' : (b.status === 'Completed' ? '#475569' : '#2563eb'),
                              border: `1px solid ${b.status === 'In-House' ? '#a7f3d0' : (b.status === 'Completed' ? '#e2e8f0' : '#bfdbfe')}`
                            }}>
                              {b.status || 'Upcoming'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>

          {/* 5. BOTTOM SHIFT REGISTER STATUS BANNER */}
          <div className="shift-register-banner-bottom">
            <div className="shift-banner-left">
              <div className="shift-banner-icon">
                <ShieldCheck size={20} />
              </div>
              <div>
                <div className="shift-banner-title">
                  Shift Register Status: <span style={{ color: isRegisterOpen ? '#047857' : '#dc2626' }}>{isRegisterOpen ? 'REGISTER OPEN' : 'REGISTER CLOSED'}</span>
                </div>
                <div className="shift-banner-sub">
                  {isRegisterOpen
                    ? 'All guest bookings, cash collections, and identity document mappings are active.'
                    : 'Shift register is currently closed. Portal is operating in View-Only mode.'}
                </div>
              </div>
            </div>

            <button
              className="pro-card-action-btn"
              onClick={() => setActiveTab('bookings')}
              style={{ padding: '7px 14px', fontSize: '12px' }}
            >
              <span>View Register Logs</span>
              <ChevronRight size={13} />
            </button>
          </div>

          {/* 6. MODAL: EDIT ROOM NUMBER & STAFF STATUS (Super Admin & Admin only) */}
          {editingRoom && (
            <div className="modal-overlay" {...backdropCloseProps(() => setEditingRoom(null))}>
              <div className="modal-card" onClick={e => e.stopPropagation()} style={{ maxWidth: '440px' }}>
                <div className="modal-header-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Edit2 size={18} color="#0284c7" />
                    <h2 className="modal-heading">Edit Room {editingRoom}</h2>
                  </div>
                  <button className="icon-btn" onClick={() => setEditingRoom(null)}><X size={16} /></button>
                </div>

                {editError && (
                  <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', color: '#be123c', padding: '10px', borderRadius: '8px', marginBottom: '14px', fontSize: '13px' }}>
                    {editError}
                  </div>
                )}

                <form onSubmit={handleSaveRoomEdit}>
                  <div className="form-group" style={{ marginBottom: '16px' }}>
                    <label className="form-label">Room Number / Identification</label>
                    <input
                      type="text"
                      className="form-input"
                      value={newRoomNumber}
                      onChange={e => setNewRoomNumber(e.target.value)}
                      placeholder="e.g. 101, 204-A"
                      required
                    />
                  </div>

                  <div className="form-group" style={{ marginBottom: '16px' }}>
                    <label className="form-label">Room Type / Category</label>
                    <select
                      className="form-select"
                      value={roomType}
                      onChange={e => setRoomType(e.target.value)}
                    >
                      <option value="Standard Room">Standard Room</option>
                      <option value="Deluxe Suite">Deluxe Suite</option>
                      <option value="Executive Room">Executive Room</option>
                      <option value="Family Villa">Family Villa</option>
                      <option value="Dormitory">Dormitory</option>
                      <option value="Standard">Standard Suite (Legacy)</option>
                      <option value="Deluxe">Deluxe Room (Legacy)</option>
                      <option value="Suite">Executive Suite (Legacy)</option>
                      <option value="Villa">Villa / Cottage (Legacy)</option>
                      <option value="Dorm">Dormitory (Legacy)</option>
                    </select>
                  </div>

                  <div style={{
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px',
                    padding: '14px',
                    marginBottom: '20px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between'
                  }}>
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)' }}>
                        Designate as PG / Staff Room
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                        Hidden from guest bookings; commissioned daily at ₹{todayFinancials.pgRate}/day and shown in Guest + PG/Staff reports.
                      </div>
                    </div>

                    <input
                      type="checkbox"
                      id="is-staff-room-toggle"
                      checked={isStaffRoom}
                      onChange={e => setIsStaffRoom(e.target.checked)}
                      style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: '#059669' }}
                    />
                  </div>

                  <div className="modal-actions">
                    <button type="button" className="btn-sub" onClick={() => setEditingRoom(null)}>Cancel</button>
                    <button type="submit" className="btn-main" disabled={editLoading}>
                      {editLoading ? 'Saving...' : 'Save Room Changes'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
