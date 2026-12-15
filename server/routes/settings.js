import { Router } from 'express';
import { MESSAGE_TEMPLATES, PURCHASE_TEMPLATES } from '../db.js';
import { getProviderReadiness, getShopSettings } from '../services/messaging.js';
import { normalizePhone } from '../utils/format.js';

const ALLOWED_PROVIDERS = new Set(['simulated', 'twilio', 'meta_cloud']);
const ALLOWED_SMS_PROVIDERS = new Set(['simulated', 'twilio', 'fast2sms']);
const ALLOWED_LANGUAGES = new Set(['bilingual', 'english', 'telugu']);

function sanitizeSettings(row) {
  if (!row) return null;
  const { pin_hash: _pinHash, session_secret: _sessionSecret, ...safe } = row;
  return {
    ...safe,
    daily_alert_limit: Number(safe.daily_alert_limit || 5),
    alert_on_subsequent_credit: Boolean(safe.alert_on_subsequent_credit),
    daily_auto_reminder:
      safe.daily_auto_reminder !== undefined ? Boolean(safe.daily_auto_reminder) : true,
    auto_send_on_purchase:
      safe.auto_send_on_purchase !== undefined ? Boolean(safe.auto_send_on_purchase) : true,
  };
}

export function createSettingsRouter(db) {
  const router = Router();

  router.get('/', async (_req, res, next) => {
    try {
      const settings = await getShopSettings(db);
      res.json({
        settings: sanitizeSettings(settings),
        providers: getProviderReadiness(),
        templates: MESSAGE_TEMPLATES,
        purchase_templates: PURCHASE_TEMPLATES,
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/', async (req, res, next) => {
    try {
      const current = await getShopSettings(db);
      const body = req.body || {};

      const shopName =
        body.shop_name !== undefined
          ? String(body.shop_name).trim().slice(0, 100)
          : current.shop_name;
      if (!shopName) {
        return res.status(400).json({ error: 'Shop name cannot be empty.' });
      }

      const ownerName =
        body.owner_name !== undefined
          ? String(body.owner_name).trim().slice(0, 100)
          : current.owner_name;

      let ownerPhone = current.owner_phone;
      if (body.owner_phone !== undefined) {
        const trimmed = String(body.owner_phone).trim();
        if (!trimmed) {
          ownerPhone = '';
        } else {
          const normalized = normalizePhone(trimmed);
          if (!normalized) {
            return res.status(400).json({ error: 'Invalid shop owner phone number.' });
          }
          ownerPhone = normalized;
        }
      }

      const messagingProvider =
        body.messaging_provider !== undefined
          ? String(body.messaging_provider)
          : current.messaging_provider;
      if (!ALLOWED_PROVIDERS.has(messagingProvider)) {
        return res.status(400).json({ error: 'Invalid WhatsApp messaging provider.' });
      }

      const smsProvider =
        body.sms_provider !== undefined
          ? String(body.sms_provider)
          : current.sms_provider || 'simulated';
      if (!ALLOWED_SMS_PROVIDERS.has(smsProvider)) {
        return res.status(400).json({ error: 'Invalid SMS provider.' });
      }

      const messageLanguage =
        body.message_language !== undefined
          ? String(body.message_language)
          : current.message_language || 'bilingual';
      if (!ALLOWED_LANGUAGES.has(messageLanguage)) {
        return res.status(400).json({ error: 'Invalid message language.' });
      }

      const alertOnSubsequent =
        body.alert_on_subsequent_credit !== undefined
          ? body.alert_on_subsequent_credit
            ? 1
            : 0
          : current.alert_on_subsequent_credit;

      const dailyAutoReminder =
        body.daily_auto_reminder !== undefined
          ? body.daily_auto_reminder
            ? 1
            : 0
          : current.daily_auto_reminder ?? 1;

      const autoSendOnPurchase =
        body.auto_send_on_purchase !== undefined
          ? body.auto_send_on_purchase
            ? 1
            : 0
          : current.auto_send_on_purchase ?? 1;

      const rawDailyLimit =
        body.daily_alert_limit !== undefined
          ? Number(body.daily_alert_limit)
          : Number(current.daily_alert_limit ?? 5);
      if (!Number.isInteger(rawDailyLimit) || rawDailyLimit < 1 || rawDailyLimit > 10) {
        return res
          .status(400)
          .json({ error: 'Daily alert limit must be a whole number between 1 and 10.' });
      }

      const messageTemplate =
        body.message_template !== undefined
          ? String(body.message_template).trim().slice(0, 1200)
          : current.message_template;
      if (!messageTemplate) {
        return res.status(400).json({ error: 'Message template cannot be empty.' });
      }

      const purchaseTemplate =
        body.purchase_template !== undefined
          ? String(body.purchase_template).trim().slice(0, 1200)
          : current.purchase_template;
      if (!purchaseTemplate) {
        return res.status(400).json({ error: 'Purchase message template cannot be empty.' });
      }

      await db.run(
        `UPDATE shop_settings
         SET shop_name = ?,
             owner_name = ?,
             owner_phone = ?,
             messaging_provider = ?,
             sms_provider = ?,
             message_language = ?,
             alert_on_subsequent_credit = ?,
             daily_auto_reminder = ?,
             daily_alert_limit = ?,
             auto_send_on_purchase = ?,
             message_template = ?,
             purchase_template = ?,
             updated_at = ${db.nowExpr()}
         WHERE id = 1`,
        [
          shopName,
          ownerName,
          ownerPhone,
          messagingProvider,
          smsProvider,
          messageLanguage,
          alertOnSubsequent,
          dailyAutoReminder,
          rawDailyLimit,
          autoSendOnPurchase,
          messageTemplate,
          purchaseTemplate,
        ]
      );

      const updated = await getShopSettings(db);
      res.json({
        settings: sanitizeSettings(updated),
        providers: getProviderReadiness(),
        templates: MESSAGE_TEMPLATES,
        purchase_templates: PURCHASE_TEMPLATES,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
