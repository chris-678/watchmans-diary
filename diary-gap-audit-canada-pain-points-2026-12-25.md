# Watchman's Diary — Gap Audit vs Canadian Church Pain Points

**Date:** 2026-12-25 · **For:** Chris · **Question:** "What are their pain points that are possibly lacking in the watchman's diary?"

**Sources:** (1) Deep study of churches in Canada, 2026-12-25 (§§3–5, 7); (2) Diary as built — Release 1 milestone report + technical documentation (2026-12-19), unified-app records. Live product: wccrm.skillzversity.com (website `/`, Diary `/app`, office `/admin`), 1 admin account, 0 people records, fictional data only to date.

**Headline:** The Diary already covers the study's #1 wedge — newcomer follow-up with named owners, timers and pastor visibility — better than the generic incumbents. What is lacking is everything around that wedge: the channel members actually answer on (WhatsApp), the system of record underneath (members, departments, attendance, rotas), and the money layer Canadian churches pay for (e-Transfer giving, CRA receipts, pledges). Most of that is already in the PRD's later stages; the Canada-specific parts (WhatsApp-first, e-Transfer reconciliation, CRA receipting/T3010, CASL/Law 25, French, CAD pricing) are **not in the plan at all** and are exactly where the study says the opportunity is.

## Gap table

Rating = state in the Diary **today** (Release 1 + unified website). "In PRD?" = master prompt §6 later stages: **S1** members/workers/attendance · **S2** communication/discipleship · **S3** finance/reporting.

