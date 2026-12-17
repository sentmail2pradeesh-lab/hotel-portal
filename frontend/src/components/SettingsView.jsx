import React, { useState, useEffect } from 'react';
import { useHotel } from '../context/HotelContext';
import { computeMonthBreakdown } from '../utils/paymentBreakdown';
import { PaymentBreakdownBar } from './PaymentBreakdownBar';
import { api } from '../services/api';
import { formatCurrency, formatDate, exportToCSV, confirmDouble, localDateStr } from '../utils/formatters';
import { showError, showWarning, showSuccess } from '../utils/toast';
import { 
  Building2, 
  Plus, 
  Trash2, 
  Download, 
  Printer, 
  Calendar, 
  TrendingUp, 
  DollarSign, 
  CreditCard, 
  User, 
  CheckCircle2, 
  BedDouble,
  Upload,
  FileSignature,
  Clock,
  Edit2,
  X,
  Mail,
  UserPlus,
  KeyRound,
  ShieldCheck,
  Lock,
  MapPin,
  Phone,
  Eye,
  EyeOff,
  Sliders,
  Check,
  Copy,
  Shield,
  Sparkles,
  Users
} from 'lucide-react';
import { AddPropertyModal } from './AddPropertyModal';
import { EditPropertyModal } from './EditPropertyModal';
import { PageHeaderActions } from './PageHeaderActions';
import { PropertyTabs } from './PropertyTabs';
import { CreateManagerModal } from './CreateManagerModal';

