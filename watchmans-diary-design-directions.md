# WCCRM Design Directions — Answering "dull, not sleek"

**For:** Chris's verdict · **Status:** mockups only — nothing redeployed · **Date:** 2026-12-19
**Mockup index:** `hidden_files/design-directions/index.html` (open in a browser; each direction also has a live HTML mockup)
**Live site judged:** https://wccrm.skillzversity.com (unified app, "morning watch" system)

---

## 1. Diagnosis — why the current front page reads dull

Chris is right, and the causes are specific, not a matter of taste:

1. **A flat ivory field with nothing to catch light.** The hero sits on uniform #FAF8F2 with hairline borders. There is no tonal depth, no shadow play, no light source — the eye slides off it. Premium pages (Apple, Awwwards winners) almost always give the first screen a light event: a glow, a photograph with depth, or a dark field. Ours has none.
2. **Evergreen at half-strength.** #155B51 is a muted, grey-leaning green used mainly for buttons and links. At low saturation and small area it reads as "institutional green," not identity. The colour that should own the page is reduced to an accent.
3. **The arch artwork is carrying weight it cannot carry.** A small, pale line-art arch in a bordered frame is asked to be the hero image. Without consented photography, the artwork must be atmospheric and large; instead it is diagrammatic and small, so the hero feels like a placeholder — which, honestly, it is.
4. **Brass restrained into invisibility.** #835B26 appears as thin rules and small labels. The one warm, premium note in the palette never gets a moment — no gold surface, no glowing rule, no large serif italic in brass.
5. **Centred, symmetric, uniform rhythm.** Sections repeat the same padding, the same head pattern, the same two-column split. Nothing is bigger than anything else, so nothing feels important. Sleek pages vary rhythm: a huge headline, a quiet list, a full-bleed band.
6. **Timid type at phone size.** The design doc asked for 36–44px mobile headlines; the live hero clamps to ~40px but with a light weight (540) and balanced wrapping it reads polite rather than confident. The italic serif — Newsreader's most distinctive voice — is barely used.
7. **No photographic or luminous depth anywhere.** Sermon art, arch art, and surfaces are all flat vector fills at similar lightness. The page has one plane. Sleekness is largely controlled depth: overlapping elements, soft shadows, light falling across a surface.

**In one line:** the current design is *correct* — accessible, calm, on-brief — but it optimised for restraint until restraint became flatness. All three directions below keep the discipline and add back light, scale, and confidence.

---

## 2. Direction 1 — "Deep Watch" (dark-first editorial)

**Idea:** the moment before the service begins, at night. Deep ink field, warm dawn glow rising from the arch line, brass rules, large Newsreader with italic gold accents. Evergreen becomes a supporting accent. The Diary becomes a dark workspace with a brass-ruled timeline.

**Palette & contrast (WCAG, computed):**

| Pairing | Ratio |
|---|---|
| Ivory #F5EFE3 on ink #0B1A21 | 15.49:1 |
| Dim ivory #C9C2B2 on ink | 10.0:1 |
| Brass-bright #E3BC7E on ink | 9.93:1 |
| Brass #C99B5F on ink | 7.04:1 |
| Button ink #181106 on brass | 7.43:1 |
| Evergreen accent #3FA08C on ink | 5.59:1 |

**Type:** Newsreader display to ~94px desktop / ~54px phone, italic gold for the emotional word ("worship"); Source Sans 3 for UI; oversized serif day-name in the next-service block.
**Motif:** the arch becomes a horizon line of arches with a rising sun; brass rule = the horizon. In the Diary, the brass rule is the timeline margin on ink.
**Diary:** dark dated page, gold-glow next-action card, evergreen Register button. Pastor queues identical in behaviour.
**Trade-offs:** most dramatic change; dark-first public sites can feel heavy to some older visitors and print poorly; requires a light-mode counterpart for the Diary's daytime use (already tokenised, moderate work). Highest "wow," highest departure from the approved morning-watch brief.

**Mockups:** `deep-watch-front-390.png`, `deep-watch-front-1440.png`, `deep-watch-diary-390.png`, `deep-watch-full-390.png`

---

## 3. Direction 2 — "Evergreen Elevated" (recommended)

