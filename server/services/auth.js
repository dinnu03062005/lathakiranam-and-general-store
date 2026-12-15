import crypto from 'node:crypto';

export const SESSION_COOKIE_NAME = 'gramkhata_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Validates a Shopkeeper PIN (4 to 20 characters, no whitespace-only).
 * @param {string} pin
 */
export function validatePinFormat(pin) {
  if (typeof pin !== 'string') return false;
  const trimmed = pin.trim();
  return trimmed.length >= 4 && trimmed.length <= 20;
}

/**
 * Hashes a PIN using Node's built-in scrypt with a random 16-byte salt.
 * @param {string} pin
 * @returns {string}
 */
export function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(pin), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Verifies a plaintext PIN against a stored `salt:hash` string.
 * @param {string} pin
 * @param {string} storedHash
 * @returns {boolean}
 */
export function verifyPin(pin, storedHash) {
  if (!storedHash || typeof storedHash !== 'string' || !storedHash.includes(':')) {
    return false;
  }
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(String(pin), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Signs a session token valid for 7 days using HMAC-SHA256.
 * @param {string} secret
 * @returns {string}
 */
export function createSessionToken(secret) {
  const payload = Buffer.from(
    JSON.stringify({ iat: Date.now(), exp: Date.now() + SESSION_TTL_MS })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/**
 * Verifies a signed session token and checks expiry.
 * @param {string} token
 * @param {string} secret
 * @returns {boolean}
 */
export function verifySessionToken(token, secret) {
  if (!token || !secret || typeof token !== 'string') return false;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return false;

  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return false;

  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Number.isFinite(parsed.exp) && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

/**
 * Parses Cookie header into a key/value map.
 * @param {import('express').Request} req
 */
export function parseCookies(req) {
  const header = req.headers?.cookie;
  const cookies = {};
  if (!header || typeof header !== 'string') return cookies;
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

export async function getSessionSecret(db) {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  const row = await db.get('SELECT session_secret FROM shop_settings WHERE id = 1');
  return row?.session_secret || '';
}

export async function isRequestAuthenticated(req, db) {
  const cookies = parseCookies(req);
  const bearer = req.headers?.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : '';
  const token = cookies[SESSION_COOKIE_NAME] || bearer;
  if (!token) return false;
  const secret = await getSessionSecret(db);
  return verifySessionToken(token, secret);
}

/**
 * Express middleware blocking unauthenticated access to shop ledger APIs.
 */
export function requireAuth(db) {
  return async (req, res, next) => {
    try {
      if (await isRequestAuthenticated(req, db)) {
        return next();
      }
      return res.status(401).json({
        error: 'Shopkeeper PIN required. Please sign in to access your ledger.',
        code: 'AUTH_REQUIRED',
      });
    } catch (err) {
      next(err);
    }
  };
}
