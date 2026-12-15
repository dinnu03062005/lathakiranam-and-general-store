import { ExternalLink, MessageSquare, RefreshCw } from 'lucide-react';
import { formatDateTime } from '../api.js';

const TRIGGER_LABELS = {
  limit_reached: 'Limit Reached (Auto)',
  limit_exceeded: 'Limit Exceeded (Auto)',
  manual_reminder: 'Manual Reminder',
  test: 'Test Alert',
};

const STATUS_BADGE = {
  sent: 'badge-ok',
  simulated: 'badge-amber',
  failed: 'badge-danger',
};

export function MessageLogView({ messages, loading, onRefresh }) {
  return (
    <section className="panel">
      <div className="toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <MessageSquare size={18} />
          <strong>Auto-Message &amp; WhatsApp Alert Log</strong>
        </div>
        <button type="button" className="btn btn-sm btn-outline" onClick={onRefresh}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {loading ? (
        <div className="empty-state">Loading message log...</div>
      ) : messages.length === 0 ? (
        <div className="empty-state">
          No messages logged yet. When a customer reaches or exceeds their credit limit, the
          auto-message appears here.
        </div>
      ) : (
        <div>
          {messages.map((msg) => (
            <div key={msg.id} className="msg-card">
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  gap: 8,
                  alignItems: 'center',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                  <strong>{msg.customer_name}</strong>
                  <span className="field-hint tabular">{msg.phone}</span>
                  <span className="badge badge-muted">
                    {TRIGGER_LABELS[msg.trigger_type] || msg.trigger_type}
                  </span>
                  <span className={`badge ${STATUS_BADGE[msg.status] || 'badge-muted'}`}>
                    {msg.status === 'simulated' ? 'Simulated (Log Only)' : msg.status}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="field-hint">{formatDateTime(msg.created_at)}</span>
                  <a
                    className="btn btn-sm btn-whatsapp"
                    href={msg.whatsapp_link}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={13} /> Send on WhatsApp
                  </a>
                </div>
              </div>

              <div className="msg-quote">{msg.message_text}</div>

              {msg.error_message && (
                <div className="alert-banner danger" style={{ padding: '8px 12px' }}>
                  Provider error: {msg.error_message}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
