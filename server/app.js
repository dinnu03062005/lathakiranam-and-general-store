import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { createAuthRouter } from './routes/auth.js';
import { createCustomersRouter } from './routes/customers.js';
import { createMessagesRouter } from './routes/messages.js';
import { createRecordsRouter } from './routes/records.js';
import { createSettingsRouter } from './routes/settings.js';
import { requireAuth } from './services/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CLIENT_DIST = path.resolve(__dirname, '..', 'client', 'dist');

/**
 * Creates the Express application wired to the provided SQLite database.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ fetchImpl?: typeof fetch, clientDistDir?: string }} [options]
 */
export function createApp(db, options = {}) {
  const app = express();
  const clientDistDir = options.clientDistDir || DEFAULT_CLIENT_DIST;

  app.set('trust proxy', 1);
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/robots.txt', (req, res) => {
    const origin = `${req.protocol}://${req.get('host')}`;
    res.type('text/plain').send(
      `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const origin = `${req.protocol}://${req.get('host')}`;
    res.type('application/xml').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        `  <url>\n` +
        `    <loc>${origin}/</loc>\n` +
        `    <changefreq>weekly</changefreq>\n` +
        `    <priority>1.0</priority>\n` +
        `  </url>\n` +
        `</urlset>\n`
    );
  });

  app.use('/api/auth', createAuthRouter(db));

  const authGuard = requireAuth(db);
  app.use('/api/customers', authGuard, createCustomersRouter(db, options));
  app.use('/api/messages', authGuard, createMessagesRouter(db, options));
  app.use('/api/records', authGuard, createRecordsRouter(db));
  app.use('/api/settings', authGuard, createSettingsRouter(db));

  // Serve built React frontend when available
  const indexHtmlPath = path.join(clientDistDir, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(indexHtmlPath);
    });
  }

  app.use((err, _req, res, _next) => {
    console.error('Server error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
