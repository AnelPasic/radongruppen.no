import { HttpError } from './http.mjs';

export const orderAdminUsername = 'ordreansvarlig';
export const orderAdminPasswordAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
const cookieName = '__Host-rg-order-session';
const cookieOptions = '; Secure; HttpOnly; SameSite=Strict';
const sessionSeconds = 2 * 60 * 60;
const rateWindow = 10 * 60_000;
const encoder = new TextEncoder();
const shortPasswordFormat = new RegExp('^[' + orderAdminPasswordAlphabet + ']{8}$');
const legacyPasswordFormat = /^[A-Za-z0-9_-]{43}$/;
const hashFormat = /^(pbkdf2-v2|hmac-sha256)\$([a-f0-9]{32})\$([a-f0-9]{64})$/;
const passwordCheck = encoder.encode('radongruppen-order-password-check-v2');
const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
const bytesFromHex = value => Uint8Array.from(value.match(/../g), byte => Number.parseInt(byte, 16));

export function orderAdminConfigured(env) {
  return Boolean(env.ORDERS && hashFormat.test(env.ORDER_ADMIN_PASSWORD_HASH ?? '') &&
    /^[a-f0-9]{64}$/.test(env.ORDER_ADMIN_SESSION_SECRET ?? ''));
}

async function authKey(secret, usage) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

async function orderPasswordKey(password, secret, salt, usage) {
  const material = await crypto.subtle.importKey('raw',
    encoder.encode('radongruppen-order-password-v2:' + secret + ':' + password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: bytesFromHex(salt), iterations: 16_384 },
    material, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, [usage]);
}

export async function hashOrderAdminPassword(password, secret, salt) {
  const key = await orderPasswordKey(password, secret, salt, 'sign');
  return 'pbkdf2-v2$' + salt + '$' + hex(await crypto.subtle.sign('HMAC', key, passwordCheck));
}

async function verifyOrderAdminPassword(env, password) {
  const [, version, salt, hash] = hashFormat.exec(env.ORDER_ADMIN_PASSWORD_HASH);
  if (version === 'pbkdf2-v2') {
    if (!shortPasswordFormat.test(password)) return false;
    const key = await orderPasswordKey(password, env.ORDER_ADMIN_SESSION_SECRET, salt, 'verify');
    return crypto.subtle.verify('HMAC', key, bytesFromHex(hash), passwordCheck);
  }
  // Accept existing high-entropy credentials until the operator rotates them.
  if (!legacyPasswordFormat.test(password)) return false;
  const key = await authKey(password, 'verify');
  return crypto.subtle.verify('HMAC', key, bytesFromHex(hash), encoder.encode('radongruppen-order-password:' + salt));
}

async function keyedHash(env, value) {
  const key = await authKey(env.ORDER_ADMIN_SESSION_SECRET, 'sign');
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(value)));
}

async function limitLogin(request, env) {
  const now = Date.now();
  const expires = (Math.floor(now / rateWindow) + 1) * rateWindow;
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  for (const [scope, max] of [['ip:' + ip, 5], ['global', 30]]) {
    const bucket = await keyedHash(env, 'order-admin-login:' + expires + ':' + scope);
    const result = await env.ORDERS.prepare(`INSERT INTO shop_limits (bucket, hits, expires_at) VALUES (?, 1, ?)
      ON CONFLICT(bucket) DO UPDATE SET hits = hits + 1 WHERE hits < ?`).bind(bucket, expires, max).run();
    if (result.meta.changes !== 1) {
      throw new HttpError(429, 'For mange innloggingsforsøk. Vent litt og prøv igjen.', {
        retryAfter: Math.ceil((expires - now) / 1000),
      });
    }
  }
}

function sessionToken(request) {
  const prefix = cookieName + '=';
  const matching = (request.headers.get('Cookie') ?? '').split(';').map(pair => pair.trim())
    .filter(pair => pair.startsWith(prefix));
  const token = matching.length === 1 ? matching[0].slice(prefix.length) : '';
  return /^[a-f0-9]{64}$/.test(token) ? token : '';
}

function sessionHash(env, token) {
  return keyedHash(env, 'order-admin-session:' + env.SHOP_ORIGIN + ':' + env.ORDER_ADMIN_PASSWORD_HASH + ':' + token);
}

export async function orderAdminSignedIn(request, env) {
  const token = sessionToken(request);
  if (!token) return false;
  const hash = await sessionHash(env, token);
  return Boolean(await env.ORDERS.prepare('SELECT 1 FROM shop_admin_sessions WHERE token_hash = ? AND expires_at > ?')
    .bind(hash, Date.now()).first());
}

export async function signInOrderAdmin(request, env, fields) {
  await limitLogin(request, env);
  const password = fields.get('password') ?? '';
  const valid = await verifyOrderAdminPassword(env, password);
  if (!valid || fields.get('username') !== orderAdminUsername) return null;
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.ORDERS.prepare('INSERT INTO shop_admin_sessions (token_hash, expires_at) VALUES (?, ?)')
    .bind(await sessionHash(env, token), Date.now() + sessionSeconds * 1000).run();
  return cookieName + '=' + token + '; Path=/; Max-Age=' + sessionSeconds + cookieOptions;
}

export async function signOutOrderAdmin(request, env) {
  const token = sessionToken(request);
  if (token) await env.ORDERS.prepare('DELETE FROM shop_admin_sessions WHERE token_hash = ?')
    .bind(await sessionHash(env, token)).run();
  return cookieName + '=; Path=/; Max-Age=0' + cookieOptions;
}
