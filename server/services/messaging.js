import crypto from 'node:crypto';
import {
  buildSmsLink,
  buildWhatsAppLink,
  formatINR,
  renderMessageTemplate,
} from '../utils/format.js';

/**
 * Returns the active shop & messaging settings row.
 */
export async function getShopSettings(db) {
  return db.get('SELECT * FROM shop_settings WHERE id = 1');
}

/**
 * Checks provider credential readiness for both WhatsApp and SMS channels.
 */
export function getProviderReadiness() {
  return {
    simulated: { configured: true, label: 'Simulated Log (Demo / 1-Click Links)' },
    twilio: {
      configured: Boolean(
        process.env.TWILIO_ACCOUNT_SID &&
          process.env.TWILIO_AUTH_TOKEN &&
          process.env.TWILIO_WHATSAPP_FROM
      ),
      label: 'Twilio WhatsApp API',
      requiredEnv: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_WHATSAPP_FROM'],
    },
    meta_cloud: {
      configured: Boolean(
        process.env.META_WA_PHONE_NUMBER_ID && process.env.META_WA_ACCESS_TOKEN
      ),
      label: 'Meta WhatsApp Business Cloud API',
      requiredEnv: ['META_WA_PHONE_NUMBER_ID', 'META_WA_ACCESS_TOKEN'],
    },
    sms: {
      simulated: { configured: true, label: 'Simulated SMS Log (1-Click SMS Link)' },
      twilio: {
        configured: Boolean(
          process.env.TWILIO_ACCOUNT_SID &&
            process.env.TWILIO_AUTH_TOKEN &&
            process.env.TWILIO_SMS_FROM
        ),
        label: 'Twilio Programmable SMS',
        requiredEnv: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_SMS_FROM'],
      },
      fast2sms: {
        configured: Boolean(process.env.FAST2SMS_API_KEY),
        label: 'Fast2SMS (India SMS)',
        requiredEnv: ['FAST2SMS_API_KEY'],
      },
    },
  };
}

