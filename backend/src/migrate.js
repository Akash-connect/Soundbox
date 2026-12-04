import 'dotenv/config';
import { PostgresSoundboxStore } from './pgStore.js';

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  console.error('DATABASE_URL is not set in backend/.env');
  process.exit(1);
}

const store = new PostgresSoundboxStore(dbUrl);
try {
  await store.migrate();
  await store.ping();
  console.log('[Soundbox DB] Neon PostgreSQL schema migrated and verified successfully.');
} finally {
  await store.close();
}
