import React, { useState, useMemo } from 'react';
import readXlsxFile from 'read-excel-file/browser';
import { useHotel } from '../context/HotelContext';
import { api } from '../services/api';
import { localDateStr, formatCurrency, formatDate } from '../utils/formatters';
import { backdropCloseProps } from '../utils/modalBackdrop';
import {
  UploadCloud,
  CheckCircle2,
  AlertCircle,
  X,
  ArrowRight,
  RefreshCw,
  BookOpen,
  FileText,
  Receipt,
  Building2
} from 'lucide-react';
import { showError, showWarning } from '../utils/toast';

const ENTITY_CONFIG = {
  bookings: {
    label: 'Bookings',
    icon: BookOpen,
    fields: [
      { key: 'refId', label: 'Booking Ref ID' },
      { key: 'guestName', label: 'Guest Name *' },
      { key: 'phone', label: 'Phone Number' },
      { key: 'email', label: 'Email' },
      { key: 'room', label: 'Suite / Room No' },
      { key: 'checkIn', label: 'Check-in / Arrival *' },
      { key: 'checkOut', label: 'Check-out / Departure *' },
      { key: 'status', label: 'Booking Status' },
      { key: 'totalAmount', label: 'Total Amount' },
      { key: 'remainingAmount', label: 'Remaining / Balance' },
      { key: 'amountPaid', label: 'Amount Paid' },
      { key: 'otherBills', label: 'Other Bills / Add-ons' },
      { key: 'paidVia', label: 'Payment Mode' },
      { key: 'bookingType', label: 'Channel / Source' },
      { key: 'guestCount', label: 'Guest Count' }
    ]
  },
  bills: {
    label: 'Bills & add-ons',
    icon: FileText,
    fields: [
      { key: 'refId', label: 'Bill No / Ref ID' },
      { key: 'bookingRef', label: 'Booking Ref ID' },
      { key: 'date', label: 'Bill Date *' },
      { key: 'guestName', label: 'Guest Name *' },
      { key: 'roomNo', label: 'Room No' },
      { key: 'folioType', label: 'Folio Type' },
      { key: 'roomCharge', label: 'Room Charge / Revenue' },
      { key: 'addOnsAmount', label: 'Add-ons / Other Bills' },
      { key: 'total', label: 'Total Amount *' }
    ]
  },
  expenses: {
    label: 'Daily expenses',
    icon: Receipt,
    fields: [
      { key: 'refId', label: 'Expense / Ref ID' },
      { key: 'date', label: 'Expense Date *' },
      { key: 'category', label: 'Category *' },
      { key: 'description', label: 'Description / Particulars' },
      { key: 'amount', label: 'Amount *' }
    ]
  }
};

