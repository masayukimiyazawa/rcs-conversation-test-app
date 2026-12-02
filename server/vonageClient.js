import fs from 'node:fs';
import { Vonage } from '@vonage/server-sdk';
import { JWT } from '@vonage/jwt';
import { config } from './config.js';

let client = null;

function resolvePrivateKey() {
  // Vonage Cloud Runtime injects the private key contents directly via
  // VCR_PRIVATE_KEY. Some secret stores deliver literal "\n" sequences
  // instead of real newlines.
  const injectedKey = process.env.VONAGE_PRIVATE_KEY || process.env.PRIVATE_KEY || process.env.VCR_PRIVATE_KEY;
  if (injectedKey) return injectedKey.replace(/\\n/g, '\n');

  try {
    return fs.readFileSync(config.privateKeyPath, 'utf8');
  } catch (error) {
    throw new Error(`Unable to read private key at ${config.privateKeyPath}: ${error.message}`);
  }
}

export function getVonageClient() {
  if (!client) {
    if (config.vonageAuthMode === 'api_key') {
      // Local development fallback. Useful after `vcr app generate-keys`
      // rotates the application key pair (the old local private key stops
      // working). VCR deployments should keep the default JWT mode.
      if (!config.apiKey || !config.apiSecret) {
        throw new Error(
          'VONAGE_AUTH_MODE=api_key requires VONAGE_API_KEY and VONAGE_API_SECRET.',
        );
      }
      client = new Vonage({
        apiKey: config.apiKey,
        apiSecret: config.apiSecret,
      });
    } else {
      // Omit apiKey/apiSecret so the SDK uses JWT authentication (recommended for Messages API).
      client = new Vonage({
        applicationId: config.applicationId,
        privateKey: resolvePrivateKey(),
      });
    }
  }
  return client;
}

// Used by the inbound media proxy. Vonage's "Enhanced Inbound Media Security"
// requires a Bearer JWT for GET /v3/media; standard mode also accepts it.
export function getMediaAuthHeader() {
  if (config.vonageAuthMode === 'api_key') {
    if (!config.apiKey || !config.apiSecret) return '';
    const basic = Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64');
    return `Basic ${basic}`;
  }

  try {
    const token = new JWT().tokenGenerate(config.applicationId, resolvePrivateKey());
    return `Bearer ${token}`;
  } catch (error) {
    console.error('[vonage] Unable to generate JWT for inbound media:', error.message);
    return '';
  }
}
