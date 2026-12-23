# WCCRM Canada Website — Verification Report

**Date:** 2026-12-19 · **Package:** `files/website/` (WCCRM Canada official website, cwccrm.ca replacement — staged, NOT deployed) · **Method:** fresh `npm test`, local server (throwaway DB in /tmp, test admin password), headless-Chromium walk of every page at phone 390px and desktop 1440px, content checked against live cwccrm.ca, CanadaHelps, and the church's social profiles. Live cwccrm.ca untouched; no email sent; no spend; the only contact message was fictional and lives in the throwaway DB.

**Verdict up front:** the site was already content-faithful and test-green, but a first-time phone visitor would have hit three visible defects (oversized sticky header with the emblem clipped at the screen edge, 39px tap targets, and a contact table spilling off the right edge with phone numbers cut mid-digit). All defects found were fixed in the package and re-verified. The site is ready for Chris's design verdict.

## 1. Test suite (fresh runs)

- **Before fixes:** `npm test` → **49 passed, 0 failed**.
- **After fixes (10 regression checks added):** `npm test` → **59 passed, 0 failed**, run three times (after code fixes, after header-wording fix, final).
- Coverage: all 9 pages + `/` return 200 with title/meta; internal-link crawl (10 links) all resolve; tagline, five-fold (typos fixed), Toronto address, three services, CanadaHelps link + no on-site payments, DPO, Diary link; sitemap/robots; contact accept/reject; admin sign-in wrong/right password, stored message visible, mark-read. New checks: main landmark + skip link, canonical + og:image, placeholder-emblem label, tap-to-call links, contact table rendered from content.json with "Riddell Centre", required-field marking, Give BN, robots excludes /admin, 404 title, admin viewport/charset.

## 2. Pages walked (phone 390×844 + desktop 1440×900, headless Chromium)

Home, About & Vision, Assemblies, Services, Events, Sermons & Media, Give, Contact, Privacy, plus Workers entry (footer Diary link on every page) and the office `/admin` inbox. Every page: HTTP 200, unique title, meta description, OG title/description/type/url/image, canonical, viewport. All internal links resolve; no dummy (`#`/empty) links; no lorem/TODO text. `sitemap.xml` lists all 9 pages; `robots.txt` allows all, disallows /admin, points at the sitemap (both built from `SITE_URL`, currently the staging domain — switch at cutover).

- **Give:** links to CanadaHelps charity page for **Voice of the Last Days Ministry, BN 862939550RR0001** — verified live on CanadaHelps (registered name and BN match exactly). No card fields, no checkout, no payment processing on-site; page states this plainly.
- **Contact flow (walked in the browser, phone):** filled the form as a fictional visitor → success alert shown → message stored → `/admin` sign-in → message visible → Mark read → "0 new · 1 total". Wrong password rejected (401); invalid contact rejected (400); honeypot + 5/hour rate limit in code.
- **Workers entry:** "The Watchman's Diary — worker sign-in" in every footer, pointing at the interim `diary.skillzversity.com` (flagged for cutover).

## 3. Content accuracy vs live cwccrm.ca

Checked against the live homepage and About Us page (fetched 2026-12-19), CanadaHelps, and @wccrmcanada profiles:

