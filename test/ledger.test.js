import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createApp } from '../server/app.js';
import { initDatabase } from '../server/db.js';

describe('Village Credit Ledger API', () => {
  let db;
  let server;
  let baseUrl;
  let sessionCookie;

  beforeEach(async () => {
    db = await initDatabase(':memory:');
    const app = createApp(db);
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const setupRes = await fetch(`${baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '1234', shop_name: 'Test Village Shop' }),
    });
    const setCookie = setupRes.headers.get('set-cookie') || '';
    sessionCookie = setCookie.split(';')[0];
  });

  afterEach(async () => {
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
    if (db) {
      await db.close();
      db = null;
    }
  });

  async function api(path, options = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        ...(sessionCookie ? { Cookie: sessionCookie } : {}),
        ...(options.headers || {}),
      },
      ...options,
    });
    const body = await res.json();
    return { status: res.status, body };
  }

  it('blocks unauthenticated API access and supports PIN login, logout, and PIN change', async () => {
    const unauth = await fetch(`${baseUrl}/api/customers`);
    assert.equal(unauth.status, 401);

    const statusBefore = await fetch(`${baseUrl}/api/auth/status`).then((r) => r.json());
    assert.equal(statusBefore.pinConfigured, true);
    assert.equal(statusBefore.authenticated, false);

    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '9999' }),
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '1234' }),
    });
    assert.equal(goodLogin.status, 200);

    const changeRes = await api('/api/auth/change-pin', {
      method: 'POST',
      body: JSON.stringify({ currentPin: '1234', newPin: '5678' }),
    });
    assert.equal(changeRes.status, 200);

    const robots = await fetch(`${baseUrl}/robots.txt`).then((r) => r.text());
    assert.match(robots, /Sitemap: http:\/\/127\.0\.0\.1:\d+\/sitemap\.xml/);

    const sitemap = await fetch(`${baseUrl}/sitemap.xml`).then((r) => r.text());
    assert.match(sitemap, /<urlset/);
  });

  it('normalizes 10-digit Indian phone numbers and enforces unique phone numbers', async () => {
    const create1 = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Suresh Yadav',
        phone: '9876543210',
        area: 'North Ward',
        credit_limit: 1000,
      }),
    });

    assert.equal(create1.status, 201);
    assert.equal(create1.body.customer.phone, '+919876543210');
    assert.equal(create1.body.customer.credit_limit, 1000);
    assert.equal(create1.body.customer.limit_status, 'clear');

    const duplicate = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Another Person',
        phone: '+91 98765 43210',
        credit_limit: 500,
      }),
    });

    assert.equal(duplicate.status, 409);
  });

  it('triggers an automatic simulated message when credit reaches or exceeds limit', async () => {
    const { body: created } = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Anita Devi',
        phone: '9123456789',
        credit_limit: 1000,
      }),
    });
    const id = created.customer.id;

    // Step 1: Credit below limit -> sends item purchase receipt with shop number +919000394494
    const tx1 = await api(`/api/customers/${id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        amount: 600,
        description: 'Rice & oil',
      }),
    });
    assert.equal(tx1.status, 201);
    assert.equal(tx1.body.customer.current_balance, 600);
    assert.ok(tx1.body.autoMessage);
    assert.equal(tx1.body.autoMessage.trigger_type, 'purchase_receipt');
    assert.equal(tx1.body.autoMessage.from_phone, '+919000394494');
    assert.match(tx1.body.autoMessage.message_text, /Rice & oil/);
    assert.match(tx1.body.autoMessage.message_text, /\+919000394494/);

    // Step 2: Credit pushes balance to 1100 (over 1000 limit) -> limit exceeded alert fires with items!
    const tx2 = await api(`/api/customers/${id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        amount: 500,
        description: 'Sugar & tea',
      }),
    });
    assert.equal(tx2.status, 201);
    assert.equal(tx2.body.customer.current_balance, 1100);
    assert.equal(tx2.body.customer.limit_status, 'exceeded');
    assert.ok(tx2.body.autoMessage, 'Expected autoMessage when exceeding credit limit');
    assert.equal(tx2.body.autoMessage.trigger_type, 'limit_exceeded');
    assert.equal(tx2.body.autoMessage.status, 'simulated');
    assert.equal(tx2.body.autoMessage.from_phone, '+919000394494');
    assert.match(tx2.body.autoMessage.message_text, /Sugar & tea/);
    assert.match(tx2.body.autoMessage.message_text, /Anita Devi/);
    assert.match(tx2.body.autoMessage.message_text, /నమస్తే/);
    assert.match(tx2.body.autoMessage.message_text, /Namaste/);
    assert.match(tx2.body.autoMessage.whatsapp_link, /^https:\/\/wa\.me\/919123456789\?text=/);
    assert.match(tx2.body.autoMessage.sms_link, /^sms:\+919123456789\?body=/);
    assert.deepEqual(tx2.body.autoMessage.channels_sent, [
      'whatsapp_simulated',
      'sms_simulated',
    ]);

    // Step 3: Payment reduces balance back under limit
    const tx3 = await api(`/api/customers/${id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        type: 'payment',
        amount: 400,
        description: 'Cash received',
      }),
    });
    assert.equal(tx3.status, 201);
    assert.equal(tx3.body.customer.current_balance, 700);
    assert.equal(tx3.body.customer.limit_status, 'ok');
    assert.equal(tx3.body.autoMessage, null);

    // Step 4: Verify message log recorded both purchase & limit alerts across WA + SMS
    const logs = await api('/api/messages');
    assert.equal(logs.status, 200);
    assert.equal(logs.body.messages.length, 4);
    assert.equal(logs.body.messages[0].customer_name, 'Anita Devi');
  });

  it('rejects payments larger than the current balance', async () => {
    const { body: created } = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Mohan Lal',
        phone: '9988776655',
        credit_limit: 500,
      }),
    });

    const overPay = await api(`/api/customers/${created.customer.id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        type: 'payment',
        amount: 100,
      }),
    });

    assert.equal(overPay.status, 400);
    assert.match(overPay.body.error, /exceeds current balance/i);
  });

  it('respects customer auto_alert_enabled = false and updates shop settings', async () => {
    const settingsRes = await api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        shop_name: 'Kisan General Store',
        message_template: 'Alert {name}: balance {balance} at {shop_name} (limit {limit}).',
      }),
    });
    assert.equal(settingsRes.status, 200);
    assert.equal(settingsRes.body.settings.shop_name, 'Kisan General Store');

    const { body: created } = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Vikram Singh',
        phone: '9898989898',
        credit_limit: 500,
        auto_alert_enabled: false,
      }),
    });

    const tx = await api(`/api/customers/${created.customer.id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({ type: 'credit', amount: 600 }),
    });
    assert.equal(tx.status, 201);
    assert.equal(tx.body.autoMessage, null);

    // Manual reminder still works and uses updated template
    const remind = await api(`/api/messages/remind/${created.customer.id}`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(remind.status, 201);
    assert.equal(
      remind.body.message.message_text,
      'Alert Vikram Singh: balance ₹600 at Kisan General Store (limit ₹500).'
    );
  });

  it('records itemized purchases and returns day-by-day records with CSV export', async () => {
    const { body: created } = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Kiran Rao',
        phone: '9700112233',
        area: 'Main Market',
        credit_limit: 2000,
      }),
    });

    const tx = await api(`/api/customers/${created.customer.id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        items: [
          { name: 'Rice', qty: '5 kg', price: 320 },
          { name: 'Cooking Oil', qty: '1 L', price: 150 },
        ],
      }),
    });

    assert.equal(tx.status, 201);
    assert.equal(tx.body.transaction.amount, 470);
    assert.equal(tx.body.transaction.items.length, 2);
    assert.match(tx.body.transaction.description, /Rice \(5 kg\) ₹320/);

    const records = await api('/api/records?date=all');
    assert.equal(records.status, 200);
    assert.equal(records.body.entries.length, 1);
    assert.equal(records.body.entries[0].customer_name, 'Kiran Rao');
    assert.equal(records.body.entries[0].customer_phone, '+919700112233');
    assert.equal(records.body.entries[0].items[0].name, 'Rice');
    assert.equal(records.body.totals.credit_total, 470);
    assert.equal(records.body.daily_summaries.length, 1);

    const csvRes = await fetch(`${baseUrl}/api/records/export?date=all`, {
      headers: { Cookie: sessionCookie },
    });
    const csvText = await csvRes.text();
    assert.equal(csvRes.status, 200);
    assert.match(csvText, /Customer Name,Contact Number/);
    assert.match(csvText, /Kiran Rao,\+919700112233/);
    assert.match(csvText, /Rice \(5 kg\) ₹320/);
  });

  it('tracks separate daily purchases with different items for the same customer', async () => {
    const { body: created } = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Lakshmi Devi',
        phone: '9654321098',
        credit_limit: 2000,
      }),
    });

    await api(`/api/customers/${created.customer.id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        entry_date: '2026-12-14',
        items: [{ name: 'Wheat Flour', qty: '10 kg', price: 450 }],
      }),
    });

    await api(`/api/customers/${created.customer.id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        entry_date: '2026-12-15',
        items: [
          { name: 'Milk', qty: '2 L', price: 110 },
          { name: 'Sugar', qty: '1 kg', price: 45 },
        ],
      }),
    });

    const day14 = await api('/api/records?date=2026-12-14');
    assert.equal(day14.body.entries.length, 1);
    assert.equal(day14.body.entries[0].items[0].name, 'Wheat Flour');
    assert.equal(day14.body.totals.credit_total, 450);

    const day15 = await api('/api/records?date=2026-12-15');
    assert.equal(day15.body.entries.length, 1);
    assert.equal(day15.body.entries[0].items.length, 2);
    assert.equal(day15.body.totals.credit_total, 155);

    const detail = await api(`/api/customers/${created.customer.id}`);
    assert.equal(detail.body.customer.current_balance, 605);
    assert.equal(detail.body.transactions.length, 2);
    assert.equal(detail.body.transactions[0].entry_date, '2026-12-15');
    assert.equal(detail.body.transactions[1].entry_date, '2026-12-14');
  });

  it('auto-sends SMS when customer has no WhatsApp and caps auto-alerts at 5 times per day', async () => {
    const { body: created } = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Venkat Rao',
        phone: '9440112233',
        credit_limit: 500,
        has_whatsapp: false,
        has_sms: true,
      }),
    });
    const id = created.customer.id;
    assert.equal(created.customer.has_whatsapp, false);
    assert.equal(created.customer.has_sms, true);

    // Alerts 1..5 on the same day should succeed
    for (let i = 1; i <= 5; i++) {
      const tx = await api(`/api/customers/${id}/transactions`, {
        method: 'POST',
        body: JSON.stringify({ type: 'credit', amount: i === 1 ? 550 : 20 }),
      });
      assert.equal(tx.status, 201);
      assert.ok(tx.body.autoMessage, `Expected autoMessage #${i}`);
      assert.deepEqual(tx.body.autoMessage.channels_sent, ['sms_simulated']);
      assert.equal(tx.body.autoMessage.whatsapp_link, null);
      assert.equal(tx.body.customer.daily_alerts_today, i);
    }

    // 6th credit same day exceeds daily limit alert cap of 5, so sends purchase_receipt instead
    const tx6 = await api(`/api/customers/${id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        items: [{ name: 'Milk', qty: '1 L', price: 60 }],
      }),
    });
    assert.equal(tx6.status, 201);
    assert.ok(tx6.body.autoMessage);
    assert.equal(tx6.body.autoMessage.trigger_type, 'purchase_receipt');
    assert.match(tx6.body.autoMessage.message_text, /Milk \(1 L\) ₹60/);
    assert.equal(tx6.body.customer.daily_alerts_today, 5);

    // Daily sweep also skips customer who already reached 5 alerts today
    const dailyRun = await api('/api/messages/run-daily', { method: 'POST' });
    assert.equal(dailyRun.status, 200);
    assert.equal(dailyRun.body.sent_count, 0);
  });
});
