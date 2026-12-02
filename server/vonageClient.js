import fs from 'node:fs';
import { Vonage } from '@vonage/server-sdk';
import { config } from './config.js';

let client = null;

function resolvePrivateKey() {
  // Vonage Cloud Runtime injects the private key contents directly via
  // PRIVATE_KEY (or VCR_PRIVATE_KEY on older runtimes). Some secret stores
  // deliver literal "\n" sequences instead of real newlines.
  const injectedKey = process.env.PRIVATE_KEY || process.env.VCR_PRIVATE_KEY;
  if (injectedKey) return injectedKey.replace(/\\n/g, '\n');

  try {
    return fs.readFileSync(config.privateKeyPath, 'utf8');
  } catch (error) {
    throw new Error(`Unable to read private key at ${config.privateKeyPath}: ${error.message}`);
  }
}

export function getVonageClient() {
  if (!client) {
    // Omit apiKey/apiSecret so the SDK uses JWT authentication (recommended for Messages API).
    client = new Vonage({
      applicationId: config.applicationId,
      privateKey: resolvePrivateKey(),
    });
  }
  return client;
}