| # | Canadian-church pain point (study) | Rating | Evidence (one line) | In PRD? |
|---|---|---|---|---|
| 1 | Newcomer/visitor follow-up falling through paper cards and chats; same-week personal contact expected | **Covered** | Core of Release 1: registration, one active assignment, worklists, overdue queues, append-only feedback, pastor review — acceptance-tested end to end | Built (R1) |
| 2 | WhatsApp-first communication (groups, broadcasts, voice notes); members don't read email | **Missing** | Reminders/notifications are in-app only; no WhatsApp sending, templates, deep links or opt-in records — external messaging deliberately off pending approval | Partially — S2 has announcements/templates, but no WhatsApp-first design |
| 3 | Pastoral-care caseload (bereavement, hospital, immigration stress, welfare) tracked in heads and chats | **Partially covered** | Restricted pastoral notes, prayer intake with permission, tasks/handover exist; no care-case types, welfare tracking or visit scheduling | Not explicit |
| 4 | Department/worker coordination (choir, ushering, media, children, prayer, follow-up) and rotas across many weekly services | **Missing** | Only evangelism teams/roles exist; no departments, worker profiles or duty rosters | Yes — S1 |
| 5 | Multiple weekly services + all-night vigils + daily prayer rhythm | **Partially covered** | Website models structured services (Sun/Wed/3rd-Fri vigil) with dated exceptions and next-service block; Diary has no per-service attendance or rota | Partially — S1 services/events |
| 6 | Attendance, check-in, absence follow-up | **Missing** | Return visits are recorded per newcomer; no service attendance, check-in or absence alerts | Yes — S1 |
| 7 | One member record: households/families, titles (Pastor/Deacon/Elder/Worker/HOD), first-timer → second-timer → member → worker stages | **Partially covered** | People records with age bands, duplicate check, stable IDs; but person kinds stop at visitor/outreach — no membership, household or title model | Partially — S1 membership; households/titles not explicit |
| 8 | Giving by Interac e-Transfer (Autodeposit), cash/envelopes, PAD, card — reconciled in one place | **Partially covered** | Give page links out to CanadaHelps only; no e-Transfer recording, envelope entry or reconciliation | Partially — S3 finance; e-Transfer-native flow not explicit |
| 9 | CRA-compliant donation receipts, fund splits (tithe/offering/building), pledges, year-end receipting, T3010 anxiety | **Missing** | No finance module at all; the January receipting moment the study calls the conversion event is unserved | Partially — S3 offerings/tithes; CRA receipts/pledges/T3010 not explicit |
| 10 | Announcements that don't get buried; CASL consent + unsubscribe for email/SMS | **Partially covered** | Per-channel contact permission with when/how is recorded at registration; no sending, templates, or unsubscribe handling | Yes — S2 (permission/opt-out respecting) |
| 11 | Records fragmented across tithe book, directory, cell sheets, baptism register; onboarding from notebooks/Excel/WhatsApp | **Partially covered** | Single database, duplicate warning (no silent merge), scoped CSV export; no import tool, no merge tool, no white-glove migration path | Not explicit |
| 12 | Key-person risk — one volunteer's laptop/phone is the database | **Covered** (product) / open (operations) | Central DB, server-side roles, audit log, nightly backups; but production still has one admin (Chris), pastor account and safeguarding owner not yet set | Built (R1); ops pending pastor |
| 13 | Privacy: pastoral notes, prayer lists, children's data; PIPEDA / Quebec Law 25; retention and breach process | **Partially covered** | Strong role/assembly isolation, confidential flag, restricted notes excluded from exports, minor safeguarding flow; no retention configuration, privacy-officer/breach process, or Law 25 posture | Not explicit |
| 14 | Children's ministry: check-in/out, background-check tracking | **Missing** | Minors trigger safeguarding review for follow-up only; no children check-in or volunteer screening records | Partially — S1 check-in; background checks not explicit |
| 15 | Branch/parish → zone → HQ reporting (RCCG/Winners-style networks) | **Partially covered** | Multi-assembly model with hard isolation and stable IDs; no HQ aggregate dashboard or zone hierarchy | Partially — S3 multi-assembly summaries |
| 16 | A maintained official website and discoverability (Google, visit info) | **Covered** | Unified site live: visit/services/events/give/contact/prayer, next-service computation, official logo, both themes, phone-first | Built (unified app) |
| 17 | Livestream expectation; sermon archive | **Partially covered** | Sermons page links to YouTube channel; featured-sermon slot exists but is empty; no archive management or livestream integration | Yes — S2 sermons/resources |
| 18 | Discipleship: classes, mentoring, house fellowships/cells, second-generation/youth language transition | **Missing** | No classes, mentors, cells or youth/language tracking (age bands only) | Partially — S2 classes/mentoring; cells/youth not explicit |
| 19 | Generalist/bi-vocational pastor admin burden (board, building, calendar) | **Partially covered** | Queues, reminders, daily summary and denominator-honest reports cut follow-up admin; no calendar, board documents or facility management | Not explicit |
| 20 | Renting schools/halls/industrial units; venue and time changes constrained by landlord | **Partially covered** | Assemblies + structured services with exceptions handle address/time changes; no venue booking or rental management | Not explicit |
| 21 | Governance roles: board, treasurer, department heads, overseas HQ line | **Partially covered** | Pastor/admin/team-leader/missionary/non-worker roles enforced server-side; no board/treasurer/finance-specific roles | Partially — S3 separately permissioned finance |
| 22 | Affordability: CAD pricing, free tier vs Planning Center People / Tithe.ly free anchors; no USD + FX | **Missing** (commercial layer) | Single-church deployment on Chris's VPS; no multi-tenant product, pricing, billing or self-serve onboarding exists | Not in PRD (productization, not a feature) |
| 23 | French UI + Quebec requirements (Charter/Bill 96, Law 25) | **Missing** | English only | Not in PRD |
| 24 | Accessibility (AODA/WCAG) | **Covered** | WCAG 2.2 AA contrast verified in both themes across widths; status by text + badges, not colour alone | Built |
| 25 | Thanksgiving/testimony and welfare-case workflows (diaspora pattern) | **Missing** | Prayer intake exists; no testimony/thanksgiving or welfare workflow | Not explicit |

**Count:** 4 Covered · 12 Partially covered · 9 Missing. Of the 21 gaps, 8 are already in PRD stages S1–S3, 6 are only partially implied by them, and 7 (WhatsApp-first design, CRA/T3010 specifics, import/onboarding, privacy-retention posture, CAD commercial layer, French, testimony/welfare) are not in the plan at all.

## Ranking the gaps

Scored for small + diaspora Pentecostal/Charismatic churches in Canada. Pain = intensity/frequency; Effort = build size (S/M/L); Revenue = would a church plausibly pay for this (study §5: CAD $40–120/mo pool, conversion at receipting/T3010 and new-plant moments).

