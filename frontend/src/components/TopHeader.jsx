import React, { useState, useEffect, useRef } from 'react';
import { useHotel } from '../context/HotelContext';
import { useUIStore } from '../stores/useUIStore';
import { localDateStr } from '../utils/formatters';
import { 
  Search, 
  Calendar, 
  Sun, 
  Bell, 
  ChevronDown, 
  LogOut, 
  Settings, 
  BedDouble, 
  CheckCircle2, 
  Clock,
  AlertCircle,
  AlertTriangle
} from 'lucide-react';

export const TopHeader = () => {
  const { 
    currentUser, 
    bookings, 
    setActiveTab, 
    logout,
    isServerConnected
  } = useHotel();

  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(1);
  const [hasDismissedNotifications, setHasDismissedNotifications] = useState(false);

  const notificationRef = useRef(null);
  const profileRef = useRef(null);

  // Close popovers on Escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowNotifications(false);
        setShowProfileMenu(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Click outside handlers
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (notificationRef.current && !notificationRef.current.contains(e.target)) {
        setShowNotifications(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setShowProfileMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const [weatherData, setWeatherData] = useState({
    city: 'Bengaluru',
    temp: '29°C',
    condition: 'Partly Cloudy'
  });

  // Dynamic live weather fetching for Bengaluru / Geolocation
  useEffect(() => {
    let isMounted = true;

    const fetchWeather = async (lat, lon, cityName) => {
      try {
        const res = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current_weather=true`
        );
        if (!res.ok) return;
        const data = await res.json();
        const cw = data.current_weather;
        if (!cw) return;

        const tempC = Math.round(cw.temperature);
        const code = cw.weathercode;
        let cond = 'Clear';
        if (code === 0) cond = 'Clear';
        else if (code <= 3) cond = 'Partly Cloudy';
        else if (code <= 48) cond = 'Foggy';
        else if (code <= 67) cond = 'Rain';
        else if (code <= 82) cond = 'Showers';
        else if (code <= 99) cond = 'Thunderstorm';

        if (isMounted) {
          setWeatherData({
            city: cityName || 'Bengaluru',
            temp: `${tempC}°C`,
            condition: cond
          });
        }
      } catch (err) {
        console.warn('Weather fetch warning:', err);
      }
    };

    // Try HTML5 Geolocation with fallback to Bengaluru coordinates (12.9716, 77.5946)
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const { latitude, longitude } = pos.coords;
          let detectedCity = 'Bengaluru';
          try {
            const geoRes = await fetch(
              `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`
            );
            if (geoRes.ok) {
              const geoJson = await geoRes.json();
              detectedCity = geoJson.city || geoJson.locality || geoJson.principalSubdivision || 'Bengaluru';
            }
          } catch {
            detectedCity = 'Bengaluru';
          }
          fetchWeather(latitude, longitude, detectedCity);
        },
        () => {
          fetchWeather(12.9716, 77.5946, 'Bengaluru');
        },
        { timeout: 6000 }
      );
    } else {
      fetchWeather(12.9716, 77.5946, 'Bengaluru');
    }

    return () => {
      isMounted = false;
    };
  }, []);

  // Format today's date
  const now = new Date();
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const formattedToday = `${now.getDate()} ${monthNames[now.getMonth()]} ${now.getFullYear()}, ${dayNames[now.getDay()]}`;
  const todayDateStr = localDateStr(now);

  // Live Overdue & Operational Notifications
  const overdueBookings = (bookings || []).filter(b => {
    if (b.isHidden) return false;
    const outDate = b.checkOut ? b.checkOut.split('T')[0] : '';
    return outDate && outDate < todayDateStr && (b.status === 'In-House' || b.computedStatus === 'In-House');
  });

  const dueTodayBookings = (bookings || []).filter(b => {
    if (b.isHidden) return false;
    const outDate = b.checkOut ? b.checkOut.split('T')[0] : '';
    return outDate === todayDateStr && b.status === 'In-House';
  });

  // Unpaid Stays in house (Requirement 7)
  const unpaidBookings = (bookings || []).filter(b => {
    if (b.isHidden || b.status === 'Completed' || b.status === 'Archived' || b.status === 'Cancelled') return false;
    const paid = parseFloat(b.amountPaid || 0);
    const total = parseFloat(b.totalAmount || b.amountPaid || 0);
    return b.paidVia === 'Pending' || b.paymentOption === 'Unpaid' || paid < total;
  });

  // Activity notifications
  const recentNotifications = [
    ...unpaidBookings.map(b => {
      const paid = parseFloat(b.amountPaid || 0);
      const total = parseFloat(b.totalAmount || b.amountPaid || 0);
      const due = Math.max(0, total - paid);
      return {
        id: `unpaid-${b.id}`,
        title: `⚠️ Unpaid Stay: Room ${b.room || '—'} (${b.guestName})`,
        time: `Due: ₹${due} • Checkout blocked until settled`,
        unread: true,
        icon: AlertTriangle,
        color: '#dc2626'
      };
    }),
    ...overdueBookings.map(b => ({
      id: `overdue-${b.id}`,
      title: `Overdue Check-out: Room ${b.room || '—'} (${b.guestName})`,
      time: `Expired on ${b.checkOut} • Force check-out completed`,
      unread: true,
      icon: AlertCircle,
      color: '#dc2626'
    })),
    ...dueTodayBookings.map(b => ({
      id: `duetoday-${b.id}`,
      title: `Check-out Due Today: Room ${b.room || '—'} (${b.guestName})`,
      time: `Scheduled departure today`,
      unread: true,
      icon: Clock,
      color: '#d97706'
    })),
    {
      id: 'shift-1',
      title: 'Shift Register is Active',
      time: 'Front desk operational',
      unread: false,
      icon: CheckCircle2,
      color: '#059669'
    },
    {
      id: 'inv-2',
      title: `${bookings?.length || 0} Total Bookings on file`,
      time: 'Inventory synchronized',
      unread: false,
      icon: BedDouble,
      color: '#2563eb'
    }
  ];

  const totalUnreadNotifs = overdueBookings.length + unpaidBookings.length + (dueTodayBookings.length > 0 ? 1 : 0);

  // User display name
  const displayName = currentUser?.name || 'User';
  const userInitials = currentUser?.initials || displayName.substring(0, 2).toUpperCase();

  const { openCommandPalette } = useUIStore();

  return (
    <header className="top-header-bar">
      {/* Left: Global Search Input / Command Palette Trigger */}
      <div 
        className="top-search-container" 
        onClick={() => openCommandPalette()}
        style={{ cursor: 'pointer' }}
      >
        <div className="top-search-input-wrapper">
          <Search size={16} className="top-search-icon" />
          <input
            type="text"
            className="top-search-input"
            placeholder="Search guests, rooms, folios, or commands... (Ctrl + K)"
            readOnly
            style={{ cursor: 'pointer' }}
          />
          <div className="top-search-shortcut">
            <span>Ctrl + K</span>
          </div>
        </div>
      </div>

      {/* Right: Cloud Sync, Date, Weather, Notifications, Profile */}
      <div className="top-actions-container">
        {/* Cloud Sync Status */}
        <div 
          className="top-widget-pill"
          title={isServerConnected ? 'Cloud Backend Connected & Live' : 'Cloud Backend Synchronizing / Reconnecting'}
          style={{
            cursor: 'default',
            borderColor: isServerConnected ? 'rgba(16, 185, 129, 0.25)' : 'rgba(245, 158, 11, 0.35)',
            background: isServerConnected ? 'rgba(16, 185, 129, 0.05)' : 'rgba(245, 158, 11, 0.08)'
          }}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: isServerConnected ? '#10b981' : '#f59e0b',
              boxShadow: isServerConnected ? '0 0 6px rgba(16, 185, 129, 0.7)' : '0 0 6px rgba(245, 158, 11, 0.8)',
              animation: isServerConnected ? 'none' : 'pulse 1.5s infinite',
              flexShrink: 0
            }}
          />
          <div className="top-widget-text">
            <span className="top-widget-label">Cloud Sync</span>
            <span className="top-widget-val" style={{ color: isServerConnected ? '#059669' : '#d97706', fontWeight: 700 }}>
              {isServerConnected ? 'Live' : 'Syncing...'}
            </span>
          </div>
        </div>

        {/* Date Widget */}
        <div className="top-widget-pill" title="Today's Date">
          <Calendar size={14} className="top-widget-icon" color="#2563eb" />
          <div className="top-widget-text">
            <span className="top-widget-label">Today</span>
            <span className="top-widget-val">{formattedToday}</span>
          </div>
        </div>

        {/* Weather Widget */}
        <div className="top-widget-pill weather" title={`Current Local Weather (${weatherData.city})`}>
          <Sun size={15} className="top-widget-icon weather-sun" color="#f59e0b" />
          <div className="top-widget-text">
            <span className="top-widget-label">{weatherData.city}</span>
            <span className="top-widget-val">{weatherData.temp} &bull; {weatherData.condition}</span>
          </div>
        </div>

        {/* Notification Bell */}
        <div className="top-notification-wrapper" ref={notificationRef}>
          <button 
            className={`top-icon-btn ${showNotifications ? 'active' : ''}`}
            onClick={() => {
              setShowNotifications(prev => !prev);
              setHasDismissedNotifications(true);
              setUnreadNotifications(0);
            }}
            title="Notifications"
          >
            <Bell size={17} />
            {!hasDismissedNotifications && (totalUnreadNotifs > 0 || unreadNotifications > 0) && (
              <span className="top-notification-badge">
                {totalUnreadNotifs > 0 ? totalUnreadNotifs : unreadNotifications}
              </span>
            )}
          </button>

          {showNotifications && (
            <div className="top-notifications-popover">
              <div className="top-popover-header">
                <span>Notifications</span>
                <span className="top-popover-tag">Activity Log</span>
              </div>
              <div className="top-notifications-list">
                {recentNotifications.length === 0 ? (
                  <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                    No new notifications
                  </div>
                ) : (
                  recentNotifications.map(n => {
                    const IconComp = n.icon || Bell;
                    return (
                      <div 
                        key={n.id} 
                        className="top-notification-item"
                        style={{ cursor: 'pointer' }}
                        onClick={() => {
                          setShowNotifications(false);
                          if (n.id.toString().startsWith('overdue') || n.id.toString().startsWith('duetoday') || n.id.toString().startsWith('inv')) {
                            setActiveTab('bookings');
                          }
                        }}
                      >
                        <div className="top-notif-icon" style={{ background: `${n.color}15`, color: n.color }}>
                          <IconComp size={14} />
                        </div>
                        <div className="top-notif-info">
                          <div className="top-notif-title">{n.title}</div>
                          <div className="top-notif-time">{n.time}</div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Profile Pill */}
        <div className="top-profile-wrapper" ref={profileRef}>
          <div 
            className={`top-profile-trigger ${showProfileMenu ? 'active' : ''}`}
            onClick={() => setShowProfileMenu(prev => !prev)}
            title="User Account & Options"
          >
            <div className="top-avatar-circle">
              {userInitials}
            </div>
            <div className="top-user-details">
              <span className="top-user-name">{displayName}</span>
              <span className="top-user-role">{currentUser?.role || 'Staff'}</span>
            </div>
            <ChevronDown size={14} className={`top-chevron ${showProfileMenu ? 'open' : ''}`} />
          </div>

          {showProfileMenu && (
            <div className="top-profile-menu">
              <div className="top-profile-menu-header">
                <div className="top-menu-user-name">{displayName}</div>
                <div className="top-menu-user-email">{currentUser?.email || 'Logged in'}</div>
                <div className="top-menu-role-badge">
                  {currentUser?.role || 'Staff'} Mode
                </div>
              </div>
              <div className="top-menu-divider" />
              <button 
                className="top-menu-item"
                onClick={() => {
                  setActiveTab('settings');
                  setShowProfileMenu(false);
                }}
              >
                <Settings size={14} />
                <span>Settings & Controls</span>
              </button>
              <div className="top-menu-divider" />
              <button 
                className="top-menu-item logout"
                onClick={() => {
                  setShowProfileMenu(false);
                  logout();
                }}
              >
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
