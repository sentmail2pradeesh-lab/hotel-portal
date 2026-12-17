import React, { useState, useEffect, useCallback } from 'react';
import { useHotel } from '../context/HotelContext';
import { api } from '../services/api';
import { 
  UserPlus, 
  X, 
  CheckCircle2, 
  Copy, 
  Check, 
  Building2,
  Lock,
  User,
  RefreshCw,
  ShieldAlert,
  Users,
  Eye
} from 'lucide-react';

// account: true roles get a login (manager/admin accounts); false roles are staff records on the property
const ROLE_OPTIONS = [
  { value: 'Manager', hint: 'Front-desk & bookings operations', color: '#047857', bg: '#ecfdf5', account: true },
  { value: 'Admin', hint: 'All properties oversight & staff', color: '#4f46e5', bg: '#eef2ff', account: true },
  { value: 'Front Desk', hint: 'Guest reception & check-in desk', color: '#0284c7', bg: '#f0f9ff', account: false },
  { value: 'House Keeping', hint: 'Room cleaning & upkeep', color: '#d97706', bg: '#fffbeb', account: false }
];

export const CreateManagerModal = ({ isOpen, onClose }) => {
  const { propertiesList, activePropertyId, createManager, addEmployee, isSuperAdmin, impersonateUser } = useHotel();

  const [activeTab, setActiveTab] = useState('create'); // 'create' | 'list'
  const [selectedPropertyId, setSelectedPropertyId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('Manager'); // one of ROLE_OPTIONS
  const [staffSaved, setStaffSaved] = useState('');
  const [autoCloseSeconds, setAutoCloseSeconds] = useState(null);
  const isLoginRole = ROLE_OPTIONS.find(r => r.value === role)?.account ?? true;
  const [tempPassword, setTempPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successData, setSuccessData] = useState(null);
  const [copied, setCopied] = useState(false);
  const [impersonatingId, setImpersonatingId] = useState(null);

  // Managers List
  const [managersList, setManagersList] = useState([]);
  const [loadingList, setLoadingList] = useState(false);

  const generateRandomPassword = useCallback(() => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    let pass = role === 'Admin' ? 'Adm@' : 'Mgr@';
    for (let i = 0; i < 5; i++) {
      pass += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setTempPassword(pass);
  }, [role]);

  const fetchManagers = useCallback(async () => {
    setLoadingList(true);
    try {
      const data = await api.getManagers();
      setManagersList(data || []);
    } catch {
      // Fallback
    } finally {
      setLoadingList(false);
    }
  }, []);

  const effectivePropertyId = selectedPropertyId || activePropertyId || (propertiesList[0] ? propertiesList[0].firmId : '');

  useEffect(() => {
    if (isOpen) {
      setStaffSaved('');
      setAutoCloseSeconds(null);
      setError('');
      setSuccessData(null);
      setName('');
      setEmail('');
      fetchManagers();
    } else {
      setStaffSaved('');
      setAutoCloseSeconds(null);
    }
  }, [isOpen, fetchManagers]);

  useEffect(() => {
    if (isOpen) {
      generateRandomPassword();
    }
  }, [isOpen, generateRandomPassword]);

  // Automatically close the modal 5 seconds after adding Front Desk / House Keeping staff
  useEffect(() => {
    if (!isOpen || !staffSaved) {
      setAutoCloseSeconds(null);
      return undefined;
    }
    setAutoCloseSeconds(5);
    const intervalId = window.setInterval(() => {
      setAutoCloseSeconds((prev) => {
        if (prev === null || prev <= 1) {
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    const closeTimerId = window.setTimeout(() => {
      setStaffSaved('');
      setAutoCloseSeconds(null);
      onClose();
    }, 5000);
    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(closeTimerId);
    };
  }, [isOpen, staffSaved, onClose]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessData(null);

    const isAdminRoleSelected = isSuperAdmin && role === 'Admin';
    if (!isAdminRoleSelected && !effectivePropertyId) {
      setError('Please select a property to assign.');
      return;
    }
    if (!name.trim()) {
      setError('Please enter the full name.');
      return;
    }

    // Front Desk / House Keeping are property staff records without a login
    if (!isLoginRole) {
      setLoading(true);
      try {
        const res = await addEmployee(effectivePropertyId, { name: name.trim(), role });
        if (res.success) {
          setStaffSaved(`${role} "${name.trim()}" added to the property.`);
          setName('');
        } else {
          setError(res.message || 'Failed to add staff member.');
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!email.trim() || email.trim().length < 3) {
      setError('Please enter a valid username or email (at least 3 characters).');
      return;
    }
    if (!tempPassword.trim() || tempPassword.trim().length < 6) {
      setError('Temporary password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      const effectiveRole = isSuperAdmin ? role : 'Manager';
      const targetPropertyId = effectiveRole === 'Admin' ? 'all' : effectivePropertyId;
      const res = await createManager(name.trim(), email.trim(), targetPropertyId, tempPassword.trim(), effectiveRole);
      if (res.success) {
        setSuccessData({
          ...res.manager,
          role: effectiveRole
        });
        setName('');
        setEmail('');
        generateRandomPassword();
        fetchManagers();
      } else {
        setError(res.message || 'Failed to create account.');
      }
    } catch (err) {
      setError(err.message || 'An unexpected error occurred.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCredentials = (data = successData) => {
    if (!data) return;
    const propCode = data.propertyCode || propertiesList.find(p => p.firmId === data.propertyId)?.propertyCode || '';
    const loginUrl = window.location.origin;
    const text = 
`🏨 *HOTEL PROPERTY PORTAL CREDENTIALS*
Assigned Role: ${data.role || 'Manager'}
Property Code: ${propCode || 'N/A'}
Property: ${propCode ? `[${propCode}] ` : ''}${data.propertyName || 'Hotel'}
Full Name: ${data.name}
Login Username / Email: ${data.email}
Initial / Temp Password: ${data.tempPassword}

Login Portal: ${loginUrl}
(Note: If you change your password later, both this password and your new password will remain valid for login)`;

    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };

  const handleViewDashboard = async (userId) => {
    setImpersonatingId(userId);
    const res = await impersonateUser(userId);
    setImpersonatingId(null);
    if (res.success) {
      onClose();
    } else {
      setError(res.message || 'Failed to switch to user dashboard.');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '620px' }}>
        
        {/* Header */}
        <div className="modal-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              background: '#ecfdf5',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              <UserPlus size={22} color="#047857" />
            </div>
            <div>
              <h3 className="modal-heading" style={{ fontSize: '18px' }}>
                {isSuperAdmin ? 'Add Employees & Managers' : 'Add Property Employee / Manager'}
              </h3>
              <p style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                {isSuperAdmin 
                  ? 'Provision Admin, Manager, or Staff login credentials and assign to properties' 
                  : 'Provision employee & staff credentials for front-desk operations'}
              </p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Tab Switcher */}
        <div style={{ display: 'flex', gap: '8px', margin: '14px 0', borderBottom: '1px solid #e2e8f0', paddingBottom: '8px' }}>
          <button
            type="button"
            className={activeTab === 'create' ? 'btn-main' : 'btn-sub'}
            style={{ padding: '6px 14px', fontSize: '12px' }}
            onClick={() => setActiveTab('create')}
          >
            <UserPlus size={14} /> New Account
          </button>
          <button
            type="button"
            className={activeTab === 'list' ? 'btn-main' : 'btn-sub'}
            style={{ padding: '6px 14px', fontSize: '12px' }}
            onClick={() => {
              setActiveTab('list');
              fetchManagers();
            }}
          >
            <Users size={14} /> Existing Accounts ({managersList.length})
          </button>
        </div>

        {error && (
          <div className="auth-error-banner" style={{ margin: '12px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldAlert size={16} color="#e11d48" style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {activeTab === 'create' ? (
          <div>
            {/* SUCCESS VIEW */}
            {successData ? (
              <div style={{
                background: '#ecfdf5',
                border: '1px solid #a7f3d0',
                borderRadius: 'var(--radius-md)',
                padding: '20px',
                marginTop: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <CheckCircle2 size={24} color="#047857" />
                  <div>
                    <h4 style={{ margin: 0, fontSize: '15px', color: '#047857', fontWeight: 700 }}>
                      {successData.role || 'User'} Account Created!
                    </h4>
                    <span style={{ fontSize: '12px', color: '#065f46' }}>
                      Credentials are active immediately. Share them with the user.
                    </span>
                  </div>
                </div>

                <div style={{
                  background: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  fontSize: '13px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Assigned Role:</span>
                    <strong style={{
                      color: successData.role === 'Admin' ? '#4f46e5' : '#047857',
                      background: successData.role === 'Admin' ? '#eef2ff' : '#ecfdf5',
                      padding: '2px 8px',
                      borderRadius: '4px'
                    }}>
                      {successData.role || 'Manager'}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Assigned Property Code:</span>
                    <strong style={{
                      fontFamily: 'monospace',
                      fontWeight: 700,
                      color: '#0f766e',
                      background: '#ccfbf1',
                      border: '1px solid #99f6e4',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      fontSize: '12px'
                    }}>
                      {successData.propertyCode || propertiesList.find(p => p.firmId === (successData.propertyId || effectivePropertyId))?.propertyCode || 'N/A'}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Assigned Property:</span>
                    <strong style={{ color: 'var(--text-main)' }}>{successData.propertyName}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Full Name:</span>
                    <strong style={{ color: 'var(--text-main)' }}>{successData.name}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Username / Email:</span>
                    <strong style={{ color: '#0284c7' }}>{successData.email}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Initial / Temp Password:</span>
                    <strong style={{ fontFamily: 'monospace', color: '#b45309', background: '#fef3c7', padding: '2px 8px', borderRadius: '4px' }}>
                      {successData.tempPassword}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Dual-Password Policy:</span>
                    <span style={{ color: '#047857', fontSize: '11px', fontWeight: 600 }}>
                      Both initial and future new passwords remain valid
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Login URL:</span>
                    <span style={{ color: 'var(--text-main)', fontSize: '12px' }}>{window.location.origin}</span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    type="button"
                    className="btn-main"
                    style={{ flex: 1, padding: '10px', fontSize: '13px', background: '#047857', borderColor: '#047857' }}
                    onClick={() => handleCopyCredentials(successData)}
                  >
                    {copied ? <><Check size={16} /> Credentials Copied!</> : <><Copy size={16} /> Copy Login Credentials</>}
                  </button>
                  <button
                    type="button"
                    className="btn-sub"
                    style={{ padding: '10px 16px', fontSize: '13px' }}
                    onClick={() => setSuccessData(null)}
                  >
                    Create Another
                  </button>
                </div>
              </div>
            ) : (
              /* CREATION FORM */
              <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginTop: '10px' }}>
                
                {/* Role Selector (Super Admin only can choose Admin vs Manager) */}
                {isSuperAdmin && (
                  <div className="form-group">
                    <label className="form-label" style={{ fontWeight: 700 }}>
                      Account Role <span style={{ color: '#e11d48' }}>*</span>
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                      {ROLE_OPTIONS.map((opt) => {
                        const selected = role === opt.value;
                        return (
                          <label
                            key={opt.value}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              padding: '10px 12px',
                              borderRadius: 'var(--radius-md)',
                              border: `1.5px solid ${selected ? opt.color : '#e2e8f0'}`,
                              background: selected ? opt.bg : '#ffffff',
                              cursor: 'pointer'
                            }}
                          >
                            <input
                              type="radio"
                              name="userRole"
                              value={opt.value}
                              checked={selected}
                              onChange={() => { setRole(opt.value); setStaffSaved(''); }}
                              style={{ accentColor: opt.color }}
                            />
                            <div>
                              <div style={{ fontSize: '13px', fontWeight: 700, color: selected ? opt.color : 'var(--text-main)' }}>
                                {opt.value}
                              </div>
                              <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                                {opt.hint}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Property Dropdown (Managers & Staff only — Admins oversee all properties) */}
                {!(isSuperAdmin && role === 'Admin') ? (
                  <div className="form-group">
                    <label className="form-label">
                      Assign Primary Property <span style={{ color: '#e11d48' }}>*</span>
                    </label>
                    <div className="input-icon-wrapper">
                      <Building2 size={16} className="input-icon" />
                      <select
                        className="form-input icon-padded"
                        value={effectivePropertyId}
                        onChange={(e) => setSelectedPropertyId(e.target.value)}
                        required
                      >
                        {propertiesList.map((p) => (
                          <option key={p.firmId} value={p.firmId}>
                            {p.propertyCode ? `[${p.propertyCode}] ` : ''}{p.firmName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      The manager will operate this hotel dashboard upon signing in.
                    </span>
                  </div>
                ) : (
                  <div style={{
                    background: '#eef2ff',
                    border: '1px solid #c7d2fe',
                    borderRadius: 'var(--radius-md)',
                    padding: '10px 12px',
                    fontSize: '12px',
                    color: '#3730a3',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px'
                  }}>
                    <Building2 size={15} color="#4f46e5" style={{ flexShrink: 0 }} />
                    <span>All Properties Access — Admin accounts automatically manage all properties across the system.</span>
                  </div>
                )}

                {staffSaved && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '10px 12px', borderRadius: 'var(--radius-md)', background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', fontSize: '13px', fontWeight: 600 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <CheckCircle2 size={15} /> {staffSaved}
                    </span>
                    {autoCloseSeconds !== null && (
                      <span style={{ fontSize: '11px', color: '#065f46', fontWeight: 700, whiteSpace: 'nowrap' }}>
                        Closing in {Math.max(1, autoCloseSeconds)}s...
                      </span>
                    )}
                  </div>
                )}

                {/* Name */}
                <div className="form-group">
                  <label className="form-label">
                    Full Name <span style={{ color: '#e11d48' }}>*</span>
                  </label>
                  <div className="input-icon-wrapper">
                    <User size={16} className="input-icon" />
                    <input
                      type="text"
                      className="form-input icon-padded"
                      placeholder={role === 'Admin' ? 'e.g. Operational Admin' : 'e.g. John Doe'}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                  </div>
                </div>

                {isLoginRole && (<>
                {/* Username / Email */}
                <div className="form-group">
                  <label className="form-label">
                    Username or Email (Login ID) <span style={{ color: '#e11d48' }}>*</span>
                  </label>
                  <div className="input-icon-wrapper">
                    <User size={16} className="input-icon" />
                    <input
                      type="text"
                      className="form-input icon-padded"
                      placeholder={role === 'Admin' ? 'e.g. admin_branch or admin@hotel.com' : 'e.g. manager1 or manager@hotel.com'}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Can be any username (e.g. manager1, frontdesk) or an email address.
                  </div>
                </div>

                {/* Temporary Password */}
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className="form-label">
                      Initial Temporary Password <span style={{ color: '#e11d48' }}>*</span>
                    </label>
                    <button
                      type="button"
                      onClick={generateRandomPassword}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#047857',
                        fontSize: '11px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontWeight: 600
                      }}
                    >
                      <RefreshCw size={12} /> Regenerate
                    </button>
                  </div>
                  <div className="input-icon-wrapper">
                    <Lock size={16} className="input-icon" />
                    <input
                      type="text"
                      className="form-input icon-padded mono"
                      placeholder="e.g. Mgr@1234"
                      value={tempPassword}
                      onChange={(e) => setTempPassword(e.target.value)}
                      required
                    />
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Even if the user updates this password in Settings, this initial password remains valid for login.
                  </span>
                </div>

                </>)}

                {/* Submit button */}
                <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                  <button
                    type="submit"
                    className="btn-main"
                    disabled={loading || (!(isSuperAdmin && role === 'Admin') && propertiesList.length === 0)}
                    style={{ flex: 1, padding: '12px', fontSize: '14px' }}
                  >
                    {loading
                      ? 'Saving...'
                      : (isLoginRole
                        ? <><UserPlus size={16} /> Create {role} Account</>
                        : <><UserPlus size={16} /> Add {role}</>)}
                  </button>
                  <button
                    type="button"
                    className="btn-sub"
                    onClick={onClose}
                    style={{ padding: '12px 18px', fontSize: '14px' }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          /* MANAGERS & ADMINS LIST TAB */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '380px', overflowY: 'auto' }}>
            {loadingList ? (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
                Loading accounts...
              </div>
            ) : managersList.length === 0 ? (
              <div style={{ padding: '28px', textAlign: 'center', color: 'var(--text-muted)' }}>
                No property staff registered yet. Use the "New Account" tab to create one.
              </div>
            ) : (
              managersList.map((m) => {
                const isAdminUser = m.role === 'Admin';
                return (
                  <div
                    key={m.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '12px 14px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid #e2e8f0',
                      background: '#f8fafc',
                      gap: '10px',
                      flexWrap: 'wrap'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{
                        width: '38px',
                        height: '38px',
                        borderRadius: '50%',
                        background: isAdminUser ? '#4f46e5' : '#047857',
                        color: '#ffffff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '13px',
                        fontWeight: 700
                      }}>
                        {m.name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)' }}>{m.name}</span>
                          <span style={{
                            fontSize: '10px',
                            fontWeight: 800,
                            padding: '2px 6px',
                            borderRadius: '4px',
                            background: isAdminUser ? '#eef2ff' : '#ecfdf5',
                            color: isAdminUser ? '#4f46e5' : '#047857',
                            border: `1px solid ${isAdminUser ? '#c7d2fe' : '#a7f3d0'}`
                          }}>
                            {m.role ? m.role.toUpperCase() : 'MANAGER'}
                          </span>
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{m.email}</div>
                        <div style={{ fontSize: '11px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                          <span>Property:</span>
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

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginLeft: 'auto' }}>
                      {/* Super Admin Credential & Impersonate Controls */}
                      {m.tempPassword && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: '#fef3c7', padding: '3px 8px', borderRadius: '4px', border: '1px solid #fde68a' }}>
                          <span style={{ fontSize: '10px', color: '#92400e', fontWeight: 600 }}>Pwd:</span>
                          <span className="mono" style={{ fontSize: '11px', fontWeight: 700, color: '#b45309' }}>
                            {m.tempPassword}
                          </span>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ padding: '2px', color: '#b45309' }}
                            title="Copy Password"
                            onClick={() => handleCopyCredentials(m)}
                          >
                            <Copy size={12} />
                          </button>
                        </div>
                      )}

                      {isSuperAdmin && (
                        <button
                          type="button"
                          className="btn-sub"
                          disabled={impersonatingId === m.id}
                          style={{
                            padding: '5px 10px',
                            fontSize: '11px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            background: '#0284c7',
                            color: '#ffffff',
                            borderColor: '#0284c7'
                          }}
                          onClick={() => handleViewDashboard(m.id)}
                          title={`Log in and view dashboard as ${m.name}`}
                        >
                          <Eye size={12} /> {impersonatingId === m.id ? 'Switching...' : 'View Dashboard'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

      </div>
    </div>
  );
};
