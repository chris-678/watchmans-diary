# The Watchman's Diary — Release 1 Milestone Report

**For:** Chris (project lead) · **Date:** 2026-12-19 · **Status:** Release 1 built, tested, and ready for your hands-on review. No production deployment has been made; fictional demo data only.

## 1. Path chosen and why

The Watchman's Diary is built as an **independent, responsive, mobile-first web application**, chosen per your direction. It is the product in its own right — production-grade in structure (server-side authorization on every action, persistent database, append-only history, audit log), delivered as a runnable Space you can open on your phone and test immediately as pastor and as missionary. No existing project files were present in the workspace, so nothing working was overwritten; the build is clean and self-contained.

**Open it:** The Watchman's Diary in your Assistant Library/sidebar (Space slug `the-watchman-s-diary`). It opens to a login screen with a clearly labelled **Development only — switch test account** panel. Tap **Pastor Samuel Ade** to test as pastor, or **Ruth Mensah** / **Daniel Osei** to test as missionaries. All test accounts use the password `watchman-demo` if you prefer the sign-in form.

## 2. What exists, what works, what is missing

**Exists and verified working** (Release 1 = master prompt sections 2–5):
- Accounts & access: sign-in, approved registration (new users start pending; a pastor/admin approves and assigns the role — self-chosen privileged roles are ignored), password recovery (development code shown in-app; no email sent), profile editing, password change, sign-out with server-side session invalidation, deactivation that returns open work to the leader queue and kills sessions/tokens.
- Five roles with server-side enforcement: Missionary, Evangelism team leader, Pastor, Administrator (confidential pastoral records require the separate `can_view_confidential` flag), Authorized non-worker (task-scoped minimal view). Two assemblies (Toronto demo + North Assembly test); cross-assembly access is denied in detail views, search, counts, reports, exports and notifications.
- Registration: prominent Register newcomer; first-time visitor vs outreach contact; all PRD fields including exact age bands (Below 18 / 18 to 30 / 30 to 45 / 45 to 60 / 60 and above) with boundary helper text; visit date defaults to assembly-local today; unknown/declined handling; per-channel contact permission with when/how; registered-by from session kept separate from introduced-by and assigned-to; duplicate check on normalized phone/email (shared family numbers allowed, no silent merge, no revealing other records); double-submit protection; Record return visit appends without changing the first visit date; clear states (Awaiting assignment / Awaiting permission / Restricted — safeguarding / Missing contact details / Contact declined).
- Worklists: missionary My registrations vs My follow-ups as separate lists; after reassignment the original registrar keeps a summary only (no contact details, feedback or comments). Pastor home queues — first-time visitors, awaiting assignment, due today, overdue, feedback awaiting review, no next action, safeguarding review — every count opens the exact filtered list; worker drill-down; filters (date, assembly, event, worker, status) + scoped search; person detail shows registered/introduced by, current worker, last conversation, next action, due date and full chronological history on one scroll.
- Assignment & follow-up: assign with worker workload + contact restrictions shown before saving; exactly one active primary assignment per person (concurrent second assign returns a clear conflict naming the current worker); in-app notification to assignee; task view with assigner, due time, allowed channels, previous attempts, comments and prominent Record feedback; append-only feedback with all PRD outcomes (missed call = attempt, never a successful contact); next step + date required or route to pastor; pastor comment/acknowledge/request clarification/schedule another/reassign/close with reason; shared comments vs restricted pastoral notes with audience shown before saving; reassignment transfers the pending next action once, cancels old reminders, removes prior worker access (stale submits rejected), retains timeline; permission withdrawal stops outreach immediately and blocks bypass assignments; overdue derived in assembly timezone; completing a task never classifies anyone as convert/member.
- Records & reports: people separate from accounts; stable IDs across assemblies, teams, memberships, visits, permissions, assignments, tasks, attempts, comments, notifications, audit records; restricted notes excluded from ordinary queries/exports/notification previews; audit log for access/assignment/permission/closure/export events (no sensitive note text); reports with plain-language definitions and denominators; in-app reminders + configurable daily overdue summary (in-app only).
- Phone experience: calm high-contrast design, large touch targets, status by text + badges (not colour alone), bottom nav Home/People/Tasks/Inbox/Profile; desktop sidebar + searchable table + detail panel; empty states, inline validation, failed saves preserve input and never claim success before persistence.

**Missing / deliberately out of Release 1** (master prompt section 6, not started): members/departments/attendance/rosters/check-in; announcements/templates/sermons/classes/mentoring; finance/offerings/donations; real SMS/email/WhatsApp sending (preview/in-app only until you approve); WCCRM branding (simple text title until artwork is supplied); real password-reset email delivery (development code shown in-app for now).

