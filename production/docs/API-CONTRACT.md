# The Watchman's Diary — Production API Contract

Standalone production build. Mirrors the verified Assistant Space (`the-watchman-s-diary`)
workflows, data model and permission logic. This contract is the single source of truth
for the backend (`src/`), the frontend (`public/`) and the acceptance tests (`tests/`).

## Transport & security model

- JSON API under `/api/`. All mutations are `POST` with JSON bodies.
- **Sessions:** server-side sessions in the database. The browser holds only an opaque
  token in an `HttpOnly; SameSite=Lax` cookie named `wd_session` (`Secure` when
  `COOKIE_SECURE=1`, which is required in production behind HTTPS). Session tokens are
  stored hashed (SHA-256) server-side; raw tokens never touch the database.
- **CSRF:** every mutating request must carry header `x-wd-csrf` matching the
  `wd_csrf` cookie (double-submit). The CSRF cookie is readable by JS by design; the
  session cookie is not. Login/register/reset endpoints also require the CSRF header
  (the server sets `wd_csrf` on any response that lacks it).
- **Errors:** `{ "ok": false, "code": "...", "message": "..." }` with codes:
  `VALIDATION`, `AUTH_FAILED`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND` (generic —
  never reveals whether an out-of-scope record exists), `CONFLICT_ACTIVE_ASSIGNMENT`,
  `STALE_ASSIGNMENT`, `PERMISSION_BLOCKED`, `DUPLICATE_POSSIBLE`, `RATE_LIMITED`,
  `SETUP_REQUIRED`. Success: `{ "ok": true, ... }`.
- **Rate limits:** login 10/min/IP + 5 failures/15min/account (lockout 15min);
  password-reset requests 5/hour/account+IP; register_request 10/hour/IP; global
  300 req/min/IP. `RATE_LIMITED` → HTTP 429.
- **Passwords:** scrypt (N=16384, r=8, p=1, 64-byte key, per-user salt), stored as
  `scrypt$N$r$p$salt$hash`. Minimum 10 characters. Reset codes: 6 digits, stored
  scrypt-hashed, 30-minute expiry, max 5 attempts, single use; a successful reset
  invalidates all sessions for the account.
- **Headers:** CSP `default-src 'self'` (no inline scripts — frontend JS/CSS are
  separate files), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `X-Frame-Options: DENY`, `Strict-Transport-Security` when `COOKIE_SECURE=1`.
- **Idempotency:** record-creating endpoints accept `idempotency_key`; a repeat with
  the same key + account returns the original result and creates nothing new.
- **Time:** timestamps UTC ISO-8601. "Today / due today / overdue" computed in the
  assembly timezone (IANA name stored per assembly). Visit dates are local dates
  (`YYYY-MM-DD`).
- **Authorization:** every endpoint resolves the session, then re-checks account
  status, role membership, assembly scope, team scope, assignment state and contact
  permission at call time. Denied records return `NOT_FOUND`.

## First-run bootstrap

When no accounts exist, `GET /api/setup/status` → `{ "needs_setup": true }` and the
frontend shows the setup screen. `POST /api/setup/bootstrap` accepts
`{ assembly_name, timezone, admin_name, admin_email, admin_password, pastor_name,
pastor_email, pastor_password }` (pastor optional but recommended) and creates the
first assembly, an administrator account (with `can_view_confidential = 0` — the
pastor grants it later if church practice requires), and optionally a pastor account.
Bootstrap is refused once any account exists (`FORBIDDEN`). There are **no** demo/test
accounts, no account switcher, and no seeded people in production.

## Endpoints (mirroring the Space's 47 production actions)

Auth/account:
- `POST /api/auth/login` `{email,password}` → sets cookies; returns `{account, memberships}`
- `POST /api/auth/logout`
- `POST /api/auth/register_request` `{email,password,display_name,phone?,assembly_id?}` → pending account (requested role is ignored)
- `POST /api/auth/request_password_reset` `{email}` → always `{ok:true}` (no account enumeration); code delivered via mail transport (log mode by default)
- `POST /api/auth/reset_password` `{email,code,new_password}`
- `GET /api/auth/session` → `{account, memberships, assemblies, permissions}` or 401
- `POST /api/auth/update_profile` `{display_name,phone}`
- `POST /api/auth/change_password` `{current_password,new_password}`

Administration (pastor/admin as per matrix):
- `GET /api/admin/pending_accounts`
- `POST /api/admin/approve_account` `{account_id, assembly_id, role, team_id?, can_assign_within_team?}`
- `POST /api/admin/deactivate_account` `{account_id}` → sessions killed, open work returned to queue
- `POST /api/admin/reactivate_account` `{account_id}`
- `GET /api/admin/accounts`
- `POST /api/admin/set_confidential_permission` `{account_id, assembly_id, granted}`
- `GET /api/assemblies` · `POST /api/admin/assemblies` `{name, timezone}` (admin)
- `GET /api/teams?assembly_id=` · `POST /api/admin/teams` `{assembly_id,name,leader_account_id?}`
- `GET /api/workers` → active workers in caller's assemblies (names/roles only)

People:
- `POST /api/people/register` — body: `{assembly_id, person_kind: "first_time_visitor"|"outreach_contact",
  full_name, gender?, age_band, phone?, email?, preferred_method?, preferred_time?,
  visit_date? (required for first_time_visitor; defaults assembly-local today),
  date_met? (outreach), service_or_event?, invitation_source?,
  introduced_by_account_id? | introduced_by_name?, registration_note?,
  permissions: [{channel, status, how?}], confirm_duplicate?: bool, idempotency_key?}`
  → `{person}` or `DUPLICATE_POSSIBLE` (no details of the existing record) unless
  `confirm_duplicate: true`. Age bands exactly: `Below 18`, `18 to 30`, `30 to 45`,
  `45 to 60`, `60 and above`, `Unknown`. `Below 18` → safeguarding review, direct
  outreach disabled.
- `POST /api/people/:id/return_visit` `{visit_date, service_or_event?}` — appends; first visit date never changes; an outreach contact's first attendance sets first_visit_date.
- `GET /api/people/:id` → detail at caller's visibility tier: `full` (contact details,
  attempts, shared comments, timeline; restricted notes only for pastor/confidential),
  `registrar_summary` (stage/state only — no contact details, feedback or comments),
  `task_scoped` (first name + task minimum), else `NOT_FOUND`.
- `GET /api/people?queue=&search=&assembly_id=&worker_id=&status=&from=&to=&event=` —
  scoped list. Queues: `first_time`, `awaiting_assignment`, `due_today`, `overdue`,
  `feedback_review`, `no_next_action`, `safeguarding`, `all`.
- `GET /api/people/mine/registrations` — caller's registrations (summary tier after reassignment away).
- `POST /api/people/:id/update` `{fields...}` leader/pastor; audit-logged by field name only.
- `POST /api/people/:id/permission` `{channel, status, how?}` — withdrawal cancels reminders, suspends assignment, blocks bypass.
- `POST /api/people/:id/safeguarding` `{decision: "approve_guardian_process"|"keep_restricted", guardian_note?, guardian_permission?, guardian_contact?}` pastor only. Assignment of a minor requires approved guardian process + guardian permission granted + guardian contact details; instructions auto-append guardian-only wording.
- `GET /api/people/duplicates?assembly_id=` leader/pastor review list (never auto-merged).

Assignment & follow-up:
- `GET /api/people/:id/assignable_workers` → eligible active workers + workload + person's contact restrictions.
- `POST /api/people/:id/assign` `{worker_account_id, action_type: "call"|"message"|"visit"|"other", deadline (ISO), instructions}` → one active assignment enforced; second concurrent assign → `CONFLICT_ACTIVE_ASSIGNMENT` naming current worker. Permission rechecked at assign time (`PERMISSION_BLOCKED` with plain reason for declined/unknown/minor-restricted/missing contact).
- `POST /api/people/:id/reassign` `{worker_account_id, reason, deadline?}` → transfers pending next action once, cancels old reminders, prior worker loses write access (stale submits → `STALE_ASSIGNMENT`), timeline retained.
- `POST /api/people/:id/close` `{reason}` · `POST /api/people/:id/reopen`
- `GET /api/tasks/:id` → task + allowed channels + previous attempts + comments + feedback availability.
- `GET /api/tasks/mine` · `GET /api/tasks?scope=mine|team|all`
- `POST /api/tasks/:id/feedback` `{outcome, summary, next_step?, next_contact_date?, method, occurred_at?, idempotency_key?}` —
  outcomes: `reached`, `no_answer`, `requested_another_time`, `wants_a_visit`,
  `attended`, `wrong_number`, `declined_further_contact`, `referred_to_pastor`.
  Append-only. Missed call = attempt, never successful contact. If further contact is
  appropriate, `next_step` + `next_contact_date` required, else routed to pastor.
  `wrong_number` and `declined_further_contact` route to pastor; declined also records
  permission withdrawal. Permission rechecked at feedback time.
- `POST /api/people/:id/comments` `{body, audience: "shared"|"restricted", task_id?}` — restricted requires pastor/confidential; audience enforced server-side.
- `POST /api/tasks/:id/review` `{action: "acknowledge"|"request_clarification"|"schedule_another", note?, next_step?, next_contact_date?}` pastor/leader review.
- `GET /api/home/pastor` → queues with counts (each count equals its filtered list length).
- `GET /api/home/missionary` → my registrations, my follow-ups, due work, recent leader comments.
- `GET /api/workers/:id/drilldown` pastor/leader in scope.

Inbox & reports:
- `GET /api/notifications` · `POST /api/notifications/:id/read` · `POST /api/notifications/read_all`
  — notification previews never contain restricted text, phone numbers or feedback summaries.
- `POST /api/notifications/daily_summary` — once per assembly-local day per account.
- `POST /api/notifications/reminder_settings` `{daily_summary_enabled, daily_summary_time?}`
- `GET /api/reports?from=&to=&assembly_id=` → definitions + metrics with denominators,
  scoped (pastor assembly / leader team / missionary own / admin aggregates-only
  without confidential flag / non-worker denied).
- `GET /api/reports/export.csv?...` → scoped CSV; contact columns only for
  pastor/confidential holders; restricted notes never; export audit-logged.

## Data model

Same 19-entity model as the Space (see technical documentation §2):
assemblies, accounts, teams, role_memberships, sessions, password_resets, people,
visits, contact_permissions, assignments, tasks, attempts, comments, notifications,
reminders, audit_log, idempotency_keys, settings, plus `schema_migrations`.
People are separate from accounts. Separate status fields: person stage, assignment
status, contact outcome, pastor review status. Completing a task never classifies a
person as convert/member.

## Mail transport

Password-reset codes are delivered through a configurable transport:
- `MAIL_TRANSPORT=log` (default): code written to server log only — safe default until
  Chris approves a sender. Reset still works for an admin who can read the log.
- `MAIL_TRANSPORT=sendmail`: pipes to `/usr/sbin/sendmail` (cPanel default).
- `MAIL_TRANSPORT=smtp`: `SMTP_HOST/PORT/USER/PASS/FROM` env vars.
No other email is ever sent by the app in Release 1.
