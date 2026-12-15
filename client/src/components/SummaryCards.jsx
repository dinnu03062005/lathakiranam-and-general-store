import { AlertTriangle, IndianRupee, MessageSquare, TrendingUp } from 'lucide-react';
import { formatINR } from '../api.js';

export function SummaryCards({ summary }) {
  const totalAvailable = Math.max(
    0,
    (Number(summary.total_limit) || 0) - (Number(summary.total_outstanding) || 0)
  );

  return (
    <section className="summary-grid" aria-label="Shop credit summary">
      <div className="summary-card">
        <div className="summary-label">
          <span>Total Credit Due</span>
          <IndianRupee size={16} />
        </div>
        <div className="summary-value tabular">
          {formatINR(summary.total_outstanding)}
        </div>
        <div className="summary-sub">
          {summary.total_customers} customer{summary.total_customers === 1 ? '' : 's'} ·
          Available: <strong className="tabular">{formatINR(totalAvailable)}</strong>
        </div>
      </div>

      <div className={`summary-card ${summary.over_limit_count > 0 ? 'alert' : ''}`}>
        <div className="summary-label">
          <span>At / Over Limit</span>
          <AlertTriangle size={16} />
        </div>
        <div className="summary-value tabular">{summary.over_limit_count}</div>
        <div className="summary-sub">
          {summary.near_limit_count} more near limit (80%+)
        </div>
      </div>

      <div className="summary-card">
        <div className="summary-label">
          <span>Today&apos;s Activity</span>
          <TrendingUp size={16} />
        </div>
        <div className="summary-value tabular">{formatINR(summary.today_credit)}</div>
        <div className="summary-sub">
          Collected today: <strong className="tabular">{formatINR(summary.today_payment)}</strong>
        </div>
      </div>

      <div className="summary-card">
        <div className="summary-label">
          <span>Auto-Messages Sent</span>
          <MessageSquare size={16} />
        </div>
        <div className="summary-value tabular">{summary.total_messages}</div>
        <div className="summary-sub">Limit alerts &amp; reminders</div>
      </div>
    </section>
  );
}
