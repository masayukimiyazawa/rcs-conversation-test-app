import { Readable } from 'node:stream';
import { Router } from 'express';
import cookieParser from 'cookie-parser';
import { config, getWebhookUrls } from '../config.js';
import {
  listEvents,
  listMessages,
  getCustomerNumber,
  setCustomerNumber,
} from '../store.js';
import { normalizeInbound } from '../normalize.js';
import { sendRcsMedia, sendRcsText } from '../send.js';
import { addMessage, addRawEvent } from '../store.js';
import {
  detectRcsType,
  isAllowedVonageMediaUrl,
  RCS_MEDIA_TYPES,
  toPublicMediaUrl,
  uploadMedia,
} from '../media.js';
import { getMediaAuthHeader } from '../vonageClient.js';
import {
  isAuthenticated,
  getSessionUser,
  createSession,
  destroySession,
  requireAuth,
} from '../auth.js';

const router = Router();
router.use(cookieParser());

router.get('/auth/me', (req, res) => {
  res.json({
    authenticated: isAuthenticated(req),
    user: getSessionUser(req) || null,
  });
});

router.post('/auth/login', (req, res) => {
  if (!config.authEnabled) {
    return res.status(403).json({ error: 'authentication is not configured' });
  }

  const { user, pass } = req.body || {};
  if (user === config.demoGateUser && pass === config.demoGatePass) {
    createSession(res, { user });
    return res.json({ ok: true, user });
  }

  return res.status(401).json({ error: 'invalid_credentials' });
});

router.post('/auth/logout', (req, res) => {
  destroySession(req, res);
  return res.json({ ok: true });
});

router.get('/config', (req, res) => {
  res.json({
    rcsSenderId: config.rcsSenderId,
    customerNumber: getCustomerNumber() || config.customerNumber,
    privateKeyConfigured: config.privateKeyExists,
    authMode: config.vonageAuthMode,
    authConfigured:
      config.vonageAuthMode === 'api_key'
        ? Boolean(config.apiKey && config.apiSecret)
        : config.privateKeyExists,
    simulationEnabled: config.enableSimulation,
    autoReply: config.autoReply,
    maxUploadMb: config.maxUploadMb,
    mediaTypes: RCS_MEDIA_TYPES,
    webhooks: getWebhookUrls(),
    publicBaseUrl: config.publicBaseUrl,
    authEnabled: config.authEnabled,
    authenticated: isAuthenticated(req),
  });
});

router.get('/customer', (req, res) => {
  res.json({ customerNumber: getCustomerNumber() || config.customerNumber });
});

router.post('/customer', requireAuth, (req, res) => {
  const value = req.body?.customerNumber;
  if (typeof value !== 'string' || !value.trim()) {
    return res.status(400).json({ error: 'customerNumber is required' });
  }
  setCustomerNumber(value);
  return res.json({ customerNumber: getCustomerNumber() });
});

router.get('/messages', (req, res) => {
  res.json({
    messages: listMessages(),
    events: listEvents(),
  });
});

router.post('/messages', requireAuth, async (req, res) => {
  const text = req.body?.text;
  const customerNumber = req.body?.customerNumber || getCustomerNumber() || config.customerNumber;
  if (typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'text is required' });
  }
  if (!customerNumber) {
    return res.status(400).json({ error: 'customerNumber is not set' });
  }

  try {
    const message = await sendRcsText(text, customerNumber);
    return res.status(201).json(message);
  } catch (error) {
    console.error('[api] Failed to send RCS message:', error?.message || error);
    return res.status(502).json({ error: error?.message || 'failed_to_send' });
  }
});

// Upload a local file and store it under the public /media path so Vonage
// can fetch it when sending the RCS media message.
router.post('/media', requireAuth, (req, res) => {
  uploadMedia(req, res, (error) => {
    if (error) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return res
          .status(413)
          .json({ error: `file_too_large (max ${config.maxUploadMb} MB)` });
      }
      const status = error.status || 400;
      return res.status(status).json({ error: error.message || 'upload_failed' });
    }
    if (!req.file) return res.status(400).json({ error: 'file is required' });

    const detected = detectRcsType(req.file.mimetype, req.file.originalname);
    const path = `/media/${encodeURIComponent(req.file.filename)}`;
    return res.status(201).json({
      url: toPublicMediaUrl(req.file.filename),
      path,
      type: detected?.type || 'file',
      fileName: req.file.originalname,
      mimeType: req.file.mimetype,
      size: req.file.size,
    });
  });
});

router.post('/messages/media', requireAuth, async (req, res) => {
  const { url, type, fileName, mimeType, size } = req.body || {};
  const customerNumber =
    req.body?.customerNumber || getCustomerNumber() || config.customerNumber;

  if (!customerNumber) {
    return res.status(400).json({ error: 'customerNumber is not set' });
  }

  try {
    const message = await sendRcsMedia(
      { url, type, fileName, mimeType, size },
      customerNumber,
    );
    return res.status(201).json(message);
  } catch (error) {
    console.error('[api] Failed to send RCS media:', error?.message || error);
    return res.status(502).json({ error: error?.message || 'failed_to_send' });
  }
});

// Proxy inbound Vonage media so the browser can display it. Standard inbound
// media URLs are public, but Enhanced Inbound Media Security requires a JWT
// or Basic auth header, which the browser cannot supply directly.
router.get('/media/inbound', requireAuth, async (req, res) => {
  const target = String(req.query.url || '');
  if (!isAllowedVonageMediaUrl(target)) {
    return res.status(400).json({ error: 'invalid_media_url' });
  }

  const headers = {};
  const authorization = getMediaAuthHeader();
  if (authorization) headers.Authorization = authorization;
  if (req.headers.range) headers.Range = req.headers.range;

  try {
    const upstream = await fetch(target, { headers });
    if ((!upstream.ok && upstream.status !== 206) || !upstream.body) {
      return res.status(502).json({ error: `media_fetch_failed_${upstream.status}` });
    }

    res.status(upstream.status);
    for (const name of [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
      'content-disposition',
    ]) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    res.setHeader('Cache-Control', 'private, max-age=3600');
    Readable.fromWeb(upstream.body).pipe(res);
  } catch (error) {
    console.error('[api] Failed to fetch inbound media:', error?.message || error);
    if (!res.headersSent) {
      return res.status(502).json({ error: 'media_fetch_failed' });
    }
    return res.end();
  }
});

router.post('/simulate-inbound', (req, res) => {
  if (!config.enableSimulation) {
    return res.status(403).json({ error: 'simulation is disabled' });
  }

  const text = req.body?.text;
  if (typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'text is required' });
  }

  const dynamicCustomerNumber = getCustomerNumber() || config.customerNumber;
  const payload = {
    to: config.rcsSenderId,
    from: req.body?.from || dynamicCustomerNumber,
    channel: 'rcs',
    message_uuid: `sim_${Date.now()}`,
    timestamp: new Date().toISOString(),
    message_type: 'text',
    text,
  };

  addRawEvent('simulated-inbound', payload);
  const { type, text: normalizedText } = normalizeInbound(payload);
  const message = addMessage({
    direction: 'inbound',
    channel: 'rcs',
    type,
    text: normalizedText,
    from: payload.from,
    to: payload.to,
    messageUuid: payload.message_uuid,
    timestamp: payload.timestamp,
    simulated: true,
  });

  return res.status(201).json(message);
});

export default router;
