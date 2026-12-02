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
import { sendRcsText } from '../send.js';
import { addMessage, addRawEvent } from '../store.js';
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
