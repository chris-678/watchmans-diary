# WhatsApp-First Follow-Up Layer — Build Report

**Date:** 2026-12-25 · **Approved by Chris:** "Prepare the WhatsApp-first layer on fictional data."
**Status:** Prepared and proven on fictional data only. **Nothing is live.** Production
(wccrm.skillzversity.com) was not touched; no message was sent to anyone; no spend.

## Where it lives

- Prepared app (full copy of the unified app + this layer): `whatsapp-layer-prepared/app/`
- Prepared patch against the production package (`files/unified-app/`):
  `whatsapp-layer-prepared/whatsapp-layer.patch` — verified to apply cleanly and
  reproduce the prepared app byte-for-byte.
- Fictional demo database: `whatsapp-layer-prepared/demo.db` (seeded cast below)
- Screenshots: `whatsapp-layer-prepared/screenshots/` (21 images, 390/1440, light/dark)

Run the demo locally:

```sh
cd whatsapp-layer-prepared/app
node scripts/seed-demo.js ../demo.db        # fictional cast, 555-01xx numbers
PORT=8790 HOST=127.0.0.1 DB_PATH=../demo.db node src/server.js
# sign in at http://127.0.0.1:8790/app — ruth@demo.local / REDACTED
# pastor@demo.local, daniel@demo.local, grace@demo.local, hannah@demo.local,
# mary@demo.local (admin), peter@demo.local (Regina) — same demo password
```

Seeded cast: Pastor Samuel Ade, Mary Admin, Ruth Mensah, Daniel Osei,
Grace Bello (team leader), Peter North (Regina assembly), Helper Hannah
(nonworker), and fictional newcomers in every consent state: same-day welcome
due, overdue no-reply, birthday today, call-only consent, opted out, no
mobile, no consent recorded, and a minor in safeguarding review.

## What was built

Zero-spend design throughout: **the Diary never sends a message.** It prepares
a pastor-approved template, builds a `wa.me` deep link, and the worker
reviews, edits if they wish, and sends from their own WhatsApp.

1. **Template library (10 moments)** — first welcome (same day), thank you for
   visiting, midweek check-in, service invitation, Charismatic Hour/Night
   invitation, prayer follow-up, missed you, handover introduction, birthday,
   anniversary. Warm plain church voice; variables `{first_name}`,
   `{full_name}`, `{assembly}`, `{church_name}`, `{sender_name}`,
   `{sender_role}`, `{sunday_service}`, `{midweek_service}`, `{vigil_service}`,
   `{address}`. Service defaults use the Toronto rhythm (Sunday Light Service
   10:00 AM, Charismatic Hour Wed 6:30 PM, Charismatic Night third Friday
   10:00 PM). Pastor/admin editable in-app (**Message templates**); every edit
   is a new version, old wording retained. Defaults seed per assembly on
   first use; edits are never overwritten.
2. **Tap-to-WhatsApp** — from the person record, the task, and the cadence
   list: one tap opens the composer (template picker with a suggested
   template, rendered preview), then **Open WhatsApp** opens
   `https://wa.me/<number>?text=…` pre-filled. Canadian numbers normalize
   (+1 (416)…, 416-…, 1-416-… all work; international + numbers kept).
3. **Consent guardrails** — WhatsApp is the "message" channel. A prompt is
   offered only when the latest message/any permission is **granted**, a
   usable mobile exists, follow-up is open, and the person is not a minor /
   in safeguarding review. Every blocked state shows a plain reason ("No
   message consent recorded…", "This person asked not to be messaged…", "No
   usable mobile number…", safeguarding wording). Blocked records never
   receive a tappable link — the server withholds previews and links entirely.
   Every template names the sender and the church; first-contact and
   invitation templates carry a plain "reply STOP" line (CASL-aware practice).
   Logging **Asked not to be messaged** records a message-channel withdrawal,
   suppresses all future prompts, and suspends outreach if no channel remains
   (same rule as a permission withdrawal today).
4. **Outcome logging** — after sending, one tap: sent / they replied / no
   reply yet / wrong number / asked not to be messaged / visit planned, with
   optional next-contact date that reschedules the open task + reminder.
   Outcomes feed the person timeline, cadence (touched-today drops off), and
   pastor dashboard counts (overdue, due today, sent today, replies this
   week, opted out). Wrong number / opt-out / visit planned notify pastors.
   **Only template key + version + outcome are stored — never message
   content.** Idempotency keys prevent double-logging.
5. **Cadence view ("WhatsApp today")** — who is due a touch today, overdue
   first, grouped by missionary (mine / my team / all in scope for leaders),
   blocked rows shown with their reason, birthdays today surfaced even with
   no task due. Extends existing task reminders; it does not duplicate them.
6. **Roles** — missionary sees own people; team leader/pastor oversight;
   nonworker assignee gets the task-scoped composer; registrar-summary and
   other-assembly/other-worker access returns not-found; template editing is
   pastor/admin only. Eligibility is rechecked server-side on every composer
   open and every outcome log.
7. **Birthday data** — optional birth month/day (never the year) on
   registration and record correction, used only for the birthday greeting
   and cadence surfacing.

Schema: migration **v4** adds `message_templates` (versioned),
`whatsapp_outcomes`, and `people.birth_month/birth_day`. Additive only;
existing data untouched.

## Proof

- **WhatsApp suite: 51/51** (`tests/whatsapp.test.js`) — phone normalization,
  template rules, full journey (register → assign → composer → wa.me link →
  outcome → timeline → pastor dashboard → cadence drop-off), every consent
  block, opt-out suppression, birthday cadence, nonworker task scope,
  template versioning/permissions, cross-assembly isolation, rescheduling.
- **Full existing suite still green** in the prepared copy: 207 + 85 + 17 +
  64 + 56 + 22 = 451 checks (two migration-version assertions updated to
  v1–v4). Total with WhatsApp suite: **502 checks, 0 failures**.
- **Screenshots/a11y: 54/54** (`scripts/shots-whatsapp.js`) — cadence,
  composer, eligible + blocked person cards, pastor home, template editor at
  390/1440 in light and dark; no horizontal overflow; text contrast ≥ WCAG AA
  4.5:1 (WhatsApp button white-on-#075E54 = 7.67:1); no console errors
  (pre-login 401 session probe excluded — existing Diary boot behaviour).

## What production deployment would involve (awaiting Chris's word)

1. Chris's explicit approval to deploy; pastor walkthrough verdict ideally
   first, since templates are pastor-owned wording.
2. Backup production DB + app (existing nightly backup + a named pre-deploy
   snapshot), apply `whatsapp-layer.patch` to the server copy of the unified
   app, restart `wccrm-unified`. Migration v4 runs automatically on boot;
   templates seed per assembly on first use. No new dependencies, no env
   changes, no cost.
3. Verify live: sign-in, cadence empty-state (0 people records today),
   template list, website + Diary health, rollback = restore snapshot +
   previous app copy.
4. Pastor reviews/edits template wording before first real use; workers
   briefed that they send from their own WhatsApp and log the outcome.

## Still approval-gated (not built, not started)

- **Production deployment** — needs Chris's explicit word.
- **Real member data / live communications** — unchanged standing rule.
- **WhatsApp Business API** (Diary-sent messages, broadcasts, delivery
  receipts) — would need a Meta business account, a dedicated number,
  template approval by Meta, and per-conversation fees. Not needed for this
  layer; revisit only if volume outgrows tap-to-send, with costs approved
  first.
- Demo Space (`the-watchman-s-diary`) was not updated; the local seeded
  instance above is the proof surface. Updating the Space can be done on
  Chris's word.
