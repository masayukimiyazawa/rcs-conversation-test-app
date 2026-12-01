function mediaText(label, value) {
  if (!value) return `[${label}]`;
  return `[${label}] ${value.name || value.url || JSON.stringify(value)}`;
}

export function normalizeInbound(payload = {}) {
  const type = payload.message_type || (payload.channel === 'sms' && payload.text ? 'text' : 'unknown');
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
      text = mediaText('Image', payload.image);
      break;
    case 'video':
      text = mediaText('Video', payload.video);
      break;
    case 'audio':
      text = mediaText('Audio', payload.audio);
      break;
    case 'file':
      text = mediaText('File', payload.file);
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

  return { type, text: String(text).slice(0, 4000) };
}
