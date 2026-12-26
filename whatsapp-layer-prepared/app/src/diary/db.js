'use strict';
// Database layer: SQLite via node:sqlite (Node 22+). Zero npm dependencies.
// Schema mirrors the verified Assistant Space data model (19 entities).
// Migrations are versioned and applied in order; each runs in a transaction.
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

const MIGRATIONS = [
  {
    version: 1,
    name: 'release1_schema',
    sql: `
CREATE TABLE assemblies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'America/Toronto',
  created_at TEXT NOT NULL
);
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | active | deactivated
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE teams (
  id TEXT PRIMARY KEY,
  assembly_id TEXT NOT NULL REFERENCES assemblies(id),
  name TEXT NOT NULL,
  leader_account_id TEXT REFERENCES accounts(id),
  created_at TEXT NOT NULL
);
CREATE TABLE role_memberships (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  assembly_id TEXT NOT NULL REFERENCES assemblies(id),
  role TEXT NOT NULL, -- missionary | team_leader | pastor | admin | nonworker
  team_id TEXT REFERENCES teams(id),
  can_assign_within_team INTEGER NOT NULL DEFAULT 0,
  can_view_confidential INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE(account_id, assembly_id, role)
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE password_resets (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE people (
  id TEXT PRIMARY KEY,
  assembly_id TEXT NOT NULL REFERENCES assemblies(id),
  full_name TEXT NOT NULL,
  gender TEXT,
  age_band TEXT NOT NULL DEFAULT 'Unknown',
  phone TEXT,
  phone_normalized TEXT,
  email TEXT,
  email_normalized TEXT,
  preferred_method TEXT,
  preferred_time TEXT,
  person_kind TEXT NOT NULL, -- first_time_visitor | outreach_contact
  first_visit_date TEXT,
  date_met TEXT,
  service_or_event TEXT,
  invitation_source TEXT,
  introduced_by_account_id TEXT REFERENCES accounts(id),
  introduced_by_name TEXT,
  registered_by_account_id TEXT NOT NULL REFERENCES accounts(id),
  registration_note TEXT,
  person_stage TEXT NOT NULL DEFAULT 'new', -- new | in_followup | returning | closed | safeguarding_review
  safeguarding_flag INTEGER NOT NULL DEFAULT 0,
  guardian_process_approved INTEGER NOT NULL DEFAULT 0,
  guardian_note TEXT,
  guardian_contact TEXT,
  closed_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE visits (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id),
  visit_date TEXT NOT NULL,
  kind TEXT NOT NULL, -- first | return
  service_or_event TEXT,
  recorded_by_account_id TEXT REFERENCES accounts(id),
  created_at TEXT NOT NULL
);
CREATE TABLE contact_permissions (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id),
  channel TEXT NOT NULL, -- call | message | visit | email | any
  status TEXT NOT NULL, -- granted | declined | withdrawn | unknown
  how TEXT,
  recorded_by_account_id TEXT REFERENCES accounts(id),
  created_at TEXT NOT NULL
);
CREATE TABLE assignments (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id),
  worker_account_id TEXT NOT NULL REFERENCES accounts(id),
  assigned_by_account_id TEXT NOT NULL REFERENCES accounts(id),
  action_type TEXT NOT NULL,
  instructions TEXT,
  deadline TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', -- active | completed | closed | reassigned | returned_to_queue | suspended_permission
  close_reason TEXT,
  created_at TEXT NOT NULL,
  ended_at TEXT
);
-- Exactly one active primary assignment per person, enforced by the database.
CREATE UNIQUE INDEX one_active_assignment_per_person
  ON assignments(person_id) WHERE status = 'active';
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id),
  assignment_id TEXT REFERENCES assignments(id),
  worker_account_id TEXT NOT NULL REFERENCES accounts(id),
  title TEXT NOT NULL,
  action_type TEXT NOT NULL,
  due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', -- open | done | cancelled
  pastor_review_status TEXT NOT NULL DEFAULT 'none', -- none | awaiting_review | acknowledged | clarification_requested
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE TABLE attempts (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id),
  assignment_id TEXT REFERENCES assignments(id),
  task_id TEXT REFERENCES tasks(id),
  worker_account_id TEXT NOT NULL REFERENCES accounts(id),
  occurred_at TEXT NOT NULL,
  method TEXT NOT NULL,
  outcome TEXT NOT NULL,
  summary TEXT,
  next_step TEXT,
  next_contact_date TEXT,
  routed_to_pastor INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id),
  task_id TEXT REFERENCES tasks(id),
  author_account_id TEXT NOT NULL REFERENCES accounts(id),
  body TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'shared', -- shared | restricted
  created_at TEXT NOT NULL
);
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  preview TEXT,
  person_id TEXT REFERENCES people(id),
  task_id TEXT REFERENCES tasks(id),
  dedupe_key TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX notifications_dedupe ON notifications(account_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE TABLE reminders (
  id TEXT PRIMARY KEY,
  task_id TEXT REFERENCES tasks(id),
  person_id TEXT REFERENCES people(id),
  worker_account_id TEXT REFERENCES accounts(id),
  remind_at TEXT NOT NULL,
  occurrence_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | delivered_inapp | cancelled
  created_at TEXT NOT NULL
);
CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  actor_account_id TEXT REFERENCES accounts(id),
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  metadata TEXT, -- JSON; never contains sensitive note text
  created_at TEXT NOT NULL
);
CREATE TABLE idempotency_keys (
  key TEXT NOT NULL,
  account_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (key, account_id, endpoint)
);
CREATE TABLE settings (
  account_id TEXT NOT NULL REFERENCES accounts(id),
  key TEXT NOT NULL,
  value TEXT,
  PRIMARY KEY (account_id, key)
);
CREATE INDEX idx_people_assembly ON people(assembly_id);
CREATE INDEX idx_people_registered_by ON people(registered_by_account_id);
CREATE INDEX idx_people_phone_norm ON people(phone_normalized);
CREATE INDEX idx_people_email_norm ON people(email_normalized);
CREATE INDEX idx_assignments_person ON assignments(person_id, status);
CREATE INDEX idx_tasks_worker ON tasks(worker_account_id, status);
CREATE INDEX idx_attempts_person ON attempts(person_id, occurred_at);
CREATE INDEX idx_comments_person ON comments(person_id, created_at);
CREATE INDEX idx_notifications_account ON notifications(account_id, created_at);
CREATE INDEX idx_permissions_person ON contact_permissions(person_id, created_at);
CREATE INDEX idx_sessions_token ON sessions(token_hash);
CREATE INDEX idx_memberships_account ON role_memberships(account_id, active);
`,
  },
  {
    version: 2,
    name: 'assembly_address_and_active',
    sql: `
ALTER TABLE assemblies ADD COLUMN address TEXT;
ALTER TABLE assemblies ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
`,
  },
  {
    // Unified app: public website tables live in the same database file,
    // strictly separated — public routes touch only contact_messages and
    // Diary routes never read it (office inbox stays password-protected).
    version: 3,
    name: 'public_contact_messages',
    sql: `
CREATE TABLE contact_messages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  topic TEXT,
  message TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'contact',
  follow_up_permission INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_contact_messages_created ON contact_messages(created_at);
`,
  },
  {
    // WhatsApp-first follow-up layer (prepared 2026-12-25). Templates are
    // versioned per assembly; outcomes store template key/version + outcome
    // only, never message content. Birth month/day (no year) supports the
    // birthday greeting where a church chooses to record it.
    version: 4,
    name: 'whatsapp_followup_layer',
    sql: `
CREATE TABLE message_templates (
  id TEXT PRIMARY KEY,
  assembly_id TEXT NOT NULL REFERENCES assemblies(id),
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  moment TEXT,
  body TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT REFERENCES accounts(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(assembly_id, key, version)
);
CREATE TABLE whatsapp_outcomes (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id),
  assignment_id TEXT REFERENCES assignments(id),
  task_id TEXT REFERENCES tasks(id),
  worker_account_id TEXT NOT NULL REFERENCES accounts(id),
  template_key TEXT NOT NULL,
  template_version INTEGER NOT NULL DEFAULT 1,
  outcome TEXT NOT NULL, -- sent | replied | no_reply | wrong_number | opted_out | visit_planned
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
ALTER TABLE people ADD COLUMN birth_month INTEGER;
ALTER TABLE people ADD COLUMN birth_day INTEGER;
CREATE INDEX idx_templates_assembly ON message_templates(assembly_id, active);
CREATE INDEX idx_wa_outcomes_person ON whatsapp_outcomes(person_id, occurred_at);
CREATE INDEX idx_wa_outcomes_worker ON whatsapp_outcomes(worker_account_id, occurred_at);
`,
  },
];

function openDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL
  );`);
  const applied = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version)
  );
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    db.exec('BEGIN');
    try {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(m.version, m.name, new Date().toISOString());
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (_) { /* already rolled back */ }
    throw e;
  }
}

module.exports = { openDatabase, tx, MIGRATIONS };
