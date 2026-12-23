'use strict';
// Security primitives: password hashing (scrypt), session tokens, CSRF, rate limiting.
const crypto = require('crypto');

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  try {
    const parts = String(stored).split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const [, N, r, p, saltB64, hashB64] = parts;
    const expected = Buffer.from(hashB64, 'base64');
    const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, {
      N: Number(N), r: Number(r), p: Number(p),
    });
    return crypto.timingSafeEqual(actual, expected);
  } catch (_) {
    return false;
  }
}

// Reset codes are low-entropy by nature; hash them with scrypt too, and cap attempts.
function hashCode(code) { return hashPassword(code); }
function verifyCode(code, stored) { return verifyPassword(code, stored); }

function newSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}
function newCsrfToken() {
  return crypto.randomBytes(24).toString('base64url');
}
function newId() {
  return crypto.randomUUID();
}
function newResetCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

// --- Rate limiting (in-memory; single-process deployment) ---
class RateLimiter {
  constructor() { this.buckets = new Map(); }
  // Returns true if allowed. limit hits per windowMs for key.
  allow(key, limit, windowMs, now = Date.now()) {
    let arr = this.buckets.get(key);
    if (!arr) { arr = []; this.buckets.set(key, arr); }
    const cutoff = now - windowMs;
    while (arr.length && arr[0] <= cutoff) arr.shift();
    if (arr.length >= limit) return false;
    arr.push(now);
    return true;
  }
  // Count without consuming (for failure-based lockouts we track separately in DB).
  prune(now = Date.now()) {
    for (const [k, arr] of this.buckets) {
      if (!arr.length || arr[arr.length - 1] < now - 3600_000) this.buckets.delete(k);
    }
  }
}

// --- Cookies ---
function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}
function cookieString(name, value, opts = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', `SameSite=${opts.sameSite || 'Lax'}`];
  if (opts.domain) parts.push(`Domain=${opts.domain}`);
  if (opts.httpOnly) parts.push('HttpOnly');
  if (opts.secure) parts.push('Secure');
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);
  return parts.join('; ');
}

// --- Input helpers ---
function cleanString(v, maxLen) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (s === '') return null;
  return maxLen ? s.slice(0, maxLen) : s;
}
function normalizeEmail(v) {
  const s = cleanString(v, 320);
  return s ? s.toLowerCase() : null;
}
function normalizePhone(v) {
  const s = cleanString(v, 40);
  if (!s) return null;
  let digits = s.replace(/[^\d]/g, '');
  // North American numbers: drop leading country code 1 so +1 (416)… and 416… group together.
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  return digits || null;
}
function isValidEmail(v) {
  return typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 320;
}

module.exports = {
  hashPassword, verifyPassword, hashCode, verifyCode,
  newSessionToken, hashToken, newCsrfToken, newId, newResetCode,
  RateLimiter, parseCookies, cookieString,
  cleanString, normalizeEmail, normalizePhone, isValidEmail,
};
