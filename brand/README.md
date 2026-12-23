# WCCRM official logo — brand masters

Installed 2026-12-19 from the logo file Chris supplied
(`~/workspace/user/files/1000360446_0_5zkl.gif`, shown beside a Canadian
flag — the flag is **not** part of the logo and was excluded).

## Source limits (honest)

- Source image: 350×123 px JPEG (despite the .gif name). The emblem itself
  is only ~126 px across in the source.
- Extraction was faithful only: circular crop, clean alpha outside the
  rim, 4× Lanczos upscale with gentle sharpening. **No redrawing, no
  recoloring** — the artwork is unchanged.
- At masthead (44 px), sign-in (64 px), favicon and app-icon sizes the
  result is crisp. At large display sizes (print, hero-scale, >300 px)
  the source resolution will show softness. A vector (SVG/EPS) or a
  ≥1000 px original from the church would remove that limit; swapping it
  in later is a file replacement only.

## Files

| File | Use |
|---|---|
| `logo-master.png` (524×524) | Master: emblem, transparent outside the rim |
| `logo-on-dark.png` (524×524) | Emblem on a white disc with hairline ink ring, for dark backgrounds |
| `favicon-16.png`, `favicon-32.png`, `favicon.ico` | Browser favicons |
| `apple-touch-icon.png` (180×180) | iOS home-screen icon (opaque ivory) |
| `icon-192.png`, `icon-512.png` | PWA manifest icons |
| `icon-maskable-512.png` | PWA maskable icon (padded, ivory) |
| `og-image.png` (1200×630) | Social share card: emblem + church name + tagline |

## Where installed (unified app)

- Public masthead + footer (`logo.png` light / `logo-on-dark.png` dark,
  theme-swapped in CSS), favicon + apple-touch links, `og:image`,
  Church structured-data `logo`.
- Diary: topbar + sign-in/auth brand (same theme swap), favicon,
  apple-touch, PWA manifest icons.
- The placeholder `emblem.svg` / `icon.svg` were removed; tests updated.

The emblem is blue-toned and is presented faithfully on both themes —
never recolored (per the design document: "Keep the official logo
unchanged").
