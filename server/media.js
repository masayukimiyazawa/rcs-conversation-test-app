import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import multer from 'multer';
import { config, getPublicBaseUrl } from './config.js';

const MIME_TYPES = {
  'image/jpeg': { type: 'image', ext: '.jpg' },
  'image/jpg': { type: 'image', ext: '.jpg' },
  'image/png': { type: 'image', ext: '.png' },
  'video/mp4': { type: 'video', ext: '.mp4' },
  'video/webm': { type: 'video', ext: '.webm' },
  'video/x-m4v': { type: 'video', ext: '.m4v' },
  'video/m4v': { type: 'video', ext: '.m4v' },
  'application/pdf': { type: 'file', ext: '.pdf' },
};

const EXT_TYPES = {
  '.jpg': { type: 'image', ext: '.jpg' },
  '.jpeg': { type: 'image', ext: '.jpg' },
  '.png': { type: 'image', ext: '.png' },
  '.mp4': { type: 'video', ext: '.mp4' },
  '.webm': { type: 'video', ext: '.webm' },
  '.m4v': { type: 'video', ext: '.m4v' },
  '.pdf': { type: 'file', ext: '.pdf' },
};

export const RCS_MEDIA_TYPES = ['image', 'video', 'file'];

export function detectRcsType(mimeType, fileNameOrUrl) {
  const mime = String(mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (MIME_TYPES[mime]) return MIME_TYPES[mime];

  let name = String(fileNameOrUrl || '');
  if (/^https?:\/\//i.test(name)) {
    try {
      name = new URL(name).pathname;
    } catch {
      return null;
    }
  }
  const ext = path.extname(name).toLowerCase();
  return EXT_TYPES[ext] || null;
}

export function isHttpUrl(value) {
  try {
    const url = new URL(String(value));
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function isAllowedVonageMediaUrl(value) {
  try {
    const url = new URL(String(value));
    if (url.protocol !== 'https:') return false;
    if (url.username || url.password) return false;
    if (url.port && url.port !== '443') return false;
    return /(^|\.)(nexmo\.com|vonage\.com)$/i.test(url.hostname);
  } catch {
    return false;
  }
}

export function toPublicMediaUrl(fileName) {
  const base = getPublicBaseUrl().replace(/\/$/, '');
  return `${base}/media/${encodeURIComponent(fileName)}`;
}

fs.mkdirSync(config.uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadDir),
  filename: (_req, file, cb) => {
    const detected = detectRcsType(file.mimetype, file.originalname);
    // Always use the extension derived from the validated MIME type so an
    // uploaded file can never be served as a different (e.g. HTML) type.
    cb(null, `${crypto.randomUUID()}${detected?.ext || ''}`);
  },
});

function fileFilter(_req, file, cb) {
  if (!detectRcsType(file.mimetype, file.originalname)) {
    const error = new Error('unsupported_media_type');
    error.status = 415;
    return cb(error);
  }
  return cb(null, true);
}

export const uploadMedia = multer({
  storage,
  fileFilter,
  limits: { fileSize: config.maxUploadBytes, files: 1 },
}).single('file');
