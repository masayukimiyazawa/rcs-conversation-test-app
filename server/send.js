import { config } from './config.js';
import { addMessage } from './store.js';
import { getVonageClient } from './vonageClient.js';

export async function sendRcsText(text) {
  const value = String(text || '').trim();
  if (!value) throw new Error('Message text is empty');
  if (value.length > 3072) throw new Error('RCS text is limited to 3072 characters');

  const result = await getVonageClient().messages.send({
    messageType: 'text',
    channel: 'rcs',
    text: value,
    to: config.customerNumber,
    from: config.rcsSenderId,
  });

  const messageUuid = result?.messageUUID || result?.messageUuid || result?.message_uuid || '';

  return addMessage({
    direction: 'outbound',
    channel: 'rcs',
    type: 'text',
    text: value,
    from: config.rcsSenderId,
    to: config.customerNumber,
    messageUuid,
    status: 'submitted',
    timestamp: new Date().toISOString(),
  });
}
