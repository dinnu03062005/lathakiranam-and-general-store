import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { hashPin } from './services/auth.js';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.resolve(__dirname, '..', 'data', 'ledger.db');

const DEFAULT_OWNER_PHONE = '+919000394494';

const OLD_ENGLISH_TEMPLATE =
  'Namaste {name}, your credit balance at {shop_name} has reached {balance} (limit: {limit}). Please pay your dues at your convenience. Thank you!';

export const MESSAGE_TEMPLATES = {
  bilingual:
    'నమస్తే {name} గారు, {shop_name} వద్ద మీ ఖాతా బకాయి {balance} కు చేరింది (పరిమితి: {limit}). దయచేసి వీలైనప్పుడు చెల్లించగలరు. సంప్రదించండి: {phone}. ధన్యవాదాలు!\n\nNamaste {name}, your credit balance at {shop_name} has reached {balance} (limit: {limit}). Please pay your dues at your convenience. From: {phone}. Thank you!',
  english:
    'Namaste {name}, your credit balance at {shop_name} has reached {balance} (limit: {limit}). Please pay your dues at your convenience. From: {phone}. Thank you!',
  telugu:
    'నమస్తే {name} గారు, {shop_name} వద్ద మీ ఖాతా బకాయి {balance} కు చేరింది (పరిమితి: {limit}). దయచేసి వీలైనప్పుడు చెల్లించగలరు. సంప్రదించండి: {phone}. ధన్యవాదాలు!',
};

export const PURCHASE_TEMPLATES = {
  bilingual:
    'నమస్తే {name} గారు, {shop_name} ({phone}) వద్ద మీరు కొన్న వస్తువులు: {items} (బిల్లు: {amount}). మీ మొత్తం ఖాతా బకాయి: {balance} (పరిమితి: {limit}). ధన్యవాదాలు!\n\nNamaste {name}, items bought at {shop_name} ({phone}): {items} (Bill: {amount}). Total balance due: {balance} (Limit: {limit}). Thank you!',
  english:
    'Namaste {name}, items bought at {shop_name} ({phone}): {items} (Bill: {amount}). Total balance due: {balance} (Limit: {limit}). Thank you!',
  telugu:
    'నమస్తే {name} గారు, {shop_name} ({phone}) వద్ద మీరు కొన్న వస్తువులు: {items} (బిల్లు: {amount}). మీ మొత్తం ఖాతా బకాయి: {balance} (పరిమితి: {limit}). ధన్యవాదాలు!',
};

const DEFAULT_TEMPLATE = MESSAGE_TEMPLATES.bilingual;
const DEFAULT_PURCHASE_TEMPLATE = PURCHASE_TEMPLATES.bilingual;

function getSafeTimezone() {
  const tz = process.env.SHOP_TIMEZONE || 'Asia/Kolkata';
  return /^[A-Za-z0-9_/+:-]+$/.test(tz) ? tz : 'Asia/Kolkata';
}

function convertPlaceholders(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

function normalizePgRow(row) {
  if (!row) return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = v instanceof Date ? v.toISOString() : v;
  }
  return out;
}

function createSqliteAdapter(sqliteDb) {
  const tz = getSafeTimezone();
  const adapter = {
    dialect: 'sqlite',
    timezone: tz,
    localDateExpr(col) {
      return `date(${col}, 'localtime')`;
    },
    todayDateExpr() {
      return `date('now', 'localtime')`;
    },
    nowExpr() {
      return `datetime('now')`;
    },
    customLocalTimestampExpr() {
      return `datetime(?, 'utc')`;
    },
    async get(sql, params = []) {
      return sqliteDb.prepare(sql).get(...params);
    },
    async all(sql, params = []) {
      return sqliteDb.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      if (/\bRETURNING\s+id\b/i.test(sql)) {
        const row = sqliteDb.prepare(sql).get(...params);
        return { changes: row ? 1 : 0, id: row?.id ?? null };
      }
      const info = sqliteDb.prepare(sql).run(...params);
      return { changes: info.changes ?? 0, id: info.lastInsertRowid ?? null };
    },
    async exec(sql) {
      sqliteDb.exec(sql);
    },
    async transaction(fn) {
      sqliteDb.exec('BEGIN');
      try {
        const result = await fn(adapter);
        sqliteDb.exec('COMMIT');
        return result;
      } catch (err) {
        sqliteDb.exec('ROLLBACK');
        throw err;
      }
    },
    async close() {
      sqliteDb.close();
    },
  };
  return adapter;
}

