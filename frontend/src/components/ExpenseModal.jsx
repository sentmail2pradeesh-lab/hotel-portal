import React, { useState, useEffect, useMemo } from 'react';
import { useHotel } from '../context/HotelContext';
import { api } from '../services/api';
import { localDateStr, generateId, formatCurrency } from '../utils/formatters';
import { X, Receipt, Wallet, AlertCircle } from 'lucide-react';
import { showWarning, showSuccess, showError } from '../utils/toast';
import { backdropCloseProps } from '../utils/modalBackdrop';

const DESIGNATION_OPTIONS = ['Manager', 'Admin', 'Front Desk', 'House Keeping'];

export const ExpenseModal = ({ isOpen, onClose, initialData = null }) => {
  const { addExpense, updateExpense, isRegisterOpen, activePropertyId, refreshPropertyData } = useHotel();

  const [date, setDate] = useState(initialData?.date ? String(initialData.date).slice(0, 10) : localDateStr());
  const [category, setCategory] = useState(initialData?.category || 'Supplies');
  const [description, setDescription] = useState(initialData?.description || '');
  const [amount, setAmount] = useState(initialData?.amount !== undefined ? String(initialData.amount) : '');
  const [employeeName, setEmployeeName] = useState('');
  const [designation, setDesignation] = useState('Manager');
  const [staffRoster, setStaffRoster] = useState([]);
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [saving, setSaving] = useState(false);

  const isNewSalaryAdvance = !initialData && category === 'Salary Advance';

  useEffect(() => {
    if (!isOpen || !isNewSalaryAdvance || !activePropertyId) return;
    let cancelled = false;
    setLoadingStaff(true);
    api.getSalaryAdvances()
      .then((res) => {
        if (!cancelled) {
          setStaffRoster(Array.isArray(res?.staff) ? res.staff : []);
        }
      })
      .catch(() => {
        if (!cancelled) setStaffRoster([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingStaff(false);
      });
    return () => { cancelled = true; };
  }, [isOpen, isNewSalaryAdvance, activePropertyId]);

  const matchedEmployee = useMemo(() => {
    if (!isNewSalaryAdvance || !employeeName.trim()) return null;
    const nameKey = employeeName.trim().toLowerCase();
    const roleKey = designation.trim().toLowerCase();
    return (
      staffRoster.find(
        (s) =>
          (s.name || '').trim().toLowerCase() === nameKey &&
          (s.role || '').trim().toLowerCase() === roleKey
      ) || null
    );
  }, [isNewSalaryAdvance, staffRoster, employeeName, designation]);

  // Unique employee name suggestions filtered or complete
  const nameSuggestions = useMemo(() => {
    const seen = new Set();
    const names = [];
    staffRoster.forEach((s) => {
      const key = (s.name || '').trim();
      if (key && !seen.has(key.toLowerCase())) {
        seen.add(key.toLowerCase());
        names.push(key);
      }
    });
    return names;
  }, [staffRoster]);

  if (!isOpen) return null;

  const parsedAdvanceAmt = parseFloat(amount) || 0;
  const allottedSalary = matchedEmployee ? (parseFloat(matchedEmployee.monthlySalary) || 0) : 0;
  const previousAdvances = matchedEmployee ? (parseFloat(matchedEmployee.advanceTaken) || 0) : 0;
  const remainingBefore = allottedSalary > 0 ? Math.max(0, allottedSalary - previousAdvances) : 0;
  const remainingAfter = allottedSalary > 0 ? allottedSalary - previousAdvances - parsedAdvanceAmt : 0;

  const handleEmployeeNameChange = (val) => {
    setEmployeeName(val);
    const trimmed = val.trim().toLowerCase();
    if (!trimmed) return;
    const matchesByName = staffRoster.filter((s) => (s.name || '').trim().toLowerCase() === trimmed);
    if (matchesByName.length === 1 && matchesByName[0].role) {
      setDesignation(matchesByName[0].role);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isRegisterOpen) {
      showWarning('Shift Register Closed', 'Please open the shift register to record outflow.');
      return;
    }

    const parsedAmount = parseFloat(amount);
    if (Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      showWarning('Invalid Amount', 'Please enter an amount greater than ₹0.');
      return;
    }

    if (isNewSalaryAdvance) {
      if (!employeeName.trim() || !designation.trim()) {
        showWarning('Employee Details Required', 'Please enter both employee name and designation for a salary advance.');
        return;
      }

      const fallbackStaffId = `custom_${employeeName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${designation.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      setSaving(true);
      try {
        const res = await api.createSalaryAdvance({
          staffId: matchedEmployee?.staffId || fallbackStaffId,
          staffName: matchedEmployee?.name || employeeName.trim(),
          staffRole: matchedEmployee?.role || designation.trim(),
          monthlySalary: matchedEmployee ? matchedEmployee.monthlySalary : undefined,
          amount: parsedAmount,
          date,
          notes: description.trim() || undefined
        });
        if (!res?.success) {
          showError('Save Failed', 'Could not record salary advance.');
          return;
        }
        await refreshPropertyData();
        showSuccess('Salary Advance Recorded', `₹${parsedAmount} advance deducted for ${matchedEmployee?.name || employeeName.trim()} (${matchedEmployee?.role || designation}).`);
        onClose();
      } catch (err) {
        showError('Save Failed', err.message || 'Could not record salary advance.');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!description.trim()) {
      showWarning('Invalid Expense Details', 'Please enter an expense description.');
      return;
    }

    const payload = {
      date,
      category,
      description: description.trim(),
      amount: parsedAmount
    };

    setSaving(true);
    try {
      const res = initialData
        ? await updateExpense(initialData.id, payload)
        : await addExpense({ id: generateId('EXP'), ...payload });

      if (!res?.success) {
        showError('Save Failed', res?.message || 'Could not save expense record.');
        return;
      }

      showSuccess(initialData ? 'Expense Updated' : 'Expense Recorded', `${category}: ₹${parsedAmount}`);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" {...backdropCloseProps(onClose)}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '500px' }}>
        <div className="modal-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Receipt size={22} color="#be123c" />
            <h2 className="modal-heading">{initialData ? 'Edit Property Expense' : 'Log Property Expense'}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Expense Date</label>
            <input
              type="date"
              className="form-input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Category</label>
            <select
              className="form-select"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="Supplies">Supplies (Linens, Toiletries, Cleaning)</option>
              <option value="Repairs">Repairs &amp; Maintenance</option>
              <option value="Staff">Staff Wages &amp; Food</option>
              <option value="Salary Advance">Salary Advance</option>
              <option value="Utilities">Utilities (Electricity, Water, WiFi)</option>
              <option value="Marketing">Marketing & Print</option>
              <option value="Miscellaneous">Miscellaneous</option>
            </select>
          </div>

          {isNewSalaryAdvance && (
            <div style={{
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: '10px',
              padding: '12px',
              marginBottom: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px'
            }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '10px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '12px' }}>Employee Name *</label>
                  <input
                    type="text"
                    list="expense-salary-staff-names"
                    className="form-input"
                    placeholder={loadingStaff ? 'Loading staff...' : 'Enter or select name...'}
                    value={employeeName}
                    onChange={(e) => handleEmployeeNameChange(e.target.value)}
                    required
                  />
                  <datalist id="expense-salary-staff-names">
                    {nameSuggestions.map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '12px' }}>Designation *</label>
                  <select
                    className="form-select"
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    required
                  >
                    {DESIGNATION_OPTIONS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
              </div>

              {employeeName.trim() && (
                matchedEmployee ? (
                  <div style={{
                    background: '#eef2ff',
                    border: '1px solid #c7d2fe',
                    borderRadius: '8px',
                    padding: '10px 12px',
                    fontSize: '12px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800, color: '#312e81', marginBottom: '6px' }}>
                      <Wallet size={14} color="#4338ca" />
                      <span>Allotted Salary Details — {matchedEmployee.name} ({matchedEmployee.role})</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                      <div>
                        <div style={{ color: '#64748b', fontSize: '11px' }}>Original Salary</div>
                        <div style={{ fontWeight: 800, color: '#0f172a' }}>
                          {allottedSalary > 0 ? formatCurrency(allottedSalary) : 'Not set'}
                        </div>
                      </div>
                      <div>
                        <div style={{ color: '#64748b', fontSize: '11px' }}>Advance Paid</div>
                        <div style={{ fontWeight: 800, color: '#be123c' }}>
                          {formatCurrency(previousAdvances)}
                        </div>
                      </div>
                      <div>
                        <div style={{ color: '#64748b', fontSize: '11px' }}>
                          {parsedAdvanceAmt > 0 && allottedSalary > 0 ? 'After This Advance' : 'Remaining Salary'}
                        </div>
                        <div style={{
                          fontWeight: 800,
                          color: (parsedAdvanceAmt > 0 ? remainingAfter : remainingBefore) < 0 ? '#dc2626' : '#047857'
                        }}>
                          {allottedSalary > 0
                            ? formatCurrency(parsedAdvanceAmt > 0 ? remainingAfter : remainingBefore)
                            : '—'}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '11.5px',
                    color: '#92400e',
                    background: '#fffbeb',
                    border: '1px solid #fde68a',
                    padding: '8px 10px',
                    borderRadius: '6px'
                  }}>
                    <AlertCircle size={14} color="#d97706" style={{ flexShrink: 0 }} />
                    <span>No allotted salary found matching &quot;{employeeName.trim()}&quot; ({designation}). Check name/designation or set salary in Add Employees.</span>
                  </div>
                )
              )}
            </div>
          )}

          <div className="form-group">
            <label className="form-label">{isNewSalaryAdvance ? 'Notes / Remarks (Optional)' : 'Description'}</label>
            <input
              type="text"
              className="form-input"
              placeholder={isNewSalaryAdvance ? 'e.g. Advance before salary day...' : 'e.g. Linen restocking, HVAC maintenance...'}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required={!isNewSalaryAdvance}
            />
          </div>

          <div className="form-group">
            <label className="form-label">{isNewSalaryAdvance ? 'Advance Amount (₹)' : 'Amount (₹)'}</label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              className="form-input mono"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </div>

          <div className="modal-actions">
            <button type="button" className="btn-sub" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn-main"
              disabled={!isRegisterOpen || saving}
              title={isRegisterOpen ? 'Record Outflow' : 'Shift Register is Closed (View-Only Mode)'}
            >
              {saving ? 'Saving...' : (initialData ? 'Save Changes' : (isNewSalaryAdvance ? 'Record Salary Advance' : 'Record Outflow'))}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
