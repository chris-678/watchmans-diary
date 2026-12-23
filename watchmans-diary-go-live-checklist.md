# The Watchman's Diary — Go-Live Checklist

**For:** Chris (project lead) · **Date:** 2026-12-19 · **Status:** both deliverables
built and test-verified — (1) The Watchman's Diary production package, (2) the
WCCRM Canada official website package with design mockups awaiting Chris's
verdict. Deployment waits on the inputs in §2 and parent confirmation before
anything goes onto the VPS.
**Hosting (decided):** existing Namecheap VPS (WHM/cPanel). Chris does not yet
control `cwccrm.ca` DNS, so the Diary launches at `diary.skillzversity.com`
and the website stages at `wccrm.skillzversity.com` for review; both move to
`cwccrm.ca` by config + DNS when access arrives (runbook §11). **Cost: $0.**

## 1. What is ready

- **Standalone production build** in `files/production/` — zero-dependency Node 22
  app (same workflows, 19-entity data model and permission logic as the verified
  Space): server-side authorization on every endpoint, one-active-assignment
  enforced by the database, append-only feedback, shared vs restricted notes,
  safeguarding, audit log, reports with denominators, scoped CSV export.
- **Security hardening:** scrypt password hashing; hashed, expiring, single-use
  reset codes (max 5 attempts; reset kills all sessions); server-side sessions
  with HttpOnly/SameSite cookies (Secure + HSTS behind HTTPS); CSRF double-submit
  on every mutation; rate limits (login per account+IP, reset, registration,
  global) plus 5-failure account lockout; CSP and security headers; input
  validation; secrets only via environment; restricted notes excluded from
  queries, exports and notification previews (re-verified by tests).
- **First-run bootstrap:** setup screen creates the first assembly + administrator
  (+ optional pastor). No demo/test accounts, no account switcher, no seeded
  people in production.
- **Acceptance re-run: 84/84 checks passed** against the production server with a
  throwaway test database (PRD §5 scenarios: Jordan end-to-end with exact report
  deltas, cross-assembly/non-worker/admin isolation, declined/minor/withdrawal
  restrictions, duplicates, deactivation, reset, rate limits, CSRF, headers,
  traversal, assembly templates/activation). Defects found during re-runs
  (cross-assembly approval authority, route precedence, `any`-channel
  withdrawal precedence) were fixed and retested. A second independent
  phone-UI verification on Dec 19 (real `app.js` submitting real forms:
  API walks 16/16 + 39/39, UI checks 9/9) found and fixed 11 further phone
  defects — Reports rendering, Reports/Admin unreachable on phones, invisible
  handover history, missing feedback form, contrast and tap targets — all
  retested at 84/84. Full evidence in the Sunday Launch Kit verification
  reports.
- **WCCRM Canada branding applied:** navy/gold/cream palette + serif display
  derived from cwccrm.ca's identity; local placeholder emblem (open book +
  flame) — swap `emblem.svg` when the official logo file is supplied. Tagline
  and charity identity (Voice of the Last Days Ministry, BN 862939550RR0001)
  carried into the app; privacy notice aligned with the church's existing
  notice (DPO Godswill Ezeorah, it@cwccrm.ca).
- **Assembly defaults:** bootstrap pre-fills Toronto (190 Milvan Drive, Unit 3,
  Toronto, ON M9L 1Z9, America/Toronto) and creates Regina (America/Regina),
  Calgary (America/Edmonton) and Winnipeg (America/Winnipeg) as inactive
  templates an administrator activates when ready. Service suggestions use the
  church's real gatherings (Sunday Light Service, Charismatic Hour,
  Charismatic Night).
- **Official website package built** (`files/website/`): Home, About & Vision,
  Assemblies, Services, Events, Sermons & Media (@wccrmcanada), Give
  (link-out to the verified CanadaHelps charity page; no on-site payments),
  Contact (form stores messages for office review — verified end-to-end into
  the admin view), Privacy. Content migrated/cleaned from cwccrm.ca (their
  wording, typos fixed). CMS-lite: staff edit `content.json`. **59/59 website
  checks passed** (pages, internal links, SEO basics, sitemap, contact flow;
  count rose from 49 after the Dec 19 phone-verification pass added 10
  regression checks and fixed the phone header, tap targets, contact-table
  overflow, contrast, and admin rendering — see the Sunday Launch Kit).
  **Design mockups ready for Chris's verdict** (`files/website/mockups/`,
  regenerated from the fixed build).
- **Deployment assets:** VPS runbook (subdomain, AutoSSL, Node 22 + systemd,
  Apache reverse proxy, mail sender, backups, rollback, updates, §11 domain
  migration to diary.cwccrm.ca), `.env.example`, backup/restore scripts, API
  contract. The Assistant Space remains the fictional-data demo/preview, untouched.

## 2. What Chris must decide / provide before deploy

1. **Website design verdict:** review `files/website/mockups/` (palette,
   hero, page set, emblem placeholder) — final polish follows your verdict.
2. **First administrator:** name + email (password set at bootstrap).
3. **First pastor account:** name + email (password set at bootstrap) — recommended
   at bootstrap so safeguarding/approvals have an owner from day one.
