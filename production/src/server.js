'use strict';
// The Watchman's Diary — production server. Zero npm dependencies (Node 22+).
// Serves the static frontend from ../public and the JSON API from routes.js.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { openDatabase } = require('./db');
const { buildRoutes, resolveSession } = require('./routes');
const S = require('./security');

const cfg = {
  PORT: Number(process.env.PORT || 8788),
  HOST: process.env.HOST || '127.0.0.1',
  DB_PATH: process.env.DB_PATH || path.join(__dirname, '..', 'data', 'watchmans-diary.db'),
  COOKIE_SECURE: process.env.COOKIE_SECURE === '1',
  // Scope session + CSRF cookies to the parent domain in production so the
  // public church site (wccrm.skillzversity.com) can use /api/session-check
  // with credentials. Locally (no HTTPS) cookies stay host-only.
  COOKIE_DOMAIN: process.env.COOKIE_DOMAIN || (process.env.COOKIE_SECURE === '1' ? '.skillzversity.com' : ''),
  TRUST_PROXY: process.env.TRUST_PROXY === '1',
  MAIL_TRANSPORT: process.env.MAIL_TRANSPORT || 'log',
  MAIL_FROM: process.env.MAIL_FROM || '',
  SMTP_HOST: process.env.SMTP_HOST || '', SMTP_PORT: process.env.SMTP_PORT || '587',
  SMTP_USER: process.env.SMTP_USER || '', SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_HELO: process.env.SMTP_HELO || '', SMTP_SERVERNAME: process.env.SMTP_SERVERNAME || '',
};
if (process.env.NODE_ENV === 'production' && !cfg.COOKIE_SECURE) {
  console.warn('[warn] COOKIE_SECURE is not 1 — set it to 1 when serving behind HTTPS (required for real use).');
}

const db = openDatabase(cfg.DB_PATH);
const limiter = new S.RateLimiter();
setInterval(() => limiter.prune(), 600_000).unref();
const routes = buildRoutes(db, cfg, limiter);

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// Asset versioning: index.html references carry ?v=<content hash> so a
// redeploy can never pair new HTML with stale cached CSS/JS. Versioned
// assets are immutable; index.html revalidates via ETag.
const ASSET_FILES = ['styles.css', 'app.js', 'theme-init.js', 'emblem.svg', 'icon.svg', 'manifest.webmanifest'];
const assetHash = new Map();
for (const rel of ASSET_FILES) {
  try {
    assetHash.set(rel, crypto.createHash('sha256').update(fs.readFileSync(path.join(PUBLIC_DIR, rel))).digest('hex').slice(0, 10));
  } catch (_) { /* absent: leave unversioned */ }
}
function versionedIndex() {
  let html = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
  for (const [rel, h] of assetHash) html = html.split(`"${rel}"`).join(`"${rel}?v=${h}"`);
  return html;
}
const INDEX_HTML = versionedIndex();
const INDEX_ETAG = '"' + crypto.createHash('sha256').update(INDEX_HTML).digest('hex').slice(0, 16) + '"';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function securityHeaders(res) {
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (cfg.COOKIE_SECURE) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

function matchRoute(method, pathname) {
  // Literal routes win over parameterised ones (e.g. /api/tasks/mine before /api/tasks/:id).
  const ordered = [...routes.filter((r) => !r.pattern.includes(':')), ...routes.filter((r) => r.pattern.includes(':'))];
  for (const r of ordered) {
    if (r.method !== method) continue;
    const pat = r.pattern.split('/').filter(Boolean);
    const seg = pathname.split('/').filter(Boolean);
    if (pat.length !== seg.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < pat.length; i++) {
      if (pat[i].startsWith(':')) params[pat[i].slice(1)] = decodeURIComponent(seg[i]);
      else if (pat[i] !== seg[i]) { ok = false; break; }
    }
    if (ok) return { handler: r.handler, params };
  }
  return null;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 1_000_000) { reject(new Error('Body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (_) { reject(Object.assign(new Error('Invalid JSON body.'), { code: 'VALIDATION', status: 400 })); }
    });
    req.on('error', reject);
  });
}

