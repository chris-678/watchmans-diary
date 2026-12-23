# The Watchman's Diary — Sunday Launch Kit

**For:** Chris · **Prepared:** Saturday, December 19, 2026 (Toronto)
**Sunday service:** Sunday, December 20, 2026, 10:00 AM — WCCRM Toronto, 190 Milvan Drive Unit 3
**Status:** Diary production package + WCCRM website package built and test-verified. Nothing deployed yet. Live cwccrm.ca untouched. No spend. No real member data anywhere.

This kit turns the seven open go-live decisions into one tap, and gives you a 5-minute pastor walkthrough you can run at church tomorrow with the demo on your phone — no deployment needed to get the pastor's verdict.

---

## 0. What changed overnight: both builds re-verified as you would experience them

Before handing this back, both packages were walked again independently — as a pastor and missionary on a phone, and as a first-time website visitor — specifically so your screenshots would not find the defects first. They found real ones. All are fixed in the packages and retested:

**The Diary (production): 84/84 tests, API walks 16/16 + 39/39, phone-UI checks 9/9.** Eleven phone defects fixed: the Reports page showed only dashes (now shows real numbers with denominators, e.g. "1 of 1 people attempted were reached"); Reports and Admin were unreachable on a phone (now on the home screen); handover history was invisible (now 9 items show, including the pastor's comment); the feedback form never appeared on the task page (now works, with the person's name); plus contrast (Safeguarding button 4.29:1 → 6.02:1) and tap-target fixes. Honest limit: pixel screenshots of the Diary weren't possible in the verification environment, so exact rendered-DOM snapshots were saved instead — your first real-phone look at deploy time still confirms spacing.

**The website: 59/59 tests (was 49; 10 regression checks added).** Walked in a real browser at phone and desktop sizes. Fixed: the phone header was 185px tall with the emblem clipped at the edge (now 120px, swipeable nav); 17 tap targets per page were 39px (now all ≥44px); the Contact table spilled off-screen cutting phone numbers mid-digit (now stacked cards with tap-to-call numbers); eyebrow contrast 4.01:1 → 5.83:1; the office inbox now renders correctly on phones. Content checked line-by-line against live cwccrm.ca: tagline, five-fold vision (typos fixed, doctrine untouched), Toronto address and service times all match; all four @wccrmcanada profiles verified live. Design mockups were regenerated from the fixed build, so what you judge is what ships.

**Design verdict aid.** Strengths: the hero speaks in the church's own words with "Join us this Sunday" first; Services answer the visitor's real question instantly; Give is trustworthy (verified CanadaHelps charity, BN printed, no on-site payments). Likely change candidates: no photography yet (needs current church photos + official logo); the phone nav is a swipe row (a hamburger is a small change if you prefer); Events/Sermons are honest but thin until retreat/archive content is supplied.

Full evidence: `diary-verification.md` and `website-verification.md` beside this kit, with before/after screenshots.

---

## 1. The one-tap launch defaults (recommended)

Tap **"Launch with these defaults"** and Assistant deploys exactly this. Every item is reversible later from inside the app.

| Decision | Recommended default | Why |
|---|---|---|
| Diary address | `diary.skillzversity.com` on your VPS ($0) | You already approved VPS hosting. Moves to `diary.cwccrm.ca` by DNS only when you get domain access — accounts and data carry over. |
| Website review address | `wccrm.skillzversity.com` (staged, not public cutover) | Pastor sees the real site on his phone before cwccrm.ca changes. |
| First administrator | You — christian@skillzversity.com | You create pastor/worker accounts from inside. You set your own password at first-run setup. |
| First pastor account | Created at setup with the name/email you confirm at church | Safeguarding reviews and approvals need a pastor owner from day one. If you don't have the email yet, launch with you as admin and add the pastor account the same day. |
| First assembly | Toronto — 190 Milvan Drive Unit 3, America/Toronto | Pre-filled from cwccrm.ca. Regina, Calgary, Winnipeg created as inactive templates — activate each only when that assembly onboards. |
| Safeguarding | Reviews route to pastors in-app | Matches the app's design. Confirm at church that this matches church practice; name a safeguarding lead when ready. |
| Retention | Newcomer records reviewed after 12 months | Sensible starting policy. Wording is yours to adjust; the app audit-logs corrections. |
| Reset emails | `diary@skillzversity.com` via your server mail | Same trusted server path as Skillzversity official mail. Until you approve, resets stay in log mode and no email leaves the server. |
| Branding | Navy/gold/cream + placeholder emblem (open book + flame) | Derived from cwccrm.ca. Official logo swaps in one file when the church supplies it. |
| Website Give | CanadaHelps link-out only (Voice of the Last Days Ministry, BN 862939550RR0001) | Verified charity page. No on-site payments, no new payment setup. |
| Policy toggles | Shipped defaults (non-worker delegation per assembly, team leaders can be granted assignment rights, daily summary on, pastor + admin can grant confidential flag) | All changeable in-app after launch. |

