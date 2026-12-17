import React, { useState } from 'react';
import { 
  Sparkles, 
  BedDouble, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  RefreshCw, 
  User, 
  Check
} from 'lucide-react';
import { useHotel } from '../../context/HotelContext';
import { api } from '../../services/api';
import { showSuccess, showError, showWarning } from '../../utils/toast';
import './HousekeepingBoard.css';

export const HousekeepingBoard = () => {
  const { roomsDetails, bookings, refreshPropertyData, isRegisterOpen } = useHotel();
  const [isUpdating, setIsUpdating] = useState({});

  // Correlate rooms with current occupants
  const roomOccupantMap = new Map();
  (bookings || []).forEach(b => {
    if (!b.isHidden && b.room && (b.status === 'In-House' || b.status === 'Checked-In')) {
      roomOccupantMap.set(b.room.trim(), b);
    }
  });

  const roomsWithState = (roomsDetails || []).map(r => {
    const occupant = roomOccupantMap.get(r.roomNumber);
    const rawClean = r.cleanlinessStatus || (r.isOccupied ? 'Occupied Dirty' : 'Clean');
    return {
      ...r,
      occupant,
      cleanlinessStatus: rawClean
    };
  });

  const handleUpdateStatus = async (roomNumber, nextStatus) => {
    if (!isRegisterOpen) {
      showWarning('Shift Register Closed', 'Please open shift register to modify room status.');
      return;
    }

    setIsUpdating(prev => ({ ...prev, [roomNumber]: true }));
    try {
      await api.updateRoomCleanliness(roomNumber, nextStatus);
      showSuccess(`Room ${roomNumber} updated`, `Cleanliness status changed to ${nextStatus}.`);
      await refreshPropertyData();
    } catch (err) {
      showError('Status Update Failed', err.message || 'Could not update room cleanliness.');
    } finally {
      setIsUpdating(prev => ({ ...prev, [roomNumber]: false }));
    }
  };

  // Group rooms by status category
  const columns = [
    {
      id: 'turnover',
      title: 'Cleaning in Progress',
      subtitle: 'Turnover & deep-cleaning underway',
      icon: Clock,
      color: 'turnover',
      rooms: roomsWithState.filter(r => r.cleanlinessStatus === 'Cleaning in Progress')
    },
    {
      id: 'dirty',
      title: 'Occupied Dirty',
      subtitle: 'In-house guests requiring daily housekeeping',
      icon: AlertTriangle,
      color: 'dirty',
      rooms: roomsWithState.filter(r => r.cleanlinessStatus === 'Occupied Dirty')
    },
    {
      id: 'inspection',
      title: 'Needs Inspection',
      subtitle: 'Cleaned, awaiting supervisor check',
      icon: Sparkles,
      color: 'inspection',
      rooms: roomsWithState.filter(r => r.cleanlinessStatus === 'Inspected')
    },
    {
      id: 'clean',
      title: 'Clean & Inspected',
      subtitle: 'Ready for immediate guest check-in',
      icon: CheckCircle2,
      color: 'clean',
      rooms: roomsWithState.filter(r => r.cleanlinessStatus === 'Clean')
    }
  ];

  return (
    <div className="housekeeping-container">
      {/* Page Header */}
      <div className="housekeeping-header">
        <div>
          <h1 className="housekeeping-title">
            <Sparkles size={22} className="housekeeping-title-icon" />
            Housekeeping & Cleanliness Operations
          </h1>
          <p className="housekeeping-subtitle">
            Live room cleanliness board. Track turnovers, daily cleans, and inspect suites before guest arrival.
          </p>
        </div>

        <div className="housekeeping-actions">
          <button 
            className="housekeeping-refresh-btn" 
            onClick={() => refreshPropertyData()}
            title="Refresh room statuses"
          >
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      {/* Summary KPI Counters */}
      <div className="housekeeping-stats-row">
        <div className="hk-stat-card turnover">
          <span className="hk-stat-label">In Turnover</span>
          <span className="hk-stat-val">{columns[0].rooms.length}</span>
        </div>
        <div className="hk-stat-card dirty">
          <span className="hk-stat-label">Occupied Dirty</span>
          <span className="hk-stat-val">{columns[1].rooms.length}</span>
        </div>
        <div className="hk-stat-card inspection">
          <span className="hk-stat-label">Awaiting Inspection</span>
          <span className="hk-stat-val">{columns[2].rooms.length}</span>
        </div>
        <div className="hk-stat-card clean">
          <span className="hk-stat-label">Clean & Ready</span>
          <span className="hk-stat-val">{columns[3].rooms.length}</span>
        </div>
      </div>

      {/* Kanban Board Layout */}
      <div className="housekeeping-board">
        {columns.map(col => {
          const Icon = col.icon;
          return (
            <div key={col.id} className={`hk-column ${col.color}`}>
              <div className="hk-column-header">
                <div className="hk-column-title-group">
                  <Icon size={16} className="hk-col-icon" />
                  <span className="hk-column-title">{col.title}</span>
                </div>
                <span className="hk-column-count">{col.rooms.length}</span>
              </div>
              <p className="hk-column-subtitle">{col.subtitle}</p>

              <div className="hk-room-cards-list">
                {col.rooms.length === 0 ? (
                  <div className="hk-empty-state">
                    No rooms currently in this state.
                  </div>
                ) : (
                  col.rooms.map(room => {
                    const loading = isUpdating[room.roomNumber];

                    return (
                      <div key={room.roomNumber} className="hk-room-card">
                        <div className="hk-card-top">
                          <div className="hk-card-room-badge">
                            <BedDouble size={14} />
                            <span>Room {room.roomNumber}</span>
                          </div>
                          <span className="hk-card-type">{room.roomType || 'Standard'}</span>
                        </div>

                        {room.occupant ? (
                          <div className="hk-card-occupant">
                            <User size={13} />
                            <span>Guest: <strong>{room.occupant.guestName}</strong></span>
                          </div>
                        ) : (
                          <div className="hk-card-vacant">
                            <span>Vacant</span>
                          </div>
                        )}

                        {/* Quick 1-tap transition buttons */}
                        <div className="hk-card-actions">
                          {room.cleanlinessStatus !== 'Cleaning in Progress' && (
                            <button
                              className="hk-action-btn turnover"
                              onClick={() => handleUpdateStatus(room.roomNumber, 'Cleaning in Progress')}
                              disabled={loading || !isRegisterOpen}
                              title="Begin turnover cleaning"
                            >
                              Start Cleaning
                            </button>
                          )}

                          {room.cleanlinessStatus === 'Cleaning in Progress' && (
                            <button
                              className="hk-action-btn inspection"
                              onClick={() => handleUpdateStatus(room.roomNumber, 'Inspected')}
                              disabled={loading || !isRegisterOpen}
                              title="Mark cleaned, ready for supervisor check"
                            >
                              Ready for Inspection
                            </button>
                          )}

                          {room.cleanlinessStatus !== 'Clean' && (
                            <button
                              className="hk-action-btn clean"
                              onClick={() => handleUpdateStatus(room.roomNumber, 'Clean')}
                              disabled={loading || !isRegisterOpen}
                              title="Mark fully clean and ready for check-in"
                            >
                              <Check size={13} /> Mark Clean
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default HousekeepingBoard;
