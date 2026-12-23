'use strict';
// Lossless database merge for the WCCRM unified app.
//
//   node scripts/migrate.js --diary-db <path> --website-db <path> --out <path> [--force]
//
// Steps:
//   1. WAL-safe copy of the Diary DB into --out (SQLite VACUUM INTO, so
//      uncheckpointed WAL frames are included and the source is untouched).
//   2. Apply unified migrations to the copy (adds v3 contact_messages;
//      v1/v2 already recorded in the Diary DB are left as-is).
//   3. Import every website contact_messages row, preserving ids,
//      timestamps and status. Older website DBs without kind /
//      follow_up_permission columns import with the schema defaults
//      ('contact' / 0). Rows whose id already exists are skipped and
//      reported, never overwritten.
//   4. Print before/after row counts per table and verify integrity.
//
// Refuses to overwrite an existing --out unless --force is given.
// Neither source database is modified.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { openDatabase } = require('../src/diary/db');

function parseArgs(argv) {
  const out = { force: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') out.force = true;
    else if (a === '--diary-db') out.diaryDb = argv[++i];
    else if (a === '--website-db') out.websiteDb = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!out.diaryDb || !out.websiteDb || !out.out) {
    throw new Error('Usage: node scripts/migrate.js --diary-db <path> --website-db <path> --out <path> [--force]');
  }
  return out;
}

function tableCounts(db) {
  const tables = db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  ).all().map((r) => r.name);
  const counts = {};
  for (const t of tables) {
    counts[t] = db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n;
  }
  return counts;
}

function printCounts(title, counts) {
  console.log(title);
  for (const [t, n] of Object.entries(counts)) console.log(`  ${t}: ${n}`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const diaryPath = path.resolve(args.diaryDb);
  const websitePath = path.resolve(args.websiteDb);
  const outPath = path.resolve(args.out);
  for (const [label, p] of [['--diary-db', diaryPath], ['--website-db', websitePath]]) {
    if (!fs.existsSync(p)) throw new Error(`${label} not found: ${p}`);
  }
  if (outPath === diaryPath || outPath === websitePath) {
    throw new Error('--out must differ from both source databases.');
  }
  if (fs.existsSync(outPath) && !args.force) {
    throw new Error(`Refusing to overwrite existing output: ${outPath} (pass --force to replace it).`);
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  if (args.force) {
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(outPath + suffix); } catch (_) { /* absent */ }
    }
  }

  // 1) Counts before (sources, read-only intent: plain open, no migration).
  const diarySrc = new DatabaseSync(diaryPath, { readOnly: true });
  const diaryBefore = tableCounts(diarySrc);
  printCounts('Diary DB before:', diaryBefore);

  const websiteSrc = new DatabaseSync(websitePath, { readOnly: true });
  const websiteBefore = tableCounts(websiteSrc);
  printCounts('Website DB before:', websiteBefore);

  // 2) WAL-safe copy of the Diary DB.
  diarySrc.exec(`VACUUM INTO '${outPath.replace(/'/g, "''")}'`);
  diarySrc.close();
  console.log(`Copied Diary DB -> ${outPath} (VACUUM INTO)`);

  // 3) Apply unified migrations (v3 contact_messages) to the copy.
  const out = openDatabase(outPath);
  const applied = out.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all();
  console.log('Migrations in unified DB:', applied.map((m) => `v${m.version} ${m.name}`).join(', '));

  // 4) Import website messages, preserving ids/timestamps/status.
  let imported = 0; let skipped = 0;
  const hasMessages = websiteSrc.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'contact_messages'"
  ).get();
  if (hasMessages) {
    const cols = new Set(websiteSrc.prepare('PRAGMA table_info(contact_messages)').all().map((c) => c.name));
    const rows = websiteSrc.prepare('SELECT * FROM contact_messages ORDER BY created_at, id').all();
    const insert = out.prepare(
      `INSERT INTO contact_messages (id, name, email, phone, topic, message, kind, follow_up_permission, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`
    );
    out.exec('BEGIN');
    try {
      for (const r of rows) {
        const res = insert.run(
          r.id, r.name, r.email, r.phone ?? null, r.topic ?? null, r.message,
          cols.has('kind') ? (r.kind || 'contact') : 'contact',
          cols.has('follow_up_permission') ? (r.follow_up_permission ? 1 : 0) : 0,
          r.status || 'new', r.created_at,
        );
        if (Number(res.changes) === 1) imported += 1; else skipped += 1;
      }
      out.exec('COMMIT');
    } catch (e) {
      out.exec('ROLLBACK');
      throw e;
    }
  } else {
    console.log('Website DB has no contact_messages table — nothing to import.');
  }
  websiteSrc.close();
  console.log(`Imported ${imported} contact_messages row(s); skipped ${skipped} (id already present).`);

  // 5) Verify: counts after + integrity + Diary rows preserved.
  const after = tableCounts(out);
  printCounts('Unified DB after:', after);
  const integrity = out.prepare('PRAGMA integrity_check').get();
  const integrityValue = Object.values(integrity)[0];
  console.log(`Integrity check: ${integrityValue}`);
  let preserved = true;
  for (const [t, n] of Object.entries(diaryBefore)) {
    if (t === 'schema_migrations') continue; // gains the v3 row by design
    if (after[t] !== n) { preserved = false; console.log(`  MISMATCH ${t}: diary had ${n}, unified has ${after[t]}`); }
  }
  console.log(`Diary rows preserved: ${preserved ? 'yes' : 'NO'}`);
  out.close();
  if (integrityValue !== 'ok' || !preserved) process.exitCode = 1;
}

try {
  main();
} catch (e) {
  console.error(`migrate failed: ${e.message}`);
  process.exit(1);
}
