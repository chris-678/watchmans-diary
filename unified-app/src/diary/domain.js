'use strict';
// Domain helpers: assembly-local time, contact-permission rules, visibility tiers.
// Mirrors the permission matrix in the Release 1 technical documentation §3.

const AGE_BANDS = ['Below 18', '18 to 30', '30 to 45', '45 to 60', '60 and above', 'Unknown'];
const CHANNELS = ['call', 'message', 'visit', 'email', 'any'];
const PERMISSION_STATUSES = ['granted', 'declined', 'withdrawn', 'unknown'];
const OUTCOMES = ['reached', 'no_answer', 'requested_another_time', 'wants_a_visit',
  'attended', 'wrong_number', 'declined_further_contact', 'referred_to_pastor'];
const SUCCESS_OUTCOMES = ['reached', 'requested_another_time', 'wants_a_visit', 'attended'];
const ACTION_TYPES = ['call', 'message', 'visit', 'other'];
const ROLES = ['missionary', 'team_leader', 'pastor', 'admin', 'nonworker'];

// --- Timezone helpers (IANA zones via Intl) ---
function localDateString(tz, when = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(when);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
function isValidDateString(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
}
// End-of-day instant (UTC ISO) for a local date in tz — used when a next-contact
// date (a plain date) becomes a task deadline.
function endOfLocalDayISO(tz, dateStr) {
  // Compute the UTC offset of tz at midday of that date, then apply.
  const noonUTC = new Date(dateStr + 'T12:00:00Z');
  const local = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, hour: '2-digit', hourCycle: 'h23',
  }).format(noonUTC);
  const offsetHours = Number(local) - 12; // local hour minus UTC hour at noon
  const end = new Date(dateStr + 'T23:59:59Z');
  end.setUTCHours(end.getUTCHours() - offsetHours);
  return end.toISOString();
}
// Due-today / overdue classification for a task due_at (UTC ISO) in assembly tz.
function dueState(tz, dueAtISO, now = new Date()) {
  const due = new Date(dueAtISO);
  if (due.getTime() < now.getTime()) return 'overdue';
  return localDateString(tz, due) === localDateString(tz, now) ? 'due_today' : 'upcoming';
}

// --- Contact permission ---
// Latest row per channel wins; 'any' acts as fallback. No row = unknown = no outreach.
function currentPermissions(db, personId) {
  const rows = db.prepare(
    'SELECT channel, status, how, created_at, rowid AS _rowid FROM contact_permissions WHERE person_id = ? ORDER BY created_at DESC, rowid DESC'
  ).all(personId);
  const byChannel = {};
  for (const r of rows) if (!(r.channel in byChannel)) byChannel[r.channel] = r;
  return byChannel;
}
function channelStatus(perms, channel) {
  // The most recent record wins across the channel row and the 'any' row, so an
  // 'any' withdrawal overrides older per-channel grants (and a later re-consent
  // on a channel overrides an older withdrawal).
  const candidates = [perms[channel], perms.any].filter(Boolean);
  if (!candidates.length) return 'unknown';
  candidates.sort((a, b) => (b._rowid || 0) - (a._rowid || 0));
  return candidates[0].status;
}
function allowedChannels(perms) {
  return ['call', 'message', 'visit', 'email'].filter((c) => channelStatus(perms, c) === 'granted');
}
function anyChannelGranted(perms) {
  return allowedChannels(perms).length > 0;
}
// Returns null when outreach assignment is allowed, else {code, message} plain reason.
function outreachBlock(db, person) {
  if (person.person_stage === 'closed') {
    return { code: 'PERMISSION_BLOCKED', message: 'This follow-up is closed. Reopen it before assigning.' };
  }
  if (person.safeguarding_flag || person.age_band === 'Below 18') {
    const guardianReady = person.guardian_process_approved === 1
      && person.guardian_contact
      && channelStatus(currentPermissions(db, person.id), 'call') === 'granted';
    if (!guardianReady) {
      return { code: 'PERMISSION_BLOCKED', message: 'This person is in safeguarding review. A pastor must approve the guardian-contact process, record guardian permission and a guardian contact before any assignment. Direct outreach to minors stays disabled.' };
    }
    return null; // guardian route approved
  }
  const perms = currentPermissions(db, person.id);
  const channels = allowedChannels(perms);
  const hasContact = Boolean(person.phone_normalized || person.email_normalized);
  const anyDeclined = Object.values(perms).some((p) => p.status === 'declined' || p.status === 'withdrawn');
  if (!channels.length && anyDeclined) {
    return { code: 'PERMISSION_BLOCKED', message: 'This person declined further contact. Outreach is not permitted.' };
  }
  if (!channels.length) {
    return { code: 'PERMISSION_BLOCKED', message: 'No contact permission is recorded yet. Record permission (or a decline) before assigning follow-up.' };
  }
  if (!hasContact) {
    return { code: 'PERMISSION_BLOCKED', message: 'No phone or email is recorded for this person, so follow-up cannot be assigned yet.' };
  }
  return null;
}