4. **Safeguarding contact/process:** who receives safeguarding reviews in practice
   (the app routes them to pastors; confirm that matches church practice).
5. **Retention period:** how long newcomer records/attempts are kept, and who may
   correct records (the app audit-logs corrections; the policy wording is yours).
6. **Official WCCRM logo file** (replaces the placeholder emblem in app +
   website) and **current church photos** for the website home/about (2019
   site photos were not carried over).
7. **Reset-email sender:** approve sender identity (proposed
   `diary@skillzversity.com` via the server's own mail). Until approved, mail
   stays in log/sandbox mode — resets work via the server log, no email sent.
   The website contact form likewise stores messages only (no email) until a
   sender is approved; the office reads them in the website admin view
   (office password set at staging).
8. **Policy toggles (defaults shipped):** non-worker delegation on/off per
   assembly; team-leader assignment rights; daily summary time; who grants the
   confidential-records flag (pastor and/or admin — both can today).
9. **Content confirmations (flagged, not invented):** Calgary/Winnipeg meeting
   venues (current site lists contacts only); whether Regina's venue is still
   the University of Regina Ridell Center board room; any events beyond the
   weekly rhythm to list at launch; sermon archive links beyond the
   @wccrmcanada socials.

## 3. What happens at deploy time (runbook order)

1. Fresh server backup/snapshot.
2. Create subdomain in cPanel; AutoSSL certificate issued and verified.
3. Install Node 22 + app under `/home/skillzversity/watchmans-diary/` (outside web
   root), `.env` with production values (mode 600).
4. systemd service enabled; Apache reverse-proxy include added; HTTPS verified.
5. Bootstrap with Chris's §2 inputs; pastor/admin sign in; teams created; workers
   invited (request → approve → role).
6. Nightly backup cron installed; one test restore verified.
7. Mail stays in log mode until §2.8 is approved, then sendmail sender enabled
   and a live reset test sent to an address Chris controls.

## 4. Post-launch verification (before real newcomers are entered)

- [ ] Pastor phone walk: queues, assign, comment, reassign, reports.
- [ ] Missionary phone walk: register (fictional), feedback, handover history.
- [ ] Guardrails spot-check: declined contact blocked; minor → safeguarding;
      cross-assembly search empty; restricted note invisible to missionary.
- [ ] Password reset end-to-end; sign-out; CSV export.
- [ ] Backup file exists from the first nightly run; journal clean.
- [ ] Test records closed/removed (or pre-launch backup restored) so production
      starts clean.

## 5. Rollback

- App: stop service, restore previous package directory, start (schema migrations
  are forward-only; data rollback = pre-update backup).
- Data: `scripts/restore.sh <snapshot>` (preserves current DB, restores,
  health-checks).
- Full removal: proxy includes out, service disabled, subdomain deleted —
  Skillzversity site/mail untouched throughout.

## 6. Domain access (cwccrm.ca) — what's needed

Chris does not currently have access to point `cwccrm.ca` DNS. Interim plan:
Diary at `diary.skillzversity.com`, website staged at
`wccrm.skillzversity.com` for review. Cutover needs **one** of:

- **Registrar/DNS control** of `cwccrm.ca` (login to the registrar or DNS host
  where the zone lives), so the A records below can be created; or
- **The current host's cooperation** — whoever manages the existing WordPress
  hosting/DNS creates the records for us; or
- **A domain transfer** to an account Chris controls (registrar transfer with
  auth code; .ca transfers need the registrant's approval).

**DNS records to request** (point to Chris's VPS; leave MX/SPF/DKIM untouched
unless mail is also moving — confirm first):

| Type | Host | Value | TTL |
|---|---|---|---|
| A | `cwccrm.ca` (@) | VPS IP | 300 during move |
| A | `www` | VPS IP | 300 |
| A | `diary` | VPS IP | 300 |

**Draft request message (DRAFT ONLY — not sent; Chris sends when ready):**

> Subject: DNS access for cwccrm.ca — WCCRM Canada website renewal
>
> Hello [Name],
>
> I am writing on behalf of the Watchman Catholic Charismatic Renewal
> Movement, Canada regarding our domain **cwccrm.ca**. We are renewing the
> church's website and introducing a workers' follow-up system, and we need
> DNS access to point the domain to our server.
>
> Could you please either (a) grant us access to the registrar/DNS account
> managing cwccrm.ca, or (b) create these records for us:
> A records for `@`, `www`, and `diary` pointing to [VPS IP], TTL 300.
> Please leave the existing mail records (MX/SPF/DKIM) unchanged.
>
> If a transfer of the domain to the church's own registrar account is
> preferable, we are happy to receive the transfer authorization code.
>
> Thank you for your support of the ministry over the years. I can be reached
> at [phone/email].
>
> God bless you,
> [Chris's name / title], WCCRM Canada

## 7. Boundaries held

No deployment has been made — nothing is on the VPS yet (staging the website
for review happens only after parent confirmation). The live cwccrm.ca is
unchanged. No real church member data anywhere (tests used fictional records
in throwaway databases). No email sent (log transport only; contact form
stores messages). No spend. Skillzversity production untouched. The demo
Space is unchanged.
