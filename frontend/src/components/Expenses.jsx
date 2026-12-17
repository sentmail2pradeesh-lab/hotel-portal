import React, { useState } from 'react';
import { useHotel } from '../context/HotelContext';
import { formatCurrency, formatDate, confirmDouble } from '../utils/formatters';
import { computeMonthBreakdown } from '../utils/paymentBreakdown';
import { PaymentBreakdownBar } from './PaymentBreakdownBar';
import { ExpenseModal } from './ExpenseModal';
import { Plus, Search, Trash2, Receipt, Tag, Edit2 } from 'lucide-react';
import { PageHeaderActions } from './PageHeaderActions';
import { PropertyTabs } from './PropertyTabs';
import { showWarning, showSuccess, showError } from '../utils/toast';

export const Expenses = () => {
  const { expenses, deleteExpense, isRegisterOpen, bookings } = useHotel();
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('All');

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
      case 'Utilities': return { bg: '#fffbeb', color: '#b45309', border: '#fde68a' };
      case 'Marketing': return { bg: '#f5f3ff', color: '#6d28d9', border: '#ddd6fe' };
      default: return { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' };
    }
  };

  const totalFilteredOutflow = filteredExpenses.reduce((acc, curr) => acc + (parseFloat(curr.amount) || 0), 0);

  return (
    <div className="expenses-view">
      <div className="page-header-row">
        <div>
          <h1 className="page-heading">Daily Operational Expenses</h1>
          <p className="page-subheading">Track property cash outflow — room supplies, repairs, staff wages, utilities.</p>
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

      {/* Executive Metric Cards */}
      <div className="metrics-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: '18px' }}>
        <div className="metric-card">
          <div className="metric-card-header">
            <span className="metric-card-label">Total Cash Outflow</span>
            <div className="metric-icon-badge rose">
              <Receipt size={15} />
            </div>
          </div>
          <div className="metric-card-value-row">
            <span className="metric-card-value" style={{ color: '#dc2626' }}>
              {formatCurrency(totalFilteredOutflow)}
            </span>
          </div>
          <div className="metric-card-footer">
            <span className="metric-status-dot rose" />
            <span>Across {filteredExpenses.length} expense log(s)</span>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-card-header">
            <span className="metric-card-label">Logged Entries</span>
            <div className="metric-icon-badge slate">
              <Tag size={15} />
            </div>
          </div>
          <div className="metric-card-value-row">
            <span className="metric-card-value">{filteredExpenses.length}</span>
            <span className="metric-tag-sub">of {expenses.length} total</span>
          </div>
          <div className="metric-card-footer">
            <span>Operational records on file</span>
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
              No cash outflow entries exist yet. Click "+ Log First Expense" to add a record.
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
                    No expense records found matching "{searchTerm}".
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
                            title={isRegisterOpen ? "Delete Expense Record" : "Shift Register is Closed (View-Only Mode)"}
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