## 3. Implementation summary

Fullstack web app: mobile-first frontend + 51 published backend actions + persistent database (19 tables). Every action resolves the session server-side and re-checks role, assembly, team, assignment and permission state at call time; denied records return a generic not-found response. Idempotency keys make registration/feedback/assignment retry-safe; notifications and daily summaries dedupe per occurrence. Passwords are salted hashes; reset codes are hashed with 30-minute expiry. Timestamps are UTC with due-date logic in the assembly timezone (America/Toronto for the demo).

## 4. Data model, migrations and rollback

Entities: assemblies, accounts, teams, role_memberships, sessions, password_resets, people, visits, contact_permissions, assignments, tasks, attempts, comments, notifications, reminders, audit_log, idempotency_keys, settings. Full schema, permission matrix and report definitions are in the companion technical documentation. Migrations: schema created at build (initial + Release 1 schema); seed is idempotent and populates fictional demo data on first open. Record-level changes are reversible by design (append-only attempts/comments/permissions; assignments end with status + reason; corrections via an audit-logged update path). Rollback: restore a previous saved Space version for code; use the in-app reset (pastor/admin test accounts) to return demo data to seed; before any live use, export CSV and snapshot the database. **No production deployment exists to roll back** — going live needs your explicit approval plus the go-live checklist in section 8.

## 5. Roles and permissions (summary)

| Role | Can do |
|---|---|
| Missionary | Register people; My registrations; work current assignments; record feedback; read permitted history; comment on own tasks. |
| Team leader | Missionary scope + team registrations/tasks, assign within team (when authorized), team overdue + reports, worker drill-down. |
| Pastor | Everything in authorized assemblies: assign/reassign/close/reopen, comment, review feedback, restricted notes, safeguarding decisions, approve accounts/roles, all reports/exports. |
| Administrator | Accounts, roles, assemblies, teams, settings, approvals, deactivation. Confidential pastoral records only with the separate explicit permission flag. |
| Authorized non-worker | Only tasks assigned to them + minimum task information (first name, allowed channel, instructions, due time). No people list, search or reports. |

Full matrix: technical documentation section 3.

## 6. Demo walkthrough (phone-first, ~5 minutes)

