import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';

dotenv.config();

function normalizeNumber(value) {
  return String(value || '').replace(/^(?:\+|00)/, '').trim();
}

const privateKeyPath = path.resolve(
  process.env.VONAGE_PRIVATE_KEY_PATH || './keys/private.key',
);

export const config = {
  port: Number(process.env.PORT || 3000),
  publicBaseUrl: String(process.env.PUBLIC_BASE_URL || '').replace(/\/$/, ''),
  applicationId: process.env.VONAGE_APPLICATION_ID || process.env.API_APPLICATION_ID || '',
  apiKey: process.env.VONAGE_API_KEY || process.env.API_ACCOUNT_ID || '',
  apiSecret: process.env.VONAGE_API_SECRET || process.env.API_ACCOUNT_SECRET || '',
  signatureSecret: process.env.VONAGE_API_SIGNATURE_SECRET || '',
  privateKeyPath,
  privateKeyExists: fs.existsSync(privateKeyPath) || Boolean(process.env.PRIVATE_KEY),
  rcsSenderId: process.env.RCS_SENDER_ID || '',
  customerNumber: normalizeNumber(process.env.CUSTOMER_NUMBER),
  enableSimulation: process.env.ENABLE_INBOUND_SIMULATION === 'true',
  autoReply: process.env.AUTO_REPLY_ON_INBOUND === 'true',
  demoGateUser: process.env.DEMO_GATE_USER || '',
  demoGatePass: process.env.DEMO_GATE_PASS || '',
  sessionCookieName: process.env.SESSION_COOKIE_NAME || 'rcs_session',
  authEnabled: Boolean(process.env.DEMO_GATE_USER && process.env.DEMO_GATE_PASS),
};

export function getWebhookUrls() {
  const base = config.publicBaseUrl || `http://localhost:${config.port}`;
  return {
    inbound: `${base}/webhooks/inbound-message`,
    status: `${base}/webhooks/message-status`,
  };
}

export function logConfigWarnings() {
  const missing = [];
  if (!config.applicationId) missing.push('VONAGE_APPLICATION_ID');
  if (!config.privateKeyExists) missing.push(`private key (${privateKeyPath})`);
  if (!config.rcsSenderId) missing.push('RCS_SENDER_ID');
  if (!config.customerNumber) missing.push('CUSTOMER_NUMBER');

  if (missing.length) {
    console.warn(`[config] Missing or not found: ${missing.join(', ')}`);
  }
  if (!config.signatureSecret) {
    console.warn('[config] VONAGE_API_SIGNATURE_SECRET is not set; webhook signature verification is disabled.');
  }
  if (!config.authEnabled) {
    console.warn('[config] DEMO_GATE_USER / DEMO_GATE_PASS not set; console is open (no authentication).');
  }
}