**Idea:** keep the green identity Chris approved — and finally give it the stage. A deep, rich evergreen hero field (#0B3D34) with gold light, a full-height arched artwork the headline leans into, and the next-service card overlapping the art like a premium editorial layout. Below the hero, warm ivory sections with gold-ruled lists; a deep-green prayer band; a darker green footer.

**Palette & contrast:**

| Pairing | Ratio |
|---|---|
| Ivory #FAF6EC on evergreen #0B3D34 | 11.24:1 |
| Gold-soft #EBCB8B on evergreen | 7.77:1 |
| Button ink #221603 on gold #D9A441 | 7.89:1 |
| Ink #12262B on ivory | 14.54:1 |
| Gold-dark #87600F on ivory (labels) | 5.24:1 |
| White on evergreen button #0E4A3F | 10.15:1 |

**Type:** Newsreader to ~99px desktop / ~58px phone with italic gold accent word; asymmetric 6/6 hero grid, headline set in three stacked lines for poster-like confidence; service card in serif on paper-white.
**Motif:** the arch grows up — a tall arched frame with layered arches, sun disc, and grain; gold horizon rule. In the Diary: evergreen header band with dawn glow, gold-ruled next-action card, paper body.
**Diary:** light workspace with a deep-green dated header — instantly recognisable as the same institution as the public hero.
**Trade-offs:** the hero artwork is still abstract until consented photos arrive (the arch frame is designed to receive a real photograph later with no layout change). Gold must stay disciplined — it is a light source, not a fill colour. Otherwise low-risk: same tokens family, same components, mostly surface and scale changes.

**Mockups:** `evergreen-elevated-front-390.png`, `evergreen-elevated-front-1440.png`, `evergreen-elevated-diary-390.png`, `evergreen-elevated-full-390.png`

---

## 4. Direction 3 — "Ivory Editorial" (light magazine minimalism)

**Idea:** a premium printed programme brought to the web. Ivory and white, ink type, brass hairlines, a folio masthead ("Toronto Assembly · Sunday Light Service · 10:00 AM"), double rules, numbered sections, a drop cap, and an oversized serif headline beside a tall arch-cropped artwork. Quiet, confident, timeless.

**Palette & contrast:**

| Pairing | Ratio |
|---|---|
| Ink #14232B on ivory #FAF8F2 | 15.15:1 |
| Evergreen #155B51 on ivory | 7.47:1 |
| Brass #835B26 on ivory | 5.67:1 |
| Muted #5C6B66 on ivory | 5.27:1 |
| White on ink button | 16.09:1 |
| White on evergreen button | 7.93:1 |

**Type:** Newsreader to ~109px desktop / ~61px phone, italic evergreen accent; folio small-caps; serif date numerals ("Sun 20") as graphic elements.
**Motif:** the arch as a tall cropped frame with a pale dawn wash; brass hairlines and double rules everywhere; the Diary becomes a dated paper page with a brass margin line.
**Diary:** paper-white dated page, double-rule header, brass margin — the closest to "opening to exactly the right page."
**Trade-offs:** the most dependent on photography to reach full sleekness — on pure typography it is elegant but risks feeling sparse on the homepage until real photos land. Lowest implementation risk; closest to the current system.

**Mockups:** `ivory-editorial-front-390.png`, `ivory-editorial-front-1440.png`, `ivory-editorial-diary-390.png`, `ivory-editorial-full-390.png`

---

## 5. Recommendation

**Choose Direction 2, Evergreen Elevated.**

- It answers Chris's exact complaint — the green was dull because it was timid, not because green is wrong. Deepened to #0B3D34 with gold light, the same identity becomes rich and unmistakably WCCRM.
- It is the only direction that is sleek *now*, without waiting for photography: the arched dawn artwork at full height carries the hero today, and the frame accepts a real congregation photo later with zero layout change.
- It preserves the most approved equity (evergreen + brass + Newsreader + arch) while fixing all seven diagnosed causes: tonal depth, saturated identity colour, artwork at scale, gold given a moment, asymmetric rhythm, confident type, layered depth (overlapping service card).
- Dark mode becomes a natural extension (the hero is already deep-toned), and the Diary header band ties public and private together instantly.

Deep Watch is the bolder artistic statement and would be my pick for a media brand; for a church whose visitors skew first-time and multigenerational, Evergreen Elevated's warmth-plus-confidence is the safer premium. Ivory Editorial is the fallback if Chris prefers maximum calm.

**Implementation effort (after verdict):** Evergreen Elevated ≈ 1 focused build pass (tokens, hero composition, artwork upgrade, section rhythm, Diary header/cards) + full test re-run + redeploy with rollback. Deep Watch ≈ larger (dark-first token inversion across every screen + light-mode parity). Ivory Editorial ≈ smallest (type scale, rules, folio masthead, spacing rhythm).

**All directions preserve:** real WCCRM content and service data, Toronto Assembly identity, tagline, permissions, functionality, and data. No fake people, no invented sermons or statistics. Artwork slots are photo-ready for consented congregation photography.
