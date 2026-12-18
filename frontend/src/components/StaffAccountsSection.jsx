import React, { useState, useEffect, useCallback } from 'react';
import { useHotel } from '../context/HotelContext';
import { api } from '../services/api';
import { showSuccess, showError } from '../utils/toast';
import {
  Copy,
  Check,
  Eye,
  Edit2,
  Trash2,
  Save,
  X,
  RefreshCw,
  Building2,
  Users
} from 'lucide-react';

export const StaffAccountsSection = ({
  managersList = [],
  loadingManagers = false,
  onRefreshManagers,
  onImpersonated,
  defaultScope = 'all',
  compact = false
}) => {
  const {
    manager: currentUserSession,
    propertiesList,
    activePropertyId,
    isSuperAdmin,
    isAdmin,
    updateManager,
    deleteManager,
    editEmployee,
    removeEmployee,
    impersonateUser
  } = useHotel();

  const [scope, setScope] = useState(defaultScope); // 'property' | 'all'
  const [copiedId, setCopiedId] = useState(null);
  const [impersonatingId, setImpersonatingId] = useState(null);

  // Inline Edit & Delete states for Login Accounts (Admin / Manager)
  const [editingMgrId, setEditingMgrId] = useState(null);
  const [mgrEditForm, setMgrEditForm] = useState({
    name: '',
    email: '',
    role: 'Manager',
    propertyId: '',
    tempPassword: '',
    monthlySalary: ''
  });
  const [savingMgr, setSavingMgr] = useState(false);
  const [confirmDeleteMgrId, setConfirmDeleteMgrId] = useState(null);
  const [deletingMgrId, setDeletingMgrId] = useState(null);

  // Property Staff (Front Desk & House Keeping) state
  const [staffPropId, setStaffPropId] = useState(activePropertyId || propertiesList[0]?.firmId || '');
  const [propertyStaff, setPropertyStaff] = useState([]);
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [editingEmpId, setEditingEmpId] = useState(null);
  const [empEditForm, setEmpEditForm] = useState({ name: '', role: 'Front Desk', firmId: '', monthlySalary: '' });
  const [savingEmp, setSavingEmp] = useState(false);
  const [confirmDeleteEmpId, setConfirmDeleteEmpId] = useState(null);
  const [deletingEmpId, setDeletingEmpId] = useState(null);

  const effectiveStaffPropId = staffPropId || activePropertyId || propertiesList[0]?.firmId || '';
  const activeProp = propertiesList.find((p) => p.firmId === activePropertyId);

  const fetchPropertyStaff = useCallback(async () => {
    if (!effectiveStaffPropId) {
      setPropertyStaff([]);
      return;
    }
    setLoadingStaff(true);
    try {
      const list = await api.getEmployees(effectiveStaffPropId);
      setPropertyStaff(Array.isArray(list) ? list : []);
    } catch {
      setPropertyStaff([]);
    } finally {
      setLoadingStaff(false);
    }
  }, [effectiveStaffPropId]);

  useEffect(() => {
    fetchPropertyStaff();
  }, [fetchPropertyStaff]);

  const handleCopyCredentials = (m) => {
    const propCode = m.propertyCode || propertiesList.find((p) => p.firmId === m.propertyId)?.propertyCode || '';
    const loginUrl = window.location.origin;
    const text =
`🏨 *STAFF CREDENTIALS & ACCESS VAULT*
Role: ${m.role || 'Manager'}
Full Name: ${m.name}
Login ID / Email: ${m.email}
Initial / Temp Password: ${m.tempPassword || '(Set by user)'}
Property Code: ${propCode || 'N/A'}
Primary Property: ${propCode ? `[${propCode}] ` : ''}${m.propertyName || 'All Properties'}

Login Portal: ${loginUrl}
(Dual-password policy: Both initial password and any new password chosen by the user remain active for sign-in)`;

    navigator.clipboard.writeText(text);
    setCopiedId(m.id);
    setTimeout(() => setCopiedId(null), 3000);
  };

  const handleImpersonate = async (userId) => {
    setImpersonatingId(userId);
    const res = await impersonateUser(userId);
    setImpersonatingId(null);
    if (res.success) {
      onImpersonated?.();
    } else {
      showError('Switch Failed', res.message || 'Failed to switch to user dashboard.');
    }
  };

  const canManageAccount = (m) => {
    if (!m || m.id === currentUserSession?.id) return false;
    if (isSuperAdmin) return true;
    if (isAdmin && m.role !== 'Admin') return true;
    return false;
  };

  const startEditManager = (m) => {
    setConfirmDeleteMgrId(null);
    setEditingMgrId(m.id);
    setMgrEditForm({
      name: m.name || '',
      email: m.email || '',
      role: m.role === 'Admin' ? 'Admin' : 'Manager',
      propertyId: m.propertyId || '',
      tempPassword: '',
      monthlySalary: m.monthlySalary > 0 ? String(m.monthlySalary) : ''
    });
  };

  const handleSaveManager = async (e, mgrId) => {
    e.preventDefault();
    if (!mgrEditForm.name.trim()) {
      showError('Validation Error', 'Full name cannot be empty.');
      return;
    }
    if (!mgrEditForm.email.trim() || mgrEditForm.email.trim().length < 3) {
      showError('Validation Error', 'Login username or email must be at least 3 characters.');
      return;
    }
    if (mgrEditForm.tempPassword.trim() && mgrEditForm.tempPassword.trim().length < 6) {
      showError('Validation Error', 'New password must be at least 6 characters.');
      return;
    }

    setSavingMgr(true);
    try {
      const payload = {
        name: mgrEditForm.name.trim(),
        email: mgrEditForm.email.trim(),
        role: isSuperAdmin ? mgrEditForm.role : 'Manager',
        propertyId: (isSuperAdmin && mgrEditForm.role === 'Admin') ? 'all' : (mgrEditForm.propertyId || 'unassigned')
      };
      if (mgrEditForm.tempPassword.trim()) {
        payload.tempPassword = mgrEditForm.tempPassword.trim();
      }
      if (mgrEditForm.monthlySalary !== '' && !Number.isNaN(parseFloat(mgrEditForm.monthlySalary))) {
        payload.monthlySalary = parseFloat(mgrEditForm.monthlySalary);
      }
      const res = await updateManager(mgrId, payload);
      if (res.success) {
        showSuccess('Staff Updated', res.message || 'Account updated successfully.');
        setEditingMgrId(null);
        await onRefreshManagers?.();
      } else {
        showError('Update Failed', res.message || 'Could not update staff account.');
      }
    } finally {
      setSavingMgr(false);
    }
  };

  const handleDeleteManager = async (mgrId) => {
    setDeletingMgrId(mgrId);
    try {
      const res = await deleteManager(mgrId);
      if (res.success) {
        showSuccess('Staff Removed', res.message || 'Account deleted.');
        setConfirmDeleteMgrId(null);
        await onRefreshManagers?.();
      } else {
        showError('Delete Failed', res.message || 'Could not remove staff account.');
      }
    } finally {
      setDeletingMgrId(null);
    }
  };

  const startEditEmployee = (emp) => {
    setConfirmDeleteEmpId(null);
    setEditingEmpId(emp.id);
    setEmpEditForm({
      name: emp.name || '',
      role: emp.role || 'Front Desk',
      firmId: emp.firmId || effectiveStaffPropId,
      monthlySalary: emp.monthlySalary > 0 ? String(emp.monthlySalary) : ''
    });
  };

  const handleSaveEmployee = async (e, empId) => {
    e.preventDefault();
    if (!empEditForm.name.trim()) {
      showError('Validation Error', 'Staff name cannot be empty.');
      return;
    }
    setSavingEmp(true);
    try {
      const empPayload = {
        name: empEditForm.name.trim(),
        role: empEditForm.role,
        firmId: empEditForm.firmId
      };
      if (empEditForm.monthlySalary !== '' && !Number.isNaN(parseFloat(empEditForm.monthlySalary))) {
        empPayload.monthlySalary = parseFloat(empEditForm.monthlySalary);
      }
      const res = await editEmployee(empId, empPayload);
      if (res.success) {
        showSuccess('Staff Updated', `${empEditForm.name.trim()} (${empEditForm.role}) updated.`);
        setEditingEmpId(null);
        await fetchPropertyStaff();
      } else {
        showError('Update Failed', res.message || 'Could not update property staff.');
      }
    } finally {
      setSavingEmp(false);
    }
  };

  const handleDeleteEmployee = async (empId) => {
    setDeletingEmpId(empId);
    try {
      const res = await removeEmployee(empId);
      if (res.success) {
        showSuccess('Staff Removed', 'Property staff record removed.');
        setConfirmDeleteEmpId(null);
        await fetchPropertyStaff();
      } else {
        showError('Delete Failed', res.message || 'Could not remove property staff.');
      }
    } finally {
      setDeletingEmpId(null);
    }
  };

  const filteredManagers = scope === 'all'
    ? managersList
    : managersList.filter((m) => m.propertyId === activePropertyId || (m.role === 'Admin' && !m.propertyId));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '16px' : '24px' }}>
      {/* SECTION A: LOGIN ACCOUNTS (ADMINS & MANAGERS) */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>Filter Accounts:</span>
            <button
              type="button"
              className={scope === 'property' ? 'btn-main' : 'btn-sub'}
              onClick={() => setScope('property')}
              style={{ padding: '5px 10px', fontSize: '11px' }}
            >
              {activeProp?.propertyCode ? `[${activeProp.propertyCode}] ` : ''}
              {activeProp?.firmName || 'Current Property'} ({managersList.filter((m) => m.propertyId === activePropertyId || (m.role === 'Admin' && !m.propertyId)).length})
            </button>
            <button
              type="button"
              className={scope === 'all' ? 'btn-main' : 'btn-sub'}
              onClick={() => setScope('all')}
              style={{ padding: '5px 10px', fontSize: '11px' }}
            >
              All Properties ({managersList.length})
            </button>
          </div>
          {onRefreshManagers && (
            <button
              type="button"
              className="btn-sub"
              onClick={onRefreshManagers}
              style={{ padding: '5px 10px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              <RefreshCw size={12} /> Refresh
            </button>
          )}
        </div>

        {loadingManagers ? (
          <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
            Loading account records...
          </div>
        ) : managersList.length === 0 ? (
          <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)', background: '#f8fafc', borderRadius: 'var(--radius-md)', border: '1px dashed #cbd5e1', fontSize: '13px' }}>
            No Admin or Manager login accounts provisioned yet.
          </div>
        ) : filteredManagers.length === 0 ? (
          <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)', background: '#f8fafc', borderRadius: 'var(--radius-md)', border: '1px dashed #cbd5e1', fontSize: '13px' }}>
            <p style={{ margin: '0 0 8px 0' }}>
              No login accounts assigned to {activeProp?.propertyCode ? `[${activeProp.propertyCode}] ` : ''}{activeProp?.firmName || 'this property'}.
            </p>
            <button type="button" className="btn-sub" onClick={() => setScope('all')} style={{ padding: '5px 12px', fontSize: '12px' }}>
              Show All Properties ({managersList.length})
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {filteredManagers.map((m) => {
              const isAdminUser = m.role === 'Admin';
              const isEditing = editingMgrId === m.id;
              const isConfirmingDelete = confirmDeleteMgrId === m.id;
              const editable = canManageAccount(m);

              return (
                <div
                  key={m.id}
                  style={{
                    padding: compact ? '12px 14px' : '14px 18px',
                    background: '#ffffff',
                    border: `1.5px solid ${isEditing ? '#0284c7' : (isAdminUser ? '#c7d2fe' : '#e2e8f0')}`,
                    borderRadius: 'var(--radius-md)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{
                        width: compact ? '36px' : '40px',
                        height: compact ? '36px' : '40px',
                        borderRadius: '50%',
                        background: isAdminUser ? '#4f46e5' : '#047857',
                        color: '#ffffff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '13px',
                        fontWeight: 700,
                        flexShrink: 0
                      }}>
                        {(m.name || 'U').charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: compact ? '13px' : '14px', color: 'var(--text-main)' }}>{m.name}</strong>
                          <span style={{
                            fontSize: '10px',
                            fontWeight: 800,
                            padding: '2px 7px',
                            borderRadius: '4px',
                            background: isAdminUser ? '#eef2ff' : '#ecfdf5',
                            color: isAdminUser ? '#4f46e5' : '#047857',
                            border: `1px solid ${isAdminUser ? '#c7d2fe' : '#a7f3d0'}`
                          }}>
                            {(m.role || 'MANAGER').toUpperCase()}
                          </span>
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                          Login: <span style={{ color: '#0284c7', fontWeight: 600 }}>{m.email}</span>
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px', flexWrap: 'wrap' }}>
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
                          {m.monthlySalary > 0 && (
                            <span style={{ fontSize: '10px', fontWeight: 700, background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0', padding: '1px 6px', borderRadius: '4px', marginLeft: '4px' }}>
                              Salary: ₹{Number(m.monthlySalary).toLocaleString('en-IN')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto', flexWrap: 'wrap' }}>
                      {m.tempPassword && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', background: '#fef3c7', padding: '4px 8px', borderRadius: '5px', border: '1px solid #fde68a' }}>
                          <span style={{ fontSize: '10px', color: '#92400e', fontWeight: 600 }}>Pwd:</span>
                          <span className="mono" style={{ fontSize: '11px', fontWeight: 700, color: '#b45309' }}>
                            {m.tempPassword}
                          </span>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ padding: '2px', color: '#b45309' }}
                            title="Copy Credentials"
                            onClick={() => handleCopyCredentials(m)}
                          >
                            {copiedId === m.id ? <Check size={13} color="#047857" /> : <Copy size={13} />}
                          </button>
                        </div>
                      )}

                      {isSuperAdmin && (
                        <button
                          type="button"
                          className="btn-main"
                          disabled={impersonatingId === m.id}
                          style={{
                            padding: '5px 10px',
                            fontSize: '11px',
                            background: '#0284c7',
                            borderColor: '#0284c7',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                          onClick={() => handleImpersonate(m.id)}
                          title={`Switch and view dashboard as ${m.name}`}
                        >
                          <Eye size={12} /> {impersonatingId === m.id ? 'Switching...' : (compact ? 'View' : 'View Dashboard As')}
                        </button>
                      )}

                      {editable && !isEditing && !isConfirmingDelete && (
                        <>
                          <button
                            type="button"
                            className="btn-sub"
                            onClick={() => startEditManager(m)}
                            title={`Edit ${m.name}`}
                            style={{ padding: '5px 9px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px' }}
                          >
                            <Edit2 size={12} /> Edit
                          </button>
                          <button
                            type="button"
                            className="btn-sub"
                            onClick={() => { setEditingMgrId(null); setConfirmDeleteMgrId(m.id); }}
                            title={`Remove ${m.name}`}
                            style={{ padding: '5px 9px', fontSize: '11px', color: '#dc2626', borderColor: '#fecaca', display: 'flex', alignItems: 'center', gap: '4px' }}
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </>
                      )}

                      {isConfirmingDelete && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#fff1f2', padding: '4px 8px', borderRadius: '6px', border: '1px solid #fecdd3' }}>
                          <span style={{ fontSize: '11px', color: '#be123c', fontWeight: 700 }}>Remove account?</span>
                          <button
                            type="button"
                            disabled={deletingMgrId === m.id}
                            onClick={() => handleDeleteManager(m.id)}
                            style={{ padding: '4px 8px', fontSize: '11px', fontWeight: 700, borderRadius: '4px', border: 'none', background: '#dc2626', color: '#ffffff', cursor: 'pointer' }}
                          >
                            {deletingMgrId === m.id ? 'Removing...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMgrId(null)}
                            className="btn-sub"
                            style={{ padding: '3px 7px', fontSize: '11px' }}
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Inline Edit Form for Admin / Manager */}
                  {isEditing && (
                    <form
                      onSubmit={(e) => handleSaveManager(e, m.id)}
                      style={{
                        background: '#f8fafc',
                        border: '1px solid #cbd5e1',
                        borderRadius: '8px',
                        padding: '12px',
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                        gap: '10px'
                      }}
                    >
                      <div className="form-group" style={{ margin: 0 }}>
                        <label className="form-label" style={{ fontSize: '11px' }}>Full Name *</label>
                        <input
                          type="text"
                          className="form-input"
                          value={mgrEditForm.name}
                          onChange={(e) => setMgrEditForm((prev) => ({ ...prev, name: e.target.value }))}
                          required
                          style={{ padding: '6px 10px', fontSize: '12px' }}
                        />
                      </div>

                      <div className="form-group" style={{ margin: 0 }}>
                        <label className="form-label" style={{ fontSize: '11px' }}>Login Username / Email *</label>
                        <input
                          type="text"
                          className="form-input"
                          value={mgrEditForm.email}
                          onChange={(e) => setMgrEditForm((prev) => ({ ...prev, email: e.target.value }))}
                          required
                          style={{ padding: '6px 10px', fontSize: '12px' }}
                        />
                      </div>

                      {isSuperAdmin && (
                        <div className="form-group" style={{ margin: 0 }}>
                          <label className="form-label" style={{ fontSize: '11px' }}>Role</label>
                          <select
                            className="form-select"
                            value={mgrEditForm.role}
                            onChange={(e) => setMgrEditForm((prev) => ({ ...prev, role: e.target.value }))}
                            style={{ padding: '6px 10px', fontSize: '12px' }}
                          >
                            <option value="Manager">Manager</option>
                            <option value="Admin">Admin (All Properties)</option>
                          </select>
                        </div>
                      )}

                      {!(isSuperAdmin && mgrEditForm.role === 'Admin') && (
                        <div className="form-group" style={{ margin: 0 }}>
                          <label className="form-label" style={{ fontSize: '11px' }}>Assigned Property</label>
                          <select
                            className="form-select"
                            value={mgrEditForm.propertyId}
                            onChange={(e) => setMgrEditForm((prev) => ({ ...prev, propertyId: e.target.value }))}
                            style={{ padding: '6px 10px', fontSize: '12px' }}
                          >
                            <option value="">Unassigned</option>
                            {propertiesList.map((p) => (
                              <option key={p.firmId} value={p.firmId}>
                                {p.propertyCode ? `[${p.propertyCode}] ` : ''}{p.firmName}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className="form-group" style={{ margin: 0 }}>
                        <label className="form-label" style={{ fontSize: '11px' }}>Reset Password (optional)</label>
                        <input
                          type="text"
                          className="form-input mono"
                          placeholder="Leave blank to keep current"
                          value={mgrEditForm.tempPassword}
                          onChange={(e) => setMgrEditForm((prev) => ({ ...prev, tempPassword: e.target.value }))}
                          style={{ padding: '6px 10px', fontSize: '12px' }}
                        />
                      </div>

                      <div className="form-group" style={{ margin: 0 }}>
                        <label className="form-label" style={{ fontSize: '11px' }}>Monthly Salary (₹)</label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          className="form-input mono"
                          placeholder="e.g. 20000"
                          value={mgrEditForm.monthlySalary}
                          onChange={(e) => setMgrEditForm((prev) => ({ ...prev, monthlySalary: e.target.value }))}
                          style={{ padding: '6px 10px', fontSize: '12px' }}
                        />
                      </div>

                      <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                        <button
                          type="button"
                          className="btn-sub"
                          onClick={() => setEditingMgrId(null)}
                          disabled={savingMgr}
                          style={{ padding: '6px 12px', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px' }}
                        >
                          <X size={13} /> Cancel
                        </button>
                        <button
                          type="submit"
                          className="btn-main"
                          disabled={savingMgr}
                          style={{ padding: '6px 14px', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px' }}
                        >
                          <Save size={13} /> {savingMgr ? 'Saving...' : 'Save Changes'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* SECTION B: PROPERTY STAFF (FRONT DESK & HOUSE KEEPING) */}
      <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '12px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Users size={16} color="#0284c7" />
            <strong style={{ fontSize: '14px', color: 'var(--text-main)' }}>
              Property Staff (Front Desk &amp; House Keeping)
            </strong>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Building2 size={13} color="#64748b" />
              <select
                className="form-select"
                value={effectiveStaffPropId}
                onChange={(e) => {
                  setStaffPropId(e.target.value);
                  setEditingEmpId(null);
                  setConfirmDeleteEmpId(null);
                }}
                style={{ padding: '5px 10px', fontSize: '12px', minWidth: '190px' }}
              >
                {propertiesList.map((p) => (
                  <option key={p.firmId} value={p.firmId}>
                    {p.propertyCode ? `[${p.propertyCode}] ` : ''}{p.firmName}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="btn-sub"
              onClick={fetchPropertyStaff}
              style={{ padding: '5px 10px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              <RefreshCw size={12} /> Refresh
            </button>
          </div>
        </div>

        {loadingStaff ? (
          <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
            Loading property staff...
          </div>
        ) : propertyStaff.length === 0 ? (
          <div style={{ padding: '18px', textAlign: 'center', color: 'var(--text-muted)', background: '#f8fafc', borderRadius: 'var(--radius-md)', border: '1px dashed #cbd5e1', fontSize: '12px' }}>
            No Front Desk or House Keeping staff added to this property yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {propertyStaff.map((emp) => {
              const isFD = emp.role === 'Front Desk';
              const isEditing = editingEmpId === emp.id;
              const isConfirmingDelete = confirmDeleteEmpId === emp.id;
              const empProp = propertiesList.find((p) => p.firmId === emp.firmId);

              return (
                <div
                  key={emp.id}
                  style={{
                    padding: '10px 14px',
                    background: '#ffffff',
                    border: `1px solid ${isEditing ? '#0284c7' : '#e2e8f0'}`,
                    borderRadius: 'var(--radius-md)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{
                        width: '34px',
                        height: '34px',
                        borderRadius: '50%',
                        background: isFD ? '#0284c7' : '#d97706',
                        color: '#ffffff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '12px',
                        fontWeight: 700,
                        flexShrink: 0
                      }}>
                        {(emp.name || 'S').charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '13px', color: 'var(--text-main)' }}>{emp.name}</strong>
                          <span style={{
                            fontSize: '10px',
                            fontWeight: 800,
                            padding: '2px 7px',
                            borderRadius: '4px',
                            background: isFD ? '#f0f9ff' : '#fffbeb',
                            color: isFD ? '#0284c7' : '#d97706',
                            border: `1px solid ${isFD ? '#bae6fd' : '#fde68a'}`
                          }}>
                            {(emp.role || 'STAFF').toUpperCase()}
                          </span>
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span>Property: <strong>{empProp?.propertyCode ? `[${empProp.propertyCode}] ` : ''}{empProp?.firmName || emp.firmId}</strong></span>
                          {emp.monthlySalary > 0 && (
                            <span style={{ fontSize: '10px', fontWeight: 700, background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0', padding: '1px 6px', borderRadius: '4px' }}>
                              Salary: ₹{Number(emp.monthlySalary).toLocaleString('en-IN')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto' }}>
                      {!isEditing && !isConfirmingDelete && (
                        <>
                          <button
                            type="button"
                            className="btn-sub"
                            onClick={() => startEditEmployee(emp)}
                            style={{ padding: '5px 9px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px' }}
                          >
                            <Edit2 size={12} /> Edit
                          </button>
                          <button
                            type="button"
                            className="btn-sub"
                            onClick={() => { setEditingEmpId(null); setConfirmDeleteEmpId(emp.id); }}
                            style={{ padding: '5px 9px', fontSize: '11px', color: '#dc2626', borderColor: '#fecaca', display: 'flex', alignItems: 'center', gap: '4px' }}
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </>
                      )}

                      {isConfirmingDelete && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#fff1f2', padding: '4px 8px', borderRadius: '6px', border: '1px solid #fecdd3' }}>
                          <span style={{ fontSize: '11px', color: '#be123c', fontWeight: 700 }}>Remove staff?</span>
                          <button
                            type="button"
                            disabled={deletingEmpId === emp.id}
                            onClick={() => handleDeleteEmployee(emp.id)}
                            style={{ padding: '4px 8px', fontSize: '11px', fontWeight: 700, borderRadius: '4px', border: 'none', background: '#dc2626', color: '#ffffff', cursor: 'pointer' }}
                          >
                            {deletingEmpId === emp.id ? 'Removing...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteEmpId(null)}
                            className="btn-sub"
                            style={{ padding: '3px 7px', fontSize: '11px' }}
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {isEditing && (
                    <form
                      onSubmit={(e) => handleSaveEmployee(e, emp.id)}
                      style={{
                        background: '#f8fafc',
                        border: '1px solid #cbd5e1',
                        borderRadius: '8px',
                        padding: '10px',
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                        gap: '8px'
                      }}
                    >
                      <div className="form-group" style={{ margin: 0 }}>
                        <label className="form-label" style={{ fontSize: '11px' }}>Full Name *</label>
                        <input
                          type="text"
                          className="form-input"
                          value={empEditForm.name}
                          onChange={(e) => setEmpEditForm((prev) => ({ ...prev, name: e.target.value }))}
                          required
                          style={{ padding: '6px 10px', fontSize: '12px' }}
                        />
                      </div>
                      <div className="form-group" style={{ margin: 0 }}>
                        <label className="form-label" style={{ fontSize: '11px' }}>Role</label>
                        <select
                          className="form-select"
                          value={empEditForm.role}
                          onChange={(e) => setEmpEditForm((prev) => ({ ...prev, role: e.target.value }))}
                          style={{ padding: '6px 10px', fontSize: '12px' }}
                        >
                          <option value="Front Desk">Front Desk</option>
                          <option value="House Keeping">House Keeping</option>
                        </select>
                      </div>
                      <div className="form-group" style={{ margin: 0 }}>
                        <label className="form-label" style={{ fontSize: '11px' }}>Property</label>
                        <select
                          className="form-select"
                          value={empEditForm.firmId}
                          onChange={(e) => setEmpEditForm((prev) => ({ ...prev, firmId: e.target.value }))}
                          style={{ padding: '6px 10px', fontSize: '12px' }}
                        >
                          {propertiesList.map((p) => (
                            <option key={p.firmId} value={p.firmId}>
                              {p.propertyCode ? `[${p.propertyCode}] ` : ''}{p.firmName}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="form-group" style={{ margin: 0 }}>
                        <label className="form-label" style={{ fontSize: '11px' }}>Monthly Salary (₹)</label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          className="form-input mono"
                          placeholder="e.g. 12000"
                          value={empEditForm.monthlySalary}
                          onChange={(e) => setEmpEditForm((prev) => ({ ...prev, monthlySalary: e.target.value }))}
                          style={{ padding: '6px 10px', fontSize: '12px' }}
                        />
                      </div>
                      <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                        <button
                          type="button"
                          className="btn-sub"
                          onClick={() => setEditingEmpId(null)}
                          disabled={savingEmp}
                          style={{ padding: '5px 12px', fontSize: '12px' }}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="btn-main"
                          disabled={savingEmp}
                          style={{ padding: '5px 14px', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px' }}
                        >
                          <Save size={13} /> {savingEmp ? 'Saving...' : 'Save Staff'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
