import { Router } from 'express';
import { runDailyLimitAlerts, sendAndLogMessage } from '../services/messaging.js';
import { buildSmsLink, buildWhatsAppLink } from '../utils/format.js';

export function createMessagesRouter(db, options = {}) {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
      const rows = (
        await db.all(
          'SELECT * FROM message_logs ORDER BY created_at DESC, id DESC LIMIT ?',
          [limit]
        )
      ).map((row) => ({
        ...row,
        whatsapp_link: buildWhatsAppLink(row.phone, row.message_text),
        sms_link: buildSmsLink(row.phone, row.message_text),
      }));
      res.json({ messages: rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/remind/:customerId', async (req, res, next) => {
    try {
      const customerId = Number(req.params.customerId);
      if (!Number.isInteger(customerId) || customerId <= 0) {
        return res.status(400).json({ error: 'Invalid customer ID.' });
      }

      const customer = await db.get('SELECT * FROM customers WHERE id = ?', [customerId]);
      if (!customer) {
        return res.status(404).json({ error: 'Customer not found.' });
      }

      const customMessage =
        typeof req.body?.message === 'string' ? req.body.message.slice(0, 1000) : '';

      const message = await sendAndLogMessage(db, {
        customer,
        triggerType: 'manual_reminder',
        customMessage,
        fetchImpl: options.fetchImpl,
      });

      res.status(201).json({ message });
    } catch (err) {
      next(err);
    }
  });

  router.post('/run-daily', async (_req, res, next) => {
    try {
      const summary = await runDailyLimitAlerts(db, options.fetchImpl);
      res.json(summary);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
