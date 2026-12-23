# The Watchman's Diary — Design Guide

**Direction: "Evergreen Elevated"** (chosen by Chris, 2026-12-19, superseding "The morning watch"). The green identity, given the stage: a deep rich evergreen field with gold light, warm ivory paper sections, poster-like serif confidence. One system across the public website and the private Diary; the Diary is the same institution at working density — deep-green dated header band, gold-ruled next-action card, paper body.

Why it changed: the morning-watch system was correct but flat — muted evergreen at accent strength, small diagrammatic artwork, brass restrained into invisibility, uniform rhythm. Evergreen Elevated fixes all seven diagnosed causes (see `watchmans-diary-design-directions.md`) while keeping the approved identity: evergreen + gold + Newsreader + arch.

## Colour tokens

| Token | Value | Use |
|---|---|---|
| Evergreen field `--ever` | `#0B3D34` | Masthead, hero, page-head bands, prayer band, Diary header band |
| Evergreen button `--ever-2` | `#0E4A3F` (white text) | Primary evergreen actions |
| Evergreen bright | `#17705E` light / `#3FA08C` dark accents | Hover, dark-theme accents |
| Deepest evergreen `--ever-deep` | `#082A24` | Footer, dark-theme bands |
| Gold `--gold` | `#D9A441` (ink `#221603` text) | Primary buttons, rules, light source |
| Gold soft | `#EBCB8B` | Labels/accents on evergreen |
| Gold dark | `#87600F` | Labels/accents on ivory |
| Ivory `--bg` | `#FAF6EC` light / `#0A2420` dark ground | Page ground |
| Paper `--surface` | `#FFFDF7` light / `#10332C` dark | Cards, forms |
| Ink | `#12262B` light / `#FAF6EC` dark text | Primary text |
| Muted | `#46584F` light / `#BFD2C4` dark | Secondary text |
| Brick | `#A33D30` light / `#F0AFA4` dark | Real errors / urgent exceptions only |

Verified contrast (WCAG 2.2 AA, computed): ivory/evergreen 11.24:1, gold-soft/evergreen 7.77:1, gold-ink/gold 7.89:1, white/evergreen-button 10.15:1, ink/ivory 14.54:1, gold-dark/ivory 5.24:1, muted/ivory 7.03:1; dark set 5.33–12.70:1. The browser harness asserts every rendered text pairing ≥ 4.5:1 in both themes.

Gold discipline: gold is a light source, not a fill colour — buttons, rules, glows, and the italic accent word. Never large gold fields behind body text.

## Typography

Two families, self-hosted variable woff2, `font-display: swap`:

- **Newsreader** (editorial serif) — headlines, sermon titles, diary dates, person names, section titles. The italic carries the emotional word ("worship", "first visit", "take with you") in gold.
- **Source Sans 3** (humanist sans) — navigation, forms, schedules, tables, body UI.

Scale: hero 99px desktop / 58px phone (three stacked lines, poster-like); inner page heads 67px desktop; section heads 43px; public prose 18px; UI body and form inputs 16px. Eyebrows: 12px, 700, 0.24em tracking, uppercase, gold. Long church names wrap naturally; never truncate identity.

## The motif

- **The arch grows up:** a tall arched frame (260px top radius) with layered arches, sun disc, grain, and a gold horizon rule. It carries the hero today as abstract dawn artwork and accepts a real congregation photograph later with no layout change (set `site.hero_image` + `site.hero_image_alt` in `content.json`).
- **Next-service card** overlaps the artwork (desktop) / sits beneath it (phone): paper-white, gold top rule, serif service name, computed from structured records with exceptions.
- **Diary:** the gold rule marks what needs attention first — next-action card left edge, timeline margin, bottom-nav active state.
- The official WCCRM logo is unchanged, white-disc variant on evergreen surfaces (masthead, footer, Diary topbar).

## Composition

12-column desktop grid, 4-column phone grid. Asymmetric hero (copy 6 / artwork 6, artwork pulled under the headline). Numbered section heads (01–04, italic gold numeral + hairline rule). Varied rhythm: evergreen hero → ivory editorial sections → evergreen prayer band → deepest-green footer. Inner pages open with an evergreen page-head band. No repeated tile grids, glass panels, or shadows on everything; depth comes from overlap, glow, and grain used with restraint.

## Components

- **Masthead:** evergreen in both themes; identity left (official logo + name + gold assembly sub-line); Visit / About / Sermons / Events / Contact + Assemblies / Services / Give; pill Sign in (becomes "Open my diary" with a session); theme toggle; accessible mobile menu (aria-expanded, focus-in, Esc returns focus); ≤120px tall on phones.
- **Buttons:** gold pill (primary, ink text, soft gold shadow), evergreen pill (secondary), quiet gold-underlined links with play badge for video. ≥44px targets (52px primary). One primary action per view.
- **Service/event rows:** gold-ruled lists; serif dates; evergreen next-service emphasis.
- **Forms:** paper card with gold top rule and soft shadow; visible labels; 48px inputs; gold-dark focus ring; drafts preserved on transient failure (Diary).
- **Diary dated rows:** name · next action; previous permitted outcome beneath; overdue in brick text, not alarm banners.
- **Timeline:** gold vertical margin; date markers in Newsreader; every entry labelled with its audience (Shared / Restricted) before saving.
- **States:** skeleton rows for loading; calm empties ("No follow-ups due today"); honest errors ("Couldn't save your note. Your draft is still here." — only when true); offline bar with retry; restricted explainers that never leak content; success only after save completes.

## Motion

Short, purposeful transitions for menus and saved states only. `prefers-reduced-motion` respected. No autoplay, scroll hijacking, rotating heroes, or entrance delays. Every page must remain beautiful as a still image.

## Images

Consented congregation photography preferred (faces visible in phone crops; text on predictable backgrounds). Until supplied: original abstract dawn-and-arch artwork only (`arch.svg`, `sermon.svg`). Never present stock or generated people as WCCRM members or leaders. Photo swap path: `site.hero_image` in `content.json` (draft-previewable like all content).

## Voice

Faith expressed through welcome, worship, teaching, and Scripture with correct references. Church-approved wording for doctrine. No invented quotations, miracle claims, clichés, or pressure to give/register. Public copy avoids software language entirely — no pricing, dashboards, or internal statistics.

## Addendum — unified app + dark-mode hardening (2026-12-19)

- One design system serves the public site (/) and the Diary workspace (/app) on one origin; theme choice persists across both (`wccrm-theme`).
- Dark mode is a first-class theme, not an inversion: deep green-ink ground (`#0A2420`), evergreen bands deepen, gold-soft labels. The masthead and hero stay evergreen in both themes, so the first screen is identical in character day and night.
- Assets are content-hash versioned (`?v=<hash>`, immutable) with ETag/must-revalidate HTML — a redeploy can never pair new HTML with a stale cached stylesheet (the root cause of Chris's 2026-12-19 dark-mode screenshot defects).
- Evergreen Elevated deployed 2026-12-19: 451 unit tests + 98 browser checks green (both themes × 360/390/768/1440, zero console errors). Rollback: `/home/elajremo/recovery-evergreen-20261219-124939/` on the VPS.
