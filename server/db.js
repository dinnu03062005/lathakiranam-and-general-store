import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { hashPin } from './services/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.resolve(__dirname, '..', 'data', 'ledger.db');

const OLD_ENGLISH_TEMPLATE =
  'Namaste {name}, your credit balance at {shop_name} has reached {balance} (limit: {limit}). Please pay your dues at your convenience. Thank you!';

export const MESSAGE_TEMPLATES = {
  bilingual:
    'నమస్తే {name} గారు, {shop_name} వద్ద మీ ఖాతా బకాయి {balance} కు చేరింది (పరిమితి: {limit}). దయచేసి వీలైనప్పుడు చెల్లించగలరు. ధన్యవాదాలు!\n\nNamaste {name}, your credit balance at {shop_name} has reached {balance} (limit: {limit}). Please pay your dues at your convenience. Thank you!',
  english: OLD_ENGLISH_TEMPLATE,
  telugu:
    'నమస్తే {name} గారు, {shop_name} వద్ద మీ ఖాతా బకాయి {balance} కు చేరింది (పరిమితి: {limit}). దయచేసి వీలైనప్పుడు చెల్లించగలరు. ధన్యవాదాలు!',
};

const DEFAULT_TEMPLATE = MESSAGE_TEMPLATES.bilingual;

/**
 * Opens the SQLite database, ensures schema exists, and returns the instance.
 * @param {string} [dbPath]
 * @returns {DatabaseSync}
 */
export function initDatabase(dbPath) {
  const resolvedPath = dbPath || process.env.DB_PATH || DEFAULT_DB_PATH;

  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (resolvedPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      area TEXT NOT NULL DEFAULT '',
      credit_limit REAL NOT NULL CHECK (credit_limit >= 0),
      current_balance REAL NOT NULL DEFAULT 0 CHECK (current_balance >= 0),
      auto_alert_enabled INTEGER NOT NULL DEFAULT 1,
      has_whatsapp INTEGER NOT NULL DEFAULT 1,
      has_sms INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('credit', 'payment')),
      amount REAL NOT NULL CHECK (amount > 0),
      description TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL DEFAULT '[]',
      balance_after REAL NOT NULL CHECK (balance_after >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_transactions_customer_created
      ON transactions (customer_id, created_at DESC, id DESC);

    CREATE INDEX IF NOT EXISTS idx_transactions_created
      ON transactions (created_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS message_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      customer_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      trigger_type TEXT NOT NULL CHECK (trigger_type IN ('limit_reached', 'limit_exceeded', 'manual_reminder', 'test')),
      channel TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('simulated', 'sent', 'failed')),
      message_text TEXT NOT NULL,
      provider_message_id TEXT,
      error_message TEXT,
      alert_batch_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_message_logs_created
      ON message_logs (created_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS shop_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      shop_name TEXT NOT NULL DEFAULT 'Gram Kirana & General Store',
      owner_name TEXT NOT NULL DEFAULT 'Shopkeeper',
      owner_phone TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'INR',
      messaging_provider TEXT NOT NULL DEFAULT 'simulated',
      sms_provider TEXT NOT NULL DEFAULT 'simulated',
      message_language TEXT NOT NULL DEFAULT 'bilingual',
      alert_on_subsequent_credit INTEGER NOT NULL DEFAULT 1,
      daily_auto_reminder INTEGER NOT NULL DEFAULT 1,
      daily_alert_limit INTEGER NOT NULL DEFAULT 5,
      message_template TEXT NOT NULL DEFAULT '${DEFAULT_TEMPLATE.replace(/'/g, "''")}',
      pin_hash TEXT NOT NULL DEFAULT '',
      session_secret TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const customerColumns = db.prepare('PRAGMA table_info(customers)').all();
  if (!customerColumns.some((col) => col.name === 'has_whatsapp')) {
    db.exec(`ALTER TABLE customers ADD COLUMN has_whatsapp INTEGER NOT NULL DEFAULT 1;`);
  }
  if (!customerColumns.some((col) => col.name === 'has_sms')) {
    db.exec(`ALTER TABLE customers ADD COLUMN has_sms INTEGER NOT NULL DEFAULT 1;`);
  }

  const txColumns = db.prepare('PRAGMA table_info(transactions)').all();
  if (!txColumns.some((col) => col.name === 'items_json')) {
    db.exec(`ALTER TABLE transactions ADD COLUMN items_json TEXT NOT NULL DEFAULT '[]';`);
  }

  const msgColumns = db.prepare('PRAGMA table_info(message_logs)').all();
  if (!msgColumns.some((col) => col.name === 'alert_batch_id')) {
    db.exec(`ALTER TABLE message_logs ADD COLUMN alert_batch_id TEXT NOT NULL DEFAULT '';`);
  }

  const settingsColumns = db.prepare('PRAGMA table_info(shop_settings)').all();
  if (!settingsColumns.some((col) => col.name === 'message_language')) {
    db.exec(
      `ALTER TABLE shop_settings ADD COLUMN message_language TEXT NOT NULL DEFAULT 'bilingual';`
    );
  }
  if (!settingsColumns.some((col) => col.name === 'sms_provider')) {
    db.exec(
      `ALTER TABLE shop_settings ADD COLUMN sms_provider TEXT NOT NULL DEFAULT 'simulated';`
    );
  }
  if (!settingsColumns.some((col) => col.name === 'daily_auto_reminder')) {
    db.exec(
      `ALTER TABLE shop_settings ADD COLUMN daily_auto_reminder INTEGER NOT NULL DEFAULT 1;`
    );
  }
  if (!settingsColumns.some((col) => col.name === 'daily_alert_limit')) {
    db.exec(
      `ALTER TABLE shop_settings ADD COLUMN daily_alert_limit INTEGER NOT NULL DEFAULT 5;`
    );
  }
  if (!settingsColumns.some((col) => col.name === 'pin_hash')) {
    db.exec(`ALTER TABLE shop_settings ADD COLUMN pin_hash TEXT NOT NULL DEFAULT '';`);
  }
  if (!settingsColumns.some((col) => col.name === 'session_secret')) {
    db.exec(`ALTER TABLE shop_settings ADD COLUMN session_secret TEXT NOT NULL DEFAULT '';`);
  }

  db.prepare(
    `INSERT OR IGNORE INTO shop_settings (id, messaging_provider) VALUES (1, ?)`
  ).run(process.env.MESSAGING_PROVIDER || 'simulated');

  const currentSettings = db
    .prepare('SELECT pin_hash, session_secret FROM shop_settings WHERE id = 1')
    .get();

  if (!currentSettings.session_secret) {
    db.prepare('UPDATE shop_settings SET session_secret = ? WHERE id = 1').run(
      crypto.randomBytes(32).toString('hex')
    );
  }

  if (!currentSettings.pin_hash && process.env.SHOP_PIN) {
    db.prepare('UPDATE shop_settings SET pin_hash = ? WHERE id = 1').run(
      hashPin(process.env.SHOP_PIN.trim())
    );
  }

  // Upgrade unmodified legacy English-only default template to Telugu + English bilingual
  db.prepare(
    `UPDATE shop_settings
     SET message_template = ?, message_language = 'bilingual'
     WHERE id = 1 AND message_template = ?`
  ).run(DEFAULT_TEMPLATE, OLD_ENGLISH_TEMPLATE);

  return db;
}

