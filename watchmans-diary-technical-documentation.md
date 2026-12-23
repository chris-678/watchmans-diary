# The Watchman's Diary — Technical Documentation (Release 1)

Independent responsive web application for the Watchman Catholic Charismatic Renewal Movement (WCCRM), built per Chris's direction as the product in its own right. Release 1 covers evangelism, newcomer/outreach registration, missionary management and pastoral follow-up (master prompt sections 2–5). Later-stage modules (members/attendance, communications/discipleship, finance) are deliberately out of scope and absent from navigation.

## 1. Architecture

- **Form**: a hosted fullstack web application (Assistant Space) with a mobile-first responsive frontend, server-side backend actions, and its own persistent database. Data persists across restarts and updates; nothing is hosted elsewhere and no real email/SMS/WhatsApp is sent.
- **Trust boundary**: the client is never trusted. Every backend action receives a `session_token`, resolves the account server-side, and re-checks account status, role membership, assembly scope, team scope, assignment state and contact permission at call time. Removing access therefore invalidates stale screens immediately (stale feedback submits return `STALE_ASSIGNMENT`).
- **Errors**: structured codes with plain-language messages — `VALIDATION`, `AUTH_FAILED`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND` (generic; never reveals whether an out-of-scope record exists), `CONFLICT_ACTIVE_ASSIGNMENT`, `STALE_ASSIGNMENT`, `PERMISSION_BLOCKED`, `DUPLICATE_POSSIBLE`.
- **Idempotency**: record-creating actions accept an `idempotency_key`; a repeat returns the original result and creates nothing new (double-tap/retry safe). Notifications and daily summaries dedupe by occurrence key (one reminder per scheduled occurrence).
- **Time**: timestamps stored in UTC; "today / due today / overdue" computed in the assembly timezone (Toronto: America/Toronto). Visit dates are local dates.
- **Passwords**: stored only as salted hashes; password reset uses a hashed 6-digit code with 30-minute expiry and invalidates all sessions. In this development build the reset code is returned in the response and shown in a clearly labelled development box (no email is sent); before any live use this must be replaced with a real delivery channel approved by Chris.

## 2. Data model

People are modelled separately from login accounts; all entities link by stable IDs.

| Entity | Purpose / key fields |
|---|---|
| assemblies | id, name, timezone. Demo: Toronto, North Assembly (test). |
| accounts | id, email (unique, normalized), password hash+salt, display_name, phone, status (pending/active/deactivated), is_test_account. |
| teams | id, assembly_id, name, leader_account_id. |
| role_memberships | account_id, assembly_id, role (missionary/team_leader/pastor/admin/nonworker), team_id, can_assign_within_team, can_view_confidential (separate explicit flag), active. |
| sessions / password_resets | token + expiry; hashed reset code + expiry + used flag. |
| people | assembly_id, full_name, gender, age_band (Below 18 / 18 to 30 / 30 to 45 / 45 to 60 / 60 and above / Unknown), phone/email raw + normalized, preferred method/time, person_kind (first_time_visitor/outreach_contact), first_visit_date, date_met, service_or_event, invitation_source, introduced_by (account id and/or name), registered_by_account_id (from session), registration_note, person_stage (new/in_followup/returning/closed/safeguarding_review), safeguarding_flag, guardian_contact_approved/note, closed_reason. |
| visits | person_id, visit_date, kind (first/return), service_or_event, recorded_by. Return visits append; first_visit_date never changes. |
| contact_permissions | person_id, channel (call/message/visit/email/any), status (granted/declined/withdrawn/unknown), when, how, recorded_by. Latest row per channel wins; no row = unknown = no outreach. |
| assignments | person_id, worker, assigned_by, action_type, instructions, deadline, status (active/completed/closed/reassigned/returned_to_queue/suspended_permission), close_reason. **At most one active assignment per person**, enforced in the assign action. |
| tasks | person_id, assignment_id, worker, next action title, action_type, due_at, status (open/done/cancelled), pastor_review_status. Overdue is derived (open + due passed, assembly timezone). |
| attempts (feedback) | Append-only: person, assignment, task, actual worker (from session), occurred_at, method, outcome (reached/no_answer/requested_another_time/wants_a_visit/attended/wrong_number/declined_further_contact/referred_to_pastor), summary, next_step, next_contact_date, routed_to_pastor, idempotency key. |
| comments | person, task (optional), author, body, audience (shared/restricted). Restricted notes are excluded from ordinary queries, exports, notification previews and logs. |
| notifications | account, type, safe title/preview (no restricted text, no phone numbers, no feedback summaries), person/task refs, dedupe_key, read_at. |
| reminders | task/person/worker, remind_at, unique occurrence_key, status (pending/delivered_inapp/cancelled). Cancelled on reassignment, withdrawal, deactivation. |
| audit_log | actor, action (account approved/deactivated/reactivated, role/confidential changes, assignment created/reassigned/closed, permission changed, safeguarding resolved, export, person corrected, task closed), entity, timestamp; metadata never contains sensitive note text. |
| idempotency_keys / settings | key + stored result; per-account daily-summary preference. |

Separate status fields are kept distinct throughout: person stage, assignment status, contact outcome, and pastor review status never collapse into one another. Completing a task never classifies a person as a convert or member (no such stage exists in Release 1).

## 3. Permission matrix (enforced server-side on reads, writes, search, counts, exports, notifications)

| Capability | Missionary | Team leader | Pastor | Administrator | Authorized non-worker |
|---|---|---|---|---|---|
| Register newcomer/outreach contact | Own assembly | Own assembly | Own assemblies | — | — |
| My registrations list | Own | Own + team (drill-down) | All in assembly | — | — |
| My follow-ups / record feedback | Own open tasks | Own + team monitoring | All | — | Own assigned tasks only |
| Person detail (full: contact details, attempts, shared comments, timeline) | Registered by me (pre-assignment / while assignee) or currently assigned to me | Team scope | All in authorized assemblies | Only with can_view_confidential | Task-scoped minimal (first name, allowed channel, task) |
| Person detail after reassignment away | Registrar summary only (no contact details, feedback, comments) | Team scope | Full | As above | Loses access |
| Assign / reassign / close / reopen | — | Within team if can_assign_within_team | Yes | — | — |
| Pastor review (acknowledge/clarify/schedule) | — | Team feedback review | Yes | — | — |
| Restricted pastoral notes | No | No (unless confidential flag) | Yes | Only with can_view_confidential | No |
| Safeguarding review resolution | No | No | Yes | No | No |
| Approve accounts / assign roles | No | No | Yes | Yes | No |
| Deactivate/reactivate, assemblies, teams, confidential flag | No | No | Confidential flag yes | Yes | No |
| Reports | Own scope | Team scope | Assembly scope | Aggregate only without flag | Denied |
| CSV export | Own scope, no restricted notes | Team scope | Assembly scope; contact columns only for pastor/confidential holders | Aggregate/no contact without flag | Denied |
| Cross-assembly records | Denied everywhere (detail, search, counts, reports, export, notifications) | Denied | Only authorized assemblies | Account management only without flag | Denied |

Additional rules: new accounts start `pending` with no role and cannot self-choose a privileged role; deactivation invalidates sessions and returns open work to the leader queue; contact permission is rechecked at assignment time and feedback time; minors (Below 18) enter safeguarding review with direct outreach disabled until a pastor approves the guardian-contact process and guardian permission + contact details are recorded; duplicate checks use normalized phone/email within assembly scope, never silently merge, and never reveal another record's details to a missionary.

## 4. Report definitions (plain language, shown in the app)

- **Unique first-time visitors** — distinct people whose first visit date falls in the period. Returning visitors are never counted again.
- **Total visits** — all visit records (first and return) with a visit date in the period.
- **Contact attempts** — every recorded attempt in the period, including missed calls. A missed call is an attempt, never a successful contact.
- **People reached** — distinct people with at least one successful contact (reached, requested another time, wants a visit, or attended) in the period.
- **Successful contact rate** — people reached ÷ people attempted (distinct people with ≥1 attempt). The denominator is always shown ("1 of 2 people attempted were reached"); zero eligible records shows "No eligible records in this period".
- **Overdue now** — open tasks whose due time has passed. **Awaiting assignment now** — people with permission granted and no active assignment. **Feedback awaiting review now** — people whose latest feedback awaits pastor review.
- Reports are scoped (pastor: assembly; leader: team; missionary: own; admin without flag: aggregates only; non-worker: denied) and include a per-worker breakdown for pastor/leader.

## 5. Backend actions (all published and testable)

Auth/account: login, logout, register_request, request_password_reset, reset_password, get_session, update_profile, change_password, switch_test_account (dev), list_test_accounts (dev).
Administration: list_pending_accounts, approve_account, deactivate_account, reactivate_account, list_accounts, set_confidential_permission, list_assemblies, create_assembly, list_teams, create_team, list_workers.
People: register_person, record_return_visit, get_person, list_people, list_my_registrations, update_person, set_contact_permission, resolve_safeguarding, list_possible_duplicates.
Assignment/follow-up: list_assignable_workers, assign_followup, reassign_followup, close_followup, reopen_followup, get_task, list_my_tasks, list_tasks, record_feedback, add_comment, pastor_review, pastor_home, missionary_home, worker_drilldown.
Inbox/reports: list_notifications, mark_notification_read, mark_all_read, generate_daily_summary, update_reminder_settings, get_reports, export_people_csv.
Demo lifecycle: seed_demo (idempotent), reset_demo (pastor/admin test accounts; wipes demo people/work back to seed).

## 6. Migrations, seed and rollback

- Schema is created by the app's storage layer on first build; seed_demo is idempotent and populates fictional demo data (2 assemblies, 1 team, 7 test accounts, 9 demo people) on first open.
- Data changes are additive and reversible at the record level (append-only attempts/comments/permissions; assignments end with status + reason rather than deletion). Record corrections go through update_person (leader/pastor, audit-logged by field name).
- Rollback options: (a) restore a previous saved version of the Space (app code) — data remains; (b) reset_demo returns demo data to the seeded state; (c) before any live use, export CSV + take a database copy. There is no production deployment in Release 1; going live requires Chris's explicit approval, replacement of all test accounts/passwords, a real password-reset delivery channel, retention configuration, and WCCRM branding if supplied.

## 7. Configuration (no secrets in client code)

- Demo test accounts (fictional, development only): pastor@demo.wccrm, ruth@demo.wccrm, daniel@demo.wccrm, leader@demo.wccrm, admin@demo.wccrm, north@demo.wccrm, helper@demo.wccrm — password `watchman-demo`. The in-app test-account switcher is labelled development-only and refuses non-test accounts.
- Assembly timezone drives all due-date logic; Toronto demo uses America/Toronto.
- External messaging (SMS/email/WhatsApp) is intentionally absent; reminders and the daily overdue summary are in-app only.
