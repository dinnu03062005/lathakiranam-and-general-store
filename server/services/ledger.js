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
    amount: Number(tx.amount),
    balance_after: Number(tx.balance_after),
    items: parseItemsJson(tx.items_json),
  };
}

/**
 * Enriches a customer row with computed limit status & quick WhatsApp/SMS links.
 */
function enrichCustomer(customer, settings, dailyAlertsToday = 0) {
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
  const dailyAlertLimit = Math.max(1, Number(settings?.daily_alert_limit) || 5);

  return {
    ...customer,
    credit_limit: limit,
    current_balance: balance,
    message_count: customer.message_count !== undefined ? Number(customer.message_count) : undefined,
    auto_alert_enabled: Boolean(customer.auto_alert_enabled),
    has_whatsapp: hasWhatsApp,
    has_sms: hasSms,
    daily_alerts_today: Number(dailyAlertsToday) || 0,
    daily_alert_limit: dailyAlertLimit,
    alerted_today: Number(dailyAlertsToday) > 0,
    utilization_pct: utilizationPct,
    limit_status: limitStatus,
    remaining_credit: Math.max(0, Math.round((limit - balance) * 100) / 100),
    whatsapp_link: hasWhatsApp ? buildWhatsAppLink(customer.phone, previewMessage) : null,
    sms_link: buildSmsLink(customer.phone, previewMessage),
  };
}

/**
 * Lists all customers along with dashboard summary metrics.
 */
export async function listCustomersWithSummary(db, filters = {}) {
  const settings = await getShopSettings(db);
  const allRows = await db.all(
    `SELECT c.*,
      (SELECT MAX(created_at) FROM transactions t WHERE t.customer_id = c.id) AS last_activity_at,
      (SELECT COUNT(*) FROM message_logs m WHERE m.customer_id = c.id) AS message_count
     FROM customers c
     ORDER BY CASE WHEN c.current_balance >= c.credit_limit AND c.current_balance > 0 THEN 1 ELSE 0 END DESC,
              c.current_balance DESC,
              LOWER(c.name) ASC`
  );

  const alertCounts = await db.all(
    `SELECT customer_id,
            COUNT(DISTINCT CASE WHEN alert_batch_id <> '' THEN alert_batch_id ELSE CAST(id AS TEXT) END) AS cnt
     FROM message_logs
     WHERE trigger_type IN ('limit_reached', 'limit_exceeded')
       AND ${db.localDateExpr('created_at')} = ${db.todayDateExpr()}
     GROUP BY customer_id`
  );
  const alertCountMap = new Map(alertCounts.map((r) => [Number(r.customer_id), Number(r.cnt)]));

  const enrichedAll = allRows.map((row) =>
    enrichCustomer(row, settings, alertCountMap.get(Number(row.id)) || 0)
  );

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

  const todayStats = await db.get(
    `SELECT
      COALESCE(SUM(CASE WHEN type = 'credit' THEN amount ELSE 0 END), 0) AS today_credit,
      COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) AS today_payment
     FROM transactions
     WHERE ${db.localDateExpr('created_at')} = ${db.todayDateExpr()}`
  );

  const msgRow = await db.get('SELECT COUNT(*) AS total_messages FROM message_logs');

  return {
    customers,
    summary: {
      total_customers: enrichedAll.length,
      total_outstanding: Math.round(totalOutstanding * 100) / 100,
      total_limit: Math.round(totalLimit * 100) / 100,
      over_limit_count: overLimitCount,
      near_limit_count: nearLimitCount,
      today_credit: Math.round((Number(todayStats?.today_credit) || 0) * 100) / 100,
      today_payment: Math.round((Number(todayStats?.today_payment) || 0) * 100) / 100,
      total_messages: Number(msgRow?.total_messages || 0),
    },
  };
}

/**
 * Fetches a single customer with their transaction and message history.
 */
