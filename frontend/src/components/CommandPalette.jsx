import React, { useEffect } from 'react';
import { Command } from 'cmdk';
import { 
  Search, 
  LayoutDashboard, 
  BookOpen, 
  Receipt, 
  FileText, 
  IdCard, 
  Download, 
  Settings, 
  Plus, 
  Lock, 
  Unlock, 
  User, 
  BedDouble,
  Calendar,
  Sparkles,
  Moon
} from 'lucide-react';
import { useHotel } from '../context/HotelContext';
import { useUIStore } from '../stores/useUIStore';
import { api } from '../services/api';
import { showSuccess, showError } from '../utils/toast';
import './CommandPalette.css';

export const CommandPalette = () => {
  const { 
    bookings, 
    roomsList, 
    setActiveTab, 
    navigateToCreateBooking, 
    isRegisterOpen, 
    toggleRegisterStatus,
    canAccess,
    refreshPropertyData
  } = useHotel();

  const { isCommandPaletteOpen, closeCommandPalette, toggleCommandPalette } = useUIStore();

  // Keyboard shortcut listener: Ctrl+K or Cmd+K
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        toggleCommandPalette();
      }
      if (e.key === 'Escape' && isCommandPaletteOpen) {
        closeCommandPalette();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCommandPaletteOpen, toggleCommandPalette, closeCommandPalette]);

  if (!isCommandPaletteOpen) return null;

  const handleSelectTab = (tab) => {
    setActiveTab(tab);
    closeCommandPalette();
  };

  const handleSelectBooking = (booking) => {
    if (booking?.status === 'Draft') {
      sessionStorage.setItem('bookingsStartTab', 'drafts');
    } else if (booking?.status === 'Upcoming' || booking?.status === 'Confirmed') {
      sessionStorage.setItem('bookingsStartTab', 'upcoming');
    } else if (booking?.status === 'In-House' || booking?.status === 'Checked-In') {
      sessionStorage.setItem('bookingsStartTab', 'in-house');
    } else {
      sessionStorage.setItem('bookingsStartTab', 'all');
    }
    if (booking?.guestName) {
      sessionStorage.setItem('bookingsSearchTerm', booking.guestName);
    }
    setActiveTab('bookings');
    closeCommandPalette();
  };

  const handleNewBooking = () => {
    closeCommandPalette();
    navigateToCreateBooking();
  };

  const handleToggleRegister = () => {
    closeCommandPalette();
    toggleRegisterStatus();
  };

  const handleNightAudit = async () => {
    closeCommandPalette();
    try {
      const res = await api.runNightAudit();
      showSuccess('Night Audit Completed', res.message || 'Overdue stays reconciled.');
      refreshPropertyData();
    } catch (err) {
      showError('Night Audit Failed', err.message || 'Could not execute night audit.');
    }
  };

  // Recent in-house & upcoming reservations for quick search
  const visibleBookings = (bookings || [])
    .filter(b => !b.isHidden && !b.isConfidential && ['In-House', 'Checked-In', 'Upcoming', 'Confirmed', 'Draft'].includes(b.status))
    .slice(0, 15);

  return (
    <div className="cmd-backdrop" onClick={closeCommandPalette}>
      <div className="cmd-dialog-container" onClick={(e) => e.stopPropagation()}>
        <Command label="Front Desk Command Palette" className="cmd-root">
          <div className="cmd-input-header">
            <Search size={18} className="cmd-search-icon" />
            <Command.Input 
              placeholder="Search guests, room numbers, quick actions, or pages... (Esc to close)" 
              className="cmd-input"
              autoFocus
            />
            <button className="cmd-close-btn" onClick={closeCommandPalette} type="button">
              <kbd>Esc</kbd>
            </button>
          </div>

          <Command.List className="cmd-list">
            <Command.Empty className="cmd-empty">
              No matching rooms, guests, or actions found.
            </Command.Empty>

            {/* Front Desk Quick Actions */}
            <Command.Group heading="Front Desk Actions" className="cmd-group">
              <Command.Item 
                onSelect={handleNewBooking}
                className="cmd-item"
              >
                <div className="cmd-item-icon amber">
                  <Plus size={16} />
                </div>
                <div className="cmd-item-info">
                  <span className="cmd-item-title">New Stay Registration</span>
                  <span className="cmd-item-desc">Create walk-in or advance booking</span>
                </div>
                <span className="cmd-badge primary">Action</span>
              </Command.Item>

              <Command.Item 
                onSelect={handleToggleRegister}
                className="cmd-item"
              >
                <div className={`cmd-item-icon ${isRegisterOpen ? 'rose' : 'emerald'}`}>
                  {isRegisterOpen ? <Lock size={16} /> : <Unlock size={16} />}
                </div>
                <div className="cmd-item-info">
                  <span className="cmd-item-title">
                    {isRegisterOpen ? 'Close Shift Register' : 'Open Shift Register'}
                  </span>
                  <span className="cmd-item-desc">
                    {isRegisterOpen ? 'Lock portal into view-only mode for handover' : 'Unlock full front desk operational actions'}
                  </span>
                </div>
                <span className={`cmd-badge ${isRegisterOpen ? 'warning' : 'success'}`}>
                  {isRegisterOpen ? 'Currently Open' : 'Currently Closed'}
                </span>
              </Command.Item>

              <Command.Item 
                onSelect={handleNightAudit}
                className="cmd-item"
              >
                <div className="cmd-item-icon blue">
                  <Moon size={16} />
                </div>
                <div className="cmd-item-info">
                  <span className="cmd-item-title">Run Night Audit Reconciliation</span>
                  <span className="cmd-item-desc">Reconcile overdue checkouts and calculate end-of-day balances</span>
                </div>
                <span className="cmd-badge neutral">Audit</span>
              </Command.Item>
            </Command.Group>

            {/* Navigation Destinations */}
            <Command.Group heading="Navigation" className="cmd-group">
              <Command.Item onSelect={() => handleSelectTab('overview')} className="cmd-item">
                <div className="cmd-item-icon">
                  <LayoutDashboard size={16} />
                </div>
                <span className="cmd-item-title">Overview Dashboard</span>
              </Command.Item>

              <Command.Item onSelect={() => handleSelectTab('tape-chart')} className="cmd-item">
                <div className="cmd-item-icon amber">
                  <Calendar size={16} />
                </div>
                <span className="cmd-item-title">Reservation Tape Chart (Gantt Rack)</span>
              </Command.Item>

              <Command.Item onSelect={() => handleSelectTab('housekeeping')} className="cmd-item">
                <div className="cmd-item-icon blue">
                  <Sparkles size={16} />
                </div>
                <span className="cmd-item-title">Housekeeping Cleanliness Board</span>
              </Command.Item>

              {canAccess('bookings') && (
                <Command.Item onSelect={() => handleSelectTab('bookings')} className="cmd-item">
                  <div className="cmd-item-icon">
                    <BookOpen size={16} />
                  </div>
                  <span className="cmd-item-title">Bookings & Reservations</span>
                </Command.Item>
              )}

              {canAccess('expenses') && (
                <Command.Item onSelect={() => handleSelectTab('expenses')} className="cmd-item">
                  <div className="cmd-item-icon">
                    <Receipt size={16} />
                  </div>
                  <span className="cmd-item-title">Daily Expenses & Outflows</span>
                </Command.Item>
              )}

              {canAccess('bills') && (
                <Command.Item onSelect={() => handleSelectTab('bills')} className="cmd-item">
                  <div className="cmd-item-icon">
                    <FileText size={16} />
                  </div>
                  <span className="cmd-item-title">Bills & Add-on Folios</span>
                </Command.Item>
              )}

              {canAccess('guest_ids') && (
                <Command.Item onSelect={() => handleSelectTab('guest-ids')} className="cmd-item">
                  <div className="cmd-item-icon">
                    <IdCard size={16} />
                  </div>
                  <span className="cmd-item-title">Guest ID Cards Archive</span>
                </Command.Item>
              )}

              {canAccess('reports') && (
                <Command.Item onSelect={() => handleSelectTab('reports')} className="cmd-item">
                  <div className="cmd-item-icon">
                    <Download size={16} />
                  </div>
                  <span className="cmd-item-title">Reports & Export Data</span>
                </Command.Item>
              )}

              <Command.Item onSelect={() => handleSelectTab('settings')} className="cmd-item">
                <div className="cmd-item-icon">
                  <Settings size={16} />
                </div>
                <span className="cmd-item-title">Settings & System Controls</span>
              </Command.Item>
            </Command.Group>

            {/* In-House & Active Guests */}
            {visibleBookings.length > 0 && (
              <Command.Group heading="Active Guests & Bookings" className="cmd-group">
                {visibleBookings.map((b) => (
                  <Command.Item 
                    key={b.id} 
                    value={`${b.guestName || ''} ${b.phone || ''} ${b.room || ''} ${b.bookingId || ''} ${b.manualBookingId || ''}`}
                    onSelect={() => handleSelectBooking(b)} 
                    className="cmd-item"
                  >
                    <div className="cmd-item-icon blue">
                      <User size={16} />
                    </div>
                    <div className="cmd-item-info">
                      <div className="cmd-item-title-row">
                        <span className="cmd-item-title">{b.guestName || 'Unnamed Guest'}</span>
                        <span className="cmd-room-badge">Room {b.room || 'Unassigned'}</span>
                      </div>
                      <span className="cmd-item-desc">
                        {b.phone ? `Phone: ${b.phone} • ` : ''}
                        Status: {b.status} • Stay: {b.checkIn?.split('T')[0]} to {b.checkOut?.split('T')[0]}
                      </span>
                    </div>
                    <span className="cmd-badge neutral">{b.status}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Room Inventory */}
            {roomsList && roomsList.length > 0 && (
              <Command.Group heading="Room Suite Inventory" className="cmd-group">
                {roomsList.map((room) => {
                  const roomNumber = typeof room === 'object' ? (room.roomNumber || room.number) : room;
                  const roomType = typeof room === 'object' ? room.type : 'Standard Room';
                  return (
                    <Command.Item
                      key={String(roomNumber)}
                      value={`Room ${roomNumber} ${roomType}`}
                      onSelect={() => handleSelectTab('overview')}
                      className="cmd-item"
                    >
                      <div className="cmd-item-icon">
                        <BedDouble size={16} />
                      </div>
                      <div className="cmd-item-info">
                        <span className="cmd-item-title">Room {roomNumber}</span>
                        <span className="cmd-item-desc">{roomType || 'Standard Room'}</span>
                      </div>
                      <span className="cmd-badge neutral">View Rack</span>
                    </Command.Item>
                  );
                })}
              </Command.Group>
            )}
          </Command.List>

          <div className="cmd-footer">
            <div className="cmd-footer-keys">
              <span><kbd>↑</kbd> <kbd>↓</kbd> to navigate</span>
              <span><kbd>↵</kbd> to select</span>
              <span><kbd>Esc</kbd> to close</span>
            </div>
            <div className="cmd-footer-brand">
              Aszen Front Desk OS
            </div>
          </div>
        </Command>
      </div>
    </div>
  );
};
