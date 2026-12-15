import { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Save } from 'lucide-react';
import { api } from '../api.js';

export function SettingsView({ settingsData, onSave }) {
  const settings = settingsData?.settings;
  const providers = settingsData?.providers || {};
  const templatePresets = settingsData?.templates || {};
  const purchasePresets = settingsData?.purchase_templates || {};

  const [shopName, setShopName] = useState(settings?.shop_name || '');
  const [ownerName, setOwnerName] = useState(settings?.owner_name || '');
  const [ownerPhone, setOwnerPhone] = useState(settings?.owner_phone || '+919000394494');
  const [provider, setProvider] = useState(settings?.messaging_provider || 'simulated');
  const [smsProvider, setSmsProvider] = useState(settings?.sms_provider || 'simulated');
  const [messageLanguage, setMessageLanguage] = useState(
    settings?.message_language || 'bilingual'
  );
  const [alertSubsequent, setAlertSubsequent] = useState(
    Boolean(settings?.alert_on_subsequent_credit)
  );
  const [dailyAutoReminder, setDailyAutoReminder] = useState(
    settings?.daily_auto_reminder !== undefined ? Boolean(settings.daily_auto_reminder) : true
  );
  const [autoSendOnPurchase, setAutoSendOnPurchase] = useState(
    settings?.auto_send_on_purchase !== undefined ? Boolean(settings.auto_send_on_purchase) : true
  );
  const [dailyAlertLimit, setDailyAlertLimit] = useState(
    settings?.daily_alert_limit !== undefined ? String(settings.daily_alert_limit) : '5'
  );
  const [template, setTemplate] = useState(settings?.message_template || '');
  const [purchaseTemplate, setPurchaseTemplate] = useState(settings?.purchase_template || '');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState('');

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [pinMsg, setPinMsg] = useState('');
  const [pinError, setPinError] = useState('');
  const [changingPin, setChangingPin] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setShopName(settings.shop_name || '');
    setOwnerName(settings.owner_name || '');
    setOwnerPhone(settings.owner_phone || '+919000394494');
    setProvider(settings.messaging_provider || 'simulated');
    setSmsProvider(settings.sms_provider || 'simulated');
    setMessageLanguage(settings.message_language || 'bilingual');
    setAlertSubsequent(Boolean(settings.alert_on_subsequent_credit));
    setDailyAutoReminder(
      settings.daily_auto_reminder !== undefined ? Boolean(settings.daily_auto_reminder) : true
    );
    setAutoSendOnPurchase(
      settings.auto_send_on_purchase !== undefined ? Boolean(settings.auto_send_on_purchase) : true
    );
    setDailyAlertLimit(
      settings.daily_alert_limit !== undefined ? String(settings.daily_alert_limit) : '5'
    );
    setTemplate(settings.message_template || '');
    setPurchaseTemplate(settings.purchase_template || '');
  }, [settings]);

  function handleLanguageChange(nextLang) {
    setMessageLanguage(nextLang);
    if (templatePresets[nextLang]) {
      setTemplate(templatePresets[nextLang]);
    }
    if (purchasePresets[nextLang]) {
      setPurchaseTemplate(purchasePresets[nextLang]);
    }
  }

  const previewText = (template || '')
    .split('{name}')
    .join('Ramesh Kumar')
    .split('{shop_name}')
    .join(shopName || 'Gram Kirana Store')
    .split('{balance}')
    .join('₹1,550')
    .split('{limit}')
    .join('₹1,500')
    .split('{excess}')
    .join('₹50')
    .split('{phone}')
    .join(ownerPhone || '+919000394494');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSavedNotice(false);
    setSaving(true);
    try {
      await onSave({
        shop_name: shopName.trim(),
        owner_name: ownerName.trim(),
        owner_phone: ownerPhone.trim(),
        messaging_provider: provider,
        sms_provider: smsProvider,
        message_language: messageLanguage,
        alert_on_subsequent_credit: alertSubsequent,
        daily_auto_reminder: dailyAutoReminder,
        auto_send_on_purchase: autoSendOnPurchase,
        daily_alert_limit: Number(dailyAlertLimit),
        message_template: template.trim(),
        purchase_template: purchaseTemplate.trim(),
      });
      setSavedNotice(true);
    } catch (err) {
      setError(err.message || 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  }

  async function handlePinSubmit(e) {
    e.preventDefault();
    setPinError('');
    setPinMsg('');
    setChangingPin(true);
    try {
      await api.changePin({ currentPin, newPin });
      setCurrentPin('');
      setNewPin('');
      setPinMsg('Shopkeeper PIN updated successfully!');
    } catch (err) {
      setPinError(err.message || 'Could not update PIN.');
    } finally {
      setChangingPin(false);
    }
  }

  return (
    <section className="panel">
      <div className="toolbar">
        <strong>Shop &amp; Auto-Message Settings</strong>
      </div>

      <form onSubmit={handleSubmit} className="modal-body">
        {error && <div className="alert-banner danger">{error}</div>}
        {savedNotice && (
          <div className="alert-banner success">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={16} /> Settings saved successfully!
            </span>
          </div>
        )}

        <div className="form-grid-2">
          <div className="field">
            <label className="field-label" htmlFor="set-shop">
              Shop Name
            </label>
            <input
              id="set-shop"
              className="input"
              required
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="set-owner">
              Shopkeeper Name
            </label>
            <input
              id="set-owner"
              className="input"
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="set-phone">
            Shop Sender / Contact Number (From)
          </label>
          <input
            id="set-phone"
            className="input"
            placeholder="e.g., 9000394494"
            value={ownerPhone}
            onChange={(e) => setOwnerPhone(e.target.value)}
          />
          <span className="field-hint">
            Included in every alert as the shop sender/reply number (e.g., +919000394494).
          </span>
        </div>

        <div className="form-grid-2">
          <div className="field">
            <label className="field-label" htmlFor="set-provider">
              WhatsApp Delivery Mode
            </label>
            <select
              id="set-provider"
              className="select"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
            >
              <option value="simulated">Simulated Log + 1-Click WhatsApp Link (Default)</option>
              <option value="twilio">Twilio WhatsApp API</option>
              <option value="meta_cloud">Meta WhatsApp Business Cloud API</option>
            </select>
            {providers[provider] && (
              <span className="field-hint">
                Status:{' '}
                <strong>
                  {providers[provider].configured
                    ? 'Ready'
                    : `Needs env vars: ${(providers[provider].requiredEnv || []).join(', ')}`}
                </strong>
              </span>
            )}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="set-sms-provider">
              SMS Delivery Mode (Auto-Fallback &amp; Dual Send)
            </label>
            <select
              id="set-sms-provider"
              className="select"
              value={smsProvider}
              onChange={(e) => setSmsProvider(e.target.value)}
            >
              <option value="simulated">Simulated Log + 1-Click SMS Link (Default)</option>
              <option value="twilio">Twilio Programmable SMS</option>
              <option value="fast2sms">Fast2SMS (India SMS API)</option>
            </select>
            {providers.sms?.[smsProvider] && (
              <span className="field-hint">
                Status:{' '}
                <strong>
                  {providers.sms[smsProvider].configured
                    ? 'Ready'
                    : `Needs env vars: ${(providers.sms[smsProvider].requiredEnv || []).join(', ')}`}
                </strong>
              </span>
            )}
          </div>
        </div>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={autoSendOnPurchase}
            onChange={(e) => setAutoSendOnPurchase(e.target.checked)}
          />
          <span>
            <strong>Auto-send item receipt message</strong> whenever a customer buys new items on
            credit (includes items bought, bill amount, total due &amp; shop number)
          </span>
        </label>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={dailyAutoReminder}
            onChange={(e) => setDailyAutoReminder(e.target.checked)}
          />
          <span>
            <strong>Send automatic limit alerts daily</strong> to customers who reach or remain
            over their credit limit (WhatsApp + SMS, or SMS automatically if no WhatsApp)
          </span>
        </label>

        <div className="form-grid-2">
          <div className="field">
            <label className="field-label" htmlFor="set-daily-limit">
              Max Auto-Alerts Per Customer Per Day
            </label>
            <select
              id="set-daily-limit"
              className="select"
              value={dailyAlertLimit}
              onChange={(e) => setDailyAlertLimit(e.target.value)}
            >
              {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                <option key={n} value={String(n)}>
                  {n} time{n === 1 ? '' : 's'} per day
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="set-lang">
              Auto-Message Language
            </label>
            <select
              id="set-lang"
              className="select"
              value={messageLanguage}
              onChange={(e) => handleLanguageChange(e.target.value)}
            >
              <option value="bilingual">Telugu + English (తెలుగు &amp; English - Recommended)</option>
              <option value="telugu">Telugu Only (తెలుగు మాత్రమే)</option>
              <option value="english">English Only</option>
            </select>
          </div>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="set-template">
            Credit Limit Alert Template
          </label>
          <textarea
            id="set-template"
            rows={4}
            className="textarea"
            required
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
          />
          <span className="field-hint">
            Available variables: <code>{'{name}'}</code>, <code>{'{shop_name}'}</code>,{' '}
            <code>{'{balance}'}</code>, <code>{'{limit}'}</code>, <code>{'{excess}'}</code>,{' '}
            <code>{'{phone}'}</code>
          </span>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="set-purchase-template">
            New Item Purchase Message Template
          </label>
          <textarea
            id="set-purchase-template"
            rows={4}
            className="textarea"
            required
            value={purchaseTemplate}
            onChange={(e) => setPurchaseTemplate(e.target.value)}
          />
          <span className="field-hint">
            Also supports <code>{'{items}'}</code> and <code>{'{amount}'}</code>.
          </span>
        </div>

        <div className="field">
          <span className="field-label">Live Message Preview</span>
          <div className="msg-quote">{previewText}</div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            <Save size={15} /> {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      <div className="toolbar" style={{ borderTop: '1px solid var(--border)' }}>
        <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <KeyRound size={16} /> Change Shopkeeper PIN
        </strong>
      </div>

      <form onSubmit={handlePinSubmit} className="modal-body">
        {pinError && <div className="alert-banner danger">{pinError}</div>}
        {pinMsg && <div className="alert-banner success">{pinMsg}</div>}
        <div className="form-grid-2">
          <div className="field">
            <label className="field-label" htmlFor="cur-pin">
              Current PIN
            </label>
            <input
              id="cur-pin"
              type="password"
              required
              className="input"
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="new-pin">
              New PIN (4–20 characters)
            </label>
            <input
              id="new-pin"
              type="password"
              minLength={4}
              maxLength={20}
              required
              className="input"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
            />
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="submit" className="btn btn-outline" disabled={changingPin}>
            <KeyRound size={14} /> {changingPin ? 'Updating...' : 'Update PIN'}
          </button>
        </div>
      </form>
    </section>
  );
}
