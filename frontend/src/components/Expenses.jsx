import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useHotel } from '../context/HotelContext';
import { api } from '../services/api';
import { formatCurrency, formatDate, confirmDouble, localDateStr } from '../utils/formatters';
import { computeFinancialBreakdown } from '../utils/commission';
import { computeMonthBreakdown } from '../utils/paymentBreakdown';
import { PaymentBreakdownBar } from './PaymentBreakdownBar';
import { ExpenseModal } from './ExpenseModal';
import { Plus, Search, Trash2, Receipt, Tag, Edit2, Wallet, TrendingUp, Users, Check, X } from 'lucide-react';
import { PageHeaderActions } from './PageHeaderActions';
import { PropertyTabs } from './PropertyTabs';
import { showWarning, showSuccess, showError } from '../utils/toast';

export const Expenses = () => {
  const {
    expenses,
    deleteExpense,
    isRegisterOpen,
    bookings,
    roomsDetails,
    commissionSettings,
    activePropertyId,
    refreshPropertyData
  } = useHotel();

  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('All');

  // Employee Salary Advances state
  const [salaryData, setSalaryData] = useState({ staff: [], advances: [] });
  const [loadingAdvances, setLoadingAdvances] = useState(false);
  const [advanceTarget, setAdvanceTarget] = useState(null); // { staffId, name, role, monthlySalary }
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [advanceSalaryInput, setAdvanceSalaryInput] = useState('');
  const [advanceDate, setAdvanceDate] = useState(() => localDateStr());
  const [advanceNotes, setAdvanceNotes] = useState('');
  const [savingAdvance, setSavingAdvance] = useState(false);
  const [editingSalaryId, setEditingSalaryId] = useState(null);
  const [salaryEditValue, setSalaryEditValue] = useState('');

  const todayStr = localDateStr();

  const fetchSalaryAdvances = useCallback(async () => {
    if (!activePropertyId) return;
    setLoadingAdvances(true);
    try {
      const res = await api.getSalaryAdvances();
      if (res) {
        setSalaryData({
          staff: Array.isArray(res.staff) ? res.staff : [],
          advances: Array.isArray(res.advances) ? res.advances : []
        });
      }
    } catch {
      // keep existing state on transient error
    } finally {
      setLoadingAdvances(false);
    }
  }, [activePropertyId]);

  useEffect(() => {
    fetchSalaryAdvances();
  }, [fetchSalaryAdvances, expenses.length]);

  const todayMetrics = useMemo(() => {
    const todaysBookings = (bookings || []).filter(
      (b) => String(b.checkIn || '').slice(0, 10) === todayStr
    );
    const todaysExpenses = (expenses || []).filter(
      (e) => String(e.date || '').slice(0, 10) === todayStr
    );
    const breakdown = computeFinancialBreakdown({
      bookings: todaysBookings,
      expenses: todaysExpenses,
      roomsDetails,
      commissionSettings,
      daysCount: 1
    });
    return {
      todayGrossIncome: breakdown.grossIncome,
      todayAfterCommission: breakdown.netAfterCommission,
      todayBookingsCount: todaysBookings.filter((b) => !b.isHidden && !['Draft', 'Cancelled'].includes(b.status)).length,
      todayExpenseTotal: breakdown.totalExpenses,
      todayExpenseCount: todaysExpenses.length
    };
  }, [bookings, expenses, roomsDetails, commissionSettings, todayStr]);

  const filteredExpenses = expenses
    .filter((e) => {
      const term = (searchTerm || '').toLowerCase();
      const desc = (e.description || '').toLowerCase();
      const cat = (e.category || '').toLowerCase();
      const matchesSearch = desc.includes(term) || cat.includes(term);
      const matchesCategory = selectedCategory === 'All' || e.category === selectedCategory;
      return matchesSearch && matchesCategory;
    })
    .sort((a, b) => {
      const dateCmp = String(b.date || '').localeCompare(String(a.date || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

  const getCategoryBadge = (cat) => {
    switch (cat) {
      case 'Supplies': return { bg: '#ecfdf5', color: '#047857', border: '#a7f3d0' };
      case 'Repairs': return { bg: '#fef2f2', color: '#be123c', border: '#fca5a5' };
      case 'Staff': return { bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' };
      case 'Salary Advance': return { bg: '#eef2ff', color: '#4338ca', border: '#c7d2fe' };
      case 'Utilities': return { bg: '#fffbeb', color: '#b45309', border: '#fde68a' };
      case 'Marketing': return { bg: '#f5f3ff', color: '#6d28d9', border: '#ddd6fe' };
      default: return { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' };
    }
  };

  const totalFilteredOutflow = filteredExpenses.reduce((acc, curr) => acc + (parseFloat(curr.amount) || 0), 0);
  const totalAdvancesAmount = (salaryData.staff || []).reduce((sum, s) => sum + (parseFloat(s.advanceTaken) || 0), 0);

  const openAdvanceForStaff = (member) => {
    if (!isRegisterOpen) {
      showWarning('Shift Register Closed', 'Please open the shift register to log salary advances.');
      return;
    }
    setAdvanceTarget(member);
    setAdvanceAmount('');
    setAdvanceSalaryInput(member.monthlySalary > 0 ? String(member.monthlySalary) : '');
    setAdvanceDate(todayStr);
    setAdvanceNotes('');
  };

  const handleRecordAdvance = async (e) => {
    e.preventDefault();
    if (!advanceTarget) return;
    const amt = parseFloat(advanceAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      showWarning('Invalid Amount', 'Please enter a salary advance amount greater than ₹0.');
      return;
    }
    const parsedSal = advanceSalaryInput !== '' ? parseFloat(advanceSalaryInput) : undefined;
    if (parsedSal !== undefined && (Number.isNaN(parsedSal) || parsedSal < 0)) {
      showWarning('Invalid Salary', 'Total monthly salary cannot be negative.');
      return;
    }

    setSavingAdvance(true);
    try {
      const res = await api.createSalaryAdvance({
        staffId: advanceTarget.staffId,
        staffName: advanceTarget.name,
        staffRole: advanceTarget.role,
        monthlySalary: parsedSal,
        amount: amt,
        date: advanceDate || todayStr,
        notes: advanceNotes.trim() || undefined
      });
      if (res?.success) {
        showSuccess('Salary Advance Recorded', `₹${amt} advance for ${advanceTarget.name} added to expenses.`);
        setAdvanceTarget(null);
        await fetchSalaryAdvances();
        refreshPropertyData();
      }
    } catch (err) {
      showError('Advance Failed', err.message || 'Could not record salary advance.');
    } finally {
      setSavingAdvance(false);
    }
  };

  const handleSaveInlineSalary = async (member) => {
    const val = parseFloat(salaryEditValue);
    if (Number.isNaN(val) || val < 0) {
      showWarning('Invalid Salary', 'Please enter a valid non-negative salary.');
      return;
    }
    try {
      await api.updateStaffSalary(member.staffId, {
        staffName: member.name,
        staffRole: member.role,
        monthlySalary: val
      });
      showSuccess('Salary Updated', `${member.name}'s total salary set to ${formatCurrency(val)}.`);
      setEditingSalaryId(null);
      await fetchSalaryAdvances();
    } catch (err) {
      showError('Update Failed', err.message || 'Failed to update salary.');
    }
  };

  return (
    <div className="expenses-view">
      <div className="page-header-row">
        <div>
          <h1 className="page-heading">Daily Operational Expenses</h1>
          <p className="page-subheading">Track today&apos;s booking income vs daily cash outflow, operational expenses, and employee salary advances.</p>
        </div>
        <PageHeaderActions>
          <button
            className="btn-main"
            disabled={!isRegisterOpen}
            onClick={() => {
              if (!isRegisterOpen) {
                showWarning('Shift Register Closed', 'Please open the shift register to log expenses.');
                return;
              }
              setEditingExpense(null);
              setIsModalOpen(true);
            }}
            title={isRegisterOpen ? 'Log Expense' : 'Shift Register is Closed (View-Only Mode)'}
            style={{ height: '44px' }}
          >
            <Plus size={17} /> Log Expense
          </button>
        </PageHeaderActions>
      </div>

      <PropertyTabs />

      {/* Executive Metric Cards (Today's Booking Income + Today's Expenses + Total Outflow + Avg) */}
      <div className="metrics-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', marginBottom: '18px' }}>
        <div className="metric-card">
          <div className="metric-card-header">
            <span className="metric-card-label">Today&apos;s Booking Income</span>
            <div className="metric-icon-badge emerald">
              <TrendingUp size={15} />
            </div>
          </div>
          <div className="metric-card-value-row">
            <span className="metric-card-value" style={{ color: '#047857' }}>
              {formatCurrency(todayMetrics.todayGrossIncome)}
            </span>
          </div>
          <div className="metric-card-footer">
            <span className="metric-status-dot emerald" />
            <span>
              {todayMetrics.todayBookingsCount} booking(s) &bull; After comm.: {formatCurrency(todayMetrics.todayAfterCommission)}
            </span>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-card-header">
            <span className="metric-card-label">Spent Today</span>
            <div className="metric-icon-badge rose">
              <Receipt size={15} />
            </div>
          </div>
          <div className="metric-card-value-row">
            <span className="metric-card-value" style={{ color: '#dc2626' }}>
              {formatCurrency(todayMetrics.todayExpenseTotal)}
            </span>
            <span className="metric-tag-sub">{todayMetrics.todayExpenseCount} entries</span>
          </div>
          <div className="metric-card-footer">
            <span className="metric-status-dot rose" />
            <span>{todayMetrics.todayExpenseCount} expense log(s) added today</span>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-card-header">
            <span className="metric-card-label">Total Cash Outflow</span>
            <div className="metric-icon-badge slate">
              <Tag size={15} />
            </div>
          </div>
          <div className="metric-card-value-row">
            <span className="metric-card-value" style={{ color: '#be123c' }}>
              {formatCurrency(totalFilteredOutflow)}
            </span>
            <span className="metric-tag-sub">{filteredExpenses.length} of {expenses.length}</span>
          </div>
          <div className="metric-card-footer">
            <span>Includes {formatCurrency(totalAdvancesAmount)} in salary advances</span>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-card-header">
            <span className="metric-card-label">Average Expense</span>
            <div className="metric-icon-badge amber">
              <Receipt size={15} />
            </div>
          </div>
          <div className="metric-card-value-row">
            <span className="metric-card-value">
              {formatCurrency(filteredExpenses.length > 0 ? Math.round(totalFilteredOutflow / filteredExpenses.length) : 0)}
            </span>
          </div>
          <div className="metric-card-footer">
            <span className="metric-status-dot amber" />
            <span>Mean outflow per voucher</span>
          </div>
        </div>
      </div>

      {/* DEDICATED EMPLOYEE SALARY ADVANCES CARD */}
      <div className="card-container" style={{ padding: '20px', marginBottom: '18px', border: '1px solid #c7d2fe', background: '#fafbff' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <h2 style={{ fontSize: '16px', fontWeight: 800, color: '#1e1b4b', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Wallet size={18} color="#4f46e5" /> Employee Salary Advances
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
              Record advance payments before salary settlement for Admin, Manager, Front Desk &amp; House Keeping staff. Every advance is automatically added to daily expenses.
            </p>
          </div>
          <span style={{ fontSize: '12px', fontWeight: 800, padding: '5px 12px', borderRadius: '999px', background: '#eef2ff', color: '#4338ca', border: '1px solid #c7d2fe' }}>
            Total Advances: {formatCurrency(totalAdvancesAmount)}
          </span>
        </div>

        {/* Record Advance Inline Form */}
        {advanceTarget && (
          <form
            onSubmit={handleRecordAdvance}
            style={{
              background: '#ffffff',
              border: '1.5px solid #4f46e5',
              borderRadius: '12px',
              padding: '14px',
              marginBottom: '14px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: '10px',
              alignItems: 'end'
            }}
          >
            <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '13px', color: '#312e81' }}>
                Log Salary Advance for {advanceTarget.name} ({advanceTarget.role})
              </strong>
              <button type="button" className="icon-btn" onClick={() => setAdvanceTarget(null)}>
                <X size={15} />
              </button>
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label" style={{ fontSize: '11px' }}>Advance Date *</label>
              <input
                type="date"
                className="form-input"
                value={advanceDate}
                onChange={(e) => setAdvanceDate(e.target.value)}
                required
                style={{ padding: '7px 10px', fontSize: '12px' }}
              />
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label" style={{ fontSize: '11px' }}>Total Monthly Salary (₹)</label>
              <input
                type="number"
                min="0"
                step="1"
                className="form-input mono"
                placeholder="e.g. 10000"
                value={advanceSalaryInput}
                onChange={(e) => setAdvanceSalaryInput(e.target.value)}
                style={{ padding: '7px 10px', fontSize: '12px' }}
              />
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label" style={{ fontSize: '11px' }}>Advance Amount (₹) *</label>
              <input
                type="number"
                min="1"
                step="0.01"
                className="form-input mono"
                placeholder="e.g. 500"
                value={advanceAmount}
                onChange={(e) => setAdvanceAmount(e.target.value)}
                required
                style={{ padding: '7px 10px', fontSize: '12px' }}
              />
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label" style={{ fontSize: '11px' }}>Notes (Optional)</label>
              <input
                type="text"
                className="form-input"
                placeholder="e.g. Advance before salary day"
                value={advanceNotes}
                onChange={(e) => setAdvanceNotes(e.target.value)}
                style={{ padding: '7px 10px', fontSize: '12px' }}
              />
            </div>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button type="button" className="btn-sub" onClick={() => setAdvanceTarget(null)} style={{ padding: '7px 12px', fontSize: '12px' }}>
                Cancel
              </button>
              <button type="submit" className="btn-main" disabled={savingAdvance} style={{ padding: '7px 14px', fontSize: '12px', background: '#4338ca', borderColor: '#4338ca', color: '#ffffff', fontWeight: 700 }}>
                {savingAdvance ? 'Saving...' : 'Record Advance'}
              </button>
            </div>
          </form>
        )}

        {loadingAdvances && salaryData.staff.length === 0 ? (
          <div style={{ padding: '16px', textAlign: 'center', fontSize: '13px', color: 'var(--text-muted)' }}>
            Loading staff salary records...
          </div>
        ) : salaryData.staff.length === 0 ? (
          <div style={{ padding: '16px', textAlign: 'center', fontSize: '12.5px', color: 'var(--text-muted)', background: '#ffffff', borderRadius: '8px', border: '1px dashed #cbd5e1' }}>
            <Users size={22} color="#94a3b8" style={{ marginBottom: '4px' }} />
            <div>No eligible staff found for this property yet. Add employees via &quot;Add Employees&quot; in the sidebar to track salary advances.</div>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '10px' }}>
            {salaryData.staff.map((member) => {
              const isEditingSal = editingSalaryId === member.staffId;
              return (
                <div
                  key={member.staffId}
                  style={{
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '13.5px', color: 'var(--text-main)' }}>{member.name}</div>
                      <span style={{ fontSize: '10px', fontWeight: 800, padding: '1px 6px', borderRadius: '4px', background: '#eef2ff', color: '#4338ca' }}>
                        {member.role}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn-main"
                      disabled={!isRegisterOpen}
                      onClick={() => openAdvanceForStaff(member)}
                      style={{
                        padding: '6px 12px',
                        fontSize: '11.5px',
                        background: '#4338ca',
                        borderColor: '#4338ca',
                        color: '#ffffff',
                        fontWeight: 700,
                        whiteSpace: 'nowrap'
                      }}
                    >
                      + Give Advance
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px', background: '#f8fafc', padding: '8px', borderRadius: '8px', fontSize: '11px' }}>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Total Salary</div>
                      {isEditingSal ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '3px', marginTop: '2px' }}>
                          <input
                            type="number"
                            min="0"
                            value={salaryEditValue}
                            onChange={(e) => setSalaryEditValue(e.target.value)}
                            style={{ width: '68px', padding: '2px 4px', fontSize: '11px', border: '1px solid #cbd5e1', borderRadius: '4px' }}
                          />
                          <button type="button" className="icon-btn" onClick={() => handleSaveInlineSalary(member)} style={{ padding: '2px', color: '#047857' }}>
                            <Check size={12} />
                          </button>
                        </div>
                      ) : (
                        <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                          <span>{member.monthlySalary > 0 ? formatCurrency(member.monthlySalary) : 'Not set'}</span>
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => { setEditingSalaryId(member.staffId); setSalaryEditValue(String(member.monthlySalary || '')); }}
                            title="Set total monthly salary"
                            style={{ padding: '1px', color: '#64748b' }}
                          >
                            <Edit2 size={10} />
                          </button>
                        </div>
                      )}
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Advance Paid</div>
                      <div style={{ fontWeight: 800, color: '#be123c', marginTop: '2px' }}>
                        {formatCurrency(member.advanceTaken)}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Balance Due</div>
                      <div style={{ fontWeight: 800, color: '#047857', marginTop: '2px' }}>
                        {member.monthlySalary > 0 ? formatCurrency(member.remainingSalary) : '—'}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div style={{ marginBottom: '16px' }}>
        <PaymentBreakdownBar items={computeMonthBreakdown(bookings)} />
      </div>

      <div className="toolbar-row">
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="search-box">
            <Search size={16} color="var(--text-muted)" />
            <input
              type="text"
              placeholder="Search description or category..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <select
            className="form-select"
            style={{ width: 'auto', padding: '10px 16px' }}
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
          >
            <option value="All">All Categories</option>
            <option value="Supplies">Supplies</option>
            <option value="Repairs">Repairs</option>
            <option value="Staff">Staff</option>
            <option value="Salary Advance">Salary Advance</option>
            <option value="Utilities">Utilities</option>
            <option value="Marketing">Marketing</option>
            <option value="Miscellaneous">Miscellaneous</option>
          </select>
        </div>

        <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
          Total Outflow: <strong style={{ color: '#be123c', fontFamily: 'var(--font-mono)' }}>{formatCurrency(totalFilteredOutflow)}</strong>
        </div>
      </div>

      <div className="card-container">
        {expenses.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '48px 24px' }}>
            <Receipt size={44} color="#94a3b8" style={{ marginBottom: '12px' }} />
            <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-main)' }}>No Expense Logs Recorded</h3>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '4px', marginBottom: '20px' }}>
              No cash outflow entries exist yet. Click &quot;+ Log First Expense&quot; to add a record.
            </p>
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
              <button
                className="btn-main"
                disabled={!isRegisterOpen}
                onClick={() => {
                  if (!isRegisterOpen) {
                    showWarning('Shift Register Closed', 'Please open the shift register to log expenses.');
                    return;
                  }
                  setEditingExpense(null);
                  setIsModalOpen(true);
                }}
                title={isRegisterOpen ? 'Log First Expense' : 'Shift Register is Closed (View-Only Mode)'}
              >
                <Plus size={16} /> Log First Expense
              </button>
            </div>
          </div>
        ) : (
          <table className="modern-table">
            <thead>
              <tr>
                <th>DATE</th>
                <th>CATEGORY</th>
                <th>DESCRIPTION</th>
                <th style={{ textAlign: 'right' }}>AMOUNT</th>
                <th style={{ textAlign: 'right' }}>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan="5" className="empty-row">
                    No expense records found matching &quot;{searchTerm}&quot;.
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((exp) => {
                  const styleBadge = getCategoryBadge(exp.category);
                  return (
                    <tr key={exp.id}>
                      <td style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{formatDate(exp.date)}</td>
                      <td>
                        <span style={{
                          fontSize: '11px',
                          padding: '4px 10px',
                          borderRadius: '6px',
                          backgroundColor: styleBadge.bg,
                          color: styleBadge.color,
                          border: `1px solid ${styleBadge.border}`,
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px'
                        }}>
                          <Tag size={11} />
                          {exp.category}
                        </span>
                      </td>
                      <td style={{ color: 'var(--text-main)', fontWeight: 600 }}>{exp.description}</td>
                      <td className="mono" style={{ textAlign: 'right', fontWeight: 800, color: '#be123c', fontSize: '15px' }}>
                        {formatCurrency(exp.amount)}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '6px', justifyContent: 'flex-end' }}>
                          <button
                            className="icon-btn"
                            style={{ color: '#0284c7' }}
                            disabled={!isRegisterOpen}
                            onClick={() => {
                              if (!isRegisterOpen) {
                                showWarning('Shift Register Closed', 'Please open the shift register to edit expense records.');
                                return;
                              }
                              setEditingExpense(exp);
                            }}
                            title={isRegisterOpen ? 'Edit Expense Record' : 'Shift Register is Closed (View-Only Mode)'}
                          >
                            <Edit2 size={15} />
                          </button>
                          <button
                            className="icon-btn"
                            style={{ color: '#be123c' }}
                            disabled={!isRegisterOpen}
                            onClick={async () => {
                              if (!isRegisterOpen) {
                                showWarning('Shift Register Closed', 'Please open the shift register to delete expense records.');
                                return;
                              }
                              if (confirmDouble(
                                `Are you sure you want to delete expense record "${exp.description}"?`,
                                `PERMANENT DELETION CONFIRMATION: Are you double sure you want to delete expense "${exp.description}" (₹${exp.amount})? This cannot be undone.`
                              )) {
                                const res = await deleteExpense(exp.id);
                                if (res?.success) {
                                  showSuccess('Expense Deleted', `"${exp.description}" removed.`);
                                } else {
                                  showError('Delete Failed', res?.message || 'Could not delete expense.');
                                }
                              }
                            }}
                            title={isRegisterOpen ? 'Delete Expense Record' : 'Shift Register is Closed (View-Only Mode)'}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}
      </div>

      {(isModalOpen || editingExpense) && (
        <ExpenseModal
          isOpen={isModalOpen || Boolean(editingExpense)}
          initialData={editingExpense}
          onClose={() => {
            setIsModalOpen(false);
            setEditingExpense(null);
          }}
        />
      )}
    </div>
  );
};
