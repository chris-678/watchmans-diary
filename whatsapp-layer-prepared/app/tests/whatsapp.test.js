'use strict';
// WhatsApp-first follow-up layer tests (prepared 2026-12-25).
// Real server, throwaway database, fictional data only. No message is sent:
// the layer only builds wa.me links for the worker to review and send.
// Usage: node tests/whatsapp.test.js   (exit code 0 = all pass)
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const W = require('../src/diary/whatsapp');

const PORT = 18792;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-wa-test-'));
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
    const cs = Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    if (cs) headers.Cookie = cs;
    if (method !== 'GET' && this.cookies.wd_csrf) headers['x-wd-csrf'] = this.cookies.wd_csrf;
    const res = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    for (const sc of (res.headers.getSetCookie ? res.headers.getSetCookie() : [])) {
      const [pair] = sc.split(';'); const i = pair.indexOf('=');
      const k = pair.slice(0, i); const v = pair.slice(i + 1);
      if (v === '') delete this.cookies[k]; else this.cookies[k] = v;
    }
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch (_) { /* ignore */ }
    return { status: res.status, json, text };
  }
  get(u) { return this.req('GET', u); }
  post(u, b) { return this.req('POST', u, b || {}); }
}

function torontoToday(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

async function main() {
  console.log('== Phone normalization (unit) ==');
  check('+1 (416) format', W.whatsappNumber('+1 (416) 555-0101') === '14165550101');
  check('416-555 format adds country code', W.whatsappNumber('416-555-0101') === '14165550101');
  check('1-416 format kept', W.whatsappNumber('1-416-555-0101') === '14165550101');
  check('international +234 kept', W.whatsappNumber('+234 803 555 0108') === '2348035550108');
  check('short number rejected', W.whatsappNumber('555-0101') === null);
  check('empty rejected', W.whatsappNumber('') === null && W.whatsappNumber(null) === null);
  check('template renders variables', W.renderTemplate('Hi {first_name} from {assembly}', { first_name: 'Funmi', assembly: 'Toronto' }) === 'Hi Funmi from Toronto');
  check('unknown variable stays visible', W.renderTemplate('Hi {nope}', {}) === 'Hi {nope}');
  check('10 default templates', W.DEFAULT_TEMPLATES.length === 10);
  check('every default names sender + church', W.DEFAULT_TEMPLATES.every((t) => t.body.includes('{sender_name}') && t.body.includes('{church_name}')));
  check('first welcome carries STOP opt-out', W.DEFAULT_TEMPLATES.find((t) => t.key === 'first_welcome').body.includes('STOP'));

  const server = spawn('node', [path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DB_PATH: DB, MAIL_TRANSPORT: 'log' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  try {
    for (let i = 0; i < 50; i++) {
      try { const r = await fetch(BASE + '/api/setup/status'); if (r.ok) break; } catch (_) { /* wait */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    const anon = new Client(); await anon.get('/api/setup/status');
    let r = await anon.post('/api/setup/bootstrap', {
      assembly_name: 'Toronto', timezone: 'America/Toronto',
      assembly_address: '190 Milvan Drive, Unit 3, Toronto, ON M9L 1Z9', template_assemblies: true,
      admin_name: 'Mary Admin', admin_email: 'admin@test.local', admin_password: 'REDACTED',
      pastor_name: 'Pastor Samuel Ade', pastor_email: 'pastor@test.local', pastor_password: 'REDACTED',
    });
    const torontoId = r.json.assembly_id;
    const pastor = new Client(); await pastor.get('/api/setup/status');
    await pastor.post('/api/auth/login', { email: 'pastor@test.local', password: 'REDACTED' });
    const admin = new Client(); await admin.get('/api/setup/status');
    await admin.post('/api/auth/login', { email: 'admin@test.local', password: 'REDACTED' });
    const assemblies = (await admin.get('/api/assemblies')).json.assemblies;
    const regina = assemblies.find((a) => a.name === 'Regina');
    await admin.post(`/api/admin/assemblies/${regina.id}/activate`, { active: true });

    async function makeWorker(email, name, role, assemblyId) {
      const c = new Client(); await c.get('/api/setup/status');
      await c.post('/api/auth/register_request', { email, password: 'REDACTED', display_name: name });
      const pend = await admin.get('/api/admin/pending_accounts');
      const acct = pend.json.accounts.find((a) => a.email === email);
      await admin.post('/api/admin/approve_account', { account_id: acct.id, assembly_id: assemblyId, role });
      const login = await c.post('/api/auth/login', { email, password: 'REDACTED' });
      c.accountId = login.json.account.id;
      return c;
    }
    const ruth = await makeWorker('ruth@test.local', 'Ruth Mensah', 'missionary', torontoId);
    const daniel = await makeWorker('daniel@test.local', 'Daniel Osei', 'missionary', torontoId);
    const hannah = await makeWorker('hannah@test.local', 'Helper Hannah', 'nonworker', torontoId);
    const peter = await makeWorker('peter@test.local', 'Peter North', 'missionary', regina.id);

    const today = torontoToday(0);
    const [, bm, bd] = today.split('-').map(Number);
    async function register(client, body) {
      const rr = await client.post('/api/people/register', { assembly_id: torontoId, age_band: '30 to 45', ...body });
      if (!rr.json.ok) throw new Error('register failed ' + JSON.stringify(rr.json));
      return rr.json.person.id;
    }
    const deadline = (offset) => new Date(`${torontoToday(offset)}T23:59:00-05:00`).toISOString();

    console.log('== Seeded journey: register -> assign -> prompt -> link -> outcome -> dashboard ==');
    const funmi = await register(ruth, {
      full_name: 'Funmi Adebayo', person_kind: 'first_time_visitor', visit_date: today,
      phone: '+1 (416) 555-0101', service_or_event: 'Sunday Light Service',
      permissions: [{ channel: 'message', status: 'granted', how: 'Card' }],
    });
    r = await pastor.post(`/api/people/${funmi}/assign`, { worker_account_id: ruth.accountId, action_type: 'message', deadline: deadline(0) });
    check('assign newcomer to Ruth', r.json.ok === true, JSON.stringify(r.json));
    const funmiTask = r.json.task_id;

    r = await ruth.get(`/api/people/${funmi}/whatsapp`);
    check('composer eligible with consent + mobile', r.json.eligible === true, JSON.stringify(r.json));
    check('suggested first welcome same day', r.json.suggested_template === 'first_welcome');
    const welcome = r.json.templates.find((t) => t.key === 'first_welcome');
    check('preview rendered with name/sender/church', welcome.preview.includes('Funmi') && welcome.preview.includes('Ruth Mensah') && welcome.preview.includes('WCCRM'));
    check('wa.me link correct number + encoded text', welcome.wa_url.startsWith('https://wa.me/14165550101?text=') && decodeURIComponent(welcome.wa_url.split('text=')[1]) === welcome.preview);
    check('10 templates offered', r.json.templates.length === 10);

    r = await daniel.get(`/api/people/${funmi}/whatsapp`);
    check('other missionary cannot open composer (no tier)', r.status === 404);
    r = await peter.get(`/api/people/${funmi}/whatsapp`);
    check('other assembly cannot open composer', r.status === 404);
    r = await daniel.post(`/api/people/${funmi}/whatsapp/outcome`, { template_key: 'first_welcome', outcome: 'sent' });
    check('non-assignee cannot log outcome', r.status === 404 || r.status === 403);

    const before = await pastor.get('/api/home/pastor');
    check('pastor dashboard counts WhatsApp due today', before.json.whatsapp && before.json.whatsapp.due_today >= 1, JSON.stringify(before.json.whatsapp));

    r = await ruth.post(`/api/people/${funmi}/whatsapp/outcome`, { template_key: 'first_welcome', outcome: 'sent', task_id: funmiTask, idempotency_key: 'wa-test-1' });
    check('outcome sent logged', r.json.ok === true && r.json.outcome === 'sent');
    r = await ruth.post(`/api/people/${funmi}/whatsapp/outcome`, { template_key: 'first_welcome', outcome: 'sent', task_id: funmiTask, idempotency_key: 'wa-test-1' });
    check('idempotent replay does not double-log', r.json.ok === true);
    r = await ruth.get(`/api/people/${funmi}`);
    const waEntries = (r.json.person.timeline || []).filter((t) => t.kind === 'whatsapp');
    check('timeline shows exactly one WhatsApp entry', waEntries.length === 1, JSON.stringify(waEntries));
    check('no message content stored on outcome', r.json.person.whatsapp_outcomes.every((o) => !('body' in o) && !('preview' in o) && !('text' in o)));
    const after = await pastor.get('/api/home/pastor');
    check('pastor dashboard counts sent today', after.json.whatsapp.sent_today >= 1);
    r = await ruth.get('/api/whatsapp/cadence?scope=mine');
    check('touched-today person drops off cadence', !JSON.stringify(r.json.groups).includes(funmi));

    console.log('== Consent guardrails ==');
    const segun = await register(daniel, {
      full_name: 'Segun Alabi', person_kind: 'first_time_visitor', visit_date: torontoToday(-7),
      phone: '416-555-0104', permissions: [{ channel: 'call', status: 'granted', how: 'Calls only' }],
    });
    await pastor.post(`/api/people/${segun}/assign`, { worker_account_id: daniel.accountId, action_type: 'call', deadline: deadline(0) });
    r = await daniel.get(`/api/people/${segun}/whatsapp`);
    check('call-only consent blocks WhatsApp with reason', r.json.eligible === false && r.json.reason_code === 'no_consent' && r.json.templates.length === 0);
    r = await daniel.post(`/api/people/${segun}/whatsapp/outcome`, { template_key: 'midweek_checkin', outcome: 'sent' });
    check('logging sent without consent refused', r.status === 409 && r.json.code === 'PERMISSION_BLOCKED');

    const blessing = await register(daniel, {
      full_name: 'Blessing Okonkwo', person_kind: 'first_time_visitor', visit_date: torontoToday(-21),
      phone: '905-555-0105',
      permissions: [{ channel: 'call', status: 'granted', how: 'Calls welcome' }, { channel: 'message', status: 'withdrawn', how: 'No messages' }],
    });
    await pastor.post(`/api/people/${blessing}/assign`, { worker_account_id: daniel.accountId, action_type: 'call', deadline: deadline(0) });
    r = await daniel.get(`/api/people/${blessing}/whatsapp`);
    check('opted-out person suppressed', r.json.eligible === false && r.json.reason_code === 'opted_out');

    const yemi = await register(ruth, {
      full_name: 'Yemi Adeleke', person_kind: 'outreach_contact', date_met: torontoToday(-5),
      email: 'yemi@test.local', permissions: [{ channel: 'message', status: 'granted', how: 'Agreed' }, { channel: 'email', status: 'granted', how: 'Agreed' }],
    });
    await pastor.post(`/api/people/${yemi}/assign`, { worker_account_id: ruth.accountId, action_type: 'other', deadline: deadline(0) });
    r = await ruth.get(`/api/people/${yemi}/whatsapp`);
    check('no mobile blocks with plain reason', r.json.eligible === false && r.json.reason_code === 'no_mobile');

    const minor = await register(ruth, {
      full_name: 'Fictional Minor', person_kind: 'first_time_visitor', visit_date: today, age_band: 'Below 18',
      phone: '416-555-0107', permissions: [{ channel: 'message', status: 'granted', how: 'Card' }],
    });
    r = await pastor.get(`/api/people/${minor}/whatsapp`);
    check('minor never gets WhatsApp prompt', r.json.eligible === false && r.json.reason_code === 'safeguarding');

    console.log('== Opt-out suppression ==');
    const kola = await register(ruth, {
      full_name: 'Kola Adeyemi', person_kind: 'outreach_contact', date_met: torontoToday(-3),
      phone: '437-555-0108', permissions: [{ channel: 'message', status: 'granted', how: 'Agreed' }],
    });
    await pastor.post(`/api/people/${kola}/assign`, { worker_account_id: ruth.accountId, action_type: 'message', deadline: deadline(0) });
    r = await ruth.post(`/api/people/${kola}/whatsapp/outcome`, { template_key: 'midweek_checkin', outcome: 'opted_out' });
    check('opt-out outcome recorded + suppressed flag', r.json.ok === true && r.json.suppressed === true);
    r = await ruth.get(`/api/people/${kola}/whatsapp`);
    check('future prompts suppressed after opt-out', r.json.eligible === false && r.json.reason_code === 'opted_out');
    r = await pastor.get('/api/home/pastor');
    check('pastor counts opted-out people', r.json.whatsapp.opted_out_people >= 2, JSON.stringify(r.json.whatsapp));

    console.log('== Cadence, birthday, nonworker ==');
    const ireti = await register(daniel, {
      full_name: 'Iretiola Balogun', person_kind: 'outreach_contact', date_met: torontoToday(-30),
      phone: '4375550103', birth_month: bm, birth_day: bd,
      permissions: [{ channel: 'message', status: 'granted', how: 'Agreed' }],
    });
    await pastor.post(`/api/people/${ireti}/assign`, { worker_account_id: daniel.accountId, action_type: 'message', deadline: deadline(3) });
    r = await daniel.get('/api/whatsapp/cadence?scope=mine');
    const danielRows = r.json.groups.flatMap((g) => g.rows);
    const birthdayRow = danielRows.find((x) => x.person_id === ireti);
    check('birthday today surfaces in cadence', Boolean(birthdayRow) && birthdayRow.suggested_template === 'birthday' && birthdayRow.birthday_today === true);
    check('blocked rows carry reasons in cadence', danielRows.some((x) => x.person_id === segun && x.eligible === false && /consent/.test(x.reason)));
    r = await ruth.get('/api/whatsapp/cadence?scope=all');
    check('missionary cannot view all-scope cadence', r.status === 403);
    r = await pastor.get('/api/whatsapp/cadence?scope=all');
    check('pastor all-scope cadence grouped by worker', r.json.ok === true && r.json.groups.length >= 2);

    const hannahPerson = await register(ruth, {
      full_name: 'Adaeze Obi', person_kind: 'outreach_contact', date_met: torontoToday(-2),
      phone: '416-555-0109', permissions: [{ channel: 'message', status: 'granted', how: 'Agreed' }],
    });
    await pastor.post(`/api/people/${hannahPerson}/assign`, { worker_account_id: hannah.accountId, action_type: 'message', deadline: deadline(0) });
    r = await hannah.get(`/api/people/${hannahPerson}/whatsapp`);
    check('nonworker assignee (task-scoped) can open composer', r.json.eligible === true);
    r = await hannah.get(`/api/people/${hannahPerson}`);
    check('task-scoped detail carries eligibility only', r.json.person.whatsapp && r.json.person.whatsapp.eligible === true && !r.json.person.phone);

    console.log('== Templates: edit + versioning + permissions ==');
    r = await ruth.post('/api/whatsapp/templates/first_welcome/update', { assembly_id: torontoId, body: 'Hacked wording' });
    check('missionary cannot edit templates', r.status === 403);
    r = await pastor.post('/api/whatsapp/templates/first_welcome/update', {
      assembly_id: torontoId,
      body: 'Hello {first_name}, this is {sender_name} from {church_name}, {assembly}. Welcome home. Reply STOP to opt out.',
    });
    check('pastor edit creates version 2', r.json.ok === true && r.json.template.version === 2);
    r = await ruth.get(`/api/people/${funmi}/whatsapp`);
    const welcome2 = r.json.templates.find((t) => t.key === 'first_welcome');
    check('composer uses new version wording', welcome2.version === 2 && welcome2.preview.includes('Welcome home'));
    r = await pastor.get(`/api/whatsapp/templates?assembly_id=${torontoId}`);
    check('template list reports can_edit for pastor', r.json.can_edit === true && r.json.variables.includes('first_name'));
    r = await ruth.get(`/api/whatsapp/templates?assembly_id=${torontoId}`);
    check('template list read-only for missionary', r.json.can_edit === false);
    r = await peter.get(`/api/whatsapp/templates?assembly_id=${torontoId}`);
    check('other assembly templates not visible', r.status === 404);

    console.log('== Next-contact reschedule + wrong number routing ==');
    const tunde = await register(ruth, {
      full_name: 'Tunde Bakare', person_kind: 'first_time_visitor', visit_date: torontoToday(-14),
      phone: '647-555-0102', permissions: [{ channel: 'message', status: 'granted', how: 'Verbal' }],
    });
    const ta = await pastor.post(`/api/people/${tunde}/assign`, { worker_account_id: ruth.accountId, action_type: 'message', deadline: deadline(-2) });
    r = await ruth.get('/api/whatsapp/cadence?scope=mine');
    const tundeRow = r.json.groups.flatMap((g) => g.rows).find((x) => x.person_id === tunde);
    check('overdue row flagged + suggested template', Boolean(tundeRow) && tundeRow.due_state === 'overdue');
    r = await ruth.post(`/api/people/${tunde}/whatsapp/outcome`, {
      template_key: 'missed_you', outcome: 'no_reply', task_id: ta.json.task_id, next_contact_date: torontoToday(4),
    });
    check('no-reply with next date logged', r.json.ok === true);
    r = await ruth.get('/api/tasks/mine');
    const tundeTask = r.json.tasks.find((t) => t.id === ta.json.task_id);
    check('open task rescheduled to next contact date', Boolean(tundeTask) && tundeTask.due_at.slice(0, 10) >= torontoToday(3));
    check('task payload carries whatsapp eligibility, no link', tundeTask.whatsapp && tundeTask.whatsapp.eligible === true && !JSON.stringify(tundeTask).includes('wa.me'));
  } finally {
    server.kill();
    if (fail) console.error(log.slice(-2000));
  }
  console.log(`\nWhatsApp layer: ${pass} passed, ${fail} failed`);
  if (fail) { console.log('Failures:', failures.join('; ')); process.exit(1); }
}

main().catch((e) => { console.error('TEST ERROR:', e); process.exit(1); });
