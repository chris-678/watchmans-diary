# The Watchman's Diary — Production Verification Report

**Date:** 2026-12-19 · **Package:** `files/production/` (zero-dependency Node 22) ·
**Method:** fresh `npm test`, local production server on a throwaway DB
(`/tmp/wd-verify/walk.db`, PORT 8788, mail in log mode), fictional Toronto data
only, API walk + rendered-DOM phone walk (jsdom executing the real `app.js`
against the real server, submitting real forms). No VPS deployment, no email
sent, Assistant Space demo untouched.

**Verdict: PASS after fixes.** The API and permission logic were sound
throughout. The phone UI, however, had serious wiring defects that Chris's
screenshots would have found first — Reports showed only dashes, handover
history was invisible, the feedback form never appeared, and Reports/Admin
were unreachable on a phone. All were fixed in the production package,
retested, and re-walked. Details below.

## 1. Test suite (fresh runs)

| Run | Result |
|---|---|
| `npm test` before fixes | **84 passed, 0 failed** |
| `npm test` after fixes (×2) | **84 passed, 0 failed** |

Suite: `tests/acceptance.test.js` (PRD §5 scenarios, isolation, restrictions,
duplicates, deactivation, reset, rate limits, CSRF, headers, traversal,
assembly templates).

## 2. Paths walked (evidence)

API walk — **Phase A 16/16, Phase B 39/39** (`walk-A.log`, `walk-B.log`):

- Bootstrap (Toronto + Regina/Calgary/Winnipeg inactive templates), pastor
  login, **all 7 pastor queues at 0**, people empty, reports zero with
  "No eligible records in this period" denominator text.
- Admin created team "Sunday Welcome Team (fictional)"; two missionaries
  requested accounts, were blocked pre-approval, pastor approved them into
  the team, login worked; missionary home empty states.
- Adult newcomer (consent granted) → awaiting-assignment = 1 → assign →
  feedback `no_answer` + next step/date → pastor shared comment → **reassign
  with history + comment visible to the new worker** → reached → return
  visit → reports: 1 first-time visitor, 2 attempts, **"1 of 1 people
  attempted were reached"**, 2 total visits.
- Minor (Below 18) → `restricted_safeguarding`, assignment blocked
  (`PERMISSION_BLOCKED`), safeguarding queue → guardian process approved →
  assignable with "guardian only" instruction auto-appended.
- Declined-contact newcomer → assignment blocked.
- Restricted pastoral note: saved by pastor, **invisible to missionary** in
  person view, task payload, and CSV.
- Cross-assembly worker: search empty, detail `NOT_FOUND`, CSV has no row.
- CSV: pastor export includes contact columns, never restricted notes.
- Password reset in log mode: code only in server log, wrong code rejected,
  correct code works, old sessions killed, new password logs in.
- Sign-out: session gone afterwards.

Rendered phone UI walk (real `app.js` in jsdom, 390px-class DOM, real form
submissions) — **interactive checks 9/9** (`domwalk2.log`):

- Register via the form → lands on the person page; new person appears in
  Awaiting assignment.
- Pastor assigns the declined-contact person via the UI → blocked alert shown.
- Pastor assigns via the UI → success, "Reassign follow-up" now offered.
- Missionary submits feedback via the UI → attempt appears in history.
- Password reset via the UI (log-mode code) → confirmation → login with the
  new password.
- Empty states verified on screen: pastor queues 0×7, "No follow-ups yet",
  "No registrations yet", "Nobody here yet", reports 0s with denominator text.
- Populated screens verified: pastor queues (3 first-time, 1 due today,
  1 overdue), reports 3/3/2/1/100% with "1 of 1 people attempted were
  reached" and named per-worker rows, person history (9 items), minor
  safeguarding screen, declined screen, admin teams, worker drill-down,
  overdue queue, missionary Due-today + Overdue sections, task handover
  screen, inbox (1 unread), profile sign-out.

## 3. Defects found, fixed, retested

All fixes are in the production package; scope unchanged (no §6 features).

