import { useEffect, useState } from 'react';
import {
  Edit3,
  ExternalLink,
  MessageCircle,
  MinusCircle,
  PlusCircle,
  Trash2,
  X,
} from 'lucide-react';
import { api, formatDateTime, formatDayLabel, formatINR } from '../api.js';

function groupByDate(transactions) {
  const groups = [];
  const byDate = new Map();
  for (const tx of transactions) {
    const key = tx.entry_date || (tx.created_at || '').slice(0, 10) || 'Other';
    if (!byDate.has(key)) {
      const group = { date: key, rows: [] };
      byDate.set(key, group);
      groups.push(group);
    }
    byDate.get(key).rows.push(tx);
  }
  return groups;
}

export function CustomerDetailModal({
  customerId,
  onClose,
  onEdit,
  onDelete,
  onQuickTransaction,
  onSendReminder,
  refreshKey,
}) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getCustomerDetail(customerId)
      .then((data) => {
        if (active) {
          setDetail(data);
          setError('');
        }
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load customer ledger.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [customerId, refreshKey]);

  async function handleDelete() {
    if (!detail?.customer) return;
    const confirmed = window.confirm(
      `Delete ${detail.customer.name} and all their ledger history? This cannot be undone.`
    );
    if (!confirmed) return;
    await onDelete(detail.customer.id);
    onClose();
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal modal-lg">
        <div className="modal-header">
          <div>
            <h2 className="modal-title">
              {detail?.customer ? `${detail.customer.name} — Credit Khata` : 'Customer Khata'}
            </h2>
            {detail?.customer && (
              <div className="field-hint tabular">
                {detail.customer.phone}
                {detail.customer.area ? ` · ${detail.customer.area}` : ''}
              </div>
            )}
          </div>
          <button type="button" className="btn btn-sm btn-outline" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {loading ? (
            <div className="empty-state">Loading customer history...</div>
          ) : error ? (
            <div className="alert-banner danger">{error}</div>
          ) : (
            <>
              <div className="summary-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                <div className="summary-card">
                  <span className="summary-label">Current Due</span>
                  <span className="summary-value tabular">
                    {formatINR(detail.customer.current_balance)}
                  </span>
                </div>
                <div className="summary-card">
                  <span className="summary-label">Credit Limit</span>
                  <span className="summary-value tabular">
                    {formatINR(detail.customer.credit_limit)}
                  </span>
                </div>
                <div className="summary-card">
                  <span className="summary-label">Available Credit</span>
                  <span className="summary-value tabular">
                    {formatINR(detail.customer.remaining_credit)}
                  </span>
                </div>
              </div>

              <div className="row-actions" style={{ justifyContent: 'space-between' }}>
                <div className="row-actions" style={{ justifyContent: 'flex-start' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-credit"
                    onClick={() => onQuickTransaction(detail.customer, 'credit')}
                  >
                    <PlusCircle size={14} /> Give Credit
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-payment"
                    disabled={detail.customer.current_balance <= 0}
                    onClick={() => onQuickTransaction(detail.customer, 'payment')}
                  >
                    <MinusCircle size={14} /> Receive Payment
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-whatsapp"
                    onClick={() => onSendReminder(detail.customer)}
                  >
                    <MessageCircle size={14} />{' '}
                    {detail.customer.has_whatsapp ? 'Send WhatsApp + SMS' : 'Send SMS Now'}
                  </button>
                  {detail.customer.whatsapp_link && (
                    <a
                      className="btn btn-sm btn-outline"
                      href={detail.customer.whatsapp_link}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink size={14} /> WhatsApp
                    </a>
                  )}
                  <a
                    className="btn btn-sm btn-outline"
                    href={detail.customer.sms_link}
                  >
                    <ExternalLink size={14} /> SMS App
                  </a>
                </div>

                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => onEdit(detail.customer)}
                  >
                    <Edit3 size={14} /> Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    style={{ color: 'var(--danger)' }}
                    onClick={handleDelete}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                </div>
              </div>

              {detail.customer.notes && (
                <div className="field-hint">
                  <strong>Notes:</strong> {detail.customer.notes}
                </div>
              )}

              <div>
                <h3 style={{ margin: '6px 0 10px', fontSize: '0.96rem' }}>
                  Day-by-Day Transactions ({detail.transactions.length})
                </h3>
                {detail.transactions.length === 0 ? (
                  <div className="field-hint">No transactions recorded yet.</div>
                ) : (
                  <div className="tx-list">
                    {groupByDate(detail.transactions).map((group) => (
                      <div key={group.date} className="tx-day-group">
                        <div className="tx-day-header">
                          <span>{formatDayLabel(group.date)}</span>
                          <span className="field-hint">{group.rows.length} entries</span>
                        </div>
                        {group.rows.map((tx) => (
                          <div key={tx.id} className="tx-item">
                            <div style={{ flex: 1 }}>
                              <div style={{ fontWeight: 600 }}>
                                {tx.type === 'credit'
                                  ? 'Credit Given (Udhaar)'
                                  : 'Payment Received'}
                                {tx.description && (!tx.items || tx.items.length === 0)
                                  ? ` — ${tx.description}`
                                  : ''}
                              </div>
                              {tx.items && tx.items.length > 0 && (
                                <div className="item-chips">
                                  {tx.items.map((item, idx) => (
                                    <span key={idx} className="item-chip tabular">
                                      {item.name}
                                      {item.qty ? ` (${item.qty})` : ''} · {formatINR(item.price)}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {tx.description && tx.items && tx.items.length > 0 && (
                                <div className="field-hint" style={{ marginTop: 4 }}>
                                  {tx.description}
                                </div>
                              )}
                              <div className="field-hint" style={{ marginTop: 3 }}>
                                {formatDateTime(tx.created_at)}
                              </div>
                            </div>
                            <div style={{ textAlign: 'right' }} className="tabular">
                              <div
                                style={{
                                  fontWeight: 700,
                                  color:
                                    tx.type === 'credit' ? 'var(--danger)' : 'var(--primary)',
                                }}
                              >
                                {tx.type === 'credit' ? '+' : '-'}
                                {formatINR(tx.amount)}
                              </div>
                              <div className="field-hint">Bal: {formatINR(tx.balance_after)}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 style={{ margin: '8px 0 10px', fontSize: '0.96rem' }}>
                  Auto-Messages &amp; Reminders ({detail.messages.length})
                </h3>
                {detail.messages.length === 0 ? (
                  <div className="field-hint">No alerts sent to this customer yet.</div>
                ) : (
                  <div className="tx-list">
                    {detail.messages.map((msg) => (
                      <div key={msg.id} className="tx-item" style={{ display: 'block' }}>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: 8,
                            marginBottom: 6,
                          }}
                        >
                          <span className="badge badge-amber">{msg.trigger_type}</span>
                          <span className="field-hint">
                            {msg.status} · {formatDateTime(msg.created_at)}
                          </span>
                        </div>
                        <div className="msg-quote">{msg.message_text}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
