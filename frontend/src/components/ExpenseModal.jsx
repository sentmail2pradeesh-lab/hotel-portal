import React, { useState } from 'react';
import { useHotel } from '../context/HotelContext';
import { localDateStr, generateId } from '../utils/formatters';
import { X, Receipt } from 'lucide-react';
import { showWarning, showSuccess, showError } from '../utils/toast';
import { backdropCloseProps } from '../utils/modalBackdrop';

export const ExpenseModal = ({ isOpen, onClose, initialData = null }) => {
  const { addExpense, updateExpense, isRegisterOpen } = useHotel();

  const [date, setDate] = useState(initialData?.date ? String(initialData.date).slice(0, 10) : localDateStr());
  const [category, setCategory] = useState(initialData?.category || 'Supplies');
  const [description, setDescription] = useState(initialData?.description || '');
  const [amount, setAmount] = useState(initialData?.amount !== undefined ? String(initialData.amount) : '');
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isRegisterOpen) {
      showWarning('Shift Register Closed', 'Please open the shift register to record outflow.');
      return;
    }
    const parsedAmount = parseFloat(amount);
    if (!description.trim() || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      showWarning('Invalid Expense Details', 'Please enter a description and an amount greater than ₹0.');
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
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px' }}>
        <div className="modal-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Receipt size={22} color="#be123c" />
            <h2 className="modal-heading">{initialData ? 'Edit Property Expense' : 'Log Property Expense'}</h2>
          </div>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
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

          <div className="form-group">
            <label className="form-label">Description</label>
            <input
              type="text"
              className="form-input"
              placeholder="e.g. Linen restocking, HVAC maintenance..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Amount (₹)</label>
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
              title={isRegisterOpen ? "Record Outflow" : "Shift Register is Closed (View-Only Mode)"}
            >
              {saving ? 'Saving...' : (initialData ? 'Save Changes' : 'Record Outflow')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
