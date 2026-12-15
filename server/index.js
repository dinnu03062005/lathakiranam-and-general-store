import 'dotenv/config';
import { createApp } from './app.js';
import { initDatabase, seedDemoDataIfEmpty } from './db.js';
import { getShopSettings, runDailyLimitAlerts } from './services/messaging.js';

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
  setInterval(checkDailyAlerts, 60 * 60 * 1000).unref();
});
