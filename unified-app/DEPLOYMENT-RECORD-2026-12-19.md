# Unified deployment record — 2026-12-19

## What is live
- **One application, one domain**: https://wccrm.skillzversity.com
  - `/` — public official website (home, visit, about, assemblies, services,
    events, sermons, give, contact, privacy; clean URLs, .html 301s, sitemap,
    structured data, draft preview).
  - `/app` — The Watchman's Diary workspace (sign-in, role dashboards,
    registration, follow-ups, reports, admin).
  - `/admin` — church office message inbox (contact + prayer).
  - `/api/*` — Diary API (unchanged contracts) + `/api/contact`, `/api/prayer`,
    `/api/session-check` (same-origin now).
- **diary.skillzversity.com** → 301 → https://wccrm.skillzversity.com/app/
  (deep paths append: /x → /app/x; Diary hash routes re-apply in-browser).
- Server: `/home/elajremo/wccrm-unified/`, systemd `wccrm-unified` (port 8790,
  existing wccrm vhost proxy unchanged), DB `/home/elajremo/wccrm-unified/data/wccrm.db`,
  nightly backup 02:15 → `backups/` (30-day retention; restore verified).

## Migration verification (lossless)
Before: Diary — accounts 1 (Chris, active), assemblies 4, role_memberships 1,
sessions 1, people 0, audit_log 1, schema_migrations 2. Website — contact_messages 0.
After: identical Diary counts + contact_messages 0, schema_migrations 3
(v3 public_contact_messages), integrity_check ok, "Diary rows preserved: yes".
Chris's session row preserved; setup status `needs_setup:false`; his password
was never touched. Migration read copies only (VACUUM INTO); source DBs intact.

## Dark-mode fix (Chris's screenshot) — root cause + proof
Root cause: stale-stylesheet pairing (new HTML + pre-redesign CSS cached 4h
under unversioned `/styles.css`). Fix: content-hash asset versioning +
ETag/must-revalidate HTML + color-scheme declarations + masthead/nav hardening
+ dark evergreen contrast 4.47→5.45:1. Full detail:
`hidden_files/dark-mode-fix/fix-report.md`. Before/after screenshots:
`hidden_files/dark-mode-fix/before/chris-screenshot.png` vs
`after-unified/unified-home-dark-390.png` (identical first screen, now correct).

## Test results
- Unified package suites (local, pre-deploy): **540 passed, 0 failed**
  (website 204, acceptance 85, session-check 17, UI 58, unified 56,
  migrate 22, browser 98). See TEST-REPORT.md.
- Post-deploy public verification: home/app 200, diary 301 → /app/, versioned
  assets live (`styles.css?v=4f829f95d3`, `app/styles.css?v=4e0d9c1e63`),
  session-check `signed_in:false`, anon `/api/people` 401, contact flow stored
  then cleaned, wrong-login generic error shown, theme persists / → /app,
  Playwright dark/light × 360/390/768/1440 all OK (masthead theme-consistent,
  Plan-your-visit contrast 6.47 dark / 7.93 light, zero console errors),
  Skillzversity home/shop 200.

## Rollback (ready, old deployment intact)
Backups: `/home/elajremo/recovery-unified-20261219/` (Apache confs, units,
crontab, envs, counts) + `/home/elajremo/recovery-darkmodefix-20261219/`.
Old apps remain at `/home/elajremo/wccrm-website` and
`/home/elajremo/watchmans-diary` with original DBs; services disabled, not
deleted. Rollback: stop `wccrm-unified`; restore diary vhost proxy confs from
recovery; `systemctl enable --now wccrm-website watchmans-diary`; restore
crontab line. Any contact messages created in the unified DB during the window
can be exported back (ids preserved by design).

## cwccrm.ca cutover (later, domain change only)
When Chris has DNS access: point cwccrm.ca + www + diary records at the VPS,
add vhost proxy to 127.0.0.1:8790, set SITE_URL=https://www.cwccrm.ca,
COOKIE_DOMAIN=.cwccrm.ca (or host-only), AutoSSL, keep wccrm.skillzversity.com
301 → cwccrm.ca. No code change.

## Chris's first sign-in (unchanged)
https://wccrm.skillzversity.com/app — christian@skillzversity.com with the
temporary password in `hidden_files/diary-bootstrap.md`; change it via
Profile → Change password, then create/approve the pastor account.
