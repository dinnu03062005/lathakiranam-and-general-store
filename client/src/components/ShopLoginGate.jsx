import { useState } from 'react';
import { BookOpen, Download, Lock, ShieldCheck } from 'lucide-react';
import { api } from '../api.js';

export function ShopLoginGate({ authStatus, onAuthenticated, canInstall, onInstallApp }) {
  const isSetup = !authStatus.pinConfigured;
  const [shopName, setShopName] = useState(authStatus.shopName || '');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    if (isSetup && pin !== confirmPin) {
      setError('PINs do not match. Please enter the same PIN twice.');
      return;
    }

    setSubmitting(true);
    try {
      const result = isSetup
        ? await api.setupPin({ pin, shop_name: shopName.trim() })
        : await api.loginPin(pin);
      onAuthenticated(result);
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="login-brand">
          <div className="brand-icon" style={{ background: 'var(--primary)', color: '#fff' }}>
            <BookOpen size={22} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.25rem' }}>
              {authStatus.shopName || 'GramKhata Credit Ledger'}
            </h1>
            <p className="field-hint" style={{ margin: 0 }}>
              Village Shop Digital Credit Book &amp; Auto-Alerts
            </p>
          </div>
        </div>

        <div className="alert-banner success" style={{ fontSize: '0.84rem' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Private Shop Protection:</strong> Customer names, phone numbers, and
              day-by-day credit records are locked with your Shopkeeper PIN.
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ margin: '4px 0 0', fontSize: '1.02rem' }}>
            {isSetup ? 'Set Your Shopkeeper PIN (First-Time Setup)' : 'Enter Shopkeeper PIN'}
          </h2>

          {error && <div className="alert-banner danger">{error}</div>}

          {isSetup && (
            <div className="field">
              <label className="field-label" htmlFor="setup-shop-name">
                Shop Name
              </label>
              <input
                id="setup-shop-name"
                className="input"
                placeholder="e.g., Sri Sai Kirana & General Store"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
              />
            </div>
          )}

          <div className="field">
            <label className="field-label" htmlFor="shop-pin">
              {isSetup ? 'Create PIN (4–20 digits/characters) *' : 'Shopkeeper PIN *'}
            </label>
            <input
              id="shop-pin"
              type="password"
              inputMode="numeric"
              minLength={4}
              maxLength={20}
              required
              autoFocus
              className="input"
              placeholder="Enter PIN (e.g., 1234)"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </div>

          {isSetup && (
            <div className="field">
              <label className="field-label" htmlFor="shop-pin-confirm">
                Confirm PIN *
              </label>
              <input
                id="shop-pin-confirm"
                type="password"
                inputMode="numeric"
                minLength={4}
                maxLength={20}
                required
                className="input"
                placeholder="Re-enter PIN"
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
              />
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={submitting}>
            <Lock size={15} />
            {submitting
              ? 'Please wait...'
              : isSetup
                ? 'Save PIN & Open Shop Ledger'
                : 'Unlock Shop Ledger'}
          </button>

          {canInstall && (
            <button type="button" className="btn btn-outline" onClick={onInstallApp}>
              <Download size={15} /> Install Mobile App on This Phone
            </button>
          )}
        </form>

        <p className="field-hint" style={{ margin: 0, textAlign: 'center' }}>
          Telugu &amp; English WhatsApp Alerts · Day-by-Day Itemized Register
        </p>
      </div>
    </div>
  );
}
