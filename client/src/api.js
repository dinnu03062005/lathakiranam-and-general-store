const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function request(url, options = {}) {
  const res = await fetch(url, { credentials: 'same-origin', ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  getAuthStatus() {
    return request('/api/auth/status');
  },

  setupPin(payload) {
    return request('/api/auth/setup', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(payload),
    });
  },

  loginPin(pin) {
    return request('/api/auth/login', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ pin }),
    });
  },

  logout() {
    return request('/api/auth/logout', { method: 'POST' });
  },

  changePin(payload) {
    return request('/api/auth/change-pin', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(payload),
    });
  },
  getCustomers(params = {}) {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/customers${suffix}`);
  },

  getCustomerDetail(id) {
    return request(`/api/customers/${id}`);
  },

  createCustomer(payload) {
    return request('/api/customers', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(payload),
    });
  },

  updateCustomer(id, payload) {
    return request(`/api/customers/${id}`, {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify(payload),
    });
  },

  deleteCustomer(id) {
    return request(`/api/customers/${id}`, { method: 'DELETE' });
  },

  recordTransaction(customerId, payload) {
    return request(`/api/customers/${customerId}/transactions`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(payload),
    });
  },

  getMessages() {
    return request('/api/messages');
  },

  getRecords(params = {}) {
    const qs = new URLSearchParams();
    if (params.date) qs.set('date', params.date);
    if (params.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/records${suffix}`);
  },

  getRecordsExportUrl(params = {}) {
    const qs = new URLSearchParams();
    if (params.date) qs.set('date', params.date);
    if (params.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return `/api/records/export${suffix}`;
  },

  sendManualReminder(customerId, message) {
    return request(`/api/messages/remind/${customerId}`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ message }),
    });
  },

  runDailyAlerts() {
    return request('/api/messages/run-daily', {
      method: 'POST',
      headers: JSON_HEADERS,
    });
  },

  getSettings() {
    return request('/api/settings');
  },

  updateSettings(payload) {
    return request('/api/settings', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify(payload),
    });
  },
};

export function formatINR(amount) {
  const value = Number(amount) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: value % 1 === 0 ? 0 : 2,
  }).format(value);
}

export function formatDateTime(isoString) {
  if (!isoString) return '—';
  const normalized = isoString.includes('T') ? isoString : `${isoString.replace(' ', 'T')}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDayLabel(dateStr) {
  if (!dateStr || dateStr === 'all') return 'All Days';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
