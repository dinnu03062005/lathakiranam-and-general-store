import { useState } from 'react';
import { X } from 'lucide-react';

export function CustomerModal({ initialCustomer, onClose, onSave }) {
  const isEdit = Boolean(initialCustomer);
  const [name, setName] = useState(initialCustomer?.name || '');
  const [phone, setPhone] = useState(initialCustomer?.phone || '');
  const [area, setArea] = useState(initialCustomer?.area || '');
  const [creditLimit, setCreditLimit] = useState(
    initialCustomer?.credit_limit !== undefined ? String(initialCustomer.credit_limit) : '1500'
  );
  const [autoAlert, setAutoAlert] = useState(
    initialCustomer?.auto_alert_enabled !== undefined
      ? Boolean(initialCustomer.auto_alert_enabled)
      : true
  );
  const [hasWhatsApp, setHasWhatsApp] = useState(
    initialCustomer?.has_whatsapp !== undefined ? Boolean(initialCustomer.has_whatsapp) : true
  );
  const [hasSms, setHasSms] = useState(
    initialCustomer?.has_sms !== undefined ? Boolean(initialCustomer.has_sms) : true
  );
  const [notes, setNotes] = useState(initialCustomer?.notes || '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        phone: phone.trim(),
        area: area.trim(),
        credit_limit: Number(creditLimit),
        auto_alert_enabled: autoAlert,
        has_whatsapp: hasWhatsApp,
        has_sms: hasSms,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Could not save customer.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal">
        <div className="modal-header">
          <h2 className="modal-title">
            {isEdit ? `Edit ${initialCustomer.name}` : 'Add New Credit Customer'}
          </h2>
          <button type="button" className="btn btn-sm btn-outline" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {error && <div className="alert-banner danger">{error}</div>}

            <div className="field">
              <label className="field-label" htmlFor="cust-name">
                Customer Name *
              </label>
              <input
                id="cust-name"
                className="input"
                required
                placeholder="e.g., Ramesh Kumar"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="cust-phone">
                  Contact Number *
                </label>
                <input
                  id="cust-phone"
                  className="input"
                  required
                  placeholder="10-digit mobile (e.g., 9876543210)"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <span className="field-hint">10-digit numbers auto-save with +91</span>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="cust-limit">
                  Credit Limit (₹) *
                </label>
                <input
                  id="cust-limit"
                  type="number"
                  min="0"
                  step="1"
                  required
                  className="input"
                  value={creditLimit}
                  onChange={(e) => setCreditLimit(e.target.value)}
                />
                <span className="field-hint">Auto-message fires at or above this limit</span>
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="cust-area">
                Area / Landmark (Optional)
              </label>
              <input
                id="cust-area"
                className="input"
                placeholder="e.g., Near Temple, East Ward"
                value={area}
                onChange={(e) => setArea(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="cust-notes">
                Notes (Optional)
              </label>
              <textarea
                id="cust-notes"
                rows={2}
                className="textarea"
                placeholder="e.g., Pays weekly on Sunday"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={autoAlert}
                onChange={(e) => setAutoAlert(e.target.checked)}
              />
              <span>
                <strong>Enable auto-message (once daily)</strong> when balance reaches or exceeds
                credit limit
              </span>
            </label>

            <div className="form-grid-2">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={hasWhatsApp}
                  onChange={(e) => setHasWhatsApp(e.target.checked)}
                />
                <span>
                  <strong>Has WhatsApp</strong>
                  <div className="field-hint">If unchecked, SMS sends automatically</div>
                </span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={hasSms}
                  onChange={(e) => setHasSms(e.target.checked)}
                />
                <span>
                  <strong>Send SMS too</strong>
                  <div className="field-hint">Both WhatsApp &amp; SMS go in 1 click</div>
                </span>
              </label>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Add Customer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
