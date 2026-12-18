// Currency and date formatting utilities
import { storeDocument } from '../services/api';
import { showWarning } from './toast';

export const ALL_PROPERTY_ROOMS = [
  '101', '102', '103', '104', '105',
  '201', '202', '203', '204', '205',
  '301', '302', '303', '304', '305',
  '401', '402', '403', '404', '405'
];

export const formatCurrency = (amount) => {
  const num = parseFloat(amount) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  }).format(num);
};

export const formatDate = (dateStr) => {
  if (!dateStr) return '—';
  try {
    if (typeof dateStr === 'string') {
      const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (match) {
        const [, year, month, day] = match;
        return `${day}/${month}/${year}`;
      }
    }
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return dateStr;
  }
};

export const generateId = (prefix = 'ASZ') => {
  const num = Math.floor(100 + Math.random() * 900);
  return `${prefix}-${num}`;
};

export const generateSystemBookingId = (existingBookings = []) => {
  let maxNum = 0;
  existingBookings.forEach((b) => {
    if (b.id && b.id.startsWith('ASZ-')) {
      const parsed = parseInt(b.id.replace('ASZ-', ''), 10);
      if (!isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  });
  const nextNum = maxNum + 1;
  return `ASZ-${String(nextNum).padStart(3, '0')}`;
};

/**
 * CSV file export helper.
 */
// storeAs ({ docType, refId }) also saves the generated report to Dropbox
export const exportToCSV = (filename, headers, rows, storeAs = null) => {
  const csvContent = [
    headers.join(','),
    ...rows.map(row => row.map(val => `"${String(val ?? '').replace(/"/g, '""')}"`).join(','))
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  if (storeAs) {
    storeDocument(blob, filename, storeAs).catch((err) => {
      showWarning('Cloud Archive Notice', `The report was downloaded, but saving it to Dropbox failed: ${err.message}`);
    });
  }
};

// Local calendar date as YYYY-MM-DD. Avoids toISOString(), which is UTC and shifts the date for India (UTC+5:30).
export const localDateStr = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

// statusSetAt: when the booking became Upcoming (confirmation time). Only bookings confirmed before today
// can be archived as no-shows, so a booking confirmed today stays Upcoming even after the check-in deadline.
export const getAutoStayStatus = (checkInStr, checkOutStr, currentStatus, bufferMinutes = 120, statusSetAt = null) => {
  if (currentStatus === 'Cancelled') return 'Cancelled';
  if (currentStatus === 'Archived') return 'Archived';
  if (currentStatus === 'Completed' || currentStatus === 'Checked-Out') return 'Completed';
  if (currentStatus === 'Draft') return 'Draft';

  const now = new Date();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const todayStr = localDateStr(today);
  const confirmedBeforeToday = !statusSetAt || localDateStr(new Date(statusSetAt)) < todayStr;

  const inDate = checkInStr ? checkInStr.split('T')[0] : '';
  const outDate = checkOutStr ? checkOutStr.split('T')[0] : '';

  // Expired stay: If checkout date is before today, stay is automatically marked as Completed!
  if (outDate && outDate < todayStr) {
    return 'Completed';
  }

  if (currentStatus === 'In-House' || currentStatus === 'Checked-In') return 'In-House';

  // Check-in buffer check: if stay was scheduled for past date and guest never checked in
  if (inDate && inDate < todayStr && currentStatus !== 'In-House' && confirmedBeforeToday) {
    return 'Archived';
  }

  // Today's arrivals remain Upcoming (Arriving Today tab) until checked in or manually marked No-Show
  if (inDate && inDate === todayStr && currentStatus !== 'In-House') {
    return 'Upcoming';
  }

  if (inDate && inDate > todayStr) {
    return 'Upcoming';
  }
  return currentStatus || 'Upcoming';
};

export const isPastNoShowBuffer = (checkInStr, bufferMinutes = 120) => {
  if (!checkInStr) return false;
  const inDate = String(checkInStr).split('T')[0];
  const now = new Date();
  const todayStr = localDateStr(now);
  if (inDate < todayStr) return true;
  if (inDate > todayStr) return false;
  const deadline = new Date(now);
  deadline.setHours(12, 0, 0, 0);
  deadline.setMinutes(deadline.getMinutes() + (parseInt(bufferMinutes, 10) || 120));
  return now >= deadline;
};

export const getWhatsAppUrl = (phone) => {
  if (!phone) return null;
  const trimmed = String(phone).trim();
  if (!trimmed || /^0+(\.0+)?$/i.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, '');
  if (!digits || /^0+$/.test(digits) || digits.length < 7) return null;
  if (!trimmed.startsWith('+')) {
    if (digits.length === 11 && digits.startsWith('0')) {
      digits = `91${digits.slice(1)}`;
    } else if (digits.length === 10) {
      digits = `91${digits}`;
    }
  }
  return `https://wa.me/${digits}`;
};

export const calculateNights = (checkInStr, checkOutStr) => {
  if (!checkInStr || !checkOutStr) return 1;
  try {
    const [y1, m1, d1] = String(checkInStr).split('T')[0].split('-').map(Number);
    const [y2, m2, d2] = String(checkOutStr).split('T')[0].split('-').map(Number);
    if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return 1;
    const utc1 = Date.UTC(y1, m1 - 1, d1);
    const utc2 = Date.UTC(y2, m2 - 1, d2);
    const diffDays = Math.round((utc2 - utc1) / (1000 * 3600 * 24));
    return diffDays > 0 ? diffDays : 1;
  } catch {
    return 1;
  }
};

export const confirmDouble = (firstMessage, secondMessage) => {
  const step1 = window.confirm(firstMessage);
  if (!step1) return false;
  return window.confirm(
    secondMessage || 'SECOND CONFIRMATION: Are you double sure you want to permanently delete this item? This action cannot be undone.'
  );
};


