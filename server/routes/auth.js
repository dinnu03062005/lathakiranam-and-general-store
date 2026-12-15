import { Router } from 'express';
import {
  SESSION_COOKIE_NAME,
  createSessionToken,
  getSessionSecret,
  hashPin,
  isRequestAuthenticated,
  requireAuth,
  validatePinFormat,
  verifyPin,
} from '../services/auth.js';

function setSessionCookie(req, res, token) {
  const isHttps =
    req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function createAuthRouter(db) {
  const router = Router();

  router.get('/status', async (req, res, next) => {
    try {
      const row = await db.get('SELECT shop_name, pin_hash FROM shop_settings WHERE id = 1');
      res.json({
        pinConfigured: Boolean(row?.pin_hash),
        authenticated: await isRequestAuthenticated(req, db),
        shopName: row?.shop_name || 'Gram Kirana & General Store',
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/setup', async (req, res, next) => {
    try {
      const row = await db.get('SELECT shop_name, pin_hash FROM shop_settings WHERE id = 1');

      if (row?.pin_hash) {
        return res.status(409).json({
          error: 'Shopkeeper PIN is already configured. Please log in instead.',
        });
      }

      const pin = String(req.body?.pin || '').trim();
      if (!validatePinFormat(pin)) {
        return res
          .status(400)
          .json({ error: 'Shopkeeper PIN must be between 4 and 20 characters.' });
      }

      const shopName =
        typeof req.body?.shop_name === 'string' && req.body.shop_name.trim()
          ? req.body.shop_name.trim().slice(0, 100)
          : row?.shop_name;

      await db.run(
        `UPDATE shop_settings SET pin_hash = ?, shop_name = ?, updated_at = ${db.nowExpr()} WHERE id = 1`,
        [hashPin(pin), shopName]
      );

      const token = createSessionToken(await getSessionSecret(db));
      setSessionCookie(req, res, token);

      res.status(201).json({
        ok: true,
        authenticated: true,
        pinConfigured: true,
        shopName,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const row = await db.get('SELECT shop_name, pin_hash FROM shop_settings WHERE id = 1');

      if (!row?.pin_hash) {
        return res.status(400).json({
          error: 'No Shopkeeper PIN has been set yet. Please complete first-time setup.',
        });
      }

      const pin = String(req.body?.pin || '').trim();
      if (!verifyPin(pin, row.pin_hash)) {
        return res.status(401).json({ error: 'Incorrect Shopkeeper PIN.' });
      }

      const token = createSessionToken(await getSessionSecret(db));
      setSessionCookie(req, res, token);

      res.json({
        ok: true,
        authenticated: true,
        pinConfigured: true,
        shopName: row.shop_name,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.json({ ok: true, authenticated: false });
  });

  router.post('/change-pin', requireAuth(db), async (req, res, next) => {
    try {
      const row = await db.get('SELECT pin_hash FROM shop_settings WHERE id = 1');
      const currentPin = String(req.body?.currentPin || '').trim();
      const newPin = String(req.body?.newPin || '').trim();

      if (row?.pin_hash && !verifyPin(currentPin, row.pin_hash)) {
        return res.status(401).json({ error: 'Current PIN is incorrect.' });
      }
      if (!validatePinFormat(newPin)) {
        return res
          .status(400)
          .json({ error: 'New PIN must be between 4 and 20 characters.' });
      }

      await db.run(
        `UPDATE shop_settings SET pin_hash = ?, updated_at = ${db.nowExpr()} WHERE id = 1`,
        [hashPin(newPin)]
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
