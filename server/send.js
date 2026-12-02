import { config, getPublicBaseUrl } from './config.js';
import { addMessage } from './store.js';
import { getVonageClient } from './vonageClient.js';
import { detectRcsType, isHttpUrl, RCS_MEDIA_TYPES } from './media.js';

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

export async function sendRcsMedia(
  { url, path, type, fileName, mimeType, size } = {},
  customerNumber = config.customerNumber,
) {
  const mediaUrl = String(url || '').trim();
  if (!isHttpUrl(mediaUrl)) {
    throw new Error('Media URL must be a public http(s) URL');
  }
  if (!customerNumber) throw new Error('customerNumber is not set');

  if (type === 'audio') {
    throw new Error('RCS audio is inbound-only via the Vonage Messages API. Use image, video, or file.');
  }

  const detected = detectRcsType(mimeType, fileName || mediaUrl);
  const mediaType = RCS_MEDIA_TYPES.includes(type) ? type : detected?.type;
  if (!RCS_MEDIA_TYPES.includes(mediaType)) {
    throw new Error('Unsupported media type. Use image (JPG/PNG), video (MP4/WebM/M4V), or file (PDF).');
  }

  const base = getPublicBaseUrl();
  if (mediaUrl.startsWith(`${base}/media/`) && !base.startsWith('https://')) {
    throw new Error(
      'Uploaded media needs a public HTTPS base URL. Set PUBLIC_BASE_URL (Cloudflare Tunnel) or deploy to VCR.',
    );
  }

  const result = await getVonageClient().messages.send({
    messageType: mediaType,
    channel: 'rcs',
    to: customerNumber,
    from: config.rcsSenderId,
    [mediaType]: { url: mediaUrl },
  });

  const messageUuid = result?.messageUUID || result?.messageUuid || result?.message_uuid || '';

  return addMessage({
    direction: 'outbound',
    channel: 'rcs',
    type: mediaType,
    text: '',
    media: {
      url: mediaUrl,
      path: path || '',
      mimeType: mimeType || '',
      fileName: fileName || '',
      size: Number(size) || 0,
      proxy: false,
    },
    from: config.rcsSenderId,
    to: customerNumber,
    messageUuid,
    status: 'submitted',
    timestamp: new Date().toISOString(),
  });
}
