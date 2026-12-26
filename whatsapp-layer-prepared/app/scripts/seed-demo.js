'use strict';
// Fictional demo seed for The Watchman's Diary (WhatsApp layer proof).
// Spawns the server against a throwaway/demo database and builds the seeded
// cast through the real API: Pastor Samuel Ade, Mary Admin, Ruth Mensah,
// Daniel Osei, Grace Bello (team leader), Peter North (Regina), Helper
// Hannah (nonworker), plus fictional newcomers in every consent state.
// Phone numbers use the 555-01xx fictional range. Nothing here is real data
// and no message is ever sent.
//
// Usage: node scripts/seed-demo.js [dbPath] [port]
// Then run the app with the same DB_PATH and sign in with the printed logins.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const DB = process.argv[2] || path.join(__dirname, '..', 'data', 'demo.db');
const PORT = Number(process.argv[3] || 18791);
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'REDACTED';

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
    if (!json || json.ok === false) throw new Error(`${method} ${url} -> ${res.status} ${text.slice(0, 300)}`);
    return json;
  }
  get(u) { return this.req('GET', u); }
  post(u, b) { return this.req('POST', u, b || {}); }
}

function torontoToday(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function deadlineISO(offsetDays) {
  // End of the Toronto day, approximated in UTC (demo only).
  return new Date(`${torontoToday(offsetDays)}T23:59:00-05:00`).toISOString();
}

async function main() {
  fs.mkdirSync(path.dirname(path.resolve(DB)), { recursive: true });
  if (fs.existsSync(DB)) fs.unlinkSync(DB);
  for (const suffix of ['-wal', '-shm']) if (fs.existsSync(DB + suffix)) fs.unlinkSync(DB + suffix);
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
    const boot = await anon.post('/api/setup/bootstrap', {
      assembly_name: 'Toronto', timezone: 'America/Toronto',
      assembly_address: '190 Milvan Drive, Unit 3, Toronto, ON M9L 1Z9',
      template_assemblies: true,
      admin_name: 'Mary Admin', admin_email: 'mary@demo.local', admin_password: PASSWORD,
      pastor_name: 'Pastor Samuel Ade', pastor_email: 'pastor@demo.local', pastor_password: PASSWORD,
    });
    const torontoId = boot.assembly_id;

    const pastor = new Client(); await pastor.get('/api/setup/status');
    await pastor.post('/api/auth/login', { email: 'pastor@demo.local', password: PASSWORD });
    const admin = new Client(); await admin.get('/api/setup/status');
    await admin.post('/api/auth/login', { email: 'mary@demo.local', password: PASSWORD });

    // Activate Regina template assembly for Peter North (isolation proof).
    const assemblies = (await admin.get('/api/assemblies')).assemblies;
    const regina = assemblies.find((a) => a.name === 'Regina');
    if (regina) await admin.post(`/api/admin/assemblies/${regina.id}/activate`, { active: true });

    // Team + workers
    const team = (await admin.post('/api/admin/teams', { assembly_id: torontoId, name: 'Follow-up Team' })).team;
    async function makeWorker(email, name, role, assemblyId, opts = {}) {
      const c = new Client(); await c.get('/api/setup/status');
      await c.post('/api/auth/register_request', { email, password: PASSWORD, display_name: name });
      const pend = await admin.get('/api/admin/pending_accounts');
      const acct = pend.accounts.find((a) => a.email === email);
      await admin.post('/api/admin/approve_account', {
        account_id: acct.id, assembly_id: assemblyId, role,
        team_id: opts.team_id || null, can_assign_within_team: Boolean(opts.can_assign),
      });
      const login = await c.post('/api/auth/login', { email, password: PASSWORD });
      c.accountId = login.account.id;
      c.name = name;
      return c;
    }
    const grace = await makeWorker('grace@demo.local', 'Grace Bello', 'team_leader', torontoId, { team_id: team.id, can_assign: true });
    const ruth = await makeWorker('ruth@demo.local', 'Ruth Mensah', 'missionary', torontoId, { team_id: team.id });
    const daniel = await makeWorker('daniel@demo.local', 'Daniel Osei', 'missionary', torontoId, { team_id: team.id });
    const hannah = await makeWorker('hannah@demo.local', 'Helper Hannah', 'nonworker', torontoId);
    const peter = regina ? await makeWorker('peter@demo.local', 'Peter North', 'missionary', regina.id) : null;

    const today = torontoToday(0);
    const [, bm, bd] = today.split('-').map(Number);
    async function register(registrar, body) {
      const r = await registrar.post('/api/people/register', { assembly_id: torontoId, age_band: '30 to 45', ...body });
      return r.person.id;
    }
    async function assign(personId, worker, deadlineOffset, action = 'message') {
      return pastor.post(`/api/people/${personId}/assign`, {
        worker_account_id: worker.accountId, action_type: action, deadline: deadlineISO(deadlineOffset),
        instructions: 'WhatsApp-first follow-up (fictional demo).',
      });
    }

    // 1. Same-day newcomer, message consent granted -> first welcome, due today (Ruth)
    const funmi = await register(ruth, {
      full_name: 'Funmi Adebayo', person_kind: 'first_time_visitor', visit_date: today,
      phone: '+1 (416) 555-0101', service_or_event: 'Sunday Light Service',
      permissions: [{ channel: 'message', status: 'granted', how: 'Ticked follow-up card' }, { channel: 'call', status: 'granted', how: 'Ticked follow-up card' }],
    });
    await assign(funmi, ruth, 0);

    // 2. Overdue, earlier no-reply -> missed-you (Ruth)
    const tunde = await register(ruth, {
      full_name: 'Tunde Bakare', person_kind: 'first_time_visitor', visit_date: torontoToday(-14),
      phone: '647-555-0102', service_or_event: 'Sunday Light Service',
      permissions: [{ channel: 'message', status: 'granted', how: 'Verbal at welcome desk' }],
    });
    const tundeAssign = await assign(tunde, ruth, -2);
    await ruth.post(`/api/people/${tunde}/whatsapp/outcome`, {
      template_key: 'thank_you_visit', outcome: 'no_reply', task_id: tundeAssign.task_id,
      occurred_at: new Date(Date.now() - 3 * 86400_000).toISOString(),
    });

    // 3. Birthday today, consent granted -> birthday greeting (Daniel)
    const ireti = await register(daniel, {
      full_name: 'Iretiola Balogun', person_kind: 'outreach_contact', date_met: torontoToday(-30),
      phone: '4375550103', birth_month: bm, birth_day: bd,
      permissions: [{ channel: 'message', status: 'granted', how: 'Asked for church messages' }],
    });
    await assign(ireti, daniel, 0);

    // 4. Call consent only -> WhatsApp blocked: no message consent (Daniel, due today)
    const segun = await register(daniel, {
      full_name: 'Segun Alabi', person_kind: 'first_time_visitor', visit_date: torontoToday(-7),
      phone: '416-555-0104',
      permissions: [{ channel: 'call', status: 'granted', how: 'Calls only, please' }],
    });
    await assign(segun, daniel, 0, 'call');

    // 5. Opted out of messages, calls allowed -> WhatsApp suppressed (Daniel)
    const blessing = await register(grace, {
      full_name: 'Blessing Okonkwo', person_kind: 'first_time_visitor', visit_date: torontoToday(-21),
      phone: '905-555-0105',
      permissions: [
        { channel: 'call', status: 'granted', how: 'Calls welcome' },
        { channel: 'message', status: 'withdrawn', how: 'Asked not to be messaged' },
      ],
    });
    await assign(blessing, daniel, 1, 'call');

    // 6. Consent granted, no mobile (email only) -> no usable number (Ruth)
    const yemi = await register(ruth, {
      full_name: 'Yemi Adeleke', person_kind: 'outreach_contact', date_met: torontoToday(-5),
      email: 'yemi@demo.local',
      permissions: [{ channel: 'message', status: 'granted', how: 'Email follow-up agreed' }, { channel: 'email', status: 'granted', how: 'Email follow-up agreed' }],
    });
    await assign(yemi, ruth, 0, 'other');

    // 7. No consent recorded yet -> blocked, unassigned (pastor queue)
    await register(grace, {
      full_name: 'Chiamaka Eze', person_kind: 'first_time_visitor', visit_date: today,
      phone: '416-555-0106', service_or_event: 'Sunday Light Service', permissions: [],
    });

    // 8. Minor -> safeguarding, never a WhatsApp prompt
    await register(ruth, {
      full_name: 'Fictional Minor', person_kind: 'first_time_visitor', visit_date: today,
      age_band: 'Below 18', phone: '416-555-0107',
      permissions: [{ channel: 'message', status: 'granted', how: 'Card ticked (still blocked: minor)' }],
    });

    // 9. Nonworker task-scoped assignment with consent (Hannah)
    const kola = await register(grace, {
      full_name: 'Kola Adeyemi', person_kind: 'outreach_contact', date_met: torontoToday(-3),
      phone: '+234 803 555 0108',
      permissions: [{ channel: 'message', status: 'granted', how: 'WhatsApp agreed' }],
    });
    await assign(kola, hannah, 0);

    console.log(JSON.stringify({
      seeded: true, db: DB, toronto_id: torontoId, regina_id: regina ? regina.id : null,
      logins: {
        pastor: 'pastor@demo.local', admin: 'mary@demo.local', ruth: 'ruth@demo.local',
        daniel: 'daniel@demo.local', grace: 'grace@demo.local', hannah: 'hannah@demo.local',
        peter: peter ? 'peter@demo.local' : null, password: PASSWORD,
      },
      people: { funmi, tunde, ireti, segun, blessing, yemi, kola },
    }, null, 2));
  } finally {
    server.kill();
    if (process.env.SEED_DEBUG) console.error(log);
  }
}

main().catch((e) => { console.error('SEED FAILED:', e.message); process.exit(1); });
