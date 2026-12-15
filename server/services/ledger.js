import {
  buildSmsLink,
  buildWhatsAppLink,
  renderMessageTemplate,
} from '../utils/format.js';
import {
  canSendDailyLimitAlertToday,
  getDailyLimitAlertCountToday,
  getShopSettings,
  sendAndLogMessage,
} from './messaging.js';

function parseItemsJson(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatTransaction(tx) {
  if (!tx) return null;
  return {
    ...tx,
    items: parseItemsJson(tx.items_json),
  };
}

/**
 * Enriches a customer row with computed limit status & quick WhatsApp/SMS links.
 * @param {object} customer
 * @param {object} settings
 * @param {import('node:sqlite').DatabaseSync} [db]
 */
function enrichCustomer(customer, settings, db) {
  if (!customer) return null;
  const limit = Number(customer.credit_limit) || 0;
  const balance = Number(customer.current_balance) || 0;
  const utilizationPct = limit > 0 ? Math.round((balance / limit) * 100) : balance > 0 ? 100 : 0;

  let limitStatus = 'ok';
  if (balance === 0) {
    limitStatus = 'clear';
  } else if (balance > limit) {
    limitStatus = 'exceeded';
  } else if (balance === limit && limit > 0) {
    limitStatus = 'reached';
  } else if (limit > 0 && balance >= limit * 0.8) {
    limitStatus = 'near';
  }

  const previewMessage = renderMessageTemplate(settings.message_template, {
    name: customer.name,
    shopName: settings.shop_name,
    balance,
    limit,
    ownerPhone: settings.owner_phone,
  });

  const hasWhatsApp = customer.has_whatsapp !== undefined ? Boolean(customer.has_whatsapp) : true;
  const hasSms = customer.has_sms !== undefined ? Boolean(customer.has_sms) : true;
  const dailyAlertsToday = db ? getDailyLimitAlertCountToday(db, customer.id) : 0;
  const dailyAlertLimit = Math.max(1, Number(settings?.daily_alert_limit) || 5);

  return {
    ...customer,
    auto_alert_enabled: Boolean(customer.auto_alert_enabled),
    has_whatsapp: hasWhatsApp,
    has_sms: hasSms,
    daily_alerts_today: dailyAlertsToday,
    daily_alert_limit: dailyAlertLimit,
    alerted_today: dailyAlertsToday > 0,
    utilization_pct: utilizationPct,
    limit_status: limitStatus,
    remaining_credit: Math.max(0, Math.round((limit - balance) * 100) / 100),
    whatsapp_link: hasWhatsApp ? buildWhatsAppLink(customer.phone, previewMessage) : null,
    sms_link: buildSmsLink(customer.phone, previewMessage),
  };
}

/**
 * Lists all customers along with dashboard summary metrics.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ search?: string, status?: string }} [filters]
 */
export function listCustomersWithSummary(db, filters = {}) {
  const settings = getShopSettings(db);
  const allRows = db
    .prepare(
      `SELECT c.*,
        (SELECT MAX(created_at) FROM transactions t WHERE t.customer_id = c.id) AS last_activity_at,
        (SELECT COUNT(*) FROM message_logs m WHERE m.customer_id = c.id) AS message_count
       FROM customers c
       ORDER BY (c.current_balance >= c.credit_limit AND c.current_balance > 0) DESC,
                c.current_balance DESC,
                c.name COLLATE NOCASE ASC`
    )
    .all();

  const enrichedAll = allRows.map((row) => enrichCustomer(row, settings, db));

  const search = (filters.search || '').trim().toLowerCase();
  const statusFilter = filters.status || 'all';

  const customers = enrichedAll.filter((c) => {
    if (search) {
      const hay = `${c.name} ${c.phone} ${c.area}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    if (statusFilter === 'over_limit') {
      return c.limit_status === 'reached' || c.limit_status === 'exceeded';
    }
    if (statusFilter === 'near_limit') {
      return c.limit_status === 'near';
    }
    if (statusFilter === 'clear') {
      return c.current_balance === 0;
    }
    return true;
  });

  const totalOutstanding = enrichedAll.reduce((sum, c) => sum + c.current_balance, 0);
  const totalLimit = enrichedAll.reduce((sum, c) => sum + c.credit_limit, 0);
  const overLimitCount = enrichedAll.filter(
    (c) => c.limit_status === 'reached' || c.limit_status === 'exceeded'
  ).length;
  const nearLimitCount = enrichedAll.filter((c) => c.limit_status === 'near').length;

  const todayStats = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN type = 'credit' THEN amount ELSE 0 END), 0) AS today_credit,
        COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) AS today_payment
       FROM transactions
       WHERE date(created_at, 'localtime') = date('now', 'localtime')`
    )
    .get();

  const { total_messages: totalMessages } = db
    .prepare('SELECT COUNT(*) AS total_messages FROM message_logs')
    .get();

  return {
    customers,
    summary: {
      total_customers: enrichedAll.length,
      total_outstanding: Math.round(totalOutstanding * 100) / 100,
      total_limit: Math.round(totalLimit * 100) / 100,
      over_limit_count: overLimitCount,
      near_limit_count: nearLimitCount,
      today_credit: Math.round((todayStats.today_credit || 0) * 100) / 100,
      today_payment: Math.round((todayStats.today_payment || 0) * 100) / 100,
      total_messages: totalMessages || 0,
    },
  };
}

/**
 * Fetches a single customer with their transaction and message history.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} customerId
 */
export function getCustomerDetail(db, customerId) {
  const settings = getShopSettings(db);
  const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  if (!row) return null;

  const transactions = db
    .prepare(
      `SELECT *, date(created_at, 'localtime') AS entry_date
       FROM transactions
       WHERE customer_id = ?
       ORDER BY created_at DESC, id DESC`
    )
    .all(customerId)
    .map(formatTransaction);

  const messages = db
    .prepare(
      'SELECT * FROM message_logs WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 50'
    )
    .all(customerId)
    .map((m) => ({
      ...m,
      whatsapp_link: buildWhatsAppLink(m.phone, m.message_text),
      sms_link: buildSmsLink(m.phone, m.message_text),
    }));

  return {
    customer: enrichCustomer(row, settings, db),
    transactions,
    messages,
  };
}

/**
 * Creates a new customer profile.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {object} data
 */
export function createCustomer(db, data) {
  const settings = getShopSettings(db);
  const stmt = db.prepare(`
    INSERT INTO customers (name, phone, area, credit_limit, auto_alert_enabled, has_whatsapp, has_sms, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const info = stmt.run(
    data.name,
    data.phone,
    data.area || '',
    data.credit_limit,
    data.auto_alert_enabled ?? 1,
    data.has_whatsapp ?? 1,
    data.has_sms ?? 1,
    data.notes || ''
  );

  const created = db
    .prepare('SELECT * FROM customers WHERE id = ?')
    .get(info.lastInsertRowid);
  return enrichCustomer(created, settings, db);
}

/**
 * Updates an existing customer's profile/limit.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} customerId
 * @param {object} updates
 */
export function updateCustomer(db, customerId, updates) {
  const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  if (!existing) return null;

  const next = {
    name: updates.name ?? existing.name,
    phone: updates.phone ?? existing.phone,
    area: updates.area ?? existing.area,
    credit_limit: updates.credit_limit ?? existing.credit_limit,
    auto_alert_enabled: updates.auto_alert_enabled ?? existing.auto_alert_enabled,
    has_whatsapp: updates.has_whatsapp ?? existing.has_whatsapp,
    has_sms: updates.has_sms ?? existing.has_sms,
    notes: updates.notes ?? existing.notes,
  };

  db.prepare(`
    UPDATE customers
    SET name = ?, phone = ?, area = ?, credit_limit = ?, auto_alert_enabled = ?,
        has_whatsapp = ?, has_sms = ?, notes = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    next.name,
    next.phone,
    next.area,
    next.credit_limit,
    next.auto_alert_enabled,
    next.has_whatsapp,
    next.has_sms,
    next.notes,
    customerId
  );

  const settings = getShopSettings(db);
  const updated = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  return enrichCustomer(updated, settings, db);
}

/**
 * Deletes a customer and their transactions/logs (via ON DELETE CASCADE).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} customerId
 */
export function deleteCustomer(db, customerId) {
  const info = db.prepare('DELETE FROM customers WHERE id = ?').run(customerId);
  return info.changes > 0;
}

/**
 * Records a credit or payment transaction, updates balance atomically,
 * and automatically sends a credit-limit alert if the threshold is reached/exceeded.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} customerId
 * @param {{ type: 'credit'|'payment', amount: number, description?: string }} txInput
 * @param {typeof fetch} [fetchImpl]
 */
export async function recordTransaction(db, customerId, txInput, fetchImpl) {
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  if (!customer) {
    return { error: 'NOT_FOUND', message: 'Customer not found.' };
  }

  const prevBalance = Number(customer.current_balance);
  const amount = Number(txInput.amount);
  let newBalance;

  if (txInput.type === 'credit') {
    newBalance = Math.round((prevBalance + amount) * 100) / 100;
  } else {
    if (amount > prevBalance) {
      return {
        error: 'PAYMENT_EXCEEDS_BALANCE',
        message: `Payment amount exceeds current balance of ₹${prevBalance}.`,
      };
    }
    newBalance = Math.round((prevBalance - amount) * 100) / 100;
  }

  let txId;
  const itemsJson = JSON.stringify(Array.isArray(txInput.items) ? txInput.items : []);
  const { local_today: localToday } = db
    .prepare("SELECT date('now', 'localtime') AS local_today")
    .get();
  const useCustomDate = txInput.entry_date && txInput.entry_date !== localToday;

  db.exec('BEGIN');
  try {
    const txInfo = useCustomDate
      ? db
          .prepare(
            `INSERT INTO transactions (customer_id, type, amount, description, items_json, balance_after, created_at)
             VALUES (?, ?, ?, ?, ?, ?, datetime(?, 'utc'))`
          )
          .run(
            customerId,
            txInput.type,
            amount,
            txInput.description || '',
            itemsJson,
            newBalance,
            `${txInput.entry_date} 12:00:00`
          )
      : db
          .prepare(
            `INSERT INTO transactions (customer_id, type, amount, description, items_json, balance_after)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(customerId, txInput.type, amount, txInput.description || '', itemsJson, newBalance);
    txId = txInfo.lastInsertRowid;

    db.prepare(
      `UPDATE customers SET current_balance = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(newBalance, customerId);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updatedCustomer = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  const transaction = formatTransaction(
    db
      .prepare(
        `SELECT *, date(created_at, 'localtime') AS entry_date FROM transactions WHERE id = ?`
      )
      .get(txId)
  );
  const settings = getShopSettings(db);

  let autoMessage = null;
  const limit = Number(updatedCustomer.credit_limit);

  if (txInput.type === 'credit' && Boolean(updatedCustomer.auto_alert_enabled)) {
    const reachedOrExceeded = newBalance >= limit && newBalance > 0;
    if (reachedOrExceeded && canSendDailyLimitAlertToday(db, customerId)) {
      const triggerType = newBalance > limit ? 'limit_exceeded' : 'limit_reached';
      autoMessage = await sendAndLogMessage(db, {
        customer: updatedCustomer,
        triggerType,
        fetchImpl,
      });
    }
  }

  return {
    customer: enrichCustomer(updatedCustomer, settings, db),
    transaction,
    autoMessage,
  };
}

/**
 * Returns day-by-day credit & payment records across all customers, plus per-day summaries.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ date?: string, search?: string }} [options]
 */
export function getDailyRecords(db, options = {}) {
  const { local_today: localToday } = db
    .prepare("SELECT date('now', 'localtime') AS local_today")
    .get();

  const rawDate = (options.date || '').trim();
  const selectedDate = rawDate || localToday;
  const search = (options.search || '').trim().toLowerCase();

  const dailySummaries = db
    .prepare(
      `SELECT
        date(created_at, 'localtime') AS entry_date,
        COALESCE(SUM(CASE WHEN type = 'credit' THEN amount ELSE 0 END), 0) AS credit_total,
        COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) AS payment_total,
        COUNT(*) AS entry_count,
        COUNT(DISTINCT customer_id) AS customer_count
       FROM transactions
       GROUP BY date(created_at, 'localtime')
       ORDER BY entry_date DESC
       LIMIT 90`
    )
    .all();

  const whereClause =
    selectedDate === 'all' ? '' : `WHERE date(t.created_at, 'localtime') = ?`;
  const params = selectedDate === 'all' ? [] : [selectedDate];

  const rows = db
    .prepare(
      `SELECT
        t.*,
        date(t.created_at, 'localtime') AS entry_date,
        c.name AS customer_name,
        c.phone AS customer_phone,
        c.area AS customer_area,
        c.credit_limit AS customer_limit,
        c.current_balance AS customer_balance
       FROM transactions t
       JOIN customers c ON c.id = t.customer_id
       ${whereClause}
       ORDER BY t.created_at DESC, t.id DESC`
    )
    .all(...params);

  const entries = rows
    .map((row) => ({
      ...row,
      items: parseItemsJson(row.items_json),
    }))
    .filter((entry) => {
      if (!search) return true;
      const itemsText = entry.items.map((i) => `${i.name} ${i.qty}`).join(' ');
      const hay = `${entry.customer_name} ${entry.customer_phone} ${entry.customer_area} ${entry.description} ${itemsText}`.toLowerCase();
      return hay.includes(search);
    });

  const creditTotal = entries
    .filter((e) => e.type === 'credit')
    .reduce((sum, e) => sum + Number(e.amount), 0);
  const paymentTotal = entries
    .filter((e) => e.type === 'payment')
    .reduce((sum, e) => sum + Number(e.amount), 0);
  const uniqueCustomers = new Set(entries.map((e) => e.customer_id)).size;

  return {
    today: localToday,
    selected_date: selectedDate,
    daily_summaries: dailySummaries,
    entries,
    totals: {
      credit_total: Math.round(creditTotal * 100) / 100,
      payment_total: Math.round(paymentTotal * 100) / 100,
      net_change: Math.round((creditTotal - paymentTotal) * 100) / 100,
      entry_count: entries.length,
      unique_customers: uniqueCustomers,
    },
  };
}
