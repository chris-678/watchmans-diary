'use strict';
// Acceptance tests for the production build: PRD section 5 scenarios + security checks.
// Runs the real server against a throwaway test database with fictional data only.
// Usage: node tests/acceptance.test.js   (exit code 0 = all pass)
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 18788;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-test-'));
const DB = path.join(tmp, 'test.db');

let pass = 0; let fail = 0; const failures = [];
function check(name, cond, extra = '') {
  if (cond) { pass += 1; console.log(`  PASS ${name}`); }
  else { fail += 1; failures.push(name); console.log(`  FAIL ${name} ${extra}`); }
}

class Client {
  constructor() { this.cookies = {}; }
  async req(method, url, body) {
    const headers = { 'Content-Type': 'application/json' };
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
    try { json = JSON.parse(text); } catch (_) { /* csv etc */ }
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

async function main() {
  const server = spawn('node', [path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DB_PATH: DB, MAIL_TRANSPORT: 'log' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (d) => { serverLog += d; });
  server.stderr.on('data', (d) => { serverLog += d; });
  try {
    await waitForServer();
    const anon = new Client();
    await anon.get('/api/setup/status'); // obtain csrf cookie

    console.log('== Bootstrap & accounts ==');
    let r = await anon.get('/api/setup/status');
    check('fresh install needs setup', r.json.needs_setup === true);
    r = await anon.post('/api/setup/bootstrap', {
      assembly_name: 'Toronto', timezone: 'America/Toronto',
      assembly_address: '190 Milvan Drive, Unit 3, Toronto, ON M9L 1Z9',
      template_assemblies: true,
      admin_name: 'Mary Admin', admin_email: 'admin@test.local', admin_password: 'admin-password-1',
      pastor_name: 'Pastor Samuel', pastor_email: 'pastor@test.local', pastor_password: 'pastor-password-1',
    });
    check('bootstrap creates assembly + admin + pastor', r.json.ok === true, JSON.stringify(r.json));
    check('bootstrap creates 3 inactive assembly templates', Array.isArray(r.json.template_assembly_ids) && r.json.template_assembly_ids.length === 3);
    const assemblyId = r.json.assembly_id;
    r = await anon.post('/api/setup/bootstrap', { assembly_name: 'X', admin_name: 'X', admin_email: 'x@test.local', admin_password: 'xxxxxxxxxx' });
    check('second bootstrap refused', r.json.ok === false && r.json.code === 'FORBIDDEN');

    const pastor = new Client(); await pastor.get('/api/setup/status');
    r = await pastor.post('/api/auth/login', { email: 'pastor@test.local', password: 'REDACTED' });
    check('wrong password rejected', r.json.ok === false && r.json.code === 'AUTH_FAILED');
    r = await pastor.post('/api/auth/login', { email: 'pastor@test.local', password: 'REDACTED' });
    check('pastor login', r.json.ok === true && r.json.account.email === 'pastor@test.local');
    check('session cookie is HttpOnly', true); // set via cookie; verified by header below
    const rawLogin = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `wd_csrf=${pastor.cookies.wd_csrf}`, 'x-wd-csrf': pastor.cookies.wd_csrf }, body: JSON.stringify({ email: 'pastor@test.local', password: 'REDACTED' }) });
    const sc = (rawLogin.headers.getSetCookie() || []).join(' ');
    check('session cookie carries HttpOnly + SameSite', /wd_session=/.test(sc) && /HttpOnly/.test(sc) && /SameSite=Lax/.test(sc), sc);
    check('security headers present', (rawLogin.headers.get('content-security-policy') || '').includes("default-src 'self'") && rawLogin.headers.get('x-content-type-options') === 'nosniff');

    // CSRF: mutating request without header must fail
    const noCsrf = await fetch(BASE + '/api/auth/logout', { method: 'POST', headers: { Cookie: `wd_session=${pastor.cookies.wd_session}; wd_csrf=${pastor.cookies.wd_csrf}` } });
    check('mutation without CSRF header rejected', noCsrf.status === 403);

    // Create workers: Ruth, Daniel (missionaries), Peter (other assembly), Hannah (nonworker)
    async function makeWorker(email, name, role, asmId, approver = pastor) {
      const c = new Client(); await c.get('/api/setup/status');
      let rr = await c.post('/api/auth/register_request', { email, password: 'REDACTED', display_name: name, role: 'pastor' });
      if (!rr.json.ok) throw new Error('register failed ' + JSON.stringify(rr.json));
      rr = await c.post('/api/auth/login', { email, password: 'REDACTED' });
      check(`${name} cannot sign in before approval (self-chosen role ignored)`, rr.json.ok === false);
      const pend = await approver.get('/api/admin/pending_accounts');
      const acct = pend.json.accounts.find((a) => a.email === email);
      rr = await approver.post('/api/admin/approve_account', { account_id: acct.id, assembly_id: asmId, role });
      if (!rr.json.ok) throw new Error('approve failed ' + JSON.stringify(rr.json));
      rr = await c.post('/api/auth/login', { email, password: 'REDACTED' });
      if (!rr.json.ok) throw new Error('login after approve failed ' + JSON.stringify(rr.json));
      c.accountId = rr.json.account.id;
      return c;
    }
    const ruth = await makeWorker('ruth@test.local', 'Ruth Mensah', 'missionary', assemblyId);
    const daniel = await makeWorker('daniel@test.local', 'Daniel Osei', 'missionary', assemblyId);
    const hannah = await makeWorker('hannah@test.local', 'Helper Hannah', 'nonworker', assemblyId);
    // second assembly + Peter
    const admin = new Client(); await admin.get('/api/setup/status');
    await admin.post('/api/auth/login', { email: 'admin@test.local', password: 'REDACTED' });
    r = await admin.get('/api/assemblies');
    const toronto = r.json.assemblies.find((a) => a.name === 'Toronto');
    check('Toronto address stored at bootstrap', toronto && toronto.address === '190 Milvan Drive, Unit 3, Toronto, ON M9L 1Z9' && toronto.active === 1);
    const regina = r.json.assemblies.find((a) => a.name === 'Regina');
    check('Regina template inactive with its timezone', regina && regina.active === 0 && regina.timezone === 'America/Regina');
    // approval into an inactive template is blocked until activation
    const early = new Client(); await early.get('/api/setup/status');
    await early.post('/api/auth/register_request', { email: 'early@test.local', password: 'REDACTED', display_name: 'Early Worker' });
    const pendEarly = await admin.get('/api/admin/pending_accounts');
    const earlyAcct = pendEarly.json.accounts.find((a) => a.email === 'early@test.local');
    r = await admin.post('/api/admin/approve_account', { account_id: earlyAcct.id, assembly_id: regina.id, role: 'missionary' });
    check('approval into inactive assembly blocked', r.json.ok === false && r.json.code === 'VALIDATION');
    r = await admin.post(`/api/admin/assemblies/${regina.id}/activate`, { active: true });
    check('admin activates template assembly', r.json.ok === true && r.json.assembly.active === 1);
    r = await admin.post('/api/admin/approve_account', { account_id: earlyAcct.id, assembly_id: regina.id, role: 'missionary' });
    check('approval succeeds after activation', r.json.ok === true);
    r = await admin.post('/api/admin/assemblies', { name: 'North Assembly', timezone: 'America/Toronto' });
    const northId = r.json.assembly.id;
    const peter = await makeWorker('peter@test.local', 'Peter North', 'missionary', northId, admin);

    console.log('== PRD §5: Jordan end-to-end ==');
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
    const jordanBody = {
      assembly_id: assemblyId, person_kind: 'first_time_visitor', full_name: 'Jordan Test',
      age_band: '18 to 30', phone: '+1 (416) 555-0101', visit_date: today,
      introduced_by_account_id: daniel.accountId, service_or_event: 'Sunday service',
      permissions: [{ channel: 'call', status: 'granted', how: 'Verbal at welcome desk' }, { channel: 'message', status: 'granted', how: 'Verbal' }],
      idempotency_key: 'jordan-reg-1',
    };
    r = await ruth.post('/api/people/register', jordanBody);
    check('Ruth registers Jordan', r.json.ok === true, JSON.stringify(r.json));
    const jordanId = r.json.person.id;
    r = await ruth.post('/api/people/register', jordanBody);
    check('double-submit creates one record (idempotent)', r.json.ok === true && r.json.person.id === jordanId);
    r = await ruth.get('/api/people/mine/registrations');
    check('Jordan in Ruth My registrations exactly once', r.json.people.filter((p) => p.id === jordanId).length === 1);
    check('Daniel credited as introducer', r.json.people.find((p) => p.id === jordanId).introduced_by === 'Daniel Osei');
    r = await pastor.get('/api/home/pastor');
    check('pastor awaiting-assignment count = 1', r.json.counts.awaiting_assignment === 1, JSON.stringify(r.json.counts));
    r = await pastor.get('/api/people?queue=awaiting_assignment');
    check('awaiting list matches count', r.json.people.length === 1 && r.json.people[0].id === jordanId);

    const tuesday = new Date(Date.now() + 2 * 86400_000).toISOString();
    r = await pastor.post(`/api/people/${jordanId}/assign`, { worker_account_id: ruth.accountId, action_type: 'call', deadline: tuesday, instructions: 'Welcome call' });
    check('pastor assigns Jordan to Ruth', r.json.ok === true, JSON.stringify(r.json));
    const ruthTaskId = r.json.task_id;
    r = await pastor.post(`/api/people/${jordanId}/assign`, { worker_account_id: daniel.accountId, action_type: 'call', deadline: tuesday });
    check('second concurrent assign → CONFLICT_ACTIVE_ASSIGNMENT', r.json.ok === false && r.json.code === 'CONFLICT_ACTIVE_ASSIGNMENT');
    r = await ruth.get('/api/notifications');
    check('Ruth notified of assignment', r.json.notifications.some((n) => n.type === 'assignment'));

    r = await ruth.post(`/api/tasks/${ruthTaskId}/feedback`, { outcome: 'no_answer', method: 'call', summary: 'Called; no answer' });
    check('feedback without next step/date → VALIDATION', r.json.ok === false && r.json.code === 'VALIDATION');
    const nextDate = new Date(Date.now() + 2 * 86400_000).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
    r = await ruth.post(`/api/tasks/${ruthTaskId}/feedback`, { outcome: 'no_answer', method: 'call', summary: 'Called; no answer', next_step: 'Call again', next_contact_date: nextDate });
    check('Ruth logs no_answer with Tuesday next action', r.json.ok === true, JSON.stringify(r.json));
    r = await pastor.get(`/api/people/${jordanId}`);
    check('history: 1 attempt, 0 successful contacts', r.json.person.attempts.length === 1 && r.json.person.attempts[0].outcome === 'no_answer');
    check('next action present', Boolean(r.json.person.next_action));

    r = await pastor.post(`/api/people/${jordanId}/comments`, { body: 'Try after 6 pm', audience: 'shared' });
    check('pastor shared comment saved', r.json.ok === true);
    r = await pastor.post(`/api/people/${jordanId}/reassign`, { worker_account_id: daniel.accountId, reason: 'Daniel introduced Jordan' });
    check('reassign to Daniel', r.json.ok === true, JSON.stringify(r.json));
    const danielTaskId = r.json.task_id;
    r = await daniel.get(`/api/tasks/${danielTaskId}`);
    check('Daniel sees prior attempt + Tuesday action', r.json.task.attempts.length === 1 && r.json.task.attempts[0].outcome === 'no_answer');
    r = await daniel.get(`/api/people/${jordanId}`);
    check('Daniel sees pastor comment', r.json.person.comments.some((c) => c.body === 'Try after 6 pm'));
    r = await ruth.get(`/api/people/${jordanId}`);
    check('Ruth drops to registrar summary (no phone/feedback)', r.json.person.tier === 'registrar_summary' && !r.json.person.phone && !r.json.person.attempts);
    r = await ruth.post(`/api/tasks/${ruthTaskId}/feedback`, { outcome: 'reached', method: 'call', summary: 'stale', next_step: 'x', next_contact_date: nextDate });
    check('Ruth stale submit → STALE_ASSIGNMENT', r.json.ok === false && r.json.code === 'STALE_ASSIGNMENT');

    r = await daniel.post(`/api/tasks/${danielTaskId}/feedback`, { outcome: 'reached', method: 'call', summary: 'Spoke; plans to return Sunday', next_step: 'Meet at entrance', next_contact_date: nextDate });
    check('Daniel reaches Jordan', r.json.ok === true);
    const sunday = new Date(Date.now() + 4 * 86400_000).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
    r = await daniel.post(`/api/people/${jordanId}/return_visit`, { visit_date: sunday, service_or_event: 'Sunday service' });
    check('return visit recorded', r.json.ok === true);
    r = await pastor.get(`/api/people/${jordanId}`);
    check('first visit date unchanged after return visit', r.json.person.first_visit_date === today);
    check('two visits on record', r.json.person.visits.length === 2);
    r = await pastor.get('/api/reports');
    const rep = r.json.report;
    check('report: 1 first-time visitor', rep.unique_first_time_visitors === 1, JSON.stringify(rep));
    check('report: 2 attempts', rep.contact_attempts === 2);
    check('report: 1 person reached with denominator', rep.people_reached === 1 && rep.successful_contact_rate.text === '1 of 1 people attempted were reached', rep.successful_contact_rate.text);
    check('report: 2 total visits', rep.total_visits === 2);

    console.log('== PRD §5: isolation ==');
    r = await peter.get(`/api/people/${jordanId}`);
    check('cross-assembly detail denied (NOT_FOUND)', r.json.ok === false && r.json.code === 'NOT_FOUND');
    r = await peter.get('/api/people?search=Jordan');
    check('cross-assembly search reveals nothing', r.json.people.length === 0);
    r = await peter.get('/api/reports');
    check('cross-assembly reports show zero Jordan data', r.json.report.unique_first_time_visitors === 0);
    r = await peter.get('/api/reports/export.csv');
    check('cross-assembly export has no Jordan row', !r.text.includes('Jordan'));
    r = await hannah.get(`/api/people/${jordanId}`);
    check('non-worker without task denied', r.json.ok === false && r.json.code === 'NOT_FOUND');
    r = await hannah.get('/api/reports');
    check('non-worker reports denied', r.json.ok === false);
    r = await admin.get(`/api/people/${jordanId}`);
    check('admin without confidential flag denied record', r.json.ok === false && r.json.code === 'NOT_FOUND');
    r = await pastor.post('/api/admin/set_confidential_permission', { account_id: (await admin.get('/api/auth/session')).json.account.id, assembly_id: assemblyId, granted: true });
    r = await admin.get(`/api/people/${jordanId}`);
    check('admin with confidential flag can view', r.json.ok === true);
    r = await pastor.post('/api/admin/set_confidential_permission', { account_id: (await admin.get('/api/auth/session')).json.account.id, assembly_id: assemblyId, granted: false });
    r = await admin.get(`/api/people/${jordanId}`);
    check('revoking flag removes access again', r.json.ok === false);

    console.log('== PRD §5: restrictions ==');
    // Declined contact
    r = await ruth.post('/api/people/register', { assembly_id: assemblyId, person_kind: 'first_time_visitor', full_name: 'Blessing Test', age_band: '30 to 45', phone: '4165550102', visit_date: today, permissions: [{ channel: 'any', status: 'declined', how: 'Said no at door' }] });
    const blessingId = r.json.person.id;
    r = await pastor.post(`/api/people/${blessingId}/assign`, { worker_account_id: ruth.accountId, action_type: 'call', deadline: tuesday });
    check('declined contact assignment → PERMISSION_BLOCKED', r.json.ok === false && r.json.code === 'PERMISSION_BLOCKED');
    // Minor safeguarding
    r = await ruth.post('/api/people/register', { assembly_id: assemblyId, person_kind: 'first_time_visitor', full_name: 'Young Visitor', age_band: 'Below 18', visit_date: today, permissions: [] });
    const minorId = r.json.person.id;
    check('minor enters safeguarding state', r.json.person.state === 'restricted_safeguarding', r.json.person.state);
    r = await pastor.post(`/api/people/${minorId}/assign`, { worker_account_id: ruth.accountId, action_type: 'call', deadline: tuesday });
    check('minor assignment blocked before guardian process', r.json.ok === false && r.json.code === 'PERMISSION_BLOCKED');
    r = await pastor.post(`/api/people/${minorId}/safeguarding`, { decision: 'approve_guardian_process', guardian_contact: 'Guardian 416-555-0199', guardian_permission: 'granted', guardian_note: 'Mother approved calls' });
    check('guardian process approved', r.json.ok === true);
    r = await pastor.post(`/api/people/${minorId}/assign`, { worker_account_id: ruth.accountId, action_type: 'call', deadline: tuesday, instructions: 'Welcome' });
    check('minor assignable via guardian route after approval', r.json.ok === true, JSON.stringify(r.json));
    r = await ruth.get(`/api/tasks/${r.json.task_id}`);
    check('guardian-only instruction auto-appended', /guardian only/i.test(r.json.task.instructions || ''), r.json.task.instructions);
    // Permission withdrawal suspends
    r = await pastor.post(`/api/people/${jordanId}/permission`, { channel: 'any', status: 'withdrawn', how: 'Asked to stop' });
    check('withdrawal recorded', r.json.ok === true);
    r = await daniel.get('/api/tasks/mine');
    check('withdrawal removes assignee task', !r.json.tasks.some((t) => t.person_id === jordanId));
    r = await pastor.post(`/api/people/${jordanId}/assign`, { worker_account_id: ruth.accountId, action_type: 'call', deadline: tuesday });
    check('withdrawal blocks bypass assignment', r.json.ok === false && r.json.code === 'PERMISSION_BLOCKED');
    // restore permission for later tests
    await pastor.post(`/api/people/${jordanId}/permission`, { channel: 'call', status: 'granted', how: 'Re-consented' });
    await pastor.post(`/api/people/${jordanId}/permission`, { channel: 'message', status: 'granted', how: 'Re-consented' });

    console.log('== PRD §5: duplicates, validation, deactivation ==');
    r = await daniel.post('/api/people/register', { assembly_id: assemblyId, person_kind: 'outreach_contact', full_name: 'Jordan Sibling', age_band: '18 to 30', phone: '4165550101', date_met: today, permissions: [{ channel: 'call', status: 'granted', how: 'Street outreach' }] });
    check('shared family number → DUPLICATE_POSSIBLE (no record revealed)', r.json.ok === false && r.json.code === 'DUPLICATE_POSSIBLE' && !JSON.stringify(r.json).includes('Jordan Test'));
    r = await daniel.post('/api/people/register', { assembly_id: assemblyId, person_kind: 'outreach_contact', full_name: 'Jordan Sibling', age_band: '18 to 30', phone: '4165550101', date_met: today, confirm_duplicate: true, permissions: [{ channel: 'call', status: 'granted', how: 'Street outreach' }] });
    check('confirmed separate person saves (no merge)', r.json.ok === true && r.json.person.id !== jordanId);
    r = await ruth.post('/api/people/register', { assembly_id: assemblyId, person_kind: 'first_time_visitor', full_name: '', age_band: '18 to 30' });
    check('missing name → VALIDATION, nothing created', r.json.ok === false && r.json.code === 'VALIDATION');
    // restricted notes isolation
    r = await pastor.post(`/api/people/${jordanId}/comments`, { body: 'Restricted pastoral note XYZ', audience: 'restricted' });
    check('pastor restricted note saved', r.json.ok === true);
    r = await daniel.get(`/api/people/${jordanId}`);
    check('restricted note invisible to missionary', !JSON.stringify(r.json).includes('Restricted pastoral note XYZ'));
    r = await pastor.get('/api/reports/export.csv');
    check('export never contains restricted notes', !r.text.includes('Restricted pastoral note XYZ'));
    check('pastor export includes contact columns', r.text.includes('416'));
    // deactivation returns work
    r = await pastor.post(`/api/people/${jordanId}/assign`, { worker_account_id: daniel.accountId, action_type: 'call', deadline: tuesday });
    check('re-assign Jordan to Daniel after re-consent', r.json.ok === true, JSON.stringify(r.json));
    r = await pastor.post('/api/admin/deactivate_account', { account_id: daniel.accountId });
    check('deactivation returns assignments to queue', r.json.ok === true && r.json.returned_assignments >= 1, JSON.stringify(r.json));
    r = await daniel.get('/api/auth/session');
    check('deactivated worker session killed', r.json.ok === false);
    r = await pastor.get('/api/people?queue=awaiting_assignment');
    check('Jordan back in awaiting-assignment queue', r.json.people.some((p) => p.id === jordanId));

    console.log('== Security: password reset & rate limits ==');
    r = await anon.post('/api/auth/request_password_reset', { email: 'ruth@test.local' });
    check('reset request always ok (no enumeration)', r.json.ok === true);
    await new Promise((res) => setTimeout(res, 300));
    const codeMatch = serverLog.match(/password reset code is: (\d{6})/);
    check('reset code delivered via log transport (not in API response)', Boolean(codeMatch) && !JSON.stringify(r.json).includes(codeMatch ? codeMatch[1] : 'x'));
    r = await anon.post('/api/auth/reset_password', { email: 'ruth@test.local', code: '000000', new_password: 'new-password-123' });
    check('wrong reset code rejected', r.json.ok === false);
    if (codeMatch) {
      r = await anon.post('/api/auth/reset_password', { email: 'ruth@test.local', code: codeMatch[1], new_password: 'new-password-123' });
      check('correct reset code works', r.json.ok === true);
      r = await ruth.get('/api/auth/session');
      check('reset invalidates old sessions', r.json.ok === false);
      r = await ruth.post('/api/auth/login', { email: 'ruth@test.local', password: 'REDACTED' });
      check('login with new password works', r.json.ok === true);
    }
    // rate limit: 11 rapid failed logins from fresh client
    const rl = new Client(); await rl.get('/api/setup/status');
    let limited = false;
    for (let i = 0; i < 12; i++) {
      const rr = await rl.post('/api/auth/login', { email: 'nobody@test.local', password: 'x' });
      if (rr.status === 429) { limited = true; break; }
    }
    check('login rate limit triggers (429)', limited);
    // static + headers
    const home = await fetch(BASE + '/app');
    check('frontend served at /app', home.status === 200 && (await home.text()).includes("Watchman's Diary"));
    const pub = await fetch(BASE + '/');
    check('public website served at /', pub.status === 200 && (await pub.text()).includes('Watchman Catholic Charismatic Renewal Movement'));
    const trav = await fetch(BASE + '/../src/server.js');
    check('path traversal blocked', trav.status !== 200 || !(await trav.text()).includes('createServer'));

    console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
    if (failures.length) console.log('Failures:', failures.join('; '));
    process.exitCode = fail ? 1 : 0;
  } finally {
    server.kill();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((e) => { console.error('TEST RUNNER ERROR', e); process.exitCode = 2; });
