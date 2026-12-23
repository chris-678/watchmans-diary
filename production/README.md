# The Watchman's Diary — Production Package

Standalone, deployable build of The Watchman's Diary (WCCRM church
management: evangelism, newcomer registration, missionary management,
pastoral follow-up). Mirrors the verified Assistant Space (`the-watchman-s-diary`)
workflows, 19-entity data model and permission logic — but multi-user, for
real pastors and missionaries on their own phones.

**Status: prepared and acceptance-tested (84/84). Not deployed.** Deploy per
`docs/DEPLOYMENT-RUNBOOK.md` once Chris confirms the first-account inputs in
the go-live checklist (`../watchmans-diary-go-live-checklist.md`).

## Stack

- Node.js 22+, **zero npm dependencies** (`node:sqlite` for storage).
- `src/server.js` — HTTP server, security headers, CSRF, rate limiting, static frontend.
- `src/routes.js` — all API endpoints; server-side authorization on every call.
- `src/db.js` — versioned migrations (SQLite; Postgres path documented in runbook §10 notes — schema is portable SQL).
- `src/domain.js` — permission/scope logic, timezone due-date rules.
- `src/security.js` — scrypt passwords, hashed sessions/reset codes.
- `src/mailer.js` — reset-code delivery: `log` (default) | `sendmail` | `smtp`.
- `public/` — mobile-first frontend (PWA-installable), WCCRM navy/gold branding.
- `tests/acceptance.test.js` — PRD §5 acceptance suite (`npm test`).
- `scripts/backup.sh` / `restore.sh` — nightly snapshots + restore.

## Run locally

```bash
node src/server.js            # http://127.0.0.1:8788 — setup screen on first run
npm test                      # acceptance suite (throwaway DB, fictional data)
```

## Production vs demo

- **Production:** this package on Chris's VPS at `diary.skillzversity.com`
  (interim; moves to `diary.cwccrm.ca` by config + DNS — runbook §11).
  Starts empty: first-run bootstrap creates Toronto + inactive
  Regina/Calgary/Winnipeg templates. No demo accounts or seeded people.
- **Demo:** the Assistant Space stays the fictional-data preview for training.
  Never enter real church members' information into the demo.