const cleanHeader = (str) => String(str || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const matchByPatterns = (headers, patterns, usedSet) => {
  for (const pat of patterns) {
    for (const h of headers) {
      if (usedSet.has(h)) continue;
      const c = cleanHeader(h);
      if (pat(c)) {
        usedSet.add(h);
        return h;
      }
    }
  }
  return '';
};

const detectColumns = (headers, entityType) => {
  const used = new Set();

  if (entityType === 'bills') {
    const refId = matchByPatterns(headers, [
      (c) => c === 'billno' || c === 'billnumber' || c === 'invoiceno' || c === 'invoicenumber',
      (c) => c.includes('billno') || c.includes('billnum') || c.includes('invoiceno') || c.includes('receiptno') || c.includes('voucherno'),
      (c) => c === 'billid' || c.includes('refid') || c.includes('refno') || c.includes('reference'),
      (c) => c.includes('bookingid') || c.includes('oyoid') || c === 'id'
    ], used);
    const bookingRef = matchByPatterns(headers, [
      (c) => c.includes('bookingid') || c.includes('bookingref') || c.includes('stayid') || c.includes('reservationid') || c.includes('manualid')
    ], used);
    const date = matchByPatterns(headers, [
      (c) => c === 'date' || c.includes('billdate') || c.includes('invoicedate'),
      (c) => c.includes('departure') || c.includes('checkout') || c.includes('arrival') || c.includes('checkin')
    ], used);
    const guestName = matchByPatterns(headers, [
      (c) => c.includes('guestname') || c.includes('customername') || c === 'guest' || c === 'customer' || c.includes('billedto') || c === 'name'
    ], used);
    const roomNo = matchByPatterns(headers, [
      (c) => c.includes('roomno') || c.includes('roomnumber') || c === 'room' || c.includes('suite')
    ], used);
    const folioType = matchByPatterns(headers, [
      (c) => c.includes('foliotype') || c === 'folio' || c.includes('billingtype')
    ], used);
    const roomCharge = matchByPatterns(headers, [
      (c) => c.includes('roomcharge') || c.includes('roomrevenue') || c.includes('roomrate') || c.includes('tariff') || c.includes('subtotal')
    ], used);
    const addOnsAmount = matchByPatterns(headers, [
      (c) => c.includes('otherbills') || c.includes('addon') || c.includes('extracharge') || c.includes('service') || c.includes('tax')
    ], used);
    const total = matchByPatterns(headers, [
      (c) => c === 'total' || c === 'totalinr' || c === 'totalamount' || c.includes('grandtotal') || c.includes('netamount'),
      (c) => c.includes('total') || c.includes('amount')
    ], used);
    return { refId, bookingRef, date, guestName, roomNo, folioType, roomCharge, addOnsAmount, total };
  }

  if (entityType === 'expenses') {
    const refId = matchByPatterns(headers, [
      (c) => c.includes('expenseid') || c.includes('refid') || c.includes('refno') || c.includes('reference'),
      (c) => c.includes('voucherno') || c.includes('receiptno') || c.includes('billno') || c.includes('invoiceno'),
      (c) => c.includes('bookingid') || c === 'id'
    ], used);
    const date = matchByPatterns(headers, [
      (c) => c === 'date' || c.includes('expensedate') || c.includes('billdate') || c.includes('paiddate'),
      (c) => c.includes('date')
    ], used);
    const category = matchByPatterns(headers, [
      (c) => c.includes('category') || c.includes('expensehead') || c === 'head' || c.includes('department') || c.includes('account'),
      (c) => c.includes('type') || c.includes('source')
    ], used);
    const description = matchByPatterns(headers, [
      (c) => c.includes('description') || c.includes('particulars') || c.includes('narration') || c.includes('remarks') || c.includes('details'),
      (c) => c.includes('notes') || c.includes('vendor') || c.includes('item') || c.includes('paidto') || c.includes('guest')
    ], used);
    const amount = matchByPatterns(headers, [
      (c) => c === 'amount' || c === 'amountinr' || c.includes('expenseamount'),
      (c) => c.includes('totalamount') || c === 'total' || c.includes('debit') || c.includes('cost') || c.includes('amount')
    ], used);
    return { refId, date, category, description, amount };
  }

  // Bookings mapping (supports OYO PDF/Excel, MMT, Agoda, Aszen CSV exports)
  const refId = matchByPatterns(headers, [
    (c) => c === 'bookingid' || c === 'refid' || c === 'manualid' || c === 'oyoid',
    (c) => c.includes('bookingid') || c.includes('refid') || c.includes('refno') || c.includes('reference') || c.includes('oyoid') || c.includes('orderid') || c.includes('resid') || c.includes('confirmation') || c === 'id'
  ], used);
  const guestName = matchByPatterns(headers, [
    (c) => c.includes('guestname') || c.includes('customername') || c.includes('primaryguest'),
    (c) => c === 'guest' || c === 'customer' || c.includes('traveler') || c.includes('fullname') || c === 'name'
  ], used);
  const phone = matchByPatterns(headers, [
    (c) => c.includes('phone') || c.includes('mobile') || c.includes('contact') || c.includes('cell') || c.includes('whatsapp') || c.startsWith('tele') || c === 'tel' || c === 'telno'
  ], used);
  const email = matchByPatterns(headers, [
    (c) => c.includes('email') || c.includes('mail')
  ], used);
  const room = matchByPatterns(headers, [
    (c) => c.includes('roomno') || c.includes('roomnumber') || c.includes('allottedroom') || c === 'room' || c.includes('suite')
  ], used);
  const checkIn = matchByPatterns(headers, [
    (c) => c.includes('checkin') || c.includes('arrival') || c.includes('startdate') || c.includes('fromdate') || c === 'from'
  ], used);
  const checkOut = matchByPatterns(headers, [
    (c) => c.includes('checkout') || c.includes('departure') || c.includes('enddate') || c.includes('todate') || c === 'to'
  ], used);
  const status = matchByPatterns(headers, [
    (c) => c.includes('bookingstatus') || c.includes('staystatus') || c === 'status'
  ], used);
  const remainingAmount = matchByPatterns(headers, [
    (c) => c.includes('remaining') || c.includes('balance') || c.includes('due') || c.includes('pendingamount')
  ], used);
  const amountPaid = matchByPatterns(headers, [
    (c) => c.includes('amountpaid') || c === 'paidinr' || c.includes('paidamount') || c.includes('received') || c === 'paid'
  ], used);
  const totalAmount = matchByPatterns(headers, [
    (c) => c === 'totalamount' || c === 'totalinr' || c.includes('bookingamount') || c.includes('grandtotal') || c.includes('gross'),
    (c) => c.includes('roomrevenue') || c.includes('sellingprice') || c.includes('payable') || c.includes('tariff') || c === 'total' || c === 'amount'
  ], used);
  const otherBills = matchByPatterns(headers, [
    (c) => c.includes('otherbills') || c.includes('addon') || c.includes('extracharge')
  ], used);
  const paidVia = matchByPatterns(headers, [
    (c) => c.includes('paidvia') || c.includes('paymentmode') || c.includes('paymentmethod') || c.includes('paymenttype') || c.includes('paymode')
  ], used);
  const bookingType = matchByPatterns(headers, [
    (c) => c.includes('bookingsource') || c.includes('source') || c.includes('channel') || c.includes('portal') || c.includes('bookingtype') || c === 'ota' || c.includes('platform')
  ], used);
  const guestCount = matchByPatterns(headers, [
    (c) => c.includes('guestcount') || c.includes('noofguests') || c.includes('guests') || c.includes('sleepers') || c.includes('adults') || c.includes('pax')
  ], used);

  return {
    refId,
    guestName,
    phone,
    email,
    room,
    checkIn,
    checkOut,
    status,
    totalAmount,
    remainingAmount,
    amountPaid,
    otherBills,
    paidVia,
    bookingType,
    guestCount
  };
};

const parseAmount = (val) => {
  if (val === null || val === undefined || val === '') return 0;
  const cleaned = String(val).replace(/[^0-9.-]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
};

const resolveRoomNumber = (rawRoom, validRoomsMap) => {
  if (!rawRoom || !validRoomsMap) return '';
  const clean = String(rawRoom).trim();
  if (!clean) return '';
  const exact = validRoomsMap.get(clean.toLowerCase());
  if (exact) return exact;
  const stripped = clean.replace(/^(?:room|suite|rm|no\.?|#)\s*[-:]?\s*/i, '').trim();
  const byStripped = validRoomsMap.get(stripped.toLowerCase());
  if (byStripped) return byStripped;
  const tokens = clean.toLowerCase().match(/[a-z0-9]+(?:-[a-z0-9]+)?/g) || [];
  for (const tok of tokens) {
    const hit = validRoomsMap.get(tok);
    if (hit) return hit;
  }
  return '';
};

const normalizeBookingStatus = (rawStatus, checkIn, checkOut, todayStr) => {
  const low = String(rawStatus || '').trim().toLowerCase();
  if (low) {
    if (low === 'checked in' || low === 'checked-in' || low === 'in-house' || low === 'in house') return 'In-House';
    if (low === 'checked out' || low === 'checked-out' || low === 'completed') return 'Completed';
    if (low === 'cancelled' || low === 'canceled') return 'Cancelled';
    if (low === 'no show' || low === 'no-show' || low === 'noshow' || low === 'archived') return 'Archived';
    if (low === 'confirmed' || low === 'upcoming' || low === 'booked' || low === 'reserved') return 'Upcoming';
  }
  if (checkOut < todayStr) return 'Completed';
  return 'Upcoming';
};

export const ImportBookingsModal = ({
  onClose,
  onImported,
  initialEntityType = 'bookings',
  allowTypeSwitch = false
}) => {
  const {
    bulkImportBookings,
    bulkImportBills,
    bulkImportExpenses,
    bookings,
    bills,
    expenses,
    roomsList,
    isRegisterOpen,
    activePropertyId,
    propertiesList,
    isSuperAdmin,
    isAdmin
  } = useHotel();

  const [entityType, setEntityType] = useState(initialEntityType);
  const [targetFirmId, setTargetFirmId] = useState(activePropertyId || propertiesList[0]?.firmId || '');
  const [uploadedFile, setUploadedFile] = useState(null);
  const [parsedHeaders, setParsedHeaders] = useState([]);
  const [parsedRows, setParsedRows] = useState([]);
  const [parseError, setParseError] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [columnMapping, setColumnMapping] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [showMappingConfig, setShowMappingConfig] = useState(false);

  const effectiveFirmId = targetFirmId || activePropertyId || propertiesList[0]?.firmId || '';
  const targetProp = (propertiesList || []).find((p) => p.firmId === effectiveFirmId);
  const canSwitchProperty = (isSuperAdmin || isAdmin) && (propertiesList || []).length > 1;
  const activeConfig = ENTITY_CONFIG[entityType] || ENTITY_CONFIG.bookings;

  // Existing Ref IDs mapped to booking records so re-imports sync rooms/status instead of skipping
  const existingBookingsByRef = useMemo(() => {
    const m = new Map();
    if (effectiveFirmId === activePropertyId) {
      (bookings || []).forEach((b) => {
        if (b.id) m.set(b.id.toLowerCase(), b);
        if (b.manualId) m.set(b.manualId.toLowerCase(), b);
      });
    }
    return m;
  }, [bookings, effectiveFirmId, activePropertyId]);

  const existingBillRefs = useMemo(() => {
    const s = new Set();
    if (effectiveFirmId === activePropertyId) {
      (bills || []).forEach((b) => {
        if (b.id) s.add(b.id.toLowerCase());
        if (b.billNumber) s.add(b.billNumber.toLowerCase());
      });
    }
    return s;
  }, [bills, effectiveFirmId, activePropertyId]);

  const existingExpenseRefs = useMemo(() => {
    const s = new Set();
    if (effectiveFirmId === activePropertyId) {
      (expenses || []).forEach((e) => {
        if (e.id) s.add(e.id.toLowerCase());
        if (e.description && e.description.includes('[Ref:')) {
          const match = e.description.match(/\[Ref:\s*([^\]]+)\]/i);
          if (match) s.add(match[1].trim().toLowerCase());
        }
      });
    }
    return s;
  }, [expenses, effectiveFirmId, activePropertyId]);

  const validRoomsMap = useMemo(() => {
    const m = new Map();
    (roomsList || []).forEach((r) => {
      const str = String(r).trim();
      if (str) m.set(str.toLowerCase(), str);
    });
    return m;
  }, [roomsList]);

  const handleEntityTypeChange = (nextType) => {
    setEntityType(nextType);
    setImportResult(null);
    if (parsedHeaders.length > 0) {
      setColumnMapping(detectColumns(parsedHeaders, nextType));
    }
  };

  // Robust RFC 4180 client-side CSV parser (supports BOM, , / ; / tab delimiters, "" escapes)
  const parseCSV = (rawText) => {
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    if (!text.trim()) return { headers: [], rows: [] };

    const firstLine = text.split(/\r\n|\n|\r/).find((l) => l.trim().length > 0) || '';
    const countDelim = (ch) => {
      let count = 0;
      let inQ = false;
      for (let i = 0; i < firstLine.length; i++) {
        if (firstLine[i] === '"') inQ = !inQ;
        else if (firstLine[i] === ch && !inQ) count++;
      }
      return count;
    };
    const tabCount = countDelim('\t');
    const semiCount = countDelim(';');
    const commaCount = countDelim(',');
    const delimiter = tabCount > commaCount && tabCount >= semiCount
      ? '\t'
      : (semiCount > commaCount ? ';' : ',');

    const matrix = [];
    let currentRow = [];
    let currentVal = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (inQuotes) {
        if (char === '"') {
          if (text[i + 1] === '"') {
            currentVal += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          currentVal += char;
        }
      } else {
        if (char === '"') {
          inQuotes = true;
        } else if (char === delimiter) {
          currentRow.push(currentVal.trim());
          currentVal = '';
        } else if (char === '\r' || char === '\n') {
          if (char === '\r' && text[i + 1] === '\n') i++;
          currentRow.push(currentVal.trim());
          if (currentRow.some((v) => v.length > 0)) {
            matrix.push(currentRow);
          }
          currentRow = [];
          currentVal = '';
        } else {
          currentVal += char;
        }
      }
    }
    currentRow.push(currentVal.trim());
    if (currentRow.some((v) => v.length > 0)) {
      matrix.push(currentRow);
    }

    if (matrix.length === 0) return { headers: [], rows: [] };
    const headerIdx = matrix.findIndex((row) => row.filter((v) => v.length > 0).length >= 2);
    const startIdx = headerIdx >= 0 ? headerIdx : 0;
    const headers = matrix[startIdx].map((h, idx) => h || `Column ${idx + 1}`);
    const rows = [];
    for (let r = startIdx + 1; r < matrix.length; r++) {
      const values = matrix[r];
      if (values.some((v) => v.length > 0)) {
        const firstVal = String(values[0] || '').trim().toLowerCase();
        if (firstVal === 'total' || firstVal === 'grand total') continue;
        const rowObj = {};
        headers.forEach((h, idx) => {
          rowObj[h] = values[idx] ?? '';
        });
        rows.push(rowObj);
      }
    }
    return { headers, rows };
  };

  // Parse .xlsx / .xlsm Excel files client-side via read-excel-file
  const parseXlsx = async (file) => {
    const sheets = await readXlsxFile(file);
    const nonEmptySheet = (sheets || []).find((s) => Array.isArray(s.data) && s.data.length >= 2) || (sheets || [])[0];
    const rawMatrix = nonEmptySheet?.data || [];
    const formatCell = (cell) => {
      if (cell === null || cell === undefined) return '';
      if (cell instanceof Date) {
        return !isNaN(cell.getTime()) ? cell.toISOString().slice(0, 10) : '';
      }
      return String(cell).trim();
    };
    const matrix = rawMatrix
      .map((row) => (Array.isArray(row) ? row.map(formatCell) : []))
      .filter((row) => row.some((v) => v.length > 0));

    if (matrix.length === 0) return { headers: [], rows: [] };
    const headerIdx = matrix.findIndex((row) => row.filter((v) => v.length > 0).length >= 2);
    const startIdx = headerIdx >= 0 ? headerIdx : 0;
    const headers = matrix[startIdx].map((h, idx) => h || `Column ${idx + 1}`);
    const rows = [];
    for (let r = startIdx + 1; r < matrix.length; r++) {
      const values = matrix[r];
      if (values.some((v) => v.length > 0)) {
        const firstVal = String(values[0] || '').trim().toLowerCase();
        if (firstVal === 'total' || firstVal === 'grand total') continue;
        const rowObj = {};
        headers.forEach((h, idx) => {
          rowObj[h] = values[idx] ?? '';
        });
        rows.push(rowObj);
      }
    }
    return { headers, rows };
  };

  // Process File (.csv, .xlsx, or .pdf)
  const handleFileProcess = async (file) => {
    if (!file) return;
    setParseError('');
    setImportResult(null);

    if (/\.xls$/i.test(file.name)) {
      setUploadedFile(null);
      setParsedHeaders([]);
      setParsedRows([]);
      setParseError('Legacy Excel 97-2003 (.xls) files are not supported directly. Save as .xlsx, .csv, or .pdf and upload again.');
      return;
    }

    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      setUploadedFile(file);
      setIsParsing(true);
      try {
        const res = await api.parseImportPdf(file, effectiveFirmId);
        const headers = res?.headers || [];
        const rows = res?.rows || [];
        setParsedHeaders(headers);
        setParsedRows(rows);
        if (rows.length === 0) {
          setParseError('No structured table rows were found in this PDF file. Please verify the PDF contains a data table.');
        } else {
          setColumnMapping(detectColumns(headers, entityType));
        }
      } catch (err) {
        setUploadedFile(null);
        setParsedHeaders([]);
        setParsedRows([]);
        setParseError(err.message || 'Could not extract table columns from this PDF file.');
      } finally {
        setIsParsing(false);
      }
      return;
    }

    if (/\.(xlsx|xlsm)$/i.test(file.name)) {
      setUploadedFile(file);
      setIsParsing(true);
      try {
        const { headers, rows } = await parseXlsx(file);
        setParsedHeaders(headers);
        setParsedRows(rows);
        if (rows.length === 0) {
          setParseError('No rows were found in this Excel (.xlsx) file. Ensure the sheet has headers and at least one data row.');
        } else {
          setColumnMapping(detectColumns(headers, entityType));
        }
      } catch (err) {
        setUploadedFile(null);
        setParsedHeaders([]);
        setParsedRows([]);
        setParseError(`Could not read Excel (.xlsx) file: ${err.message || 'Invalid spreadsheet format.'}`);
      } finally {
        setIsParsing(false);
      }
      return;
    }

    setUploadedFile(file);
    const reader = new FileReader();
    reader.onload = async (e) => {
      const text = e.target.result;
      if (typeof text === 'string' && text.startsWith('PK')) {
        try {
          const { headers, rows } = await parseXlsx(file);
          setParsedHeaders(headers);
          setParsedRows(rows);
          if (rows.length === 0) {
            setParseError('No rows were found in this Excel (.xlsx) file.');
          } else {
            setColumnMapping(detectColumns(headers, entityType));
          }
        } catch (err) {
          setUploadedFile(null);
          setParsedHeaders([]);
          setParsedRows([]);
          setParseError(`Could not read Excel (.xlsx) file: ${err.message || 'Invalid spreadsheet format.'}`);
        }
        return;
      }
      const { headers, rows } = parseCSV(text);
      setParsedHeaders(headers);
      setParsedRows(rows);
      if (rows.length === 0) {
        setParseError('No rows were found in this CSV file. Ensure it has a header row and at least one data row.');
      } else {
        setColumnMapping(detectColumns(headers, entityType));
      }
    };
    reader.onerror = () => {
      setParseError('Unable to read the selected file. Please try another .csv, .xlsx, or .pdf file.');
    };
    reader.readAsText(file);
  };

  // Drag & drop handlers
  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragOver(true);
  };
  const handleDragLeave = () => setIsDragOver(false);
  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileProcess(e.dataTransfer.files[0]);
    }
  };

  // Date standardizer helper (handles YYYY-MM-DD, YYYY/MM/DD, DD-MM-YYYY, DD/MM/YY, 17-Dec-2026)
  const standardizeDate = (val) => {
    if (!val) return '';
    const clean = String(val).trim();
    const isoSlash = clean.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if (isoSlash) {
      return `${isoSlash[1]}-${isoSlash[2].padStart(2, '0')}-${isoSlash[3].padStart(2, '0')}`;
    }
    const dmy4 = clean.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (dmy4) {
      const p1 = parseInt(dmy4[1], 10);
      const p2 = parseInt(dmy4[2], 10);
      const year = dmy4[3];
      let day, month;
      if (p1 > 12 && p2 <= 12) {
        day = String(p1).padStart(2, '0');
        month = String(p2).padStart(2, '0');
      } else if (p2 > 12 && p1 <= 12) {
        month = String(p1).padStart(2, '0');
        day = String(p2).padStart(2, '0');
      } else {
        day = String(p1).padStart(2, '0');
        month = String(p2).padStart(2, '0');
      }
      return `${year}-${month}-${day}`;
    }
    const dmy2 = clean.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2})(?:\D|$)/);
    if (dmy2) {
      const p1 = parseInt(dmy2[1], 10);
      const p2 = parseInt(dmy2[2], 10);
      const year = `20${dmy2[3]}`;
      let day, month;
      if (p2 > 12 && p1 <= 12) {
        month = String(p1).padStart(2, '0');
        day = String(p2).padStart(2, '0');
      } else {
        day = String(p1).padStart(2, '0');
        month = String(p2).padStart(2, '0');
      }
      return `${year}-${month}-${day}`;
    }
    const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
    const textMatch = clean.match(/^(\d{1,2})[\s/-]+([a-zA-Z]{3})[a-zA-Z]*[\s/-]+(\d{2,4})/);
    if (textMatch && MONTHS[textMatch[2].toLowerCase()]) {
      const yr = textMatch[3].length === 2 ? `20${textMatch[3]}` : textMatch[3];
      return `${yr}-${MONTHS[textMatch[2].toLowerCase()]}-${textMatch[1].padStart(2, '0')}`;
    }
    try {
      const d = new Date(clean);
      if (!isNaN(d.getTime())) {
        return localDateStr(d);
      }
    } catch {}
    return clean;
  };

  // Mapped Rows for Preview & Import across Bookings / Bills / Expenses
  const mappedRecords = useMemo(() => {
    const todayStr = localDateStr();
    const seenRefs = new Set();

    if (entityType === 'bills') {
      return parsedRows.map((row, index) => {
        const refId = String(row[columnMapping.refId] || '').trim();
        const bookingRef = String(row[columnMapping.bookingRef] || '').trim();
        const date = standardizeDate(row[columnMapping.date]) || todayStr;
        const guestName = String(row[columnMapping.guestName] || '').trim() || `Guest ${index + 1}`;
        const roomNo = String(row[columnMapping.roomNo] || '').trim() || 'N/A';
        const folioType = String(row[columnMapping.folioType] || '').trim() || 'Folio A (Master / Room Tariff)';
        const roomCharge = parseAmount(row[columnMapping.roomCharge]);
        const addOnsAmount = parseAmount(row[columnMapping.addOnsAmount]);
        let total = parseAmount(row[columnMapping.total]);
        if (total <= 0 && (roomCharge > 0 || addOnsAmount > 0)) {
          total = roomCharge + addOnsAmount;
        }
        const effectiveRoomCharge = roomCharge > 0 ? roomCharge : Math.max(0, total - addOnsAmount);
        const addOns = addOnsAmount > 0
          ? [{ id: `addon_${index + 1}`, name: 'Other Bills / Add-ons', amount: addOnsAmount }]
          : [];

        const effectiveRef = refId || (bookingRef ? `BILL-${bookingRef}` : `BILL-IMP-${index + 101}`);
        const refLower = effectiveRef.toLowerCase();
        const isDuplicate = Boolean(
          effectiveRef && (existingBillRefs.has(refLower) || seenRefs.has(refLower))
        );
        if (effectiveRef) seenRefs.add(refLower);

        return {
          billNumber: effectiveRef,
          bookingId: bookingRef || null,
          date,
          guestName,
          roomNo,
          folioType,
          roomCharge: effectiveRoomCharge,
          addOnsAmount,
          addOns,
          total,
          isDuplicate
        };
      });
    }

    if (entityType === 'expenses') {
      return parsedRows.map((row, index) => {
        const refId = String(row[columnMapping.refId] || '').trim();
        const date = standardizeDate(row[columnMapping.date]) || todayStr;
        const category = String(row[columnMapping.category] || '').trim() || 'Miscellaneous';
        const description = String(row[columnMapping.description] || '').trim() || `${category} Expense`;
        const amount = parseAmount(row[columnMapping.amount]);

        const refLower = refId.toLowerCase();
        const isDuplicate = Boolean(
          refId && (existingExpenseRefs.has(refLower) || seenRefs.has(refLower))
        );
        if (refId) seenRefs.add(refLower);

        return {
          refId: refId || `EXT-EXP-${index + 101}`,
          hasExplicitRef: Boolean(refId),
          date,
          category,
          description,
          amount,
          isDuplicate
        };
      });
    }

    // Bookings
    return parsedRows.map((row, index) => {
      const refId = String(row[columnMapping.refId] || '').trim();
      const guest = String(row[columnMapping.guestName] || '').trim() || `Guest ${index + 1}`;
      const rawPhone = String(row[columnMapping.phone] || '').trim();
      const phone = (!rawPhone || /^0+(\.0+)?$/i.test(rawPhone) || /^(na|n\/a|-|—|none|null)$/i.test(rawPhone)) ? '' : rawPhone;
      const email = String(row[columnMapping.email] || '').trim();
      const roomRaw = String(row[columnMapping.room] || '').trim();
      const checkIn = standardizeDate(row[columnMapping.checkIn]) || todayStr;
      let checkOut = standardizeDate(row[columnMapping.checkOut]) || checkIn;
      if (checkOut < checkIn) checkOut = checkIn;

      const totalRaw = columnMapping.totalAmount ? parseAmount(row[columnMapping.totalAmount]) : 0;
      const paidRaw = columnMapping.amountPaid ? parseAmount(row[columnMapping.amountPaid]) : 0;
      const hasRemainingCol = Boolean(columnMapping.remainingAmount && row[columnMapping.remainingAmount] !== undefined && String(row[columnMapping.remainingAmount]).trim() !== '');
      const remainingRaw = hasRemainingCol ? parseAmount(row[columnMapping.remainingAmount]) : null;
      const otherBillsAmt = columnMapping.otherBills ? parseAmount(row[columnMapping.otherBills]) : 0;

      let totalAmount = totalRaw > 0 ? totalRaw : paidRaw;
      let amountPaid = paidRaw;
      if (remainingRaw !== null && totalAmount > 0) {
        amountPaid = Math.max(0, totalAmount - remainingRaw);
      } else if (!columnMapping.amountPaid && totalAmount > 0) {
        amountPaid = totalAmount;
      }

      const rawPaidVia = String(row[columnMapping.paidVia] || '').trim();
      const paidVia = rawPaidVia || (amountPaid <= 0 && totalAmount > 0 ? 'Pending' : 'Online Pre-paid');
      const portal = String(row[columnMapping.bookingType] || 'OYO').trim() || 'OYO';
      const guests = parseInt(String(row[columnMapping.guestCount] || '1').replace(/[^0-9]/g, ''), 10) || 1;
      const rawStatus = columnMapping.status ? row[columnMapping.status] : '';
      const stayCategory = normalizeBookingStatus(rawStatus, checkIn, checkOut, todayStr);

      const refLower = refId.toLowerCase();
      const existingMatch = refId ? existingBookingsByRef.get(refLower) : null;
      const isDuplicate = Boolean(refId && seenRefs.has(refLower));
      const isSyncUpdate = Boolean(!isDuplicate && existingMatch);
      if (refId) seenRefs.add(refLower);

      const matchedRoom = resolveRoomNumber(roomRaw, validRoomsMap);
      const isRoomValid = Boolean(matchedRoom);

      let paymentBadge = 'Fully Paid';
      if (totalAmount > 0 && amountPaid <= 0) paymentBadge = 'Unpaid';
      else if (totalAmount > 0 && amountPaid < totalAmount) paymentBadge = 'Partially Paid';

      return {
        manualId: refId || `EXT-${index + 101}`,
        guestName: guest,
        phone,
        email,
        room: isRoomValid ? matchedRoom : '',
        rawRoom: roomRaw,
        existingRoom: existingMatch?.room || '',
        isRoomValid,
        checkIn,
        checkOut,
        amountPaid,
        totalAmount,
        remainingAmount: remainingRaw,
        otherBillsAmt,
        paymentBadge,
        paidVia,
        bookingType: portal,
        guestCount: guests,
        stayCategory,
        isDuplicate,
        isSyncUpdate
      };
    });
  }, [parsedRows, columnMapping, entityType, existingBookingsByRef, existingBillRefs, existingExpenseRefs, validRoomsMap]);

  const validCount = mappedRecords.filter((r) => !r.isDuplicate).length;
  const syncUpdateCount = entityType === 'bookings' ? mappedRecords.filter((r) => r.isSyncUpdate).length : 0;
  const newCount = validCount - syncUpdateCount;
  const duplicateCount = mappedRecords.filter((r) => r.isDuplicate).length;

  // Execute Import for Bookings, Bills, or Expenses
  const handleExecuteImport = async () => {
    if (!isRegisterOpen) {
      showWarning('Shift Register Closed', 'Please open shift register to import records.');
      return;
    }

    const toImport = mappedRecords.filter((r) => !r.isDuplicate);
    if (toImport.length === 0) {
      showWarning('No New Records', `No new ${activeConfig.label.toLowerCase()} to import. All rows already exist.`);
      return;
    }

    setIsLoading(true);
    try {
      if (entityType === 'bills') {
        const payload = toImport.map((r) => ({
          billNumber: r.billNumber,
          bookingId: r.bookingId,
          propertyName: targetProp?.firmName || undefined,
          folioType: r.folioType,
          guestName: r.guestName,
          roomNo: r.roomNo,
          roomCharge: r.roomCharge,
          addOns: r.addOns,
          total: r.total,
          date: r.date
        }));
        const res = await bulkImportBills(payload, effectiveFirmId);
        if (!res || !res.success) {
          showError('Import Failed', 'Server did not confirm the bills import.');
          return;
        }
        const importedBills = res.importedBills || [];
        setImportResult({
          success: true,
          entityLabel: 'bill(s)',
          importedCount: res.importedCount ?? importedBills.length,
          skippedCount: res.skippedDuplicatesCount ?? duplicateCount
        });
        if (onImported) onImported(importedBills);
        return;
      }

      if (entityType === 'expenses') {
        const payload = toImport.map((r) => ({
          refId: r.hasExplicitRef ? r.refId : null,
          date: r.date,
          category: r.category,
          description: r.description,
          amount: r.amount
        }));
        const res = await bulkImportExpenses(payload, effectiveFirmId);
        if (!res || !res.success) {
          showError('Import Failed', 'Server did not confirm the expenses import.');
          return;
        }
        const importedExpenses = res.importedExpenses || [];
        setImportResult({
          success: true,
          entityLabel: 'expense(s)',
          importedCount: res.importedCount ?? importedExpenses.length,
          skippedCount: res.skippedDuplicatesCount ?? duplicateCount
        });
        if (onImported) onImported(importedExpenses);
        return;
      }

      // Bookings
      const payload = toImport.map((r) => ({
        manualId: r.manualId,
        guestName: r.guestName,
        phone: r.phone,
        email: r.email,
        room: r.room || null,
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        status: r.stayCategory,
        amountPaid: r.amountPaid,
        totalAmount: r.totalAmount,
        remainingAmount: r.remainingAmount,
        paidVia: r.paidVia,
        bookingType: r.bookingType,
        guestCount: r.guestCount,
        notes: r.otherBillsAmt > 0 ? `Imported from ${r.bookingType} (Other Bills: ₹${r.otherBillsAmt})` : `Imported from ${r.bookingType}`
      }));
      const res = await bulkImportBookings(payload, effectiveFirmId);
      if (!res || !res.success) {
        showError('Import Failed', 'Server did not confirm the booking import.');
        return;
      }
      const importedBookings = res.importedBookings || [];
      const updatedBookings = res.updatedBookings || [];
      const allTouched = [...importedBookings, ...updatedBookings];
      setImportResult({
        success: true,
        entityLabel: 'reservation(s)',
        importedCount: res.importedCount ?? importedBookings.length,
        updatedCount: res.updatedCount ?? updatedBookings.length,
        skippedCount: res.skippedDuplicatesCount ?? duplicateCount,
        inHouseCount: allTouched.filter((b) => b.status === 'In-House').length,
        upcomingCount: allTouched.filter((b) => b.status === 'Upcoming').length,
        completedCount: allTouched.filter((b) => b.status === 'Completed').length
      });
      if (onImported) onImported(allTouched);
    } catch (err) {
      showError('Import Failed', err.message || 'Error occurred while importing records.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="modal-overlay" {...backdropCloseProps(onClose)}>
      <div
        className="modal-card"
        style={{ maxWidth: '1020px', width: '95%', maxHeight: '90vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="modal-header-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span className="metric-icon-badge blue" style={{ width: '32px', height: '32px' }}>
                <UploadCloud size={18} />
              </span>
              <h2 className="modal-heading" style={{ margin: 0, fontSize: '19px', fontWeight: 800 }}>
                Import {activeConfig.label} (CSV, Excel &amp; PDF)
              </h2>
              {targetProp && (
                <span style={{ fontSize: '11px', fontWeight: 800, background: '#eef2ff', color: '#4338ca', border: '1px solid #c7d2fe', borderRadius: '6px', padding: '2px 8px' }}>
                  {targetProp.propertyCode ? `[${targetProp.propertyCode}] ` : ''}{targetProp.firmName}
                </span>
              )}
            </div>
            <p style={{ margin: '4px 0 0 40px', fontSize: '13px', color: 'var(--text-secondary)' }}>
              Upload OYO, MakeMyTrip, Agoda, invoice, or expense exports in CSV, Excel (.xlsx), or PDF format with automatic Ref ID preservation.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Close">
            <X size={18} />
          </button>
        </div>

        {/* Target Property & Import Type Bar */}
        {(allowTypeSwitch || canSwitchProperty) && !importResult && (
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            padding: '10px 14px',
            background: '#f8fafc',
            borderRadius: 'var(--radius-md)',
            border: '1px solid #e2e8f0',
            marginBottom: '16px'
          }}>
            {allowTypeSwitch && (
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', marginRight: '4px' }}>Import As:</span>
                {Object.entries(ENTITY_CONFIG).map(([key, cfg]) => {
                  const Icon = cfg.icon;
                  const active = entityType === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      className={active ? 'btn-main' : 'btn-sub'}
                      onClick={() => handleEntityTypeChange(key)}
                      style={{ padding: '5px 12px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    >
                      <Icon size={13} /> {cfg.label}
                    </button>
                  );
                })}
              </div>
            )}

            {canSwitchProperty && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto' }}>
                <Building2 size={14} color="#4f46e5" />
                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>Target Property:</span>
                <select
                  className="form-select"
                  value={effectiveFirmId}
                  onChange={(e) => setTargetFirmId(e.target.value)}
                  style={{ padding: '5px 10px', fontSize: '12px' }}
                >
                  {propertiesList.map((p) => (
                    <option key={p.firmId} value={p.firmId}>
                      {p.propertyCode ? `[${p.propertyCode}] ` : ''}{p.firmName}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {parseError && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            padding: '10px 14px',
            borderRadius: '8px',
            fontSize: '13px',
            fontWeight: 600,
            marginBottom: '14px'
          }}>
            <AlertCircle size={16} color="#dc2626" style={{ flexShrink: 0 }} />
            <span>{parseError}</span>
          </div>
        )}

        {importResult ? (
          /* SUCCESS STATE */
          <div style={{ padding: '36px 20px', textAlign: 'center' }}>
            <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: '#ecfdf5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px auto' }}>
              <CheckCircle2 size={32} />
            </div>
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#065f46', margin: 0 }}>
              Import &amp; Sync Completed!
            </h3>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '8px' }}>
              <strong>{importResult.importedCount}</strong> new added
              {importResult.updatedCount > 0 && (
                <> &bull; <strong>{importResult.updatedCount}</strong> existing updated with room/status</>
              )} in <strong>{targetProp?.firmName || 'the property'}</strong>
              {importResult.skippedCount > 0 && ` (${importResult.skippedCount} unchanged/duplicate skipped)`}.
            </p>
            {entityType === 'bookings' && (importResult.importedCount > 0 || importResult.updatedCount > 0) && (
              <div style={{ fontSize: '12.5px', color: '#475569', marginTop: '8px', fontWeight: 600 }}>
                In-House: {importResult.inHouseCount} &bull; Upcoming: {importResult.upcomingCount} &bull; Completed: {importResult.completedCount}
              </div>
            )}

            <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'center', gap: '12px' }}>
              <button
                className="btn-main"
                onClick={onClose}
                style={{ padding: '10px 24px', fontSize: '14px' }}
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          /* UPLOAD & PREVIEW WORKFLOW */
          <div>
            {/* Dropzone Area */}
            {!uploadedFile ? (
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                style={{
                  border: isDragOver ? '2px dashed #2563eb' : '2px dashed #cbd5e1',
                  background: isDragOver ? '#eff6ff' : '#fdfdfe',
                  borderRadius: 'var(--radius-lg)',
                  padding: '48px 24px',
                  textAlign: 'center',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                  marginBottom: '20px'
                }}
                onClick={() => document.getElementById('import-data-file-input').click()}
              >
                <input
                  type="file"
                  id="import-data-file-input"
                  accept=".csv,.xlsx,.xlsm,.pdf,text/csv,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files[0];
                    e.target.value = '';
                    handleFileProcess(f);
                  }}
                />
                <div style={{
                  width: '52px',
                  height: '52px',
                  borderRadius: '12px',
                  background: '#f1f5f9',
                  color: '#475569',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 12px auto'
                }}>
                  <UploadCloud size={28} color="#2563eb" />
                </div>
                <h4 style={{ margin: '0 0 6px 0', fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
                  Click to select or drag &amp; drop CSV, Excel (.xlsx), or PDF report here
                </h4>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
                  Automatically extracts table columns from OYO PDFs, OTA Excel sheets, and CSV exports
                </p>
              </div>
            ) : (
              /* FILE SELECTED SUMMARY BAR */
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 18px',
                background: '#f0fdf4',
                border: '1px solid #bbf7d0',
                borderRadius: 'var(--radius-md)',
                marginBottom: '18px',
                flexWrap: 'wrap',
                gap: '10px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <CheckCircle2 size={18} color="#16a34a" />
                  <div>
                    <span style={{ fontSize: '14px', fontWeight: 700, color: '#166534' }}>
                      {uploadedFile.name}
                    </span>
                    <span style={{ fontSize: '12px', color: '#15803d', marginLeft: '10px' }}>
                      {isParsing ? '(Extracting table columns...)' : `(${parsedRows.length} rows parsed, ${parsedHeaders.length} columns)`}
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn-sub"
                    style={{ fontSize: '12px', padding: '5px 10px' }}
                    onClick={() => setShowMappingConfig((prev) => !prev)}
                  >
                    <RefreshCw size={13} /> {showMappingConfig ? 'Hide Column Mapping' : 'Adjust Column Mapping'}
                  </button>
                  <button
                    type="button"
                    className="btn-sub"
                    style={{ fontSize: '12px', padding: '5px 10px', color: '#dc2626' }}
                    onClick={() => {
                      setUploadedFile(null);
                      setParsedHeaders([]);
                      setParsedRows([]);
                      setColumnMapping({});
                      setParseError('');
                      setImportResult(null);
                    }}
                  >
                    Replace File
                  </button>
                </div>
              </div>
            )}

            {/* COLUMN MAPPING OVERRIDE PANEL */}
            {uploadedFile && showMappingConfig && (
              <div style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: 'var(--radius-md)',
                padding: '16px',
                marginBottom: '18px'
              }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b', marginBottom: '10px' }}>
                  Map File Columns to {activeConfig.label} Fields:
                </div>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
                  gap: '10px'
                }}>
                  {activeConfig.fields.map(({ key, label }) => (
                    <div key={key}>
                      <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: '3px' }}>
                        {label}
                      </label>
                      <select
                        className="form-select"
                        style={{ fontSize: '12px', padding: '4px 8px', width: '100%' }}
                        value={columnMapping[key] || ''}
                        onChange={(e) => setColumnMapping((prev) => ({ ...prev, [key]: e.target.value }))}
                      >
                        <option value="">(None / Skip)</option>
                        {parsedHeaders.map((h) => (
                          <option key={h} value={h}>{h}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* LIVE PREVIEW TABLE */}
            {uploadedFile && parsedRows.length > 0 && (
              <div>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '10px'
                }}>
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
                    Previewing {mappedRecords.length} {activeConfig.label} Records:
                    <span style={{ marginLeft: '10px', fontSize: '12px', fontWeight: 600, color: '#16a34a' }}>
                      ● {newCount} New
                    </span>
                    {syncUpdateCount > 0 && (
                      <span style={{ marginLeft: '10px', fontSize: '12px', fontWeight: 600, color: '#0284c7' }}>
                        ● {syncUpdateCount} Sync / Update Existing
                      </span>
                    )}
                    {duplicateCount > 0 && (
                      <span style={{ marginLeft: '10px', fontSize: '12px', fontWeight: 600, color: '#b45309' }}>
                        ● {duplicateCount} Duplicates (Skipped)
                      </span>
                    )}
                  </div>
                </div>

                <div style={{
                  maxHeight: '320px',
                  overflowY: 'auto',
                  border: '1px solid #e2e8f0',
                  borderRadius: 'var(--radius-md)',
                  marginBottom: '20px'
                }}>
                  {entityType === 'bills' ? (
                    <table className="table" style={{ margin: 0, fontSize: '12.5px' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', position: 'sticky', top: 0, zIndex: 1 }}>
                          <th style={{ padding: '8px 12px' }}>Status</th>
                          <th style={{ padding: '8px 12px' }}>Bill No / Ref ID</th>
                          <th style={{ padding: '8px 12px' }}>Booking Ref</th>
                          <th style={{ padding: '8px 12px' }}>Guest</th>
                          <th style={{ padding: '8px 12px' }}>Room</th>
                          <th style={{ padding: '8px 12px' }}>Date</th>
                          <th style={{ padding: '8px 12px' }}>Room Charge</th>
                          <th style={{ padding: '8px 12px' }}>Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mappedRecords.map((r, i) => (
                          <tr key={i} style={{ background: r.isDuplicate ? '#fffbeb' : '#ffffff', opacity: r.isDuplicate ? 0.65 : 1 }}>
                            <td style={{ padding: '8px 12px' }}>
                              <span style={{
                                fontSize: '10px', fontWeight: 800, padding: '2px 6px', borderRadius: '4px',
                                background: r.isDuplicate ? '#fef3c7' : '#ecfdf5',
                                color: r.isDuplicate ? '#b45309' : '#047857'
                              }}>
                                {r.isDuplicate ? 'Duplicate' : 'Ready'}
                              </span>
                            </td>
                            <td style={{ padding: '8px 12px', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{r.billNumber}</td>
                            <td style={{ padding: '8px 12px', fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>{r.bookingId || '—'}</td>
                            <td style={{ padding: '8px 12px', fontWeight: 600 }}>{r.guestName}</td>
                            <td style={{ padding: '8px 12px' }}>{r.roomNo}</td>
                            <td style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}>{formatDate(r.date)}</td>
                            <td style={{ padding: '8px 12px' }}>{formatCurrency(r.roomCharge)}</td>
                            <td style={{ padding: '8px 12px', fontWeight: 700 }}>{formatCurrency(r.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : entityType === 'expenses' ? (
                    <table className="table" style={{ margin: 0, fontSize: '12.5px' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', position: 'sticky', top: 0, zIndex: 1 }}>
                          <th style={{ padding: '8px 12px' }}>Status</th>
                          <th style={{ padding: '8px 12px' }}>Ref ID</th>
                          <th style={{ padding: '8px 12px' }}>Date</th>
                          <th style={{ padding: '8px 12px' }}>Category</th>
                          <th style={{ padding: '8px 12px' }}>Description</th>
                          <th style={{ padding: '8px 12px' }}>Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mappedRecords.map((r, i) => (
                          <tr key={i} style={{ background: r.isDuplicate ? '#fffbeb' : '#ffffff', opacity: r.isDuplicate ? 0.65 : 1 }}>
                            <td style={{ padding: '8px 12px' }}>
                              <span style={{
                                fontSize: '10px', fontWeight: 800, padding: '2px 6px', borderRadius: '4px',
                                background: r.isDuplicate ? '#fef3c7' : '#ecfdf5',
                                color: r.isDuplicate ? '#b45309' : '#047857'
                              }}>
                                {r.isDuplicate ? 'Duplicate' : 'Ready'}
                              </span>
                            </td>
                            <td style={{ padding: '8px 12px', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{r.refId}</td>
                            <td style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}>{formatDate(r.date)}</td>
                            <td style={{ padding: '8px 12px', fontWeight: 600 }}>{r.category}</td>
                            <td style={{ padding: '8px 12px' }}>{r.description}</td>
                            <td style={{ padding: '8px 12px', fontWeight: 700 }}>{formatCurrency(r.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <table className="table" style={{ margin: 0, fontSize: '12.5px' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', position: 'sticky', top: 0, zIndex: 1 }}>
                          <th style={{ padding: '8px 12px' }}>Status</th>
                          <th style={{ padding: '8px 12px' }}>Ref ID</th>
                          <th style={{ padding: '8px 12px' }}>Guest</th>
                          <th style={{ padding: '8px 12px' }}>Room</th>
                          <th style={{ padding: '8px 12px' }}>Check-in</th>
                          <th style={{ padding: '8px 12px' }}>Check-out</th>
                          <th style={{ padding: '8px 12px' }}>Total</th>
                          <th style={{ padding: '8px 12px' }}>Paid</th>
                          <th style={{ padding: '8px 12px' }}>Source</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mappedRecords.map((r, i) => (
                          <tr
                            key={i}
                            style={{
                              background: r.isDuplicate ? '#fffbeb' : '#ffffff',
                              opacity: r.isDuplicate ? 0.65 : 1
                            }}
                          >
                            <td style={{ padding: '8px 12px' }}>
                              {r.isDuplicate ? (
                                <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 6px', borderRadius: '4px', background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a' }}>
                                  Duplicate
                                </span>
                              ) : r.isSyncUpdate ? (
                                <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 6px', borderRadius: '4px', background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd' }}>
                                  Sync ({r.stayCategory})
                                </span>
                              ) : (
                                <span style={{
                                  fontSize: '10px',
                                  fontWeight: 800,
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  background: r.stayCategory === 'In-House' ? '#ecfdf5' : r.stayCategory === 'Completed' ? '#f5f3ff' : '#eff6ff',
                                  color: r.stayCategory === 'In-House' ? '#047857' : r.stayCategory === 'Completed' ? '#7c3aed' : '#2563eb'
                                }}>
                                  {r.stayCategory}
                                </span>
                              )}
                            </td>
                            <td style={{ padding: '8px 12px', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                              {r.manualId}
                            </td>
                            <td style={{ padding: '8px 12px', fontWeight: 600 }}>
                              {r.guestName}
                            </td>
                            <td style={{ padding: '8px 12px' }}>
                              {r.isRoomValid ? (
                                r.isSyncUpdate && r.room !== r.existingRoom ? (
                                  <span style={{ fontWeight: 700, color: '#0369a1' }}>
                                    {r.existingRoom ? `Suite ${r.existingRoom}` : 'Unallotted'} &rarr; Suite {r.room}
                                  </span>
                                ) : (
                                  <span style={{ fontWeight: 700, color: '#047857' }}>
                                    Suite {r.room}
                                  </span>
                                )
                              ) : (
                                <span style={{ color: '#64748b', fontSize: '11px' }} title="Room will be assigned on front-desk arrival">
                                  {r.isSyncUpdate && r.existingRoom ? `Keep Suite ${r.existingRoom}` : 'Unallotted'}
                                </span>
                              )}
                            </td>
                            <td style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}>
                              {formatDate(r.checkIn)}
                            </td>
                            <td style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}>
                              {formatDate(r.checkOut)}
                            </td>
                            <td style={{ padding: '8px 12px', fontWeight: 700 }}>
                              {formatCurrency(r.totalAmount)}
                            </td>
                            <td style={{ padding: '8px 12px' }}>
                              <div style={{ fontWeight: 700 }}>{formatCurrency(r.amountPaid)}</div>
                              <div style={{ fontSize: '10px', color: r.paymentBadge === 'Fully Paid' ? '#047857' : (r.paymentBadge === 'Partially Paid' ? '#7c3aed' : '#dc2626'), fontWeight: 700 }}>
                                {r.paymentBadge}
                              </div>
                            </td>
                            <td style={{ padding: '8px 12px' }}>
                              <span style={{
                                fontSize: '11px',
                                fontWeight: 800,
                                padding: '2px 6px',
                                borderRadius: '4px',
                                background: '#f1f5f9',
                                color: '#334155'
                              }}>
                                {r.bookingType}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                {/* Footer Actions */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn-sub"
                    onClick={onClose}
                    disabled={isLoading}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn-main"
                    onClick={handleExecuteImport}
                    disabled={isLoading || validCount === 0 || !isRegisterOpen}
                    title={!isRegisterOpen ? 'Shift Register is Closed' : `Import ${activeConfig.label.toLowerCase()}`}
                    style={{ padding: '10px 22px' }}
                  >
                    {isLoading ? (
                      `Importing ${activeConfig.label}...`
                    ) : syncUpdateCount > 0 && newCount === 0 ? (
                      <>Sync {syncUpdateCount} Existing {activeConfig.label} <ArrowRight size={16} /></>
                    ) : syncUpdateCount > 0 ? (
                      <>Import {newCount} New &amp; Sync {syncUpdateCount} <ArrowRight size={16} /></>
                    ) : (
                      <>Import {validCount} {activeConfig.label} <ArrowRight size={16} /></>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
