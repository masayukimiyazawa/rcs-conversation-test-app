import crypto from 'node:crypto';
import { config } from './config.js';

const sessions = new Map();

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

function generateSessionId() {
  return crypto.randomBytes(32).toString('hex');
}

function isSecure() {
  return (
    config.publicBaseUrl?.startsWith('https://') ||
    process.env.NODE_ENV === 'production'
  );
}

export function parseSessionId(req) {
  const cookies = req.headers.cookie || '';
  const match = cookies.match(
    new RegExp(`(?:^|; )${encodeURIComponent(config.sessionCookieName)}=([^;]*)`)
  );
  return match ? match[1] : null;
}

export function isAuthenticated(req) {
  const sessionId = parseSessionId(req);
  if (!sessionId) return false;
  const session = sessions.get(sessionId);
  if (!session || session.expiresAt < Date.now()) {
    sessions.delete(sessionId);
    return false;
  }
  return true;
}

export function getSessionUser(req) {
  const sessionId = parseSessionId(req);
  if (!sessionId) return null;
  return sessions.get(sessionId)?.user || null;
}

export function createSession(res, user) {
  const sessionId = generateSessionId();
  const expiresAt = Date.now() + SESSION_TTL_MS;
  sessions.set(sessionId, { user, expiresAt });

  res.cookie(config.sessionCookieName, sessionId, {
    httpOnly: true,
    secure: isSecure(),
    sameSite: 'lax',
    maxAge: SESSION_TTL_MS,
    path: '/',
  });

  return sessionId;
}

export function destroySession(req, res) {
  const sessionId = parseSessionId(req);
  if (sessionId) sessions.delete(sessionId);
  res.clearCookie(config.sessionCookieName, { path: '/' });
}

export function requireAuth(req, res, next) {
  if (!isAuthenticated(req)) {
    return res.status(401).json({ error: 'authentication_required' });
  }
  return next();
}

export function cleanupExpiredSessions() {
  const now = Date.now();
  for (const [sessionId, session] of sessions.entries()) {
    if (session.expiresAt < now) sessions.delete(sessionId);
  }
}

setInterval(cleanupExpiredSessions, 15 * 60 * 1000);
