import {
  buildSmsLink,
  buildWhatsAppLink,
  renderMessageTemplate,
} from '../utils/format.js';

/**
 * Returns the active shop & messaging settings row.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function getShopSettings(db) {
  return db.prepare('SELECT * FROM shop_settings WHERE id = 1').get();
}

/**
 * Checks whether WhatsApp and SMS provider env vars are configured.
 */
export function getProviderReadiness() {
  return {
    whatsapp: {
      simulated: { configured: true, label: 'Simulated Log (Demo / Offline)' },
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
    },
    sms: {
      simulated: { configured: true, label: 'Simulated SMS Log (Demo / Offline)' },
      twilio_sms: {
        configured: Boolean(
          process.env.TWILIO_ACCOUNT_SID &&
            process.env.TWILIO_AUTH_TOKEN &&
            process.env.TWILIO_SMS_FROM
        ),
        label: 'Twilio SMS API',
        requiredEnv: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_SMS_FROM'],
      },
      fast2sms: {
        configured: Boolean(process.env.FAST2SMS_API_KEY),
        label: 'Fast2SMS (India)',
        requiredEnv: ['FAST2SMS_API_KEY'],
      },
    },
  };
}

/**
 * Dispatches a WhatsApp message via the configured WhatsApp provider.
 */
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
          'Twilio WhatsApp credentials missing (set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM).',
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
        errorMessage: json.message || `Twilio WhatsApp API error (${resp.status})`,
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
          'Meta WhatsApp credentials missing (set META_WA_PHONE_NUMBER_ID and META_WA_ACCESS_TOKEN).',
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

/**
 * Dispatches an SMS message via the configured SMS provider.
 */
async function dispatchSms(smsProvider, toPhone, messageText, fetchImpl = fetch) {
  if (smsProvider === 'twilio_sms') {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const from = process.env.TWILIO_SMS_FROM;
    if (!sid || !token || !from) {
      return {
        status: 'failed',
        channel: 'sms_twilio',
        providerMessageId: null,
        errorMessage:
          'Twilio SMS credentials missing (set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_SMS_FROM).',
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
        errorMessage: json.message || `Twilio SMS API error (${resp.status})`,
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
        errorMessage: 'Fast2SMS API key missing (set FAST2SMS_API_KEY).',
      };
    }

    const localDigits = toPhone.replace(/\D/g, '').slice(-10);
    const resp = await fetchImpl('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        route: 'q',
        message: messageText,
        flash: 0,
        numbers: localDigits,
      }),
    });

    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || json.return === false) {
      return {
        status: 'failed',
        channel: 'sms_fast2sms',
        providerMessageId: null,
        errorMessage:
          (Array.isArray(json.message) ? json.message.join(', ') : json.message) ||
          `Fast2SMS API error (${resp.status})`,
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

function insertMessageLog(db, { customer, triggerType, messageText, result }) {
  const info = db
    .prepare(
      `INSERT INTO message_logs (
        customer_id, customer_name, phone, trigger_type, channel,
        status, message_text, provider_message_id, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      customer.id,
      customer.name,
      customer.phone,
      triggerType,
      result.channel,
      result.status,
      messageText,
      result.providerMessageId,
      result.errorMessage
    );

  const row = db
    .prepare('SELECT * FROM message_logs WHERE id = ?')
    .get(info.lastInsertRowid);

  return {
    ...row,
    whatsapp_link: buildWhatsAppLink(row.phone, row.message_text),
    sms_link: buildSmsLink(row.phone, row.message_text),
  };
}

/**
 * Formats, sends via WhatsApp + SMS according to delivery_mode and customer.has_whatsapp,
 * and logs each channel attempt.
 *
 * Modes:
 * - "both": Send BOTH WhatsApp and SMS if customer has WhatsApp; if WhatsApp is missing/fails, SMS still sends.
 * - "whatsapp_fallback_sms": Send WhatsApp first; if customer has no WhatsApp or WhatsApp fails, auto-send SMS.
 * - "whatsapp_only": Send WhatsApp if customer has WhatsApp; otherwise auto-fallback to SMS.
 * - "sms_only": Send SMS only.
 */
export async function sendAndLogMessage(
  db,
  { customer, triggerType, customMessage, fetchImpl }
) {
  const settings = getShopSettings(db);
  const messageText =
    customMessage && customMessage.trim()
      ? customMessage.trim()
      : renderMessageTemplate(settings.message_template, {
          name: customer.name,
          shopName: settings.shop_name,
          balance: customer.current_balance,
          limit: customer.credit_limit,
          ownerPhone: settings.owner_phone,
        });

  const waProvider = settings.messaging_provider || 'simulated';
  const smsProvider = settings.sms_provider || 'simulated';
  const deliveryMode = settings.delivery_mode || 'both';
  const hasWhatsApp = customer.has_whatsapp === undefined ? true : Boolean(customer.has_whatsapp);

  const logs = [];
  let waFailed = false;

  const shouldTryWhatsApp = hasWhatsApp && deliveryMode !== 'sms_only';
  if (shouldTryWhatsApp) {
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
    waFailed = waResult.status === 'failed';
    logs.push(insertMessageLog(db, { customer, triggerType, messageText, result: waResult }));
  }

  const shouldSendSms =
    deliveryMode === 'both' ||
    deliveryMode === 'sms_only' ||
    !hasWhatsApp ||
    (deliveryMode === 'whatsapp_fallback_sms' && waFailed) ||
    (deliveryMode === 'whatsapp_only' && waFailed);

  if (shouldSendSms) {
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
    logs.push(insertMessageLog(db, { customer, triggerType, messageText, result: smsResult }));
  }

  const primary = logs.find((l) => l.status !== 'failed') || logs[0];
  return {
    ...primary,
    logs,
    whatsapp_link: hasWhatsApp ? buildWhatsAppLink(customer.phone, messageText) : null,
    sms_link: buildSmsLink(customer.phone, messageText),
  };
}
