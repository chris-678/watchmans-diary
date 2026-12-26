'use strict';
// All API endpoints. Every handler resolves the session and re-checks account
// status, role, assembly, team, assignment and permission at call time.
const { tx } = require('./db');
const S = require('./security');
const D = require('./domain');
const { sendResetCode } = require('./mailer');
const W = require('./whatsapp');

const SESSION_DAYS = 14;

function err(code, message, status = 400) {
  const e = new Error(message);
  e.code = code; e.status = status;
  return e;
}
function notFound() { return err('NOT_FOUND', 'That record is not available.', 404); }
function forbidden(msg) { return err('FORBIDDEN', msg || 'You do not have permission for that.', 403); }
function validation(msg) { return err('VALIDATION', msg, 400); }

function nowISO() { return new Date().toISOString(); }

// ---------- session helpers ----------
function createSession(db, accountId) {
  const token = S.newSessionToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
  db.prepare('INSERT INTO sessions (id, account_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(S.newId(), accountId, S.hashToken(token), nowISO(), expires);
  return token;
}
function resolveSession(db, req) {
  const cookies = S.parseCookies(req);
  const token = cookies.wd_session;
  if (!token) return null;
  const row = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(S.hashToken(token));
  if (!row || row.expires_at < nowISO()) return null;
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(row.account_id);
  if (!account || account.status !== 'active') return null;
  return { account, memberships: D.membershipsOf(db, account.id) };
}
function requireAuth(ctx) {
  if (!ctx.session) throw err('UNAUTHORIZED', 'Please sign in.', 401);
  return ctx.session;
}
function publicAccount(a) {
  return { id: a.id, email: a.email, display_name: a.display_name, phone: a.phone, status: a.status };
}
function sessionPayload(db, session) {
  const settingRows = db.prepare('SELECT key, value FROM settings WHERE account_id = ?').all(session.account.id);
  const settings = {};
  for (const r of settingRows) settings[r.key] = r.value;
  const assemblies = session.memberships.map((m) => ({
    id: m.assembly_id, name: m.assembly_name, timezone: m.assembly_timezone,
    address: m.assembly_address, active: m.assembly_active,
    role: m.role, team_id: m.team_id,
    can_assign_within_team: m.can_assign_within_team === 1,
    can_view_confidential: D.canSeeConfidential(m),
  }));
  const isAdmin = session.memberships.some((m) => m.role === 'admin');
  return {
    account: publicAccount(session.account),
    memberships: session.memberships.map((m) => ({
      assembly_id: m.assembly_id, role: m.role, team_id: m.team_id,
      can_assign_within_team: m.can_assign_within_team === 1,
      can_view_confidential: D.canSeeConfidential(m),
    })),
    assemblies,
    is_admin: isAdmin,
    settings: {
      daily_summary_enabled: settings.daily_summary_enabled === '1',
      daily_summary_time: settings.daily_summary_time || '08:00',
    },
  };
}
function idempotent(db, accountId, endpoint, key, fn) {
  if (!key) return fn();
  const existing = db.prepare('SELECT result_json FROM idempotency_keys WHERE key = ? AND account_id = ? AND endpoint = ?')
    .get(String(key), accountId, endpoint);
  if (existing) return JSON.parse(existing.result_json);
  const result = fn();
  db.prepare('INSERT OR IGNORE INTO idempotency_keys (key, account_id, endpoint, result_json, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(String(key), accountId, endpoint, JSON.stringify(result), nowISO());
  return result;
}

// ---------- serializers ----------
function accountName(db, id) {
  if (!id) return null;
  const r = db.prepare('SELECT display_name FROM accounts WHERE id = ?').get(id);
  return r ? r.display_name : null;
}
function personSummary(db, p, tier) {
  const assignment = D.activeAssignment(db, p.id);
  const openTask = db.prepare("SELECT title, due_at FROM tasks WHERE person_id = ? AND status = 'open' ORDER BY due_at LIMIT 1").get(p.id);
  const base = {
    id: p.id, assembly_id: p.assembly_id,
    full_name: tier === 'task_scoped' ? p.full_name.split(/\s+/)[0] : p.full_name,
    person_kind: p.person_kind, person_stage: p.person_stage,
    state: D.personState(db, p),
    first_visit_date: p.first_visit_date, date_met: p.date_met,
    age_band: p.age_band,
    registered_by: accountName(db, p.registered_by_account_id),
    introduced_by: p.introduced_by_account_id ? accountName(db, p.introduced_by_account_id) : p.introduced_by_name,
    current_worker: assignment ? accountName(db, assignment.worker_account_id) : null,
    next_action: openTask ? openTask.title : null,
    due_at: openTask ? openTask.due_at : null,
    tier,
  };
  if (tier === 'full') {
    base.phone = p.phone; base.email = p.email;
    base.preferred_method = p.preferred_method; base.preferred_time = p.preferred_time;
    base.service_or_event = p.service_or_event; base.invitation_source = p.invitation_source;
    base.gender = p.gender; base.registration_note = p.registration_note;
    base.safeguarding_flag = p.safeguarding_flag === 1;
    base.guardian_process_approved = p.guardian_process_approved === 1;
  }
  return base;
}
function personDetail(db, p, tier, viewerMembership) {
  const out = personSummary(db, p, tier);
  const assignment = D.activeAssignment(db, p.id);
  out.assignment = assignment ? {
    id: assignment.id, worker: accountName(db, assignment.worker_account_id),
    worker_account_id: assignment.worker_account_id,
    assigned_by: accountName(db, assignment.assigned_by_account_id),
    action_type: assignment.action_type, deadline: assignment.deadline,
    instructions: tier === 'task_scoped' ? assignment.instructions : assignment.instructions,
  } : null;
  const openTask = db.prepare("SELECT * FROM tasks WHERE person_id = ? AND status = 'open' ORDER BY due_at LIMIT 1").get(p.id);
  out.next_action = openTask ? { task_id: openTask.id, title: openTask.title, due_at: openTask.due_at, action_type: openTask.action_type } : null;
  if (tier === 'registrar_summary') {
    out.note = 'You registered this person. Follow-up is now with another worker, so only this summary is shown.';
    return out;
  }
  const perms = D.currentPermissions(db, p.id);
  out.permissions = ['call', 'message', 'visit', 'email'].map((c) => ({
    channel: c, status: D.channelStatus(perms, c),
    how: perms[c] ? perms[c].how : (perms.any ? perms.any.how : null),
  }));
  out.allowed_channels = D.allowedChannels(perms);
  if (tier === 'task_scoped') {
    out.guardian_contact = p.guardian_contact || null;
    const elig = W.whatsappEligibility(db, p);
    out.whatsapp = { eligible: elig.eligible, reason_code: elig.reason_code, reason: elig.reason, consent_status: elig.consent_status };
    return out;
  }
  // full tier
  out.visits = db.prepare('SELECT visit_date, kind, service_or_event FROM visits WHERE person_id = ? ORDER BY visit_date, created_at').all(p.id);
  out.attempts = db.prepare('SELECT * FROM attempts WHERE person_id = ? ORDER BY occurred_at').all(p.id)
    .map((a) => ({ ...a, worker: accountName(db, a.worker_account_id) }));
  const seeRestricted = D.canSeeConfidential(viewerMembership);
  out.comments = db.prepare('SELECT * FROM comments WHERE person_id = ? ORDER BY created_at').all(p.id)
    .filter((c) => c.audience === 'shared' || seeRestricted)
    .map((c) => ({ id: c.id, body: c.body, audience: c.audience, author: accountName(db, c.author_account_id), created_at: c.created_at, task_id: c.task_id }));
  out.can_view_restricted = seeRestricted;
  out.guardian_contact = p.guardian_contact;
  out.guardian_note = p.guardian_note;
  // chronological timeline
  const timeline = [];
  for (const v of out.visits) timeline.push({ at: v.visit_date, kind: 'visit', text: `${v.kind === 'first' ? 'First visit' : 'Return visit'}${v.service_or_event ? ' — ' + v.service_or_event : ''}` });
  for (const a of out.attempts) timeline.push({ at: a.occurred_at, kind: 'attempt', text: `${a.worker}: ${a.outcome.replace(/_/g, ' ')}${a.summary ? ' — ' + a.summary : ''}` });
  for (const c of out.comments) timeline.push({ at: c.created_at, kind: 'comment', text: `${c.author} (${c.audience}): ${c.body}` });
  const pastAssignments = db.prepare('SELECT * FROM assignments WHERE person_id = ? ORDER BY created_at').all(p.id);
  for (const a of pastAssignments) {
    timeline.push({ at: a.created_at, kind: 'assignment', text: `Assigned to ${accountName(db, a.worker_account_id)} by ${accountName(db, a.assigned_by_account_id)} (${a.action_type})` });
    if (a.ended_at) timeline.push({ at: a.ended_at, kind: 'assignment', text: `Assignment to ${accountName(db, a.worker_account_id)} ended: ${a.status.replace(/_/g, ' ')}${a.close_reason ? ' — ' + a.close_reason : ''}` });
  }
  out.whatsapp_outcomes = db.prepare('SELECT * FROM whatsapp_outcomes WHERE person_id = ? ORDER BY occurred_at').all(p.id)
    .map((o) => ({ ...o, worker: accountName(db, o.worker_account_id), outcome_label: W.OUTCOME_LABELS[o.outcome] || o.outcome }));
  for (const o of out.whatsapp_outcomes) {
    timeline.push({ at: o.occurred_at, kind: 'whatsapp', text: `WhatsApp (${o.template_key.replace(/_/g, ' ')}): ${o.outcome_label} — ${o.worker}` });
  }
  const eligFull = W.whatsappEligibility(db, p);
  out.whatsapp = { eligible: eligFull.eligible, reason_code: eligFull.reason_code, reason: eligFull.reason, consent_status: eligFull.consent_status, has_mobile: eligFull.has_mobile };
  timeline.sort((x, y) => String(x.at).localeCompare(String(y.at)));
  out.timeline = timeline;
  const lastAttempt = out.attempts[out.attempts.length - 1];
  out.last_conversation = lastAttempt ? { at: lastAttempt.occurred_at, outcome: lastAttempt.outcome, summary: lastAttempt.summary } : null;
  return out;
}

// Queue filtering shared by pastor_home counts and list_people (counts == lists).
function queuePeople(db, account, memberships, queue, assemblyId) {
  const scoped = scopedPeople(db, account, memberships, assemblyId);
  const tzOf = (pid) => {
    const a = db.prepare('SELECT timezone FROM assemblies WHERE id = ?').get(pid);
    return a ? a.timezone : 'America/Toronto';
  };
  return scoped.filter((p) => {
    switch (queue) {
      case 'all': return true;
      case 'first_time': return p.person_kind === 'first_time_visitor' && p.first_visit_date;
      case 'awaiting_assignment': return D.personState(db, p) === 'awaiting_assignment';
      case 'safeguarding': return p.safeguarding_flag === 1 && p.person_stage === 'safeguarding_review';
      case 'due_today': case 'overdue': {
        const t = db.prepare("SELECT due_at FROM tasks WHERE person_id = ? AND status = 'open' ORDER BY due_at LIMIT 1").get(p.id);
        if (!t) return false;
        return D.dueState(tzOf(p.assembly_id), t.due_at) === queue;
      }
      case 'feedback_review': {
        const t = db.prepare("SELECT pastor_review_status FROM tasks WHERE person_id = ? ORDER BY created_at DESC LIMIT 1").get(p.id);
        return t && t.pastor_review_status === 'awaiting_review';
      }
      case 'no_next_action': {
        if (p.person_stage === 'closed' || p.person_stage === 'safeguarding_review') return false;
        if (D.outreachBlock(db, p)) return false;
        const t = db.prepare("SELECT id FROM tasks WHERE person_id = ? AND status = 'open' LIMIT 1").get(p.id);
        return !t;
      }
      default: return true;
    }
  });
}
function scopedPeople(db, account, memberships, assemblyId) {
  const assemblyIds = assemblyId ? [assemblyId] : memberships.map((m) => m.assembly_id);
  if (!assemblyIds.length) return [];
  const rows = db.prepare(
    `SELECT * FROM people WHERE assembly_id IN (${assemblyIds.map(() => '?').join(',')}) ORDER BY created_at DESC`
  ).all(...assemblyIds);
  return rows.filter((p) => D.personTier(db, account, p) !== null);
}

// ---------- route table ----------
function buildRoutes(db, cfg, limiter) {
  const routes = [];
  const route = (method, pattern, handler) => routes.push({ method, pattern, handler });

  // ----- setup / bootstrap -----
  route('GET', '/api/setup/status', (ctx) => {
    const n = db.prepare('SELECT COUNT(*) AS c FROM accounts').get().c;
    return { needs_setup: n === 0 };
  });
  route('POST', '/api/setup/bootstrap', (ctx) => {
    const n = db.prepare('SELECT COUNT(*) AS c FROM accounts').get().c;
    if (n > 0) throw forbidden('Setup is already complete.');
    const b = ctx.body;
    const assemblyName = S.cleanString(b.assembly_name, 120);
    const timezone = S.cleanString(b.timezone, 64) || 'America/Toronto';
    const adminName = S.cleanString(b.admin_name, 120);
    const adminEmail = S.normalizeEmail(b.admin_email);
    if (!assemblyName || !adminName || !S.isValidEmail(adminEmail || '')) throw validation('Assembly name, administrator name and a valid administrator email are required.');
    if (!b.admin_password || String(b.admin_password).length < 10) throw validation('Administrator password must be at least 10 characters.');
    try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch (_) { throw validation('That timezone is not recognized. Use an IANA name such as America/Toronto.'); }
    const pastorEmail = S.normalizeEmail(b.pastor_email);
    if (pastorEmail) {
      if (!S.isValidEmail(pastorEmail)) throw validation('Pastor email is not valid.');
      if (!b.pastor_password || String(b.pastor_password).length < 10) throw validation('Pastor password must be at least 10 characters.');
      if (pastorEmail === adminEmail) throw validation('Administrator and pastor emails must differ.');
    }
    return tx(db, () => {
      const assemblyId = S.newId();
      db.prepare('INSERT INTO assemblies (id, name, timezone, address, active, created_at) VALUES (?, ?, ?, ?, 1, ?)')
        .run(assemblyId, assemblyName, timezone, S.cleanString(b.assembly_address, 300), nowISO());
      // Optional inactive assembly templates (WCCRM Canada's other assemblies);
      // an administrator activates each when that assembly is ready to onboard.
      const templates = b.template_assemblies === true
        ? [
          { name: 'Regina', timezone: 'America/Regina', address: 'University of Regina, Ridell Center, Student Union Board Room' },
          { name: 'Calgary', timezone: 'America/Edmonton', address: null },
          { name: 'Winnipeg', timezone: 'America/Winnipeg', address: null },
        ]
        : (Array.isArray(b.template_assemblies) ? b.template_assemblies : []);
      const templateIds = [];
      for (const t of templates) {
        const tName = S.cleanString(t && t.name, 120);
        if (!tName) continue;
        let tTz = S.cleanString(t.timezone, 64) || timezone;
        try { new Intl.DateTimeFormat('en', { timeZone: tTz }); } catch (_) { tTz = timezone; }
        const tId = S.newId();
        db.prepare('INSERT INTO assemblies (id, name, timezone, address, active, created_at) VALUES (?, ?, ?, ?, 0, ?)')
          .run(tId, tName, tTz, S.cleanString(t.address, 300), nowISO());
        templateIds.push(tId);
      }
      const mk = (name, email, password, role) => {
        const id = S.newId();
        db.prepare('INSERT INTO accounts (id, email, password_hash, display_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, email, S.hashPassword(String(password)), name, 'active', nowISO());
        db.prepare('INSERT INTO role_memberships (id, account_id, assembly_id, role, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(S.newId(), id, assemblyId, role, nowISO());
        return id;
      };
      const adminId = mk(adminName, adminEmail, b.admin_password, 'admin');
      let pastorId = null;
      if (pastorEmail) pastorId = mk(S.cleanString(b.pastor_name, 120) || 'Pastor', pastorEmail, b.pastor_password, 'pastor');
      D.audit(db, adminId, 'setup_bootstrap', 'assembly', assemblyId, { assembly: assemblyName, pastor_created: Boolean(pastorId), template_assemblies: templateIds.length });
      return { assembly_id: assemblyId, admin_account_id: adminId, pastor_account_id: pastorId, template_assembly_ids: templateIds };
    });
  });

  // ----- auth -----
  route('POST', '/api/auth/login', (ctx) => {
    const email = S.normalizeEmail(ctx.body.email);
    // Per account+IP (a church office may share one public IP); account lockout below adds the second layer.
    if (!limiter.allow(`login:${ctx.ip}:${email || ''}`, 10, 60_000)) throw err('RATE_LIMITED', 'Too many attempts. Wait a minute and try again.', 429);
    const password = String(ctx.body.password || '');
    const account = email ? db.prepare('SELECT * FROM accounts WHERE email = ?').get(email) : null;
    const fail = () => {
      if (account) {
        const failures = (account.failed_logins || 0) + 1;
        const lockedUntil = failures >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : account.locked_until;
        db.prepare('UPDATE accounts SET failed_logins = ?, locked_until = ? WHERE id = ?').run(failures, lockedUntil, account.id);
      }
      throw err('AUTH_FAILED', 'Email or password is incorrect.', 401);
    };
    if (!account) fail();
    if (account.locked_until && account.locked_until > nowISO()) throw err('RATE_LIMITED', 'This account is temporarily locked after repeated failed sign-ins. Try again in a few minutes.', 429);
    if (account.status === 'pending') throw err('AUTH_FAILED', 'Your account request is still awaiting approval by a pastor or administrator.', 403);
    if (account.status !== 'active') fail();
    if (!S.verifyPassword(password, account.password_hash)) fail();
    db.prepare('UPDATE accounts SET failed_logins = 0, locked_until = NULL WHERE id = ?').run(account.id);
    const token = createSession(db, account.id);
    ctx.setSessionCookie(token);
    const session = { account, memberships: D.membershipsOf(db, account.id) };
    return sessionPayload(db, session);
  });
  route('POST', '/api/auth/logout', (ctx) => {
    const cookies = S.parseCookies(ctx.req);
    if (cookies.wd_session) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(S.hashToken(cookies.wd_session));
    ctx.clearSessionCookie();
    return { logged_out: true };
  });
  route('POST', '/api/auth/register_request', (ctx) => {
    if (!limiter.allow(`register:${ctx.ip}`, 10, 3600_000)) throw err('RATE_LIMITED', 'Too many requests. Try again later.', 429);
    const email = S.normalizeEmail(ctx.body.email);
    const name = S.cleanString(ctx.body.display_name, 120);
    if (!S.isValidEmail(email || '')) throw validation('A valid email address is required.');
    if (!name) throw validation('Your name is required.');
    if (!ctx.body.password || String(ctx.body.password).length < 10) throw validation('Password must be at least 10 characters.');
    const existing = db.prepare('SELECT id FROM accounts WHERE email = ?').get(email);
    if (existing) throw validation('An account with that email already exists. Sign in or reset your password.');
    const id = S.newId();
    db.prepare('INSERT INTO accounts (id, email, password_hash, display_name, phone, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, email, S.hashPassword(String(ctx.body.password)), name, S.cleanString(ctx.body.phone, 40), 'pending', nowISO());
    D.audit(db, id, 'account_requested', 'account', id, null);
    return { pending: true, message: 'Your request has been received. A pastor or administrator will approve it and assign your role.' };
  });
  route('POST', '/api/auth/request_password_reset', async (ctx) => {
    // Always returns ok — never reveals whether the account exists.
    const email = S.normalizeEmail(ctx.body.email);
    if (email && limiter.allow(`reset:${ctx.ip}:${email}`, 5, 3600_000)) {
      const account = db.prepare('SELECT * FROM accounts WHERE email = ? AND status = ?').get(email, 'active');
      if (account) {
        const code = S.newResetCode();
        db.prepare('INSERT INTO password_resets (id, account_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
          .run(S.newId(), account.id, S.hashCode(code), nowISO(), new Date(Date.now() + 30 * 60_000).toISOString());
        try { await sendResetCode(cfg, email, code); } catch (e) { console.error('[mail] reset send failed:', e.message); }
      }
    }
    return { requested: true, message: 'If an account exists for that email, a reset code has been sent.' };
  });
  route('POST', '/api/auth/reset_password', (ctx) => {
    const email = S.normalizeEmail(ctx.body.email);
    const code = String(ctx.body.code || '').trim();
    if (!ctx.body.new_password || String(ctx.body.new_password).length < 10) throw validation('New password must be at least 10 characters.');
    const account = email ? db.prepare('SELECT * FROM accounts WHERE email = ?').get(email) : null;
    if (!account) throw err('AUTH_FAILED', 'That code is not valid.', 401);
    const reset = db.prepare('SELECT * FROM password_resets WHERE account_id = ? AND used = 0 ORDER BY created_at DESC LIMIT 1').get(account.id);
    if (!reset || reset.expires_at < nowISO() || reset.attempts >= 5) throw err('AUTH_FAILED', 'That code is not valid or has expired. Request a new one.', 401);
    db.prepare('UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?').run(reset.id);
    if (!S.verifyCode(code, reset.code_hash)) throw err('AUTH_FAILED', 'That code is not valid.', 401);
    tx(db, () => {
      db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(reset.id);
      db.prepare('UPDATE accounts SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?')
        .run(S.hashPassword(String(ctx.body.new_password)), account.id);
      db.prepare('DELETE FROM sessions WHERE account_id = ?').run(account.id);
    });
    return { reset: true };
  });
  route('GET', '/api/auth/session', (ctx) => sessionPayload(db, requireAuth(ctx)));
  // Public church website (wccrm.skillzversity.com) asks only whether a diary
  // session exists, so it can show "Open my diary" instead of "Sign in".
  // Boolean only — no account, name, role or record data leaves this endpoint.
  route('GET', '/api/session-check', (ctx) => ({ signed_in: !!ctx.session }));
  route('POST', '/api/auth/update_profile', (ctx) => {
    const { account } = requireAuth(ctx);
    const name = S.cleanString(ctx.body.display_name, 120);
    if (!name) throw validation('Display name is required.');
    db.prepare('UPDATE accounts SET display_name = ?, phone = ? WHERE id = ?')
      .run(name, S.cleanString(ctx.body.phone, 40), account.id);
    return { account: publicAccount(db.prepare('SELECT * FROM accounts WHERE id = ?').get(account.id)) };
  });
  route('POST', '/api/auth/change_password', (ctx) => {
    const { account } = requireAuth(ctx);
    if (!S.verifyPassword(String(ctx.body.current_password || ''), account.password_hash)) throw err('AUTH_FAILED', 'Current password is incorrect.', 401);
    if (!ctx.body.new_password || String(ctx.body.new_password).length < 10) throw validation('New password must be at least 10 characters.');
    db.prepare('UPDATE accounts SET password_hash = ? WHERE id = ?').run(S.hashPassword(String(ctx.body.new_password)), account.id);
    return { changed: true };
  });

  // ----- administration -----
  function requirePastorOrAdmin(ctx, assemblyId) {
    const session = requireAuth(ctx);
    // Administrators manage accounts across assemblies; pastors within their own.
    const isAdminAnywhere = session.memberships.some((m) => m.role === 'admin');
    const ok = isAdminAnywhere || (assemblyId
      ? session.memberships.some((m) => m.assembly_id === assemblyId && m.role === 'pastor')
      : session.memberships.some((m) => D.isPastorOrAdmin(m)));
    if (!ok) throw forbidden('Only a pastor or administrator can do that.');
    return session;
  }
  route('GET', '/api/admin/pending_accounts', (ctx) => {
    requirePastorOrAdmin(ctx);
    return { accounts: db.prepare("SELECT id, email, display_name, phone, created_at FROM accounts WHERE status = 'pending' ORDER BY created_at").all() };
  });
  route('POST', '/api/admin/approve_account', (ctx) => {
    const session = requirePastorOrAdmin(ctx, ctx.body.assembly_id);
    const { account_id, assembly_id, role } = ctx.body;
    if (!D.ROLES.includes(role)) throw validation('Choose a valid role.');
    const target = db.prepare('SELECT * FROM accounts WHERE id = ?').get(account_id);
    if (!target) throw notFound();
    const assembly = db.prepare('SELECT * FROM assemblies WHERE id = ?').get(assembly_id);
    if (!assembly) throw validation('Choose a valid assembly.');
    if (assembly.active !== 1) throw validation('That assembly is not active yet. An administrator must activate it before accounts are approved into it.');
    return tx(db, () => {
      db.prepare("UPDATE accounts SET status = 'active' WHERE id = ?").run(account_id);
      db.prepare(`INSERT INTO role_memberships (id, account_id, assembly_id, role, team_id, can_assign_within_team, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(account_id, assembly_id, role) DO UPDATE SET active = 1, team_id = excluded.team_id, can_assign_within_team = excluded.can_assign_within_team`)
        .run(S.newId(), account_id, assembly_id, role, ctx.body.team_id || null, ctx.body.can_assign_within_team ? 1 : 0, nowISO());
      D.audit(db, session.account.id, 'account_approved', 'account', account_id, { role, assembly_id });
      return { approved: true };
    });
  });
  route('POST', '/api/admin/deactivate_account', (ctx) => {
    const session = requirePastorOrAdmin(ctx);
    const target = db.prepare('SELECT * FROM accounts WHERE id = ?').get(ctx.body.account_id);
    if (!target) throw notFound();
    return tx(db, () => {
      db.prepare("UPDATE accounts SET status = 'deactivated' WHERE id = ?").run(target.id);
      db.prepare('DELETE FROM sessions WHERE account_id = ?').run(target.id);
      const active = db.prepare("SELECT * FROM assignments WHERE worker_account_id = ? AND status = 'active'").all(target.id);
      for (const a of active) {
        db.prepare("UPDATE assignments SET status = 'returned_to_queue', ended_at = ?, close_reason = ? WHERE id = ?")
          .run(nowISO(), 'Worker deactivated — returned to leader queue', a.id);
        db.prepare("UPDATE tasks SET status = 'cancelled' WHERE assignment_id = ? AND status = 'open'").run(a.id);
        db.prepare("UPDATE reminders SET status = 'cancelled' WHERE worker_account_id = ? AND person_id = ? AND status = 'pending'").run(target.id, a.person_id);
        const person = db.prepare('SELECT * FROM people WHERE id = ?').get(a.person_id);
        if (person && person.person_stage === 'in_followup') {
          db.prepare("UPDATE people SET person_stage = 'new', updated_at = ? WHERE id = ?").run(nowISO(), person.id);
        }
      }
      D.audit(db, session.account.id, 'account_deactivated', 'account', target.id, { returned_assignments: active.length });
      return { deactivated: true, returned_assignments: active.length };
    });
  });
  route('POST', '/api/admin/reactivate_account', (ctx) => {
    const session = requirePastorOrAdmin(ctx);
    const target = db.prepare('SELECT * FROM accounts WHERE id = ?').get(ctx.body.account_id);
    if (!target) throw notFound();
    db.prepare("UPDATE accounts SET status = 'active' WHERE id = ?").run(target.id);
    D.audit(db, session.account.id, 'account_reactivated', 'account', target.id, null);
    return { reactivated: true };
  });
  route('GET', '/api/admin/accounts', (ctx) => {
    requirePastorOrAdmin(ctx);
    const accounts = db.prepare('SELECT id, email, display_name, phone, status, created_at FROM accounts ORDER BY display_name').all();
    return {
      accounts: accounts.map((a) => ({
        ...a,
        memberships: db.prepare('SELECT assembly_id, role, team_id, can_assign_within_team, can_view_confidential, active FROM role_memberships WHERE account_id = ?').all(a.id),
      })),
    };
  });
  route('POST', '/api/admin/set_confidential_permission', (ctx) => {
    const session = requirePastorOrAdmin(ctx, ctx.body.assembly_id);
    const m = D.membershipIn(db, ctx.body.account_id, ctx.body.assembly_id);
    if (!m) throw notFound();
    db.prepare('UPDATE role_memberships SET can_view_confidential = ? WHERE id = ?').run(ctx.body.granted ? 1 : 0, m.id);
    D.audit(db, session.account.id, ctx.body.granted ? 'confidential_granted' : 'confidential_revoked', 'account', ctx.body.account_id, { assembly_id: ctx.body.assembly_id });
    return { updated: true };
  });
  route('GET', '/api/assemblies', (ctx) => {
    const session = requireAuth(ctx);
    if (session.memberships.some((m) => m.role === 'admin')) {
      return { assemblies: db.prepare('SELECT id, name, timezone, address, active FROM assemblies ORDER BY name').all() };
    }
    return { assemblies: session.memberships.map((m) => ({ id: m.assembly_id, name: m.assembly_name, timezone: m.assembly_timezone, address: m.assembly_address, active: m.assembly_active })) };
  });
  route('POST', '/api/admin/assemblies', (ctx) => {
    const session = requireAuth(ctx);
    if (!session.memberships.some((m) => m.role === 'admin')) throw forbidden('Only an administrator can create assemblies.');
    const name = S.cleanString(ctx.body.name, 120);
    const timezone = S.cleanString(ctx.body.timezone, 64) || 'America/Toronto';
    if (!name) throw validation('Assembly name is required.');
    try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch (_) { throw validation('That timezone is not recognized.'); }
    const id = S.newId();
    db.prepare('INSERT INTO assemblies (id, name, timezone, address, active, created_at) VALUES (?, ?, ?, ?, 1, ?)')
      .run(id, name, timezone, S.cleanString(ctx.body.address, 300), nowISO());
    D.audit(db, session.account.id, 'assembly_created', 'assembly', id, { name });
    return { assembly: { id, name, timezone, address: S.cleanString(ctx.body.address, 300), active: 1 } };
  });
  route('POST', '/api/admin/assemblies/:id/activate', (ctx) => {
    const session = requireAuth(ctx);
    if (!session.memberships.some((m) => m.role === 'admin')) throw forbidden('Only an administrator can activate assemblies.');
    const assembly = db.prepare('SELECT * FROM assemblies WHERE id = ?').get(ctx.params.id);
    if (!assembly) throw notFound();
    const active = ctx.body.active === false ? 0 : 1;
    db.prepare('UPDATE assemblies SET active = ? WHERE id = ?').run(active, assembly.id);
    D.audit(db, session.account.id, active ? 'assembly_activated' : 'assembly_deactivated', 'assembly', assembly.id, { name: assembly.name });
    return { assembly: { id: assembly.id, name: assembly.name, active } };
  });
  route('GET', '/api/teams', (ctx) => {
    const session = requireAuth(ctx);
    const assemblyId = ctx.query.assembly_id;
    if (!session.memberships.some((m) => m.assembly_id === assemblyId) && !session.memberships.some((m) => m.role === 'admin')) throw notFound();
    return { teams: db.prepare('SELECT * FROM teams WHERE assembly_id = ? ORDER BY name').all(assemblyId) };
  });
  route('POST', '/api/admin/teams', (ctx) => {
    const session = requirePastorOrAdmin(ctx, ctx.body.assembly_id);
    const name = S.cleanString(ctx.body.name, 120);
    if (!name) throw validation('Team name is required.');
    const id = S.newId();
    db.prepare('INSERT INTO teams (id, assembly_id, name, leader_account_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, ctx.body.assembly_id, name, ctx.body.leader_account_id || null, nowISO());
    D.audit(db, session.account.id, 'team_created', 'team', id, { name });
    return { team: { id, name } };
  });
  route('GET', '/api/workers', (ctx) => {
    const session = requireAuth(ctx);
    const assemblyIds = session.memberships.map((m) => m.assembly_id);
    if (!assemblyIds.length) return { workers: [] };
    const workers = db.prepare(
      `SELECT DISTINCT a.id, a.display_name, m.role, m.assembly_id, m.team_id
       FROM role_memberships m JOIN accounts a ON a.id = m.account_id
       WHERE m.assembly_id IN (${assemblyIds.map(() => '?').join(',')}) AND m.active = 1 AND a.status = 'active'
       ORDER BY a.display_name`
    ).all(...assemblyIds);
    return { workers };
  });

  // ----- people -----
  route('POST', '/api/people/register', (ctx) => {
    const session = requireAuth(ctx);
    const b = ctx.body;
    const m = D.membershipIn(db, session.account.id, b.assembly_id);
    if (!m || m.role === 'nonworker' || m.role === 'admin') throw forbidden('Your role cannot register people in this assembly.');
    return idempotent(db, session.account.id, 'register_person', b.idempotency_key, () => {
      const assembly = db.prepare('SELECT * FROM assemblies WHERE id = ?').get(b.assembly_id);
      const fullName = S.cleanString(b.full_name, 160);
      if (!fullName) throw validation('The person\'s name is required.');
      const kind = b.person_kind;
      if (!['first_time_visitor', 'outreach_contact'].includes(kind)) throw validation('Choose first-time visitor or outreach contact.');
      const ageBand = D.AGE_BANDS.includes(b.age_band) ? b.age_band : 'Unknown';
      let visitDate = null; let dateMet = null;
      if (kind === 'first_time_visitor') {
        visitDate = b.visit_date || D.localDateString(assembly.timezone);
        if (!D.isValidDateString(visitDate)) throw validation('A valid visit date is required for a first-time visitor.');
      } else {
        dateMet = b.date_met || D.localDateString(assembly.timezone);
        if (!D.isValidDateString(dateMet)) throw validation('A valid date met is required for an outreach contact.');
      }
      const phoneNorm = S.normalizePhone(b.phone);
      const emailNorm = S.normalizeEmail(b.email);
      if (emailNorm && !S.isValidEmail(emailNorm)) throw validation('That email address does not look valid.');
      if (!b.confirm_duplicate && (phoneNorm || emailNorm)) {
        const dup = db.prepare(
          `SELECT id FROM people WHERE assembly_id = ? AND ((phone_normalized IS NOT NULL AND phone_normalized = ?) OR (email_normalized IS NOT NULL AND email_normalized = ?)) LIMIT 1`
        ).get(b.assembly_id, phoneNorm, emailNorm);
        if (dup) throw err('DUPLICATE_POSSIBLE', 'Someone with this phone or email may already be registered. Family members may share a number — save as a separate person only if this is a different person.', 409);
      }
      return tx(db, () => {
        const id = S.newId();
        const isMinor = ageBand === 'Below 18';
        const birthMonth = Number.isInteger(b.birth_month) && b.birth_month >= 1 && b.birth_month <= 12 ? b.birth_month : null;
        const birthDay = Number.isInteger(b.birth_day) && b.birth_day >= 1 && b.birth_day <= 31 ? b.birth_day : null;
        db.prepare(`INSERT INTO people (id, assembly_id, full_name, gender, age_band, phone, phone_normalized, email, email_normalized,
          preferred_method, preferred_time, person_kind, first_visit_date, date_met, service_or_event, invitation_source,
          introduced_by_account_id, introduced_by_name, registered_by_account_id, registration_note, person_stage, safeguarding_flag, created_at, updated_at, birth_month, birth_day)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(id, b.assembly_id, fullName, S.cleanString(b.gender, 40), ageBand,
            S.cleanString(b.phone, 40), phoneNorm, S.cleanString(b.email, 320), emailNorm,
            S.cleanString(b.preferred_method, 40), S.cleanString(b.preferred_time, 120),
            kind, visitDate, dateMet, S.cleanString(b.service_or_event, 160), S.cleanString(b.invitation_source, 160),
            b.introduced_by_account_id || null, S.cleanString(b.introduced_by_name, 160),
            session.account.id, S.cleanString(b.registration_note, 1000),
            isMinor ? 'safeguarding_review' : 'new', isMinor ? 1 : 0, nowISO(), nowISO(), birthMonth, birthDay);
        if (visitDate) {
          db.prepare('INSERT INTO visits (id, person_id, visit_date, kind, service_or_event, recorded_by_account_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(S.newId(), id, visitDate, 'first', S.cleanString(b.service_or_event, 160), session.account.id, nowISO());
        }
        const perms = Array.isArray(b.permissions) ? b.permissions : [];
        for (const p of perms) {
          if (!D.CHANNELS.includes(p.channel) || !D.PERMISSION_STATUSES.includes(p.status)) continue;
          db.prepare('INSERT INTO contact_permissions (id, person_id, channel, status, how, recorded_by_account_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(S.newId(), id, p.channel, p.status, S.cleanString(p.how, 300), session.account.id, nowISO());
        }
        if (isMinor) {
          const pastors = db.prepare("SELECT account_id FROM role_memberships WHERE assembly_id = ? AND role = 'pastor' AND active = 1").all(b.assembly_id);
          for (const p of pastors) D.notify(db, p.account_id, 'safeguarding', 'Safeguarding review needed', 'A minor was registered and needs guardian-process review before any outreach.', id, null, `safeguarding:${id}`);
        }
        const person = db.prepare('SELECT * FROM people WHERE id = ?').get(id);
        return { person: personSummary(db, person, 'full') };
      });
    });
  });
  route('POST', '/api/people/:id/return_visit', (ctx) => {
    const session = requireAuth(ctx);
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(ctx.params.id);
    if (!person || !D.personTier(db, session.account, person)) throw notFound();
    const visitDate = ctx.body.visit_date;
    if (!D.isValidDateString(visitDate || '')) throw validation('A valid visit date is required.');
    return tx(db, () => {
      const isFirstAttendance = !person.first_visit_date;
      db.prepare('INSERT INTO visits (id, person_id, visit_date, kind, service_or_event, recorded_by_account_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(S.newId(), person.id, visitDate, isFirstAttendance ? 'first' : 'return', S.cleanString(ctx.body.service_or_event, 160), session.account.id, nowISO());
      if (isFirstAttendance) {
        db.prepare('UPDATE people SET first_visit_date = ?, updated_at = ? WHERE id = ?').run(visitDate, nowISO(), person.id);
      } else if (person.person_stage === 'in_followup' || person.person_stage === 'new') {
        db.prepare("UPDATE people SET person_stage = 'returning', updated_at = ? WHERE id = ?").run(nowISO(), person.id);
      }
      return { recorded: true };
    });
  });
  route('GET', '/api/people/:id', (ctx) => {
    const session = requireAuth(ctx);
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(ctx.params.id);
    if (!person) throw notFound();
    const tier = D.personTier(db, session.account, person);
    if (!tier) throw notFound();
    return { person: personDetail(db, person, tier, D.membershipIn(db, session.account.id, person.assembly_id)) };
  });
  route('GET', '/api/people', (ctx) => {
    const session = requireAuth(ctx);
    const q = ctx.query;
    let people = q.queue && q.queue !== 'all'
      ? queuePeople(db, session.account, session.memberships, q.queue, q.assembly_id)
      : scopedPeople(db, session.account, session.memberships, q.assembly_id);
    if (q.search) {
      const s = String(q.search).toLowerCase();
      people = people.filter((p) => p.full_name.toLowerCase().includes(s)
        || (p.phone_normalized || '').includes(s.replace(/[^\d]/g, '') || ' ')
        || (p.email_normalized || '').includes(s));
    }
    if (q.worker_id) {
      people = people.filter((p) => {
        const a = D.activeAssignment(db, p.id);
        return p.registered_by_account_id === q.worker_id || (a && a.worker_account_id === q.worker_id);
      });
    }
    if (q.status) people = people.filter((p) => D.personState(db, p) === q.status || p.person_stage === q.status);
    if (q.event) people = people.filter((p) => (p.service_or_event || '').toLowerCase().includes(String(q.event).toLowerCase()));
    if (q.from) people = people.filter((p) => (p.first_visit_date || p.date_met || '') >= q.from);
    if (q.to) people = people.filter((p) => (p.first_visit_date || p.date_met || '') <= q.to);
    return { people: people.map((p) => personSummary(db, p, D.personTier(db, session.account, p))) };
  });
  route('GET', '/api/people/mine/registrations', (ctx) => {
    const session = requireAuth(ctx);
    const rows = db.prepare('SELECT * FROM people WHERE registered_by_account_id = ? ORDER BY created_at DESC').all(session.account.id);
    return { people: rows.map((p) => personSummary(db, p, D.personTier(db, session.account, p) || 'registrar_summary')) };
  });
  route('POST', '/api/people/:id/update', (ctx) => {
    const session = requireAuth(ctx);
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(ctx.params.id);
    if (!person) throw notFound();
    const m = D.membershipIn(db, session.account.id, person.assembly_id);
    if (!m || !['pastor', 'team_leader'].includes(m.role)) throw forbidden('Only a pastor or team leader can correct a record.');
    const allowed = { full_name: 160, phone: 40, email: 320, gender: 40, preferred_method: 40, preferred_time: 120, service_or_event: 160, invitation_source: 160, registration_note: 1000 };
    const changed = [];
    const sets = [];
    const values = [];
    for (const [field, max] of Object.entries(allowed)) {
      if (ctx.body[field] !== undefined) { sets.push(`${field} = ?`); values.push(S.cleanString(ctx.body[field], max)); changed.push(field); }
    }
    if (ctx.body.age_band !== undefined && D.AGE_BANDS.includes(ctx.body.age_band)) { sets.push('age_band = ?'); values.push(ctx.body.age_band); changed.push('age_band'); }
    if (ctx.body.birth_month !== undefined) { const v = Number.isInteger(ctx.body.birth_month) && ctx.body.birth_month >= 1 && ctx.body.birth_month <= 12 ? ctx.body.birth_month : null; sets.push('birth_month = ?'); values.push(v); changed.push('birth_month'); }
    if (ctx.body.birth_day !== undefined) { const v = Number.isInteger(ctx.body.birth_day) && ctx.body.birth_day >= 1 && ctx.body.birth_day <= 31 ? ctx.body.birth_day : null; sets.push('birth_day = ?'); values.push(v); changed.push('birth_day'); }
    if (!sets.length) throw validation('Nothing to update.');
    if (changed.includes('phone')) { sets.push('phone_normalized = ?'); values.push(S.normalizePhone(ctx.body.phone)); }
    if (changed.includes('email')) { sets.push('email_normalized = ?'); values.push(S.normalizeEmail(ctx.body.email)); }
    sets.push('updated_at = ?'); values.push(nowISO(), person.id);
    db.prepare(`UPDATE people SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    D.audit(db, session.account.id, 'person_corrected', 'person', person.id, { fields: changed });
    const updated = db.prepare('SELECT * FROM people WHERE id = ?').get(person.id);
    return { person: personSummary(db, updated, 'full') };
  });
  route('POST', '/api/people/:id/permission', (ctx) => {
    const session = requireAuth(ctx);
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(ctx.params.id);
    if (!person || !D.personTier(db, session.account, person)) throw notFound();
    const { channel, status } = ctx.body;
    if (!D.CHANNELS.includes(channel) || !D.PERMISSION_STATUSES.includes(status)) throw validation('Choose a valid channel and permission status.');
    return tx(db, () => {
      db.prepare('INSERT INTO contact_permissions (id, person_id, channel, status, how, recorded_by_account_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(S.newId(), person.id, channel, status, S.cleanString(ctx.body.how, 300), session.account.id, nowISO());
      D.audit(db, session.account.id, 'permission_changed', 'person', person.id, { channel, status });
      const fresh = db.prepare('SELECT * FROM people WHERE id = ?').get(person.id);
      const block = D.outreachBlock(db, fresh);
      const assignment = D.activeAssignment(db, person.id);
      if (block && assignment) {
        db.prepare("UPDATE assignments SET status = 'suspended_permission', ended_at = ?, close_reason = ? WHERE id = ?")
          .run(nowISO(), 'Contact permission no longer allows outreach', assignment.id);
        db.prepare("UPDATE tasks SET status = 'cancelled' WHERE assignment_id = ? AND status = 'open'").run(assignment.id);
        db.prepare("UPDATE reminders SET status = 'cancelled' WHERE person_id = ? AND status = 'pending'").run(person.id);
        db.prepare("UPDATE people SET person_stage = 'new', updated_at = ? WHERE id = ?").run(nowISO(), person.id);
      }
      return { recorded: true, state: D.personState(db, db.prepare('SELECT * FROM people WHERE id = ?').get(person.id)) };
    });
  });
  route('POST', '/api/people/:id/safeguarding', (ctx) => {
    const session = requireAuth(ctx);
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(ctx.params.id);
    if (!person) throw notFound();
    const m = D.membershipIn(db, session.account.id, person.assembly_id);
    if (!m || m.role !== 'pastor') throw forbidden('Only a pastor can decide safeguarding reviews.');
    if (!person.safeguarding_flag) throw validation('This person is not in safeguarding review.');
    return tx(db, () => {
      if (ctx.body.decision === 'approve_guardian_process') {
        db.prepare('UPDATE people SET guardian_process_approved = 1, guardian_note = ?, guardian_contact = ?, updated_at = ? WHERE id = ?')
          .run(S.cleanString(ctx.body.guardian_note, 500), S.cleanString(ctx.body.guardian_contact, 200), nowISO(), person.id);
        if (ctx.body.guardian_permission === 'granted') {
          db.prepare('INSERT INTO contact_permissions (id, person_id, channel, status, how, recorded_by_account_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(S.newId(), person.id, 'call', 'granted', 'Guardian permission recorded by pastor', session.account.id, nowISO());
        }
        db.prepare("UPDATE people SET person_stage = 'new', updated_at = ? WHERE id = ?").run(nowISO(), person.id);
        D.audit(db, session.account.id, 'safeguarding_resolved', 'person', person.id, { decision: 'approve_guardian_process' });
      } else {
        D.audit(db, session.account.id, 'safeguarding_resolved', 'person', person.id, { decision: 'keep_restricted' });
      }
      return { recorded: true };
    });
  });
  route('GET', '/api/people/duplicates', (ctx) => {
    const session = requireAuth(ctx);
    const assemblyId = ctx.query.assembly_id;
    const m = D.membershipIn(db, session.account.id, assemblyId);
    if (!m || !['pastor', 'team_leader'].includes(m.role)) throw forbidden('Only a pastor or team leader can review possible duplicates.');
    const groups = db.prepare(
      `SELECT phone_normalized AS key, COUNT(*) AS c FROM people WHERE assembly_id = ? AND phone_normalized IS NOT NULL GROUP BY phone_normalized HAVING c > 1
       UNION ALL
       SELECT email_normalized AS key, COUNT(*) AS c FROM people WHERE assembly_id = ? AND email_normalized IS NOT NULL GROUP BY email_normalized HAVING c > 1`
    ).all(assemblyId, assemblyId);
    return {
      groups: groups.map((g) => ({
        key: g.key,
        people: db.prepare('SELECT id, full_name, first_visit_date, date_met FROM people WHERE assembly_id = ? AND (phone_normalized = ? OR email_normalized = ?)').all(assemblyId, g.key, g.key),
      })),
    };
  });

  // ----- assignment & follow-up -----
  function requireAssigner(ctx, person) {
    const session = requireAuth(ctx);
    const m = D.membershipIn(db, session.account.id, person.assembly_id);
    if (!m) throw notFound();
    if (m.role === 'pastor') return { session, membership: m };
    if (m.role === 'team_leader' && m.can_assign_within_team === 1) return { session, membership: m };
    throw forbidden('Only a pastor (or an authorized team leader) can assign follow-up.');
  }
  function createAssignmentAndTask(db, person, assigner, workerId, actionType, deadline, instructions) {
    const assignmentId = S.newId();
    db.prepare(`INSERT INTO assignments (id, person_id, worker_account_id, assigned_by_account_id, action_type, instructions, deadline, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`)
      .run(assignmentId, person.id, workerId, assigner.id, actionType, instructions || null, deadline, nowISO());
    const taskId = S.newId();
    db.prepare(`INSERT INTO tasks (id, person_id, assignment_id, worker_account_id, title, action_type, due_at, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`)
      .run(taskId, person.id, assignmentId, workerId, `Follow up with ${person.full_name.split(/\s+/)[0]}`, actionType, deadline, nowISO());
    db.prepare("INSERT INTO reminders (id, task_id, person_id, worker_account_id, remind_at, occurrence_key, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)")
      .run(S.newId(), taskId, person.id, workerId, deadline, `task:${taskId}:due`, nowISO());
    db.prepare("UPDATE people SET person_stage = 'in_followup', updated_at = ? WHERE id = ?").run(nowISO(), person.id);
    D.notify(db, workerId, 'assignment', 'New follow-up assigned', `You have a new follow-up task due ${deadline.slice(0, 10)}.`, person.id, taskId, `assign:${assignmentId}`);
    return { assignmentId, taskId };
  }
  route('GET', '/api/people/:id/assignable_workers', (ctx) => {
    const session = requireAuth(ctx);
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(ctx.params.id);
    if (!person || !D.personTier(db, session.account, person)) throw notFound();
    requireAssigner(ctx, person);
    const workers = db.prepare(
      `SELECT a.id, a.display_name, m.role, m.team_id,
        (SELECT COUNT(*) FROM tasks t WHERE t.worker_account_id = a.id AND t.status = 'open') AS open_tasks
       FROM role_memberships m JOIN accounts a ON a.id = m.account_id
       WHERE m.assembly_id = ? AND m.active = 1 AND a.status = 'active' AND m.role != 'admin'
       ORDER BY a.display_name`
    ).all(person.assembly_id);
    const perms = D.currentPermissions(db, person.id);
    const block = D.outreachBlock(db, person);
    return {
      workers,
      allowed_channels: D.allowedChannels(perms),
      restrictions: block ? [block.message] : [],
      safeguarding: person.safeguarding_flag === 1,
    };
  });
  route('POST', '/api/people/:id/assign', (ctx) => {
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(ctx.params.id);
    if (!person) throw notFound();
    const { session } = requireAssigner(ctx, person);
    return idempotent(db, session.account.id, 'assign_followup', ctx.body.idempotency_key, () => tx(db, () => {
      const block = D.outreachBlock(db, person);
      if (block) throw err(block.code, block.message, 409);
      const worker = db.prepare('SELECT * FROM accounts WHERE id = ? AND status = ?').get(ctx.body.worker_account_id, 'active');
      if (!worker || !D.membershipIn(db, worker.id, person.assembly_id)) throw validation('Choose an active worker in this assembly.');
      const actionType = D.ACTION_TYPES.includes(ctx.body.action_type) ? ctx.body.action_type : 'call';
      const deadline = ctx.body.deadline;
      if (!deadline || Number.isNaN(Date.parse(deadline))) throw validation('A valid deadline is required.');
      let instructions = S.cleanString(ctx.body.instructions, 1000);
      if (person.safeguarding_flag) {
        instructions = `${instructions ? instructions + ' ' : ''}Contact the guardian only (${person.guardian_contact || 'guardian contact on file'}). Do not contact the minor directly.`;
      }
      try {
        const { assignmentId, taskId } = createAssignmentAndTask(db, person, session.account, worker.id, actionType, new Date(deadline).toISOString(), instructions);
        D.audit(db, session.account.id, 'assignment_created', 'person', person.id, { worker: worker.id });
        return { assignment_id: assignmentId, task_id: taskId };
      } catch (e) {
        if (/UNIQUE/.test(e.message)) {
          const current = D.activeAssignment(db, person.id);
          throw err('CONFLICT_ACTIVE_ASSIGNMENT', `This person already has an active follow-up with ${current ? accountName(db, current.worker_account_id) : 'another worker'}. Reassign instead if the worker should change.`, 409);
        }
        throw e;
      }
    }));
  });
  route('POST', '/api/people/:id/reassign', (ctx) => {
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(ctx.params.id);
    if (!person) throw notFound();
    const { session } = requireAssigner(ctx, person);
    const reason = S.cleanString(ctx.body.reason, 500);
    if (!reason) throw validation('A reason for the handover is required.');
    return tx(db, () => {
      const current = D.activeAssignment(db, person.id);
      if (!current) throw validation('There is no active assignment to reassign. Assign follow-up instead.');
      const worker = db.prepare('SELECT * FROM accounts WHERE id = ? AND status = ?').get(ctx.body.worker_account_id, 'active');
      if (!worker || !D.membershipIn(db, worker.id, person.assembly_id)) throw validation('Choose an active worker in this assembly.');
      if (worker.id === current.worker_account_id) throw validation('That worker already holds this follow-up.');
      const openTask = db.prepare("SELECT * FROM tasks WHERE assignment_id = ? AND status = 'open' ORDER BY due_at LIMIT 1").get(current.id);
      const deadline = ctx.body.deadline ? new Date(ctx.body.deadline).toISOString() : (openTask ? openTask.due_at : current.deadline);
      db.prepare("UPDATE assignments SET status = 'reassigned', ended_at = ?, close_reason = ? WHERE id = ?").run(nowISO(), reason, current.id);
      db.prepare("UPDATE tasks SET status = 'cancelled' WHERE assignment_id = ? AND status = 'open'").run(current.id);
      db.prepare("UPDATE reminders SET status = 'cancelled' WHERE person_id = ? AND status = 'pending'").run(person.id);
      const { assignmentId, taskId } = createAssignmentAndTask(db, person, session.account, worker.id, openTask ? openTask.action_type : current.action_type, deadline, openTask ? openTask.title : current.instructions);
      if (openTask) db.prepare('UPDATE tasks SET title = ? WHERE id = ?').run(openTask.title, taskId);
      D.audit(db, session.account.id, 'assignment_reassigned', 'person', person.id, { from: current.worker_account_id, to: worker.id, reason });
      return { assignment_id: assignmentId, task_id: taskId };
    });
  });
  route('POST', '/api/people/:id/close', (ctx) => {
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(ctx.params.id);
    if (!person) throw notFound();
    const { session } = requireAssigner(ctx, person);
    const reason = S.cleanString(ctx.body.reason, 500);
    if (!reason) throw validation('A closing reason is required.');
    return tx(db, () => {
      const current = D.activeAssignment(db, person.id);
      if (current) {
        db.prepare("UPDATE assignments SET status = 'closed', ended_at = ?, close_reason = ? WHERE id = ?").run(nowISO(), reason, current.id);
        db.prepare("UPDATE tasks SET status = 'cancelled' WHERE assignment_id = ? AND status = 'open'").run(current.id);
      }
      db.prepare("UPDATE reminders SET status = 'cancelled' WHERE person_id = ? AND status = 'pending'").run(person.id);
      const m = D.membershipIn(db, session.account.id, person.assembly_id);
      if (m && m.role === 'pastor') {
        db.prepare("UPDATE people SET person_stage = 'closed', closed_reason = ?, updated_at = ? WHERE id = ?").run(reason, nowISO(), person.id);
      }
      D.audit(db, session.account.id, 'followup_closed', 'person', person.id, { reason });
      return { closed: true };
    });
  });
  route('POST', '/api/people/:id/reopen', (ctx) => {
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(ctx.params.id);
    if (!person) throw notFound();
    const { session } = requireAssigner(ctx, person);
    db.prepare("UPDATE people SET person_stage = 'new', closed_reason = NULL, updated_at = ? WHERE id = ?").run(nowISO(), person.id);
    D.audit(db, session.account.id, 'followup_reopened', 'person', person.id, null);
    return { reopened: true };
  });
  function taskView(db, task, viewer) {
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(task.person_id);
    const tier = D.personTier(db, viewer, person);
    const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(task.assignment_id);
    const perms = D.currentPermissions(db, person.id);
    const seeRestricted = tier === 'full' && D.canSeeConfidential(D.membershipIn(db, viewer.id, person.assembly_id));
    return {
      id: task.id, person_id: task.person_id, title: task.title, action_type: task.action_type,
      due_at: task.due_at, status: task.status, pastor_review_status: task.pastor_review_status,
      worker_account_id: task.worker_account_id,
      worker_name: accountName(db, task.worker_account_id),
      person: personSummary(db, person, tier || 'task_scoped'),
      assigned_by: assignment ? accountName(db, assignment.assigned_by_account_id) : null,
      instructions: assignment ? assignment.instructions : null,
      allowed_channels: D.allowedChannels(perms),
      attempts: tier === 'full'
        ? db.prepare('SELECT * FROM attempts WHERE person_id = ? ORDER BY occurred_at').all(person.id).map((a) => ({ ...a, worker: accountName(db, a.worker_account_id) }))
        : [],
      comments: tier === 'full'
        ? db.prepare('SELECT * FROM comments WHERE person_id = ? ORDER BY created_at').all(person.id)
          .filter((c) => c.audience === 'shared' || seeRestricted)
          .map((c) => ({ id: c.id, body: c.body, audience: c.audience, author: accountName(db, c.author_account_id), created_at: c.created_at, task_id: c.task_id }))
        : [],
      can_record_feedback: task.status === 'open' && task.worker_account_id === viewer.id && Boolean(assignment && assignment.status === 'active'),
      whatsapp: (() => {
        const elig = W.whatsappEligibility(db, person);
        const asm = db.prepare('SELECT timezone FROM assemblies WHERE id = ?').get(person.assembly_id);
        const tz = asm ? asm.timezone : 'America/Toronto';
        return {
          eligible: elig.eligible, reason_code: elig.reason_code, reason: elig.reason,
          consent_status: elig.consent_status,
          suggested_template: elig.eligible ? W.suggestedTemplateKey(db, person, D.dueState(tz, task.due_at), D.localDateString(tz)) : null,
        };
      })(),
    };
  }
  route('GET', '/api/tasks/:id', (ctx) => {
    const session = requireAuth(ctx);
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(ctx.params.id);
    if (!task) throw notFound();
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(task.person_id);
    if (!D.personTier(db, session.account, person)) throw notFound();
    return { task: taskView(db, task, session.account) };
  });
  route('GET', '/api/tasks/mine', (ctx) => {
    const session = requireAuth(ctx);
    const rows = db.prepare("SELECT * FROM tasks WHERE worker_account_id = ? AND status = 'open' ORDER BY due_at").all(session.account.id);
    return { tasks: rows.map((t) => taskView(db, t, session.account)) };
  });
  route('GET', '/api/tasks', (ctx) => {
    const session = requireAuth(ctx);
    const scope = ctx.query.scope || 'mine';
    let rows;
    if (scope === 'mine') rows = db.prepare("SELECT * FROM tasks WHERE worker_account_id = ? AND status = 'open' ORDER BY due_at").all(session.account.id);
    else {
      const people = scopedPeople(db, session.account, session.memberships, ctx.query.assembly_id);
      const ids = new Set(people.map((p) => p.id));
      rows = db.prepare("SELECT * FROM tasks WHERE status = 'open' ORDER BY due_at").all().filter((t) => ids.has(t.person_id));
      if (scope === 'team') {
        const teamIds = session.memberships.filter((m) => m.team_id).map((m) => m.team_id);
        const teamWorkers = new Set(db.prepare('SELECT account_id FROM role_memberships WHERE team_id IN (' + (teamIds.length ? teamIds.map(() => '?').join(',') : "''") + ')').all(...teamIds).map((r) => r.account_id));
        rows = rows.filter((t) => teamWorkers.has(t.worker_account_id));
      }
    }
    return { tasks: rows.map((t) => taskView(db, t, session.account)) };
  });
  route('POST', '/api/tasks/:id/feedback', (ctx) => {
    const session = requireAuth(ctx);
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(ctx.params.id);
    if (!task) throw notFound();
    const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(task.assignment_id);
    if (!assignment || assignment.status !== 'active' || assignment.worker_account_id !== session.account.id || task.status !== 'open') {
      throw err('STALE_ASSIGNMENT', 'This follow-up has moved to another worker or is no longer open. Refresh to see the current state.', 409);
    }
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(task.person_id);
    const outcome = ctx.body.outcome;
    if (!D.OUTCOMES.includes(outcome)) throw validation('Choose a valid outcome.');
    const method = D.ACTION_TYPES.includes(ctx.body.method) ? ctx.body.method : task.action_type;
    const summary = S.cleanString(ctx.body.summary, 1000);
    const nextStep = S.cleanString(ctx.body.next_step, 500);
    const nextDate = ctx.body.next_contact_date;
    const routesToPastor = ['wrong_number', 'declined_further_contact', 'referred_to_pastor'].includes(outcome);
    if (!routesToPastor && (!nextStep || !D.isValidDateString(nextDate || ''))) {
      throw validation('Record the agreed next step and a next contact date, or choose an outcome that routes this to the pastor.');
    }
    // Permission rechecked at action time (withdrawal blocks further outreach attempts,
    // except recording that contact was declined).
    if (outcome !== 'declined_further_contact') {
      const perms = D.currentPermissions(db, person.id);
      if (D.channelStatus(perms, method === 'other' ? 'any' : method) !== 'granted' && !D.anyChannelGranted(perms)) {
        throw err('PERMISSION_BLOCKED', 'Contact permission no longer allows this outreach. Do not attempt contact; the case has been routed for leader review.', 409);
      }
    }
    return idempotent(db, session.account.id, 'record_feedback', ctx.body.idempotency_key, () => tx(db, () => {
      const attemptId = S.newId();
      db.prepare(`INSERT INTO attempts (id, person_id, assignment_id, task_id, worker_account_id, occurred_at, method, outcome, summary, next_step, next_contact_date, routed_to_pastor, idempotency_key, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(attemptId, person.id, assignment.id, task.id, session.account.id,
          ctx.body.occurred_at && !Number.isNaN(Date.parse(ctx.body.occurred_at)) ? new Date(ctx.body.occurred_at).toISOString() : nowISO(),
          method, outcome, summary, nextStep, nextDate || null, routesToPastor ? 1 : 0,
          ctx.body.idempotency_key ? String(ctx.body.idempotency_key) : null, nowISO());
      db.prepare("UPDATE tasks SET status = 'done', completed_at = ?, pastor_review_status = 'awaiting_review' WHERE id = ?").run(nowISO(), task.id);
      db.prepare("UPDATE reminders SET status = 'cancelled' WHERE task_id = ? AND status = 'pending'").run(task.id);
      if (outcome === 'declined_further_contact') {
        db.prepare('INSERT INTO contact_permissions (id, person_id, channel, status, how, recorded_by_account_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(S.newId(), person.id, 'any', 'withdrawn', 'Declined further contact during follow-up', session.account.id, nowISO());
        db.prepare("UPDATE assignments SET status = 'suspended_permission', ended_at = ?, close_reason = ? WHERE id = ?")
          .run(nowISO(), 'Person declined further contact', assignment.id);
        db.prepare("UPDATE people SET person_stage = 'new', updated_at = ? WHERE id = ?").run(nowISO(), person.id);
      } else if (!routesToPastor) {
        const assembly = db.prepare('SELECT timezone FROM assemblies WHERE id = ?').get(person.assembly_id);
        const dueAt = D.endOfLocalDayISO(assembly.timezone, nextDate);
        const newTaskId = S.newId();
        db.prepare(`INSERT INTO tasks (id, person_id, assignment_id, worker_account_id, title, action_type, due_at, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`)
          .run(newTaskId, person.id, assignment.id, session.account.id, nextStep, method, dueAt, nowISO());
        db.prepare("INSERT INTO reminders (id, task_id, person_id, worker_account_id, remind_at, occurrence_key, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)")
          .run(S.newId(), newTaskId, person.id, session.account.id, dueAt, `task:${newTaskId}:due`, nowISO());
      } else {
        // wrong number / referred to pastor: assignment stays, pastor reviews; no new task.
        const pastors = db.prepare("SELECT account_id FROM role_memberships WHERE assembly_id = ? AND role = 'pastor' AND active = 1").all(person.assembly_id);
        for (const p of pastors) D.notify(db, p.account_id, 'feedback_review', 'Feedback needs review', 'A follow-up was routed to the pastor for review.', person.id, task.id, `review:${attemptId}:${p.account_id}`);
      }
      const pastors2 = db.prepare("SELECT account_id FROM role_memberships WHERE assembly_id = ? AND role = 'pastor' AND active = 1").all(person.assembly_id);
      for (const p of pastors2) D.notify(db, p.account_id, 'feedback', 'New follow-up feedback', 'A worker recorded follow-up feedback for review.', person.id, task.id, `feedback:${attemptId}:${p.account_id}`);
      return { attempt_id: attemptId, routed_to_pastor: routesToPastor };
    }));
  });
  route('POST', '/api/people/:id/comments', (ctx) => {
    const session = requireAuth(ctx);
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(ctx.params.id);
    if (!person) throw notFound();
    const tier = D.personTier(db, session.account, person);
    if (!tier || tier === 'registrar_summary') throw notFound();
    const audience = ctx.body.audience === 'restricted' ? 'restricted' : 'shared';
    const m = D.membershipIn(db, session.account.id, person.assembly_id);
    if (audience === 'restricted' && !D.canSeeConfidential(m)) throw forbidden('Restricted pastoral notes can only be written by a pastor or a confidential-permission holder.');
    const body = S.cleanString(ctx.body.body, 2000);
    if (!body) throw validation('Write the comment first.');
    const id = S.newId();
    db.prepare('INSERT INTO comments (id, person_id, task_id, author_account_id, body, audience, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, person.id, ctx.body.task_id || null, session.account.id, body, audience, nowISO());
    if (audience === 'shared') {
      const assignment = D.activeAssignment(db, person.id);
      if (assignment && assignment.worker_account_id !== session.account.id) {
        D.notify(db, assignment.worker_account_id, 'comment', 'New comment on your follow-up', 'A leader commented on one of your follow-up tasks.', person.id, ctx.body.task_id || null, `comment:${id}`);
      }
    }
    return { comment_id: id, audience };
  });
  route('POST', '/api/tasks/:id/review', (ctx) => {
    const session = requireAuth(ctx);
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(ctx.params.id);
    if (!task) throw notFound();
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(task.person_id);
    const m = D.membershipIn(db, session.account.id, person.assembly_id);
    if (!m || !['pastor', 'team_leader'].includes(m.role)) throw forbidden('Only a pastor or team leader can review feedback.');
    const action = ctx.body.action;
    return tx(db, () => {
      if (action === 'acknowledge') {
        db.prepare("UPDATE tasks SET pastor_review_status = 'acknowledged' WHERE id = ?").run(task.id);
      } else if (action === 'request_clarification') {
        db.prepare("UPDATE tasks SET pastor_review_status = 'clarification_requested' WHERE id = ?").run(task.id);
        if (ctx.body.note) {
          db.prepare('INSERT INTO comments (id, person_id, task_id, author_account_id, body, audience, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(S.newId(), person.id, task.id, session.account.id, S.cleanString(ctx.body.note, 2000), 'shared', nowISO());
        }
        D.notify(db, task.worker_account_id, 'clarification', 'Clarification requested', 'A leader asked for clarification on your feedback.', person.id, task.id, `clarify:${task.id}:${Date.now()}`);
      } else if (action === 'schedule_another') {
        const nextDate = ctx.body.next_contact_date;
        if (!D.isValidDateString(nextDate || '')) throw validation('Choose the next contact date.');
        const assignment = D.activeAssignment(db, person.id);
        if (!assignment) throw validation('There is no active assignment to schedule against. Assign follow-up first.');
        const assembly = db.prepare('SELECT timezone FROM assemblies WHERE id = ?').get(person.assembly_id);
        const dueAt = D.endOfLocalDayISO(assembly.timezone, nextDate);
        const newTaskId = S.newId();
        db.prepare(`INSERT INTO tasks (id, person_id, assignment_id, worker_account_id, title, action_type, due_at, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`)
          .run(newTaskId, person.id, assignment.id, assignment.worker_account_id,
            S.cleanString(ctx.body.next_step, 500) || 'Follow up', task.action_type, dueAt, nowISO());
        db.prepare("UPDATE tasks SET pastor_review_status = 'acknowledged' WHERE id = ?").run(task.id);
        D.notify(db, assignment.worker_account_id, 'assignment', 'Another follow-up scheduled', 'A leader scheduled your next follow-up step.', person.id, newTaskId, `sched:${newTaskId}`);
      } else throw validation('Choose acknowledge, request clarification, or schedule another follow-up.');
      return { reviewed: true };
    });
  });

  // ----- homes -----
  route('GET', '/api/home/pastor', (ctx) => {
    const session = requireAuth(ctx);
    const m = session.memberships.find((x) => ['pastor', 'team_leader'].includes(x.role));
    if (!m) throw forbidden('The pastor home is for pastors and team leaders.');
    const assemblyId = ctx.query.assembly_id || m.assembly_id;
    const queues = ['first_time', 'awaiting_assignment', 'due_today', 'overdue', 'feedback_review', 'no_next_action', 'safeguarding'];
    const counts = {};
    for (const q of queues) counts[q] = queuePeople(db, session.account, session.memberships, q, assemblyId).length;
    const workers = db.prepare(
      `SELECT a.id, a.display_name, m2.role,
        (SELECT COUNT(*) FROM people p WHERE p.registered_by_account_id = a.id AND p.assembly_id = ?) AS registrations,
        (SELECT COUNT(*) FROM tasks t JOIN people p2 ON p2.id = t.person_id WHERE t.worker_account_id = a.id AND t.status = 'open' AND p2.assembly_id = ?) AS open_tasks
       FROM role_memberships m2 JOIN accounts a ON a.id = m2.account_id
       WHERE m2.assembly_id = ? AND m2.active = 1 AND a.status = 'active' ORDER BY a.display_name`
    ).all(assemblyId, assemblyId, assemblyId);
    const scoped = scopedPeople(db, session.account, session.memberships, assemblyId);
    const scopedIds = new Set(scoped.map((p) => p.id));
    const asmRow = db.prepare('SELECT timezone FROM assemblies WHERE id = ?').get(assemblyId);
    const tz = asmRow ? asmRow.timezone : 'America/Toronto';
    const todayLocal = D.localDateString(tz);
    const openTasks = db.prepare("SELECT * FROM tasks WHERE status = 'open'").all().filter((t) => scopedIds.has(t.person_id));
    const personById = new Map(scoped.map((p) => [p.id, p]));
    const waDue = openTasks.filter((t) => ['due_today', 'overdue'].includes(D.dueState(tz, t.due_at))
      && W.whatsappEligibility(db, personById.get(t.person_id)).eligible);
    const outcomes = db.prepare('SELECT * FROM whatsapp_outcomes ORDER BY occurred_at DESC').all()
      .filter((o) => scopedIds.has(o.person_id));
    const whatsapp = {
      due_today: waDue.filter((t) => D.dueState(tz, t.due_at) === 'due_today').length,
      overdue: waDue.filter((t) => D.dueState(tz, t.due_at) === 'overdue').length,
      sent_today: outcomes.filter((o) => o.outcome === 'sent' && D.localDateString(tz, new Date(o.occurred_at)) === todayLocal).length,
      replies_7d: outcomes.filter((o) => o.outcome === 'replied' && Date.parse(o.occurred_at) > Date.now() - 7 * 86400_000).length,
      opted_out_people: scoped.filter((p) => ['declined', 'withdrawn'].includes(D.channelStatus(D.currentPermissions(db, p.id), 'message'))).length,
    };
    return { assembly_id: assemblyId, counts, workers, whatsapp };
  });
  route('GET', '/api/home/missionary', (ctx) => {
    const session = requireAuth(ctx);
    const registrations = db.prepare('SELECT * FROM people WHERE registered_by_account_id = ? ORDER BY created_at DESC LIMIT 20').all(session.account.id);
    const tasks = db.prepare("SELECT * FROM tasks WHERE worker_account_id = ? AND status = 'open' ORDER BY due_at").all(session.account.id);
    const comments = db.prepare(
      `SELECT c.*, p.full_name FROM comments c JOIN people p ON p.id = c.person_id
       WHERE c.audience = 'shared' AND c.author_account_id != ? AND p.id IN (SELECT person_id FROM assignments WHERE worker_account_id = ? AND status = 'active')
       ORDER BY c.created_at DESC LIMIT 10`
    ).all(session.account.id, session.account.id);
    return {
      registrations: registrations.map((p) => personSummary(db, p, D.personTier(db, session.account, p) || 'registrar_summary')),
      followups: tasks.map((t) => taskView(db, t, session.account)),
      recent_comments: comments.map((c) => ({ body: c.body, author: accountName(db, c.author_account_id), person_id: c.person_id, person_name: c.full_name, created_at: c.created_at })),
    };
  });
  route('GET', '/api/workers/:id/drilldown', (ctx) => {
    const session = requireAuth(ctx);
    const worker = db.prepare('SELECT * FROM accounts WHERE id = ?').get(ctx.params.id);
    if (!worker) throw notFound();
    const sharedAssembly = session.memberships.some((m) => ['pastor', 'team_leader'].includes(m.role) && D.membershipIn(db, worker.id, m.assembly_id));
    if (!sharedAssembly) throw notFound();
    const registrations = db.prepare('SELECT * FROM people WHERE registered_by_account_id = ? ORDER BY created_at DESC').all(worker.id)
      .filter((p) => D.personTier(db, session.account, p));
    const assignments = db.prepare("SELECT * FROM assignments WHERE worker_account_id = ? AND status = 'active'").all(worker.id);
    const attempts = db.prepare('SELECT * FROM attempts WHERE worker_account_id = ? ORDER BY occurred_at DESC LIMIT 50').all(worker.id);
    return {
      worker: { id: worker.id, display_name: worker.display_name, status: worker.status },
      registrations: registrations.map((p) => personSummary(db, p, 'full')),
      assignments: assignments.map((a) => ({ id: a.id, person_id: a.person_id, deadline: a.deadline, action_type: a.action_type })),
      attempts: attempts.map((a) => ({ ...a, person_name: (db.prepare('SELECT full_name FROM people WHERE id = ?').get(a.person_id) || {}).full_name })),
      counts: { registrations: registrations.length, active_assignments: assignments.length, attempts: attempts.length },
    };
  });

  // ----- inbox & reports -----
  route('GET', '/api/notifications', (ctx) => {
    const session = requireAuth(ctx);
    return { notifications: db.prepare('SELECT * FROM notifications WHERE account_id = ? ORDER BY created_at DESC LIMIT 100').all(session.account.id) };
  });
  route('POST', '/api/notifications/:id/read', (ctx) => {
    const session = requireAuth(ctx);
    db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND account_id = ?').run(nowISO(), ctx.params.id, session.account.id);
    return { read: true };
  });
  route('POST', '/api/notifications/read_all', (ctx) => {
    const session = requireAuth(ctx);
    db.prepare('UPDATE notifications SET read_at = ? WHERE account_id = ? AND read_at IS NULL').run(nowISO(), session.account.id);
    return { read: true };
  });
  route('POST', '/api/notifications/daily_summary', (ctx) => {
    const session = requireAuth(ctx);
    const m = session.memberships[0];
    const tz = m ? m.assembly_timezone : 'America/Toronto';
    const today = D.localDateString(tz);
    const overdue = db.prepare("SELECT t.*, p.assembly_id FROM tasks t JOIN people p ON p.id = t.person_id WHERE t.worker_account_id = ? AND t.status = 'open'").all(session.account.id)
      .filter((t) => D.dueState(tz, t.due_at) === 'overdue');
    D.notify(db, session.account.id, 'daily_summary', 'Daily overdue summary',
      overdue.length ? `You have ${overdue.length} overdue follow-up${overdue.length === 1 ? '' : 's'}.` : 'No overdue follow-ups today.',
      null, null, `daily:${session.account.id}:${today}`);
    // Deliver due reminders in-app (idempotent by occurrence).
    db.prepare("UPDATE reminders SET status = 'delivered_inapp' WHERE worker_account_id = ? AND status = 'pending' AND remind_at <= ?")
      .run(session.account.id, nowISO());
    return { generated: true, overdue: overdue.length };
  });
  route('POST', '/api/notifications/reminder_settings', (ctx) => {
    const session = requireAuth(ctx);
    const set = (k, v) => db.prepare('INSERT INTO settings (account_id, key, value) VALUES (?, ?, ?) ON CONFLICT(account_id, key) DO UPDATE SET value = excluded.value').run(session.account.id, k, v);
    if (ctx.body.daily_summary_enabled !== undefined) set('daily_summary_enabled', ctx.body.daily_summary_enabled ? '1' : '0');
    if (ctx.body.daily_summary_time !== undefined) set('daily_summary_time', S.cleanString(ctx.body.daily_summary_time, 10) || '08:00');
    return { saved: true };
  });
  function reportScope(db, session, assemblyId) {
    const m = assemblyId ? D.membershipIn(db, session.account.id, assemblyId) : session.memberships[0];
    if (!m) return null;
    if (m.role === 'nonworker') return null;
    return m;
  }
  function computeReports(db, session, from, to, assemblyId) {
    const m = reportScope(db, session, assemblyId);
    if (!m) throw forbidden('Reports are not available for your role.');
    const people = scopedPeople(db, session.account, session.memberships, assemblyId || m.assembly_id);
    const personIds = new Set(people.map((p) => p.id));
    const inRange = (d) => d && d >= from && d <= to;
    const firstTime = people.filter((p) => inRange(p.first_visit_date));
    const visits = db.prepare('SELECT * FROM visits').all().filter((v) => personIds.has(v.person_id) && inRange(v.visit_date));
    const attempts = db.prepare('SELECT * FROM attempts').all()
      .filter((a) => personIds.has(a.person_id) && inRange(a.occurred_at.slice(0, 10)));
    const attemptedPeople = new Set(attempts.map((a) => a.person_id));
    const reachedPeople = new Set(attempts.filter((a) => D.SUCCESS_OUTCOMES.includes(a.outcome)).map((a) => a.person_id));
    const tz = m.assembly_timezone || 'America/Toronto';
    const overdueNow = db.prepare("SELECT t.* FROM tasks t JOIN people p ON p.id = t.person_id WHERE t.status = 'open'").all()
      .filter((t) => personIds.has(t.person_id) && D.dueState(tz, t.due_at) === 'overdue').length;
    const awaiting = people.filter((p) => D.personState(db, p) === 'awaiting_assignment').length;
    const awaitingReview = people.filter((p) => {
      const t = db.prepare('SELECT pastor_review_status FROM tasks WHERE person_id = ? ORDER BY created_at DESC LIMIT 1').get(p.id);
      return t && t.pastor_review_status === 'awaiting_review';
    }).length;
    const perWorker = {};
    for (const a of attempts) {
      const name = accountName(db, a.worker_account_id) || 'Unknown';
      perWorker[name] = perWorker[name] || { attempts: 0, reached_people: new Set() };
      perWorker[name].attempts += 1;
      if (D.SUCCESS_OUTCOMES.includes(a.outcome)) perWorker[name].reached_people.add(a.person_id);
    }
    return {
      period: { from, to },
      definitions: {
        unique_first_time_visitors: 'Distinct people whose first visit date falls in the period. Returning visitors are never counted again.',
        total_visits: 'All visit records (first and return) with a visit date in the period.',
        contact_attempts: 'Every recorded attempt in the period, including missed calls. A missed call is an attempt, never a successful contact.',
        people_reached: 'Distinct people with at least one successful contact (reached, requested another time, wants a visit, or attended) in the period.',
        successful_contact_rate: 'People reached ÷ people attempted (distinct people with at least one attempt). The denominator is always shown.',
      },
      unique_first_time_visitors: firstTime.length,
      total_visits: visits.length,
      contact_attempts: attempts.length,
      people_attempted: attemptedPeople.size,
      people_reached: reachedPeople.size,
      successful_contact_rate: attemptedPeople.size
        ? { reached: reachedPeople.size, attempted: attemptedPeople.size, text: `${reachedPeople.size} of ${attemptedPeople.size} people attempted were reached` }
        : { reached: 0, attempted: 0, text: 'No eligible records in this period' },
      overdue_now: overdueNow,
      awaiting_assignment_now: awaiting,
      feedback_awaiting_review_now: awaitingReview,
      per_worker: Object.entries(perWorker).map(([name, v]) => ({ worker: name, attempts: v.attempts, people_reached: v.reached_people.size })),
      aggregates_only: m.role === 'admin' && !D.canSeeConfidential(m),
    };
  }
  route('GET', '/api/reports', (ctx) => {
    const session = requireAuth(ctx);
    const from = ctx.query.from || '1970-01-01';
    const to = ctx.query.to || '2999-12-31';
    return { report: computeReports(db, session, from, to, ctx.query.assembly_id) };
  });
  route('GET', '/api/reports/export.csv', (ctx) => {
    const session = requireAuth(ctx);
    const m = reportScope(db, session, ctx.query.assembly_id);
    if (!m) throw forbidden('Exports are not available for your role.');
    const people = scopedPeople(db, session.account, session.memberships, ctx.query.assembly_id || m.assembly_id);
    const includeContact = D.canSeeConfidential(m);
    const esc = (v) => `"${String(v === null || v === undefined ? '' : v).replace(/"/g, '""')}"`;
    const header = ['full_name', 'person_kind', 'person_stage', 'state', 'first_visit_date', 'date_met', 'age_band', 'registered_by', 'introduced_by', 'current_worker']
      .concat(includeContact ? ['phone', 'email'] : []);
    const lines = [header.join(',')];
    for (const p of people) {
      const s = personSummary(db, p, 'full');
      const row = [s.full_name, s.person_kind, s.person_stage, s.state, s.first_visit_date, s.date_met, s.age_band, s.registered_by, s.introduced_by, s.current_worker]
        .concat(includeContact ? [p.phone, p.email] : []);
      lines.push(row.map(esc).join(','));
    }
    D.audit(db, session.account.id, 'export', 'people', null, { rows: people.length, contact_columns: includeContact });
    return { __csv: lines.join('\n'), __filename: 'watchmans-diary-people.csv' };
  });


  // ----- WhatsApp-first follow-up layer (prepared; Diary sends nothing) -----
  function templateView(t) {
    return { key: t.key, name: t.name, moment: t.moment, body: t.body, version: t.version, updated_at: t.updated_at };
  }
  route('GET', '/api/whatsapp/templates', (ctx) => {
    const session = requireAuth(ctx);
    const assemblyId = ctx.query.assembly_id || (session.memberships[0] && session.memberships[0].assembly_id);
    const m = D.membershipIn(db, session.account.id, assemblyId);
    if (!m) throw notFound();
    W.ensureTemplates(db, assemblyId, S.newId, nowISO);
    return {
      assembly_id: assemblyId,
      variables: W.TEMPLATE_VARIABLES,
      can_edit: ['pastor', 'admin'].includes(m.role),
      templates: W.activeTemplates(db, assemblyId).map(templateView),
    };
  });
  route('POST', '/api/whatsapp/templates/:key/update', (ctx) => {
    const session = requireAuth(ctx);
    const assemblyId = ctx.body.assembly_id;
    const m = D.membershipIn(db, session.account.id, assemblyId);
    if (!m || !['pastor', 'admin'].includes(m.role)) throw forbidden('Only a pastor or administrator can edit message templates.');
    const body = S.cleanString(ctx.body.body, 2000);
    if (!body) throw validation('The template text cannot be empty.');
    return tx(db, () => {
      W.ensureTemplates(db, assemblyId, S.newId, nowISO);
      const current = db.prepare('SELECT * FROM message_templates WHERE assembly_id = ? AND key = ? AND active = 1').get(assemblyId, ctx.params.key);
      if (!current) throw notFound();
      db.prepare('UPDATE message_templates SET active = 0, updated_at = ? WHERE id = ?').run(nowISO(), current.id);
      const id = S.newId();
      db.prepare(`INSERT INTO message_templates (id, assembly_id, key, name, moment, body, version, active, updated_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`)
        .run(id, assemblyId, current.key, S.cleanString(ctx.body.name, 120) || current.name, current.moment,
          body, current.version + 1, session.account.id, nowISO(), nowISO());
      D.audit(db, session.account.id, 'whatsapp_template_updated', 'message_template', id, { key: current.key, version: current.version + 1 });
      const fresh = db.prepare('SELECT * FROM message_templates WHERE id = ?').get(id);
      return { template: templateView(fresh) };
    });
  });
  // Composer payload: eligibility first; rendered previews + wa.me links only
  // when eligible, so a blocked record never leaks a tappable link.
  route('GET', '/api/people/:id/whatsapp', (ctx) => {
    const session = requireAuth(ctx);
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(ctx.params.id);
    if (!person) throw notFound();
    const tier = D.personTier(db, session.account, person);
    if (!tier || tier === 'registrar_summary') throw notFound();
    const m = D.membershipIn(db, session.account.id, person.assembly_id);
    const elig = W.whatsappEligibility(db, person);
    const out = {
      person_id: person.id,
      first_name: String(person.full_name || '').split(/\s+/)[0],
      eligible: elig.eligible, reason_code: elig.reason_code, reason: elig.reason,
      consent_status: elig.consent_status, has_mobile: elig.has_mobile,
      outcomes: W.WHATSAPP_OUTCOMES.map((o) => ({ value: o, label: W.OUTCOME_LABELS[o] })),
      templates: [],
      suggested_template: null,
    };
    if (elig.eligible) {
      W.ensureTemplates(db, person.assembly_id, S.newId, nowISO);
      const vars = W.templateVars(db, person, session.account, m ? m.role : null);
      out.templates = W.activeTemplates(db, person.assembly_id).map((t) => {
        const preview = W.renderTemplate(t.body, vars);
        return { ...templateView(t), preview, wa_url: W.waLink(elig.number, preview) };
      });
      const asm = db.prepare('SELECT timezone FROM assemblies WHERE id = ?').get(person.assembly_id);
      const tz = asm ? asm.timezone : 'America/Toronto';
      const openTask = db.prepare("SELECT due_at FROM tasks WHERE person_id = ? AND status = 'open' ORDER BY due_at LIMIT 1").get(person.id);
      out.suggested_template = W.suggestedTemplateKey(db, person, openTask ? D.dueState(tz, openTask.due_at) : null, D.localDateString(tz));
    }
    return out;
  });
  route('POST', '/api/people/:id/whatsapp/outcome', (ctx) => {
    const session = requireAuth(ctx);
    const person = db.prepare('SELECT * FROM people WHERE id = ?').get(ctx.params.id);
    if (!person) throw notFound();
    const tier = D.personTier(db, session.account, person);
    if (!tier || tier === 'registrar_summary') throw notFound();
    const m = D.membershipIn(db, session.account.id, person.assembly_id);
    const assignment = D.activeAssignment(db, person.id);
    const isAssignee = assignment && assignment.worker_account_id === session.account.id;
    if (!isAssignee && !(m && ['pastor', 'team_leader'].includes(m.role))) {
      throw forbidden('Only the assigned worker (or a pastor/team leader) can log a WhatsApp outcome for this person.');
    }
    const outcome = ctx.body.outcome;
    if (!W.WHATSAPP_OUTCOMES.includes(outcome)) throw validation('Choose a valid WhatsApp outcome.');
    W.ensureTemplates(db, person.assembly_id, S.newId, nowISO);
    const template = db.prepare('SELECT * FROM message_templates WHERE assembly_id = ? AND key = ? AND active = 1')
      .get(person.assembly_id, ctx.body.template_key);
    if (!template) throw validation('Choose a message template.');
    const elig = W.whatsappEligibility(db, person);
    if (!elig.eligible && !['opted_out', 'wrong_number'].includes(outcome)) {
      throw err('PERMISSION_BLOCKED', elig.reason || 'WhatsApp contact is not permitted for this person.', 409);
    }
    const nextDate = ctx.body.next_contact_date;
    if (nextDate && !D.isValidDateString(nextDate)) throw validation('Choose a valid next contact date.');
    return idempotent(db, session.account.id, 'whatsapp_outcome', ctx.body.idempotency_key, () => tx(db, () => {
      const id = S.newId();
      const occurredAt = ctx.body.occurred_at && !Number.isNaN(Date.parse(ctx.body.occurred_at))
        ? new Date(ctx.body.occurred_at).toISOString() : nowISO();
      db.prepare(`INSERT INTO whatsapp_outcomes (id, person_id, assignment_id, task_id, worker_account_id, template_key, template_version, outcome, occurred_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, person.id, assignment ? assignment.id : null, ctx.body.task_id || null,
          session.account.id, template.key, template.version, outcome, occurredAt, nowISO());
      D.audit(db, session.account.id, 'whatsapp_outcome', 'person', person.id, { template: template.key, outcome });
      let suppressed = false;
      if (outcome === 'opted_out') {
        db.prepare('INSERT INTO contact_permissions (id, person_id, channel, status, how, recorded_by_account_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(S.newId(), person.id, 'message', 'withdrawn', 'Asked not to be messaged on WhatsApp', session.account.id, nowISO());
        suppressed = true;
        // If no channel remains, suspend outreach exactly like a permission withdrawal.
        const fresh = db.prepare('SELECT * FROM people WHERE id = ?').get(person.id);
        if (D.outreachBlock(db, fresh) && assignment) {
          db.prepare("UPDATE assignments SET status = 'suspended_permission', ended_at = ?, close_reason = ? WHERE id = ?")
            .run(nowISO(), 'Contact permission no longer allows outreach', assignment.id);
          db.prepare("UPDATE tasks SET status = 'cancelled' WHERE assignment_id = ? AND status = 'open'").run(assignment.id);
          db.prepare("UPDATE reminders SET status = 'cancelled' WHERE person_id = ? AND status = 'pending'").run(person.id);
          db.prepare("UPDATE people SET person_stage = 'new', updated_at = ? WHERE id = ?").run(nowISO(), person.id);
        }
      }
      if (nextDate && assignment && ['sent', 'replied', 'no_reply', 'visit_planned'].includes(outcome)) {
        const asm = db.prepare('SELECT timezone FROM assemblies WHERE id = ?').get(person.assembly_id);
        const dueAt = D.endOfLocalDayISO(asm ? asm.timezone : 'America/Toronto', nextDate);
        const openTask = db.prepare("SELECT * FROM tasks WHERE person_id = ? AND status = 'open' ORDER BY due_at LIMIT 1").get(person.id);
        if (openTask) {
          db.prepare('UPDATE tasks SET due_at = ? WHERE id = ?').run(dueAt, openTask.id);
          db.prepare("UPDATE reminders SET status = 'cancelled' WHERE task_id = ? AND status = 'pending'").run(openTask.id);
          db.prepare("INSERT INTO reminders (id, task_id, person_id, worker_account_id, remind_at, occurrence_key, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)")
            .run(S.newId(), openTask.id, person.id, openTask.worker_account_id, dueAt, `task:${openTask.id}:due:${dueAt}`, nowISO());
        }
      }
      if (['wrong_number', 'opted_out', 'visit_planned'].includes(outcome)) {
        const pastors = db.prepare("SELECT account_id FROM role_memberships WHERE assembly_id = ? AND role = 'pastor' AND active = 1").all(person.assembly_id);
        const titles = { wrong_number: 'WhatsApp number may be wrong', opted_out: 'WhatsApp opt-out recorded', visit_planned: 'Visit planned from WhatsApp follow-up' };
        for (const p of pastors) {
          if (p.account_id === session.account.id) continue;
          D.notify(db, p.account_id, 'whatsapp', titles[outcome], 'A WhatsApp follow-up outcome needs pastor awareness.', person.id, ctx.body.task_id || null, `wa:${id}:${p.account_id}`);
        }
      }
      return { outcome_id: id, outcome, suppressed };
    }));
  });
  // Cadence: who is due a WhatsApp touch today (extends task reminders;
  // people already touched today drop off until their next due date).
  route('GET', '/api/whatsapp/cadence', (ctx) => {
    const session = requireAuth(ctx);
    const assemblyId = ctx.query.assembly_id || (session.memberships[0] && session.memberships[0].assembly_id);
    const m = D.membershipIn(db, session.account.id, assemblyId);
    if (!m) throw notFound();
    const scope = ctx.query.scope || 'mine';
    if (scope !== 'mine' && !['pastor', 'team_leader'].includes(m.role)) throw forbidden('Team cadence is for pastors and team leaders.');
    const asm = db.prepare('SELECT timezone FROM assemblies WHERE id = ?').get(assemblyId);
    const tz = asm ? asm.timezone : 'America/Toronto';
    const todayLocal = D.localDateString(tz);
    let workerIds = null;
    if (scope === 'mine') workerIds = new Set([session.account.id]);
    else if (scope === 'team' && m.team_id) {
      workerIds = new Set(db.prepare('SELECT account_id FROM role_memberships WHERE team_id = ? AND active = 1').all(m.team_id).map((r) => r.account_id));
    }
    const people = scopedPeople(db, session.account, session.memberships, assemblyId);
    const personById = new Map(people.map((p) => [p.id, p]));
    const rows = [];
    const seenPerson = new Set();
    const openTasks = db.prepare("SELECT * FROM tasks WHERE status = 'open' ORDER BY due_at").all()
      .filter((t) => personById.has(t.person_id) && (!workerIds || workerIds.has(t.worker_account_id)));
    for (const t of openTasks) {
      const state = D.dueState(tz, t.due_at);
      if (!['due_today', 'overdue'].includes(state)) continue;
      const person = personById.get(t.person_id);
      const last = db.prepare('SELECT * FROM whatsapp_outcomes WHERE person_id = ? ORDER BY occurred_at DESC, rowid DESC LIMIT 1').get(person.id);
      const touchedToday = last && D.localDateString(tz, new Date(last.occurred_at)) === todayLocal
        && ['sent', 'replied', 'visit_planned'].includes(last.outcome);
      if (touchedToday) continue;
      const elig = W.whatsappEligibility(db, person);
      rows.push({
        person_id: person.id, person_name: person.full_name, task_id: t.id, task_title: t.title,
        worker_account_id: t.worker_account_id, worker_name: accountName(db, t.worker_account_id),
        due_at: t.due_at, due_state: state,
        eligible: elig.eligible, reason_code: elig.reason_code, reason: elig.reason,
        suggested_template: elig.eligible ? W.suggestedTemplateKey(db, person, state, todayLocal) : null,
        last_outcome: last ? { outcome: last.outcome, label: W.OUTCOME_LABELS[last.outcome], occurred_at: last.occurred_at } : null,
        birthday_today: Boolean(person.birth_month && person.birth_day
          && person.birth_month === Number(todayLocal.split('-')[1]) && person.birth_day === Number(todayLocal.split('-')[2])),
      });
      seenPerson.add(person.id);
    }
    // Birthdays today for assigned people in scope, even with no task due.
    const [, mm, dd] = todayLocal.split('-').map(Number);
    for (const person of people) {
      if (seenPerson.has(person.id)) continue;
      if (!(person.birth_month === mm && person.birth_day === dd)) continue;
      const assignment = D.activeAssignment(db, person.id);
      if (!assignment) continue;
      if (workerIds && !workerIds.has(assignment.worker_account_id)) continue;
      const elig = W.whatsappEligibility(db, person);
      if (!elig.eligible) continue;
      rows.push({
        person_id: person.id, person_name: person.full_name, task_id: null, task_title: 'Birthday greeting',
        worker_account_id: assignment.worker_account_id, worker_name: accountName(db, assignment.worker_account_id),
        due_at: null, due_state: 'due_today', eligible: true, reason_code: null, reason: null,
        suggested_template: 'birthday', last_outcome: null, birthday_today: true,
      });
    }
    rows.sort((a, b) => (a.due_state === b.due_state
      ? String(a.due_at || '').localeCompare(String(b.due_at || ''))
      : a.due_state === 'overdue' ? -1 : 1));
    const byWorker = {};
    for (const r of rows) {
      byWorker[r.worker_account_id] = byWorker[r.worker_account_id] || { worker_account_id: r.worker_account_id, worker_name: r.worker_name, rows: [] };
      byWorker[r.worker_account_id].rows.push(r);
    }
    return {
      assembly_id: assemblyId, scope, today: todayLocal,
      counts: {
        overdue: rows.filter((r) => r.due_state === 'overdue' && r.eligible).length,
        due_today: rows.filter((r) => r.due_state === 'due_today' && r.eligible).length,
        blocked: rows.filter((r) => !r.eligible).length,
      },
      groups: Object.values(byWorker),
    };
  });

  return routes;
}

module.exports = { buildRoutes, resolveSession, err };