| # | Defect (as a phone user would hit it) | Fix | Retest |
|---|---|---|---|
| 1 | **Reports page showed "—" for every metric** and falsely said "No eligible records" even with data; no denominators, no per-worker table. UI read `data.metrics` but the API returns `data.report`. | `app.js`: read `data.report`; definitions + per-worker from the report object; per-worker name from the `worker` key; dropped dead Open/Overdue columns the API never supplies. | Post-fix DOM: 3/3/2/1/100%, denominator line, named rows (Ruth 1/0, Daniel 1/1). |
| 2 | **Reports and Admin unreachable on a phone** for pastors/missionaries (links existed only in the desktop sidebar). A pastor could not approve workers, manage teams, or open reports on their phone. | Added "Oversight" cards (Reports + Admin) to pastor home and "My reports" to missionary home. | DOM checks `hasReportsLink/hasAdminLink: true`; Admin teams screen walked. |
| 3 | **Person page: Next action showed "[object Object]"**, Current worker always "No active worker", Assign offered instead of Reassign, Introduced-by always "Not recorded". UI read fields the API nests differently (`person.assignment`, `person.next_action{task_id,title,due_at}`, `person.current_worker`, `person.introduced_by`). | `app.js` reads the real shapes. | Post-fix: "Meet at entrance Sunday — Sun, Dec 20, 2026", Current worker Daniel, Reassign present, Introduced by Daniel. |
| 4 | **History invisible**: person History showed 0 items (visits/attempts/comments/assignments all hidden) — handover history broken. UI read `data.timeline`/top-level arrays; API nests under `person`, timeline entries use `at`. | `buildTimeline` reads `person.timeline` (`at` field, restricted detection), falls back to `person.visits/attempts/comments`. | Post-fix: 9 history items incl. pastor comment + attempts. |
| 5 | **Task page: no feedback form** ("Feedback cannot be recorded"), heading "Follow-up" with no person name, Previous attempts empty, comments invisible, Assigned-by/Worker "—". UI read `data.*`; API nests under `task` (`task.person`, `task.attempts`, `task.can_record_feedback`) and had no comments/worker fields. | UI reads `task.*`; server `taskView` additively returns `worker_account_id`, `worker_name`, and tier-filtered `comments` (restricted only with confidential access — re-verified no leak). | Post-fix: H1 "Jordan Test", feedback form present and submittable, attempts + shared comment visible, names shown, restricted note absent. |
| 6 | Task cards (Tasks list, homes) showed no person name. | `taskCardHtml` uses `task.person`. | Cards read "Jordan Test (fictional) — Meet at entrance Sunday". |
| 7 | Missionary home Due-today/Overdue sections never appeared (API sends no such arrays); leader-note author blank. | Derive due/overdue from `due_at` in assembly timezone; author from `author`; person name shown. | Daniel home shows Due today; Ruth home shows Overdue section; author "Pastor Samuel". |
| 8 | Worker drill-down always "No open follow-ups", no stats, people links pointed at assignment IDs. | Rebuilt on the real payload (`counts`, `registrations`, `assignments`, `attempts`). | Drill-down shows badges, open follow-up, recent attempts. |
| 9 | Task-scoped (non-worker) person view had no task link/due/instructions. | Derive from `person.next_action` + `person.assignment` + `person.allowed_channels`. | Code path retested by shape; API tier behaviour unchanged (suite). |
| 10 | People-list cards never showed worker/next/due. | Server `personSummary` additively returns `next_action` (title) + `due_at`; UI reads `current_worker`. | Overdue-queue card shows Worker + Next + overdue badge. |
| 11 | Phone CSS: badges `white-space:nowrap` (long "Next: …"/overdue badges could force horizontal overflow); no `overflow-wrap` for long emails/notes; accent button white-on-#9a7420 contrast **4.29:1** (fails WCAG AA 4.5 for text — it is the Safeguarding button); radio/checkbox tap area limited to the 22px box; PWA manifest theme colour `#123c3a` didn't match the navy brand. | Badges wrap with `max-width:100%`; `overflow-wrap:anywhere` on kv/card/timeline text; accent button `#7d5e18` (**6.02:1**, hover 8.05:1); labels flex to ≥44px tap rows; manifest theme `#12263a`, background `#faf7f0`. | CSS re-audited (below); DOM re-walk clean. |

## 4. Phone experience audit

- **Viewport:** `width=device-width, initial-scale=1, viewport-fit=cover` ✓;
  PWA manifest present; theme colour now matches `--brand #12263a`.
- **Mobile nav:** bottom nav Home / People / Tasks / Inbox (unread badge) /
  Profile ✓ (verified in DOM); Register reachable from Home + People;
  Reports/Admin now reachable from Home (defect 2).
- **Tap targets:** buttons ≥44px (`btn-small` 44, `btn-large` 54), inputs
  48px, bottom-nav items ≥44px in a 66px bar, segmented 48px, admin tabs
  44px, queue cards 104px; checkbox/radio rows now ≥44px via full-width
  labels. No interactive element below 44px found.