// --- Membership / scope helpers ---
function membershipsOf(db, accountId) {
  return db.prepare(
    `SELECT m.*, a.name AS assembly_name, a.timezone AS assembly_timezone, a.address AS assembly_address, a.active AS assembly_active
     FROM role_memberships m JOIN assemblies a ON a.id = m.assembly_id
     WHERE m.account_id = ? AND m.active = 1`
  ).all(accountId);
}
function membershipIn(db, accountId, assemblyId) {
  return db.prepare(
    'SELECT * FROM role_memberships WHERE account_id = ? AND assembly_id = ? AND active = 1'
  ).get(accountId, assemblyId) || null;
}
function isPastorOrAdmin(m) { return m && (m.role === 'pastor' || m.role === 'admin'); }
function canSeeConfidential(m) {
  return Boolean(m && (m.role === 'pastor' || m.can_view_confidential === 1));
}
function activeAssignment(db, personId) {
  return db.prepare("SELECT * FROM assignments WHERE person_id = ? AND status = 'active'").get(personId) || null;
}

// Visibility tier for a person record. Returns 'full' | 'registrar_summary' | 'task_scoped' | null.
function personTier(db, account, person) {
  const m = membershipIn(db, account.id, person.assembly_id);
  if (!m) {
    // Admins without a membership in this assembly get account management only — no record access.
    return null;
  }
  if (m.role === 'pastor') return 'full';
  if (m.role === 'admin') return canSeeConfidential(m) ? 'full' : null;
  const assignment = activeAssignment(db, person.id);
  const isAssignee = assignment && assignment.worker_account_id === account.id;
  if (m.role === 'nonworker') {
    return isAssignee ? 'task_scoped' : null;
  }
  if (m.role === 'team_leader' && m.team_id) {
    const teamWorkerIds = db.prepare(
      'SELECT account_id FROM role_memberships WHERE team_id = ? AND active = 1'
    ).all(m.team_id).map((r) => r.account_id);
    if (teamWorkerIds.includes(person.registered_by_account_id)
      || (assignment && teamWorkerIds.includes(assignment.worker_account_id))) return 'full';
  }
  if (isAssignee) return 'full';
  if (person.registered_by_account_id === account.id) {
    // Registrar keeps full view until the person is assigned to someone else;
    // after reassignment away, only the authorized summary remains.
    return assignment ? 'registrar_summary' : 'full';
  }
  return null;
}

// Person "state" label for lists (derived, not stored).
function personState(db, person) {
  if (person.safeguarding_flag && person.person_stage === 'safeguarding_review') return 'restricted_safeguarding';
  if (person.person_stage === 'closed') return 'closed';
  const block = outreachBlock(db, person);
  const assignment = activeAssignment(db, person.id);
  if (assignment) return 'in_followup';
  if (block && /declined/.test(block.message)) return 'contact_declined';
  if (block && /No phone or email/.test(block.message)) return 'missing_contact_details';
  if (block) return 'awaiting_permission';
  return 'awaiting_assignment';
}

function audit(db, actorId, action, entityType, entityId, metadata) {
  const { newId } = require('./security');
  db.prepare('INSERT INTO audit_log (id, actor_account_id, action, entity_type, entity_id, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(newId(), actorId || null, action, entityType || null, entityId || null,
      metadata ? JSON.stringify(metadata) : null, new Date().toISOString());
}

function notify(db, accountId, type, title, preview, personId, taskId, dedupeKey) {
  const { newId } = require('./security');
  try {
    db.prepare(`INSERT INTO notifications (id, account_id, type, title, preview, person_id, task_id, dedupe_key, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(newId(), accountId, type, title, preview || null, personId || null, taskId || null,
        dedupeKey || null, new Date().toISOString());
  } catch (e) {
    if (!/UNIQUE/.test(e.message)) throw e; // dedupe hit: one reminder per occurrence
  }
}

module.exports = {
  AGE_BANDS, CHANNELS, PERMISSION_STATUSES, OUTCOMES, SUCCESS_OUTCOMES, ACTION_TYPES, ROLES,
  localDateString, isValidDateString, endOfLocalDayISO, dueState,
  currentPermissions, channelStatus, allowedChannels, anyChannelGranted, outreachBlock,
  membershipsOf, membershipIn, isPastorOrAdmin, canSeeConfidential, activeAssignment,
  personTier, personState, audit, notify,
};
