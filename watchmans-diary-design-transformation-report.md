# The Watchman's Diary — Design Transformation Report

**Date:** 2026-12-19 · **Direction:** "The morning watch" (master design document, Prompt 15)
**Properties:** Public website (wccrm.skillzversity.com) · Private Diary (diary.skillzversity.com)
**Status:** Complete — both redesigns deployed and publicly verified 2026-12-19. Live: https://wccrm.skillzversity.com · https://diary.skillzversity.com

---

## 1. The five most important weaknesses (inspection-grounded)

Inspection basis: live properties walked at phone and desktop widths; current CSS/templates/app code read in full (website `public/styles.css`, `templates/index.html`, `content.json`; Diary `public/styles.css`, `public/index.html`, `public/app.js`).

### Weakness 1 — The public first screen fails the five-second test
The homepage opens with a generic navy gradient hero: centered emblem, a visible "Placeholder emblem — official church logo to be supplied" apology line, the tagline as headline, and two pill CTAs ("Join us this Sunday", "Our vision"). A first-time visitor cannot learn where the church meets, when the next service is, or how to get directions without scrolling and hunting. There is no next-service line, no date, no address, no directions action in the first screen. The hero could belong to any church template — remove the emblem and nothing identifies WCCRM.

### Weakness 2 — Repetitive card grids and template typography everywhere
Services, vision points, and assemblies are all rendered as identical bordered cards in 3-column grids; the Diary repeats the same card pattern for queues and lists. Typography is the system sans + Georgia fallback — serviceable but not editorial, with no distinctive hierarchy (headline scale tops out at ~2.6rem, body 16px). The result reads as a competent admin template, not a church with a five-fold vision or a diary with a dated page.

### Weakness 3 — No visitor journey exists
There is no Visit page: nothing explains arrival, welcome, transport, parking, accessibility, or children. The Sermons page is a set of channel links, not a "message to take with you." Events are free-text strings ("Every 3rd Friday · 10:00 PM") — not date-led, never expiring, never computed. Assemblies are listed but not selectable as coherent wholes (schedule + address + contact together). A newcomer has no guided path from landing to attending.

### Weakness 4 — The Diary feels like generic admin software, not a dated ministry diary
The private app uses a navy topbar, card stacks, and utilitarian lists. The missionary home does not lead with today's date and the next due follow-up as an editorial page; the pastor home's queues are card counts rather than a worklist with a brass-rule dated timeline. Loading/empty/error states exist but are plain. Nothing carries the morning-watch identity into the private workspace, so the two properties feel like unrelated products.

### Weakness 5 — Two disconnected entrances; content can't stay truthful
The public site's sign-in is a footer-level link with no session awareness (a signed-in worker still sees "Sign in"), and the Diary offers no clear "Church website" return path. Neither property has a dark theme. On maintainability, services are stored as free-text "when" strings, so one schedule change must be edited in several places and cancellations/holiday exceptions cannot be represented — the site can silently publish a wrong next-service time.

## 2. Content order sketches (new screens)

**Public homepage:** masthead (identity · Visit/About/Sermons/Events/Contact · quiet Sign in) → welcome (headline, invitation, Plan your visit, quiet YouTube link) with brass-rule next-service block + Get directions → arch artwork → Your first visit → A message to take with you → Life in the assembly → Coming up (date-led) → Prayer and contact → footer.
**Visit page:** invitation → next service + directions → what happens on arrival → who welcomes you → full schedule → getting here (transport/parking/accessibility, verified only) → children (verified only) → contact.
**Missionary home:** today's date → next due follow-up → Register newcomer → My follow-ups (dated list) → My registrations → overdue strip.
**Pastor home:** awaiting assignment → overdue → feedback awaiting review → worker drill-down; desktop list + detail, phone detail with restored position.
**Person detail:** name + stage → next action/due → registrar/introducer/worker → permissions → brass-rule timeline (attempts, comments, visits) → actions.

## 3. Design system (summary)

Full guide: `watchmans-diary-design-guide.md`. Implemented exactly per the design document: ivory #FAF8F2, ink #182F38, slate #526364, evergreen #155B51 (white text), brass #835B26, brick #A33D30 errors-only; dark mode on deep-ink surfaces with lighter evergreen, via `prefers-color-scheme` + persisted manual toggle on both properties. Newsreader + Source Sans 3, self-hosted variable woff2 (subset, preloaded, `font-display:swap`); headline 72px desktop / ~40px phone; prose 18px; inputs 16px. Motif: shallow-arch opening visual + fine brass rule marking the next service on the public site; the rule becomes the dated timeline margin in the Diary. Original abstract arch artwork (dawn light, open book, no people) stands in for photography; the placeholder emblem remains a one-file swap. Every text pairing verified numerically ≥ 4.5:1 (WCAG 2.2 AA).

**Two entrances:** public site masthead carries a quiet "Sign in" that becomes "Open my diary" when a Diary session exists — implemented via a new additive `GET /api/session-check` endpoint (boolean only, CORS scoped to the wccrm origin, session cookie `Domain=.skillzversity.com`). The Diary links back via "Church website". Deep links preserved (clean-URL 301s both directions; Diary restores requested destinations after sign-in). One visible effect: Chris signs in once more after this deploy due to the cookie-domain change; account, password, and data untouched.

