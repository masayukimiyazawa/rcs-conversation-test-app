import { config } from './config.js';
import { addMessage } from './store.js';
import { getVonageClient } from './vonageClient.js';

export async function sendRcsText(text, customerNumber = config.customerNumber) {
  const value = String(text || '').trim();
  if (!value) throw new Error('Message text is empty');
  if (!customerNumber) throw new Error('customerNumber is not set');
  if (value.length > 3072) throw new Error('RCS text is limited to 3072 characters');

  const result = await getVonageClient().messages.send({
    messageType: 'text',
    channel: 'rcs',
    text: value,
    to: customerNumber,
    from: config.rcsSenderId,
  });

  const messageUuid = result?.messageUUID || result?.messageUuid || result?.message_uuid || '';

  return addMessage({
    direction: 'outbound',
    channel: 'rcs',
    type: 'text',
    text: value,
    from: config.rcsSenderId,
    to: customerNumber,
    messageUuid,
    status: 'submitted',
    timestamp: new Date().toISOString(),
  });
}