export async function getCustomerDetail(db, customerId) {
  const settings = await getShopSettings(db);
  const row = await db.get('SELECT * FROM customers WHERE id = ?', [customerId]);
  if (!row) return null;

  const transactions = (
    await db.all(
      `SELECT *, ${db.localDateExpr('created_at')} AS entry_date
       FROM transactions
       WHERE customer_id = ?
       ORDER BY created_at DESC, id DESC`,
      [customerId]
    )
  ).map(formatTransaction);

  const messages = (
    await db.all(
      'SELECT * FROM message_logs WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 50',
      [customerId]
    )
  ).map((m) => ({
    ...m,
    whatsapp_link: buildWhatsAppLink(m.phone, m.message_text),
    sms_link: buildSmsLink(m.phone, m.message_text),
  }));

  const dailyAlertsToday = await getDailyLimitAlertCountToday(db, customerId);

  return {
    customer: enrichCustomer(row, settings, dailyAlertsToday),
    transactions,
    messages,
  };
}

/**
 * Creates a new customer profile.
 */
export async function createCustomer(db, data) {
  const settings = await getShopSettings(db);
  const info = await db.run(
    `INSERT INTO customers (name, phone, area, credit_limit, auto_alert_enabled, has_whatsapp, has_sms, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [
      data.name,
      data.phone,
      data.area || '',
      data.credit_limit,
      data.auto_alert_enabled ?? 1,
      data.has_whatsapp ?? 1,
      data.has_sms ?? 1,
      data.notes || '',
    ]
  );

  const created = await db.get('SELECT * FROM customers WHERE id = ?', [info.id]);
  return enrichCustomer(created, settings, 0);
}

/**
 * Updates an existing customer's profile/limit.
 */
export async function updateCustomer(db, customerId, updates) {
  const existing = await db.get('SELECT * FROM customers WHERE id = ?', [customerId]);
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

  await db.run(
    `UPDATE customers
     SET name = ?, phone = ?, area = ?, credit_limit = ?, auto_alert_enabled = ?,
         has_whatsapp = ?, has_sms = ?, notes = ?, updated_at = ${db.nowExpr()}
     WHERE id = ?`,
    [
      next.name,
      next.phone,
      next.area,
      next.credit_limit,
      next.auto_alert_enabled,
      next.has_whatsapp,
      next.has_sms,
      next.notes,
      customerId,
    ]
  );

  const settings = await getShopSettings(db);
  const updated = await db.get('SELECT * FROM customers WHERE id = ?', [customerId]);
  const dailyAlertsToday = await getDailyLimitAlertCountToday(db, customerId);
  return enrichCustomer(updated, settings, dailyAlertsToday);
}

/**
 * Deletes a customer and their transactions/logs (via ON DELETE CASCADE).
 */
export async function deleteCustomer(db, customerId) {
  const info = await db.run('DELETE FROM customers WHERE id = ?', [customerId]);
  return info.changes > 0;
}

/**
 * Records a credit or payment transaction, updates balance atomically,
 * and automatically sends a credit-limit alert if the threshold is reached/exceeded.
 */
export async function recordTransaction(db, customerId, txInput, fetchImpl) {
  const customer = await db.get('SELECT * FROM customers WHERE id = ?', [customerId]);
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

  const itemsJson = JSON.stringify(Array.isArray(txInput.items) ? txInput.items : []);
  const todayRow = await db.get(`SELECT ${db.todayDateExpr()} AS local_today`);
  const localToday = todayRow?.local_today;
  const useCustomDate = txInput.entry_date && txInput.entry_date !== localToday;

  const txId = await db.transaction(async (tx) => {
    const txInfo = useCustomDate
      ? await tx.run(
          `INSERT INTO transactions (customer_id, type, amount, description, items_json, balance_after, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ${db.customLocalTimestampExpr()}) RETURNING id`,
          [
            customerId,
            txInput.type,
            amount,
            txInput.description || '',
            itemsJson,
            newBalance,
            `${txInput.entry_date} 12:00:00`,
          ]
        )
      : await tx.run(
          `INSERT INTO transactions (customer_id, type, amount, description, items_json, balance_after)
           VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
          [customerId, txInput.type, amount, txInput.description || '', itemsJson, newBalance]
        );

    await tx.run(
      `UPDATE customers SET current_balance = ?, updated_at = ${db.nowExpr()} WHERE id = ?`,
      [newBalance, customerId]
    );

    return txInfo.id;
  });

  const updatedCustomer = await db.get('SELECT * FROM customers WHERE id = ?', [customerId]);
  const transaction = formatTransaction(
    await db.get(
      `SELECT *, ${db.localDateExpr('created_at')} AS entry_date FROM transactions WHERE id = ?`,
      [txId]
    )
  );
  const settings = await getShopSettings(db);

  let autoMessage = null;
  const limit = Number(updatedCustomer.credit_limit);

  if (txInput.type === 'credit' && Boolean(updatedCustomer.auto_alert_enabled)) {
    const itemsText =
      Array.isArray(txInput.items) && txInput.items.length > 0
        ? txInput.items
            .map((i) =>
              i.qty ? `${i.name} (${i.qty}) ₹${i.price}` : `${i.name} ₹${i.price}`
            )
            .join(', ')
        : txInput.description || 'Items';

    const reachedOrExceeded = newBalance >= limit && newBalance > 0;
    if (reachedOrExceeded && (await canSendDailyLimitAlertToday(db, customerId))) {
      const triggerType = newBalance > limit ? 'limit_exceeded' : 'limit_reached';
      autoMessage = await sendAndLogMessage(db, {
        customer: updatedCustomer,
        triggerType,
        itemsText,
        amount,
        fetchImpl,
      });
    } else if (
      settings.auto_send_on_purchase === undefined ||
      Boolean(settings.auto_send_on_purchase)
    ) {
      autoMessage = await sendAndLogMessage(db, {
        customer: updatedCustomer,
        triggerType: 'purchase_receipt',
        itemsText,
        amount,
        fetchImpl,
      });
    }
  }

  const dailyAlertsToday = await getDailyLimitAlertCountToday(db, customerId);
  return {
    customer: enrichCustomer(updatedCustomer, settings, dailyAlertsToday),
    transaction,
    autoMessage,
  };
}