function createPostgresAdapter(pool) {
  const tz = getSafeTimezone();

  function makeExecutor(client) {
    return {
      dialect: 'postgres',
      timezone: tz,
      localDateExpr(col) {
        return `to_char((${col}) AT TIME ZONE '${tz}', 'YYYY-MM-DD')`;
      },
      todayDateExpr() {
        return `to_char(NOW() AT TIME ZONE '${tz}', 'YYYY-MM-DD')`;
      },
      nowExpr() {
        return `NOW()`;
      },
      customLocalTimestampExpr() {
        return `(?::timestamp AT TIME ZONE '${tz}')`;
      },
      async get(sql, params = []) {
        const res = await client.query(convertPlaceholders(sql), params);
        return normalizePgRow(res.rows[0]);
      },
      async all(sql, params = []) {
        const res = await client.query(convertPlaceholders(sql), params);
        return res.rows.map(normalizePgRow);
      },
      async run(sql, params = []) {
        const res = await client.query(convertPlaceholders(sql), params);
        return {
          changes: res.rowCount ?? 0,
          id: res.rows?.[0]?.id ?? null,
        };
      },
      async exec(sql) {
        await client.query(sql);
      },
    };
  }

  const rootExecutor = makeExecutor(pool);
  return {
    ...rootExecutor,
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const txExecutor = makeExecutor(client);
        const result = await fn(txExecutor);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

async function initSqliteSchema(db, sqliteDb, resolvedPath) {
  sqliteDb.exec('PRAGMA foreign_keys = ON;');
  if (resolvedPath !== ':memory:') {
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
  }

  await db.exec(`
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
      from_phone TEXT NOT NULL DEFAULT '${DEFAULT_OWNER_PHONE}',
      trigger_type TEXT NOT NULL CHECK (trigger_type IN ('limit_reached', 'limit_exceeded', 'purchase_receipt', 'manual_reminder', 'test')),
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
      owner_phone TEXT NOT NULL DEFAULT '${DEFAULT_OWNER_PHONE}',
      currency TEXT NOT NULL DEFAULT 'INR',
      messaging_provider TEXT NOT NULL DEFAULT 'simulated',
      sms_provider TEXT NOT NULL DEFAULT 'simulated',
      message_language TEXT NOT NULL DEFAULT 'bilingual',
      alert_on_subsequent_credit INTEGER NOT NULL DEFAULT 1,
      daily_auto_reminder INTEGER NOT NULL DEFAULT 1,
      daily_alert_limit INTEGER NOT NULL DEFAULT 1,
      auto_send_on_purchase INTEGER NOT NULL DEFAULT 0,
      message_template TEXT NOT NULL DEFAULT '${DEFAULT_TEMPLATE.replace(/'/g, "''")}',
      purchase_template TEXT NOT NULL DEFAULT '${DEFAULT_PURCHASE_TEMPLATE.replace(/'/g, "''")}',
      pin_hash TEXT NOT NULL DEFAULT '',
      session_secret TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const customerColumns = await db.all('PRAGMA table_info(customers)');
  if (!customerColumns.some((col) => col.name === 'has_whatsapp')) {
    await db.exec(`ALTER TABLE customers ADD COLUMN has_whatsapp INTEGER NOT NULL DEFAULT 1;`);
  }
  if (!customerColumns.some((col) => col.name === 'has_sms')) {
    await db.exec(`ALTER TABLE customers ADD COLUMN has_sms INTEGER NOT NULL DEFAULT 1;`);
  }

  const txColumns = await db.all('PRAGMA table_info(transactions)');
  if (!txColumns.some((col) => col.name === 'items_json')) {
    await db.exec(`ALTER TABLE transactions ADD COLUMN items_json TEXT NOT NULL DEFAULT '[]';`);
  }

  const msgTable = await db.get(
    `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'message_logs'`
  );
  const msgSql = msgTable?.sql || '';
  if (!msgSql.includes('purchase_receipt')) {
    const msgColumns = await db.all('PRAGMA table_info(message_logs)');
    const hasBatch = msgColumns.some((col) => col.name === 'alert_batch_id');
    const hasFrom = msgColumns.some((col) => col.name === 'from_phone');
    await db.exec(`
      PRAGMA foreign_keys = OFF;
      CREATE TABLE message_logs_migrated (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
        customer_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        from_phone TEXT NOT NULL DEFAULT '${DEFAULT_OWNER_PHONE}',
        trigger_type TEXT NOT NULL CHECK (trigger_type IN ('limit_reached', 'limit_exceeded', 'purchase_receipt', 'manual_reminder', 'test')),
        channel TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('simulated', 'sent', 'failed')),
        message_text TEXT NOT NULL,
        provider_message_id TEXT,
        error_message TEXT,
        alert_batch_id TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO message_logs_migrated (
        id, customer_id, customer_name, phone, from_phone, trigger_type, channel,
        status, message_text, provider_message_id, error_message, alert_batch_id, created_at
      )
      SELECT
        id, customer_id, customer_name, phone,
        ${hasFrom ? 'from_phone' : `'${DEFAULT_OWNER_PHONE}'`},
        trigger_type, channel, status, message_text, provider_message_id, error_message,
        ${hasBatch ? 'alert_batch_id' : "''"},
        created_at
      FROM message_logs;
      DROP TABLE message_logs;
      ALTER TABLE message_logs_migrated RENAME TO message_logs;
      CREATE INDEX IF NOT EXISTS idx_message_logs_created ON message_logs (created_at DESC, id DESC);
      PRAGMA foreign_keys = ON;
    `);
  } else {
    const msgColumns = await db.all('PRAGMA table_info(message_logs)');
    if (!msgColumns.some((col) => col.name === 'alert_batch_id')) {
      await db.exec(`ALTER TABLE message_logs ADD COLUMN alert_batch_id TEXT NOT NULL DEFAULT '';`);
    }
    if (!msgColumns.some((col) => col.name === 'from_phone')) {
      await db.exec(
        `ALTER TABLE message_logs ADD COLUMN from_phone TEXT NOT NULL DEFAULT '${DEFAULT_OWNER_PHONE}';`
      );
    }
  }

  const settingsColumns = await db.all('PRAGMA table_info(shop_settings)');
  const missingSettings = [
    ['message_language', "TEXT NOT NULL DEFAULT 'bilingual'"],
    ['sms_provider', "TEXT NOT NULL DEFAULT 'simulated'"],
    ['daily_auto_reminder', 'INTEGER NOT NULL DEFAULT 1'],
    ['daily_alert_limit', 'INTEGER NOT NULL DEFAULT 5'],
    ['auto_send_on_purchase', 'INTEGER NOT NULL DEFAULT 1'],
    ['purchase_template', `TEXT NOT NULL DEFAULT '${DEFAULT_PURCHASE_TEMPLATE.replace(/'/g, "''")}'`],
    ['pin_hash', "TEXT NOT NULL DEFAULT ''"],
    ['session_secret', "TEXT NOT NULL DEFAULT ''"],
  ];
  for (const [colName, colDef] of missingSettings) {
    if (!settingsColumns.some((col) => col.name === colName)) {
      await db.exec(`ALTER TABLE shop_settings ADD COLUMN ${colName} ${colDef};`);
    }
  }
}