/**
 * Seeds sample village customers if the database is completely empty.
 * Helps first-time users see how the ledger and alerts look right away.
 * @param {DatabaseSync} db
 */
export function seedDemoDataIfEmpty(db) {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM customers').get();
  if (count > 0) return;

  const insertCustomer = db.prepare(`
    INSERT INTO customers (name, phone, area, credit_limit, current_balance, auto_alert_enabled, notes)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `);
  const insertTx = db.prepare(`
    INSERT INTO transactions (customer_id, type, amount, description, items_json, balance_after, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertMsg = db.prepare(`
    INSERT INTO message_logs (customer_id, customer_name, phone, trigger_type, channel, status, message_text)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const nowIso = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const yesterdayIso = new Date(Date.now() - 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');

  db.exec('BEGIN');
  try {
    const ramesh = insertCustomer.run(
      'Ramesh Kumar',
      '+919876543210',
      'East Panchayat Ward',
      1500,
      1550,
      'Monthly groceries & ration'
    );
    insertTx.run(
      ramesh.lastInsertRowid,
      'credit',
      950,
      'Rice (10 kg) ₹600, Dal (2 kg) ₹220, Cooking Oil (1 L) ₹130',
      JSON.stringify([
        { name: 'Rice', qty: '10 kg', price: 600 },
        { name: 'Dal', qty: '2 kg', price: 220 },
        { name: 'Cooking Oil', qty: '1 L', price: 130 },
      ]),
      950,
      yesterdayIso
    );
    insertTx.run(
      ramesh.lastInsertRowid,
      'credit',
      600,
      'Sugar (5 kg) ₹240, Tea Powder (500 g) ₹210, Bath Soap (5 pcs) ₹150',
      JSON.stringify([
        { name: 'Sugar', qty: '5 kg', price: 240 },
        { name: 'Tea Powder', qty: '500 g', price: 210 },
        { name: 'Bath Soap', qty: '5 pcs', price: 150 },
      ]),
      1550,
      nowIso
    );
    insertMsg.run(
      ramesh.lastInsertRowid,
      'Ramesh Kumar',
      '+919876543210',
      'limit_exceeded',
      'simulated',
      'simulated',
      'Namaste Ramesh Kumar, your credit balance at Gram Kirana & General Store has reached ₹1,550 (limit: ₹1,500). Please pay your dues at your convenience. Thank you!'
    );

    const sunita = insertCustomer.run(
      'Sunita Devi',
      '+919811223344',
      'Near Primary School',
      2000,
      1650,
      'Pays every Friday'
    );
    insertTx.run(
      sunita.lastInsertRowid,
      'credit',
      2150,
      'Wheat Flour (20 kg) ₹900, Spices Pack ₹450, Milk & Curd ₹800',
      JSON.stringify([
        { name: 'Wheat Flour', qty: '20 kg', price: 900 },
        { name: 'Spices Pack', qty: '1 set', price: 450 },
        { name: 'Milk & Curd', qty: 'Daily', price: 800 },
      ]),
      2150,
      yesterdayIso
    );
    insertTx.run(
      sunita.lastInsertRowid,
      'payment',
      500,
      'Partial cash payment',
      '[]',
      1650,
      nowIso
    );

    const mahesh = insertCustomer.run(
      'Mahesh Patel',
      '+919755443322',
      'Bus Stand Road',
      1000,
      420,
      'Tea stall supplies'
    );
    insertTx.run(
      mahesh.lastInsertRowid,
      'credit',
      420,
      'Milk Packets (6 L) ₹330, Sugar (2 kg) ₹90',
      JSON.stringify([
        { name: 'Milk Packets', qty: '6 L', price: 330 },
        { name: 'Sugar', qty: '2 kg', price: 90 },
      ]),
      420,
      nowIso
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