**What deployment does, in order:** fresh server backup → subdomains + AutoSSL → install Diary + website → first-run setup with the defaults above → phone walkthrough as pastor and missionary → nightly backups on → test records wiped so production starts clean. Skillzversity's site and mail are untouched throughout (separate subdomains, separate services). Rollback: stop the service and restore the backup; full removal leaves Skillzversity exactly as it is.

**Cost: $0.** Existing VPS, free AutoSSL, server mail.

---

## 2. Five-minute pastor walkthrough (tomorrow, on your phone)

Use the Assistant demo Space **The Watchman's Diary** (fictional data only — say so plainly). Password for test accounts: `watchman-demo`.

1. **Pastor view (2 min).** Open as Pastor Samuel Ade. Show the Sunday queues: 3 awaiting assignment, 1 due today, 1 overdue, 1 feedback awaiting review, 1 safeguarding review. Tap a count — it opens the exact list. *"Every number opens its list. No hidden totals."*
2. **The handover (2 min).** Follow Jordan: Ruth registered him, tried twice, pastor commented "Try after 6 pm" and reassigned to Daniel. Daniel sees the full history; Ruth now sees only a summary. *"Nobody's work is lost when follow-up changes hands."*
3. **Guardrails (1 min).** Show a declined-contact record (contact blocked), a minor routed to safeguarding, and the report with its denominator. *"The app refuses what the church would refuse."*
4. **The website (1 min).** Open the design mockups (or staged site once live): Home, Services (Sun 10 AM), Give → CanadaHelps. *"Same church, same words — typos fixed, nothing invented."*
5. **Ask for three things:** (a) pastor's name + email for the first pastor account, (b) who should receive safeguarding reviews, (c) the official logo file + a few current church photos. Also ask who holds cwccrm.ca domain access — see §4.

If the pastor wants changes, note them in his words. Design polish and content corrections are quick; deployment waits for his verdict on the design.

---

## 3. What to confirm at church (flagged, never invented)

- Calgary and Winnipeg meeting venues + service times for Regina/Calgary/Winnipeg (current site lists contacts only; new site honestly says "call for current venue")
- Regina's current venue: the old listing (University of Regina Riddell Centre, Student Union Board Room — spelling corrected) may be stale, because the Students' Union closed in 2025
- Old-site content not yet migrated — should it come over? The About Us "Come and Dine" section, the December Retreat page, and **/hilltop/** (the page the church's Instagram/TikTok bios link to — at cutover, either migrate it or update the bios)
- Privacy DPO postal suite: the church notice says Suite 308; the charity's CRA/CanadaHelps listing says Suite 809 at the same Kipling Ave address — DPO to confirm which suite mail should use, and to approve the final privacy text
- Any events beyond Sun/Wed/3rd-Fri rhythm to list at launch
- Sermon archive links beyond @wccrmcanada socials
- Whether Give should also list e-Transfer, and the "give in person during services" wording (CanadaHelps only for now)
- Whether the welcome-team promise on Home/Services matches Toronto's actual welcome practice, so the site never over-promises
- Current church photos for Home/About (2019 photos were not carried over)

---

## 4. Domain access — one message to send

Draft only; nothing sent. Send to whoever holds cwccrm.ca (registrar/DNS login, or the current host). WhatsApp-short version:

> Hello [Name], God bless you. We're renewing the WCCRM Canada website and adding a workers' follow-up system. To point cwccrm.ca to our server, could you please either share the registrar/DNS access for cwccrm.ca, or create A records for `@`, `www` and `diary` pointing to our server IP (I'll share it), TTL 300? Please leave the mail records (MX/SPF/DKIM) unchanged. If transferring the domain to the church's own account is easier, we're happy to receive the transfer code. Thank you — [Chris], WCCRM Canada.

Full email version is in the go-live checklist §6. Until access arrives, everything runs on the Skillzversity subdomains above — the move later is DNS only.

---

## 5. After Sunday

- Assistant checks in Sunday afternoon (Dec 20) after the 10 AM service: how the walkthrough landed, pastor's verdict, and the three asks above.
- On your tap, deployment runs the same day and is verified on phone as pastor + missionary before any real newcomer is entered.
- First real Sunday with the Diary: missionaries register newcomers at the door; pastor assigns from the queue before leaving church.

## Boundaries held

Fictional data only in the demo. No live communications sent. No production deployment, no spend, and no contact with the church or domain holder without your explicit approval. The live cwccrm.ca remains untouched until you have domain access and approve cutover.
