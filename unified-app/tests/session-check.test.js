'use strict';
// Tests for GET /api/session-check (unified app: same-origin public website).
// Runs the real server against a throwaway database with fictional data only.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 18789;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-session-check-'));
const DB = path.join(tmp, 'test.db');

let pass = 0; let fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass += 1; console.log(`  PASS ${name}`); }
  else { fail += 1; console.log(`  FAIL ${name} ${extra}`); }
}

class Client {
  constructor() { this.cookies = {}; }
  async req(method, url, body, extraHeaders) {
    const headers = { 'Content-Type': 'application/json', ...(extraHeaders || {}) };
    const cookieStr = Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    if (cookieStr) headers.Cookie = cookieStr;
    if (method !== 'GET' && this.cookies.wd_csrf) headers['x-wd-csrf'] = this.cookies.wd_csrf;
    const res = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const sc of setCookies) {
      const [pair] = sc.split(';');
      const idx = pair.indexOf('=');
      const k = pair.slice(0, idx); const v = pair.slice(idx + 1);
      if (v === '') delete this.cookies[k]; else this.cookies[k] = v;
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) { /* ignore */ }
    return { status: res.status, json, text, headers: res.headers, setCookies };
  }
  get(u, h) { return this.req('GET', u, undefined, h); }
  post(u, b) { return this.req('POST', u, b || {}); }
}

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(BASE + '/api/setup/status'); if (r.ok) return; } catch (_) {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start');
}

async function main() {
  const server = spawn('node', [path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DB_PATH: DB, MAIL_TRANSPORT: 'log', COOKIE_DOMAIN: '.skillzversity.com' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    await waitForServer();
    console.log('== /api/session-check ==');
    const anon = new Client();
    await anon.get('/api/setup/status');

    let r = await anon.get('/api/session-check');
    check('signed-out returns signed_in false', r.status === 200 && r.json.ok === true && r.json.signed_in === false, JSON.stringify(r.json));
    check('signed-out response carries no account data', !('account' in r.json) && !JSON.stringify(r.json).includes('@'));

    r = await anon.post('/api/setup/bootstrap', {
      assembly_name: 'Toronto', timezone: 'America/Toronto',
      admin_name: 'Mary Admin', admin_email: 'admin@test.local', admin_password: 'admin-password-1',
      pastor_name: 'Pastor Samuel', pastor_email: 'pastor@test.local', pastor_password: 'pastor-password-1',
    });
    check('bootstrap for session-check tests', r.json.ok === true, JSON.stringify(r.json));

    const pastor = new Client();
    await pastor.get('/api/setup/status');
    r = await pastor.post('/api/auth/login', { email: 'pastor@test.local', password: 'REDACTED' });
    check('pastor login', r.json.ok === true);
    const sessionCookie = (r.setCookies || []).find((c) => c.startsWith('wd_session=') && !c.includes('Max-Age=0'));
    check('session cookie scoped Domain=.skillzversity.com when configured', !!sessionCookie && sessionCookie.includes('Domain=.skillzversity.com'), sessionCookie || 'none');
    check('session cookie still HttpOnly + SameSite=Lax', !!sessionCookie && sessionCookie.includes('HttpOnly') && sessionCookie.includes('SameSite=Lax'));
    const freshApp = await fetch(BASE + '/app');
    const csrfCookie = (freshApp.headers.getSetCookie ? freshApp.headers.getSetCookie() : []).find((c) => c.startsWith('wd_csrf='));
    check('CSRF cookie stays host-only (no Domain)', !!csrfCookie && !csrfCookie.includes('Domain='), csrfCookie || 'none');

    r = await pastor.get('/api/session-check');
    check('signed-in returns signed_in true', r.json.ok === true && r.json.signed_in === true, JSON.stringify(r.json));
    check('signed-in response is boolean-only (no name/email/role)', Object.keys(r.json).sort().join(',') === 'ok,signed_in' && !JSON.stringify(r.json).includes('pastor@test.local') && !JSON.stringify(r.json).includes('Samuel'));

    // Unified app: the public website is same-origin, so session-check
    // needs (and grants) no CORS. The old cross-origin special-case is
    // retired; any Origin header must receive no CORS grant.
    r = await pastor.get('/api/session-check', { Origin: 'https://wccrm.skillzversity.com' });
    check('same-origin check works with Origin header present', r.json.ok === true && r.json.signed_in === true);
    check('no CORS grant issued (same-origin by design)', r.headers.get('access-control-allow-origin') === null);

    r = await pastor.get('/api/session-check', { Origin: 'https://evil.example.com' });
    check('CORS does not allow other origins', r.headers.get('access-control-allow-origin') === null);

    const preflight = await fetch(BASE + '/api/session-check', { method: 'OPTIONS', headers: { Origin: 'https://wccrm.skillzversity.com', 'Access-Control-Request-Method': 'GET' } });
    check('preflight gets no CORS grant (CORS retired)', preflight.headers.get('access-control-allow-origin') === null && preflight.headers.get('access-control-allow-methods') === null);

    const preflightBad = await fetch(BASE + '/api/session-check', { method: 'OPTIONS', headers: { Origin: 'https://evil.example.com', 'Access-Control-Request-Method': 'GET' } });
    check('preflight from other origin gets no CORS grant', preflightBad.headers.get('access-control-allow-origin') === null);

    // Other API routes must not gain CORS either.
    r = await pastor.get('/api/auth/session', { Origin: 'https://wccrm.skillzversity.com' });
    check('session payload route has no cross-origin grant', r.headers.get('access-control-allow-origin') === null);

    // A forged/unknown session cookie reads as signed out, never an error leak.
    const forged = new Client();
    forged.cookies.wd_session = 'not-a-real-token';
    r = await forged.get('/api/session-check');
    check('unknown session token returns signed_in false', r.json.ok === true && r.json.signed_in === false);

    // After sign-out the check flips back to false.
    await pastor.post('/api/auth/logout', {});
    r = await pastor.get('/api/session-check');
    check('after sign-out returns signed_in false', r.json.signed_in === false);

    console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
    process.exitCode = fail ? 1 : 0;
  } finally {
    server.kill();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
