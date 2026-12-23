# WCCRM Canada — Official Website (cwccrm.ca replacement)

Public site for the Watchman Catholic Charismatic Renewal Movement, Canada,
redesigned 2026-12-19 to "The morning watch" design system (shared tokens
with The Watchman's Diary): warm ivory, deep ink, evergreen, restrained
brass; Newsreader + Source Sans 3 (self-hosted, subset woff2); shallow-arch
motif with a brass rule marking the next service. Content migrated from
cwccrm.ca with wording kept (typos fixed). Privacy page aligned with the
existing notice (DPO Godswill Ezeorah, it@cwccrm.ca).

**Status: STAGED on Chris's VPS at `wccrm.skillzversity.com` (2026-12-19,
origin-verified; public DNS record at Cloudflare still to be added). The
2026-12-19 redesign in this package is built and tested locally — NOT yet
deployed.** The live cwccrm.ca is untouched. Chris does not yet control
cwccrm.ca DNS; cutover follows runbook §11 in
`../production/docs/DEPLOYMENT-RUNBOOK.md`. Deployment record:
`../../hidden_files/staging-verification/DEPLOYMENT-RECORD.md`. Before/after
screenshots: `../../hidden_files/design-transformation/`.

## Pages (clean URLs; .html forms 301 to them)

Home (welcome, computed next service, first visit, sermon channels, life in
the assembly, coming up, prayer form) · Visit (`/visit` — what to expect,
directions, service times) · About & Vision (story, five-fold vision,
three-fold project, 11th Hour Business, ministry character, leadership &
contact anchors) · Assemblies (Toronto primary; Regina/Calgary/Winnipeg
selectable — the whole site follows the chosen assembly) · Services ·
Events (date-led; expired events disappear automatically) · Sermons & Media
(channels + optional featured sermon) · Give (link-out to the verified
CanadaHelps page for Voice of the Last Days Ministry, BN 862939550RR0001 —
no on-site payments) · Contact (message form) · Privacy · quiet "Sign in"
→ The Watchman's Diary (becomes "Open my diary" when the Diary's
`/api/session-check` reports a signed-in worker).

## How it runs

Zero-dependency Node 22 server (`src/server.js` + `src/schedule.js`):
renders pages from `templates/` + `content.json`, serves `public/` assets
(incl. `public/fonts/`), stores contact and prayer messages in SQLite
(`data/website.db`), office inbox at `/admin` (password from
`ADMIN_PASSWORD` env; disabled when unset). SEO: per-page titles/meta/OG,
extensionless canonicals, `sitemap.xml`, `robots.txt`, Church + Event
JSON-LD computed from the same records visitors see (`SITE_URL` env).

## Editing content (CMS-lite) — `content.json`, reloads within 30 s

Services, events and assemblies are **structured records**. One edit
updates the homepage next-service block, Visit page, Services page, footer
and search-engine data together.

