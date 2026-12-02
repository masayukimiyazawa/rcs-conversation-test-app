import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { config, logConfigWarnings } from './config.js';
import apiRouter from './routes/api.js';
import webhooksRouter from './routes/webhooks.js';

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Required by Vonage Cloud Runtime; harmless for local development.
app.get('/_/health', (req, res) => res.status(200).json({ status: 'ok' }));

app.use('/api', apiRouter);
app.use('/webhooks', webhooksRouter);

// Public media host for outbound RCS attachments. Vonage fetches these URLs
// when delivering the message, so they cannot sit behind the demo login.
app.use(
  '/media',
  express.static(config.uploadDir, { dotfiles: 'deny', index: false, maxAge: '1h' }),
);

const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
app.use(express.static(distDir));

app.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  if (req.path.startsWith('/api/') || req.path.startsWith('/webhooks/')) return next();
  return res.sendFile(path.join(distDir, 'index.html'), (error) => {
    if (error) next();
  });
});

app.use((req, res) => res.status(404).json({ error: 'not_found' }));

app.use((error, req, res, next) => {
  console.error('[server] Unhandled error:', error);
  return res.status(500).json({ error: 'internal_error' });
});

logConfigWarnings();

// VCR injects VCR_PORT; bind to 0.0.0.0 so the platform can reach the app.
const port = Number(process.env.VCR_PORT || config.port);
app.listen(port, '0.0.0.0', () => {
  console.log(`[server] RCS test console listening on http://0.0.0.0:${port}`);
});
