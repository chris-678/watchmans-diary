'use strict';
// UI checks for the "Evergreen Elevated" redesign: design tokens, self-hosted
// fonts, WCAG contrast (computed), CSP hygiene, served assets, and the
// fictional Ruth → Jordan → Daniel journey against the redesigned build.
// Fictional data only, throwaway database.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 18791;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-ui-'));
const DB = path.join(tmp, 'test.db');
const PUB = path.join(__dirname, '..', 'app');

let pass = 0; let fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass += 1; console.log(`  PASS ${name}`); }
  else { fail += 1; console.log(`  FAIL ${name} ${extra}`); }
}

function luminance(hex) {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(a, b) {
  const l1 = luminance(a); const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

class Client {
  constructor() { this.cookies = {}; }
  async req(method, url, body) {
    const headers = { 'Content-Type': 'application/json' };
    const cs = Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    if (cs) headers.Cookie = cs;
    if (method !== 'GET' && this.cookies.wd_csrf) headers['x-wd-csrf'] = this.cookies.wd_csrf;
    const res = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    for (const sc of (res.headers.getSetCookie ? res.headers.getSetCookie() : [])) {
      const [pair] = sc.split(';'); const idx = pair.indexOf('=');
      const k = pair.slice(0, idx); const v = pair.slice(idx + 1);
      if (v === '') delete this.cookies[k]; else this.cookies[k] = v;
    }
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch (_) {}
    return { status: res.status, json, text, headers: res.headers };
  }
  get(u) { return this.req('GET', u); }
  post(u, b) { return this.req('POST', u, b || {}); }
}
async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(BASE + '/api/setup/status'); if (r.ok) return; } catch (_) {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start');
}
function dstr(days) { return new Date(Date.now() + days * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' }); }

async function main() {
  console.log('== Design tokens & fonts ==');
  const css = fs.readFileSync(path.join(PUB, 'styles.css'), 'utf8');
  const js = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
  for (const token of ['#FAF6EC', '#12262B', '#46584F', '#0E4A3F', '#0B3D34', '#D9A441', '#87600F', '#A33D30']) {
    check(`token ${token} present`, css.includes(token));
  }
  check('Newsreader + Source Sans 3 declared', css.includes("'Newsreader'") && css.includes("'Source Sans 3'"));
  check('dark theme tokens present', css.includes('[data-theme="dark"]') && css.includes('prefers-color-scheme:dark'));
  check('brass-rule timeline margin present', /\.timeline::before\{[^}]*background:var\(--brass\)/.test(css));
  check('skeleton loading present', css.includes('.skeleton-bar') && js.includes('skeleton-list'));
  check('44px+ targets (btn min-height)', /\.btn\{[^}]*min-height:44px/.test(css));
  check('form inputs 16px (iOS zoom guard)', /font-size:16px/.test(css));
  check('reduced motion respected', css.includes('prefers-reduced-motion:reduce'));
  check('no inline styles or handlers (CSP)', !/style="/.test(js) && !/onclick=/.test(js) && !/style="/.test(html));
  check('church website link present', html.includes('href="/"') && js.includes('href="/"') && !html.includes('wccrm.skillzversity.com') && !js.includes('wccrm.skillzversity.com'));
  check('theme toggle wired in profile', js.includes('data-theme-choice') && js.includes('applyTheme'));
  check('deep-link restore after sign-in', js.includes('pendingRoute'));
  check('draft preservation wired', js.includes('saveDraft') && js.includes('Your draft is still here'));
  check('offline indicator wired', html.includes('offline-bar') && js.includes('bindOffline'));
  check('audience labelled before saving', js.includes('who will see this'));
  check('official logo installed (light + dark)', fs.existsSync(path.join(PUB, 'logo.png')) && fs.existsSync(path.join(PUB, 'logo-on-dark.png')) && !fs.existsSync(path.join(PUB, 'emblem.svg')));

  for (const f of ['newsreader-var.woff2', 'newsreader-400-italic.woff2', 'sourcesans3-var.woff2']) {
    const buf = fs.readFileSync(path.join(PUB, 'fonts', f));
    check(`font ${f} is valid woff2`, buf.slice(0, 4).toString('latin1') === 'wOF2' && buf.length > 10000, `${buf.length} bytes`);
  }

  console.log('== WCAG 2.2 AA contrast (computed) ==');
  const pairs = [
    ['ink on ivory', '#12262B', '#FAF6EC'], ['slate on ivory', '#46584F', '#FAF6EC'],
    ['evergreen on ivory', '#0E4A3F', '#FAF6EC'], ['white on evergreen', '#FFFFFF', '#0E4A3F'],
    ['gold-dark on ivory', '#87600F', '#FAF6EC'], ['brick on ivory', '#A33D30', '#FAF6EC'],
    ['white on brick', '#FFFFFF', '#A33D30'],
    ['ivory on evergreen field', '#FAF6EC', '#0B3D34'], ['dim ivory on evergreen field', '#D8E4D9', '#0B3D34'],
    ['gold-soft on evergreen field', '#EBCB8B', '#0B3D34'], ['gold ink on gold', '#221603', '#D9A441'],
    ['dark ivory on surface', '#FAF6EC', '#10332C'], ['dark muted on surface', '#BFD2C4', '#10332C'],
    ['dark evergreen text on bg', '#7FC4B2', '#0A2420'], ['dark ink on light evergreen', '#0E2A24', '#8FD0BE'],
    ['dark gold-soft on bg', '#EBCB8B', '#0A2420'], ['dark brick on bg', '#F0AFA4', '#0A2420'],
  ];
  for (const [name, a, b] of pairs) {
    const ratio = contrast(a, b);
    check(`${name} ${ratio.toFixed(2)}:1 >= 4.5`, ratio >= 4.5);
  }

  console.log('== Served assets & fictional journey ==');
  const server = spawn('node', [path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DB_PATH: DB, MAIL_TRANSPORT: 'log' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    await waitForServer();
    let r = await fetch(BASE + '/app/fonts/newsreader-var.woff2');
    check('font served as font/woff2', r.status === 200 && (r.headers.get('content-type') || '').includes('font/woff2'));
    r = await fetch(BASE + '/app/theme-init.js');
    const tiText = await r.text();
    check('theme-init served', r.status === 200 && tiText.includes('wd-theme'));
    check('diary theme-init reads wccrm-theme first (unified theme)', tiText.indexOf('wccrm-theme') > -1 && tiText.indexOf('wccrm-theme') < tiText.indexOf('wd-theme'));
    r = await fetch(BASE + '/app');
    const page = await r.text();
    check('shell carries offline bar + church link', page.includes('offline-bar') && page.includes('href="/"'));
    check('CSP allows self fonts only', (r.headers.get('content-security-policy') || '').includes("font-src 'self'"));
    // Regression (2026-12-19 stale-cache defects): assets must be
    // content-versioned and index.html must revalidate, so a redeploy can
    // never pair new HTML with an old cached stylesheet.
    check('index references versioned stylesheet', /\/app\/styles\.css\?v=[0-9a-f]{10}/.test(page));
    check('index references versioned app.js', /\/app\/app\.js\?v=[0-9a-f]{10}/.test(page));
    check('index carries color-scheme meta', page.includes('<meta name="color-scheme" content="light dark">'));
    check('index revalidates via ETag', Boolean(r.headers.get('etag')));
    const cssV = (page.match(/\/app\/styles\.css\?v=[0-9a-f]{10}/) || [])[0];
    r = await fetch(BASE + cssV);
    check('versioned CSS immutable', (r.headers.get('cache-control') || '').includes('immutable'));
    r = await fetch(BASE + '/app/styles.css');
    check('unversioned CSS revalidates', (r.headers.get('cache-control') || '').includes('no-cache'));
    r = await fetch(BASE + '/app/manifest.webmanifest');
    const manifest = await r.json();
    check('manifest scoped to /app/', manifest.scope === '/app/' && manifest.start_url === '/app/');

    const anon = new Client(); await anon.get('/api/setup/status');
    r = await anon.post('/api/setup/bootstrap', {
      assembly_name: 'Toronto', timezone: 'America/Toronto',
      admin_name: 'Mary Admin', admin_email: 'admin@test.local', admin_password: 'admin-password-1',
      pastor_name: 'Pastor Samuel', pastor_email: 'pastor@test.local', pastor_password: 'pastor-password-1',
    });
    const asm = r.json.assembly_id;
    const pastor = new Client(); await pastor.get('/api/setup/status');
    await pastor.post('/api/auth/login', { email: 'pastor@test.local', password: 'REDACTED' });
    async function worker(email, name) {
      const c = new Client(); await c.get('/api/setup/status');
      await c.post('/api/auth/register_request', { email, password: 'REDACTED', display_name: name });
      const pend = await pastor.get('/api/admin/pending_accounts');
      const acct = pend.json.accounts.find((a) => a.email === email);
      await pastor.post('/api/admin/approve_account', { account_id: acct.id, assembly_id: asm, role: 'missionary' });
      const lr = await c.post('/api/auth/login', { email, password: 'REDACTED' });
      c.accountId = lr.json.account.id;
      return c;
    }
    const ruth = await worker('ruth@test.local', 'Ruth Mensah');
    const daniel = await worker('daniel@test.local', 'Daniel Osei');

    r = await ruth.post('/api/people/register', {
      assembly_id: asm, person_kind: 'first_time_visitor', full_name: 'Jordan Test', age_band: '18 to 30',
      phone: '+1 (416) 555-0101', visit_date: dstr(0), introduced_by_account_id: daniel.accountId,
      permissions: [{ channel: 'call', status: 'granted', how: 'Verbal at welcome desk' }], idempotency_key: 'ui-jordan-1',
    });
    check('Ruth registers Jordan', r.json.ok === true, JSON.stringify(r.json));
    const jordanId = r.json.person.id;
    r = await pastor.post(`/api/people/${jordanId}/assign`, { worker_account_id: ruth.accountId, action_type: 'call', deadline: new Date(Date.now() + 86400000).toISOString(), instructions: 'Welcome call' });
    const ruthTask = r.json.task_id;
    r = await ruth.post(`/api/tasks/${ruthTask}/feedback`, { outcome: 'no_answer', method: 'call', summary: 'Called; no answer', next_step: 'Call Tuesday after 6 pm', next_contact_date: dstr(2) });
    check('Ruth records missed call with Tuesday next action', r.json.ok === true);
    r = await pastor.post(`/api/people/${jordanId}/comments`, { body: 'Try after 6 pm', audience: 'shared' });
    check('pastor shared comment saved', r.json.ok === true);
    r = await pastor.post(`/api/people/${jordanId}/reassign`, { worker_account_id: daniel.accountId, reason: 'Daniel introduced Jordan' });
    const danielTask = r.json.task_id;
    r = await daniel.get(`/api/tasks/${danielTask}`);
    check('Daniel sees prior attempt + next action', r.json.task.attempts.length === 1 && r.json.task.attempts[0].next_step === 'Call Tuesday after 6 pm');
    r = await daniel.get(`/api/people/${jordanId}`);
    check('Daniel sees pastor comment', r.json.person.comments.some((c) => c.body === 'Try after 6 pm'));
    r = await ruth.get(`/api/people/${jordanId}`);
    check('Ruth loses private access (registrar summary, no phone)', r.json.person.tier === 'registrar_summary' && !r.json.person.phone);
    r = await anon.get(`/api/people/${jordanId}`);
    check('anonymous sees none of it', r.json.ok === false);
    r = await anon.get('/api/session-check');
    check('anonymous session-check is false', r.json.signed_in === false);
    r = await daniel.get('/api/home/missionary');
    check('Daniel missionary home carries the follow-up', JSON.stringify(r.json).includes('Jordan'));
  } finally {
    server.kill();
  }

  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
}
main().catch((e) => { console.error(e); process.exit(1); });