1. Open the Space → **Development test accounts** → **Ruth Mensah**. Tap **Register newcomer**. Register "Jordan" (or any fictional name): First-time visitor, age 18 to 30, a phone number, introduced by **Daniel Osei**, permission Call + Message granted, visit date today. Save — Jordan appears in **My registrations**.
2. Switch account (Profile → test switcher) to **Pastor Samuel Ade**. **Awaiting assignment** includes Jordan. Open Jordan → **Assign follow-up** → choose **Ruth Mensah** (note her workload and Jordan's contact restrictions shown) → action Call, deadline Tuesday → Assign.
3. Switch to **Ruth** → Inbox shows the assignment → Tasks → open Jordan's task → **Record feedback**: outcome **No answer**, summary "Called; no answer", next step "Call again", next date Tuesday → Save. (1 attempt, 0 successful contacts.)
4. Switch to **Pastor** → **Feedback awaiting review** → open Jordan → add a **Shared comment** "Try after 6 pm" (note the audience selector) → **Reassign** to **Daniel Osei** with a reason.
5. Switch to **Daniel** → his task shows Ruth's attempt, the pastor's comment and the Tuesday next action. Record feedback **Reached**, then **Record return visit** for Sunday. Switch to **Pastor** → Reports: Jordan contributes 1 first-time visitor, 2 attempts, 1 person reached, 2 visits.
6. Try the guardrails: switch to **Peter North** and search "Jordan" (nothing — other assembly); switch to **Ruth** and open Jordan in My registrations (summary only, no phone/feedback); try assigning **Blessing Nwosu** (declined) or the **Young Visitor** (safeguarding) as pastor — both are blocked with plain reasons.

## 7. Acceptance test results (evidence)

All PRD section 5 scenarios were run against the real backend actions and persistent database on 2026-12-19, plus an independent UI inspection. **Result: every scenario passed.** Highlights (full log with IDs and returned values is retained in the project test record):

- **Jordan end-to-end**: Ruth registered (idempotent repeat created one record) → pastor awaiting-assignment included him once → assign to Ruth (notification received; second assign returned CONFLICT_ACTIVE_ASSIGNMENT) → no_answer feedback (1 attempt, 0 successful, Tuesday next action) → pastor comment "Try after 6 pm" + reassign to Daniel (Daniel saw attempt/comment/Tuesday action; Ruth dropped to registrar-summary with no phone/feedback/comments; Ruth's stale submit rejected STALE_ASSIGNMENT) → Daniel reached Jordan + return visit (first-visit date unchanged) → reports moved exactly +1 first-time visitor, +2 attempts, +1 person reached, +2 visits; rate shown with denominator ("1 of 2 people attempted were reached").
- **Isolation**: Peter North (other assembly) and Hannah (non-worker) were denied/empty on person detail, search, reports, export and notifications with zero leaked details. Admin Mary without the confidential flag could not open Jordan's record; after the pastor granted the flag she could (restricted note visible), and revoking removed access again. Hannah assigned a task saw first-name-only task scope.
- **Restrictions**: declined/unknown-permission/minor assignments all returned PERMISSION_BLOCKED with plain reasons; permission withdrawal suspended the assignment, removed the task and blocked bypass; minor assignment unlocked only after guardian-process approval + guardian permission + contact details, with guardian-only instructions auto-appended; deactivating Daniel returned 2 assignments to the queue and killed his login/token.
- **Integrity**: duplicate shared-phone returned DUPLICATE_POSSIBLE without revealing the existing record, then saved separately on confirm (no merge); missing visit date returned VALIDATION with nothing created; feedback without next step/date returned VALIDATION; wrong-number routed to pastor without counting as contact; daily summary created once per day; due-today/overdue correct across Toronto midnight (23:30 today = due today; 23:30 yesterday = overdue); password reset invalidated old password + sessions; self-chosen "pastor" role at registration was ignored (pending until approved as missionary); every pastor queue count equalled its filtered list length.
- **UI inspection**: login + test switcher, all seven pastor queues, Ruth's separate lists, exact age bands + boundary helper text, single-scroll person detail, assign panel workload/restrictions, comment audience selector, five-item phone nav, desktop sidebar/table/panel, no dummy buttons, 0px mobile overflow, no console errors. Four minor polish defects (small-text contrast, toast overlap, breakpoint alignment, Reports table scroll) were fixed and re-verified.
- **Defects found during testing and fixed**: (1) +1-formatted phone numbers grouped separately in duplicate review → normalization aligned, retest passed; (2) "Feedback awaiting review" badge leaked into registrar-summary → summary badges limited to stage/state, retest passed.

**Honest limits of the evidence**: literal simultaneous-thread assignment races cannot be driven through the action API (sequential conflict behaviour is verified; the one-active rule is enforced inside the assign action); audit-log rows have no read action, so audit entries are verified by action paths rather than direct read-back; reminder firing at a future clock time is verified by creation/cancellation/dedupe, not by time travel; the combined desktop layout was source- and payload-verified (no authenticated 1440px screenshot in the inspection bundle). Nothing untested is presented as tested.

## 8. Remaining limitations and go-live checklist (your decisions)

- Development conveniences that must change before real church use: test-account switcher and shared demo password removed; password reset delivered by a real channel you approve; fictional demo people/accounts replaced with real assemblies, workers and safeguarding contacts; retention/correction policy configured; WCCRM branding supplied if desired.
- External messaging stays off: SMS/email/WhatsApp require your explicit approval, provider choice and spend decision.
- Production deployment (hosting beyond this Space, domain, backups, monitoring) requires your explicit approval — nothing has been deployed or charged.
- Open product choices for you: delegation to non-workers on/off per assembly; team-leader assignment rights; daily summary time; whether the pastor or an admin grants the confidential flag in your church's practice.

## 9. Backlog (master prompt section 6, in order, not started)

1. Members, workers & attendance: promote person to membership without duplicating history; departments, worker profiles, duty rosters, services/events, check-in with duplicate prevention, absence follow-up.
2. Communication & discipleship: targeted announcements, approved templates, event reminders, sermons/resources, training/classes, mentors and progress records — permission- and opt-out-respecting; never a faith score.
3. Finance & wider reporting: separately permissioned offerings/tithes/donations with currency, reconciliation and correction history (test payments only until you approve live), authorized multi-assembly summaries without exposing individual notes.

## 10. Deployment and rollback guide

- **Now**: the Space runs in your Assistant environment; open it from the Library/sidebar on phone or desktop. Data persists in the app's own database. Fictional data only — do not enter real church members' information yet.
- **Reset demo**: pastor/admin test accounts can reset demo people/work back to the seeded state from within the app (development only).
- **Rollback**: restore a previous saved version of the Space for code rollback (data preserved); reset demo for data rollback. Export CSV from Reports before any major change.
- **Production**: not deployed. A production move (hosting, domain, real accounts, messaging providers, backups) will be planned and priced for your explicit approval before anything goes live or costs money.
