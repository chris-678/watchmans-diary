# Unified App — Test Report

Run: 2026-12-19 (local, 127.0.0.1 only; fictional data; throwaway DBs).
Environment: Node v24.22.1; Playwright `playwright-core` at
`/tmp/wd-shots/node_modules/playwright-core`, Chromium
`~/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome`,
`--no-proxy-server`. No deployment; source packages untouched
(verified: no files under `../website` or `../production` modified).

## Results

| Suite | Command | Result |
|---|---|---|
| Website (ported, 195 original checks + unified additions) | `node tests/website.test.js` | **204 passed, 0 failed** |
| Diary acceptance (ported) | `node tests/acceptance.test.js` | **85 passed, 0 failed** |
| Session-check (ported, CORS retired) | `node tests/session-check.test.js` | **17 passed, 0 failed** |
| Diary UI + Ruth→Jordan→Daniel (ported to `/app`) | `node tests/ui.test.js` | **58 passed, 0 failed** |
| Unified (new) | `node tests/unified.test.js` | **56 passed, 0 failed** |
| Migration (new) | `node tests/migrate.test.js` | **22 passed, 0 failed** |
| Browser (adapted + `/app` walk) | `node tests/browser-check.js` | **98 passed, 0 failed** |

**Total: 540 checks passed, 0 failed.** `npm test` runs the six node
suites (442 checks); `npm run test:browser` runs the browser suite.
Screenshots: `tests/browser-check-out/` (18 PNGs: public home/menu
dark+light at 360/390, `/app` sign-in dark+light at 360/390, dashboard
at 360/390/768/1440, signed-in home, dark dashboard).

## What each suite pins down

- **website.test.js** — schedule engine units; all 10 public pages,
  canonical URLs, `.html`/trailing-slash 301s, assembly switching,
  draft preview, contact/prayer permission handling, office inbox,
  content-hash versioning + ETag 304, WCAG contrast token pairs in both
  themes; plus unified additions: Sign-in → `/app`, same-origin
  session-check reading `signed_in`, external versioned
  `/theme-init.js`, no inline `style=` attributes, public CSP
  `script-src 'self'` without `unsafe-inline`, common security headers.
- **acceptance.test.js** — Diary PRD scenarios unchanged (bootstrap,
  accounts, permissions tiers, Jordan journey, safeguarding, exports,
  password reset via log transport, login rate limit); static checks
  retargeted: frontend at `/app`, public website at `/`.
- **session-check.test.js** — boolean-only response; session cookie
  `Domain=.skillzversity.com` when configured, HttpOnly + SameSite=Lax;
  CSRF cookie host-only; **CORS retired**: same-origin works with an
  Origin header present and no `Access-Control-Allow-*` grant is issued
  to any origin (preflight included); forged token reads signed-out;
  sign-out flips back to false.
- **ui.test.js** — design tokens/fonts/contrast; served assets now under
  `/app/` (`/app/styles.css?v=…`, `/app/fonts/…`, manifest scope
  `/app/`); Church-website links are `href="/"`; Ruth→Jordan→Daniel
  journey unchanged.
- **unified.test.js** (new) — anonymous `GET /app` returns the sign-in
  shell while `GET /api/people` → 401; `/app` deep-link fallback and
  missing-asset 404; public pages contain no private markers (person
  name/phone/account emails) after real data exists; contact + prayer
  store into the unified DB (verified by opening the DB file: Diary
  `people`/`accounts` and `contact_messages` in one file, migrations
  `1,2,3`); Diary POST without CSRF → 403 while public forms work
  without CSRF; `GET /api/contact` is not a Diary route; office inbox
  still password-protected; assembly switching; `.html` 301s; sitemap
  excludes `/app`; theme-key contract on both surfaces; asset
  versioning on both surfaces; masthead session state flips with a real
  session cookie (`signed_in: true`).