- **Horizontal overflow risks:** fixed badge nowrap + long-string wrapping
  (defect 11); reports table sits in `.table-scroll` (intentional scroll);
  wordmark/topbar-user ellipsize; queue grid is 2-col fluid. No `100vw`
  widths. (Pixel-level overflow could not be measured — see §5.)
- **Contrast (computed):** body ink 14.9:1, muted 5.5:1, white on navy
  15.4:1, topbar cream 13.8:1, danger 7.6:1, badge/alert pairs 8.7–10:1,
  accent button now 6.0:1. All text pairs ≥4.5:1.
- **Dead/dummy controls:** none — every `act-*` button has a handler; no
  `href="#"`; all queue cards navigate to their lists.
- **Hardcoded stats / placeholder text:** none — counts come from the API
  (zeroes verified empty, deltas verified populated); "placeholder" hits are
  only input hints (e.g. "e.g. Sunday Light Service") and the labelled
  emblem artwork.
- **FlutterFlow mentions:** none anywhere in `public/` or `src/`.
- **Branding:** navy `#12263a` / gold `#c9a227` / cream, serif display,
  tagline "A place where God has placed His name, His word, His spirit and
  His power", WCCRM Canada + charity identity in the privacy notice, emblem
  is a local placeholder (open book + flame) explicitly labelled in
  `emblem.svg`/`index.html` comments for swap when official artwork arrives.

## 5. Screenshots — honest limit

Real browser screenshots were **not possible in this environment**: the
bundled Chrome refuses to start ("platform WebGL domain policy is required for
browser startup") and downloading another browser is blocked by egress
rules. Per the brief's fallback, I saved **rendered HTML snapshots** instead:
the real `app.js` executed in jsdom against the live server, so each file is
the exact DOM a phone browser would render (open any file to inspect; pair
with `served-styles.css` for styling). Pixel layout/overflow was audited
from CSS + DOM structure, not measured from rendered pixels — Chris's first
real-phone look should still confirm spacing, but no content, wiring, or
contrast defect is known to remain.

Files in `diary-screenshots/` (pre-fix `pre-*`, post-fix `post-*`):

- Setup/login: `post-00-setup.html`, `post-01-login.html`
- Empty states: `post-02-pastor-home-zeroes`, `post-03-pastor-reports-empty`,
  `post-04-missionary-home-empty`, `post-05-register-form`, `post-06-people-empty`
- Populated: `post-07-pastor-home`, `post-08-pastor-reports`,
  `post-09-person-detail-pastor`, `post-10-minor-safeguarding`,
  `post-11-declined-person`, `post-12-admin-teams`,
  `post-13-missionary-home`, `post-14-task-detail-handover`,
  `post-15-tasks-list`, `post-16-inbox`, `post-17-profile`,
  `post-18-people-overdue-queue`, `post-19-worker-drilldown`,
  `post-20-ruth-home-overdue`
- Interactive UI: `post-21-ui-register-landed`,
  `post-22-ui-assign-declined-blocked`, `post-23-ui-assign-success`,
  `post-24-ui-feedback-saved`, `post-25-ui-after-reset-login`
- Served assets: `served-index.html`, `served-styles.css`, `served-app.js`
- Pre-fix counterparts `pre-01…pre-18` retained as defect evidence.

Evidence logs beside this report: `walk-A.log`, `walk-B.log`,
`dom-pre-*.json`, `dom-post-*.json`, `domwalk2.log`.

## 6. Remaining honest limits

- No pixel screenshots (above); first real-phone pass at deploy time remains
  in the go-live checklist §4 and should still happen.
- CSV download was verified at the API (content, scope, no restricted notes)
  and the UI button code-reviewed; the browser blob-download itself can't
  run in jsdom.
- Reset email remains log-mode by design until Chris approves the sender
  (checklist §2.7); the UI flow is proven end-to-end in log mode.
- Task-scoped non-worker screen was fixed by shape and covered by API tests,
  but not separately DOM-walked with a non-worker login.
- Report date-range defaults (last 30 days) mean older records need the
  From date widened — by design, definitions shown on screen.

## 7. Files changed

- `public/app.js` — reports/person/task/home/drilldown wiring (defects 1–10)
- `src/routes.js` — additive `taskView` fields + `personSummary`
  `next_action`/`due_at` (no behaviour change to permissions)
- `public/styles.css` — badge wrap, overflow-wrap, accent contrast, tap rows
- `public/manifest.webmanifest` — brand colours

`npm test` after all changes: **84 passed, 0 failed.** Throwaway DB and test
accounts lived only in `/tmp` and were discarded with the server stopped.
