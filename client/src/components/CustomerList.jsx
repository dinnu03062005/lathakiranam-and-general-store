import {
  AlertCircle,
  MapPin,
  MessageCircle,
  MinusCircle,
  Phone,
  PlusCircle,
  Search,
} from 'lucide-react';
import { formatINR } from '../api.js';

const STATUS_BADGE = {
  exceeded: { label: 'Over Limit', cls: 'badge-danger' },
  reached: { label: 'Limit Reached', cls: 'badge-danger' },
  near: { label: 'Near Limit', cls: 'badge-amber' },
  ok: { label: 'Within Limit', cls: 'badge-ok' },
  clear: { label: 'No Dues', cls: 'badge-muted' },
};

export function CustomerList({
  customers,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  onOpenDetail,
  onQuickTransaction,
  onSendReminder,
  loading,
}) {
  return (
    <section className="panel">
      <div className="toolbar">
        <div className="search-wrap">
          <Search size={16} className="search-icon" />
          <input
            type="search"
            className="input search-input"
            placeholder="Search name, phone, or area..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label="Search customers"
          />
        </div>

        <div className="filter-pills" role="group" aria-label="Filter customers">
          {[
            { id: 'all', label: 'All' },
            { id: 'over_limit', label: 'At / Over Limit' },
            { id: 'near_limit', label: 'Near Limit' },
            { id: 'clear', label: 'Paid / ₹0' },
          ].map((pill) => (
            <button
              key={pill.id}
              type="button"
              className={`filter-pill ${statusFilter === pill.id ? 'active' : ''}`}
              onClick={() => onStatusFilterChange(pill.id)}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="empty-state">Loading customer ledger...</div>
      ) : customers.length === 0 ? (
        <div className="empty-state">
          No customers match your filter. Add a customer to start tracking credit!
        </div>
      ) : (
        <div className="customer-list">
          {customers.map((customer) => {
            const badge = STATUS_BADGE[customer.limit_status] || STATUS_BADGE.ok;
            const pct = Math.min(100, customer.utilization_pct || 0);
            const progressClass =
              customer.limit_status === 'exceeded' || customer.limit_status === 'reached'
                ? 'progress-over'
                : customer.limit_status === 'near'
                  ? 'progress-near'
                  : 'progress-ok';

            return (
              <div key={customer.id} className="customer-row">
                <div className="customer-main">
                  <div className="customer-name-line">
                    <button
                      type="button"
                      className="customer-name"
                      onClick={() => onOpenDetail(customer.id)}
                    >
                      {customer.name}
                    </button>
                    <span className={`badge ${badge.cls}`}>
                      {(customer.limit_status === 'exceeded' ||
                        customer.limit_status === 'reached') && <AlertCircle size={12} />}
                      {badge.label}
                    </span>
                    {!customer.auto_alert_enabled && (
                      <span className="badge badge-muted">Auto-alert off</span>
                    )}
                    {customer.daily_alerts_today > 0 && (
                      <span className="badge badge-ok tabular">
                        {(customer.daily_alert_limit || 1) === 1
                          ? 'Alerted Today'
                          : `Alerts Today: ${customer.daily_alerts_today}/${customer.daily_alert_limit}`}
                      </span>
                    )}
                    {!customer.has_whatsapp && (
                      <span className="badge badge-muted">SMS Only</span>
                    )}
                  </div>

                  <div className="customer-meta">
                    <span className="meta-item tabular">
                      <Phone size={13} />
                      {customer.phone}
                    </span>
                    {customer.area && (
                      <span className="meta-item">
                        <MapPin size={13} />
                        {customer.area}
                      </span>
                    )}
                  </div>
                </div>

                <div className="credit-meter">
                  <div className="credit-numbers tabular">
                    <span>
                      Due: <strong>{formatINR(customer.current_balance)}</strong>
                    </span>
                    <span className="field-hint">
                      Limit: {formatINR(customer.credit_limit)} ({customer.utilization_pct}%)
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className={`progress-fill ${progressClass}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="field-hint tabular">
                    Available Credit:{' '}
                    <strong
                      style={{
                        color:
                          customer.remaining_credit > 0 ? 'var(--primary)' : 'var(--danger)',
                      }}
                    >
                      {formatINR(customer.remaining_credit)}
                    </strong>
                  </div>
                </div>

                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-credit"
                    onClick={() => onQuickTransaction(customer, 'credit')}
                  >
                    <PlusCircle size={14} />
                    Give Credit
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-payment"
                    disabled={customer.current_balance <= 0}
                    onClick={() => onQuickTransaction(customer, 'payment')}
                  >
                    <MinusCircle size={14} />
                    Payment
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-whatsapp"
                    onClick={() => onSendReminder(customer)}
                    title={
                      customer.has_whatsapp
                        ? 'Send WhatsApp + SMS alert in 1 click'
                        : 'Send SMS alert in 1 click (no WhatsApp)'
                    }
                  >
                    <MessageCircle size={14} />
                    {customer.has_whatsapp && customer.has_sms
                      ? 'Send WA + SMS'
                      : customer.has_whatsapp
                        ? 'Send WhatsApp'
                        : 'Send SMS'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