| Rank | Gap | Pain | Effort | Revenue relevance |
|---|---|---|---|---|
| 1 | WhatsApp-first follow-up layer (#2, #10) | **High** — weekly, pastor-visible; follow-up fails if the channel is wrong | **S–M** if started as approved templates + tap-to-WhatsApp deep links + outcome logging; L for full WhatsApp Business API | **High** — completes the wedge already built; the study's #2 implication |
| 2 | Members, departments, attendance, rotas (#4, #6, #7) | **High** — the system of record every department head feels weekly | **L** — PRD S1, the biggest single stage | **High** — table stakes vs Breeze/Planning Center; without it the Diary is a follow-up tool, not a church system |
| 3 | Giving + CRA receipts + pledges (#8, #9) | **High** — acute every January and building-fund season; treasurer pain | **M–L** — recording/reconciliation/receipts are buildable; live payments add compliance | **Highest** — study: the conversion event; also the only gap with a payments-margin upside |
| 4 | Import/onboarding from Excel/notebooks/WhatsApp (#11) | Medium-high — the adoption blocker, felt once but decisively | **M** — CSV import + duplicate review reusing existing checks | Medium-high — doesn't sell alone, but nothing else gets adopted without it |
| 5 | Pastoral-care cases + welfare/testimony (#3, #25) | Medium-high — core diaspora ministry load | **S–M** — extends existing tasks/restricted notes | Medium — differentiation/cultural fit, rarely the buying trigger |
| 6 | HQ/branch aggregate reporting (#15) | Medium — low for one assembly, decisive for networks | **M** — builds on assembly isolation + S3 summaries | **High per deal** — one 44-branch network beats 44 cold sales (study implication 5) |
| 7 | Children check-in + background checks (#14) | Medium-high — safeguarding anxiety, insurance-driven | **M** | Medium — often the feature that forces a Planning Center purchase |
| 8 | Discipleship/cells/youth (#18) | Medium — strategic anxiety, slower burn | **M–L** (S2) | Medium-low near-term |
| 9 | Privacy/retention/Law 25 posture (#13) | Medium — fear-based, episodic | **S–M** — policy/config/process more than code | Medium — trust feature; table stakes for Quebec/HQ deals |
| 10 | Sermon archive/livestream (#17) | Medium — expected, but YouTube already covers it free | **S** | Low — don't compete with free |
| 11 | French/Quebec (#23) | Low for GTA beachhead; high for Montreal/francophone networks | **M** — full UI + receipts + support | Medium — expansion unlock, not beachhead |
| 12 | CAD pricing/free tier/multi-tenant (#22) | N/A as pain; existential as business | **L** — productization, billing, tenant isolation proof | **Existential** if sold beyond WCCRM; irrelevant if it stays one church's system |

## Recommended next-build order (top 3)

**1. WhatsApp-first follow-up layer — finish the wedge.**
The Diary's strongest asset (follow-up workflow) currently ends at the app boundary: reminders are in-app, and the actual contact happens wherever the worker's phone already is. The study is blunt: WhatsApp-first or be ignored. Start zero-spend: pastor-approved message templates, tap-to-open WhatsApp from the task (deep link with prefilled text), consent/opt-in recorded per person (already modelled), and one-tap outcome logging back into the existing feedback flow. Full WhatsApp Business API sending stays behind Chris's explicit approval + spend decision, per standing constraints. Small build, immediate weekly value, and it makes Release 1 demonstrably better in the pastor's hands.

**2. Members, workers, attendance, rotas (PRD S1) — become the system of record.**
This is the largest build and the one that turns a follow-up tool into a church management application: promote newcomer → member without duplicating history, households and titles, departments with heads, duty rosters across Sunday/midweek/vigil, service attendance with absence follow-up feeding the existing queues. It is already the PRD's next stage; the study confirms the order. Bundle the CSV import + duplicate-review path (#11) into this stage — adoption dies without it.

**3. Giving, e-Transfer reconciliation and CRA receipts (PRD S3, Canada-specified) — the revenue layer.**
Highest willingness-to-pay in the study, and the January receipting moment is the conversion event — but sequence it third, honestly: it carries the most compliance weight (receipt rules, fund/pledge accounting, treasurer permissions), it needs real finance data Chris has not approved entering, and building it before the pastor has adopted the follow-up core risks a finance system for a church that hasn't yet said yes. Specify it Canada-first when built: e-Transfer/cash/envelope recording and reconciliation, fund splits, pledges, CRA-format receipts, T3010-ready summaries — not a card-giving clone of Tithe.ly. CanadaHelps link remains the interim rail.

**Sequencing caveat (constraints):** Pastor walkthrough verdict is still pending, Chris's first sign-in/password change and the pastor/safeguarding-owner setup are unrecorded, and standing rules bar real member data, live communications, spend and production changes without Chris's explicit approval. So the honest immediate step is not code — it is adoption: pastor verdict → accounts/safeguarding/retention decisions → real (approved) newcomer registration. Build #1 can be prepared against fictional data in the meantime; #2 and #3 should be scoped and priced for Chris's approval before starting. Nothing in this audit authorizes building any of it.

**Not recommended next:** sermon/livestream features (free incumbents win), French (expansion, not beachhead), and multi-tenant commercialization (#22) until one church — WCCRM — is live on real data and a second church wants in; the study's TAM (3,000–8,000 paying churches; 800–2,000 diaspora-first) rewards depth in the niche before breadth.
