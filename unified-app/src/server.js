'use strict';
// WCCRM unified application — ONE server for the public church website
// (/) and The Watchman's Diary workspace (/app). Zero npm dependencies
// (Node 22+). Interim origin: wccrm.skillzversity.com.
//
// Routing:
//   /api/contact, /api/prayer (POST) -> public website forms (no CSRF:
//     unauthenticated public forms; honeypot + rate limit in website.js)
//   /api/*                            -> Diary JSON API (CSRF double-submit)
//   /app, /app/*                      -> Diary SPA (index fallback)
//   everything else                   -> public website (pages, assets,
//     /admin office inbox, sitemap, robots, .html 301s)
//
// One database file: Diary schema (migrations v1-v2) + v3 public
// contact_messages. Public routes never read Diary tables; Diary routes
// never read contact_messages.
//
// Headers: nosniff / frame DENY / no-referrer / Permissions-Policy on
// every response; CSP is route-scoped (Diary strict CSP on /app + /api,
// public CSP on website routes — both script-src 'self', no inline
// scripts; JSON-LD data blocks stay inline as non-executable data).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { openDatabase } = require('./diary/db');
const { buildRoutes, resolveSession } = require('./diary/routes');
const S = require('./diary/security');
const { createWebsiteHandler } = require('./website');

const ROOT = path.join(__dirname, '..');
const cfg = {
  PORT: Number(process.env.PORT || 8790),
  HOST: process.env.HOST || '127.0.0.1',
  DB_PATH: process.env.DB_PATH || path.join(ROOT, 'data', 'wccrm.db'),
  COOKIE_SECURE: process.env.COOKIE_SECURE === '1',
  // Session cookie domain: configurable; defaults to .skillzversity.com
  // behind HTTPS so sessions issued by the old diary subdomain keep
  // working after cutover. Locally (no HTTPS) cookies stay host-only.
  // The CSRF cookie is always host-only (only this origin reads it).
  COOKIE_DOMAIN: process.env.COOKIE_DOMAIN || (process.env.COOKIE_SECURE === '1' ? '.skillzversity.com' : ''),
  TRUST_PROXY: process.env.TRUST_PROXY === '1',
  MAIL_TRANSPORT: process.env.MAIL_TRANSPORT || 'log',
  MAIL_FROM: process.env.MAIL_FROM || '',
  SMTP_HOST: process.env.SMTP_HOST || '', SMTP_PORT: process.env.SMTP_PORT || '587',
  SMTP_USER: process.env.SMTP_USER || '', SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_HELO: process.env.SMTP_HELO || '', SMTP_SERVERNAME: process.env.SMTP_SERVERNAME || '',
  // Public website
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || '',
  SITE_URL: (process.env.SITE_URL || 'https://wccrm.skillzversity.com').replace(/\/$/, ''),
  CONTENT_PATH: process.env.CONTENT_PATH || path.join(ROOT, 'content.json'),
  DRAFT_PATH: process.env.DRAFT_PATH || path.join(ROOT, 'content.draft.json'),
  PREVIEW_TOKEN: process.env.PREVIEW_TOKEN || '',
  SITE_NOW: process.env.SITE_NOW || '', // test hook: pin "now" (ISO string)
};
if (process.env.NODE_ENV === 'production' && !cfg.COOKIE_SECURE) {
  console.warn('[warn] COOKIE_SECURE is not 1 — set it to 1 when serving behind HTTPS (required for real use).');
}

const db = openDatabase(cfg.DB_PATH);
const limiter = new S.RateLimiter();
setInterval(() => limiter.prune(), 600_000).unref();
const routes = buildRoutes(db, cfg, limiter);
const website = createWebsiteHandler({ db, cfg });

const APP_DIR = path.join(ROOT, 'app');

// Diary asset versioning (as in the standalone Diary server): index.html
// references carry ?v=<content hash>; served refs are rewritten to
// absolute /app/<file>?v=… so deep links under /app/* resolve assets.
const APP_ASSET_FILES = ['styles.css', 'app.js', 'theme-init.js', 'logo.png', 'logo-on-dark.png', 'favicon-32.png', 'apple-touch-icon.png', 'manifest.webmanifest'];
const appAssetHash = new Map();
for (const rel of APP_ASSET_FILES) {
  try {
    appAssetHash.set(rel, crypto.createHash('sha256').update(fs.readFileSync(path.join(APP_DIR, rel))).digest('hex').slice(0, 10));
  } catch (_) { /* absent: leave unversioned */ }
}
function versionedAppIndex() {
  let html = fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');
  for (const [rel, h] of appAssetHash) html = html.split(`"${rel}"`).join(`"/app/${rel}?v=${h}"`);
  return html;
}
const APP_INDEX_HTML = versionedAppIndex();
const APP_INDEX_ETAG = '"' + crypto.createHash('sha256').update(APP_INDEX_HTML).digest('hex').slice(0, 16) + '"';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
const ASSET_EXTS = new Set(['.css', '.js', '.svg', '.woff2', '.webmanifest', '.png', '.ico', '.jpg', '.jpeg', '.gif', '.map', '.txt']);

