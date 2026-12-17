import React, { useState, useMemo } from 'react';
import readXlsxFile from 'read-excel-file/browser';
import { useHotel } from '../context/HotelContext';
import { localDateStr, formatCurrency, formatDate } from '../utils/formatters';
import { backdropCloseProps } from '../utils/modalBackdrop';
import { 
  UploadCloud, 
  FileText, 
  CheckCircle2, 
  AlertCircle, 
  Download, 
  X, 
  ArrowRight, 
  BedDouble, 
  Clock, 
  ShieldCheck,
  ChevronDown,
  RefreshCw,
  HelpCircle
} from 'lucide-react';
import { showError, showWarning } from '../utils/toast';

export const ImportBookingsModal = ({ onClose, onImported }) => {
  const { bulkImportBookings, bookings, roomsList, isRegisterOpen, activePropertyId, propertiesList } = useHotel();

  const [csvFile, setCsvFile] = useState(null);
  const [parsedHeaders, setParsedHeaders] = useState([]);
  const [parsedRows, setParsedRows] = useState([]);
  const [parseError, setParseError] = useState('');
  const [columnMapping, setColumnMapping] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [showMappingConfig, setShowMappingConfig] = useState(false);

  const activeProp = (propertiesList || []).find(p => p.firmId === activePropertyId);

  // Existing booking reference IDs for duplicate detection
  const existingIdsSet = useMemo(() => {
    const s = new Set();
    (bookings || []).forEach(b => {
      if (b.id) s.add(b.id.toLowerCase());
      if (b.manualId) s.add(b.manualId.toLowerCase());
    });
    return s;
  }, [bookings]);

  // Valid rooms set
  const validRoomsSet = useMemo(() => {
    return new Set((roomsList || []).map(r => r.toString().toLowerCase().trim()));
  }, [roomsList]);

  // Download Sample CSV Template
  const handleDownloadSampleTemplate = () => {
    const sampleHeaders = [
      'Booking ID',
      'Guest Name',
      'Phone Number',
      'Email',
      'Room Number',
      'Check In Date',
      'Check Out Date',
      'Amount Paid',
      'Payment Mode',
      'Booking Source',
      'No of Guests'
    ];

    const today = new Date();
    const todayStr = localDateStr(today);
    const nextWeek = new Date(today);
    nextWeek.setDate(nextWeek.getDate() + 4);
    const nextWeekStr = localDateStr(nextWeek);

    const sampleRows = [
      ['OYO-98241', 'Vikram Rathore', '9876543210', 'vikram@gmail.com', '101', todayStr, nextWeekStr, '4800', 'Online Pre-paid', 'OYO', '2'],
      ['OYO-98242', 'Ananya Sen', '9812345678', 'ananya@outlook.com', '202', todayStr, nextWeekStr, '3600', 'Pay at Hotel', 'OYO', '1'],
      ['BK-MMT-103', 'Rohan Mehra', '9988776655', 'rohan@yahoo.com', '301', '2026-10-01', '2026-10-04', '5400', 'UPI', 'MakeMyTrip', '3']
    ];

    const csvContent = [
      sampleHeaders.join(','),
      ...sampleRows.map(row => row.map(v => `"${v}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'sample_oyo_bookings.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Robust RFC 4180 client-side CSV parser (supports BOM, , / ; / tab delimiters, "" escapes, and apostrophes)
  const parseCSV = (rawText) => {
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    if (!text.trim()) return { headers: [], rows: [] };

    // Detect delimiter from first non-empty line outside quotes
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
    const headers = matrix[0].map((h, idx) => h || `Column ${idx + 1}`);
    const rows = [];
    for (let r = 1; r < matrix.length; r++) {
      const values = matrix[r];
      if (values.some((v) => v.length > 0)) {
        const rowObj = {};
        headers.forEach((h, idx) => {
          rowObj[h] = values[idx] ?? '';
        });
        rows.push(rowObj);
      }
    }
    return { headers, rows };
  };

  // Intelligent column auto-detector
  const detectColumns = (headers) => {
    const mapping = {
      bookingId: '',
      guestName: '',
      phone: '',
      email: '',
      room: '',
      checkIn: '',
      checkOut: '',
      amountPaid: '',
      paidVia: '',
      bookingType: '',
      guestCount: ''
    };

    const clean = str => str.toLowerCase().replace(/[^a-z0-9]/g, '');

    headers.forEach(h => {
      const c = clean(h);
      if (!mapping.bookingId && (c.includes('bookingid') || c.includes('oyoid') || c.includes('orderid') || c.includes('reference') || c.includes('resid') || c.includes('confirmation') || c.includes('refno') || c === 'id')) {
        mapping.bookingId = h;
      } else if (!mapping.guestName && (c.includes('guestname') || c.includes('customername') || c.includes('primaryguest') || c.includes('guest') || c.includes('customer') || c.includes('traveler') || c.includes('fullname') || c === 'name')) {
        mapping.guestName = h;
      } else if (!mapping.phone && (c.includes('phone') || c.includes('mobile') || c.includes('contact') || c.includes('cell') || c.includes('tel'))) {
        mapping.phone = h;
      } else if (!mapping.email && (c.includes('email') || c.includes('mail'))) {
        mapping.email = h;
      } else if (!mapping.room && (c.includes('roomno') || c.includes('roomnumber') || c.includes('suite') || c === 'room' || c.includes('allottedroom'))) {
        mapping.room = h;
      } else if (!mapping.checkIn && (c.includes('checkin') || c.includes('arrival') || c.includes('startdate') || c.includes('fromdate') || c === 'from')) {
        mapping.checkIn = h;
      } else if (!mapping.checkOut && (c.includes('checkout') || c.includes('departure') || c.includes('enddate') || c.includes('todate') || c === 'to')) {
        mapping.checkOut = h;
      } else if (!mapping.amountPaid && (c.includes('amountpaid') || c.includes('totalamount') || c.includes('bookingamount') || c.includes('sellingprice') || c.includes('payable') || c.includes('tariff') || c.includes('price') || c.includes('gross') || c === 'amount' || c === 'total' || c === 'paid')) {
        mapping.amountPaid = h;
      } else if (!mapping.paidVia && (c.includes('paidvia') || c.includes('paymentmode') || c.includes('paymentstatus') || c.includes('paymentmethod') || c.includes('paymenttype') || c.includes('paymode'))) {
        mapping.paidVia = h;
      } else if (!mapping.bookingType && (c.includes('source') || c.includes('channel') || c.includes('portal') || c.includes('bookingtype') || c === 'ota' || c.includes('platform'))) {
        mapping.bookingType = h;
      } else if (!mapping.guestCount && (c.includes('guests') || c.includes('guestcount') || c.includes('adults') || c.includes('pax') || c.includes('noofguests'))) {
        mapping.guestCount = h;
      }
    });

    return mapping;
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
    // Skip single-cell report title banners if followed by a multi-column header row
    const headerIdx = matrix.findIndex((row) => row.filter((v) => v.length > 0).length >= 2);
    const startIdx = headerIdx >= 0 ? headerIdx : 0;
    const headers = matrix[startIdx].map((h, idx) => h || `Column ${idx + 1}`);
    const rows = [];
    for (let r = startIdx + 1; r < matrix.length; r++) {
      const values = matrix[r];
      if (values.some((v) => v.length > 0)) {
        const rowObj = {};
        headers.forEach((h, idx) => {
          rowObj[h] = values[idx] ?? '';
        });
        rows.push(rowObj);
      }
    }
    return { headers, rows };
  };

  // Process File (.csv or .xlsx)
  const handleFileProcess = async (file) => {
    if (!file) return;
    setParseError('');
    setImportResult(null);

    if (/\.xls$/i.test(file.name)) {
      setCsvFile(null);
      setParsedHeaders([]);
      setParsedRows([]);
      setParseError('Legacy Excel 97-2003 (.xls) files are not supported directly. In Excel, click File > Save As > Excel Workbook (.xlsx) or CSV (.csv) and upload again.');
      return;
    }

    const isXlsxName = /\.(xlsx|xlsm)$/i.test(file.name);
    if (isXlsxName) {
      setCsvFile(file);
      try {
        const { headers, rows } = await parseXlsx(file);
        setParsedHeaders(headers);
        setParsedRows(rows);
        if (rows.length === 0) {
          setParseError('No booking rows were found in this Excel (.xlsx) file. Make sure the first sheet has a header row and at least one data row.');
        } else {
          setColumnMapping(detectColumns(headers));
        }
      } catch (err) {
        setCsvFile(null);
        setParsedHeaders([]);
        setParsedRows([]);
        setParseError(`Could not read Excel (.xlsx) file: ${err.message || 'Invalid spreadsheet format.'}`);
      }
      return;
    }

    setCsvFile(file);
    const reader = new FileReader();
    reader.onload = async (e) => {
      const text = e.target.result;
      if (typeof text === 'string' && text.startsWith('PK')) {
        try {
          const { headers, rows } = await parseXlsx(file);
          setParsedHeaders(headers);
          setParsedRows(rows);
          if (rows.length === 0) {
            setParseError('No booking rows were found in this Excel (.xlsx) file.');
          } else {
            setColumnMapping(detectColumns(headers));
          }
        } catch (err) {
          setCsvFile(null);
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
        setParseError('No booking rows were found in this CSV file. Make sure it has a header row and at least one data row.');
      } else {
        setColumnMapping(detectColumns(headers));
      }
    };
    reader.onerror = () => {
      setParseError('Unable to read the selected file. Please try another .csv or .xlsx file.');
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

  // Mapped Rows for Preview & Import
  const mappedRecords = useMemo(() => {
    const todayStr = localDateStr();
    const seenCsvRefs = new Set();

    return parsedRows.map((row, index) => {
      const refId = (row[columnMapping.bookingId] || '').trim();
      const guest = (row[columnMapping.guestName] || '').trim() || `Guest ${index + 1}`;
      const phone = (row[columnMapping.phone] || '').trim();
      const email = (row[columnMapping.email] || '').trim();
      const roomRaw = (row[columnMapping.room] || '').trim();
      const checkIn = standardizeDate(row[columnMapping.checkIn]) || todayStr;
      let checkOut = standardizeDate(row[columnMapping.checkOut]) || checkIn;
      if (checkOut < checkIn) checkOut = checkIn;
      const amount = parseFloat(String(row[columnMapping.amountPaid] || '0').replace(/[^0-9.]/g, '')) || 0;
      const paidVia = (row[columnMapping.paidVia] || 'Online Pre-paid').trim();
      const portal = (row[columnMapping.bookingType] || 'OYO').trim();
      const guests = parseInt(String(row[columnMapping.guestCount] || '1').replace(/[^0-9]/g, ''), 10) || 1;

      const refLower = refId.toLowerCase();
      const isDuplicate = Boolean(
        refId && (existingIdsSet.has(refLower) || seenCsvRefs.has(refLower))
      );
      if (refId) seenCsvRefs.add(refLower);

      const isRoomValid = Boolean(roomRaw && validRoomsSet.has(roomRaw.toLowerCase()));

      let stayCategory = 'Upcoming';
      if (checkOut < todayStr) {
        stayCategory = 'Completed';
      } else if (checkIn <= todayStr && (checkOut > todayStr || checkIn === checkOut)) {
        stayCategory = 'In-House';
      }

      return {
        manualId: refId || `EXT-${index + 101}`,
        guestName: guest,
        phone,
        email,
        room: isRoomValid ? roomRaw : '',
        rawRoom: roomRaw,
        isRoomValid,
        checkIn,
        checkOut,
        amountPaid: amount,
        totalAmount: amount,
        paidVia,
        bookingType: portal || 'OYO',
        guestCount: guests,
        stayCategory,
        isDuplicate
      };
    });
  }, [parsedRows, columnMapping, existingIdsSet, validRoomsSet]);

  const validCount = mappedRecords.filter(r => !r.isDuplicate).length;
  const duplicateCount = mappedRecords.filter(r => r.isDuplicate).length;

  // Execute Import
  const handleExecuteImport = async () => {
    if (!isRegisterOpen) {
      showWarning('Shift Register Closed', 'Please open shift register to import bookings.');
      return;
    }
    const importPayload = mappedRecords
      .filter(r => !r.isDuplicate)
      .map(r => ({
        manualId: r.manualId,
        guestName: r.guestName,
        phone: r.phone,
        email: r.email,
        room: r.room || null,
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        amountPaid: r.amountPaid,
        totalAmount: r.totalAmount,
        paidVia: r.paidVia,
        bookingType: r.bookingType,
        guestCount: r.guestCount
      }));

    if (importPayload.length === 0) {
      showWarning('No New Bookings', 'No new valid bookings to import. All rows are already registered.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await bulkImportBookings(importPayload);
      if (!res || !res.success) {
        showError('Import Failed', 'Server did not confirm the booking import.');
        return;
      }
      const importedBookings = res.importedBookings || [];
      setImportResult({
        success: true,
        importedCount: res.importedCount ?? importedBookings.length,
        skippedCount: res.skippedDuplicatesCount ?? duplicateCount,
        inHouseCount: importedBookings.filter(b => b.status === 'In-House').length,
        upcomingCount: importedBookings.filter(b => b.status === 'Upcoming').length,
        completedCount: importedBookings.filter(b => b.status === 'Completed').length
      });
      if (onImported) onImported(importedBookings);
    } catch (err) {
      showError('Import Failed', err.message || 'Error occurred while importing bookings.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="modal-overlay" {...backdropCloseProps(onClose)}>
      <div 
        className="modal-card" 
        style={{ maxWidth: '980px', width: '95%', maxHeight: '90vh', overflowY: 'auto' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="modal-header-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '18px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span className="metric-icon-badge blue" style={{ width: '32px', height: '32px' }}>
                <UploadCloud size={18} />
              </span>
              <h2 className="modal-heading" style={{ margin: 0, fontSize: '19px', fontWeight: 800 }}>
                Import External Bookings (OYO, OTA, CSV &amp; Excel)
              </h2>
              {activeProp && (
                <span style={{ fontSize: '11px', fontWeight: 800, background: '#eef2ff', color: '#4338ca', border: '1px solid #c7d2fe', borderRadius: '6px', padding: '2px 8px' }}>
                  {activeProp.propertyCode ? `[${activeProp.propertyCode}] ` : ''}{activeProp.firmName}
                </span>
              )}
            </div>
            <p style={{ margin: '4px 0 0 40px', fontSize: '13px', color: 'var(--text-secondary)' }}>
              Bulk import reservation lists exported from OYO, MakeMyTrip, Agoda, or custom spreadsheets.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Close">
            <X size={18} />
          </button>
        </div>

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
              Import Completed Successfully!
            </h3>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '8px' }}>
              <strong>{importResult.importedCount}</strong> reservation(s) added to the property
              {importResult.skippedCount > 0 && ` (${importResult.skippedCount} duplicate booking(s) skipped)`}.
            </p>
            {importResult.importedCount > 0 && (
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
                View Bookings Registry
              </button>
            </div>
          </div>
        ) : (
          /* UPLOAD & PREVIEW WORKFLOW */
          <div>
            {/* Top Toolbar: Template download & quick instructions */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '12px 16px',
              background: '#f8fafc',
              borderRadius: 'var(--radius-md)',
              border: '1px solid #e2e8f0',
              marginBottom: '18px',
              flexWrap: 'wrap',
              gap: '10px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--text-secondary)' }}>
                <FileText size={15} color="#0284c7" />
                <span>Need formatting reference? Download our pre-configured CSV template.</span>
              </div>
              <button
                type="button"
                className="btn-sub"
                onClick={handleDownloadSampleTemplate}
                style={{ padding: '6px 12px', fontSize: '12.5px', gap: '6px' }}
              >
                <Download size={14} color="#0284c7" /> Download Sample CSV Template
              </button>
            </div>

            {/* Dropzone Area */}
            {!csvFile ? (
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
                onClick={() => document.getElementById('csv-file-input').click()}
              >
                <input
                  type="file"
                  id="csv-file-input"
                  accept=".csv,.xlsx,.xlsm,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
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
                  Click to select or drag & drop CSV or Excel (.xlsx) file here
                </h4>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
                  Supports CSV and Excel (.xlsx) exports from OYO, MakeMyTrip, Agoda, Booking.com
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
                marginBottom: '18px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <CheckCircle2 size={18} color="#16a34a" />
                  <div>
                    <span style={{ fontSize: '14px', fontWeight: 700, color: '#166534' }}>
                      {csvFile.name}
                    </span>
                    <span style={{ fontSize: '12px', color: '#15803d', marginLeft: '10px' }}>
                      ({parsedRows.length} rows parsed)
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn-sub"
                    style={{ fontSize: '12px', padding: '5px 10px' }}
                    onClick={() => setShowMappingConfig(prev => !prev)}
                  >
                    <RefreshCw size={13} /> {showMappingConfig ? 'Hide Column Mapping' : 'Adjust Column Mapping'}
                  </button>
                  <button
                    type="button"
                    className="btn-sub"
                    style={{ fontSize: '12px', padding: '5px 10px', color: '#dc2626' }}
                    onClick={() => {
                      setCsvFile(null);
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
            {csvFile && showMappingConfig && (
              <div style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: 'var(--radius-md)',
                padding: '16px',
                marginBottom: '18px'
              }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b', marginBottom: '10px' }}>
                  Map CSV Columns to System Fields:
                </div>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
                  gap: '10px'
                }}>
                  {[
                    { key: 'bookingId', label: 'Booking Ref ID' },
                    { key: 'guestName', label: 'Guest Name *' },
                    { key: 'phone', label: 'Phone Number' },
                    { key: 'email', label: 'Email' },
                    { key: 'room', label: 'Suite / Room No' },
                    { key: 'checkIn', label: 'Check-in Date *' },
                    { key: 'checkOut', label: 'Check-out Date *' },
                    { key: 'amountPaid', label: 'Amount Paid' },
                    { key: 'paidVia', label: 'Payment Mode' },
                    { key: 'bookingType', label: 'Channel / Source' },
                    { key: 'guestCount', label: 'Guest Count' }
                  ].map(({ key, label }) => (
                    <div key={key}>
                      <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: '3px' }}>
                        {label}
                      </label>
                      <select
                        className="form-select"
                        style={{ fontSize: '12px', padding: '4px 8px', width: '100%' }}
                        value={columnMapping[key] || ''}
                        onChange={(e) => setColumnMapping(prev => ({ ...prev, [key]: e.target.value }))}
                      >
                        <option value="">(None / Skip)</option>
                        {parsedHeaders.map(h => (
                          <option key={h} value={h}>{h}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* LIVE PREVIEW TABLE */}
            {csvFile && parsedRows.length > 0 && (
              <div>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '10px'
                }}>
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
                    Previewing {mappedRecords.length} Records:
                    <span style={{ marginLeft: '10px', fontSize: '12px', fontWeight: 600, color: '#16a34a' }}>
                      ● {validCount} Ready to Import
                    </span>
                    {duplicateCount > 0 && (
                      <span style={{ marginLeft: '10px', fontSize: '12px', fontWeight: 600, color: '#b45309' }}>
                        ● {duplicateCount} Existing Duplicates (Skipped)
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
                  <table className="table" style={{ margin: 0, fontSize: '12.5px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', position: 'sticky', top: 0, zIndex: 1 }}>
                        <th style={{ padding: '8px 12px' }}>Status</th>
                        <th style={{ padding: '8px 12px' }}>Ref ID</th>
                        <th style={{ padding: '8px 12px' }}>Guest</th>
                        <th style={{ padding: '8px 12px' }}>Contact</th>
                        <th style={{ padding: '8px 12px' }}>Room</th>
                        <th style={{ padding: '8px 12px' }}>Check-in</th>
                        <th style={{ padding: '8px 12px' }}>Check-out</th>
                        <th style={{ padding: '8px 12px' }}>Amount</th>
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
                          <td style={{ padding: '8px 12px', color: 'var(--text-secondary)' }}>
                            {r.phone || '—'}
                          </td>
                          <td style={{ padding: '8px 12px' }}>
                            {r.isRoomValid ? (
                              <span style={{ fontWeight: 700, color: '#047857' }}>
                                Suite {r.room}
                              </span>
                            ) : (
                              <span style={{ color: '#64748b', fontSize: '11px' }} title="Room will be assigned on front-desk arrival">
                                Unallotted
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
                            {formatCurrency(r.amountPaid)}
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
                    title={!isRegisterOpen ? 'Shift Register is Closed' : 'Import verified bookings'}
                    style={{ padding: '10px 22px' }}
                  >
                    {isLoading ? (
                      'Importing Bookings...'
                    ) : (
                      <>Import {validCount} Bookings <ArrowRight size={16} /></>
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
