# The Watchman's Diary — Sunday Launch Kit (Unified App)

**For:** Chris · **Updated:** Saturday, December 19, 2026 (Toronto)
**Sunday service:** Sunday, December 20, 2026, 10:00 AM — WCCRM Toronto, 190 Milvan Drive Unit 3
**Supersedes:** the earlier two-address launch kit. Chris clarified on Dec 19: **one standard church management application that also functions as the church's official website.**

---

## 1. The one application, in one sentence

A visitor opens **https://wccrm.skillzversity.com** and sees the church's official website. A worker taps **Sign in** (or goes to **/app**) and enters The Watchman's Diary workspace inside the same application. The old `diary.skillzversity.com` address redirects to `/app`, so nothing already shared breaks. When cwccrm.ca access arrives, the whole application moves to the church's own domain by DNS/proxy change — accounts and data carry over. The live cwccrm.ca stays untouched until Chris approves cutover.

## 2. What your screenshot actually showed, Chris

You were not wrong, and you did not confuse anyone. The root cause is proven: your phone rendered the **new page with the old stylesheet still in its cache** — you had visited staging before the redesign deployed, and assets were served from unversioned addresses, so the browser paired new HTML with pre-redesign CSS. That produced exactly what you captured: ghosted masthead name, crammed nav, dark-on-dark links.

The fix is structural, not cosmetic: every stylesheet/script/font now carries a content-hash version, pages always revalidate, and a redeploy changes the hash — so a stale pairing is impossible. One real contrast miss was also found and fixed. The corrected first screen was verified publicly in dark and light themes at phone widths, and the unified application carries the same protection with regression tests in both themes.

**Your 30-second check tonight:** open wccrm.skillzversity.com in dark mode. You should see the church name clear in the masthead, spaced navigation, a readable "Plan your visit," and "Sunday, December 20 · 10:00 AM" as the next service. If anything looks like your screenshot, send it — that is the standard.

## 3. Tonight — Chris's three taps (10 minutes)

1. **Sign in once at /app** as christian@skillzversity.com with the temporary bootstrap password, then **Profile → Change password** immediately. (The session improvement means one fresh sign-in; your account and data are intact: Toronto assembly active, zero people records.)
2. **Walk the visitor journey** on your phone: Home → Plan your visit → Services → Give (CanadaHelps). Then Sign in → your admin home. This is exactly what the pastor will see.
3. **Decide the Sunday posture** (one tap in chat): show-and-approve only (recommended for a first Sunday), or go-live registration at the door if the pastor approves on the spot. Either way, no real newcomer is entered until the pastor confirms the safeguarding review owner.

## 4. Five-minute pastor walkthrough (tomorrow, on your phone)

Say plainly at the start: *"One application — the church website in front, the workers' follow-up system inside. Nothing real has been entered yet."*

1. **The website (1 min).** Home: who we are, next service with directions, Plan your visit. *"Same church, same words — typos fixed, nothing invented. Give goes to the church's verified CanadaHelps page."*
2. **Sign in (30 sec).** Tap Sign in → /app. *"Workers enter here. Visitors never need an account."*
3. **The pastor's Sunday view (1.5 min).** Production starts clean, so queues are empty — say so honestly: *"Every number opens its exact list. Awaiting assignment, due today, overdue, feedback to review, safeguarding — nothing hidden."*
4. **The handover story (1.5 min).** Use the fictional demo (Assistant Space "The Watchman's Diary," clearly labelled fictional): Ruth registers Jordan, tries twice, pastor comments "Try after 6 pm," reassigns to Daniel, who sees the full history while Ruth sees only a summary. *"Nobody's work is lost when follow-up changes hands — and the app refuses contact a visitor declined."*
5. **The three asks (30 sec).** (a) Pastor's name + email for the first pastor account. (b) Who receives safeguarding reviews for minor registrations. (c) Official logo file + a few current church photos. Plus: who holds cwccrm.ca access (message ready in §6).

If the pastor wants changes, note them in his words. Content and design corrections are quick; real registration waits for his safeguarding answer.

## 5. Sunday morning — already set

- **~8:30 AM Toronto:** a pre-service health check runs on the unified application (public pages, /app sign-in, next-service computation showing Sun Dec 20 10:00 AM, contact/prayer flows, backups) and reports to this chat before you leave for church — go / no-go for showing the pastor, with a same-morning fix if anything is off.
- **Afternoon:** the after-service check-in collects the pastor's verdict and the three asks, and turns them into same-day account setup on your word.
- **Paper fallback (if church connectivity fails):** capture first-time visitors on paper with only: name, phone/WhatsApp, preferred contact channel + permission yes/no, who invited them, service date. Enter them into the Diary the same day once safeguarding ownership is confirmed; destroy the paper after entry. Never photograph the sheet into a group chat.

## 6. Domain access — one message to send

Draft only; nothing sent. To whoever holds cwccrm.ca:

> Hello [Name], God bless you. We're renewing the WCCRM Canada website and adding a workers' follow-up system. To point cwccrm.ca to our server, could you please either share the registrar/DNS access for cwccrm.ca, or create A records for `@`, `www` and `diary` pointing to our server IP (I'll share it), TTL 300? Please leave the mail records (MX/SPF/DKIM) unchanged. If transferring the domain to the church's own account is easier, we're happy to receive the transfer code. Thank you — Chris, WCCRM Canada.

## 7. Confirm at church (flagged, never invented)

- Safeguarding review owner + retention period (12-month review is the standing default until changed)
- Pastor account name/email; welcome-team promise wording matches Toronto practice
- Official logo; consented congregation photos; parking/transit/accessibility/children's facts for the Visit page
- Calgary/Winnipeg venues and non-Toronto service times; Regina venue currency (Students' Union listing may be stale)
- The /hilltop/ page the church's social bios link to — migrate or update bios at cutover
- Privacy DPO postal suite (308 vs the charity listing's 809) and final privacy text approval
- First featured sermon; events beyond the Sun/Wed/3rd-Fri rhythm; whether Give should also list e-Transfer

## 8. The explainer video (delivered Sat night, 4:09)

"The Watchman's Diary — How it works" is finished and verified: five chapters (what it is → worker path → pastor path → privacy → recap), Engaging Plum narration, captions burned in, fictional demo people only, inside your 5-minute cap. Two files in `files/video/`: full quality (21 MB) and a **WhatsApp-ready 7.6 MB version** that sends as a normal video. Download the WhatsApp version to your phone tonight so it plays even if church connectivity fails.

- **In the pastor walkthrough:** after step 3 (his Sunday view), offer the 2-minute shortcut — 0:00–0:47, then 2:32–3:33, then the 3:50 recap — instead of playing all 4:09. Full chapter table, the draft WhatsApp message to workers, and the YouTube unlisted text are in `files/video/sunday-video-sharing-pack.md`, ready for your exact approval. Recommended order: pastor sees it first, workers receive it after he approves the Sunday posture.
- **For workers:** a one-page quick guide (`files/video/worker-quick-guide.md`) covers the same three jobs in the app's exact labels — printable for the welcome desk.
- **Night-before check (Sat 23:20 Toronto):** wccrm.skillzversity.com, /app sign-in, and the diary redirect all returned 200; the home page correctly shows "Sunday, December 20 · 10:00 AM" at 190 Milvan Drive Unit 3; Skillzversity healthy. The 8:30 AM pre-service check still runs as planned.

## 9. Boundaries held

No real member data entered. No live communications sent. No spend. cwccrm.ca untouched. Production backups nightly with rollback ready. The application Chris approves on Sunday is the application that serves — no demo-to-real rebuild gap.