async function dispatchWhatsApp(provider, toPhone, messageText, fetchImpl = fetch) {
  if (provider === 'twilio') {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const from = process.env.TWILIO_WHATSAPP_FROM;
    if (!sid || !token || !from) {
      return {
        status: 'failed',
        channel: 'whatsapp_twilio',
        providerMessageId: null,
        errorMessage:
          'Twilio WhatsApp credentials missing (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM).',
      };
    }

    const toWhatsApp = toPhone.startsWith('whatsapp:') ? toPhone : `whatsapp:${toPhone}`;
    const fromWhatsApp = from.startsWith('whatsapp:') ? from : `whatsapp:${from}`;
    const body = new URLSearchParams({
      From: fromWhatsApp,
      To: toWhatsApp,
      Body: messageText,
    });

    const auth = Buffer.from(`${sid}:${token}`).toString('base64');
    const resp = await fetchImpl(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
      }
    );

    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        status: 'failed',
        channel: 'whatsapp_twilio',
        providerMessageId: null,
        errorMessage: json.message || `Twilio WhatsApp error (${resp.status})`,
      };
    }

    return {
      status: 'sent',
      channel: 'whatsapp_twilio',
      providerMessageId: json.sid || null,
      errorMessage: null,
    };
  }

  if (provider === 'meta_cloud') {
    const phoneNumberId = process.env.META_WA_PHONE_NUMBER_ID;
    const accessToken = process.env.META_WA_ACCESS_TOKEN;
    const version = process.env.META_WA_API_VERSION || 'v21.0';
    if (!phoneNumberId || !accessToken) {
      return {
        status: 'failed',
        channel: 'whatsapp_meta',
        providerMessageId: null,
        errorMessage:
          'Meta WhatsApp credentials missing (META_WA_PHONE_NUMBER_ID, META_WA_ACCESS_TOKEN).',
      };
    }

    const resp = await fetchImpl(
      `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: toPhone.replace(/\D/g, ''),
          type: 'text',
          text: { body: messageText },
        }),
      }
    );

    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        status: 'failed',
        channel: 'whatsapp_meta',
        providerMessageId: null,
        errorMessage: json?.error?.message || `Meta Cloud API error (${resp.status})`,
      };
    }

    return {
      status: 'sent',
      channel: 'whatsapp_meta',
      providerMessageId: json?.messages?.[0]?.id || null,
      errorMessage: null,
    };
  }

  return {
    status: 'simulated',
    channel: 'whatsapp_simulated',
    providerMessageId: `wa_sim_${Date.now()}`,
    errorMessage: null,
  };
}

async function dispatchSms(smsProvider, toPhone, messageText, fetchImpl = fetch) {
  if (smsProvider === 'twilio') {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const from = process.env.TWILIO_SMS_FROM;
    if (!sid || !token || !from) {
      return {
        status: 'failed',
        channel: 'sms_twilio',
        providerMessageId: null,
        errorMessage:
          'Twilio SMS credentials missing (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_SMS_FROM).',
      };
    }

    const body = new URLSearchParams({
      From: from,
      To: toPhone,
      Body: messageText,
    });
    const auth = Buffer.from(`${sid}:${token}`).toString('base64');
    const resp = await fetchImpl(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
      }
    );
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        status: 'failed',
        channel: 'sms_twilio',
        providerMessageId: null,
        errorMessage: json.message || `Twilio SMS error (${resp.status})`,
      };
    }
    return {
      status: 'sent',
      channel: 'sms_twilio',
      providerMessageId: json.sid || null,
      errorMessage: null,
    };
  }

  if (smsProvider === 'fast2sms') {
    const apiKey = process.env.FAST2SMS_API_KEY;
    if (!apiKey) {
      return {
        status: 'failed',
        channel: 'sms_fast2sms',
        providerMessageId: null,
        errorMessage: 'Fast2SMS API key missing (FAST2SMS_API_KEY).',
      };
    }
    const digits = toPhone.replace(/\D/g, '').slice(-10);
    const resp = await fetchImpl('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        route: 'q',
        message: messageText,
        numbers: digits,
      }),
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || json.return === false) {
      const errMsg = Array.isArray(json.message)
        ? json.message.join(' ')
        : json.message;
      return {
        status: 'failed',
        channel: 'sms_fast2sms',
        providerMessageId: null,
        errorMessage: errMsg || `Fast2SMS error (${resp.status})`,
      };
    }
    return {
      status: 'sent',
      channel: 'sms_fast2sms',
      providerMessageId: json.request_id || null,
      errorMessage: null,
    };
  }

  return {
    status: 'simulated',
    channel: 'sms_simulated',
    providerMessageId: `sms_sim_${Date.now()}`,
    errorMessage: null,
  };
}

async function insertMessageLog(
  db,
  { customer, fromPhone, triggerType, result, messageText, batchId }
) {
  const inserted = await db.run(
    `INSERT INTO message_logs (
      customer_id, customer_name, phone, from_phone, trigger_type, channel,
      status, message_text, provider_message_id, error_message, alert_batch_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [
      customer.id,
      customer.name,
      customer.phone,
      fromPhone || '+919000394494',
      triggerType,
      result.channel,
      result.status,
      messageText,
      result.providerMessageId,
      result.errorMessage,
      batchId || '',
    ]
  );

  const row = await db.get('SELECT * FROM message_logs WHERE id = ?', [inserted.id]);

  return {
    ...row,
    whatsapp_link: buildWhatsAppLink(row.phone, row.message_text),
    sms_link: buildSmsLink(row.phone, row.message_text),
  };
}

/**
 * Counts how many automatic limit-alert batches were sent today for a customer.
 */
export async function getDailyLimitAlertCountToday(db, customerId) {
  const row = await db.get(
    `SELECT COUNT(DISTINCT CASE WHEN alert_batch_id <> '' THEN alert_batch_id ELSE CAST(id AS TEXT) END) AS cnt
     FROM message_logs
     WHERE customer_id = ?
       AND trigger_type IN ('limit_reached', 'limit_exceeded')
       AND ${db.localDateExpr('created_at')} = ${db.todayDateExpr()}`,
    [customerId]
  );
  return Number(row?.cnt || 0);
}

/**
 * Returns true if the customer can still receive an automatic limit alert today
 * under the shop's daily_alert_limit (default: 5 times per day).
 */
export async function canSendDailyLimitAlertToday(db, customerId) {
  const settings = await getShopSettings(db);
  const maxPerDay = Math.max(1, Number(settings?.daily_alert_limit) || 5);
  return (await getDailyLimitAlertCountToday(db, customerId)) < maxPerDay;
}

/**
 * Checks whether at least one automatic limit alert was already logged today.
 */
export async function hasDailyLimitAlertSentToday(db, customerId) {
  return (await getDailyLimitAlertCountToday(db, customerId)) > 0;
}

/**
 * Sends and logs credit alerts across WhatsApp and/or SMS:
 * - If customer has WhatsApp & SMS: sends BOTH.
 * - If customer does NOT have WhatsApp: sends SMS automatically.
 * - If WhatsApp delivery fails on a live API: auto-falls back to SMS.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {object} params
 */
export async function sendAndLogMessage(
  db,
  { customer, triggerType, customMessage, itemsText, amount, fetchImpl }
) {
  const settings = await getShopSettings(db);
  const fromPhone = settings.owner_phone || '+919000394494';

  let messageText;
  if (customMessage && customMessage.trim()) {
    messageText = customMessage.trim();
  } else if (triggerType === 'purchase_receipt') {
    messageText = renderMessageTemplate(settings.purchase_template, {
      name: customer.name,
      shopName: settings.shop_name,
      balance: customer.current_balance,
      limit: customer.credit_limit,
      ownerPhone: fromPhone,
      itemsText: itemsText || 'Items',
      amount: amount || 0,
    });
  } else {
    const baseText = renderMessageTemplate(settings.message_template, {
      name: customer.name,
      shopName: settings.shop_name,
      balance: customer.current_balance,
      limit: customer.credit_limit,
      ownerPhone: fromPhone,
      itemsText: itemsText || '',
      amount: amount || 0,
    });
    if (
      itemsText &&
      (triggerType === 'limit_reached' || triggerType === 'limit_exceeded')
    ) {
      messageText = `కొన్న వస్తువులు / Items bought: ${itemsText} (${formatINR(amount || 0)})\n\n${baseText}`;
    } else {
      messageText = baseText;
    }
  }

  const waEnabled = customer.has_whatsapp !== undefined ? Boolean(customer.has_whatsapp) : true;
  const smsEnabled = customer.has_sms !== undefined ? Boolean(customer.has_sms) : true;

  const waProvider = settings.messaging_provider || 'simulated';
  const smsProvider = settings.sms_provider || 'simulated';

  const logs = [];
  const batchId = crypto.randomUUID();
  let waFailed = false;

  if (waEnabled) {
    let waResult;
    try {
      waResult = await dispatchWhatsApp(waProvider, customer.phone, messageText, fetchImpl);
    } catch (err) {
      waResult = {
        status: 'failed',
        channel: waProvider === 'simulated' ? 'whatsapp_simulated' : `whatsapp_${waProvider}`,
        providerMessageId: null,
        errorMessage: err instanceof Error ? err.message : 'Network error sending WhatsApp',
      };
    }
    if (waResult.status === 'failed') waFailed = true;
    logs.push(
      await insertMessageLog(db, {
        customer,
        fromPhone,
        triggerType,
        result: waResult,
        messageText,
        batchId,
      })
    );
  }

  // Send SMS if customer has SMS enabled, OR has no WhatsApp, OR WhatsApp failed
  if (smsEnabled || !waEnabled || waFailed) {
    let smsResult;
    try {
      smsResult = await dispatchSms(smsProvider, customer.phone, messageText, fetchImpl);
    } catch (err) {
      smsResult = {
        status: 'failed',
        channel: smsProvider === 'simulated' ? 'sms_simulated' : `sms_${smsProvider}`,
        providerMessageId: null,
        errorMessage: err instanceof Error ? err.message : 'Network error sending SMS',
      };
    }
    logs.push(
      await insertMessageLog(db, {
        customer,
        fromPhone,
        triggerType,
        result: smsResult,
        messageText,
        batchId,
      })
    );
  }

  const primary = logs[0];
  return {
    ...primary,
    logs,
    channels_sent: logs.map((l) => l.channel),
    whatsapp_link: waEnabled ? buildWhatsAppLink(customer.phone, messageText) : null,
    sms_link: buildSmsLink(customer.phone, messageText),
  };
}

/**
 * Runs the daily once-per-day limit alert sweep across all customers who are
 * currently at or over their credit limit and have not received today's alert yet.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {typeof fetch} [fetchImpl]
 */
export async function runDailyLimitAlerts(db, fetchImpl) {
  const candidates = await db.all(
    `SELECT *
     FROM customers
     WHERE auto_alert_enabled = 1
       AND current_balance >= credit_limit
       AND current_balance > 0`
  );

  const results = [];
  for (const customer of candidates) {
    if (!(await canSendDailyLimitAlertToday(db, customer.id))) {
      continue;
    }
    const triggerType =
      Number(customer.current_balance) > Number(customer.credit_limit)
        ? 'limit_exceeded'
        : 'limit_reached';
    const sent = await sendAndLogMessage(db, {
      customer,
      triggerType,
      fetchImpl,
    });
    results.push({ customer_id: customer.id, customer_name: customer.name, message: sent });
  }

  return {
    checked: candidates.length,
    sent_count: results.length,
    results,
  };
}
