'use strict';
// Migration test: scripts/migrate.js merges a legacy Diary DB (v1+v2)
// and a legacy website DB (pre-kind contact_messages schema) into one
// unified DB, losslessly. Fictional fixture data only.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { MIGRATIONS } = require('../src/diary/db');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-migrate-'));
let pass = 0; let fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass += 1; console.log(`  PASS ${name}`); }
  else { fail += 1; console.log(`  FAIL ${name} ${extra}`); }
}

function buildLegacyDiaryDb(p) {
  const db = new DatabaseSync(p);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(`CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);`);
  for (const m of MIGRATIONS.filter((x) => x.version <= 2)) {
    db.exec(m.sql);
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(m.version, m.name, '2026-12-15T00:00:00.000Z');
  }
  db.prepare('INSERT INTO assemblies (id, name, timezone, created_at, address, active) VALUES (?, ?, ?, ?, ?, 1)')
    .run('asm-1', 'Toronto', 'America/Toronto', '2026-12-15T00:00:00.000Z', '190 Milvan Drive, Unit 3, Toronto, ON M9L 1Z9');
  db.prepare('INSERT INTO accounts (id, email, password_hash, display_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('acct-1', 'pastor@test.local', 'scrypt$fixture', 'Pastor Samuel', 'active', '2026-12-15T00:00:00.000Z');
  db.prepare('INSERT INTO sessions (id, account_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run('sess-1', 'acct-1', 'fixture-token-hash', '2026-12-19T00:00:00.000Z', '2027-01-02T00:00:00.000Z');
  db.prepare(`INSERT INTO people (id, assembly_id, full_name, person_kind, registered_by_account_id, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run('person-1', 'asm-1', 'Jordan Test', 'first_time_visitor', 'acct-1', '2026-12-19T01:00:00.000Z', '2026-12-19T01:00:00.000Z');
  db.close();
}

function buildLegacyWebsiteDb(p) {
  // Pre-migration website schema: no kind / follow_up_permission columns.
  const db = new DatabaseSync(p);
  db.exec(`CREATE TABLE contact_messages (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT,
    topic TEXT, message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL
  );`);
  const ins = db.prepare('INSERT INTO contact_messages (id, name, email, phone, topic, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  ins.run('msg-1', 'Visitor One', 'one@test.local', null, 'Planning a visit', 'First fixture message.', 'new', '2026-12-16T10:00:00.000Z');
  ins.run('msg-2', 'Visitor Two', 'two@test.local', '416-555-0102', 'General enquiry', 'Second fixture message.', 'read', '2026-12-17T11:30:00.000Z');
  ins.run('msg-3', 'Visitor Three', 'three@test.local', null, 'Prayer request', 'Third fixture message.', 'new', '2026-12-18T09:15:00.000Z');
  db.close();
}

function runMigrate(args) {
  return spawnSync('node', [path.join(__dirname, '..', 'scripts', 'migrate.js'), ...args], { encoding: 'utf8' });
}

function main() {
  const diaryDb = path.join(tmp, 'diary.db');
  const websiteDb = path.join(tmp, 'website.db');
  const outDb = path.join(tmp, 'unified.db');
  buildLegacyDiaryDb(diaryDb);
  buildLegacyWebsiteDb(websiteDb);

  console.log('== migrate: legacy diary (v2) + legacy website -> unified ==');
  let r = runMigrate(['--diary-db', diaryDb, '--website-db', websiteDb, '--out', outDb]);
  check('migrate exits 0', r.status === 0, r.stderr || r.stdout);
  check('migrate prints before/after counts', r.stdout.includes('Diary DB before:') && r.stdout.includes('Unified DB after:'));
  check('migrate reports 3 imported rows', r.stdout.includes('Imported 3 contact_messages'));
  check('migrate reports integrity ok', r.stdout.includes('Integrity check: ok'));
  check('migrate reports Diary rows preserved', r.stdout.includes('Diary rows preserved: yes'));

  const out = new DatabaseSync(outDb, { readOnly: true });
  const mig = out.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((m) => m.version);
  check('unified DB has migrations v1+v2+v3+v4', mig.join(',') === '1,2,3,4', mig.join(','));
  const msgs = out.prepare('SELECT * FROM contact_messages ORDER BY id').all();
  check('all 3 website messages imported', msgs.length === 3);
  check('ids preserved', msgs.map((m) => m.id).join(',') === 'msg-1,msg-2,msg-3');
  check('timestamps preserved', msgs[0].created_at === '2026-12-16T10:00:00.000Z' && msgs[2].created_at === '2026-12-18T09:15:00.000Z');
  check('status preserved (read stays read)', msgs[1].status === 'read');
  check('legacy rows default kind=contact, permission=0', msgs.every((m) => m.kind === 'contact' && m.follow_up_permission === 0));
  check('message bodies preserved', msgs[0].message === 'First fixture message.' && msgs[1].phone === '416-555-0102');
  check('diary assembly preserved', out.prepare('SELECT COUNT(*) AS n FROM assemblies').get().n === 1);
  check('diary account preserved', out.prepare("SELECT display_name FROM accounts WHERE id = 'acct-1'").get().display_name === 'Pastor Samuel');
  check('diary session preserved (existing logins survive)', out.prepare("SELECT token_hash FROM sessions WHERE id = 'sess-1'").get().token_hash === 'fixture-token-hash');
  check('diary person preserved', out.prepare("SELECT full_name FROM people WHERE id = 'person-1'").get().full_name === 'Jordan Test');
  out.close();

  console.log('== migrate: safety rails ==');
  r = runMigrate(['--diary-db', diaryDb, '--website-db', websiteDb, '--out', outDb]);
  check('refuses to overwrite existing out without --force', r.status !== 0 && (r.stderr + r.stdout).includes('Refusing to overwrite'));
  r = runMigrate(['--diary-db', diaryDb, '--website-db', websiteDb, '--out', diaryDb]);
  check('refuses --out equal to a source', r.status !== 0);
  r = runMigrate(['--diary-db', diaryDb, '--website-db', websiteDb, '--out', outDb, '--force']);
  check('--force re-runs cleanly', r.status === 0, r.stderr || r.stdout);
  const out2 = new DatabaseSync(outDb, { readOnly: true });
  check('re-run still lossless (3 messages, no duplicates)', out2.prepare('SELECT COUNT(*) AS n FROM contact_messages').get().n === 3);
  out2.close();

  // Sources untouched: legacy website DB still has no kind column.
  const srcWeb = new DatabaseSync(websiteDb, { readOnly: true });
  const cols = srcWeb.prepare('PRAGMA table_info(contact_messages)').all().map((c) => c.name);
  check('source website DB unmodified', !cols.includes('kind') && srcWeb.prepare('SELECT COUNT(*) AS n FROM contact_messages').get().n === 3);
  srcWeb.close();
  const srcDiary = new DatabaseSync(diaryDb, { readOnly: true });
  check('source diary DB unmodified (still v2)', srcDiary.prepare('SELECT MAX(version) AS v FROM schema_migrations').get().v === 2);
  srcDiary.close();

  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
  fs.rmSync(tmp, { recursive: true, force: true });
}
main();
