# WCCRM Unified Application

One application, one origin, one database: the public WCCRM Canada church
website at `/` and The Watchman's Diary workspace at `/app`.
Interim origin: `https://wccrm.skillzversity.com` (the future
`cwccrm.ca` cutover is a DNS/proxy change, not a code change).

Zero npm dependencies. Node 22+ (`node:sqlite`). Built by merging the
standalone website package (`../website`) and Diary production package
(`../production`); neither source package was modified.

## Run

```sh
PORT=8790 HOST=127.0.0.1 DB_PATH=./data/wccrm.db \
ADMIN_PASSWORD='<office inbox password>' \
node src/server.js
```

Production behind HTTPS also set `COOKIE_SECURE=1` (enables HSTS and
defaults the session-cookie domain to `.skillzversity.com` so sessions
issued by the old diary subdomain survive cutover; override with
`COOKIE_DOMAIN`). `TRUST_PROXY=1` if behind a reverse proxy. Mail:
`MAIL_TRANSPORT=log|sendmail|smtp` plus `MAIL_FROM` / `SMTP_*` as in the
Diary runbook. Website content: `content.json` (reloads every 30s);
draft preview via `content.draft.json` + `?preview=1&token=<PREVIEW_TOKEN>`.

## Architecture

```
src/server.js        ONE HTTP server: routing, headers/CSP, Diary API
                     dispatch (CSRF double-submit, rate limit), /app SPA
                     serving with content-hash asset versioning
src/website.js       Public website handler (createWebsiteHandler({db,cfg}))
                     — pages, root assets, /api/contact, /api/prayer,
                     /admin office inbox, sitemap/robots, .html 301s
src/schedule.js      Service/event schedule engine (from website)
src/diary/           Diary backend, unchanged business logic:
  db.js                versioned migrations v1, v2 + NEW v3 (public tables)
  routes.js            all /api/* Diary routes (unchanged contracts)
  domain.js            permissions/tiers (unchanged)
  security.js          scrypt, sessions, CSRF, rate limiter (unchanged)
  mailer.js            reset-code mail (unchanged)
templates/           Public page templates (inline styles moved to CSS
                     classes so the public CSP needs no unsafe-inline)
public/              Public assets at root paths (/styles.css, /site.js,
                     /theme-init.js, /fonts/…)
app/                 Diary SPA assets under /app/ (index refs rewritten
                     to /app/<file>?v=<hash> at serve time)
content.json         Public site content (site.diary_url = "/app")
scripts/migrate.js   Lossless merge of the two legacy databases
scripts/backup.sh    VACUUM INTO snapshot of the unified DB (30-day keep)
scripts/restore.sh   Restore a snapshot + health check
tests/               website, acceptance, session-check, ui, unified,
                     migrate, browser-check
```

## Routing

| Path | Handler | Notes |
|---|---|---|
| `/`, `/visit`, `/about`, `/assemblies`, `/services`, `/events`, `/sermons`, `/give`, `/contact`, `/privacy` | website | `.html` / trailing-slash 301s, assembly-switch cookie, draft preview |
| `/styles.css`, `/site.js`, `/theme-init.js`, `/contact.js`, `/prayer.js`, `/emblem.svg`, `/arch.svg`, `/fonts/*` | website static | content-hash `?v=` versioning; HTML ETag revalidation |
| `POST /api/contact`, `POST /api/prayer` | website | public forms; honeypot + per-IP rate limit; no CSRF (unauthenticated). No Diary route collides with these paths, so they were **not** namespaced |
| `/admin`, `/admin/login`, `/admin/messages/:id/read` | website | office inbox, `ADMIN_PASSWORD`-protected as before |
| `/sitemap.xml`, `/robots.txt` | website | sitemap lists public pages only |
| `/api/*` (all Diary routes) | diary | unchanged paths/contracts; CSRF double-submit on non-GET; global rate limit |
| `GET /api/session-check` | diary | boolean-only `{ok, signed_in}`; same-origin now, CORS special-case retired |
| `/app`, `/app/*` | diary SPA | index fallback for non-asset paths; missing asset files 404; manifest `scope`/`start_url` = `/app/` |

Unknown public paths get the website 404 page; unknown `/api/*` paths get
Diary JSON 404s. The `diary.skillzversity.com` → `/app` redirect is a
deployment-level (proxy/DNS) concern and is deliberately not in app code.

## Database: one file, strict separation

Unified DB = Diary schema (migrations v1, v2 unchanged) + **v3**
`contact_messages (id, name, email, phone, topic, message, kind,
follow_up_permission, status, created_at)` matching the website schema.

- Public routes read/write **only** `contact_messages`.
- Diary routes never read `contact_messages`; the office inbox stays
  behind the website admin password.
- `scripts/migrate.js --diary-db … --website-db … --out … [--force]`
  WAL-safely copies the Diary DB (`VACUUM INTO`, sources untouched),
  applies v3, imports website messages preserving ids/timestamps/status
  (legacy rows without `kind`/`follow_up_permission` get schema
  defaults), prints before/after counts per table, verifies integrity,
  and refuses to overwrite `--out` without `--force`.

## Session, CSP, theme decisions

- **Session awareness is native**: public `site.js` fetches same-origin
  `/api/session-check`; masthead shows “Open my diary” → `/app` when
  signed in, else “Sign in” → `/app`. (Fix included: the old cross-origin
  client checked `signedIn`/`authenticated`/`user`, but the Diary
  returns `signed_in` — the flip could never fire. The unified client
  reads `signed_in`.) Diary topbar/sidebar/auth “Church website” → `/`.
- **Cookies**: session cookie domain configurable (`COOKIE_DOMAIN`,
  default `.skillzversity.com` when `COOKIE_SECURE=1`, host-only
  locally); CSRF cookie host-only as before.
- **CSP route-scoped**: `/app` + `/api` keep the Diary strict CSP;
  public pages use `script-src 'self'` with the theme-init script as an
  external file (`/theme-init.js`); JSON-LD data blocks remain inline
  (non-executable). Template inline `style=` attributes were moved to
  CSS utility classes so `style-src 'self'` holds with no
  `unsafe-inline` anywhere. `nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, and `Permissions-Policy` apply on
  every response; HSTS when `COOKIE_SECURE=1`.
- **Theme unity**: both init scripts read `wccrm-theme` first, then
  `wd-theme`; both toggles write both device keys (Diary `system`
  clears `wccrm-theme` so the public site follows the OS). The Diary
  per-user key (`wd-theme:<account-id>`) still wins after sign-in.
- **Asset versioning everywhere**: content-hash `?v=` URLs are immutable
  for a year; unversioned URLs and HTML revalidate via ETag.

## Tests

```sh
npm test            # website + acceptance + session-check + ui + unified + migrate
npm run test:browser  # Playwright/Chromium walk (public + /app, dark/light)
```

See `TEST-REPORT.md` for the recorded run: suites, counts, and migration
verification evidence.