**Public site:** five-second first screen (identity → invitation → Plan your visit → brass-rule next service with computed date/time/address/Get directions → artwork, verified at 360×800 and 390×844); new Visit page; sermon channels + editor-fillable sermon feature slot (hidden when empty); date-led Coming up with expired events auto-removed; prayer intake with explicit follow-up permission (stored in the office inbox, never in analytics/notifications); assembly switching (Toronto primary; Regina/Calgary/Winnipeg coherent wholes, cookie-persisted); structured service records with exceptions (one record updates hero, Visit, Services, footer, JSON-LD); draft/preview via `content.draft.json` + token; extensionless canonical URLs, per-page meta/OG, Church + Event structured data.

**Diary:** missionary home leads with today's date + next due follow-up, Register newcomer pinned in the phone thumb zone, My registrations vs My follow-ups as distinct dated lists; pastor home leads with Awaiting assignment / Overdue / Feedback awaiting review as count rows opening exact lists, desktop list+detail split, phone detail restoring filters/scroll; person detail with registrar/introducer/worker trio and audience-labelled brass timeline; grouped progressive forms with safeguarding and permission rules preserved; designed loading/empty/error/offline/restricted/validation states; bottom nav Home/People/Tasks/Inbox/Profile, desktop sidebar. Presentation layer only — no functionality, permission, or business-logic changes.

## 4. Before / after evidence

Screenshots (phone 390×844 + desktop 1440×900, light + dark):
- Website before (18): `hidden_files/design-transformation/website-before/`
- Website after (26): `hidden_files/design-transformation/website-after/`
- Diary before (21): `hidden_files/design-transformation/diary-before/`
- Diary after (42): `hidden_files/design-transformation/diary-after/`
- Deployed public verification: `hidden_files/design-transformation/deployed/` (website home/visit, Diary sign-in + error state)
- Deployment record: `hidden_files/design-transformation/DEPLOYMENT-RECORD.md`

## 5. Tested journeys (verified)

- **Website suite: 164/164 passed** (was 78) — schedule computation (weekly + 3rd-Friday recurrence, cancellation exception, holiday time-change, assembly + service timezone changes, DST spring-forward, expired-event removal), clean-URL redirects both ways, JSON-LD matching computed next service, assembly-switch coherence, draft-preview gating, prayer/contact permission end-to-end into the admin inbox. Browser checks: keyboard-only menu, ≥44px targets, no horizontal overflow at 360px or 200% text, dark-toggle persistence, reduced motion. Homepage ≈165 KB total.
- **Diary suites: 84 acceptance + 16 session-check + 50 UI, all passed** (before and after). Session-check: signed-out false, signed-in true, boolean-only payload, CORS grant/denial, preflight, cookie domain, forged token, post-logout. UI suite covers tokens, fonts, computed contrast, CSP hygiene, and the fictional journey: Ruth registers Jordan → missed call → pastor comment → reassign Daniel → Daniel sees next action → Ruth registrar-summary only → anonymous denied. Playwright DOM harness 22/22 (deep-link restore, draft survives aborted save then retry succeeds, theme persists, offline bar, split preview keyboard selection, inline validation, safeguarding note). Width sweep 360/390/768/1024/1440 × 8 routes: 40/40 no overflow.
- **Signed-out visitor journey:** directions, next service, and YouTube messages reachable from the first screen with no account; assembly switching changes all details together.
- **Deployed verification:** all 10 website pages + sitemap/robots 200 publicly; .html → clean-URL 301s; next service correct (Sunday Light Service, Sun Dec 20 · 10:00 AM); contact test message reached /admin then deleted; Diary sign-in shows new design with proper wrong-password state; session-check CORS verified publicly (wccrm origin granted, others not; signed-in=true verified on a throwaway instance); production DB counts unchanged (accounts 1 — Chris; people 0); Skillzversity home + shop 200. Backups and rollback copies taken before deploy (paths in DEPLOYMENT-RECORD.md).

**Untested / partial (labelled honestly):** enlarged-text Diary screens rely on rem-based layout (width sweep passed; not separately screenshot-tested at 200%); signed-in "Open my diary" swap verified via endpoint + CORS + throwaway-instance login rather than Chris's real session; sermon playback depends on the church's YouTube channel (no featured sermon supplied yet).

## 6. Second refinement pass

Critique of first-pass screenshots produced, and retesting confirmed, these fixes:
- Website: channel rows → two-column editorial layout; phone numbers no longer break mid-number; balanced headings; announcement line under Coming up; two 200%-text reflow bugs fixed; arch artwork sun saturation softened.
- Diary: latent `[hidden]` shell bug fixed (shell was visible behind sign-in); phone topbar crowding resolved; duplicate stage badges deduped; hero task de-duplicated from lists; "Follow up with Chinedu" name duplication removed (hero now: name heading + own action line); pinned Register bar clearance measured and fixed (last row fully clear at full scroll); pastor heading → "Good day, {name}" + "Pastoral overview".

## 7. Unresolved issues & official content still needed

Nothing blocks use. Needed from Chris / the church:
1. Official WCCRM logo file (one-file swap) and consented congregation photographs (arch artwork stands in).
2. Approval of draft welcome/Visit copy (headline "Come worship with us." is the design brief's draft).
3. Visit facts: parking, transit, step-free access, children's arrangements (currently honest "contact us and we'll help" invitations).
4. Calgary/Winnipeg venues and all non-Toronto service times; Regina venue currency (Students' Union closed in 2025); Toronto service durations.
5. First featured sermon (title/speaker/date/passage/link) for the sermon slot; events beyond the weekly rhythm.
6. DPO postal suite confirmation (308 vs 809-2667 Kipling); e-Transfer giving routes if desired; /hilltop/ page decision (not migrated).
7. cwccrm.ca domain access for final cutover (interim subdomains live; domain is a config value on both properties).

Verified vs untested is separated in §5. cwccrm.ca untouched; no live communications sent; no spend.
