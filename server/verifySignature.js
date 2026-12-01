import { verifySignature } from '@vonage/jwt';
import { config } from './config.js';

export function verifyWebhookSignature(req, res, next) {
  if (!config.signatureSecret) return next();

  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';

  try {
    if (!token || !verifySignature(token, config.signatureSecret)) {
      console.warn('[webhook] Rejected request with invalid or missing signature');
      return res.status(401).json({ error: 'invalid_signature' });
    }
  } catch (error) {
    console.warn('[webhook] Signature verification error:', error?.message || error);
    return res.status(401).json({ error: 'invalid_signature' });
  }

  return next();
}
