import React, { useState, useMemo } from 'react';
import { 
  ChevronLeft, 
  ChevronRight, 
  Calendar, 
  Plus, 
  BedDouble, 
  User, 
  Phone, 
  Clock
} from 'lucide-react';
import { useHotel } from '../../context/HotelContext';
import { localDateStr } from '../../utils/formatters';
import './TapeChart.css';

const parseLocalDate = (ymd) => {
  if (!ymd) return new Date();
  const [y, m, d] = ymd.split('T')[0].split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

export const TapeChart = () => {
  const { 
    roomsList, 
    roomsDetails, 
    bookings, 
    navigateToCreateBooking, 
    openNewBookingModal,
    isRegisterOpen 
  } = useHotel();

  // Number of days to display in the Gantt grid (14, 21, or 28)
  const [viewDays, setViewDays] = useState(14);

  // Start date for the view (defaults to local today)
  const [startDateStr, setStartDateStr] = useState(() => localDateStr());

  const [hoveredBooking, setHoveredBooking] = useState(null);
  const [hoverCoords, setHoverCoords] = useState({ x: 0, y: 0 });

  // Generate date array for the header using local calendar dates
  const timelineDates = useMemo(() => {
    const dates = [];
    const base = parseLocalDate(startDateStr);
    const todayIso = localDateStr();
    for (let i = 0; i < viewDays; i++) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      const iso = localDateStr(d);
      const dayName = d.toLocaleDateString('en-US', { weekday: 'short' });
      const dayNum = d.getDate();
      const monthName = d.toLocaleDateString('en-US', { month: 'short' });
      dates.push({
        iso,
        dayName,
        dayNum,
        monthName,
        isWeekend: d.getDay() === 0 || d.getDay() === 6,
        isToday: iso === todayIso
      });
    }
    return dates;
  }, [startDateStr, viewDays]);

  // Navigate dates
  const handlePrevDays = () => {
    const base = parseLocalDate(startDateStr);
    base.setDate(base.getDate() - 7);
    setStartDateStr(localDateStr(base));
  };

  const handleNextDays = () => {
    const base = parseLocalDate(startDateStr);
    base.setDate(base.getDate() + 7);
    setStartDateStr(localDateStr(base));
  };

  const handleJumpToToday = () => {
    setStartDateStr(localDateStr());
  };

  // Rooms list sorted numerically
  const sortedRooms = useMemo(() => {
    const detailsMap = new Map((roomsDetails || []).map(r => [r.roomNumber, r]));
    return (roomsList || []).map(r => {
      const num = typeof r === 'object' ? (r.roomNumber || r.number) : r;
      const details = detailsMap.get(num) || {};
      return {
        number: num,
        type: details.roomType || 'Standard',
        isStaffRoom: details.isStaffRoom || false,
        cleanlinessStatus: details.cleanlinessStatus || (details.isOccupied ? 'Occupied Dirty' : 'Clean')
      };
    }).sort((a, b) => {
      const aNum = parseInt(a.number, 10);
      const bNum = parseInt(b.number, 10);
      return (!isNaN(aNum) && !isNaN(bNum)) ? aNum - bNum : a.number.localeCompare(b.number);
    });
  }, [roomsList, roomsDetails]);

  // Map bookings to their room and date span within the visible timeline
  const timelineStart = timelineDates[0]?.iso;
  const timelineEnd = timelineDates[timelineDates.length - 1]?.iso;

  const roomBookingsMap = useMemo(() => {
    const map = new Map();
    (bookings || []).forEach(b => {
      if (b.isHidden || !b.room || b.status === 'Cancelled' || b.status === 'Archived') return;
      const roomNum = b.room.trim();
      const bIn = b.checkIn ? b.checkIn.split('T')[0] : '';
      const bOut = b.checkOut ? b.checkOut.split('T')[0] : '';

      if (!bIn || !bOut) return;
      // Check if booking overlaps visible range
      if (bOut < timelineStart || bIn > timelineEnd) return;

      if (!map.has(roomNum)) {
        map.set(roomNum, []);
      }
      map.get(roomNum).push(b);
    });
    return map;
  }, [bookings, timelineStart, timelineEnd]);

  // Handle cell click to create booking
  const handleCellClick = (room, dateStr) => {
    if (!isRegisterOpen || room.isStaffRoom) return;
    const base = parseLocalDate(dateStr);
    base.setDate(base.getDate() + 1);
    const checkOutStr = localDateStr(base);

    navigateToCreateBooking({
      room: room.number,
      checkIn: dateStr,
      checkOut: checkOutStr
    });
  };

  // Hover card handlers
  const handleMouseEnterBar = (e, b) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setHoverCoords({
      x: rect.left + rect.width / 2,
      y: rect.top - 8
    });
    setHoveredBooking(b);
  };

  const handleMouseLeaveBar = () => {
    setHoveredBooking(null);
  };

  return (
    <div className="tape-chart-container">
      {/* Tape Chart Top Controls */}
      <div className="tape-chart-header">
        <div className="tape-chart-title-area">
          <div className="tape-chart-title">
            <Calendar size={20} className="tape-chart-title-icon" />
            <h2>Front Desk Reservation Tape Chart</h2>
          </div>
          <p className="tape-chart-subtitle">
            Interactive visual room rack Gantt chart. Click any vacant cell to initiate instant stay registration.
          </p>
        </div>

        <div className="tape-chart-controls">
          <div className="tape-chart-btn-group">
            <button className="tape-btn" onClick={handlePrevDays} title="Back 7 days">
              <ChevronLeft size={16} /> -7d
            </button>
            <button className="tape-btn today-btn" onClick={handleJumpToToday}>
              Today
            </button>
            <button className="tape-btn" onClick={handleNextDays} title="Forward 7 days">
              +7d <ChevronRight size={16} />
            </button>
          </div>

          <div className="tape-chart-range-picker">
            <input 
              type="date" 
              value={startDateStr} 
              onChange={(e) => setStartDateStr(e.target.value)}
              className="tape-date-input"
            />
          </div>

          <div className="tape-chart-view-toggle">
            {[14, 21, 28].map(days => (
              <button 
                key={days} 
                className={`tape-toggle-btn ${viewDays === days ? 'active' : ''}`}
                onClick={() => setViewDays(days)}
              >
                {days}d
              </button>
            ))}
          </div>

          <button 
            className="tape-new-stay-btn" 
            onClick={() => navigateToCreateBooking()}
            disabled={!isRegisterOpen}
            title={isRegisterOpen ? 'Open New Stay Registration' : 'Shift Register Closed'}
          >
            <Plus size={16} /> New Stay
          </button>
        </div>
      </div>

      {/* Legend & Cleanliness Status Filter */}
      <div className="tape-chart-legend">
        <div className="legend-item"><span className="legend-dot in-house" /> In-House Active</div>
        <div className="legend-item"><span className="legend-dot upcoming" /> Confirmed / Upcoming</div>
        <div className="legend-item"><span className="legend-dot unpaid" /> Payment Pending</div>
        <div className="legend-item"><span className="legend-dot clean" /> Clean & Ready</div>
        <div className="legend-item"><span className="legend-dot dirty" /> Occupied Dirty</div>
        <div className="legend-item"><span className="legend-dot turnover" /> Turnover In Progress</div>
      </div>

      {/* Main Gantt Grid Scroll Container */}
      <div className="tape-grid-wrapper">
        <div className="tape-grid-table">
          {/* Header Row: Room Label Column + Date Columns */}
          <div className="tape-grid-header-row">
            <div className="tape-room-col-header">
              <span>Room Suite</span>
            </div>
            <div className="tape-dates-header-container">
              {timelineDates.map(date => (
                <div 
                  key={date.iso} 
                  className={`tape-date-header-cell ${date.isToday ? 'is-today' : ''} ${date.isWeekend ? 'is-weekend' : ''}`}
                >
                  <span className="tape-header-dayname">{date.dayName}</span>
                  <span className="tape-header-daynum">{date.dayNum}</span>
                  <span className="tape-header-month">{date.monthName}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Room Rows */}
          <div className="tape-grid-body">
            {sortedRooms.map(room => {
              const roomBookings = roomBookingsMap.get(room.number) || [];

              return (
                <div key={room.number} className="tape-room-row">
                  {/* Sticky Room Label */}
                  <div className="tape-room-label-cell">
                    <div className="tape-room-num-row">
                      <BedDouble size={14} className="tape-room-icon" />
                      <span className="tape-room-num">Room {room.number}</span>
                    </div>
                    <div className="tape-room-meta-row">
                      <span className="tape-room-type">{room.type}</span>
                      <span className={`tape-cleanliness-pill ${room.cleanlinessStatus.toLowerCase().replace(/\s+/g, '-')}`}>
                        {room.cleanlinessStatus}
                      </span>
                    </div>
                  </div>

                  {/* Date Grid Cells for this Room */}
                  <div className="tape-room-dates-track">
                    {/* Background Day Cells */}
                    {timelineDates.map(date => (
                      <div
                        key={date.iso}
                        className={`tape-cell ${date.isToday ? 'is-today' : ''} ${date.isWeekend ? 'is-weekend' : ''}`}
                        onClick={() => handleCellClick(room, date.iso)}
                        title={room.isStaffRoom ? `Room ${room.number} is a staff room` : `Click to book Room ${room.number} starting ${date.iso}`}
                      />
                    ))}

                    {/* Reservation Bars Layer */}
                    {roomBookings.map(b => {
                      const bIn = b.checkIn.split('T')[0];
                      const bOut = b.checkOut.split('T')[0];

                      // Calculate start column index and duration
                      const startIndex = timelineDates.findIndex(d => d.iso === bIn);
                      const endIndex = timelineDates.findIndex(d => d.iso === bOut);

                      let visibleStart = startIndex !== -1 ? startIndex : 0;
                      let visibleEnd = endIndex !== -1 ? endIndex : timelineDates.length;

                      // If checkIn was before timeline, bar starts at 0
                      if (bIn < timelineStart) visibleStart = 0;
                      // If checkOut is after timeline, bar extends to end
                      if (bOut > timelineEnd) visibleEnd = timelineDates.length;

                      const spanColumns = Math.max(1, visibleEnd - visibleStart);
                      const cellWidthPercent = 100 / viewDays;
                      const leftPercent = visibleStart * cellWidthPercent;
                      const widthPercent = spanColumns * cellWidthPercent;

                      const isPaid = (parseFloat(b.amountPaid || 0) >= parseFloat(b.totalAmount || b.amountPaid || 0)) && b.paidVia !== 'Pending';
                      const barClass = b.status === 'In-House' 
                        ? 'in-house' 
                        : (!isPaid ? 'payment-pending' : 'upcoming');

                      return (
                        <div
                          key={b.id}
                          className={`tape-booking-bar ${barClass}`}
                          style={{
                            left: `${leftPercent}%`,
                            width: `calc(${widthPercent}% - 4px)`,
                          }}
                          onMouseEnter={(e) => handleMouseEnterBar(e, b)}
                          onMouseLeave={handleMouseLeaveBar}
                          onClick={() => openNewBookingModal(b)}
                        >
                          <div className="tape-bar-content">
                            <span className="tape-bar-guest">{b.guestName || 'Guest'}</span>
                            <span className="tape-bar-nights">({b.nights || 1}n)</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Floating Hover Card Tooltip */}
      {hoveredBooking && (
        <div 
          className="tape-hover-tooltip"
          style={{
            left: `${hoverCoords.x}px`,
            top: `${hoverCoords.y}px`
          }}
        >
          <div className="tape-tooltip-header">
            <User size={14} />
            <span className="tape-tooltip-name">{hoveredBooking.guestName || 'Unnamed Guest'}</span>
            <span className={`tape-tooltip-badge ${hoveredBooking.status.toLowerCase()}`}>{hoveredBooking.status}</span>
          </div>
          <div className="tape-tooltip-body">
            <div className="tape-tooltip-row">
              <Phone size={12} />
              <span>{hoveredBooking.phone || 'No phone'}</span>
            </div>
            <div className="tape-tooltip-row">
              <Calendar size={12} />
              <span>{hoveredBooking.checkIn?.split('T')[0]} to {hoveredBooking.checkOut?.split('T')[0]}</span>
            </div>
            <div className="tape-tooltip-row">
              <Clock size={12} />
              <span>Ref: {hoveredBooking.manualId || hoveredBooking.id} • {hoveredBooking.paidVia || 'Cash'}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TapeChart;