| Item | Result |
|---|---|
| Tagline "A place where God has placed His name, His word, His spirit and His power" | ✅ Matches live homepage body text. (The old site's HTML title omits "His Spirit"; the new site follows the body wording.) |
| Five-fold vision | ✅ Wording matches the live homepage; old typos fixed: "abd"→"and", "riched"→"riches", "yes"→"eyes", "disables"→"disabled", "devil's"→"devil". Doctrine not rewritten. |
| Three-fold end-time project | ✅ Matches ("Bring about"→"Bringing about" tense only). |
| 11th Hour Business + ministry character (Model/Restorative/Sacrificial/Corrective/Missionary) | ✅ Matches live homepage. |
| Toronto 190 Milvan Drive, Unit 3, M9L 1Z9 | ✅ Consistent everywhere; independently confirmed by the church's TikTok bio ("190 Milvan Dr, Unit 3, TO, ON · 10AM Sun"). |
| Sun 10:00 AM / Wed 6:30 PM / 3rd Fri 10:00 PM | ✅ Sunday 10 AM confirmed by TikTok bio; all three carried consistently (Home, Services, Events, Contact, Assemblies note). |
| Regina / Calgary / Winnipeg | ✅ Listed with named contacts and phones; Calgary/Winnipeg honestly say "Call for current venue" — no invented venues. **Fixed:** Regina "Ridell Center" → "Riddell Centre" (verified spelling: Dr. William Riddell Centre, University of Regina). |
| Privacy / DPO Godswill Ezeorah, it@cwccrm.ca | ✅ Present on Privacy + Contact. Postal-suite discrepancy flagged (§6). |
| @wccrmcanada socials | ✅ All four verified live: YouTube "WCCRM CANADA", Instagram (1,164 followers), Facebook (5,070 followers), TikTok (1,637 followers, 54 videos). Sermons cards link to the real profiles. |
| Give / charity identity | ✅ CanadaHelps registered name "Voice of the Last Days Ministry", BN 862939550RR0001 — exact match. |

No invented claims found. New visitor prose (Services "What to expect", first-visit notices) is generic welcome copy consistent with the vision; "welcome team" wording is flagged for church confirmation (§6).

## 4. Phone + desktop polish inspection

Measured in-browser (bounding boxes, scroll widths, computed contrast ratios), before → after:

| Check | Before | After |
|---|---|---|
| Phone sticky header height | **185px** (22% of viewport; brand wrapped word-per-line; emblem flush/clipped at left edge — header padding shorthand had overridden the page gutter) | **120px**, brand on two clean lines, emblem inset, nav one swipeable row with the active page auto-scrolled into view |
| Tap targets <44px | **17 per page** (8 nav at 39px + 9 footer links) | **0** — nav, footer, buttons, inputs all ≥44px (honeypot excluded: aria-hidden, tabindex −1) |
| Horizontal overflow (390px) | **Contact page 428px wide** — Telephone column cut off, numbers broken mid-digit ("416-87 / 9194") | **None on any page** — contact table becomes stacked cards with labelled fields on phone |
| Contrast (small text) | Eyebrow gold #9a7420: **4.01:1** on cream, 4.29:1 on white — fails 4.5:1 | Gold-dark darkened to #7a5c12: **5.83:1 / 6.24:1**. All other pairs already passed (body 14.92:1, hero tagline 12.50:1, nav 13.21:1, buttons 7.25:1, muted 5.13:1, footer 6.97:1, badge 5.31:1) |
| Landmarks / keyboard | No `<main>`, no skip link | `<main id="main">` + skip link on every page; focus outlines already present; reduced-motion respected |
| SEO/social tags | Title/description/OG basics only; no canonical, no og:image | Canonical + og:image + Twitter card + theme-color on every page; 404 now has its own title (was the home title) |
| Admin on phone | No viewport/charset — inbox rendered zoomed-out with mojibake ("Â·"); sign-in form tag unclosed | Full phone-ready head (charset, viewport, noindex); form fixed; mark-read flow re-verified |
| Emblem placeholder | Unlabelled on the rendered site; SVG aria-label wrongly said "The Watchman's Diary emblem" | Hero caption "Placeholder emblem — official church logo to be supplied", correct alt/aria labels |
| Phone numbers | Plain text | Tap-to-call `tel:` links (Assemblies, Contact, Home, Give, DPO); DPO email is a mailto |
| Contact table source | Hardcoded HTML duplicating content.json (drift risk: editing content.json would leave Contact stale) | Rendered from content.json like the Assemblies cards |

Desktop (1440px) was already polished: 97px header, no overflow, cards grid cleanly. Hero is readable at both sizes (serif tagline, high contrast, two clear CTAs). No dummy buttons anywhere — every control resolves or submits.

## 5. Defects fixed in the package (and retested)

1. **Phone header** (`public/styles.css`): restored horizontal gutter, stacked brand over a swipeable nav row, ≥44px nav targets, active item scrolled into view (`src/server.js` inline script). A first attempt joined "CharismaticRenewal" (hidden `<br>`); caught on re-screenshot and fixed with a space before the break.
2. **Contact table overflow** (`styles.css` + `server.js` + `templates/contact.html`): stacked labelled cards under 760px; rows now generated from `content.json` with `data-label`s and tel links.
3. **Tap targets** (`styles.css`): nav, footer links, CTAs, buttons, form controls all `min-height:44px`.
4. **Contrast** (`styles.css`): `--gold-dark` #9a7420 → #7a5c12 (eyebrows 4.01→5.83:1).
5. **Landmarks/SEO** (`server.js`): skip link, `<main>`, canonical, og:image, Twitter card, theme-color, robots `Disallow: /admin`, real 404 title, `X-Frame-Options: DENY`.
6. **Admin phone rendering** (`server.js`): charset + viewport + noindex shell, closed the sign-in form, proper error page.
7. **Regina spelling** (`content.json`): "Ridell Center" → "Riddell Centre".
8. **Emblem labelling** (`templates/index.html`, `public/emblem.svg`): visible placeholder caption + corrected alt/aria text.
9. **Tap-to-call / mailto** (`server.js`, templates): all assembly/DPO phones and the DPO email.
10. **Form clarity** (`templates/contact.html`): required fields marked with * and aria-required.
11. **Mockups refreshed**: `mockups/snapshots/` regenerated from the fixed build so Chris's verdict frames match the package; test counts updated in `mockups/DESIGN-BRIEF.md` (59/59) and `README.md`, whose confirmation list now carries the §6 flags.

Retest evidence: `npm test` 59/59 (×3), full Chromium re-walk at both widths (0 small tap targets, 0 overflow, all flows green), final screenshots below.

## 6. Remaining flags — need Chris / church confirmation (not invented, not changed)

1. **Regina venue currency:** the listed "Student Union Board Room" — the University of Regina Students' Union closed in 2025 (fee agreement cancelled Aug 31, 2025), so the room/booking name may no longer exist. Church to confirm Regina's current venue; also Calgary/Winnipeg venues and service days/times for Regina/Calgary/Winnipeg (site honestly says "call for current venue").
2. **Old-site content not carried over:** the About Us page's longer five-fold exposition and its "Come and Dine" (Jn 21:12) section; the old site's December Retreat (2025 edition page exists); and **/hilltop/** — the page the church's Instagram and TikTok bios link to. Church to decide what migrates.
3. **Privacy DPO postal suite:** the notice posts to 2667 Kipling Ave **Suite 308**; CanadaHelps/CRA list the charity at **809**-2667 Kipling Ave, M9V 4N9. Confirm which suite DPO mail should use before cutover. (Privacy substance was left as built — it also covers The Watchman's Diary worker accounts; church/DPO should approve the final text.)
4. **Give routes:** CanadaHelps only, per scope. Confirm the "give in person during services" wording and whether e-Transfer or other routes should be listed.
5. **Welcome-team wording:** Home/Services/Assemblies promise a welcome team and personal follow-up "with your permission" — confirm the Toronto assembly's welcome practice matches, so the site never over-promises.
6. **Official logo + current photos:** placeholder emblem is now labelled as such on the hero; swap is one file (`emblem.svg`). No photos are used (2019 site photos not carried over) — supply current church photos if Chris wants a photo hero.
7. **Cutover settings:** set `SITE_URL=https://www.cwccrm.ca` (sitemap/robots/canonical follow automatically) and point the Workers Diary link to its final domain (interim: diary.skillzversity.com). Social bios still link cwccrm.ca/hilltop — update or migrate that page at cutover.
8. **Contact form needs JavaScript** (posts via fetch; no-JS fallback is the phone numbers on the same page). Acceptable for a church site; flagged for completeness.

## 7. Screenshots

In `website-screenshots/` (headless Chromium, full-page unless noted):

- `index-phone.png`, `index-desktop.png`, `index-phone-viewport.png` — Home
- `services-phone.png`, `services-desktop.png` — Services
- `give-phone.png`, `give-desktop.png` — Give
- `contact-phone.png`, `contact-desktop.png`, `contact-phone-viewport.png` — Contact (stacked assembly cards + form)
- `admin-phone.png` — office inbox after mark-read (fictional test message)
- `before-index-phone-viewport.png`, `before-contact-phone-viewport.png` — pre-fix defect evidence (185px header, clipped emblem, cut-off Telephone column)
- `walk.json` — raw measurements for every page at both widths

## 8. Design-verdict aid for Chris

**Three strengths**

1. **The hero says the church's own words, beautifully** — navy/gold serif tagline with "Join us this Sunday" as the first action (`index-phone-viewport.png`). A first-time visitor knows where they are and what to do in five seconds.
2. **Services answer the visitor's real question instantly** — three large cards, day + time in big serif, no hunting (`services-phone.png`). Same clarity carries to Assemblies/Contact, now with tap-to-call numbers.
3. **Give is trustworthy and honest** — verified CanadaHelps charity, BN printed, "this website does not process or store payment details" stated up front (`give-phone.png`). No payment friction, no doubt.

**Three things Chris may want changed**

1. **No photography anywhere** — the design is dignified but text-only; a real Sunday-service photo in the hero (replacing or backing the placeholder emblem) would warm it instantly (`index-desktop.png`). Needs current church photos + the official logo.
2. **The phone nav is a swipe row** — compact and 44px-safe, but Services→Contact live off-screen until swiped (`services-phone.png`). If Chris prefers, a hamburger menu or two-row nav is a small change; the verdict is his.
3. **Events and Sermons are honest but thin** — Events shows only the weekly rhythm and Sermons links out to socials (`give-phone.png` shows the same card style). Adding the December Retreat and a sermon archive (once the media team supplies links) would make the site feel alive; both are flagged in §6 rather than invented.