- **Service times:** edit a record in `services` — `recurrence`
  (`weekly` + `weekday` 0=Sunday…6=Saturday, or `monthly-nth` +
  `weekday` + `nth`), `time` (24h local), optional `timezone` (defaults to
  the assembly's). The next-service computation handles DST and timezone
  changes automatically.
- **Cancel or move ONE dated service:** add to `service_exceptions`, e.g.
  `{"service_id":"sunday-light","date":"2026-12-20","type":"cancelled","note":"Christmas week — no Sunday service."}`
  or `{"service_id":"charismatic-hour","date":"2026-12-23","type":"changed","time":"19:00","note":"Christmas week gathering."}`.
  Cancellations within 21 days are announced to visitors automatically.
- **Events:** add to `events` with `date` (YYYY-MM-DD) + `time`, or a
  `recurrence` like a service. Past one-off events disappear on their own.
  Charismatic Night appears in event lists automatically from its service
  record — do not duplicate it in `events`.
- **Featured sermon:** set `sermon_feature` to
  `{"title":…,"speaker":…,"date":…,"passage":…,"duration":…,"url":…}` and it
  appears on Home and Sermons; set it back to `null` to hide it.
- **Assemblies:** address, contacts, timezone and `directions_url` live in
  `assemblies`. Toronto is `primary`. Visitors switch assembly on the
  homepage/Visit page; the choice is remembered (cookie) and every detail
  changes together. Calgary/Winnipeg say "Call for current venue" until a
  venue is confirmed — keep that honest.
- **Draft → preview → publish:** copy `content.json` to
  `content.draft.json`, edit the draft, then open any page with
  `?preview=1&token=<PREVIEW_TOKEN>` (env var; preview pages are noindex
  and show a banner). Publish by copying the draft over `content.json`.
  Unpublish = remove the record / set `sermon_feature` to `null`.
- Page prose lives in `templates/*.html` (tokens like `{{services_list}}`
  are filled from the records — don't hand-write service times in prose).

**Forms & privacy:** prayer requests (Home) and contact messages are stored
in the office inbox only — never emailed, never in analytics. Follow-up
happens only when the visitor ticked the permission box; the inbox flags
"No follow-up permission — do not add to follow-up list" otherwise. Prayer
name/contact are optional.

## Verification

`npm test` — 164 checks, all passing: schedule-engine unit tests (weekly +
3rd-Friday recurrence, cancellation and holiday exceptions, timezone
changes, DST, expired-event removal), every page 200 with extensionless
canonicals, .html→clean 301s, JSON-LD matching the computed next service,
assembly-switch coherence, draft preview gating, prayer/contact permission
handling end-to-end into the admin inbox, internal-link crawl,
sitemap/robots, fonts. Browser checks (headless Chromium): keyboard-only
menu flow (focus in, Esc out), ≥44px targets, no overflow at 360px or 200%
text, dark-mode toggle + persistence, system dark preference, reduced
motion. Contrast verified numerically (all text pairings ≥ 4.5:1; brass on
ivory 5.67:1, evergreen 7.47:1, white-on-evergreen 7.93:1).

## Staging on the VPS (after parent confirmation)

1. cPanel → Domains → create `wccrm.skillzversity.com`.
2. Copy this package to `/home/skillzversity/wccrm-website/` (outside docroot
   is fine — the Node service serves it), create `.env`:
   `PORT=8790`, `HOST=127.0.0.1`, `DB_PATH=.../data/website.db`,
   `ADMIN_PASSWORD=<office password>`, `COOKIE_SECURE=1`,
   `SITE_URL=https://wccrm.skillzversity.com`,
   `PREVIEW_TOKEN=<long random string>` (enables draft preview).
   Note: the redesigned server adds `kind` + `follow_up_permission` columns
   to the existing SQLite DB automatically on first start.
3. systemd service `wccrm-website` (same pattern as the Diary runbook §3,
   port 8790) + Apache proxy include for the subdomain (§4 pattern).
4. AutoSSL; Chris reviews live; content corrections go through this package.

## Flagged for Chris/church confirmation (not invented)

- **Welcome copy is draft** (from the design brief): "Come worship with us."
  + the welcome line, and the Visit-page wording — church approval needed.
- Official WCCRM logo file (placeholder emblem in use, recoloured to the
  new palette; one-file swap of `public/emblem.svg`).
- Consented congregation photography (the homepage uses original abstract
  arch artwork, `public/arch.svg`, until photos exist).
- Visit-page specifics deliberately left as "contact us and we'll help":
  parking, public-transit directions, step-free access, children's
  arrangements — confirm and the page can state them as fact.
- Calgary/Winnipeg meeting venues and all non-Toronto service times;
  Regina venue currency (the listed Student Union Board Room at the
  University of Regina needs re-confirming — the Students' Union closed in
  2025). Toronto service durations (records carry `duration_minutes: null`).
- Events beyond the weekly rhythm (the old site's December Retreat);
  sermon archive links beyond socials; a first featured sermon.
- Whether Give should also list e-Transfer/other routes (CanadaHelps only
  for now, per scope); confirm in-person giving wording.
- Old-site content not carried over: the About Us page's longer five-fold
  exposition and "Come and Dine" section, and the /hilltop/ page that the
  church's Instagram/TikTok bios link to.
- Privacy DPO postal suite: the notice lists 2667 Kipling Ave Suite 308;
  CanadaHelps/CRA list the charity at 809-2667 Kipling Ave — confirm which
  suite the DPO mail should use.
- At cwccrm.ca cutover: set SITE_URL to https://www.cwccrm.ca and point
  the Diary sign-in link at its final domain (currently the interim
  diary.skillzversity.com).
