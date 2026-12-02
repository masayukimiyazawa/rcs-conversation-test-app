import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';

dotenv.config();

function normalizeNumber(value) {
  return String(value || '').replace(/^(?:\+|00)/, '').trim();
}

function firstEnv(...names) {
  for (const name of names) {
    const value = process.env[name];
    if (value !== undefined && value !== '') return value;
  }
  return '';
}

// Vonage Cloud Runtime uses its own variable names; prefer explicit
// VONAGE_* configuration and fall back to the VCR-injected values.
const resolved = {
  applicationId: firstEnv('VONAGE_APPLICATION_ID', 'API_APPLICATION_ID', 'VCR_API_APPLICATION_ID'),
  apiKey: firstEnv('VONAGE_API_KEY', 'API_ACCOUNT_ID', 'VCR_API_ACCOUNT_ID'),
  apiSecret: firstEnv('VONAGE_API_SECRET', 'API_ACCOUNT_SECRET', 'VCR_API_ACCOUNT_SECRET'),
  signatureSecret: firstEnv(
    'VONAGE_API_SIGNATURE_SECRET',
    'API_SIGNATURE_SECRET',
    'VCR_API_SIGNATURE_SECRET',
  ),
  publicBaseUrl: firstEnv('PUBLIC_BASE_URL', 'VCR_INSTANCE_PUBLIC_URL'),
  privateKey: firstEnv('PRIVATE_KEY', 'VCR_PRIVATE_KEY'),
};

const privateKeyPath = path.resolve(
  process.env.VONAGE_PRIVATE_KEY_PATH || './keys/private.key',
);

const vonageAuthMode = (process.env.VONAGE_AUTH_MODE || 'jwt').toLowerCase();
const maxUploadMb = Number(process.env.MAX_UPLOAD_MB || 25);

export const config = {
  port: Number(process.env.PORT || 3000),
  publicBaseUrl: String(resolved.publicBaseUrl || '').replace(/\/$/, ''),
  applicationId: resolved.applicationId,
  apiKey: resolved.apiKey,
  apiSecret: resolved.apiSecret,
  signatureSecret: resolved.signatureSecret,
  privateKeyPath,
  privateKeyExists: fs.existsSync(privateKeyPath) || Boolean(resolved.privateKey),
  rcsSenderId: process.env.RCS_SENDER_ID || '',
  customerNumber: normalizeNumber(process.env.CUSTOMER_NUMBER),
  vonageAuthMode,
  uploadDir: path.resolve(process.env.UPLOAD_DIR || './uploads'),
  maxUploadBytes: (Number.isFinite(maxUploadMb) && maxUploadMb > 0 ? maxUploadMb : 25) * 1024 * 1024,
  maxUploadMb: Number.isFinite(maxUploadMb) && maxUploadMb > 0 ? maxUploadMb : 25,
  enableSimulation: process.env.ENABLE_INBOUND_SIMULATION === 'true',
  autoReply: process.env.AUTO_REPLY_ON_INBOUND === 'true',
  demoGateUser: process.env.DEMO_GATE_USER || '',
  demoGatePass: process.env.DEMO_GATE_PASS || '',
  sessionCookieName: process.env.SESSION_COOKIE_NAME || 'rcs_session',
  authEnabled: Boolean(process.env.DEMO_GATE_USER && process.env.DEMO_GATE_PASS),
};

export function getPublicBaseUrl() {
  return config.publicBaseUrl || `http://localhost:${config.port}`;
}

export function getWebhookUrls() {
  const base = getPublicBaseUrl();
  return {
    inbound: `${base}/webhooks/inbound-message`,
    status: `${base}/webhooks/message-status`,
  };
}

export function logConfigWarnings() {
  const missing = [];
  if (!config.applicationId) missing.push('VONAGE_APPLICATION_ID');
  if (config.vonageAuthMode === 'api_key') {
    if (!config.apiKey || !config.apiSecret) {
      missing.push('VONAGE_API_KEY / VONAGE_API_SECRET (required for VONAGE_AUTH_MODE=api_key)');
    }
  } else if (!config.privateKeyExists) {
    missing.push(`private key (${privateKeyPath})`);
  }
  if (!config.rcsSenderId) missing.push('RCS_SENDER_ID');
  if (!config.customerNumber) missing.push('CUSTOMER_NUMBER');

  if (missing.length) {
    console.warn(`[config] Missing or not found: ${missing.join(', ')}`);
  }
  if (config.vonageAuthMode === 'api_key') {
    console.warn('[config] VONAGE_AUTH_MODE=api_key: using API key/secret Basic auth instead of JWT.');
  }
  if (!config.signatureSecret) {
    console.warn('[config] VONAGE_API_SIGNATURE_SECRET is not set; webhook signature verification is disabled.');
  }
  if (!config.authEnabled) {
    console.warn('[config] DEMO_GATE_USER / DEMO_GATE_PASS not set; console is open (no authentication).');
  }
}