export const SettingsView = () => {
  const { 
    currentUser,
    propertiesList,
    activePropertyId,
    switchProperty,
    deleteProperty,
    updateUserProfile,
    updateFirmLogo,
    updateESignature,
    updateSessionTimeout,
    changePassword,
    roomsList, 
    roomsDetails,
    addCustomRoom,
    addCustomRoomsBulk, 
    editCustomRoom,
    removeCustomRoom,
    featureToggles,
    updateRoleFeatureToggles,
    isSuperAdmin,
    isAdmin,
    impersonateUser,
    canAccess,
    bookings,
    expenses,
    bills,
    isRegisterOpen,
    employees = [],
    loadEmployees,
    addEmployee,
    editEmployee,
    removeEmployee
  } = useHotel();

  // Active section tab inside Settings: 'analytics' | 'rooms' | 'profile' | 'features' | 'vault' | 'employees'
  const [section, setSection] = useState('analytics');

  // Ensure restricted roles never land on an inaccessible default section
  useEffect(() => {
    if (section === 'analytics' && !canAccess('reports')) {
      setSection(canAccess('edit_rooms') ? 'rooms' : 'profile');
    } else if (section === 'rooms' && !canAccess('edit_rooms')) {
      setSection(canAccess('reports') ? 'analytics' : 'profile');
    }
  }, [section, canAccess]);
  const [showAddPropertyModal, setShowAddPropertyModal] = useState(false);
  const [showCreateManagerModal, setShowCreateManagerModal] = useState(false);
  const [timeoutSuccess, setTimeoutSuccess] = useState('');

  // Employees Roster State (Requirement 16)
  const [empFirmId, setEmpFirmId] = useState(activePropertyId || currentUser?.propertyId || '');

  // Follow the active property: when it changes, the roster moves to it and reloads its staff
  useEffect(() => {
    if (!activePropertyId) return;
    setEmpFirmId(activePropertyId);
    if (section === 'employees' && loadEmployees) loadEmployees(activePropertyId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePropertyId]);
  const [empRole, setEmpRole] = useState('Front Desk');
  const [empName, setEmpName] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empFeedback, setEmpFeedback] = useState('');
  const [empLoading, setEmpLoading] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState(null);

  // Delete Property Modal State
  const [propertyToDelete, setPropertyToDelete] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Password Change State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');
  const [pwdLoading, setPwdLoading] = useState(false);

  const handlePasswordChangeSubmit = async (e) => {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');

    if (!currentPassword) {
      setPwdError('Please enter your current password.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setPwdError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('New password and confirmation do not match.');
      return;
    }

    setPwdLoading(true);
    try {
      const res = await changePassword(currentPassword, newPassword);
      if (res.success) {
        setPwdSuccess('Your password has been changed successfully! (Dual-password login active)');
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        setPwdError(res.message || 'Failed to change password.');
      }
    } catch (err) {
      setPwdError(err.message || 'Error changing password.');
    } finally {
      setPwdLoading(false);
    }
  };

  // Edit Property State for Admin
  const [editingProp, setEditingProp] = useState(null);

  // Room Management State
  const [roomAddMode, setRoomAddMode] = useState('single'); // 'single' | 'bulk'
  const [newRoomNumber, setNewRoomNumber] = useState('');
  const [newRoomType, setNewRoomType] = useState('Deluxe Suite');
  const [newIsStaffRoom, setNewIsStaffRoom] = useState(false);

  // Bulk Rooms State
  const [bulkMode, setBulkMode] = useState('range'); // 'range' | 'custom'
  const [bulkStartRoom, setBulkStartRoom] = useState('101');
  const [bulkEndRoom, setBulkEndRoom] = useState('120');
  const [bulkRoomType, setBulkRoomType] = useState('Standard Room');
  const [bulkIsStaffRoom, setBulkIsStaffRoom] = useState(false);
  const [bulkCustomText, setBulkCustomText] = useState('');
  const [isBulkAdding, setIsBulkAdding] = useState(false);

  const [roomError, setRoomError] = useState('');
  const [roomSuccess, setRoomSuccess] = useState('');
  const [isAddingRoom, setIsAddingRoom] = useState(false);
  const [isSavingRoom, setIsSavingRoom] = useState(false);
  const [editingRoom, setEditingRoom] = useState(null); // { oldRoomNumber, newRoomNumber, roomType, isStaffRoom }

  // Feature Toggles State (Super Admin)
  const [togglesSuccess, setTogglesSuccess] = useState('');

  // Staff Credentials Vault State (Super Admin)
  const [staffList, setStaffList] = useState([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [vaultScope, setVaultScope] = useState('property'); // 'property' | 'all'
  const [vaultCopiedId, setVaultCopiedId] = useState(null);
  const [impersonatingId, setImpersonatingId] = useState(null);

  const fetchStaffVault = async () => {
    setStaffLoading(true);
    try {
      const data = await api.getManagers();
      setStaffList(data || []);
    } catch {
      // Fallback
    } finally {
      setStaffLoading(false);
    }
  };

  const handleToggleChange = async (roleName, key, currentValue) => {
    const updated = {
      ...(featureToggles[roleName] || {}),
      [key]: !currentValue
    };
    const res = await updateRoleFeatureToggles(roleName, updated);
    if (res.success) {
      setTogglesSuccess(`Feature permissions updated for ${roleName} role!`);
      setTimeout(() => setTogglesSuccess(''), 3500);
    }
  };

  const handleCopyStaffCredentials = (m) => {
    const loginUrl = window.location.origin;
    const propCode = m.propertyCode || propertiesList.find(p => p.firmId === m.propertyId)?.propertyCode || '';
    const text = 
`🏨 *STAFF CREDENTIALS & ACCESS VAULT*
Role: ${m.role || 'Manager'}
Full Name: ${m.name}
Login ID / Email: ${m.email}
Initial / Temp Password: ${m.tempPassword}
Property Code: ${propCode || 'N/A'}
Primary Property: ${propCode ? `[${propCode}] ` : ''}${m.propertyName || 'Hotel'}

Login Portal: ${loginUrl}
(Dual-password policy: Both initial password and any new password chosen by the user remain active for sign-in)`;

    navigator.clipboard.writeText(text);
    setVaultCopiedId(m.id);
    setTimeout(() => setVaultCopiedId(null), 3000);
  };

  const handleImpersonate = async (userId) => {
    setImpersonatingId(userId);
    const res = await impersonateUser(userId);
    setImpersonatingId(null);
    if (!res.success) {
      showError('Impersonation Failed', res.message || 'Failed to switch to user dashboard.');
    }
  };

  // Profile Update State
  const [firmName, setFirmName] = useState(currentUser?.firmName || '');
  const [firmAddress, setFirmAddress] = useState(currentUser?.firmAddress || '');
  const [firmPhone, setFirmPhone] = useState(currentUser?.firmPhone || '');
  const [workEmail, setWorkEmail] = useState(currentUser?.firmEmail || currentUser?.email || '');
  const [profileSuccess, setProfileSuccess] = useState('');

  useEffect(() => {
    if (currentUser) {
      setFirmName(currentUser.firmName || '');
      setFirmAddress(currentUser.firmAddress || currentUser.address || '');
      setFirmPhone(currentUser.firmPhone || currentUser.phone || '');
      setWorkEmail(currentUser.firmEmail || currentUser.email || '');
    }
  }, [currentUser]);

  // Analytics Date Filter State: 'all' | 'today' | 'month' | 'year' | 'custom'
  const [filterMode, setFilterMode] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // Add Room Handler
  const handleAddRoom = async (e) => {
    e.preventDefault();
    if (!isRegisterOpen) {
      setRoomError('Shift Register is Closed. Please open shift register to add rooms.');
      return;
    }
    setRoomError('');
    setRoomSuccess('');
    setIsAddingRoom(true);
    const addedNum = newRoomNumber.trim();
    const res = await addCustomRoom(newRoomNumber, newRoomType, newIsStaffRoom);
    setIsAddingRoom(false);
    if (!res?.success) {
      setRoomError(res?.message || 'Failed to add room.');
    } else {
      setRoomSuccess(`Room ${addedNum} added successfully to inventory!`);
      setNewRoomNumber('');
      setNewIsStaffRoom(false);
    }
  };

  // Bulk Add Rooms Handler
  const handleBulkAddRooms = async (e) => {
    e.preventDefault();
    if (!isRegisterOpen) {
      setRoomError('Shift Register is Closed. Please open shift register to add rooms.');
      return;
    }
    setRoomError('');
    setRoomSuccess('');

    let roomsToCreate = [];
    if (bulkMode === 'range') {
      const start = parseInt(bulkStartRoom, 10);
      const end = parseInt(bulkEndRoom, 10);
      if (isNaN(start) || isNaN(end)) {
        setRoomError('Please enter valid numeric room numbers.');
        return;
      }
      if (start > end) {
        setRoomError('Start Room Number cannot be greater than End Room Number.');
        return;
      }
      const count = end - start + 1;
      if (count > 200) {
        setRoomError('Maximum 200 rooms can be added in a single batch.');
        return;
      }
      for (let i = 0; i < count; i++) {
        roomsToCreate.push({
          roomNumber: String(start + i),
          roomType: bulkRoomType,
          isStaffRoom: bulkIsStaffRoom
        });
      }
    } else {
      const nums = bulkCustomText.split(/[,\n]+/).map(s => s.trim()).filter(Boolean);
      if (nums.length === 0) {
        setRoomError('Please enter at least one room number.');
        return;
      }
      roomsToCreate = nums.map(num => ({
        roomNumber: num,
        roomType: bulkRoomType,
        isStaffRoom: bulkIsStaffRoom
      }));
    }

    setIsBulkAdding(true);
    const res = await addCustomRoomsBulk(roomsToCreate);
    setIsBulkAdding(false);
    if (res.success) {
      setRoomSuccess(res.message);
      if (bulkMode === 'custom') setBulkCustomText('');
    } else {
      setRoomError(res.message);
    }
  };

  // Edit Room Handler
  const handleEditRoomSubmit = async (e) => {
    e.preventDefault();
    if (!editingRoom) return;
    setRoomError('');
    setRoomSuccess('');
    setIsSavingRoom(true);
    const res = await editCustomRoom(
      editingRoom.oldRoomNumber,
      editingRoom.newRoomNumber,
      editingRoom.isStaffRoom,
      editingRoom.roomType
    );
    setIsSavingRoom(false);
    if (res?.success) {
      setRoomSuccess(`Room ${editingRoom.newRoomNumber} updated successfully!`);
      setEditingRoom(null);
    } else {
      setRoomError(res?.message || 'Failed to update room.');
    }
  };

  // Delete Room Handler
  const handleDeleteRoom = async (roomNum) => {
    if (!isRegisterOpen) {
      showWarning('Shift Register Closed', 'Please open shift register to remove rooms.');
      return;
    }
    if (confirmDouble(
      `Remove Room ${roomNum} from property inventory?`,
      `PERMANENT DELETION: Are you double sure you want to remove Room ${roomNum}?`
    )) {
      const res = await removeCustomRoom(roomNum);
      if (res?.success) {
        showSuccess('Room Removed', `Room ${roomNum} removed from inventory.`);
      } else {
        showError('Failed to Remove Room', res?.message || 'Could not remove room.');
      }
    }
  };

  // Profile Save Handler
  const handleProfileSave = async (e) => {
    e.preventDefault();
    if (!isRegisterOpen) {
      showWarning('Shift Register Closed', 'Please open shift register to update profile.');
      return;
    }
    const res = await updateUserProfile(firmName, currentUser?.assignedManagerName || currentUser?.name, workEmail, firmAddress, firmPhone);
    if (res?.success) {
      setProfileSuccess('Property profile and contact details updated successfully!');
      setTimeout(() => setProfileSuccess(''), 4000);
    } else {
      showError('Update Failed', res?.message || 'Failed to update property profile.');
    }
  };

  // Date Filtering Logic for Analytics (local timezone to match IST stays)
  const todayStr = localDateStr();
  const currentMonthStr = todayStr.substring(0, 7); // YYYY-MM
  const currentYearStr = todayStr.substring(0, 4); // YYYY

  const isDateInFilter = (dateStr) => {
    if (!dateStr) return false;
    const itemDateStr = dateStr.split('T')[0];

    if (filterMode === 'today') {
      return itemDateStr === todayStr;
    }
    if (filterMode === 'month') {
      return itemDateStr.startsWith(currentMonthStr);
    }
    if (filterMode === 'year') {
      return itemDateStr.startsWith(currentYearStr);
    }
    if (filterMode === 'custom') {
      if (customStartDate && itemDateStr < customStartDate) return false;
      if (customEndDate && itemDateStr > customEndDate) return false;
      return true;
    }
    return true; // 'all'
  };

  // Drafts, Cancelled, and soft-hidden bookings are excluded from operational intake
  const filteredBookings = bookings.filter((b) => !b.isHidden && !['Draft', 'Cancelled'].includes(b.status) && isDateInFilter(b.checkIn || b.createdAt));
  const filteredExpenses = expenses.filter((e) => isDateInFilter(e.date));
  const filteredBills = bills.filter((b) => isDateInFilter(b.date));

  const totalFilteredIntake = filteredBookings.reduce((sum, b) => sum + (parseFloat(b.amountPaid) || 0), 0);
  const totalFilteredOutflow = filteredExpenses.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);
  const netFilteredProfit = totalFilteredIntake - totalFilteredOutflow;

  // Build unified audit log rows for CSV export & table display
  const unifiedLogs = [
    ...filteredBookings.map(b => ({
      date: b.checkIn || b.createdAt,
      type: 'Stay Booking',
      refId: b.id,
      description: `Guest Stay: ${b.guestName} (Room ${b.room})`,
      category: 'Inflow',
      amount: b.amountPaid,
      paidVia: b.paidVia || 'Cash'
    })),
    ...filteredExpenses.map(e => ({
      date: e.date,
      type: 'Daily Expense',
      refId: e.id,
      description: `[${e.category}] ${e.description}`,
      category: 'Outflow',
      amount: -e.amount,
      paidVia: 'Cash Outflow'
    })),
    ...filteredBills.map(b => ({
      date: b.date,
      type: 'Issued Bill',
      refId: b.id,
      description: `Bill Statement: ${b.guestName} (Room ${b.roomNo})`,
      category: 'Billing',
      amount: b.total,
      paidVia: 'Receipt Issued'
    }))
  ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  // CSV Export Handler
  const handleExportCSV = () => {
    const headers = ['Date', 'Log Type', 'Reference ID', 'Description', 'Category', 'Amount (INR)', 'Channel'];
    const rows = unifiedLogs.map(item => [
      formatDate(item.date),
      item.type,
      item.refId,
      item.description,
      item.category,
      item.amount,
      item.paidVia
    ]);
    exportToCSV(`property_financial_report_${filterMode}_${todayStr}.csv`, headers, rows, { docType: 'report', folder: 'reports' });
  };

  const handlePrintSummary = () => {
    window.print();
  };

  const occupiedRoomsSet = new Set((roomsDetails || []).filter(r => r.isOccupied).map(r => r.roomNumber));

  // Active property snapshot shown above the tabs (same figures the main dashboard uses)
  const activeInHouseCount = roomsDetails.filter(r => r.isOccupied).length;
  const activeStaffCount = roomsDetails.filter(r => r.isStaffRoom).length;
  const activeSellableCount = Math.max(0, roomsList.length - activeStaffCount);
  const activeAvailableCount = Math.max(0, activeSellableCount - activeInHouseCount);
  const activeProperty = propertiesList.find(p => p.firmId === activePropertyId);

  return (
    <div className="settings-view">
      <div className="page-header-row">
        <div>
          <h1 className="page-heading">Settings & Executive Analytics</h1>
          <p className="page-subheading">Common controls and active property overview. Choose a section below to manage its details.</p>
        </div>
        <PageHeaderActions />
      </div>

      <PropertyTabs />

      <div style={{ marginBottom: '16px' }}>
        <PaymentBreakdownBar items={computeMonthBreakdown(bookings)} />
      </div>

      {/* Common bar: property switcher + active property summary, shared by every tab below */}
      {propertiesList.length > 0 && (
        <div className="settings-common-bar" style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginBottom: '20px' }}>
          <div className="metrics-row" style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 0 }}>
            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Sellable Rooms</span>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value">{activeSellableCount}</span>
              </div>
              <div className="metric-card-footer"><span>{activeProperty?.firmName || 'Active property'}</span></div>
            </div>
            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">In-House Now</span>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value" style={{ color: '#d97706' }}>{activeInHouseCount}</span>
              </div>
              <div className="metric-card-footer"><span>Currently checked-in rooms</span></div>
            </div>
            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Available Now</span>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value" style={{ color: '#047857' }}>{activeAvailableCount}</span>
              </div>
              <div className="metric-card-footer"><span>Ready for new stays</span></div>
            </div>
            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Staff Quarters</span>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value">{activeStaffCount}</span>
              </div>
              <div className="metric-card-footer"><span>Excluded from guest inventory</span></div>
            </div>
          </div>
        </div>
      )}

      {/* Settings Navigation Tabs */}
      <div className="settings-pro-tabs">
        {canAccess('reports') && (
          <button 
            className={`settings-pro-tab-btn ${section === 'analytics' ? 'active' : ''}`}
            onClick={() => setSection('analytics')}
          >
            <TrendingUp size={16} /> Financial Analytics & Logs
          </button>
        )}
        {canAccess('edit_rooms') && (
          <button 
            className={`settings-pro-tab-btn ${section === 'rooms' ? 'active' : ''}`}
            onClick={() => setSection('rooms')}
          >
            <BedDouble size={16} /> Add & Manage Rooms
          </button>
        )}
        <button 
          className={`settings-pro-tab-btn ${section === 'profile' ? 'active' : ''}`}
          onClick={() => setSection('profile')}
        >
          <Building2 size={16} /> Firm Profile
        </button>
        {isSuperAdmin && (
          <button 
            className={`settings-pro-tab-btn ${section === 'features' ? 'active' : ''}`}
            onClick={() => setSection('features')}
          >
            <Sliders size={16} /> Feature Access Matrix
          </button>
        )}
        {isSuperAdmin && (
          <button 
            className={`settings-pro-tab-btn ${section === 'vault' ? 'active' : ''}`}
            onClick={() => {
              setSection('vault');
              fetchStaffVault();
            }}
          >
            <ShieldCheck size={16} /> Staff Credentials Vault
          </button>
        )}
        {(isSuperAdmin || isAdmin) && (
          <button 
            className={`settings-pro-tab-btn ${section === 'employees' ? 'active' : ''}`}
            onClick={() => {
              setSection('employees');
              const target = empFirmId || activePropertyId || currentUser?.propertyId;
              if (target && loadEmployees) loadEmployees(target);
            }}
          >
            <Users size={16} /> Employee Roster
          </button>
        )}
      </div>

      {/* SECTION 1: FINANCIAL ANALYTICS & LOGS */}
      {section === 'analytics' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          
          {/* Date Filter Bar */}
          <div className="toolbar-row" style={{ flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)', marginRight: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Calendar size={16} color="#d97706" /> Filter Logs:
              </span>
              <button 
                className={`btn-sub ${filterMode === 'today' ? 'active' : ''}`}
                style={{ padding: '7px 14px', fontSize: '12px', background: filterMode === 'today' ? '#f59e0b' : '', color: filterMode === 'today' ? '#000' : '' }}
                onClick={() => setFilterMode('today')}
              >
                Day-wise (Today)
              </button>
              <button 
                className={`btn-sub ${filterMode === 'month' ? 'active' : ''}`}
                style={{ padding: '7px 14px', fontSize: '12px', background: filterMode === 'month' ? '#f59e0b' : '', color: filterMode === 'month' ? '#000' : '' }}
                onClick={() => setFilterMode('month')}
              >
                Monthly
              </button>
              <button 
                className={`btn-sub ${filterMode === 'year' ? 'active' : ''}`}
                style={{ padding: '7px 14px', fontSize: '12px', background: filterMode === 'year' ? '#f59e0b' : '', color: filterMode === 'year' ? '#000' : '' }}
                onClick={() => setFilterMode('year')}
              >
                Yearly
              </button>
              <button 
                className={`btn-sub ${filterMode === 'all' ? 'active' : ''}`}
                style={{ padding: '7px 14px', fontSize: '12px', background: filterMode === 'all' ? '#f59e0b' : '', color: filterMode === 'all' ? '#000' : '' }}
                onClick={() => setFilterMode('all')}
              >
                All Time
              </button>
              <button 
                className={`btn-sub ${filterMode === 'custom' ? 'active' : ''}`}
                style={{ padding: '7px 14px', fontSize: '12px', background: filterMode === 'custom' ? '#f59e0b' : '', color: filterMode === 'custom' ? '#000' : '' }}
                onClick={() => setFilterMode('custom')}
              >
                Custom Range
              </button>
            </div>

            {filterMode === 'custom' && (
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <input 
                  type="date" 
                  className="form-input" 
                  value={customStartDate} 
                  onChange={(e) => setCustomStartDate(e.target.value)} 
                  placeholder="Start Date" 
                  style={{ padding: '6px 10px', fontSize: '12px' }}
                />
                <span style={{ fontSize: '12px' }}>to</span>
                <input 
                  type="date" 
                  className="form-input" 
                  value={customEndDate} 
                  onChange={(e) => setCustomEndDate(e.target.value)} 
                  placeholder="End Date" 
                  style={{ padding: '6px 10px', fontSize: '12px' }}
                />
              </div>
            )}

            <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto' }}>
              <button className="btn-main" onClick={handleExportCSV} style={{ padding: '8px 14px', fontSize: '13px' }}>
                <Download size={15} /> Download CSV Report
              </button>
              <button className="btn-sub" onClick={handlePrintSummary} style={{ padding: '8px 14px', fontSize: '13px' }}>
                <Printer size={15} /> Print Summary
              </button>
            </div>
          </div>

          {/* Filtered Metrics Summary */}
          <div className="metrics-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Filtered Intake</span>
                <div className="metric-icon-badge emerald">
                  <DollarSign size={15} />
                </div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value" style={{ color: '#047857' }}>
                  {formatCurrency(totalFilteredIntake)}
                </span>
              </div>
              <div className="metric-card-footer">
                <span className="metric-status-dot emerald" />
                <span>{filteredBookings.length} guest stay booking(s)</span>
              </div>
            </div>

            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Filtered Expenses</span>
                <div className="metric-icon-badge rose">
                  <CreditCard size={15} />
                </div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value" style={{ color: '#dc2626' }}>
                  {formatCurrency(totalFilteredOutflow)}
                </span>
              </div>
              <div className="metric-card-footer">
                <span className="metric-status-dot rose" />
                <span>{filteredExpenses.length} daily expense log(s)</span>
              </div>
            </div>

            <div className="metric-card">
              <div className="metric-card-header">
                <span className="metric-card-label">Net Operational Profit</span>
                <div className="metric-icon-badge blue">
                  <TrendingUp size={15} />
                </div>
              </div>
              <div className="metric-card-value-row">
                <span className="metric-card-value" style={{ color: netFilteredProfit >= 0 ? '#0284c7' : '#dc2626' }}>
                  {formatCurrency(netFilteredProfit)}
                </span>
              </div>
              <div className="metric-card-footer">
                <span>Intake minus operational outflow</span>
              </div>
            </div>
          </div>

          {/* Unified Ledger Log Table */}
          <div className="card-container" style={{ padding: '24px' }}>
            <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-main)', marginBottom: '16px', fontFamily: 'var(--font-sans)' }}>
              Consolidated Activity Ledger ({unifiedLogs.length} Records)
            </h2>

            {unifiedLogs.length === 0 ? (
              <div className="empty-state" style={{ padding: '40px 0' }}>
                <p>No transactions match the selected filter period.</p>
              </div>
            ) : (
              <table className="modern-table">
                <thead>
                  <tr>
                    <th>DATE (DD/MM/YYYY)</th>
                    <th>LOG TYPE</th>
                    <th>REFERENCE</th>
                    <th>DESCRIPTION</th>
                    <th>PAYMENT CHANNEL</th>
                    <th style={{ textAlign: 'right' }}>AMOUNT</th>
                  </tr>
                </thead>
                <tbody>
                  {unifiedLogs.map((log, index) => {
                    const isPositive = log.amount >= 0;
                    return (
                      <tr key={`${log.type}-${log.refId}-${index}`}>
                        <td style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{formatDate(log.date)}</td>
                        <td>
                          <span className="tag-badge" style={{
                            background: log.type === 'Stay Booking' ? '#ecfdf5' : log.type === 'Daily Expense' ? '#fef2f2' : '#fffbeb',
                            color: log.type === 'Stay Booking' ? '#047857' : log.type === 'Daily Expense' ? '#be123c' : '#b45309',
                            border: '1px solid currentColor'
                          }}>
                            {log.type}
                          </span>
                        </td>
                        <td className="mono" style={{ fontSize: '12px' }}>{log.refId}</td>
                        <td style={{ fontWeight: 600, color: 'var(--text-main)' }}>{log.description}</td>
                        <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{log.paidVia}</td>
                        <td className="mono" style={{ textAlign: 'right', fontWeight: 800, color: isPositive ? '#047857' : '#be123c', fontSize: '14px' }}>
                          {isPositive ? '+' : ''}{formatCurrency(log.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: ROOMS INVENTORY MANAGEMENT */}
      {section === 'rooms' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '24px' }}>
          
          {/* Add New Room Card */}
          <div className="card-container" style={{ padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-main)', margin: 0, fontFamily: 'var(--font-sans)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Plus size={18} color="#d97706" /> Add Rooms
              </h2>
              {/* Tab Switcher: Single vs Bulk */}
              <div style={{ display: 'flex', background: '#f1f5f9', padding: '3px', borderRadius: '8px', gap: '2px' }}>
                <button
                  type="button"
                  onClick={() => setRoomAddMode('single')}
                  style={{
                    padding: '4px 10px',
                    fontSize: '12px',
                    fontWeight: 600,
                    borderRadius: '6px',
                    border: 'none',
                    background: roomAddMode === 'single' ? '#ffffff' : 'transparent',
                    color: roomAddMode === 'single' ? 'var(--text-main)' : 'var(--text-muted)',
                    boxShadow: roomAddMode === 'single' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                    cursor: 'pointer'
                  }}
                >
                  Single Room
                </button>
                <button
                  type="button"
                  onClick={() => setRoomAddMode('bulk')}
                  style={{
                    padding: '4px 10px',
                    fontSize: '12px',
                    fontWeight: 700,
                    borderRadius: '6px',
                    border: 'none',
                    background: roomAddMode === 'bulk' ? '#0f172a' : 'transparent',
                    color: roomAddMode === 'bulk' ? '#ffffff' : 'var(--text-muted)',
                    boxShadow: roomAddMode === 'bulk' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  ⚡ Bulk Add
                </button>
              </div>
            </div>

            {roomError && <div className="auth-error-banner">{roomError}</div>}
            {roomSuccess && <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', padding: '10px 14px', borderRadius: 'var(--radius-md)', fontSize: '13px', fontWeight: 600, marginBottom: '16px' }}>{roomSuccess}</div>}

            {roomAddMode === 'single' ? (
              <form onSubmit={handleAddRoom} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div className="form-group">
                  <label className="form-label">Room Identifier / Suite No. <span style={{ color: '#e11d48' }}>*</span></label>
                  <input 
                    type="text" 
                    className="form-input mono" 
                    placeholder="e.g. 501, Deluxe-B, Villa-1" 
                    value={newRoomNumber} 
                    onChange={(e) => setNewRoomNumber(e.target.value)} 
                    required 
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Room Category / Type</label>
                  <select
                    className="form-select"
                    value={newRoomType}
                    onChange={(e) => setNewRoomType(e.target.value)}
                  >
                    <option value="Deluxe Suite">Deluxe Suite</option>
                    <option value="Executive Room">Executive Room</option>
                    <option value="Standard Room">Standard Room</option>
                    <option value="Family Villa">Family Villa</option>
                    <option value="Dormitory">Dormitory</option>
                  </select>
                </div>

                <div className="form-group">
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: 600, color: newIsStaffRoom ? '#7c3aed' : 'var(--text-main)' }}>
                    <input
                      type="checkbox"
                      checked={newIsStaffRoom}
                      onChange={(e) => setNewIsStaffRoom(e.target.checked)}
                      style={{ width: '16px', height: '16px', accentColor: '#7c3aed' }}
                    />
                    <span>Mark as Staff Room (Non-Sellable Quarter)</span>
                  </label>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginTop: '2px' }}>
                    Staff quarters are automatically deducted from sellable inventory.
                  </span>
                </div>

                <button 
                  type="submit" 
                  className="btn-main" 
                  disabled={!isRegisterOpen || isAddingRoom}
                  style={{ width: '100%', padding: '10px', fontSize: '14px', marginTop: '8px' }}
                  title={isRegisterOpen ? "Add Room to Inventory" : "Shift Register is Closed (View-Only Mode)"}
                >
                  <Plus size={16} /> {isAddingRoom ? 'Adding Room...' : 'Add Room to Inventory'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleBulkAddRooms} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', background: '#f8fafc', padding: '4px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <button
                    type="button"
                    onClick={() => setBulkMode('range')}
                    style={{
                      padding: '6px',
                      fontSize: '12px',
                      fontWeight: 600,
                      borderRadius: '6px',
                      border: 'none',
                      background: bulkMode === 'range' ? '#0f172a' : 'transparent',
                      color: bulkMode === 'range' ? '#ffffff' : 'var(--text-muted)',
                      cursor: 'pointer'
                    }}
                  >
                    Number Range
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkMode('custom')}
                    style={{
                      padding: '6px',
                      fontSize: '12px',
                      fontWeight: 600,
                      borderRadius: '6px',
                      border: 'none',
                      background: bulkMode === 'custom' ? '#0f172a' : 'transparent',
                      color: bulkMode === 'custom' ? '#ffffff' : 'var(--text-muted)',
                      cursor: 'pointer'
                    }}
                  >
                    Custom List
                  </button>
                </div>

                {bulkMode === 'range' ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <div className="form-group">
                      <label className="form-label">Start Room No. <span style={{ color: '#e11d48' }}>*</span></label>
                      <input
                        type="text"
                        className="form-input mono"
                        placeholder="e.g. 101"
                        value={bulkStartRoom}
                        onChange={(e) => setBulkStartRoom(e.target.value)}
                        required
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">End Room No. <span style={{ color: '#e11d48' }}>*</span></label>
                      <input
                        type="text"
                        className="form-input mono"
                        placeholder="e.g. 120"
                        value={bulkEndRoom}
                        onChange={(e) => setBulkEndRoom(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                ) : (
                  <div className="form-group">
                    <label className="form-label">Comma or Line Separated Rooms <span style={{ color: '#e11d48' }}>*</span></label>
                    <textarea
                      className="form-input mono"
                      placeholder="e.g. 201, 202, 203, 204, 301, 302"
                      value={bulkCustomText}
                      onChange={(e) => setBulkCustomText(e.target.value)}
                      rows={3}
                      required
                    />
                  </div>
                )}

                <div className="form-group">
                  <label className="form-label">Room Category / Type</label>
                  <select
                    className="form-select"
                    value={bulkRoomType}
                    onChange={(e) => setBulkRoomType(e.target.value)}
                  >
                    <option value="Standard Room">Standard Room</option>
                    <option value="Deluxe Suite">Deluxe Suite</option>
                    <option value="Executive Room">Executive Room</option>
                    <option value="Family Villa">Family Villa</option>
                    <option value="Dormitory">Dormitory</option>
                  </select>
                </div>

                <div className="form-group">
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: 600, color: bulkIsStaffRoom ? '#7c3aed' : 'var(--text-main)' }}>
                    <input
                      type="checkbox"
                      checked={bulkIsStaffRoom}
                      onChange={(e) => setBulkIsStaffRoom(e.target.checked)}
                      style={{ width: '16px', height: '16px', accentColor: '#7c3aed' }}
                    />
                    <span>Mark all as Staff Rooms (Non-Sellable)</span>
                  </label>
                </div>

                {bulkMode === 'range' && !isNaN(parseInt(bulkStartRoom, 10)) && !isNaN(parseInt(bulkEndRoom, 10)) && parseInt(bulkEndRoom, 10) >= parseInt(bulkStartRoom, 10) && (
                  <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534', padding: '8px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: 600 }}>
                    Will create <strong>{parseInt(bulkEndRoom, 10) - parseInt(bulkStartRoom, 10) + 1}</strong> rooms: {bulkStartRoom} ... {bulkEndRoom}
                  </div>
                )}

                <button 
                  type="submit" 
                  className="btn-main" 
                  disabled={!isRegisterOpen || isBulkAdding}
                  style={{ width: '100%', padding: '10px', fontSize: '14px', marginTop: '8px' }}
                  title={isRegisterOpen ? "Bulk Add Rooms" : "Shift Register is Closed"}
                >
                  {isBulkAdding ? 'Adding Rooms...' : '⚡ Bulk Add Rooms to Inventory'}
                </button>
              </form>
            )}
          </div>

          {/* Rooms Grid */}
          <div className="card-container" style={{ padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-main)', fontFamily: 'var(--font-sans)' }}>
                  Active Property Rooms ({roomsList.length} Total)
                </h2>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  Vacant rooms highlighted in vibrant green. Super Admin & Admin can edit numbers and types.
                </p>
              </div>

              <div style={{ display: 'flex', gap: '10px', fontSize: '11px', fontWeight: 700 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#047857', background: '#ecfdf5', padding: '3px 8px', borderRadius: '4px', border: '1px solid #a7f3d0' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981' }}></span> Available
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#be123c', background: '#fff1f2', padding: '3px 8px', borderRadius: '4px', border: '1px solid #fca5a5' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#f43f5e' }}></span> Occupied
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#6d28d9', background: '#f5f3ff', padding: '3px 8px', borderRadius: '4px', border: '1px solid #c4b5fd' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#8b5cf6' }}></span> Staff
                </span>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '12px' }}>
              {roomsList.map((r) => {
                const detail = (roomsDetails || []).find(d => d.roomNumber === r);
                const isStaff = Boolean(detail?.isStaffRoom);
                const isOccupied = occupiedRoomsSet.has(r);
                const isAvailable = !isOccupied && !isStaff;

                return (
                  <div key={r} style={{
                    background: isOccupied ? '#fff1f2' : (isStaff ? '#f5f3ff' : '#ecfdf5'),
                    border: isOccupied 
                      ? '1.5px solid #fca5a5' 
                      : (isStaff ? '1.5px solid #c4b5fd' : '2px solid #10b981'),
                    borderRadius: 'var(--radius-md)',
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '10px',
                    boxShadow: isAvailable ? '0 2px 8px rgba(16, 185, 129, 0.12)' : 'none'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <div className="mono" style={{ fontSize: '17px', fontWeight: 800, color: isOccupied ? '#be123c' : (isStaff ? '#6d28d9' : '#047857') }}>
                          Room {r}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                          {detail?.roomType || 'Standard'}
                        </div>
                      </div>

                      <span style={{
                        fontSize: '10px',
                        fontWeight: 800,
                        padding: '2px 6px',
                        borderRadius: '4px',
                        background: isOccupied ? '#fee2e2' : (isStaff ? '#ede9fe' : '#d1fae5'),
                        color: isOccupied ? '#b91c1c' : (isStaff ? '#6d28d9' : '#047857'),
                        border: `1px solid ${isOccupied ? '#fca5a5' : (isStaff ? '#c4b5fd' : '#10b981')}`
                      }}>
                        {isOccupied ? 'Occupied' : (isStaff ? 'Staff' : 'Available')}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px', borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: '8px' }}>
                      {/* Edit Room Button for SA and Admin */}
                      {(isSuperAdmin || isAdmin) && (
                        <button
                          className="icon-btn"
                          disabled={!isRegisterOpen}
                          onClick={() => setEditingRoom({
                            oldRoomNumber: r,
                            newRoomNumber: r,
                            roomType: detail?.roomType || 'Deluxe Suite',
                            isStaffRoom: Boolean(detail?.isStaffRoom)
                          })}
                          style={{ color: '#0284c7', padding: '4px' }}
                          title="Edit Room Number & Category"
                        >
                          <Edit2 size={13} />
                        </button>
                      )}

                      {!isOccupied && (isSuperAdmin || isAdmin) && (
                        <button 
                          className="icon-btn" 
                          disabled={!isRegisterOpen}
                          onClick={() => handleDeleteRoom(r)}
                          style={{ color: '#94a3b8', padding: '4px' }}
                          title={isRegisterOpen ? "Remove Room" : "Shift Register is Closed (View-Only Mode)"}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

        </div>
      )}

      {/* SECTION 3: FIRM & PROFILE SETTINGS */}
      {section === 'profile' && (
        <div className="settings-view-container" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          
          {/* Properties Portfolio & Switcher Card */}
          <div className="settings-section-card">
            <div className="settings-section-header">
              <div className="settings-section-title-group">
                <h2>
                  <Building2 size={20} color="#d97706" /> Properties Portfolio ({propertiesList.length})
                </h2>
                <p>
                  Properties owned and managed under your administrative account.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                {(isSuperAdmin || isAdmin) && (
                  <button 
                    className="btn-sub" 
                    onClick={() => setShowCreateManagerModal(true)} 
                    style={{ padding: '8px 14px', fontSize: '13px', background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0' }}
                  >
                    <UserPlus size={15} /> Create Manager
                  </button>
                )}
                {isSuperAdmin && (
                  <button 
                    className="btn-main" 
                    onClick={() => setShowAddPropertyModal(true)} 
                    style={{ padding: '8px 14px', fontSize: '13px' }}
                  >
                    <Plus size={15} /> Add New Property
                  </button>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {propertiesList.map((p) => {
                const isActive = p.firmId === activePropertyId;
                return (
                  <div
                    key={p.firmId}
                    className={`property-item-pro ${isActive ? 'active-item' : 'inactive-item'}`}
                  >
                    <div className="prop-identity-group">
                      <div className="prop-avatar-box">
                        <img 
                          src={p.firmLogo || "/aszen_ventures.jpeg"} 
                          alt={p.firmName} 
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                        />
                      </div>
                      <div className="prop-info-col">
                        {p.propertyCode && (
                          <div style={{ marginBottom: '3px' }}>
                            <span className="prop-code-badge" style={{
                              fontFamily: 'monospace',
                              fontWeight: 800,
                              fontSize: '11px',
                              letterSpacing: '0.5px',
                              background: '#ccfbf1',
                              color: '#0f766e',
                              border: '1px solid #99f6e4',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              display: 'inline-block'
                            }}>
                              PROPERTY CODE: {p.propertyCode}
                            </span>
                          </div>
                        )}
                        <div className="prop-name-row">
                          <span className="prop-main-name">{p.firmName}</span>
                        </div>
                        <div className="prop-firmid-tag">
                          Firm ID: <code>{p.firmId}</code>
                        </div>
                        {p.name && (
                          <div className="prop-manager-badge">
                            <User size={12} className="prop-manager-icon" />
                            <span className="prop-manager-label">Manager:</span>
                            <span className="prop-manager-name">{p.name}</span>
                            {p.email && <span className="prop-manager-email">({p.email})</span>}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="prop-actions-pro">
                      {isSuperAdmin && (
                        <button
                          className="icon-btn"
                          style={{ color: '#0284c7' }}
                          onClick={() => setEditingProp(p)}
                          title="Edit Property Details"
                        >
                          <Edit2 size={15} />
                        </button>
                      )}
                      {isSuperAdmin && (
                        <button
                          className="icon-btn"
                          style={{ color: '#dc2626' }}
                          onClick={() => {
                            setPropertyToDelete(p);
                            setDeleteError('');
                          }}
                          title="Delete Property (Super Admin Only)"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                      {isActive ? (
                        <span className="prop-active-pill">
                          <span className="pulse-dot" />
                          Active Dashboard
                        </span>
                      ) : (
                        <button
                          className="prop-switch-btn"
                          onClick={() => switchProperty(p.firmId)}
                        >
                          Switch to Dashboard
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Branding & Assets Grid (Property Logo & E-Signature) */}
          <div className="branding-grid-pro">
            {/* Custom Property Logo Upload Card */}
            <div className="branding-card-pro">
              <div>
                <h2 style={{ fontSize: '17px', fontWeight: 700, color: 'var(--text-main)', marginBottom: '4px', fontFamily: 'var(--font-sans)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Building2 size={19} color="#f59e0b" /> Property Header Logo
                </h2>
                <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)', margin: '0 0 14px 0' }}>
                  Upload your brand logo for the website header and PDF invoices.
                </p>

                <div className="branding-preview-stage">
                  <div style={{
                    width: '60px',
                    height: '60px',
                    borderRadius: 'var(--radius-md)',
                    background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
                    flexShrink: 0
                  }}>
                    <img 
                      src={currentUser?.firmLogo || "/aszen_ventures.jpeg"} 
                      alt="Brand Logo" 
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                    />
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--text-main)' }}>
                      {currentUser?.firmLogo && currentUser?.firmLogo !== '/aszen_ventures.jpeg' ? 'Custom Brand Logo' : 'Aszen Ventures Logo (Default)'}
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px', marginBottom: '10px' }}>
                      Square PNG, JPG, or SVG (max 2MB)
                    </div>

                    {isSuperAdmin ? (
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <input
                          type="file"
                          accept="image/*"
                          id="property-logo-upload-input"
                          disabled={!isRegisterOpen}
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            if (!isRegisterOpen) return;
                            const file = e.target.files[0];
                            e.target.value = '';
                            if (file) {
                              if (file.size > 2 * 1024 * 1024) {
                                showError('File Too Large', 'Logo image must be 2MB or smaller.');
                                return;
                              }
                              const reader = new FileReader();
                              reader.onloadend = async () => {
                                const res = await updateFirmLogo(reader.result);
                                if (res?.success) {
                                  showSuccess('Logo Updated', 'Property header logo saved.');
                                } else {
                                  showError('Upload Failed', res?.message || 'Could not update logo.');
                                }
                              };
                              reader.readAsDataURL(file);
                            }
                          }}
                        />
                        <label 
                          htmlFor="property-logo-upload-input" 
                          className="btn-main" 
                          style={{ 
                            padding: '6px 14px', 
                            fontSize: '12px', 
                            cursor: isRegisterOpen ? 'pointer' : 'not-allowed', 
                            margin: 0,
                            opacity: isRegisterOpen ? 1 : 0.55
                          }}
                          title={isRegisterOpen ? "Upload Custom Logo" : "Shift Register is Closed (View-Only Mode)"}
                        >
                          <Upload size={13} /> Upload Logo
                        </label>

                        {currentUser?.firmLogo && currentUser?.firmLogo !== '/aszen_ventures.jpeg' && (
                          <button 
                            className="btn-sub" 
                            style={{ padding: '6px 12px', fontSize: '12px', color: '#be123c' }}
                            disabled={!isRegisterOpen}
                            onClick={async () => {
                              const res = await updateFirmLogo('/aszen_ventures.jpeg');
                              if (res?.success) {
                                showSuccess('Logo Reset', 'Restored default Aszen Ventures logo.');
                              } else {
                                showError('Reset Failed', res?.message || 'Could not reset logo.');
                              }
                            }}
                            title={isRegisterOpen ? "Reset to Aszen Ventures Logo" : "Shift Register is Closed (View-Only Mode)"}
                          >
                            Reset to Default
                          </button>
                        )}
                      </div>
                    ) : (
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                        Property branding logo is managed exclusively by Super Admin.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Property Manager E-Signature Card */}
            <div className="branding-card-pro">
              <div>
                <h2 style={{ fontSize: '17px', fontWeight: 700, color: 'var(--text-main)', marginBottom: '4px', fontFamily: 'var(--font-sans)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FileSignature size={19} color="#047857" /> Manager E-Signature
                </h2>
                {isSuperAdmin ? (
                  <div>
                    <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)', margin: '0 0 14px 0' }}>
                      Attached automatically to guest room receipts by on-duty property managers.
                    </p>

                    <div className="branding-preview-stage">
                      <div style={{
                        width: '120px',
                        height: '54px',
                        borderRadius: 'var(--radius-md)',
                        background: '#ffffff',
                        border: '1px solid #cbd5e1',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        overflow: 'hidden',
                        padding: '4px',
                        flexShrink: 0
                      }}>
                        {currentUser?.eSignature ? (
                          <img src={currentUser.eSignature} alt="E-Signature" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                        ) : (
                          <span style={{ fontSize: '11px', color: '#94a3b8', fontStyle: 'italic' }}>No Signature</span>
                        )}
                      </div>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--text-main)' }}>
                          {currentUser?.eSignature ? 'Digital Signature on File' : 'No Signature Uploaded'}
                        </div>
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                          {currentUser?.eSignature 
                            ? 'Attached to guest checkout invoices.' 
                            : 'Invited manager can upload on their dashboard.'}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div>
                    <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)', margin: '0 0 14px 0' }}>
                      Upload your digital signature image to attach on room bills & receipts.
                    </p>

                    <div className="branding-preview-stage">
                      <div style={{
                        width: '120px',
                        height: '54px',
                        borderRadius: 'var(--radius-md)',
                        background: '#ffffff',
                        border: '1px solid #cbd5e1',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        overflow: 'hidden',
                        padding: '4px',
                        flexShrink: 0
                      }}>
                        {currentUser?.eSignature ? (
                          <img src={currentUser.eSignature} alt="E-Signature" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                        ) : (
                          <span style={{ fontSize: '11px', color: '#94a3b8', fontStyle: 'italic' }}>No Signature</span>
                        )}
                      </div>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--text-main)' }}>
                          {currentUser?.eSignature ? 'Signature Uploaded' : 'No Signature'}
                        </div>
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px', marginBottom: '10px' }}>
                          Transparent PNG or dark ink scan
                        </div>

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <input
                            type="file"
                            accept="image/*"
                            id="manager-esignature-upload-input"
                            disabled={!isRegisterOpen}
                            style={{ display: 'none' }}
                            onChange={(e) => {
                              if (!isRegisterOpen) return;
                              const file = e.target.files[0];
                              e.target.value = '';
                              if (file) {
                                if (file.size > 2 * 1024 * 1024) {
                                  showError('File Too Large', 'Signature image must be 2MB or smaller.');
                                  return;
                                }
                                const reader = new FileReader();
                                reader.onloadend = async () => {
                                  const res = await updateESignature(reader.result);
                                  if (res?.success) {
                                    showSuccess('Signature Updated', 'Digital signature saved.');
                                  } else {
                                    showError('Upload Failed', res?.message || 'Could not save signature.');
                                  }
                                };
                                reader.readAsDataURL(file);
                              }
                            }}
                          />
                          <label 
                            htmlFor="manager-esignature-upload-input" 
                            className="btn-main" 
                            style={{ 
                              padding: '6px 14px', 
                              fontSize: '12px', 
                              cursor: isRegisterOpen ? 'pointer' : 'not-allowed', 
                              margin: 0, 
                              background: '#047857', 
                              borderColor: '#047857',
                              opacity: isRegisterOpen ? 1 : 0.55
                            }}
                            title={isRegisterOpen ? "Upload E-Signature" : "Shift Register is Closed (View-Only Mode)"}
                          >
                            <Upload size={13} /> Upload Signature
                          </label>

                          {currentUser?.eSignature && (
                            <button 
                              className="btn-sub" 
                              style={{ padding: '6px 12px', fontSize: '12px', color: '#be123c' }}
                              disabled={!isRegisterOpen}
                              onClick={async () => {
                                const res = await updateESignature('');
                                if (res?.success) {
                                  showSuccess('Signature Removed', 'Digital signature cleared.');
                                } else {
                                  showError('Remove Failed', res?.message || 'Could not remove signature.');
                                }
                              }}
                              title={isRegisterOpen ? "Remove Signature" : "Shift Register is Closed (View-Only Mode)"}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Manager & Property Info Form Card (For Overall Admin Only) */}
          {isSuperAdmin && (
            <div className="card-container" style={{ padding: '28px' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-main)', marginBottom: '6px', fontFamily: 'var(--font-sans)' }}>
                Property Profile & Contact Info
              </h2>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '20px' }}>
                Update property name, physical address, and front desk contact details.
              </p>

              {profileSuccess && (
                <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', padding: '12px 16px', borderRadius: 'var(--radius-md)', fontSize: '13px', fontWeight: 700, marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <CheckCircle2 size={16} /> {profileSuccess}
                </div>
              )}

              <form onSubmit={handleProfileSave} className="auth-form">
                <div className="form-group">
                  <label className="form-label">Property / Firm Name (Header Title)</label>
                  <div className="input-icon-wrapper">
                    <Building2 size={16} className="input-icon" />
                    <input 
                      type="text" 
                      className="form-input icon-padded" 
                      value={firmName} 
                      onChange={(e) => setFirmName(e.target.value)} 
                      required 
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Property Location / Address</label>
                  <div className="input-icon-wrapper">
                    <MapPin size={16} className="input-icon" />
                    <input 
                      type="text" 
                      className="form-input icon-padded" 
                      placeholder="e.g. 12 Beach Boulevard, Goa"
                      value={firmAddress} 
                      onChange={(e) => setFirmAddress(e.target.value)} 
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label className="form-label">Front Desk Phone</label>
                    <div className="input-icon-wrapper">
                      <Phone size={16} className="input-icon" />
                      <input 
                        type="tel" 
                        className="form-input icon-padded" 
                        placeholder="e.g. +91 98765 43210"
                        value={firmPhone} 
                        onChange={(e) => setFirmPhone(e.target.value)} 
                      />
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label">Front Desk Email</label>
                    <div className="input-icon-wrapper">
                      <Mail size={16} className="input-icon" />
                      <input 
                        type="email" 
                        className="form-input icon-padded" 
                        placeholder="e.g. frontdesk@hotel.com"
                        value={workEmail} 
                        onChange={(e) => setWorkEmail(e.target.value)} 
                      />
                    </div>
                  </div>
                </div>

                {/* Assigned Manager Status */}
                <div style={{
                  marginTop: '12px',
                  padding: '14px 16px',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexWrap: 'wrap'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '8px',
                      background: currentUser?.assignedManagerName ? '#ecfdf5' : '#fef3c7',
                      color: currentUser?.assignedManagerName ? '#047857' : '#b45309',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}>
                      <User size={18} />
                    </div>
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)' }}>
                        Assigned Property Manager: {currentUser?.assignedManagerName || 'None Assigned Yet'}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                        {currentUser?.assignedManagerName
                          ? `This manager is assigned to operate ${currentUser?.firmName || 'this property'}.`
                          : 'You can delegate daily frontdesk operations by creating a manager account.'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-sub"
                    style={{ fontSize: '12px', padding: '6px 12px', whiteSpace: 'nowrap' }}
                    onClick={() => setShowCreateManagerModal(true)}
                  >
                    <UserPlus size={13} /> {currentUser?.assignedManagerName ? 'Manage Staff' : 'Assign Manager'}
                  </button>
                </div>

                <button 
                  type="submit" 
                  className="btn-main" 
                  disabled={!isRegisterOpen}
                  style={{ width: '100%', padding: '12px', fontSize: '15px', marginTop: '16px' }}
                  title={isRegisterOpen ? "Save Profile Settings" : "Shift Register is Closed (View-Only Mode)"}
                >
                  Save Property Settings
                </button>
              </form>
            </div>
          )}

          {/* Property Session Timeout & Security Controls */}
          <div className="card-container" style={{ padding: '28px' }}>
            <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-main)', marginBottom: '6px', fontFamily: 'var(--font-sans)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Clock size={20} color="#d97706" /> Session Timeout & Security Controls
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '20px' }}>
              Configure automatic session inactivity timeout for this property account. Sessions stay isolated per browser tab—opening a new tab or closing the browser requires re-authentication.
            </p>

            {timeoutSuccess && (
              <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', padding: '12px 16px', borderRadius: 'var(--radius-md)', fontSize: '13px', fontWeight: 700, marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <CheckCircle2 size={16} /> {timeoutSuccess}
              </div>
            )}

            <div className="form-group">
              <label className="form-label">Inactivity Session Timeout Duration</label>
              <select
                className="form-input"
                style={{ width: '100%', cursor: 'pointer', fontWeight: 600 }}
                value={currentUser?.sessionTimeoutMinutes || 15}
                onChange={async (e) => {
                  const val = parseInt(e.target.value, 10);
                  const res = await updateSessionTimeout(val);
                  if (res?.success) {
                    setTimeoutSuccess(`Session timeout updated to ${val} minutes of inactivity for ${currentUser?.firmName || 'Property'}.`);
                    setTimeout(() => setTimeoutSuccess(''), 4000);
                  } else {
                    showError('Update Failed', res?.message || 'Failed to update session timeout.');
                  }
                }}
              >
                <option value={5}>5 Minutes Inactivity</option>
                <option value={10}>10 Minutes Inactivity</option>
                <option value={15}>15 Minutes Inactivity (Default)</option>
                <option value={30}>30 Minutes Inactivity</option>
                <option value={60}>60 Minutes Inactivity (1 Hour)</option>
              </select>
            </div>

            <div style={{ background: '#f8fafc', padding: '14px 16px', borderRadius: 'var(--radius-md)', border: '1px solid #e2e8f0', fontSize: '12px', color: 'var(--text-secondary)', marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>🔒 Security Policy Active:</div>
              <div>• <strong>Per-Tab Session Isolation:</strong> Pressing F5 keeps the current tab signed in, while opening a new tab or closing the tab/browser requires a fresh login.</div>
              <div>• <strong>Login Navigation:</strong> Upon successful login, portal always opens directly on the Overview homepage.</div>
            </div>
          </div>

          {/* Security & Change Password Card */}
          <div className="card-container" style={{ padding: '28px' }}>
            <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-main)', marginBottom: '6px', fontFamily: 'var(--font-sans)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <KeyRound size={20} color="#047857" /> Security & Password Management
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '20px' }}>
              Update your account login password anytime.
            </p>

            {pwdSuccess && (
              <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', padding: '12px 16px', borderRadius: 'var(--radius-md)', fontSize: '13px', fontWeight: 700, marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <CheckCircle2 size={16} /> {pwdSuccess}
              </div>
            )}

            {pwdError && (
              <div className="auth-error-banner" style={{ marginBottom: '20px' }}>
                {pwdError}
              </div>
            )}

            <form onSubmit={handlePasswordChangeSubmit} className="auth-form" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group">
                <label className="form-label">Current Password <span style={{ color: '#e11d48' }}>*</span></label>
                <div className="input-icon-wrapper" style={{ position: 'relative' }}>
                  <Lock size={16} className="input-icon" />
                  <input
                    type={showCurrentPwd ? 'text' : 'password'}
                    className="form-input icon-padded"
                    placeholder="Enter your current password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    style={{ paddingRight: '40px' }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPwd(prev => !prev)}
                    style={{
                      position: 'absolute',
                      right: '12px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      padding: '4px',
                      cursor: 'pointer',
                      color: '#64748b',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                    tabIndex={-1}
                    title={showCurrentPwd ? 'Hide password' : 'Show password'}
                  >
                    {showCurrentPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">New Password <span style={{ color: '#e11d48' }}>*</span></label>
                <div className="input-icon-wrapper" style={{ position: 'relative' }}>
                  <KeyRound size={16} className="input-icon" />
                  <input
                    type={showNewPwd ? 'text' : 'password'}
                    className="form-input icon-padded"
                    placeholder="Enter new password (min. 6 characters)"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    style={{ paddingRight: '40px' }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPwd(prev => !prev)}
                    style={{
                      position: 'absolute',
                      right: '12px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      padding: '4px',
                      cursor: 'pointer',
                      color: '#64748b',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                    tabIndex={-1}
                    title={showNewPwd ? 'Hide password' : 'Show password'}
                  >
                    {showNewPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Confirm New Password <span style={{ color: '#e11d48' }}>*</span></label>
                <div className="input-icon-wrapper" style={{ position: 'relative' }}>
                  <ShieldCheck size={16} className="input-icon" />
                  <input
                    type={showConfirmPwd ? 'text' : 'password'}
                    className="form-input icon-padded"
                    placeholder="Re-enter new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    style={{ paddingRight: '40px' }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPwd(prev => !prev)}
                    style={{
                      position: 'absolute',
                      right: '12px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      padding: '4px',
                      cursor: 'pointer',
                      color: '#64748b',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                    tabIndex={-1}
                    title={showConfirmPwd ? 'Hide password' : 'Show password'}
                  >
                    {showConfirmPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="btn-main"
                disabled={pwdLoading}
                style={{ padding: '10px 18px', fontSize: '13px', width: 'fit-content' }}
              >
                {pwdLoading ? 'Updating Password...' : 'Update Password'}
              </button>
            </form>
          </div>

        </div>
      )}

      {/* SECTION 4: FEATURE ACCESS MATRIX (SUPER ADMIN ONLY) */}
      {section === 'features' && isSuperAdmin && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <div className="card-container" style={{ padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <div>
                <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-main)', fontFamily: 'var(--font-sans)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Sliders size={20} color="#d97706" /> Role-Based Feature Access Matrix
                </h2>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  Toggle and release features dynamically for Admin and Manager accounts across the system.
                </p>
              </div>
            </div>

            {togglesSuccess && (
              <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', padding: '12px 16px', borderRadius: 'var(--radius-md)', fontSize: '13px', fontWeight: 700, margin: '14px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <CheckCircle2 size={16} /> {togglesSuccess}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '24px', marginTop: '16px' }}>
              {/* Admin Permissions Column */}
              <div style={{
                background: '#f8fafc',
                borderRadius: 'var(--radius-md)',
                border: '1.5px solid #c7d2fe',
                padding: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Shield size={18} color="#4f46e5" />
                    <div>
                      <h3 style={{ margin: 0, fontSize: '15px', color: '#1e1b4b', fontWeight: 800 }}>Admin Permissions</h3>
                      <span style={{ fontSize: '11px', color: '#6366f1' }}>Oversees all properties and managers</span>
                    </div>
                  </div>
                  <span style={{ fontSize: '11px', fontWeight: 800, background: '#eef2ff', color: '#4f46e5', padding: '3px 8px', borderRadius: '4px' }}>
                    ADMIN ROLE
                  </span>
                </div>

                {[
                  { key: 'bookings', label: 'Stay Bookings & Check-ins', desc: 'Create, modify, and checkout guest stays' },
                  { key: 'expenses', label: 'Daily Expense Logging', desc: 'Log and monitor operational expenditures' },
                  { key: 'bills', label: 'Billing Statements & Receipts', desc: 'Generate and print guest room bills' },
                  { key: 'guest_ids', label: 'Guest Identity Vault', desc: 'View and verify uploaded guest ID documents' },
                  { key: 'reports', label: 'Financial Analytics & Audit Logs', desc: 'Access revenue reports and ledger audits' },
                  { key: 'edit_rooms', label: 'Room Suites & Inventory', desc: 'Add, rename, and configure room suites' },
                  { key: 'shift_register', label: 'Shift Register Controls', desc: 'Open and close daily front-desk shift register' }
                ].map((feat) => {
                  const isEnabled = featureToggles?.Admin?.[feat.key] !== false;
                  return (
                    <div
                      key={feat.key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        background: '#ffffff',
                        border: `1px solid ${isEnabled ? '#c7d2fe' : '#e2e8f0'}`,
                        borderRadius: '8px'
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)' }}>{feat.label}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{feat.desc}</div>
                      </div>

                      <label className="sliding-toggle-wrapper">
                        <span className={`switch-label-badge ${isEnabled ? 'active-admin' : 'inactive'}`}>
                          {isEnabled ? 'RELEASED' : 'RESTRICTED'}
                        </span>
                        <div className="switch-slider">
                          <input
                            type="checkbox"
                            checked={isEnabled}
                            onChange={() => handleToggleChange('Admin', feat.key, isEnabled)}
                          />
                          <span className="switch-track" />
                        </div>
                      </label>
                    </div>
                  );
                })}
              </div>

              {/* Manager Permissions Column */}
              <div style={{
                background: '#f8fafc',
                borderRadius: 'var(--radius-md)',
                border: '1.5px solid #a7f3d0',
                padding: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Users size={18} color="#047857" />
                    <div>
                      <h3 style={{ margin: 0, fontSize: '15px', color: '#064e3b', fontWeight: 800 }}>Manager Permissions</h3>
                      <span style={{ fontSize: '11px', color: '#059669' }}>Assigned to single property front-desk</span>
                    </div>
                  </div>
                  <span style={{ fontSize: '11px', fontWeight: 800, background: '#ecfdf5', color: '#047857', padding: '3px 8px', borderRadius: '4px' }}>
                    MANAGER ROLE
                  </span>
                </div>

                {[
                  { key: 'bookings', label: 'Stay Bookings & Check-ins', desc: 'Create, modify, and checkout guest stays' },
                  { key: 'guest_ids', label: 'Guest Identity Vault', desc: 'View and verify uploaded guest ID documents' },
                  { key: 'expenses', label: 'Daily Expense Logging', desc: 'Log front-desk operational petty expenses' },
                  { key: 'bills', label: 'Billing Statements & Receipts', desc: 'Generate and print guest room bills' },
                  { key: 'reports', label: 'Financial Analytics & Audit Logs', desc: 'Access revenue reports and audit logs' },
                  { key: 'edit_rooms', label: 'Room Suites & Inventory', desc: 'Add, rename, and configure room suites' },
                  { key: 'shift_register', label: 'Shift Register Controls', desc: 'Open and close daily front-desk shift register' }
                ].map((feat) => {
                  const isEnabled = featureToggles?.Manager?.[feat.key] === true;
                  return (
                    <div
                      key={feat.key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        background: '#ffffff',
                        border: `1px solid ${isEnabled ? '#a7f3d0' : '#e2e8f0'}`,
                        borderRadius: '8px'
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)' }}>{feat.label}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{feat.desc}</div>
                      </div>

                      <label className="sliding-toggle-wrapper">
                        <span className={`switch-label-badge ${isEnabled ? 'active-manager' : 'inactive'}`}>
                          {isEnabled ? 'RELEASED' : 'RESTRICTED'}
                        </span>
                        <div className="switch-slider">
                          <input
                            type="checkbox"
                            checked={isEnabled}
                            onChange={() => handleToggleChange('Manager', feat.key, isEnabled)}
                          />
                          <span className="switch-track manager-track" />
                        </div>
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 5: STAFF CREDENTIALS & VAULT (SUPER ADMIN ONLY) */}
      {section === 'vault' && isSuperAdmin && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <div className="card-container" style={{ padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-main)', fontFamily: 'var(--font-sans)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <ShieldCheck size={20} color="#047857" /> Staff Credentials Vault & Impersonation
                </h2>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  All Admins and Managers credentials are bound with dual-password authentication. Super Admin can view credentials and jump into their dashboard.
                </p>
              </div>

              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="btn-sub"
                  onClick={fetchStaffVault}
                  style={{ padding: '8px 14px', fontSize: '12px' }}
                >
                  Refresh Vault
                </button>
                <button
                  type="button"
                  className="btn-main"
                  onClick={() => setShowCreateManagerModal(true)}
                  style={{ padding: '8px 14px', fontSize: '12px' }}
                >
                  <UserPlus size={14} /> Provision Admin / Manager
                </button>
              </div>
            </div>

            {/* Scope Toggle + Dual Password Banner */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>Filter Accounts:</span>
              <button
                type="button"
                className={vaultScope === 'property' ? 'btn-main' : 'btn-sub'}
                onClick={() => setVaultScope('property')}
                style={{ padding: '6px 12px', fontSize: '12px' }}
              >
                {activeProperty?.propertyCode ? `[${activeProperty.propertyCode}] ` : ''}
                {activeProperty?.firmName || 'Selected Property'} ({staffList.filter(m => m.propertyId === activePropertyId).length})
              </button>
              <button
                type="button"
                className={vaultScope === 'all' ? 'btn-main' : 'btn-sub'}
                onClick={() => setVaultScope('all')}
                style={{ padding: '6px 12px', fontSize: '12px' }}
              >
                All Properties ({staffList.length})
              </button>
            </div>

            <div style={{
              background: '#ecfdf5',
              border: '1px solid #a7f3d0',
              borderRadius: 'var(--radius-md)',
              padding: '12px 16px',
              marginBottom: '20px',
              fontSize: '12px',
              color: '#065f46',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <CheckCircle2 size={16} color="#047857" style={{ flexShrink: 0 }} />
              <span>
                <strong>Dual-Password System Active:</strong> When an Admin or Manager updates their temporary password, both their temporary password and their new password remain permanently bound and functional for login.
              </span>
            </div>

            {(() => {
              const filteredStaffList = vaultScope === 'all'
                ? staffList
                : staffList.filter(m => m.propertyId === activePropertyId);

              if (staffLoading) {
                return (
                  <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
                    Loading staff vault records...
                  </div>
                );
              }

              if (staffList.length === 0) {
                return (
                  <div className="empty-state" style={{ padding: '40px 0' }}>
                    <p>No staff members provisioned yet. Click "Provision Admin / Manager" to get started.</p>
                  </div>
                );
              }

              if (filteredStaffList.length === 0) {
                return (
                  <div className="empty-state" style={{ padding: '40px 0' }}>
                    <p style={{ margin: '0 0 10px 0' }}>
                      No login accounts assigned to {activeProperty?.propertyCode ? `[${activeProperty.propertyCode}] ` : ''}{activeProperty?.firmName || 'this property'}.
                    </p>
                    <button
                      type="button"
                      className="btn-sub"
                      onClick={() => setVaultScope('all')}
                      style={{ padding: '7px 14px', fontSize: '12px' }}
                    >
                      Show All Properties ({staffList.length})
                    </button>
                  </div>
                );
              }

              return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {filteredStaffList.map((m) => {
                  const isAdminUser = m.role === 'Admin';
                  return (
                    <div
                      key={m.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '14px 18px',
                        background: '#ffffff',
                        border: `1.5px solid ${isAdminUser ? '#c7d2fe' : '#e2e8f0'}`,
                        borderRadius: 'var(--radius-md)',
                        gap: '12px',
                        flexWrap: 'wrap'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{
                          width: '42px',
                          height: '42px',
                          borderRadius: '50%',
                          background: isAdminUser ? '#4f46e5' : '#047857',
                          color: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '14px',
                          fontWeight: 700
                        }}>
                          {m.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <strong style={{ fontSize: '14px', color: 'var(--text-main)' }}>{m.name}</strong>
                            <span style={{
                              fontSize: '10px',
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: '4px',
                              background: isAdminUser ? '#eef2ff' : '#ecfdf5',
                              color: isAdminUser ? '#4f46e5' : '#047857',
                              border: `1px solid ${isAdminUser ? '#c7d2fe' : '#a7f3d0'}`
                            }}>
                              {m.role ? m.role.toUpperCase() : 'MANAGER'}
                            </span>
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            Login: <span style={{ color: '#0284c7', fontWeight: 600 }}>{m.email}</span>
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                            <span>Assigned Property:</span>
                            {m.propertyCode && (
                              <span style={{
                                fontFamily: 'monospace',
                                fontWeight: 700,
                                background: '#ccfbf1',
                                color: '#0f766e',
                                padding: '1px 5px',
                                borderRadius: '3px',
                                fontSize: '10px',
                                border: '1px solid #99f6e4'
                              }}>
                                {m.propertyCode}
                              </span>
                            )}
                            <strong style={{ color: 'var(--text-main)' }}>{m.propertyName || 'All Properties'}</strong>
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginLeft: 'auto', flexWrap: 'wrap' }}>
                        {m.tempPassword ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#fef3c7', padding: '6px 10px', borderRadius: '6px', border: '1px solid #fde68a' }}>
                            <span style={{ fontSize: '11px', color: '#92400e', fontWeight: 600 }}>Password:</span>
                            <span className="mono" style={{ fontSize: '12px', fontWeight: 800, color: '#b45309' }}>
                              {m.tempPassword}
                            </span>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ padding: '2px', color: '#b45309' }}
                              title="Copy Credentials"
                              onClick={() => handleCopyStaffCredentials(m)}
                            >
                              {vaultCopiedId === m.id ? <Check size={14} color="#047857" /> : <Copy size={14} />}
                            </button>
                          </div>
                        ) : (
                          <span style={{ fontSize: '11px', color: '#64748b', fontStyle: 'italic' }}>
                            Password active
                          </span>
                        )}

                        <button
                          type="button"
                          className="btn-main"
                          disabled={impersonatingId === m.id}
                          style={{
                            padding: '6px 12px',
                            fontSize: '12px',
                            background: '#0284c7',
                            borderColor: '#0284c7',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px'
                          }}
                          onClick={() => handleImpersonate(m.id)}
                          title={`Switch and view dashboard as ${m.name}`}
                        >
                          <Eye size={14} /> {impersonatingId === m.id ? 'Switching...' : 'View Dashboard As'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* SECTION: PROPERTY EMPLOYEES ROSTER (Requirement 16) */}
      {section === 'employees' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          
          {/* Header & Property Selector */}
          <div className="pro-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '20px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--text-main)' }}>
                  Property Staff &amp; Employee Roster
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
                  Manage staffing headcounts and assign staff across Manager, Front Desk, and Housekeeping roles.
                </p>
              </div>

              {/* Property Selector for Super Admin */}
              {isSuperAdmin && propertiesList && propertiesList.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>Selected Property:</span>
                  <select
                    className="form-input"
                    value={empFirmId || activePropertyId || ''}
                    onChange={(e) => {
                      const newFirmId = e.target.value;
                      setEmpFirmId(newFirmId);
                      if (loadEmployees) loadEmployees(newFirmId);
                    }}
                    style={{ padding: '6px 12px', fontSize: '13px', fontWeight: 600, width: 'auto' }}
                  >
                    {propertiesList.map(p => (
                      <option key={p.firmId} value={p.firmId}>
                        {p.firmName} ({p.propertyCode || p.firmId})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Headcount Breakdown Metrics */}
            {(() => {
              const currentFirmTarget = empFirmId || activePropertyId || currentUser?.propertyId;
              const firmEmployees = (employees || []).filter(e => !currentFirmTarget || e.firm_id === currentFirmTarget || e.firmId === currentFirmTarget);
              const managersCount = firmEmployees.filter(e => e.role === 'Manager').length;
              const frontDeskCount = firmEmployees.filter(e => e.role === 'Front Desk').length;
              const housekeepingCount = firmEmployees.filter(e => e.role === 'House Keeping' || e.role === 'Housekeeping').length;

              return (
                <div className="metrics-row" style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: '20px' }}>
                  <div className="metric-card">
                    <div className="metric-card-header">
                      <span className="metric-card-label">Total Staff Count</span>
                      <div className="metric-icon-badge blue"><Users size={15} /></div>
                    </div>
                    <div className="metric-card-value-row">
                      <span className="metric-card-value">{firmEmployees.length}</span>
                      <span className="metric-tag-pill neutral">Active</span>
                    </div>
                    <div className="metric-card-footer"><span>All functional staff</span></div>
                  </div>

                  <div className="metric-card">
                    <div className="metric-card-header">
                      <span className="metric-card-label">Managers</span>
                      <div className="metric-icon-badge emerald"><ShieldCheck size={15} /></div>
                    </div>
                    <div className="metric-card-value-row">
                      <span className="metric-card-value" style={{ color: '#047857' }}>{managersCount}</span>
                      <span className="metric-tag-pill active">Executive</span>
                    </div>
                    <div className="metric-card-footer"><span>Operations oversight</span></div>
                  </div>

                  <div className="metric-card">
                    <div className="metric-card-header">
                      <span className="metric-card-label">Front Desk Staff</span>
                      <div className="metric-icon-badge teal"><UserPlus size={15} /></div>
                    </div>
                    <div className="metric-card-value-row">
                      <span className="metric-card-value" style={{ color: '#0f766e' }}>{frontDeskCount}</span>
                      <span className="metric-tag-pill neutral">Reception</span>
                    </div>
                    <div className="metric-card-footer"><span>Guest check-ins &amp; bills</span></div>
                  </div>

                  <div className="metric-card">
                    <div className="metric-card-header">
                      <span className="metric-card-label">Housekeeping</span>
                      <div className="metric-icon-badge rose"><Sparkles size={15} /></div>
                    </div>
                    <div className="metric-card-value-row">
                      <span className="metric-card-value" style={{ color: '#b91c1c' }}>{housekeepingCount}</span>
                      <span className="metric-tag-pill neutral">Maintenance</span>
                    </div>
                    <div className="metric-card-footer"><span>Cleaning &amp; turnovers</span></div>
                  </div>
                </div>
              );
            })()}

            {/* Add Employee Form */}
            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 'var(--radius-lg)',
              padding: '20px',
              marginBottom: '24px'
            }}>
              <h4 style={{ margin: '0 0 14px 0', fontSize: '14px', fontWeight: 800, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Plus size={16} color="#4f46e5" /> Add Staff Member to Firm
              </h4>

              <form onSubmit={async (e) => {
                e.preventDefault();
                if (!empName.trim()) {
                  setEmpFeedback('Please enter employee name.');
                  return;
                }
                const target = empFirmId || activePropertyId || currentUser?.propertyId;
                if (!target) {
                  setEmpFeedback('Please select a target property firm.');
                  return;
                }
                setEmpLoading(true);
                setEmpFeedback('');
                try {
                  const res = await addEmployee(target, {
                    name: empName.trim(),
                    role: empRole,
                    phone: empPhone.trim() || null,
                    email: empEmail.trim() || null
                  });
                  setEmpLoading(false);
                  if (res.success) {
                    setEmpName('');
                    setEmpPhone('');
                    setEmpEmail('');
                    setEmpFeedback('Employee added successfully!');
                    setTimeout(() => setEmpFeedback(''), 3000);
                  } else {
                    setEmpFeedback(res.message || 'Failed to add employee');
                  }
                } catch (err) {
                  setEmpLoading(false);
                  setEmpFeedback(err.message || 'Failed to add employee');
                }
              }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 2fr 1.5fr 1.8fr auto', gap: '12px', alignItems: 'end' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '11px', fontWeight: 700 }}>Role</label>
                    <select
                      className="form-input"
                      value={empRole}
                      onChange={(e) => setEmpRole(e.target.value)}
                      style={{ fontSize: '13px', padding: '8px 10px' }}
                    >
                      <option value="Manager">Manager</option>
                      <option value="Front Desk">Front Desk</option>
                      <option value="House Keeping">House Keeping</option>
                    </select>
                  </div>

                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '11px', fontWeight: 700 }}>Full Name *</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Ramesh Kumar"
                      value={empName}
                      onChange={(e) => setEmpName(e.target.value)}
                      style={{ fontSize: '13px', padding: '8px 10px' }}
                      required
                    />
                  </div>

                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '11px', fontWeight: 700 }}>Phone (Optional)</label>
                    <input
                      type="tel"
                      className="form-input"
                      placeholder="+91 98765 43210"
                      value={empPhone}
                      onChange={(e) => setEmpPhone(e.target.value)}
                      style={{ fontSize: '13px', padding: '8px 10px' }}
                    />
                  </div>

                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '11px', fontWeight: 700 }}>Email (Optional)</label>
                    <input
                      type="email"
                      className="form-input"
                      placeholder="staff@hotel.com"
                      value={empEmail}
                      onChange={(e) => setEmpEmail(e.target.value)}
                      style={{ fontSize: '13px', padding: '8px 10px' }}
                    />
                  </div>

                  <button
                    type="submit"
                    className="btn-main"
                    disabled={empLoading}
                    style={{ padding: '8px 18px', fontSize: '13px', height: '38px', whiteSpace: 'nowrap' }}
                  >
                    {empLoading ? 'Adding...' : 'Add Employee'}
                  </button>
                </div>

                {empFeedback && (
                  <div style={{
                    marginTop: '10px',
                    fontSize: '12px',
                    fontWeight: 600,
                    color: empFeedback.includes('success') ? '#047857' : '#b91c1c'
                  }}>
                    {empFeedback}
                  </div>
                )}
              </form>
            </div>

            {/* Employee Roster Table */}
            {(() => {
              const currentFirmTarget = empFirmId || activePropertyId || currentUser?.propertyId;
              const firmEmployees = (employees || []).filter(e => !currentFirmTarget || e.firm_id === currentFirmTarget || e.firmId === currentFirmTarget);

              if (firmEmployees.length === 0) {
                return (
                  <div className="empty-state" style={{ padding: '40px 0' }}>
                    <Users size={36} color="#94a3b8" style={{ marginBottom: '10px' }} />
                    <p style={{ margin: 0, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      No staff members registered for this property yet.
                    </p>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      Use the form above to add Managers, Front Desk, or Housekeeping staff.
                    </span>
                  </div>
                );
              }

              return (
                <div className="table-responsive">
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ borderBottom: '2px solid #e2e8f0', background: '#f8fafc', color: 'var(--text-secondary)' }}>
                        <th style={{ textAlign: 'left', padding: '12px 14px', fontSize: '11px', fontWeight: 800 }}>ROLE</th>
                        <th style={{ textAlign: 'left', padding: '12px 14px', fontSize: '11px', fontWeight: 800 }}>EMPLOYEE NAME</th>
                        <th style={{ textAlign: 'left', padding: '12px 14px', fontSize: '11px', fontWeight: 800 }}>PHONE NUMBER</th>
                        <th style={{ textAlign: 'left', padding: '12px 14px', fontSize: '11px', fontWeight: 800 }}>EMAIL ADDRESS</th>
                        <th style={{ textAlign: 'left', padding: '12px 14px', fontSize: '11px', fontWeight: 800 }}>DATE ADDED</th>
                        <th style={{ textAlign: 'right', padding: '12px 14px', fontSize: '11px', fontWeight: 800 }}>ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {firmEmployees.map((emp) => {
                        const roleColor = emp.role === 'Manager' ? '#047857' : (emp.role === 'Front Desk' ? '#0284c7' : '#b45309');
                        const roleBg = emp.role === 'Manager' ? '#ecfdf5' : (emp.role === 'Front Desk' ? '#f0f9ff' : '#fffbeb');
                        return (
                          <tr key={emp.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '12px 14px' }}>
                              <span style={{
                                padding: '3px 8px',
                                borderRadius: '6px',
                                fontSize: '11px',
                                fontWeight: 800,
                                background: roleBg,
                                color: roleColor,
                                border: `1px solid ${roleColor}30`
                              }}>
                                {emp.role}
                              </span>
                            </td>
                            <td style={{ padding: '12px 14px', fontWeight: 700, color: 'var(--text-main)' }}>
                              {emp.name}
                            </td>
                            <td style={{ padding: '12px 14px', color: 'var(--text-secondary)' }}>
                              {emp.phone || '—'}
                            </td>
                            <td style={{ padding: '12px 14px', color: 'var(--text-secondary)' }}>
                              {emp.email || '—'}
                            </td>
                            <td style={{ padding: '12px 14px', fontSize: '12px', color: 'var(--text-muted)' }}>
                              {emp.created_at ? formatDate(emp.created_at) : '—'}
                            </td>
                            <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                              <div style={{ display: 'inline-flex', gap: '6px' }}>
                                <button
                                  className="icon-btn"
                                  onClick={() => setEditingEmployee(emp)}
                                  title="Edit Employee"
                                >
                                  <Edit2 size={14} />
                                </button>
                                <button
                                  className="icon-btn"
                                  style={{ color: '#dc2626' }}
                                  onClick={async () => {
                                    if (confirmDouble(
                                      `Remove staff member "${emp.name}" (${emp.role})?`,
                                      `Are you sure you want to delete this employee record?`
                                    )) {
                                      const res = await removeEmployee(emp.id);
                                      if (res?.success) {
                                        showSuccess('Staff Removed', `"${emp.name}" removed from roster.`);
                                      } else {
                                        showError('Remove Failed', res?.message || 'Could not remove employee.');
                                      }
                                    }
                                  }}
                                  title="Delete Employee"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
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
      )}

      {/* Edit Employee Modal */}
      {editingEmployee && (
        <div className="modal-overlay" onClick={() => setEditingEmployee(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '440px', background: '#ffffff', padding: '24px' }}>
            <div className="modal-header-row" style={{ marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: 'var(--text-main)' }}>
                Edit Employee Details
              </h3>
              <button className="icon-btn" onClick={() => setEditingEmployee(null)}><X size={16} /></button>
            </div>

            <form onSubmit={async (e) => {
              e.preventDefault();
              const res = await editEmployee(editingEmployee.id, {
                role: editingEmployee.role,
                name: editingEmployee.name,
                phone: editingEmployee.phone || null,
                email: editingEmployee.email || null
              });
              if (res?.success) {
                showSuccess('Staff Updated', `"${editingEmployee.name}" updated successfully.`);
                setEditingEmployee(null);
              } else {
                showError('Update Failed', res?.message || 'Could not update employee details.');
              }
            }}>
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label className="form-label" style={{ fontWeight: 700 }}>Staff Role</label>
                <select
                  className="form-input"
                  value={editingEmployee.role}
                  onChange={(e) => setEditingEmployee({ ...editingEmployee, role: e.target.value })}
                >
                  <option value="Manager">Manager</option>
                  <option value="Front Desk">Front Desk</option>
                  <option value="House Keeping">House Keeping</option>
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label className="form-label" style={{ fontWeight: 700 }}>Full Name</label>
                <input
                  type="text"
                  className="form-input"
                  value={editingEmployee.name}
                  onChange={(e) => setEditingEmployee({ ...editingEmployee, name: e.target.value })}
                  required
                />
              </div>

              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label className="form-label" style={{ fontWeight: 700 }}>Phone</label>
                <input
                  type="tel"
                  className="form-input"
                  value={editingEmployee.phone || ''}
                  onChange={(e) => setEditingEmployee({ ...editingEmployee, phone: e.target.value })}
                />
              </div>

              <div className="form-group" style={{ marginBottom: '20px' }}>
                <label className="form-label" style={{ fontWeight: 700 }}>Email</label>
                <input
                  type="email"
                  className="form-input"
                  value={editingEmployee.email || ''}
                  onChange={(e) => setEditingEmployee({ ...editingEmployee, email: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button type="button" className="btn-sub" onClick={() => setEditingEmployee(null)}>Cancel</button>
                <button type="submit" className="btn-main">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAddPropertyModal && (
        <AddPropertyModal
          isOpen={showAddPropertyModal}
          onClose={() => setShowAddPropertyModal(false)}
        />
      )}

      {editingProp && (
        <EditPropertyModal
          isOpen={!!editingProp}
          property={editingProp}
          onClose={() => setEditingProp(null)}
        />
      )}

      {editingRoom && (
        <div className="modal-overlay" onClick={() => setEditingRoom(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '460px' }}>
            <div className="modal-header-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Edit2 size={20} color="#0284c7" />
                <h3 className="modal-heading">Edit Room {editingRoom.oldRoomNumber}</h3>
              </div>
              <button className="icon-btn" onClick={() => setEditingRoom(null)}>
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleEditRoomSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginTop: '16px' }}>
              <div className="form-group">
                <label className="form-label">Room Identifier / Number <span style={{ color: '#e11d48' }}>*</span></label>
                <input
                  type="text"
                  className="form-input mono"
                  value={editingRoom.newRoomNumber}
                  onChange={(e) => setEditingRoom(prev => ({ ...prev, newRoomNumber: e.target.value }))}
                  required
                />
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Active stays linked to this room will be automatically updated to the new number.
                </span>
              </div>

              <div className="form-group">
                <label className="form-label">Room Category / Type</label>
                <select
                  className="form-select"
                  value={editingRoom.roomType}
                  onChange={(e) => setEditingRoom(prev => ({ ...prev, roomType: e.target.value }))}
                >
                  <option value="Deluxe Suite">Deluxe Suite</option>
                  <option value="Executive Room">Executive Room</option>
                  <option value="Standard Room">Standard Room</option>
                  <option value="Family Villa">Family Villa</option>
                  <option value="Dormitory">Dormitory</option>
                </select>
              </div>

              <div className="form-group">
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: 600, color: editingRoom.isStaffRoom ? '#7c3aed' : 'var(--text-main)' }}>
                  <input
                    type="checkbox"
                    checked={editingRoom.isStaffRoom}
                    onChange={(e) => setEditingRoom(prev => ({ ...prev, isStaffRoom: e.target.checked }))}
                    style={{ width: '16px', height: '16px', accentColor: '#7c3aed' }}
                  />
                  <span>Mark as Staff Room (Quarters)</span>
                </label>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Staff quarters are deducted from sellable property inventory.
                </span>
              </div>

              <div className="modal-actions">
                <button type="button" className="btn-sub" onClick={() => setEditingRoom(null)} disabled={isSavingRoom}>Cancel</button>
                <button type="submit" className="btn-main" disabled={isSavingRoom}>{isSavingRoom ? 'Saving...' : 'Save Room Changes'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showCreateManagerModal && (
        <CreateManagerModal
          isOpen={showCreateManagerModal}
          onClose={() => {
            setShowCreateManagerModal(false);
            if (section === 'vault') fetchStaffVault();
          }}
        />
      )}

      {/* Delete Property Confirmation Modal (Super Admin Only) */}
      {propertyToDelete && (
        <div className="modal-overlay" style={{ zIndex: 1100 }}>
          <div className="modal-card" style={{ maxWidth: '480px', padding: '28px', background: '#ffffff', borderRadius: 'var(--radius-xl)', boxShadow: 'var(--shadow-modal)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '50%',
                background: '#fee2e2',
                color: '#dc2626',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <Trash2 size={22} />
              </div>
              <div>
                <h3 style={{ fontSize: '17px', fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
                  Delete Property
                </h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Super Admin Permanent Deletion
                </span>
              </div>
            </div>

            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', padding: '14px', marginBottom: '16px' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#991b1b', marginBottom: '4px' }}>
                {propertyToDelete.firmName} {propertyToDelete.propertyCode ? `(${propertyToDelete.propertyCode})` : ''}
              </div>
              <div style={{ fontSize: '12px', color: '#b91c1c', lineHeight: 1.5 }}>
                Firm ID: <code style={{ background: '#fee2e2', padding: '1px 5px', borderRadius: '4px' }}>{propertyToDelete.firmId}</code>
              </div>
              <p style={{ fontSize: '12px', color: '#7f1d1d', marginTop: '8px', marginBottom: 0, lineHeight: 1.5 }}>
                ⚠️ <strong>Warning:</strong> This will permanently delete this property along with all its associated room records, bookings, bills, and daily expenses. This action cannot be undone.
              </p>
            </div>

            {deleteError && (
              <div style={{ color: '#dc2626', fontSize: '13px', marginBottom: '12px', background: '#fef2f2', padding: '8px 12px', borderRadius: '6px' }}>
                {deleteError}
              </div>
            )}

            <div className="modal-actions" style={{ marginTop: '20px', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button 
                type="button" 
                className="btn-sub" 
                onClick={() => {
                  setPropertyToDelete(null);
                  setDeleteError('');
                }}
                disabled={deleteLoading}
              >
                Cancel
              </button>
              <button 
                type="button" 
                className="btn-danger"
                style={{
                  background: '#dc2626',
                  color: '#ffffff',
                  border: 'none',
                  padding: '9px 18px',
                  borderRadius: 'var(--radius-sm)',
                  fontWeight: 700,
                  fontSize: '13px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: deleteLoading ? 'not-allowed' : 'pointer',
                  opacity: deleteLoading ? 0.7 : 1
                }}
                disabled={deleteLoading}
                onClick={async () => {
                  setDeleteLoading(true);
                  setDeleteError('');
                  const res = await deleteProperty(propertyToDelete.firmId);
                  setDeleteLoading(false);
                  if (res.success) {
                    setPropertyToDelete(null);
                  } else {
                    setDeleteError(res.message || 'Failed to delete property.');
                  }
                }}
              >
                <Trash2 size={15} />
                <span>{deleteLoading ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
