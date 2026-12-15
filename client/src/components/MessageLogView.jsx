import { BellRing, ExternalLink, MessageSquare, RefreshCw, Smartphone } from 'lucide-react';
import { formatDateTime } from '../api.js';

const TRIGGER_LABELS = {
  limit_reached: 'Limit Reached (Daily Auto)',
  limit_exceeded: 'Limit Exceeded (Daily Auto)',
  purchase_receipt: 'Item Purchase Alert (Auto)',
  manual_reminder: '1-Click Reminder',
  test: 'Test Alert',
};

const CHANNEL_LABELS = {
  whatsapp_simulated: 'WhatsApp (Simulated)',
  whatsapp_twilio: 'WhatsApp (Twilio)',
  whatsapp_meta: 'WhatsApp (Meta)',
  sms_simulated: 'SMS (Simulated)',
  sms_twilio: 'SMS (Twilio)',
  sms_fast2sms: 'SMS (Fast2SMS)',
  simulated: 'WhatsApp (Simulated)',
};

const STATUS_BADGE = {
  sent: 'badge-ok',
  simulated: 'badge-amber',
  failed: 'badge-danger',
};

export function MessageLogView({
  messages,
  loading,
  onRefresh,
  onRunDailyAlerts,
  runningDaily,
  settings,
}) {
  const isSimulatedMode =
    (!settings?.messaging_provider || settings.messaging_provider === 'simulated') &&
    (!settings?.sms_provider || settings.sms_provider === 'simulated');
  const maxDaily = settings?.daily_alert_limit || 1;

  return (
    <section className="panel">
      <div className="toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <MessageSquare size={18} />
          <strong>Auto-Message &amp; WhatsApp / SMS Log</strong>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={onRunDailyAlerts}
            disabled={runningDaily}
          >
            <BellRing size={14} />
            {runningDaily
              ? 'Sending...'
              : maxDaily === 1
                ? 'Send Daily Limit Alerts Now (Once/Day)'
                : `Send Daily Limit Alerts Now (Up to ${maxDaily}/Day)`}
          </button>
          <button type="button" className="btn btn-sm btn-outline" onClick={onRefresh}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {isSimulatedMode && (
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
          <div className="alert-banner warning" style={{ margin: 0 }}>
            <div>
              <strong>Simulated Mode Active:</strong> Auto-messages are logged below (they do not
              deliver to real phones until you add an API key such as{' '}
              <code>FAST2SMS_API_KEY</code>, Twilio, or Meta WhatsApp in <code>.env</code> and
              select it in <strong>Settings</strong>). Meanwhile, use{' '}
              <strong>Open WhatsApp</strong> / <strong>Open SMS</strong> below to send in 1 click.
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="empty-state">Loading message log...</div>
      ) : messages.length === 0 ? (
        <div className="empty-state">
          No messages logged yet. When a customer reaches their credit limit, an automatic
          WhatsApp + SMS alert (up to {maxDaily} times/day) appears here.
        </div>
      ) : (
        <div>
          {messages.map((msg) => {
            const isSmsChannel = String(msg.channel || '').startsWith('sms');
            return (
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
                    <span className="field-hint tabular">To: {msg.phone}</span>
                    {msg.from_phone && (
                      <span className="field-hint tabular">From: {msg.from_phone}</span>
                    )}
                    <span className="badge badge-muted">
                      {CHANNEL_LABELS[msg.channel] || msg.channel}
                    </span>
                    <span className="badge badge-muted">
                      {TRIGGER_LABELS[msg.trigger_type] || msg.trigger_type}
                    </span>
                    <span className={`badge ${STATUS_BADGE[msg.status] || 'badge-muted'}`}>
                      {msg.status === 'simulated' ? 'Simulated (Ready)' : msg.status}
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                    <span className="field-hint">{formatDateTime(msg.created_at)}</span>
                    {!isSmsChannel && msg.whatsapp_link && (
                      <a
                        className="btn btn-sm btn-whatsapp"
                        href={msg.whatsapp_link}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink size={13} /> Open WhatsApp
                      </a>
                    )}
                    {msg.sms_link && (
                      <a className="btn btn-sm btn-outline" href={msg.sms_link}>
                        <Smartphone size={13} /> Open SMS
                      </a>
                    )}
                  </div>
                </div>

                <div className="msg-quote">{msg.message_text}</div>

                {msg.error_message && (
                  <div className="alert-banner danger" style={{ padding: '8px 12px' }}>
                    Provider error: {msg.error_message}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
