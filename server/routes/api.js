import { Router } from 'express';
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

const router = Router();

router.get('/config', (req, res) => {
  res.json({
    rcsSenderId: config.rcsSenderId,
    customerNumber: getCustomerNumber() || config.customerNumber,
    privateKeyConfigured: config.privateKeyExists,
    simulationEnabled: config.enableSimulation,
    autoReply: config.autoReply,
    webhooks: getWebhookUrls(),
    publicBaseUrl: config.publicBaseUrl,
  });
});

router.get('/customer', (req, res) => {
  res.json({ customerNumber: getCustomerNumber() || config.customerNumber });
});

router.post('/customer', (req, res) => {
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

router.post('/messages', async (req, res) => {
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
