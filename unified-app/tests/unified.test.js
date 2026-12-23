'use strict';
// Unified-app tests: one origin, one database, strict separation between
// the public website and The Watchman's Diary workspace.
// Fictional data only, throwaway database.
// Note: the diary.skillzversity.com -> /app redirect is deployment-level
// (reverse proxy / DNS), so it is intentionally not asserted here.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const PORT = 18797;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-unified-'));
const DB = path.join(tmp, 'wccrm.db');

let pass = 0; let fail = 0; const failures = [];
function check(name, cond, extra = '') {
  if (cond) { pass += 1; console.log(`  PASS ${name}`); }
  else { fail += 1; failures.push(name); console.log(`  FAIL ${name} ${extra}`); }
}

class Client {
  constructor() { this.cookies = {}; }
  async req(method, url, body) {
    const headers = { 'Content-Type': 'application/json' };
    const cs = Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    if (cs) headers.Cookie = cs;
    if (method !== 'GET' && this.cookies.wd_csrf) headers['x-wd-csrf'] = this.cookies.wd_csrf;
    const res = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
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
  const server = spawn('node', [path.join(__dirname, '..', 'src', 'server.js')], {
    env: {
      ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DB_PATH: DB,
      MAIL_TRANSPORT: 'log', ADMIN_PASSWORD: 'office-test-password',
      SITE_NOW: '2026-12-19T14:45:00Z', COOKIE_DOMAIN: '.skillzversity.com',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (d) => { serverLog += d; });
  server.stderr.on('data', (d) => { serverLog += d; });
  try {
    await waitForServer();

    console.log('== One origin: public site + Diary shell ==');
    let r = await fetch(BASE + '/');
    const home = await r.text();
    check('GET / serves public website', r.status === 200 && home.includes('Come <em>worship</em> with us.'));
    check('public CSP is strict (script-src self, no unsafe-inline)',
      (r.headers.get('content-security-policy') || '').includes("script-src 'self'") &&
      !(r.headers.get('content-security-policy') || '').includes('unsafe-inline'));
    check('masthead Sign in points to /app', home.includes('data-signin-link') && home.includes('href="/app"'));
    check('no diary subdomain references on public pages', !home.includes('diary.skillzversity.com'));

    r = await fetch(BASE + '/app');
    const shell = await r.text();
    check('anonymous GET /app returns sign-in shell', r.status === 200 && shell.includes("The Watchman's Diary") && shell.includes('auth-root'));
    check('/app index refs are absolute + versioned under /app/', /\/app\/styles\.css\?v=[0-9a-f]{10}/.test(shell) && /\/app\/app\.js\?v=[0-9a-f]{10}/.test(shell));
    check('/app keeps Diary strict CSP', (r.headers.get('content-security-policy') || '').includes("script-src 'self'") && (r.headers.get('content-security-policy') || '').includes("frame-ancestors 'none'"));
    check('/app index revalidates via ETag', Boolean(r.headers.get('etag')) && (r.headers.get('cache-control') || '').includes('no-cache'));
    check('Diary topbar Church website link goes to /', shell.includes('class="church-link" href="/"'));

    r = await fetch(BASE + '/app/people/some-deep-link');
    check('/app deep link falls back to SPA index', r.status === 200 && (await r.text()).includes("The Watchman's Diary"));
    r = await fetch(BASE + '/app/no-such-asset.css');
    check('missing /app asset 404s (no HTML-as-CSS)', r.status === 404);
    r = await fetch(BASE + '/app/manifest.webmanifest');
    const manifest = await r.json();
    check('manifest scope/start_url are /app/', manifest.scope === '/app/' && manifest.start_url === '/app/');

    console.log('== Private API stays private ==');
    const anon = new Client(); await anon.get('/api/setup/status');
    r = await anon.get('/api/people');
    check('anonymous GET /api/people -> 401', r.status === 401 && r.json.ok === false, `status ${r.status}`);
    r = await anon.get('/api/auth/session');
    check('anonymous GET /api/auth/session -> 401', r.status === 401);
    r = await anon.get('/api/session-check');
    check('anonymous session-check is boolean false', r.json.ok === true && r.json.signed_in === false && Object.keys(r.json).length === 2);
    r = await fetch(BASE + '/api/contact', { method: 'GET' });
    check('GET /api/contact is not a Diary route (404 JSON)', r.status === 404);
    r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'x@test.local', password: 'x' }) });
    check('Diary POST without CSRF token -> 403', r.status === 403);

