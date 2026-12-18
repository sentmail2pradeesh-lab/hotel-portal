import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { api, API_BASE_URL } from '../services/api';
import { toast, showError, showWarning } from '../utils/toast';
import {
  getSessionItem,
  setSessionItem,
  removeSessionItem,
  clearAuthSession
} from '../utils/authStorage';

const HotelContext = createContext();

export const HotelProvider = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();

  // Route-based active tab derivation
  const activeTab = useMemo(() => {
    const raw = location.pathname.replace(/^\/+/, '');
    return raw || 'overview';
  }, [location.pathname]);
  const [manager, setManager] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = getSessionItem('frontdesk_cached_manager');
        const token = getSessionItem('frontdesk_jwt_token');
        if (token && cached) {
          return JSON.parse(cached);
        }
      } catch (_) {}
    }
    return null;
  });
  const [propertiesList, setPropertiesList] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = getSessionItem('frontdesk_cached_properties');
        if (cached) {
          return JSON.parse(cached);
        }
      } catch (_) {}
    }
    return [];
  });
  const [activePropertyId, setActivePropertyIdState] = useState(
    getSessionItem('frontdesk_active_firm_id') || ''
  );
  const [authNotice, setAuthNotice] = useState('');
  const [isServerConnected, setIsServerConnected] = useState(true);
  const [isAdminRegistered, setIsAdminRegistered] = useState(true);
  const [isAuthLoading, setIsAuthLoading] = useState(() => {
    if (typeof window === 'undefined') return false;
    const token = getSessionItem('frontdesk_jwt_token');
    const cachedManager = getSessionItem('frontdesk_cached_manager');
    // If the user already has a saved token and valid cached manager profile in this tab, don't block with full-screen spinner!
    if (token && cachedManager) return false;
    return Boolean(token);
  });

  // Property Operational Data States
  const [roomsList, setRoomsList] = useState([]);
  const [roomsDetails, setRoomsDetails] = useState([]);
  const [featureToggles, setFeatureToggles] = useState({
    Admin: { bookings: true, expenses: true, bills: true, guest_ids: true, reports: true, edit_rooms: true, shift_register: true },
    Manager: { bookings: true, guest_ids: true, expenses: false, bills: false, reports: true, edit_rooms: false, shift_register: false }
  });
  const [commissionSettings, setCommissionSettings] = useState({
    guestCommission: 324,
    pgCommission: 150
  });
  const [isImpersonating, setIsImpersonating] = useState(() => {
    return typeof window !== 'undefined' && Boolean(getSessionItem('super_admin_original_token'));
  });
  const [bookings, setBookings] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [bills, setBills] = useState([]);
  const [isRegisterOpen, setIsRegisterOpen] = useState(true);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [bookingModalInitialData, setBookingModalInitialData] = useState(null);

  const openNewBookingModal = useCallback((initialData = null) => {
    if (!isRegisterOpen) {
      showWarning('Shift Register is Closed', 'Please open the shift register to add a new booking.');
      return;
    }
    setBookingModalInitialData(initialData);
    setIsBookingModalOpen(true);
  }, [isRegisterOpen]);

  const closeBookingModal = useCallback(() => {
    setIsBookingModalOpen(false);
    setBookingModalInitialData(null);
  }, []);

  // Derived current active property
  const activeProperty = useMemo(() => {
    return propertiesList.find((p) => p.firmId === activePropertyId) || propertiesList[0] || null;
  }, [propertiesList, activePropertyId]);

  // Derived currentUser context object for views (memoized to prevent infinite re-renders)
  const currentUser = useMemo(() => {
    if (!manager) return null;
    const isSuper = manager.role === 'Overall Admin' || manager.role === 'Super Admin';
    const isAdmin = manager.role === 'Admin';
    let computedInitials = 'PM';
    if (isSuper) {
      computedInitials = 'SA';
    } else if (isAdmin) {
      computedInitials = 'AD';
    } else if (manager.name) {
      computedInitials = manager.name.trim().split(/\s+/).map(n => n[0]).join('').substring(0, 2).toUpperCase();
    }

    const effectiveRole = isSuper ? 'Super Admin' : (isAdmin ? 'Admin' : 'Manager');

    return {
      id: manager.id,
      name: manager.name,
      email: manager.email,
      role: effectiveRole,
      canViewConfidential: isSuper || isAdmin || Boolean(manager.canViewConfidential),
      firmId: activeProperty?.firmId || '',
      propertyCode: activeProperty?.propertyCode || '',
      firmName: activeProperty?.firmName || (propertiesList.length === 0 ? 'Aszen Ventures' : 'Select Property'),
      firmLogo: activeProperty?.firmLogo || '/aszen_ventures.jpeg',
      firmAddress: activeProperty?.address || '',
      firmPhone: activeProperty?.phone || '',
      firmEmail: activeProperty?.email || '',
      ownerName: activeProperty?.ownerName || '',
      ownerPhone: activeProperty?.ownerPhone || '',
      tnebNumber: activeProperty?.tnebNumber || '',
      managerId: activeProperty?.managerId || '',
      assignedManagerName: activeProperty?.name || '',
      eSignature: activeProperty?.eSignature || null,
      sessionTimeoutMinutes: activeProperty?.sessionTimeoutMinutes || 15,
      initials: computedInitials
    };
  }, [manager, activeProperty, propertiesList.length]);

  // Property Switcher Handler
  const switchProperty = (firmId) => {
    setActivePropertyIdState(firmId);
    setSessionItem('frontdesk_active_firm_id', firmId);
  };

  const [createBookingData, setCreateBookingData] = useState(null);

  // Declarative navigation synchronized with React Router
  const setActiveTab = useCallback((tabName, replaceHistory = false) => {
    const path = tabName === 'overview' ? '/overview' : `/${tabName}`;
    navigate(path, { replace: replaceHistory });
  }, [navigate]);

  const goBack = useCallback(() => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/overview');
    }
  }, [navigate]);

  const navigateToCreateBooking = useCallback((initialData = null) => {
    setCreateBookingData(initialData);
    navigate('/create-booking');
  }, [navigate]);

  // Handle legacy hash routing if arriving via an old bookmarked hash
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash) {
      const hashTab = window.location.hash.replace('#', '');
      const validTabs = ['overview', 'bookings', 'create-booking', 'expenses', 'bills', 'guest-ids', 'reports', 'settings'];
      if (validTabs.includes(hashTab)) {
        navigate(`/${hashTab}`, { replace: true });
      }
    }
  }, [navigate]);

  // Fetch all operational property data in a single atomic payload from API
  const syncInFlightRef = useRef(false);
  const syncQueuedRef = useRef(false);
  const refreshPropertyData = useCallback(async () => {
    if (!activePropertyId) return;
    if (syncInFlightRef.current) {
      syncQueuedRef.current = true;
      return;
    }
    syncInFlightRef.current = true;
    try {
      const data = await api.syncPropertyData();
      if (data) {
        // Only the rooms saved for this property are shown (no built-in fallback list)
        setRoomsList(Array.isArray(data.rooms) ? data.rooms : []);
        if (Array.isArray(data.roomDetails)) {
          setRoomsDetails(data.roomDetails);
        }
        if (Array.isArray(data.bookings)) {
          setBookings(data.bookings);
        }
        if (Array.isArray(data.expenses)) {
          setExpenses(data.expenses);
        }
        if (Array.isArray(data.bills)) {
          setBills(data.bills);
        }
        if (data.registerStatus && typeof data.registerStatus.isOpen === 'boolean') {
          setIsRegisterOpen(data.registerStatus.isOpen);
        }
        if (data.featureToggles) {
          setFeatureToggles(data.featureToggles);
        }
        if (data.commissionSettings) {
          setCommissionSettings(data.commissionSettings);
        }
        setIsServerConnected(true);
        // Requirement 22: Background Auto-archive check (throttled to once every 5 minutes)
        const now = Date.now();
        if (!window.__lastAutoArchiveAt || now - window.__lastAutoArchiveAt >= 5 * 60 * 1000) {
          window.__lastAutoArchiveAt = now;
          api.checkAutoArchive().catch(() => {});
        }
      }
    } catch (err) {
      console.warn('Backend server disconnected or sync error:', err);
      setIsServerConnected(false);
      // Resilience guarantee: NEVER wipe out existing React state on network glitches
    } finally {
      syncInFlightRef.current = false;
      if (syncQueuedRef.current) {
        syncQueuedRef.current = false;
        refreshPropertyData();
      }
    }
  }, [activePropertyId]);

  // User session check and validation
  const checkSession = useCallback(async () => {
    try {
      const token = getSessionItem('frontdesk_jwt_token');

      // Check system status (does an admin exist?)
      const sysStatus = await api.getSystemStatus().catch(() => ({ isAdminRegistered: true, isError: true }));
      setIsAdminRegistered(sysStatus?.isAdminRegistered ?? true);

      // ONLY clear credentials if server explicitly confirms no admin exists AND no network error occurred
      if (sysStatus && sysStatus.isAdminRegistered === false && !sysStatus.networkError && !sysStatus.isError) {
        clearAuthSession();
        setManager(null);
        setPropertiesList([]);
        setActivePropertyIdState('');
        return;
      }

      if (!token) {
        return;
      }

      const mgrMe = await api.getManagerMe();
      if (mgrMe) {
        setManager({
          id: mgrMe.id,
          name: mgrMe.name,
          email: mgrMe.email,
          phone: mgrMe.phone || '',
          role: mgrMe.role,
          canViewConfidential: Boolean(mgrMe.canViewConfidential)
        });
        setPropertiesList(mgrMe.properties || []);
        if (mgrMe.activeProperty) {
          const savedPropId = getSessionItem('frontdesk_active_firm_id');
          const targetPropId = savedPropId && mgrMe.properties.some(p => p.firmId === savedPropId)
            ? savedPropId
            : mgrMe.activeProperty.firmId;
          setActivePropertyIdState(targetPropId);
          setSessionItem('frontdesk_active_firm_id', targetPropId);
        }
        setIsServerConnected(true);
      }
    } catch (e) {
      console.warn('Session verification warning (cold start or offline):', e);
      setIsServerConnected(false);
    } finally {
      setIsAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  // Whenever manager or activePropertyId changes, fetch property data and poll
  useEffect(() => {
    if (!manager) {
      setRoomsList([]);
      setBookings([]);
      setExpenses([]);
      setBills([]);
      setIsRegisterOpen(true);
      return;
    }

    if (!activePropertyId) {
      return;
    }

    refreshPropertyData();

    // Re-fetch immediately when user returns to the tab
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshPropertyData();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Poll every 15 seconds while tab is active as a resilient fallback alongside SSE
    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshPropertyData();
      }
    }, 15000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearInterval(intervalId);
    };
  }, [manager, activePropertyId, refreshPropertyData]);

  // Real-Time Multi-Clerk Synchronization (SSE) with debounced refresh and auto-recovery
  useEffect(() => {
    if (!activePropertyId || !manager) return;
    const token = getSessionItem('frontdesk_jwt_token');
    if (!token) return;

    let eventSource = null;
    let reconnectTimer = null;
    let debounceTimer = null;
    let unmounted = false;

    const scheduleRefresh = (refreshProperties = false, refreshEmployees = false) => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        refreshPropertyData();
        if (refreshProperties) {
          api.getManagerMe().then((mgrMe) => {
            if (mgrMe?.properties) setPropertiesList(mgrMe.properties);
          }).catch(() => {});
        }
        if (refreshEmployees) {
          api.getEmployees(activePropertyId).then((empList) => {
            if (Array.isArray(empList)) setEmployees(empList);
          }).catch(() => {});
        }
      }, 150);
    };

    const connectSSE = () => {
      if (unmounted) return;
      try {
        const sseBase = API_BASE_URL.replace(/\/api$/, '');
        const sseUrl = `${sseBase}/api/v1/events/stream/${encodeURIComponent(activePropertyId)}?token=${encodeURIComponent(token)}`;
        eventSource = new EventSource(sseUrl);

        const propertySyncHandler = () => scheduleRefresh(false, false);
        const globalSyncHandler = () => scheduleRefresh(true, false);
        const employeeSyncHandler = () => scheduleRefresh(false, true);

        [
          'BOOKING_CREATED',
          'BOOKING_UPDATED',
          'CHECK_IN',
          'CHECK_OUT',
          'ROOM_ALLOTTED',
          'ROOM_CLEANLINESS_UPDATED',
          'NIGHT_AUDIT_COMPLETED',
          'EXPENSE_UPDATED',
          'BILL_UPDATED',
          'ROOM_UPDATED',
          'REGISTER_UPDATED'
        ].forEach((evtName) => eventSource.addEventListener(evtName, propertySyncHandler));

        eventSource.addEventListener('STAFF_UPDATED', globalSyncHandler);
        eventSource.addEventListener('PROPERTY_SYNC', globalSyncHandler);
        eventSource.addEventListener('EMPLOYEE_UPDATED', employeeSyncHandler);

        let sseFailures = 0;
        eventSource.onopen = () => {
          sseFailures = 0;
        };

        eventSource.onerror = () => {
          sseFailures += 1;
          if (sseFailures >= 3 && eventSource) {
            // Pause rapid browser reconnect attempts, then reconnect once after 30s
            eventSource.close();
            eventSource = null;
            if (!unmounted && !reconnectTimer) {
              reconnectTimer = setTimeout(() => {
                reconnectTimer = null;
                connectSSE();
              }, 30000);
            }
          }
        };
      } catch (e) {
        console.warn('SSE subscription notice:', e);
      }
    };

    connectSSE();

    return () => {
      unmounted = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [activePropertyId, manager, refreshPropertyData]);

  const logout = useCallback(() => {
    clearAuthSession();
    setManager(null);
    setPropertiesList([]);
    setActivePropertyIdState('');
    navigate('/overview', { replace: true });
    setAuthNotice('');
  }, [navigate]);

  // Inactivity timeout
  const [lastActivity, setLastActivity] = useState(() => Date.now());

  useEffect(() => {
    if (!currentUser) return;

    const handleUserActivity = () => {
      setLastActivity(Date.now());
    };

    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    events.forEach((evt) => window.addEventListener(evt, handleUserActivity));

    const timeoutMins = currentUser.sessionTimeoutMinutes || 15;
    const timeoutMs = timeoutMins * 60 * 1000;

    const intervalId = setInterval(() => {
      if (Date.now() - lastActivity >= timeoutMs) {
        const propName = currentUser.firmName || 'Property';
        logout();
        setAuthNotice(`Session timed out after ${timeoutMins} minutes of inactivity for ${propName}. Please sign in again.`);
      }
    }, 5000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, handleUserActivity));
      clearInterval(intervalId);
    };
  }, [currentUser, lastActivity, logout]);

  const isAuthenticated = Boolean(manager);

  // Auth Action: Register Overall Admin (One-Time Setup)
  const adminRegister = async (name, phone, email, password) => {
    try {
      const res = await api.adminRegister(name, phone, email, password);
      if (res?.manager) {
        setManager(res.manager);
        setPropertiesList([]);
        setActivePropertyIdState('');
        removeSessionItem('frontdesk_active_firm_id');
        setSessionItem('frontdesk_cached_manager', JSON.stringify(res.manager));
        setIsAdminRegistered(true);
        setActiveTab('overview', true);
        setAuthNotice('');
        return { success: true };
      }
    } catch (err) {
      return { success: false, message: err.message || 'Admin registration failed.' };
    }
    return { success: false, message: 'Admin registration failed.' };
  };

  // Auth Action: Register Manager (Super Admin)
  const managerRegister = async (name, email, password) => {
    try {
      const res = await api.managerRegister(name, email, password);
      if (res?.manager) {
        setManager(res.manager);
        setPropertiesList([]);
        setActivePropertyIdState('');
        removeSessionItem('frontdesk_active_firm_id');
        setSessionItem('frontdesk_cached_manager', JSON.stringify(res.manager));
        setActiveTab('overview', true);
        setAuthNotice('');
        return { success: true };
      }
    } catch (err) {
      return { success: false, message: err.message || 'Registration failed.' };
    }
    return { success: false, message: 'Registration failed.' };
  };

  // Auth Action: Login Manager
  const managerLogin = async (identity, password) => {
    try {
      const res = await api.managerLogin(identity, password);
      if (res?.manager) {
        setManager({
          id: res.manager.id,
          name: res.manager.name,
          email: res.manager.email,
          role: res.manager.role
        });
        const props = res.manager.properties || [];
        setPropertiesList(props);
        if (props.length > 0) {
          const savedPropId = getSessionItem('frontdesk_active_firm_id');
          const targetPropId = savedPropId && props.some(p => p.firmId === savedPropId)
            ? savedPropId
            : props[0].firmId;
          setActivePropertyIdState(targetPropId);
          setSessionItem('frontdesk_active_firm_id', targetPropId);
        }
        setSessionItem('frontdesk_cached_manager', JSON.stringify(res.manager));
        setSessionItem('frontdesk_cached_properties', JSON.stringify(props));
        setActiveTab('overview', true);
        setAuthNotice('');
        setIsServerConnected(true);
        return { success: true };
      }
    } catch (err) {
      return { success: false, message: err.message || 'Invalid manager credentials.' };
    }
    return { success: false, message: 'Invalid credentials.' };
  };

  // Add New Property under Manager (Super Admin Only)
  const addProperty = async (propData) => {
    if (!isSuperAdmin) {
      return { success: false, message: 'Only Super Admin is authorized to add properties. Admin accounts cannot add properties.' };
    }
    try {
      const payload = typeof propData === 'object' && propData !== null
        ? propData
        : { firmName: arguments[0] };
      const newProp = await api.createProperty(payload);
      if (newProp && newProp.firmId) {
        setPropertiesList((prev) => [...prev, newProp]);
        switchProperty(newProp.firmId);
        return { success: true, property: newProp };
      }
    } catch (err) {
      return { success: false, message: err.message || 'Failed to create property.' };
    }
    return { success: false, message: 'Failed to create property.' };
  };

  // Update Property Details (Super Admin Only)
  const updateProperty = async (firmId, propData) => {
    if (!isSuperAdmin) {
      return { success: false, message: 'Only Super Admin is authorized to edit properties.' };
    }
    try {
      const updatedProp = await api.updateProperty(firmId, propData);
      if (updatedProp && updatedProp.firmId) {
        setPropertiesList((prev) =>
          prev.map((p) => (p.firmId === updatedProp.firmId ? { ...p, ...updatedProp } : p))
        );
        return { success: true, property: updatedProp };
      }
      return { success: false, message: 'Failed to update property.' };
    } catch (err) {
      return { success: false, message: err.message || 'Failed to update property.' };
    }
  };

  // Delete Property (Super Admin Only)
  const deleteProperty = async (firmId) => {
    if (!isSuperAdmin) {
      return { success: false, message: 'Only Super Admin is authorized to delete properties.' };
    }
    try {
      const res = await api.deleteProperty(firmId);
      const remainingProps = propertiesList.filter((p) => p.firmId !== firmId);
      setPropertiesList(remainingProps);

      // If deleted property was the currently active property, switch to another or clear
      if (activePropertyId === firmId) {
        if (remainingProps.length > 0) {
          switchProperty(remainingProps[0].firmId);
        } else {
          setActivePropertyIdState('');
          removeSessionItem('frontdesk_active_firm_id');
        }
      }
      return { success: true, message: res.message || 'Property deleted successfully.' };
    } catch (err) {
      return { success: false, message: err.message || 'Failed to delete property.' };
    }
  };

  // Direct User Creation / Editing / Deletion by Super Admin or Admin
  const createManager = async (name, email, propertyId, tempPassword, role = "Manager", monthlySalary = null) => {
    try {
      const res = await api.createManager(name, email, propertyId, tempPassword, role, monthlySalary);
      const mgrMe = await api.getManagerMe();
      if (mgrMe?.properties) {
        setPropertiesList(mgrMe.properties);
      }
      return { success: true, message: res.message, manager: res.manager };
    } catch (err) {
      return { success: false, message: err.message || 'Failed to create user.' };
    }
  };

  const updateManager = async (managerId, data) => {
    try {
      const res = await api.updateManager(managerId, data);
      const mgrMe = await api.getManagerMe();
      if (mgrMe?.properties) {
        setPropertiesList(mgrMe.properties);
      }
      return { success: true, message: res.message, manager: res.manager };
    } catch (err) {
      return { success: false, message: err.message || 'Failed to update staff account.' };
    }
  };

  const deleteManager = async (managerId) => {
    try {
      const res = await api.deleteManager(managerId);
      const mgrMe = await api.getManagerMe();
      if (mgrMe?.properties) {
        setPropertiesList(mgrMe.properties);
      }
      return { success: true, message: res.message };
    } catch (err) {
      return { success: false, message: err.message || 'Failed to delete staff account.' };
    }
  };

  // Password Change for Super Admin or Manager
  const changePassword = async (currentPassword, newPassword) => {
    try {
      const res = await api.changePassword(currentPassword, newPassword);
      return { success: true, message: res.message || 'Password changed successfully.' };
    } catch (err) {
      return { success: false, message: err.message || 'Failed to change password.' };
    }
  };

  const checkRegisterOpen = () => {
    if (!isRegisterOpen) {
      showWarning('Shift Register is Closed', 'Please open the shift register to perform front desk operations.');
      return false;
    }
    return true;
  };

  const updateUserProfile = async (newFirmName, newName, newEmail, newAddress, newPhone) => {
    if (!currentUser) return { success: false, message: 'No active session.' };
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      const updated = await api.updateProfile({
        firmName: newFirmName,
        name: newName,
        email: newEmail,
        address: newAddress,
        phone: newPhone
      });
      setPropertiesList((prev) =>
        prev.map((p) => (p.firmId === updated.firmId ? { ...p, ...updated } : p))
      );
      return { success: true };
    } catch (err) {
      console.error('Failed to update profile:', err);
      return { success: false, message: err.message || 'Failed to update profile.' };
    }
  };

  const updateFirmLogo = async (logoDataUri) => {
    if (!currentUser) return { success: false, message: 'No active session.' };
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      const updated = await api.updateProfile({ firmLogo: logoDataUri ?? '' });
      setPropertiesList((prev) =>
        prev.map((p) => (p.firmId === updated.firmId ? { ...p, firmLogo: updated.firmLogo } : p))
      );
      return { success: true };
    } catch (err) {
      console.error('Failed to update logo:', err);
      return { success: false, message: err.message || 'Failed to update logo.' };
    }
  };

  const updateESignature = async (eSignatureDataUri) => {
    if (!currentUser) return { success: false, message: 'No active session.' };
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      const updated = await api.updateProfile({ eSignature: eSignatureDataUri ?? '' });
      setPropertiesList((prev) =>
        prev.map((p) => (p.firmId === updated.firmId ? { ...p, eSignature: updated.eSignature } : p))
      );
      return { success: true };
    } catch (err) {
      console.error('Failed to update eSignature:', err);
      return { success: false, message: err.message || 'Failed to update e-signature.' };
    }
  };

  const updateSessionTimeout = async (minutes) => {
    if (!currentUser) return { success: false, message: 'No active session.' };
    const parsedMins = parseInt(minutes, 10) || 15;
    try {
      const updated = await api.updateProfile({ sessionTimeoutMinutes: parsedMins });
      setPropertiesList((prev) =>
        prev.map((p) => (p.firmId === updated.firmId ? { ...p, sessionTimeoutMinutes: updated.sessionTimeoutMinutes } : p))
      );
      return { success: true, sessionTimeoutMinutes: updated.sessionTimeoutMinutes };
    } catch (err) {
      console.error('Failed to update session timeout:', err);
      return { success: false, message: err.message || 'Failed to update session timeout.' };
    }
  };


  // Rooms Management Actions
  const addCustomRoom = async (roomNum, roomType = "Standard", isStaffRoom = false) => {
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    const cleanNum = roomNum.trim();
    if (!cleanNum) return { success: false, message: 'Room identifier is required.' };
    if (roomsList.includes(cleanNum)) {
      return { success: false, message: `Room ${cleanNum} already exists in property inventory.` };
    }
    try {
      await api.addRoom(cleanNum, roomType, isStaffRoom);
      await refreshPropertyData();
      return { success: true };
    } catch (err) {
      return { success: false, message: err.message };
    }
  };

  const addCustomRoomsBulk = async (roomsToCreate) => {
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed. Please open shift register to add rooms.' };
    if (!Array.isArray(roomsToCreate) || roomsToCreate.length === 0) {
      return { success: false, message: 'No rooms provided to add.' };
    }
    try {
      const res = await api.addRoomsBulk(roomsToCreate);
      await refreshPropertyData();
      return { 
        success: true, 
        createdCount: res.createdCount, 
        createdRooms: res.createdRooms,
        skippedCount: res.skippedCount,
        skippedRooms: res.skippedRooms,
        message: `Successfully added ${res.createdCount} room(s)${res.skippedCount > 0 ? ` (${res.skippedCount} duplicate(s) skipped)` : ''}.` 
      };
    } catch (err) {
      return { success: false, message: err.message || 'Failed to bulk add rooms.' };
    }
  };

  const editCustomRoom = async (oldRoomNum, newRoomNum, isStaffRoom = false, roomType = "Standard") => {
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      await api.updateRoom(oldRoomNum, {
        roomNumber: newRoomNum.trim(),
        isStaffRoom,
        roomType
      });
      await refreshPropertyData();
      return { success: true };
    } catch (err) {
      return { success: false, message: err.message || 'Failed to update room.' };
    }
  };

  const removeCustomRoom = async (roomNum) => {
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      await api.deleteRoom(roomNum);
      await refreshPropertyData();
      return { success: true };
    } catch (err) {
      console.error('Failed to delete room:', err);
      return { success: false, message: err.message || 'Failed to delete room.' };
    }
  };

  // Feature Toggles and RBAC permissions
  const isSuperAdmin = currentUser?.role === 'Super Admin' || currentUser?.role === 'Overall Admin';
  const isAdmin = currentUser?.role === 'Admin';
  const isManager = currentUser?.role === 'Manager' || currentUser?.role === 'Property Manager';

  const canAccess = useCallback((featureName) => {
    if (!currentUser) return false;
    if (currentUser.role === 'Super Admin' || currentUser.role === 'Overall Admin') return true;
    const toggleKey = currentUser.role === 'Property Manager' ? 'Manager' : currentUser.role;
    const roleToggles = featureToggles[toggleKey] || {};
    if (typeof roleToggles[featureName] === 'boolean') {
      return roleToggles[featureName];
    }
    if (currentUser.role === 'Admin') return true;
    return ['bookings', 'guest_ids', 'reports'].includes(featureName);
  }, [currentUser, featureToggles]);

  const updateRoleFeatureToggles = async (role, toggles) => {
    try {
      await api.updateFeatureToggles(role, toggles);
      setFeatureToggles((prev) => ({ ...prev, [role]: toggles }));
      return { success: true };
    } catch (err) {
      return { success: false, message: err.message || 'Failed to update feature toggles.' };
    }
  };

  const updateCommissionSettings = async (guestCommission, pgCommission) => {
    try {
      const res = await api.updateCommissionSettings(guestCommission, pgCommission);
      setCommissionSettings({
        guestCommission: res.guestCommission,
        pgCommission: res.pgCommission
      });
      return { success: true, settings: res };
    } catch (err) {
      return { success: false, message: err.message || 'Failed to update commission rates.' };
    }
  };

  const impersonateUser = async (userId) => {
    try {
      const currentToken = getSessionItem('frontdesk_jwt_token');
      const res = await api.impersonateUser(userId);
      if (res.token) {
        setSessionItem('super_admin_original_token', currentToken);
        setSessionItem('frontdesk_jwt_token', res.token);
        setIsImpersonating(true);
        window.location.reload();
        return { success: true };
      }
      return { success: false, message: 'Impersonation token missing from server response.' };
    } catch (err) {
      return { success: false, message: err.message || 'Failed to switch view.' };
    }
  };

  const exitImpersonation = () => {
    const originalToken = getSessionItem('super_admin_original_token');
    if (originalToken) {
      setSessionItem('frontdesk_jwt_token', originalToken);
      removeSessionItem('super_admin_original_token');
      setIsImpersonating(false);
      window.location.reload();
    }
  };

  // Bookings Data Actions
  const addBooking = async (newBooking) => {
    if (!checkRegisterOpen()) return;
    try {
      const created = await api.createBooking(newBooking);
      setBookings((prev) => [created, ...prev]);
      refreshPropertyData();
      return created;
    } catch (err) {
      console.error('Failed to add booking:', err);
      showError(err.message || 'Failed to add booking.');
      throw err;
    }
  };

  const bulkImportBookings = async (bookingsList, targetFirmId = null) => {
    if (!checkRegisterOpen()) return;
    try {
      const res = await api.bulkImportBookings(bookingsList, targetFirmId);
      if (res && res.success) {
        const added = res.importedBookings || [];
        const updated = res.updatedBookings || [];
        if ((!targetFirmId || targetFirmId === activePropertyId) && (added.length > 0 || updated.length > 0)) {
          const updatedMap = new Map(updated.map((u) => [u.id, u]));
          setBookings((prev) => {
            const replaced = prev.map((b) => updatedMap.get(b.id) || b);
            const seenIds = new Set(replaced.map((b) => b.id));
            const brandNew = added.filter((a) => !seenIds.has(a.id));
            return [...brandNew, ...replaced];
          });
        }
        refreshPropertyData();
      }
      return res;
    } catch (err) {
      console.error('Failed to bulk import bookings:', err);
      showError(err.message || 'Failed to import external bookings.');
      throw err;
    }
  };

  const bulkImportBills = async (billsList, targetFirmId = null) => {
    if (!checkRegisterOpen()) return;
    try {
      const res = await api.bulkImportBills(billsList, targetFirmId);
      if (res && res.success) {
        if ((!targetFirmId || targetFirmId === activePropertyId) && res.importedBills && res.importedBills.length > 0) {
          setBills((prev) => [...res.importedBills, ...prev]);
        }
        refreshPropertyData();
      }
      return res;
    } catch (err) {
      console.error('Failed to bulk import bills:', err);
      showError(err.message || 'Failed to import bills.');
      throw err;
    }
  };

  const bulkImportExpenses = async (expensesList, targetFirmId = null) => {
    if (!checkRegisterOpen()) return;
    try {
      const res = await api.bulkImportExpenses(expensesList, targetFirmId);
      if (res && res.success) {
        if ((!targetFirmId || targetFirmId === activePropertyId) && res.importedExpenses && res.importedExpenses.length > 0) {
          setExpenses((prev) => [...res.importedExpenses, ...prev]);
        }
        refreshPropertyData();
      }
      return res;
    } catch (err) {
      console.error('Failed to bulk import expenses:', err);
      showError(err.message || 'Failed to import expenses.');
      throw err;
    }
  };

  const confirmBooking = async (bookingId) => {
    if (!checkRegisterOpen()) return;
    try {
      const confirmed = await api.confirmBooking(bookingId);
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? confirmed : b)));
      refreshPropertyData();
    } catch (err) {
      console.error('Failed to confirm booking:', err);
      showError(err.message || 'Failed to confirm booking.');
    }
  };

  const checkInBooking = async (bookingId) => {
    if (!checkRegisterOpen()) return;
    try {
      const checkedIn = await api.checkInBooking(bookingId);
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? checkedIn : b)));
      refreshPropertyData();
    } catch (err) {
      console.error('Failed to check in booking:', err);
      showError(err.message || 'Failed to check in booking.');
    }
  };

  const allotRoom = async (bookingId, room, status = null, isGuaranteed = true, extra = {}) => {
    if (!checkRegisterOpen()) return;
    try {
      const updated = await api.allotRoom(bookingId, room, status, isGuaranteed, extra);
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? updated : b)));
      refreshPropertyData();
      return updated;
    } catch (err) {
      console.error('Failed to allot room:', err);
      showError(err.message || 'Failed to allot room.');
      throw err;
    }
  };

  const markNoShow = async (bookingId) => {
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      const updated = await api.markNoShow(bookingId);
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? updated : b)));
      refreshPropertyData();
      return { success: true, booking: updated };
    } catch (err) {
      console.error('Failed to mark No-Show:', err);
      showError(err.message || 'Failed to mark booking as No-Show.');
      return { success: false, message: err.message || 'Failed to mark booking as No-Show.' };
    }
  };

  const checkOutBooking = async (bookingId) => {
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      const checkedOut = await api.checkOutBooking(bookingId);
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? checkedOut : b)));
      refreshPropertyData();
      return { success: true, booking: checkedOut };
    } catch (err) {
      console.error('Failed to check out booking:', err);
      showError(err.message || 'Failed to check out booking.');
      return { success: false, message: err.message || 'Failed to check out booking.' };
    }
  };

  const earlyCheckOutBooking = async (bookingId, createHiddenSlot = true) => {
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      const res = await api.earlyCheckOutBooking(bookingId, createHiddenSlot);
      if (res && res.updatedBooking) {
        setBookings((prev) => {
          let updatedList = prev.map((b) => (b.id === bookingId ? res.updatedBooking : b));
          if (res.hiddenBooking) {
            updatedList = [res.hiddenBooking, ...updatedList];
          }
          return updatedList;
        });
      }
      refreshPropertyData();
      return { success: true, res };
    } catch (err) {
      console.error('Failed to process early check out:', err);
      showError(err.message || 'Failed to process early check out.');
      return { success: false, message: err.message || 'Failed to process early check out.' };
    }
  };

  const updateBooking = async (id, updatedFields) => {
    if (!checkRegisterOpen()) return;
    try {
      const updated = await api.updateBooking(id, updatedFields);
      setBookings((prev) => prev.map((b) => (b.id === id ? updated : b)));
      refreshPropertyData();
      return updated;
    } catch (err) {
      console.error('Failed to update booking:', err);
      showError(err.message || 'Failed to update booking.');
      throw err;
    }
  };

  const deleteBooking = async (id) => {
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      await api.deleteBooking(id);
      setBookings((prev) => prev.filter((b) => b.id !== id));
      refreshPropertyData();
      return { success: true };
    } catch (err) {
      console.error('Failed to delete booking:', err);
      showError(err.message || 'Failed to delete booking.');
      return { success: false, message: err.message || 'Failed to delete booking.' };
    }
  };

  // Expenses Data Actions
  const addExpense = async (newExpense) => {
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      const created = await api.createExpense(newExpense);
      setExpenses((prev) => [created, ...prev]);
      refreshPropertyData();
      return { success: true, expense: created };
    } catch (err) {
      console.error('Failed to add expense:', err);
      return { success: false, message: err.message || 'Failed to add expense.' };
    }
  };

  const deleteExpense = async (id) => {
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      await api.deleteExpense(id);
      setExpenses((prev) => prev.filter((e) => e.id !== id));
      refreshPropertyData();
      return { success: true };
    } catch (err) {
      console.error('Failed to delete expense:', err);
      return { success: false, message: err.message || 'Failed to delete expense.' };
    }
  };

  const updateExpense = async (id, updatedFields) => {
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      const updated = await api.updateExpense(id, updatedFields);
      setExpenses((prev) => prev.map((e) => (e.id === id ? updated : e)));
      refreshPropertyData();
      return { success: true, expense: updated };
    } catch (err) {
      console.error('Failed to update expense:', err);
      return { success: false, message: err.message || 'Failed to update expense.' };
    }
  };

  // Bills Data Actions
  // Returns the saved bill, or false when it was not saved
  const addBill = async (newBill) => {
    if (!checkRegisterOpen()) return false;
    try {
      const created = await api.createBill(newBill);
      setBills((prev) => [created, ...prev]);
      refreshPropertyData();
      return created;
    } catch (err) {
      console.error('Failed to add bill:', err);
      showError(err.message || 'Failed to save bill.');
      return false;
    }
  };

  const updateBill = async (updatedBill) => {
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      const updated = await api.updateBill(updatedBill);
      setBills((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      refreshPropertyData();
      return { success: true, bill: updated };
    } catch (err) {
      console.error('Failed to update bill:', err);
      return { success: false, message: err.message || 'Failed to update bill.' };
    }
  };

  // Employees Data Actions (Requirements 16 & 20)
  const [employees, setEmployees] = useState([]);
  const loadEmployees = async (firmId) => {
    const targetFirm = firmId || activePropertyId;
    if (!targetFirm) return [];
    try {
      const data = await api.getEmployees(targetFirm);
      setEmployees(data || []);
      return data || [];
    } catch (err) {
      console.warn('Failed to load employees:', err);
      return [];
    }
  };

  const addEmployee = async (firmId, empData) => {
    try {
      const created = await api.createEmployee(firmId || activePropertyId, empData);
      setEmployees((prev) => [created, ...prev]);
      return { success: true, employee: created };
    } catch (err) {
      return { success: false, message: err.message };
    }
  };

  const editEmployee = async (employeeId, empData) => {
    try {
      const updated = await api.updateEmployee(employeeId, empData);
      setEmployees((prev) => prev.map((e) => (e.id === employeeId ? updated : e)));
      return { success: true, employee: updated };
    } catch (err) {
      return { success: false, message: err.message };
    }
  };

  const removeEmployee = async (employeeId) => {
    try {
      await api.deleteEmployee(employeeId);
      setEmployees((prev) => prev.filter((e) => e.id !== employeeId));
      return { success: true };
    } catch (err) {
      return { success: false, message: err.message };
    }
  };

  const deleteBill = async (id) => {
    if (!checkRegisterOpen()) return { success: false, message: 'Shift Register is Closed.' };
    try {
      await api.deleteBill(id);
      setBills((prev) => prev.filter((b) => b.id !== id));
      refreshPropertyData();
      return { success: true };
    } catch (err) {
      console.error('Failed to delete bill:', err);
      return { success: false, message: err.message || 'Failed to delete bill.' };
    }
  };

  const toggleRegisterStatus = async () => {
    try {
      const res = await api.toggleRegisterStatus();
      setIsRegisterOpen(res.isOpen);
      refreshPropertyData();
    } catch (err) {
      console.error('Failed to toggle register:', err);
    }
  };

  const clearAllData = async () => {
    if (!checkRegisterOpen()) return;
    for (const b of bookings) {
      await api.deleteBooking(b.id).catch(() => {});
    }
    for (const e of expenses) {
      await api.deleteExpense(e.id).catch(() => {});
    }
    for (const bill of bills) {
      await api.deleteBill(bill.id).catch(() => {});
    }
    setBookings([]);
    setExpenses([]);
    setBills([]);
  };

  // Aggregated Stats (Exclude Hidden Bookings from standard financial totals)
  const standardBookings = bookings.filter((b) => !b.isHidden);
  const hiddenBookingsList = bookings.filter((b) => b.isHidden);

  const totalCollected = standardBookings.reduce((sum, b) => sum + (parseFloat(b.amountPaid) || 0), 0);
  const hiddenRevenue = hiddenBookingsList.reduce((sum, b) => sum + (parseFloat(b.amountPaid) || 0), 0);
  const totalExpenses = expenses.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);
  const netRevenue = totalCollected - totalExpenses;
  const totalBookingsCount = standardBookings.length;

  const guestIDCards = bookings.map((b) => ({
    bookingId: b.id,
    guestName: b.guestName,
    phone: b.phone,
    room: b.room,
    checkIn: b.checkIn,
    checkOut: b.checkOut,
    idCard: b.idCard || null,
    idCardName: b.idCardName || 'ID Photo',
    hasID: Boolean(b.idCard) || (b.documents || []).some((d) => d && (d.docId || d.dataUrl)),
    createdAt: b.createdAt
  }));

  return (
    <HotelContext.Provider
      value={{
        activeTab,
        setActiveTab,
        manager,
        propertiesList,
        activePropertyId,
        switchProperty,
        addProperty,
        updateProperty,
        deleteProperty,
        currentUser,
        isAuthenticated,
        isAuthLoading,
        setIsAuthLoading,
        checkSession,
        retryAuth: checkSession,
        authNotice,
        setAuthNotice,
        isServerConnected,
        isAdminRegistered,
        adminRegister,
        createManager,
        updateManager,
        deleteManager,
        changePassword,
        login: managerLogin,
        register: managerRegister,
        managerLogin,
        managerRegister,
        logout,
        updateUserProfile,
        updateFirmLogo,
        updateESignature,
        updateSessionTimeout,
        isRegisterOpen,
        toggleRegisterStatus,
        roomsList,
        roomsDetails,
        addCustomRoom,
        addCustomRoomsBulk,
        editCustomRoom,
        removeCustomRoom,
        featureToggles,
        commissionSettings,
        updateCommissionSettings,
        canAccess,
        updateRoleFeatureToggles,
        isSuperAdmin,
        isAdmin,
        isManager,
        isImpersonating,
        impersonateUser,
        exitImpersonation,
        bookings,
        standardBookings,
        hiddenBookingsList,
        expenses,
        bills,
        addBooking,
        bulkImportBookings,
        bulkImportBills,
        bulkImportExpenses,
        confirmBooking,
        checkInBooking,
        allotRoom,
        markNoShow,
        checkOutBooking,
        earlyCheckOutBooking,
        updateBooking,
        deleteBooking,
        addExpense,
        updateExpense,
        deleteExpense,
        addBill,
        updateBill,
        deleteBill,
        clearAllData,
        totalCollected,
        hiddenRevenue,
        totalExpenses,
        netRevenue,
        totalBookingsCount,
        guestIDCards,
        refreshPropertyData,
        isBookingModalOpen,
        setIsBookingModalOpen,
        bookingModalInitialData,
        openNewBookingModal,
        closeBookingModal,
        goBack,
        createBookingData,
        setCreateBookingData,
        navigateToCreateBooking,
        employees,
        loadEmployees,
        addEmployee,
        editEmployee,
        removeEmployee
      }}
    >
      {children}
    </HotelContext.Provider>
  );
};

export const useHotel = () => {
  const context = useContext(HotelContext);
  if (!context) {
    throw new Error('useHotel must be used within a HotelProvider');
  }
  return context;
};
