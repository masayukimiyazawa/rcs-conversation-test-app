import { Router } from 'express';
import { config } from '../config.js';
import { addMessage, addRawEvent, updateStatus } from '../store.js';
import { normalizeInbound } from '../normalize.js';
import { sendRcsText } from '../send.js';
import { verifyWebhookSignature } from '../verifySignature.js';

const router = Router();

router.post('/inbound-message', verifyWebhookSignature, (req, res) => {
  const payload = req.body || {};
  addRawEvent('inbound', payload);

  const { type, text, media } = normalizeInbound(payload);
  addMessage({
    direction: 'inbound',
    channel: payload.channel || 'rcs',
    type,
    text,
    media: media || undefined,
    from: payload.from || '',
    to: payload.to || '',
    messageUuid: payload.message_uuid || '',
    timestamp: payload.timestamp || new Date().toISOString(),
  });

  if (config.autoReply && text) {
    sendRcsText(`Echo: ${text}`).catch((error) => {
      console.error('[webhook] Auto reply failed:', error?.message || error);
    });
  }

  return res.status(200).json({ ok: true });
});

router.post('/message-status', verifyWebhookSignature, (req, res) => {
  const payload = req.body || {};
  addRawEvent('status', payload);
  updateStatus(payload.message_uuid, payload);
  return res.status(200).json({ ok: true });
});

export default router;