    console.log('== Bootstrap + Ruth -> Jordan -> Daniel on unified server ==');
    r = await anon.post('/api/setup/bootstrap', {
      assembly_name: 'Toronto', timezone: 'America/Toronto',
      assembly_address: '190 Milvan Drive, Unit 3, Toronto, ON M9L 1Z9',
      admin_name: 'Mary Admin', admin_email: 'admin@test.local', admin_password: 'admin-password-1',
      pastor_name: 'Pastor Samuel', pastor_email: 'pastor@test.local', pastor_password: 'pastor-password-1',
    });
    check('bootstrap works on unified DB', r.json.ok === true, JSON.stringify(r.json));
    const asm = r.json.assembly_id;
    const pastor = new Client(); await pastor.get('/api/setup/status');
    r = await pastor.post('/api/auth/login', { email: 'pastor@test.local', password: 'REDACTED' });
    check('pastor login', r.json.ok === true);
    r = await pastor.get('/api/session-check');
    check('masthead session state flips with real session cookie (signed_in true)', r.json.signed_in === true);
    r = await fetch(BASE + '/', { headers: { Cookie: `wd_session=${pastor.cookies.wd_session}` } });
    const homeSignedIn = await r.text();
    check('public page still serves signed-in visitor (JS flips masthead)', r.status === 200 && homeSignedIn.includes('data-signin-link'));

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
      permissions: [{ channel: 'call', status: 'granted', how: 'Verbal at welcome desk' }], idempotency_key: 'unified-jordan-1',
    });
    check('Ruth registers Jordan', r.json.ok === true, JSON.stringify(r.json));
    const jordanId = r.json.person.id;
    r = await pastor.post(`/api/people/${jordanId}/assign`, { worker_account_id: ruth.accountId, action_type: 'call', deadline: new Date(Date.now() + 86400000).toISOString(), instructions: 'Welcome call' });
    const ruthTask = r.json.task_id;
    r = await ruth.post(`/api/tasks/${ruthTask}/feedback`, { outcome: 'no_answer', method: 'call', summary: 'Called; no answer', next_step: 'Call Tuesday after 6 pm', next_contact_date: dstr(2) });
    check('Ruth records missed call with Tuesday next action', r.json.ok === true);
    r = await pastor.post(`/api/people/${jordanId}/reassign`, { worker_account_id: daniel.accountId, reason: 'Daniel introduced Jordan' });
    const danielTask = r.json.task_id;
    r = await daniel.get(`/api/tasks/${danielTask}`);
    check('Daniel sees prior attempt + next action', r.json.task.attempts.length === 1 && r.json.task.attempts[0].next_step === 'Call Tuesday after 6 pm');
    r = await ruth.get(`/api/people/${jordanId}`);
    check('Ruth loses private access after reassign', r.json.person.tier === 'registrar_summary' && !r.json.person.phone);

    console.log('== Public pages carry no private data ==');
    for (const p of ['/', '/visit', '/about', '/contact', '/sermons']) {
      const body = await (await fetch(BASE + p)).text();
      check(`${p} has no private markers`, !body.includes('Jordan Test') && !body.includes('555-0101') && !body.includes('pastor@test.local') && !body.includes('Ruth Mensah'));
    }

    console.log('== Public forms write to the unified DB ==');
    r = await fetch(BASE + '/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Unified Visitor', email: 'visitor@test.local', topic: 'Planning a visit', message: 'See you Sunday.', permission: true }) });
    check('contact accepted without CSRF (public form)', r.status === 200 && (await r.json()).ok === true);
    r = await fetch(BASE + '/api/prayer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Please pray for our family.', permission: false }) });
    check('prayer accepted without CSRF (public form)', r.status === 200 && (await r.json()).ok === true);

    const verify = new DatabaseSync(DB, { readOnly: true });
    const msgs = verify.prepare('SELECT kind, name, follow_up_permission FROM contact_messages ORDER BY created_at').all();
    check('contact + prayer stored in unified DB contact_messages', msgs.length === 2 && msgs[0].kind === 'contact' && msgs[1].kind === 'prayer', JSON.stringify(msgs));
    check('follow-up permission recorded per message', msgs[0].follow_up_permission === 1 && msgs[1].follow_up_permission === 0);
    const peopleCount = verify.prepare('SELECT COUNT(*) AS n FROM people').get().n;
    const accountCount = verify.prepare('SELECT COUNT(*) AS n FROM accounts').get().n;
    check('Diary people/accounts live in the SAME database file', peopleCount === 1 && accountCount >= 4, `people=${peopleCount} accounts=${accountCount}`);
    const mig = verify.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((m) => m.version);
    check('unified DB migrations are v1+v2+v3', mig.join(',') === '1,2,3', mig.join(','));
    verify.close();

    console.log('== Office inbox still password-protected ==');
    r = await fetch(BASE + '/admin');
    check('/admin requires office sign-in', (await r.text()).includes('Office sign-in'));
    r = await fetch(BASE + '/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'password=office-test-password', redirect: 'manual' });
    const adminCookie = (r.headers.getSetCookie() || []).map((c) => c.split(';')[0]).join('; ');
    r = await fetch(BASE + '/admin', { headers: { Cookie: adminCookie } });
    const adminHtml = await r.text();
    check('office inbox shows unified-DB messages', adminHtml.includes('Unified Visitor') && adminHtml.includes('Prayer request'));

    console.log('== Assembly switching + canonical URLs ==');
    r = await fetch(BASE + '/?assembly=regina', { redirect: 'manual' });
    check('assembly switch 302s with cookie', r.status === 302 && (r.headers.getSetCookie() || []).join(';').includes('wccrm_assembly=regina'));
    const regina = await (await fetch(BASE + '/', { headers: { Cookie: 'wccrm_assembly=regina' } })).text();
    check('Regina view coherent', regina.includes('Regina assembly') && regina.includes('Riddell Centre'));
    for (const name of ['visit', 'about', 'contact']) {
      const cr = await fetch(BASE + '/' + name + '.html', { redirect: 'manual' });
      check(`/${name}.html 301s to /${name}`, cr.status === 301 && cr.headers.get('location') === `/${name}`);
    }
    r = await fetch(BASE + '/index.html', { redirect: 'manual' });
    check('/index.html 301s home', r.status === 301 && r.headers.get('location') === '/');
    r = await fetch(BASE + '/sitemap.xml');
    check('sitemap lists public pages only (no /app)', r.status === 200 && !(await r.text()).includes('/app'));
    r = await fetch(BASE + '/robots.txt');
    check('robots disallows /admin', (await r.text()).includes('Disallow: /admin'));

    console.log('== Theme unity (static contract) ==');
    const pubTi = await (await fetch(BASE + '/theme-init.js')).text();
    check('public theme-init reads wccrm-theme then wd-theme', pubTi.indexOf('wccrm-theme') > -1 && pubTi.indexOf('wccrm-theme') < pubTi.indexOf('wd-theme'));
    const appTi = await (await fetch(BASE + '/app/theme-init.js')).text();
    check('diary theme-init reads wccrm-theme then wd-theme', appTi.indexOf('wccrm-theme') > -1 && appTi.indexOf('wccrm-theme') < appTi.indexOf('wd-theme'));
    const siteJs = await (await fetch(BASE + '/site.js')).text();
    check('public toggle writes both keys', siteJs.includes("setItem('wccrm-theme'") && siteJs.includes("setItem('wd-theme'"));
    const appJs = await (await fetch(BASE + '/app/app.js')).text();
    check('diary applyTheme writes wccrm-theme too', appJs.includes("setItem('wccrm-theme'"));
    check('diary per-user theme key still wins (wd-theme:<id> checked first)', appJs.indexOf('themeStorageKey()') < appJs.indexOf("'wccrm-theme'"));

    console.log('== Asset versioning on both surfaces ==');
    r = await fetch(BASE + '/app/styles.css');
    check('unversioned /app CSS revalidates', (r.headers.get('cache-control') || '').includes('no-cache'));
    const cssV = (shell.match(/\/app\/styles\.css\?v=[0-9a-f]{10}/) || [])[0];
    r = await fetch(BASE + cssV);
    check('versioned /app CSS immutable', (r.headers.get('cache-control') || '').includes('immutable'));
    r = await fetch(BASE + '/styles.css');
    check('public CSS serves at root', r.status === 200 && (r.headers.get('content-type') || '').includes('text/css'));
    r = await fetch(BASE + '/app/fonts/newsreader-var.woff2');
    check('diary font serves under /app/fonts', r.status === 200 && (r.headers.get('content-type') || '').includes('font/woff2'));
    r = await fetch(BASE + '/fonts/newsreader-latin.woff2');
    check('public font serves at /fonts', r.status === 200);

    console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
    if (failures.length) console.log('Failures:', failures.join('; '));
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('TEST ERROR', e);
    console.error(serverLog.slice(-2000));
    process.exitCode = 2;
  } finally {
    server.kill();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
main();