function clientIp(req) {
  if (cfg.TRUST_PROXY && req.headers['x-forwarded-for']) {
    return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

const server = http.createServer(async (req, res) => {
  securityHeaders(res);
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  const cookies = S.parseCookies(req);
  const setCookies = [];
  // Ensure a CSRF cookie exists (double-submit pattern).
  let csrf = cookies.wd_csrf;
  if (!csrf) {
    csrf = S.newCsrfToken();
    // CSRF cookie stays host-only: only diary pages read it, and the
    // cross-origin session-check is a GET that needs no CSRF token.
    setCookies.push(S.cookieString('wd_csrf', csrf, { secure: cfg.COOKIE_SECURE, maxAge: 14 * 86400 }));
  }
  const flushCookies = () => { if (setCookies.length) res.setHeader('Set-Cookie', setCookies); };
  // Only /api/session-check is readable cross-origin, and only by the public
  // church website. It returns a boolean; credentials are allowed so the
  // browser sends the diary session cookie with the check.
  const SESSION_CHECK_ORIGIN = 'https://wccrm.skillzversity.com';
  const isSessionCheck = pathname === '/api/session-check';
  if (isSessionCheck && req.headers.origin === SESSION_CHECK_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', SESSION_CHECK_ORIGIN);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }

  try {
    if (isSessionCheck && req.method === 'OPTIONS') {
      if (req.headers.origin === SESSION_CHECK_ORIGIN) {
        res.setHeader('Access-Control-Allow-Methods', 'GET');
        res.setHeader('Access-Control-Max-Age', '600');
      }
      res.writeHead(204);
      return res.end();
    }
    if (pathname.startsWith('/api/')) {
      if (!limiter.allow(`global:${clientIp(req)}`, 300, 60_000)) {
        flushCookies();
        res.writeHead(429, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, code: 'RATE_LIMITED', message: 'Too many requests. Slow down and try again.' }));
      }
      const matched = matchRoute(req.method, pathname);
      if (!matched) {
        flushCookies();
        res.writeHead(404, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, code: 'NOT_FOUND', message: 'That record is not available.' }));
      }
      if (req.method !== 'GET') {
        const header = req.headers['x-wd-csrf'];
        if (!header || header !== csrf) {
          flushCookies();
          res.writeHead(403, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: false, code: 'FORBIDDEN', message: 'Security check failed. Reload the page and try again.' }));
        }
      }
      const body = req.method === 'GET' ? {} : await readBody(req);
      const ctx = {
        req, body, params: matched.params, query: Object.fromEntries(url.searchParams),
        ip: clientIp(req),
        session: resolveSession(db, req),
        setSessionCookie(token) {
          // Expire any legacy host-only cookie first so the browser cannot
          // send a stale duplicate alongside the domain-scoped one.
          if (cfg.COOKIE_DOMAIN) setCookies.push(S.cookieString('wd_session', '', { httpOnly: true, secure: cfg.COOKIE_SECURE, maxAge: 0 }));
          setCookies.push(S.cookieString('wd_session', token, { httpOnly: true, secure: cfg.COOKIE_SECURE, maxAge: 14 * 86400, domain: cfg.COOKIE_DOMAIN || undefined }));
        },
        clearSessionCookie() {
          setCookies.push(S.cookieString('wd_session', '', { httpOnly: true, secure: cfg.COOKIE_SECURE, maxAge: 0 }));
          if (cfg.COOKIE_DOMAIN) setCookies.push(S.cookieString('wd_session', '', { httpOnly: true, secure: cfg.COOKIE_SECURE, maxAge: 0, domain: cfg.COOKIE_DOMAIN }));
        },
      };
      const result = await matched.handler(ctx);
      flushCookies();
      if (result && result.__csv) {
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${result.__filename}"`,
          'Cache-Control': 'no-store',
        });
        return res.end(result.__csv);
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ ok: true, ...result }));
    }

    // Static frontend (SPA fallback to index.html)
    const safe = path.normalize(path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname));
    if (!safe.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
    const isFile = fs.existsSync(safe) && fs.statSync(safe).isFile();
    flushCookies();
    if (!isFile || path.basename(safe) === 'index.html') {
      if (req.headers['if-none-match'] === INDEX_ETAG) {
        res.writeHead(304, { ETag: INDEX_ETAG, 'Cache-Control': 'no-cache' });
        return res.end();
      }
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache', ETag: INDEX_ETAG });
      return res.end(INDEX_HTML);
    }
    const rel = path.relative(PUBLIC_DIR, safe);
    const versioned = assetHash.get(rel) && url.searchParams.get('v') === assetHash.get(rel);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(safe)] || 'application/octet-stream',
      'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    return res.end(fs.readFileSync(safe));
  } catch (e) {
    flushCookies();
    const status = e.status || 500;
    if (status >= 500) console.error('[error]', e);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({
      ok: false,
      code: e.code || 'INTERNAL',
      message: status >= 500 ? 'Something went wrong on the server. Your entries were not saved — please try again.' : e.message,
    }));
  }
});

server.listen(cfg.PORT, cfg.HOST, () => {
  console.log(`The Watchman's Diary listening on http://${cfg.HOST}:${cfg.PORT} (db: ${cfg.DB_PATH}, mail: ${cfg.MAIL_TRANSPORT})`);
});