async function initPostgresSchema(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS customers (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      area TEXT NOT NULL DEFAULT '',
      credit_limit DOUBLE PRECISION NOT NULL CHECK (credit_limit >= 0),
      current_balance DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (current_balance >= 0),
      auto_alert_enabled INTEGER NOT NULL DEFAULT 1,
      has_whatsapp INTEGER NOT NULL DEFAULT 1,
      has_sms INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id SERIAL PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('credit', 'payment')),
      amount DOUBLE PRECISION NOT NULL CHECK (amount > 0),
      description TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL DEFAULT '[]',
      balance_after DOUBLE PRECISION NOT NULL CHECK (balance_after >= 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_transactions_customer_created
      ON transactions (customer_id, created_at DESC, id DESC);

    CREATE INDEX IF NOT EXISTS idx_transactions_created
      ON transactions (created_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS message_logs (
      id SERIAL PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      customer_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      from_phone TEXT NOT NULL DEFAULT '${DEFAULT_OWNER_PHONE}',
      trigger_type TEXT NOT NULL CHECK (trigger_type IN ('limit_reached', 'limit_exceeded', 'purchase_receipt', 'manual_reminder', 'test')),
      channel TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('simulated', 'sent', 'failed')),
      message_text TEXT NOT NULL,
      provider_message_id TEXT,
      error_message TEXT,
      alert_batch_id TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_message_logs_created
      ON message_logs (created_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS shop_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      shop_name TEXT NOT NULL DEFAULT 'Gram Kirana & General Store',
      owner_name TEXT NOT NULL DEFAULT 'Shopkeeper',
      owner_phone TEXT NOT NULL DEFAULT '${DEFAULT_OWNER_PHONE}',
      currency TEXT NOT NULL DEFAULT 'INR',
      messaging_provider TEXT NOT NULL DEFAULT 'simulated',
      sms_provider TEXT NOT NULL DEFAULT 'simulated',
      message_language TEXT NOT NULL DEFAULT 'bilingual',
      alert_on_subsequent_credit INTEGER NOT NULL DEFAULT 1,
      daily_auto_reminder INTEGER NOT NULL DEFAULT 1,
      daily_alert_limit INTEGER NOT NULL DEFAULT 1,
      auto_send_on_purchase INTEGER NOT NULL DEFAULT 0,
      message_template TEXT NOT NULL DEFAULT '${DEFAULT_TEMPLATE.replace(/'/g, "''")}',
      purchase_template TEXT NOT NULL DEFAULT '${DEFAULT_PURCHASE_TEMPLATE.replace(/'/g, "''")}',
      pin_hash TEXT NOT NULL DEFAULT '',
      session_secret TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE message_logs ADD COLUMN IF NOT EXISTS from_phone TEXT NOT NULL DEFAULT '${DEFAULT_OWNER_PHONE}';
    ALTER TABLE message_logs DROP CONSTRAINT IF EXISTS message_logs_trigger_type_check;
    ALTER TABLE message_logs ADD CONSTRAINT message_logs_trigger_type_check
      CHECK (trigger_type IN ('limit_reached', 'limit_exceeded', 'purchase_receipt', 'manual_reminder', 'test'));
    ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS auto_send_on_purchase INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS purchase_template TEXT NOT NULL DEFAULT '${DEFAULT_PURCHASE_TEMPLATE.replace(/'/g, "''")}';
  `);
}

/**
 * Initializes SQLite (local/tests) or PostgreSQL (when DATABASE_URL is set).
 * @param {string} [dbPath]
 */
export async function initDatabase(dbPath) {
  const databaseUrl = !dbPath ? process.env.DATABASE_URL : '';
  let db;

  if (databaseUrl) {
    const pool = new Pool({
      connectionString: databaseUrl,
      ssl: databaseUrl.includes('localhost') ? false : { rejectUnauthorized: false },
    });
    db = createPostgresAdapter(pool);
    await initPostgresSchema(db);
  } else {
    const { DatabaseSync } = await import('node:sqlite');
    const resolvedPath = dbPath || process.env.DB_PATH || DEFAULT_DB_PATH;
    if (resolvedPath !== ':memory:') {
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    }
    const sqliteDb = new DatabaseSync(resolvedPath);
    db = createSqliteAdapter(sqliteDb);
    await initSqliteSchema(db, sqliteDb, resolvedPath);
  }

  await db.run(
    `INSERT INTO shop_settings (id, owner_phone, messaging_provider, sms_provider)
     VALUES (1, ?, ?, ?)
     ON CONFLICT (id) DO NOTHING`,
    [
      process.env.SHOP_OWNER_PHONE || DEFAULT_OWNER_PHONE,
      process.env.MESSAGING_PROVIDER || 'simulated',
      process.env.SMS_PROVIDER || 'simulated',
    ]
  );

  const currentSettings = await db.get(
    'SELECT owner_phone, pin_hash, session_secret FROM shop_settings WHERE id = 1'
  );

  if (!currentSettings.owner_phone) {
    await db.run('UPDATE shop_settings SET owner_phone = ? WHERE id = 1', [
      process.env.SHOP_OWNER_PHONE || DEFAULT_OWNER_PHONE,
    ]);
  }

  if (!currentSettings.session_secret) {
    await db.run('UPDATE shop_settings SET session_secret = ? WHERE id = 1', [
      crypto.randomBytes(32).toString('hex'),
    ]);
  }

  if (!currentSettings.pin_hash && process.env.SHOP_PIN) {
    await db.run('UPDATE shop_settings SET pin_hash = ? WHERE id = 1', [
      hashPin(process.env.SHOP_PIN.trim()),
    ]);
  }

  await db.run(
    `UPDATE shop_settings
     SET message_template = ?, message_language = 'bilingual'
     WHERE id = 1 AND message_template = ?`,
    [DEFAULT_TEMPLATE, OLD_ENGLISH_TEMPLATE]
  );

  // Switch legacy 5/day + per-purchase defaults to once-daily limit alerts only
  await db.run(
    `UPDATE shop_settings SET daily_alert_limit = 1 WHERE id = 1 AND daily_alert_limit = 5`
  );
  await db.run(
    `UPDATE shop_settings SET auto_send_on_purchase = 0 WHERE id = 1 AND auto_send_on_purchase = 1`
  );

  return db;
}

/**
 * Seeds sample village customers if the database is completely empty.
 * @param {Awaited<ReturnType<typeof initDatabase>>} db
 */
export async function seedDemoDataIfEmpty(db) {
  const row = await db.get('SELECT COUNT(*) AS count FROM customers');
  if (Number(row?.count || 0) > 0) return;

  const nowIso = new Date().toISOString();
  const yesterdayIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  await db.transaction(async (tx) => {
    const ramesh = await tx.run(
      `INSERT INTO customers (name, phone, area, credit_limit, current_balance, auto_alert_enabled, notes)
       VALUES (?, ?, ?, ?, ?, 1, ?) RETURNING id`,
      ['Ramesh Kumar', '+919876543210', 'East Panchayat Ward', 1500, 1550, 'Monthly groceries & ration']
    );
    await tx.run(
      `INSERT INTO transactions (customer_id, type, amount, description, items_json, balance_after, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        ramesh.id,
        'credit',
        950,
        'Rice (10 kg) ₹600, Dal (2 kg) ₹220, Cooking Oil (1 L) ₹130',
        JSON.stringify([
          { name: 'Rice', qty: '10 kg', price: 600 },
          { name: 'Dal', qty: '2 kg', price: 220 },
          { name: 'Cooking Oil', qty: '1 L', price: 130 },
        ]),
        950,
        yesterdayIso,
      ]
    );
    await tx.run(
      `INSERT INTO transactions (customer_id, type, amount, description, items_json, balance_after, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        ramesh.id,
        'credit',
        600,
        'Sugar (5 kg) ₹240, Tea Powder (500 g) ₹210, Bath Soap (5 pcs) ₹150',
        JSON.stringify([
          { name: 'Sugar', qty: '5 kg', price: 240 },
          { name: 'Tea Powder', qty: '500 g', price: 210 },
          { name: 'Bath Soap', qty: '5 pcs', price: 150 },
        ]),
        1550,
        nowIso,
      ]
    );
    await tx.run(
      `INSERT INTO message_logs (customer_id, customer_name, phone, trigger_type, channel, status, message_text, alert_batch_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ramesh.id,
        'Ramesh Kumar',
        '+919876543210',
        'limit_exceeded',
        'whatsapp_simulated',
        'simulated',
        'నమస్తే Ramesh Kumar గారు, Gram Kirana & General Store వద్ద మీ ఖాతా బకాయి ₹1,550 కు చేరింది (పరిమితి: ₹1,500). దయచేసి వీలైనప్పుడు చెల్లించగలరు. ధన్యవాదాలు!\n\nNamaste Ramesh Kumar, your credit balance at Gram Kirana & General Store has reached ₹1,550 (limit: ₹1,500). Please pay your dues at your convenience. Thank you!',
        'seed_batch_1',
      ]
    );

    const sunita = await tx.run(
      `INSERT INTO customers (name, phone, area, credit_limit, current_balance, auto_alert_enabled, notes)
       VALUES (?, ?, ?, ?, ?, 1, ?) RETURNING id`,
      ['Sunita Devi', '+919811223344', 'Near Primary School', 2000, 1650, 'Pays every Friday']
    );
    await tx.run(
      `INSERT INTO transactions (customer_id, type, amount, description, items_json, balance_after, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        sunita.id,
        'credit',
        2150,
        'Wheat Flour (20 kg) ₹900, Spices Pack ₹450, Milk & Curd ₹800',
        JSON.stringify([
          { name: 'Wheat Flour', qty: '20 kg', price: 900 },
          { name: 'Spices Pack', qty: '1 set', price: 450 },
          { name: 'Milk & Curd', qty: 'Daily', price: 800 },
        ]),
        2150,
        yesterdayIso,
      ]
    );
    await tx.run(
      `INSERT INTO transactions (customer_id, type, amount, description, items_json, balance_after, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [sunita.id, 'payment', 500, 'Partial cash payment', '[]', 1650, nowIso]
    );

    const mahesh = await tx.run(
      `INSERT INTO customers (name, phone, area, credit_limit, current_balance, auto_alert_enabled, notes)
       VALUES (?, ?, ?, ?, ?, 1, ?) RETURNING id`,
      ['Mahesh Patel', '+919755443322', 'Bus Stand Road', 1000, 420, 'Tea stall supplies']
    );
    await tx.run(
      `INSERT INTO transactions (customer_id, type, amount, description, items_json, balance_after, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        mahesh.id,
        'credit',
        420,
        'Milk Packets (6 L) ₹330, Sugar (2 kg) ₹90',
        JSON.stringify([
          { name: 'Milk Packets', qty: '6 L', price: 330 },
          { name: 'Sugar', qty: '2 kg', price: 90 },
        ]),
        420,
        nowIso,
      ]
    );
  });
}
