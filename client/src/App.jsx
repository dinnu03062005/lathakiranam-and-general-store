import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  Download,
  ExternalLink,
  Lock,
  MessageSquare,
  Plus,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { api } from './api.js';
import { CustomerDetailModal } from './components/CustomerDetailModal.jsx';
import { CustomerList } from './components/CustomerList.jsx';
import { CustomerModal } from './components/CustomerModal.jsx';
import { DailyRecordsView } from './components/DailyRecordsView.jsx';
import { MessageLogView } from './components/MessageLogView.jsx';
import { QuickTransactionModal } from './components/QuickTransactionModal.jsx';
import { SettingsView } from './components/SettingsView.jsx';
import { ShopLoginGate } from './components/ShopLoginGate.jsx';
import { SummaryCards } from './components/SummaryCards.jsx';

const EMPTY_SUMMARY = {
  total_customers: 0,
  total_outstanding: 0,
  total_limit: 0,
  over_limit_count: 0,
  near_limit_count: 0,
  today_credit: 0,
  today_payment: 0,
  total_messages: 0,
};

export default function App() {
  const [authStatus, setAuthStatus] = useState(null); // null while loading
  const [tab, setTab] = useState('customers');
  const [customers, setCustomers] = useState([]);
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [loadingCustomers, setLoadingCustomers] = useState(true);

  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [recordsData, setRecordsData] = useState(null);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [recordDate, setRecordDate] = useState('');
  const [recordSearch, setRecordSearch] = useState('');

  const [settingsData, setSettingsData] = useState(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [customerModal, setCustomerModal] = useState(null); // { mode: 'create' | 'edit', customer? }
  const [txModal, setTxModal] = useState(null); // { customer, type }
  const [detailCustomerId, setDetailCustomerId] = useState(null);
  const [detailRefreshKey, setDetailRefreshKey] = useState(0);

  const [runningDaily, setRunningDaily] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);

  const [toast, setToast] = useState(null);
  const [errorBanner, setErrorBanner] = useState('');

  const loadCustomers = useCallback(async () => {
    setLoadingCustomers(true);
    try {
      const data = await api.getCustomers({ search, status: statusFilter });
      setCustomers(data.customers || []);
      setSummary(data.summary || EMPTY_SUMMARY);
      setErrorBanner('');
    } catch (err) {
      setErrorBanner(err.message || 'Failed to load customers.');
    } finally {
      setLoadingCustomers(false);
    }
  }, [search, statusFilter]);

  const loadMessages = useCallback(async () => {
    setLoadingMessages(true);
    try {
      const data = await api.getMessages();
      setMessages(data.messages || []);
    } catch (err) {
      setErrorBanner(err.message || 'Failed to load message log.');
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const loadRecords = useCallback(async () => {
    setLoadingRecords(true);
    try {
      const data = await api.getRecords({ date: recordDate, search: recordSearch });
      setRecordsData(data);
      if (!recordDate && data.selected_date) {
        setRecordDate(data.selected_date);
      }
    } catch (err) {
      setErrorBanner(err.message || 'Failed to load daily records.');
    } finally {
      setLoadingRecords(false);
    }
  }, [recordDate, recordSearch]);

  const loadSettings = useCallback(async () => {
    try {
      const data = await api.getSettings();
      setSettingsData(data);
    } catch (err) {
      setErrorBanner(err.message || 'Failed to load shop settings.');
    }
  }, []);

  const loadAuthStatus = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      setAuthStatus(status);
    } catch (err) {
      setErrorBanner(err.message || 'Could not reach server.');
      setAuthStatus({ pinConfigured: true, authenticated: false, shopName: 'GramKhata' });
    }
  }, []);

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  useEffect(() => {
    function handleBeforeInstall(e) {
      e.preventDefault();
      setInstallPrompt(e);
    }
    function handleAppInstalled() {
      setInstallPrompt(null);
    }
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  async function handleInstallApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    setInstallPrompt(null);
  }

  useEffect(() => {
    if (!authStatus?.authenticated) return;
    loadCustomers();
  }, [authStatus?.authenticated, loadCustomers]);

  useEffect(() => {
    if (!authStatus?.authenticated) return;
    loadSettings();
    loadMessages();
  }, [authStatus?.authenticated, loadSettings, loadMessages]);

  useEffect(() => {
    if (!authStatus?.authenticated) return;
    if (tab === 'records') {
      loadRecords();
    }
  }, [authStatus?.authenticated, tab, loadRecords]);

  async function handleLogout() {
    await api.logout();
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
    setCustomers([]);
    setMessages([]);
    setRecordsData(null);
    setDetailCustomerId(null);
  }

  function showToast(title, body, whatsappLink, smsLink, autoCloseMs = 0) {
    setToast({ title, body, whatsappLink, smsLink, autoCloseMs });
  }

  useEffect(() => {
    if (!toast?.autoCloseMs) return undefined;
    const timer = setTimeout(() => setToast(null), toast.autoCloseMs);
    return () => clearTimeout(timer);
  }, [toast]);

  async function handleSaveCustomer(payload) {
    if (customerModal?.mode === 'edit' && customerModal.customer) {
      await api.updateCustomer(customerModal.customer.id, payload);
      showToast('Customer updated', `${payload.name} details have been saved.`);
    } else {
      await api.createCustomer(payload);
      showToast('Customer added', `${payload.name} added to your credit ledger.`);
    }
    await loadCustomers();
    setDetailRefreshKey((k) => k + 1);
  }

  async function handleDeleteCustomer(id) {
    await api.deleteCustomer(id);
    showToast('Customer deleted', 'Customer and their ledger history were removed.');
    await loadCustomers();
    await loadMessages();
    if (tab === 'records') await loadRecords();
  }

  async function handleRecordTransaction(customerId, payload) {
    const result = await api.recordTransaction(customerId, payload);
    await loadCustomers();
    await loadMessages();
    if (tab === 'records') await loadRecords();
    setDetailRefreshKey((k) => k + 1);

    if (result.autoMessage) {
      const logs = result.autoMessage.logs || [result.autoMessage];
      const anyLiveSent = logs.some((l) => l.status === 'sent');
      const allLiveSent = logs.every((l) => l.status === 'sent');
      const channels = (result.autoMessage.channels_sent || []).join(' + ');
      showToast(
        anyLiveSent
          ? `Sent Automatically (${channels}) to ${result.customer.name}`
          : `Daily Limit Auto-Alert (${channels || 'sent'}) for ${result.customer.name}!`,
        result.autoMessage.message_text,
        allLiveSent ? null : result.autoMessage.whatsapp_link,
        allLiveSent ? null : result.autoMessage.sms_link,
        allLiveSent ? 3000 : 0
      );
    } else {
      showToast(
        payload.type === 'credit' ? 'Credit recorded' : 'Payment recorded',
        `${result.customer.name}'s updated balance is ₹${result.customer.current_balance}.`
      );
    }
  }

  async function handleSendReminder(customer) {
    try {
      const { message } = await api.sendManualReminder(customer.id);
      await loadMessages();
      await loadCustomers();
      setDetailRefreshKey((k) => k + 1);
      const channels = (message.channels_sent || []).join(' + ');
      showToast(
        `Alert sent (${channels || 'logged'}) for ${customer.name}`,
        message.message_text,
        message.whatsapp_link,
        message.sms_link
      );
    } catch (err) {
      setErrorBanner(err.message || 'Could not send reminder.');
    }
  }

  async function handleRunDailyAlerts() {
    setRunningDaily(true);
    try {
      const res = await api.runDailyAlerts();
      await loadMessages();
      await loadCustomers();
      showToast(
        'Daily Limit Alerts Checked',
        res.sent_count > 0
          ? `Sent daily alert to ${res.sent_count} over-limit customer(s).`
          : 'All over-limit customers already reached their daily alert limit today.'
      );
    } catch (err) {
      setErrorBanner(err.message || 'Could not run daily limit alerts.');
    } finally {
      setRunningDaily(false);
    }
  }

  async function handleSaveSettings(payload) {
    const updated = await api.updateSettings(payload);
    setSettingsData(updated);
    await loadCustomers();
  }

  const shopTitle =
    settingsData?.settings?.shop_name || authStatus?.shopName || 'GramKhata Credit Ledger';

  if (authStatus === null) {
    return (
      <div className="login-shell">
        <div className="login-card" style={{ textAlign: 'center' }}>
          Loading shop ledger...
        </div>
      </div>
    );
  }

  if (!authStatus.authenticated) {
    return (
      <ShopLoginGate
        authStatus={authStatus}
        canInstall={Boolean(installPrompt)}
        onInstallApp={handleInstallApp}
        onAuthenticated={(next) => {
          setAuthStatus({
            pinConfigured: true,
            authenticated: true,
            shopName: next.shopName || authStatus.shopName,
          });
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-icon">
              <BookOpen size={20} />
            </div>
            <div>
              <h1 className="brand-title">{shopTitle}</h1>
              <p className="brand-sub">
                Village Credit Ledger &amp; Automatic Limit Alerts
              </p>
            </div>
          </div>

          <div className="nav-actions">
            <nav className="nav-tabs" aria-label="Primary navigation">
              <button
                type="button"
                className={`nav-tab ${tab === 'customers' ? 'active' : ''}`}
                onClick={() => setTab('customers')}
              >
                <Users size={15} />
                Customers
                {summary.over_limit_count > 0 && (
                  <span className="tab-pill danger">{summary.over_limit_count}</span>
                )}
              </button>
              <button
                type="button"
                className={`nav-tab ${tab === 'records' ? 'active' : ''}`}
                onClick={() => setTab('records')}
              >
                <CalendarDays size={15} />
                Daily Records
              </button>
              <button
                type="button"
                className={`nav-tab ${tab === 'messages' ? 'active' : ''}`}
                onClick={() => {
                  setTab('messages');
                  loadMessages();
                }}
              >
                <MessageSquare size={15} />
                Auto-Messages
                <span className="tab-pill">{summary.total_messages}</span>
              </button>
              <button
                type="button"
                className={`nav-tab ${tab === 'settings' ? 'active' : ''}`}
                onClick={() => setTab('settings')}
              >
                <Settings size={15} />
                Settings
              </button>
            </nav>

            {installPrompt && (
              <button
                type="button"
                className="btn btn-sm btn-outline"
                style={{
                  background: 'rgba(255,255,255,0.16)',
                  color: '#fff',
                  borderColor: 'rgba(255,255,255,0.35)',
                }}
                onClick={handleInstallApp}
                title="Install on phone home screen"
              >
                <Download size={14} /> Install App
              </button>
            )}

            <button
              type="button"
              className="btn btn-light"
              onClick={() => setCustomerModal({ mode: 'create' })}
            >
              <Plus size={16} /> Add Customer
            </button>

            <button
              type="button"
              className="btn btn-sm btn-outline"
              style={{
                background: 'rgba(255,255,255,0.12)',
                color: '#fff',
                borderColor: 'rgba(255,255,255,0.28)',
              }}
              onClick={handleLogout}
              title="Lock shop ledger"
            >
              <Lock size={14} /> Lock
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        {errorBanner && (
          <div className="alert-banner danger">
            <span>{errorBanner}</span>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => setErrorBanner('')}
            >
              Dismiss
            </button>
          </div>
        )}

        <SummaryCards summary={summary} />

        {tab === 'customers' && (
          <CustomerList
            customers={customers}
            search={search}
            onSearchChange={setSearch}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            onOpenDetail={(id) => setDetailCustomerId(id)}
            onQuickTransaction={(customer, type) => setTxModal({ customer, type })}
            onSendReminder={handleSendReminder}
            loading={loadingCustomers}
          />
        )}

        {tab === 'records' && (
          <DailyRecordsView
            recordsData={recordsData}
            selectedDate={recordDate || recordsData?.selected_date || ''}
            onDateChange={setRecordDate}
            search={recordSearch}
            onSearchChange={setRecordSearch}
            loading={loadingRecords}
            onRefresh={loadRecords}
            onOpenCustomer={(id) => setDetailCustomerId(id)}
          />
        )}

        {tab === 'messages' && (
          <MessageLogView
            messages={messages}
            loading={loadingMessages}
            onRefresh={loadMessages}
            onRunDailyAlerts={handleRunDailyAlerts}
            runningDaily={runningDaily}
            settings={settingsData?.settings}
          />
        )}

        {tab === 'settings' && (
          <SettingsView settingsData={settingsData} onSave={handleSaveSettings} />
        )}
      </main>

      {customerModal && (
        <CustomerModal
          initialCustomer={customerModal.mode === 'edit' ? customerModal.customer : null}
          onClose={() => setCustomerModal(null)}
          onSave={handleSaveCustomer}
        />
      )}

      {txModal && (
        <QuickTransactionModal
          customer={txModal.customer}
          initialType={txModal.type}
          onClose={() => setTxModal(null)}
          onSubmit={handleRecordTransaction}
        />
      )}

      {detailCustomerId && (
        <CustomerDetailModal
          customerId={detailCustomerId}
          refreshKey={detailRefreshKey}
          onClose={() => setDetailCustomerId(null)}
          onEdit={(customer) => setCustomerModal({ mode: 'edit', customer })}
          onDelete={handleDeleteCustomer}
          onQuickTransaction={(customer, type) => setTxModal({ customer, type })}
          onSendReminder={handleSendReminder}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          <div className="toast-header">
            <span>{toast.title}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              style={{
                background: 'none',
                border: 0,
                color: '#a8a29e',
                cursor: 'pointer',
                padding: 0,
              }}
              aria-label="Close notification"
            >
              <X size={16} />
            </button>
          </div>
          <div className="toast-body">{toast.body}</div>
          {(toast.whatsappLink || toast.smsLink) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {toast.whatsappLink && (
                <a
                  className="btn btn-sm btn-whatsapp"
                  href={toast.whatsappLink}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={13} /> Open WhatsApp
                </a>
              )}
              {toast.smsLink && (
                <a className="btn btn-sm btn-light" href={toast.smsLink}>
                  <ExternalLink size={13} /> Send SMS
                </a>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
