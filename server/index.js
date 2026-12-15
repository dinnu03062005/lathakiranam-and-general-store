import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createApp } from './app.js';
import { initDatabase, seedDemoDataIfEmpty } from './db.js';
import { getShopSettings, runDailyLimitAlerts } from './services/messaging.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const port = Number(process.env.PORT) || 4000;
const db = initDatabase();

if (process.env.SEED_DEMO !== 'false') {
  seedDemoDataIfEmpty(db);
}

const app = createApp(db);

async function checkDailyAlerts() {
  try {
    const settings = getShopSettings(db);
    if (settings?.daily_auto_reminder) {
      const result = await runDailyLimitAlerts(db);
      if (result.sent_count > 0) {
        console.log(`Daily limit alerts sent for ${result.sent_count} customer(s).`);
      }
    }
  } catch (err) {
    console.error('Daily alert sweep error:', err);
  }
}

app.listen(port, () => {
  console.log(`Village Credit Ledger server running at http://localhost:${port}`);
  setTimeout(checkDailyAlerts, 5000).unref();
  // Check periodically (every 3 hours, up to daily_alert_limit = 5 times/day)
  setInterval(checkDailyAlerts, 3 * 60 * 60 * 1000).unref();
});
