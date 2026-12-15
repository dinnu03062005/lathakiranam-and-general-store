import { Calendar, Download, Phone, RefreshCw, Search } from 'lucide-react';
import { api, formatDateTime, formatDayLabel, formatINR } from '../api.js';

export function DailyRecordsView({
  recordsData,
  selectedDate,
  onDateChange,
  search,
  onSearchChange,
  loading,
  onRefresh,
  onOpenCustomer,
}) {
  const summaries = recordsData?.daily_summaries || [];
  const entries = recordsData?.entries || [];
  const totals = recordsData?.totals || {
    credit_total: 0,
    payment_total: 0,
    net_change: 0,
    entry_count: 0,
    unique_customers: 0,
  };
  const today = recordsData?.today || '';

  const exportUrl = api.getRecordsExportUrl({ date: selectedDate, search });

  return (
    <section className="panel">
      <div className="toolbar">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
            <Calendar size={17} />
            Day-by-Day Register
          </span>

          <input
            type="date"
            className="input"
            style={{ width: 'auto', padding: '6px 10px' }}
            value={selectedDate === 'all' ? '' : selectedDate}
            onChange={(e) => onDateChange(e.target.value || 'all')}
            aria-label="Select date"
          />

          <button
            type="button"
            className={`filter-pill ${selectedDate === today ? 'active' : ''}`}
            onClick={() => onDateChange(today)}
            disabled={!today}
          >
            Today
          </button>

          <button
            type="button"
            className={`filter-pill ${selectedDate === 'all' ? 'active' : ''}`}
            onClick={() => onDateChange('all')}
          >
            All Days
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <div className="search-wrap" style={{ minWidth: 220 }}>
            <Search size={15} className="search-icon" />
            <input
              type="search"
              className="input search-input"
              placeholder="Search item, name, or phone..."
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </div>

          <a className="btn btn-sm btn-outline" href={exportUrl}>
            <Download size={14} /> Download CSV
          </a>

          <button type="button" className="btn btn-sm btn-outline" onClick={onRefresh}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {summaries.length > 0 && (
        <div className="day-strip">
          {summaries.slice(0, 14).map((day) => (
            <button
              key={day.entry_date}
              type="button"
              className={`day-chip ${selectedDate === day.entry_date ? 'active' : ''}`}
              onClick={() => onDateChange(day.entry_date)}
            >
              <span className="day-chip-date">
                {day.entry_date === today ? 'Today' : formatDayLabel(day.entry_date)}
              </span>
              <span className="day-chip-nums tabular">
                +{formatINR(day.credit_total)}
                {day.payment_total > 0 ? ` / -${formatINR(day.payment_total)}` : ''}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="day-totals-bar">
        <div>
          <strong>{formatDayLabel(selectedDate)}</strong> · {totals.entry_count} entries across{' '}
          {totals.unique_customers} customer{totals.unique_customers === 1 ? '' : 's'}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }} className="tabular">
          <span>
            Credit Given:{' '}
            <strong style={{ color: 'var(--danger)' }}>{formatINR(totals.credit_total)}</strong>
          </span>
          <span>
            Payments Collected:{' '}
            <strong style={{ color: 'var(--primary)' }}>{formatINR(totals.payment_total)}</strong>
          </span>
        </div>
      </div>

      {loading ? (
        <div className="empty-state">Loading daily records...</div>
      ) : entries.length === 0 ? (
        <div className="empty-state">
          No credit or payment entries recorded for this date.
        </div>
      ) : (
        <div className="records-table-wrap">
          <table className="records-table">
            <thead>
              <tr>
                <th>Date &amp; Time</th>
                <th>Customer &amp; Contact</th>
                <th>What They Bought / Note</th>
                <th>Type</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
                <th style={{ textAlign: 'right' }}>Balance After</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td className="tabular" style={{ whiteSpace: 'nowrap', fontSize: '0.84rem' }}>
                    {formatDateTime(entry.created_at)}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="customer-name"
                      style={{ fontSize: '0.94rem' }}
                      onClick={() => onOpenCustomer(entry.customer_id)}
                    >
                      {entry.customer_name}
                    </button>
                    <div
                      className="field-hint tabular"
                      style={{ display: 'flex', alignItems: 'center', gap: 4 }}
                    >
                      <Phone size={12} /> {entry.customer_phone}
                      {entry.customer_area ? ` · ${entry.customer_area}` : ''}
                    </div>
                  </td>
                  <td>
                    {entry.items && entry.items.length > 0 ? (
                      <div className="item-chips" style={{ marginTop: 0 }}>
                        {entry.items.map((item, idx) => (
                          <span key={idx} className="item-chip tabular">
                            {item.name}
                            {item.qty ? ` (${item.qty})` : ''} · {formatINR(item.price)}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {entry.description && (!entry.items || entry.items.length === 0) ? (
                      <span>{entry.description}</span>
                    ) : entry.description && entry.items && entry.items.length > 0 ? (
                      <div className="field-hint" style={{ marginTop: 4 }}>
                        {entry.description}
                      </div>
                    ) : !entry.items || entry.items.length === 0 ? (
                      <span className="field-hint">—</span>
                    ) : null}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        entry.type === 'credit' ? 'badge-danger' : 'badge-ok'
                      }`}
                    >
                      {entry.type === 'credit' ? 'Credit' : 'Payment'}
                    </span>
                  </td>
                  <td
                    className="tabular"
                    style={{
                      textAlign: 'right',
                      fontWeight: 700,
                      color: entry.type === 'credit' ? 'var(--danger)' : 'var(--primary)',
                    }}
                  >
                    {entry.type === 'credit' ? '+' : '-'}
                    {formatINR(entry.amount)}
                  </td>
                  <td className="tabular" style={{ textAlign: 'right' }}>
                    {formatINR(entry.balance_after)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
