import { isAllowedVonageMediaUrl } from './media.js';

const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'file']);

function mediaText(label, value) {
  if (!value) return `[${label}]`;
  return `[${label}] ${value.name || value.url || JSON.stringify(value)}`;
}

function extractMedia(type, payload) {
  if (!MEDIA_TYPES.has(type)) return null;
  const value = payload[type];
  if (!value || typeof value !== 'object') return null;
  const url = typeof value.url === 'string' ? value.url : '';
  if (!url) return null;

  return {
    url,
    fileName: value.name || value.filename || '',
    mimeType: value.content_type || value.mime_type || '',
    proxy: isAllowedVonageMediaUrl(url),
  };
}

export function normalizeInbound(payload = {}) {
  const type = payload.message_type || (payload.channel === 'sms' && payload.text ? 'text' : 'unknown');
  const media = extractMedia(type, payload);
  let text = '';

  switch (type) {
    case 'text':
      text = payload.text || '';
      break;
    case 'reply':
      text = `[Suggestion] ${payload.reply?.title || payload.reply?.id || ''}`.trim();
      break;
    case 'button':
      text = `[Button] ${payload.button?.text || payload.button?.payload || ''}`.trim();
      break;
    case 'image':
      text = media ? '' : mediaText('Image', payload.image);
      break;
    case 'video':
      text = media ? '' : mediaText('Video', payload.video);
      break;
    case 'audio':
      text = media ? '' : mediaText('Audio', payload.audio);
      break;
    case 'file':
      text = media ? '' : mediaText('File', payload.file);
      break;
    case 'vcard':
      text = mediaText('vCard', payload.vcard);
      break;
    case 'location':
      text = `[Location] ${JSON.stringify(payload.location || {})}`;
      break;
    default:
      text = payload.text ? String(payload.text) : JSON.stringify(payload);
  }

  return { type, text: String(text).slice(0, 4000), media };
}
