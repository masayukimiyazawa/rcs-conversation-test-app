import fs from 'node:fs';
import { Vonage } from '@vonage/server-sdk';
import { config } from './config.js';

let client = null;

function resolvePrivateKey() {
  // Vonage Cloud Runtime injects the private key contents directly.
  if (process.env.PRIVATE_KEY) return process.env.PRIVATE_KEY;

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