const DIARY_CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
// Public pages: same strict posture. The theme-init script is an
// external file (/theme-init.js); the only inline <script> blocks are
// application/ld+json data blocks, which are not executable script.
const PUBLIC_CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

function baseHeaders(res, csp) {
  res.setHeader('Content-Security-Policy', csp);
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

function readJsonBody(req) {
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
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  const isDiaryApi = pathname.startsWith('/api/') && pathname !== '/api/contact' && pathname !== '/api/prayer';
  const isApp = pathname === '/app' || pathname.startsWith('/app/');
  baseHeaders(res, (isDiaryApi || isApp) ? DIARY_CSP : PUBLIC_CSP);

  const cookies = S.parseCookies(req);
  const setCookies = [];
  // Ensure a CSRF cookie exists for Diary surfaces (double-submit pattern).
  // Host-only: only this origin's Diary pages read it.
  let csrf = cookies.wd_csrf;
  if ((isDiaryApi || isApp) && !csrf) {
    csrf = S.newCsrfToken();
    setCookies.push(S.cookieString('wd_csrf', csrf, { secure: cfg.COOKIE_SECURE, maxAge: 14 * 86400 }));
  }
  const flushCookies = () => { if (setCookies.length) res.setHeader('Set-Cookie', setCookies); };

  try {
    // Public website form endpoints (before Diary dispatch: no CSRF —
    // these are unauthenticated public forms protected by honeypot +
    // per-IP rate limiting inside website.js). No Diary route collides
    // with /api/contact or /api/prayer, so the paths stay as they were.
    if (req.method === 'POST' && (pathname === '/api/contact' || pathname === '/api/prayer')) {
      return await website.handle(req, res, url);
    }

    if (isDiaryApi) {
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
      const body = req.method === 'GET' ? {} : await readJsonBody(req);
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

    if (isApp) {
      // Diary SPA: assets from app/, index fallback for non-asset paths.
      const rel = pathname === '/app' ? '' : pathname.slice('/app/'.length);
      const safe = path.normalize(path.join(APP_DIR, rel || 'index.html'));
      if (!safe.startsWith(APP_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
      const isFile = fs.existsSync(safe) && fs.statSync(safe).isFile();
      flushCookies();
      if (isFile && path.basename(safe) !== 'index.html') {
        const relKey = path.relative(APP_DIR, safe);
        const versioned = appAssetHash.get(relKey) && url.searchParams.get('v') === appAssetHash.get(relKey);
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(safe)] || 'application/octet-stream',
          'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'no-cache',
        });
        return res.end(fs.readFileSync(safe));
      }
      if (!isFile && ASSET_EXTS.has(path.extname(rel).toLowerCase())) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('Not found');
      }
      if (req.headers['if-none-match'] === APP_INDEX_ETAG) {
        res.writeHead(304, { ETag: APP_INDEX_ETAG, 'Cache-Control': 'no-cache' });
        return res.end();
      }
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache', ETag: APP_INDEX_ETAG });
      return res.end(APP_INDEX_HTML);
    }

    // Public website: pages, root assets, /admin, sitemap, robots, 301s, 404.
    return await website.handle(req, res, url);
  } catch (e) {
    flushCookies();
    if (isDiaryApi) {
      const status = e.status || 500;
      if (status >= 500) console.error('[error]', e);
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({
        ok: false,
        code: e.code || 'INTERNAL',
        message: status >= 500 ? 'Something went wrong on the server. Your entries were not saved — please try again.' : e.message,
      }));
    }
    console.error('[error]', e);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
    return res.end('Something went wrong. Please try again.');
  }
});

server.listen(cfg.PORT, cfg.HOST, () => {
  console.log(`WCCRM unified app listening on http://${cfg.HOST}:${cfg.PORT} (db: ${cfg.DB_PATH}, mail: ${cfg.MAIL_TRANSPORT})`);
});