- **browser-check.js** — public pages 360/390 dark+light (masthead/nav/
  contrast/menu as before, plus signed-out masthead “Sign in → /app”);
  `/app` sign-in 360/390 dark+light contrast; real UI sign-in →
  dashboard at 360/390/768/1440 (contrast + no horizontal overflow);
  signed-in masthead shows “Open my diary → /app”; theme chosen on `/`
  persists into `/app`; **zero console errors / CSP violations** and no
  unexpected HTTP errors. Two expected anonymous probes are allowlisted
  by exact URL+status (`401 /api/auth/session`, `401 /api/assemblies` —
  how the SPA detects signed-out state); every other console error or
  HTTP ≥400 fails the run.

## Migration verification evidence

`tests/migrate.test.js` (22/22) builds a legacy Diary DB at migrations
v1+v2 (1 assembly, 1 account, 1 session, 1 person) and a legacy website
DB with the **pre-`kind` schema** (3 messages), then runs
`scripts/migrate.js`. Verbatim output of an evidence run:

```
Diary DB before:   accounts: 1, assemblies: 1, people: 1, sessions: 1,
                   schema_migrations: 2, (all other Diary tables: 0)
Website DB before: contact_messages: 3
Copied Diary DB -> unified.db (VACUUM INTO)
Migrations in unified DB: v1 release1_schema, v2 assembly_address_and_active, v3 public_contact_messages
Imported 3 contact_messages row(s); skipped 0 (id already present).
Unified DB after:  accounts: 1, assemblies: 1, people: 1, sessions: 1,
                   contact_messages: 3, schema_migrations: 3, (others: 0)
Integrity check: ok
Diary rows preserved: yes
```

Asserted in-test: ids, timestamps, statuses and bodies preserved
(`msg-2` stays `read`); legacy rows default `kind='contact'`,
`follow_up_permission=0`; Diary session token hash preserved (existing
logins survive); overwrite refused without `--force`; `--out` equal to
a source refused; `--force` re-run lossless with no duplicates; both
source DBs byte-unchanged in schema (website source still has no `kind`
column, Diary source still at v2).

## Decisions recorded

1. **No route collision**: Diary has no `/api/contact` or `/api/prayer`,
   so public form paths stay un-namespaced. They are dispatched before
   Diary API handling (public forms carry no CSRF token; honeypot +
   per-IP rate limit unchanged).
2. **CSP**: route-scoped; both scopes are the Diary's strict policy
   (`script-src 'self'`, `style-src 'self'`, no `unsafe-inline`).
   Public inline theme script moved to `/theme-init.js`; template
   inline `style=` attributes moved to CSS utility classes; JSON-LD
   data blocks stay inline (non-executable). Browser run confirms zero
   CSP violations.
3. **Session-check CORS retired** (same-origin now); endpoint and
   boolean-only contract unchanged. Fixed a latent bug: the old website
   client checked `signedIn`/`authenticated`/`user` while the Diary
   returns `signed_in`, so the masthead flip could never fire
   cross-origin; the unified client reads `signed_in`.
4. **Theme unity**: init scripts read `wccrm-theme` → `wd-theme`;
   toggles write both device keys; Diary `system` clears
   `wccrm-theme`; per-user `wd-theme:<id>` still wins after sign-in.
5. **Cookies**: `COOKIE_DOMAIN` env (default `.skillzversity.com` when
   `COOKIE_SECURE=1`) preserves existing sessions; CSRF cookie
   host-only. CSRF cookie is issued on `/app` + Diary `/api` responses.
6. **`/app` serving**: index refs rewritten to absolute
   `/app/<file>?v=<hash>` so deep links resolve assets; non-asset
   `/app/*` paths fall back to the SPA index; missing asset files 404
   instead of returning HTML. `/app` and `/app/` both serve the shell
   (no redirect).
7. **Diary subdomain redirect** (`diary.skillzversity.com` → `/app`) is
   deployment-level (proxy/DNS) and intentionally not in app code or
   unit tests.

## Not covered / blockers

- No deployment performed (per task boundaries); production cutover,
  proxy redirect, and `cwccrm.ca` DNS remain deployment steps.
- Browser run uses the log mail transport and fictional accounts only;
  real SMTP delivery is unchanged Diary behavior, out of scope here.
