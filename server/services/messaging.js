import { buildWhatsAppLink, renderMessageTemplate } from '../utils/format.js';

/**
 * Returns the active shop & messaging settings row.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function getShopSettings(db) {
  return db.prepare('SELECT * FROM shop_settings WHERE id = 1').get();
}

/**
 * Checks whether Twilio env vars are configured.
 */
export function getProviderReadiness() {
  return {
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
  };
}

/**
 * Dispatches a WhatsApp message via the configured provider (or logs it in simulated mode).
 * @param {string} provider
 * @param {string} toPhone
 * @param {string} messageText
 * @param {typeof fetch} [fetchImpl]
 */
async function dispatchToProvider(provider, toPhone, messageText, fetchImpl = fetch) {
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
          'Twilio credentials missing (set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM).',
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
        errorMessage: json.message || `Twilio API error (${resp.status})`,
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

  // Default: simulated mode
  return {
    status: 'simulated',
    channel: 'simulated',
    providerMessageId: `sim_${Date.now()}`,
    errorMessage: null,
  };
}

/**
 * Formats, sends, and records a credit alert / reminder message for a customer.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {object} params
 * @param {object} params.customer
 * @param {'limit_reached'|'limit_exceeded'|'manual_reminder'|'test'} params.triggerType
 * @param {string} [params.customMessage]
 * @param {typeof fetch} [params.fetchImpl]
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

  const provider = settings.messaging_provider || 'simulated';
  let result;
  try {
    result = await dispatchToProvider(provider, customer.phone, messageText, fetchImpl);
  } catch (err) {
    result = {
      status: 'failed',
      channel: provider === 'simulated' ? 'simulated' : `whatsapp_${provider}`,
      providerMessageId: null,
      errorMessage: err instanceof Error ? err.message : 'Network error sending message',
    };
  }

  const insert = db.prepare(`
    INSERT INTO message_logs (
      customer_id, customer_name, phone, trigger_type, channel,
      status, message_text, provider_message_id, error_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const info = insert.run(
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
  };
}