/**
 * Returns day-by-day credit & payment records across all customers, plus per-day summaries.
 */
export async function getDailyRecords(db, options = {}) {
  const todayRow = await db.get(`SELECT ${db.todayDateExpr()} AS local_today`);
  const localToday = todayRow?.local_today;

  const rawDate = (options.date || '').trim();
  const selectedDate = rawDate || localToday;
  const search = (options.search || '').trim().toLowerCase();

  const localDateCol = db.localDateExpr('created_at');
  const dailySummaries = (
    await db.all(
      `SELECT
        ${localDateCol} AS entry_date,
        COALESCE(SUM(CASE WHEN type = 'credit' THEN amount ELSE 0 END), 0) AS credit_total,
        COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) AS payment_total,
        COUNT(*) AS entry_count,
        COUNT(DISTINCT customer_id) AS customer_count
       FROM transactions
       GROUP BY ${localDateCol}
       ORDER BY entry_date DESC
       LIMIT 90`
    )
  ).map((d) => ({
    ...d,
    credit_total: Number(d.credit_total),
    payment_total: Number(d.payment_total),
    entry_count: Number(d.entry_count),
    customer_count: Number(d.customer_count),
  }));

  const txLocalDateCol = db.localDateExpr('t.created_at');
  const whereClause = selectedDate === 'all' ? '' : `WHERE ${txLocalDateCol} = ?`;
  const params = selectedDate === 'all' ? [] : [selectedDate];

  const rows = await db.all(
    `SELECT
      t.*,
      ${txLocalDateCol} AS entry_date,
      c.name AS customer_name,
      c.phone AS customer_phone,
      c.area AS customer_area,
      c.credit_limit AS customer_limit,
      c.current_balance AS customer_balance
     FROM transactions t
     JOIN customers c ON c.id = t.customer_id
     ${whereClause}
     ORDER BY t.created_at DESC, t.id DESC`,
    params
  );

  const entries = rows
    .map((row) => ({
      ...row,
      amount: Number(row.amount),
      balance_after: Number(row.balance_after),
      customer_limit: Number(row.customer_limit),
      customer_balance: Number(row.customer_balance),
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
