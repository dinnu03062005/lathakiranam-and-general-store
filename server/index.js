import 'dotenv/config';
import { createApp } from './app.js';
import { initDatabase, seedDemoDataIfEmpty } from './db.js';

const port = Number(process.env.PORT) || 4000;
const db = initDatabase();

if (process.env.SEED_DEMO !== 'false') {
  seedDemoDataIfEmpty(db);
}

const app = createApp(db);

app.listen(port, () => {
  console.log(`Village Credit Ledger server running at http://localhost:${port}`);
});
