import React, { useState } from 'react';
import { useHotel } from '../context/HotelContext';
import { formatCurrency, confirmDouble } from '../utils/formatters';
import { computeMonthBreakdown } from '../utils/paymentBreakdown';
import { PaymentBreakdownBar } from './PaymentBreakdownBar';
import { BillModal } from './BillModal';
import { BillInvoiceModal } from './BillInvoiceModal';
import { Plus, Search, Trash2, Eye, FileText, Edit2 } from 'lucide-react';
import { PageHeaderActions } from './PageHeaderActions';
import { PropertyTabs } from './PropertyTabs';
import { showWarning, showSuccess, showError } from '../utils/toast';

export const Bills = () => {
  const { bills = [], deleteBill, isRegisterOpen, currentUser, bookings } = useHotel();
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBill, setEditingBill] = useState(null);
  const [viewingInvoiceBill, setViewingInvoiceBill] = useState(null);

  const safeBillsList = Array.isArray(bills) ? bills : [];

  const filteredBills = safeBillsList.filter((b) => {
    if (!b) return false;
    const term = (searchTerm || '').toLowerCase();
    const bId = (b.id || '').toString().toLowerCase();
    const bNumber = (b.billNumber || '').toString().toLowerCase();
    const bGuest = (b.guestName || '').toString().toLowerCase();
    const bBookingId = (b.bookingId || '').toString().toLowerCase();
    const bRoom = (b.roomNo || '').toString().toLowerCase();
    return (
      bId.includes(term) ||
      bNumber.includes(term) ||
      bGuest.includes(term) ||
      bBookingId.includes(term) ||
      bRoom.includes(term)
    );
  });

  const handleDeleteBill = async (b) => {
    if (!b || !b.id) return;
    if (!isRegisterOpen) {
      showWarning('Shift Register Closed', 'Please open the shift register to delete room bills.');
      return;
    }
    const label = b.billNumber || b.id;
    if (confirmDouble(
      `Are you sure you want to delete bill statement ${label} for ${b.guestName || 'Guest'}?`,
      `PERMANENT DELETION CONFIRMATION: Are you double sure you want to delete bill ${label}? This action cannot be undone.`
    )) {
      const res = await deleteBill(b.id);
      if (res?.success) {
        showSuccess('Bill Deleted', `Bill statement ${label} has been deleted.`);
      } else {
        showError('Delete Failed', res?.message || 'Could not delete bill.');
      }
    }
  };

  const totalBilledVolume = safeBillsList.reduce((acc, curr) => acc + (parseFloat(curr.total) || 0), 0);
  const avgBillAmount = safeBillsList.length > 0 ? Math.round(totalBilledVolume / safeBillsList.length) : 0;

  return (
    <div className="bills-view">
      <div className="page-header-row">
        <div>
          <h1 className="page-heading">Room Bills & Add-ons</h1>
          <p className="page-subheading">
            Itemized room billing statements — stay charges, extra amenities, and exportable guest receipts.
          </p>
        </div>
        <PageHeaderActions>
          <button
            className="btn-main"
            disabled={!isRegisterOpen}
            onClick={() => {
              if (!isRegisterOpen) {
                showWarning('Shift Register Closed', 'Please open the shift register to create new bills.');
                return;
              }
              setEditingBill(null);
              setIsModalOpen(true);
            }}
            title={isRegisterOpen ? 'New Bill Statement' : 'Shift Register is Closed (View-Only Mode)'}
            style={{ height: '44px' }}
          >
            <Plus size={17} /> New Bill Statement
          </button>
        </PageHeaderActions>
      </div>

      <PropertyTabs />

      {/* Executive Metric Cards */}
      <div className="metrics-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: '18px' }}>
        <div className="metric-card">
          <div className="metric-card-header">
            <span className="metric-card-label">Total Invoices Issued</span>
            <div className="metric-icon-badge blue">
              <FileText size={15} />
            </div>
          </div>
          <div className="metric-card-value-row">
            <span className="metric-card-value">{safeBillsList.length}</span>
            <span className="metric-tag-sub">Statements</span>
          </div>
          <div className="metric-card-footer">
            <span className="metric-status-dot blue" />
            <span>Official room folio receipts</span>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-card-header">
            <span className="metric-card-label">Total Billed Volume</span>
            <div className="metric-icon-badge emerald">
              <FileText size={15} />
            </div>
          </div>
          <div className="metric-card-value-row">
            <span className="metric-card-value" style={{ color: '#047857' }}>
              {formatCurrency(totalBilledVolume)}
            </span>
          </div>
          <div className="metric-card-footer">
            <span className="metric-status-dot emerald" />
            <span>Cumulative room revenue billed</span>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-card-header">
            <span className="metric-card-label">Average Folio Size</span>
            <div className="metric-icon-badge teal">
              <FileText size={15} />
            </div>
          </div>
          <div className="metric-card-value-row">
            <span className="metric-card-value">{formatCurrency(avgBillAmount)}</span>
          </div>
          <div className="metric-card-footer">
            <span className="metric-status-dot teal" />
            <span>Average checkout billing total</span>
          </div>
        </div>
      </div>

      <div style={{ marginBottom: '16px' }}>
        <PaymentBreakdownBar items={computeMonthBreakdown(bookings)} />
      </div>

      <div className="toolbar-row">

        <div className="search-box">
          <Search size={16} color="var(--text-muted)" />
          <input
            type="text"
            placeholder="Search by bill #, guest name, room, or stay ID..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
          Showing <strong style={{ color: '#d97706' }}>{filteredBills.length}</strong> of {safeBillsList.length} bills
        </span>
      </div>

      <div className="card-container">
        {safeBillsList.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '48px 24px' }}>
            <FileText size={44} color="#94a3b8" style={{ marginBottom: '12px' }} />
            <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-main)' }}>No Room Bills Issued Yet</h3>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '4px', marginBottom: '20px' }}>
              Click "+ Issue First Bill" to create an itemized room billing statement.
            </p>
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
              <button
                className="btn-main"
                disabled={!isRegisterOpen}
                onClick={() => {
                  if (!isRegisterOpen) {
                    showWarning('Shift Register Closed', 'Please open the shift register to issue bills.');
                    return;
                  }
                  setEditingBill(null);
                  setIsModalOpen(true);
                }}
                title={isRegisterOpen ? 'Issue First Bill' : 'Shift Register is Closed (View-Only Mode)'}
              >
                <Plus size={16} /> Issue First Bill
              </button>
            </div>
          </div>
        ) : (
          <table className="modern-table">
            <thead>
              <tr>
                <th>BILL NO.</th>
                <th>GUEST / STAY RECORD</th>
                <th>ROOM CHARGE</th>
                <th>ADD-ONS</th>
                <th>TOTAL BILL</th>
                <th style={{ textAlign: 'center' }}>RECEIPT</th>
                <th style={{ textAlign: 'right' }}>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {filteredBills.length === 0 ? (
                <tr>
                  <td colSpan="7" className="empty-row">
                    No bill statements match search query "{searchTerm}".
                  </td>
                </tr>
              ) : (
                filteredBills.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <span className="tag-badge" style={{ fontWeight: 800 }}>{b.billNumber || b.id}</span>
                      {b.folioType && (
                        <div style={{ fontSize: '10.5px', color: b.folioType.includes('Folio B') ? '#0284c7' : '#059669', fontWeight: 700, marginTop: '3px' }}>
                          {b.folioType.includes('Folio B') ? 'Folio B (Incidentals)' : 'Folio A (Master)'}
                        </div>
                      )}
                      <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600, marginTop: '2px' }}>
                        {b.propertyName || currentUser?.firmName || 'Cardelia Hotel'}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>{b.guestName || 'Walk-in Guest'}</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                        {b.bookingId ? `Stay ID: ${b.bookingId} (Room ${b.roomNo || 'N/A'})` : 'Standalone Bill'}
                      </div>
                    </td>
                    <td className="mono" style={{ color: 'var(--text-secondary)' }}>{formatCurrency(b.roomCharge)}</td>
                    <td>
                      {b.addOns && b.addOns.length > 0 ? (
                        <span style={{ fontSize: '12px', color: '#047857', fontWeight: 700 }}>
                          {b.addOns.length} add-on(s) ({b.addOns.map((a) => a.name || 'Service').join(', ')})
                        </span>
                      ) : (
                        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>None</span>
                      )}
                    </td>
                    <td className="mono" style={{ fontWeight: 800, color: '#d97706', fontSize: '15px' }}>
                      {formatCurrency(b.total)}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <button
                        className="btn-sub"
                        style={{ padding: '6px 12px', fontSize: '12px', gap: '6px' }}
                        onClick={() => setViewingInvoiceBill(b)}
                        title="Preview bill & export receipt"
                      >
                        <Eye size={14} color="#d97706" /> Preview
                      </button>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                        <button
                          className="icon-btn"
                          style={{ color: '#0284c7' }}
                          disabled={!isRegisterOpen}
                          onClick={() => {
                            if (!isRegisterOpen) {
                              showWarning('Shift Register Closed', 'Please open the shift register to edit bills.');
                              return;
                            }
                            setEditingBill(b);
                          }}
                          title={isRegisterOpen ? "Edit Bill Statement" : "Shift Register is Closed (View-Only Mode)"}
                        >
                          <Edit2 size={15} />
                        </button>
                        <button
                          className="icon-btn"
                          style={{ color: '#be123c' }}
                          disabled={!isRegisterOpen}
                          onClick={() => handleDeleteBill(b)}
                          title={isRegisterOpen ? "Delete Bill" : "Shift Register is Closed (View-Only Mode)"}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>

      {(isModalOpen || editingBill) && (
        <BillModal
          isOpen={isModalOpen || Boolean(editingBill)}
          initialData={editingBill}
          onClose={() => {
            setIsModalOpen(false);
            setEditingBill(null);
          }}
          onCreated={(newBill) => {
            setViewingInvoiceBill(newBill);
            setEditingBill(null);
          }}
        />
      )}

      {viewingInvoiceBill && (
        <BillInvoiceModal
          bill={viewingInvoiceBill}
          onClose={() => setViewingInvoiceBill(null)}
          onEditBill={(b) => {
            setViewingInvoiceBill(null);
            setEditingBill(b);
          }}
        />
      )}
    </div>
  );
};

