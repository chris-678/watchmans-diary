'use strict';
// Browser regression checks for the 2026-12-19 dark-mode defects Chris
// screenshotted on his phone: masthead theme consistency, nav spacing /
// collapse, hero + assembly-switcher link visibility at 360/390px in BOTH
// themes. Requires playwright-core + a Chromium build; skips cleanly when
// unavailable (the node suite in website.test.js covers headers/contrast).
//
// Usage: BASE=http://127.0.0.1:8790 node tests/browser-check.js [outdir]
const fs = require('fs');
const path = require('path');

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_CORE_PATH,
    'playwright-core',
    '/tmp/wd-shots/node_modules/playwright-core',
  ].filter(Boolean);
  for (const c of candidates) { try { return require(c); } catch (_) { /* next */ } }
  return null;
}

const BASE = process.env.BASE || 'http://127.0.0.1:8790';
const OUT = process.argv[2] || path.join(__dirname, 'browser-check-out');
let pass = 0; let fail = 0; const failures = [];
function check(name, cond, extra = '') {
  if (cond) { pass += 1; console.log(`  PASS ${name}`); }
  else { fail += 1; failures.push(name); console.log(`  FAIL ${name} ${extra}`); }
}

function lum(rgb) {
  const m = rgb.match(/[\d.]+/g).map(Number);
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
}
function ratio(a, b) { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); }

async function main() {
  const pw = loadPlaywright();
  if (!pw) { console.log('SKIP browser-check: playwright-core not available'); return; }
  fs.mkdirSync(OUT, { recursive: true });
  const exe = process.env.CHROMIUM_PATH
    || `${process.env.HOME}/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome`;
  const browser = await pw.chromium.launch({ executablePath: fs.existsSync(exe) ? exe : undefined, args: ['--no-sandbox', '--no-proxy-server'] });
  const pages = ['/', '/visit', '/about', '/services', '/contact'];
  for (const scheme of ['dark', 'light']) {
    for (const w of [390, 360]) {
      const ctx = await browser.newContext({
        viewport: { width: w, height: 844 }, colorScheme: scheme,
        deviceScaleFactor: 2, isMobile: true, hasTouch: true,
      });
      const page = await ctx.newPage();
      await page.goto(BASE + '/', { waitUntil: 'networkidle', timeout: 60000 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(OUT, `home-${scheme}-${w}.png`) });
      const probe = await page.evaluate(() => {
        const cs = (sel) => {
          const el = document.querySelector(sel); if (!el) return null;
          const s = getComputedStyle(el); const r = el.getBoundingClientRect();
          return { color: s.color, bg: s.backgroundColor, display: s.display, w: r.width, h: r.height, x: r.x, y: r.y };
        };
        const effBg = (el) => {
          let n = el;
          while (n) { const b = getComputedStyle(n).backgroundColor; if (b && b !== 'rgba(0, 0, 0, 0)' && b !== 'transparent') return b; n = n.parentElement; }
          return getComputedStyle(document.body).backgroundColor;
        };
        const textProbe = (sel) => {
          const el = document.querySelector(sel); if (!el) return null;
          return { color: getComputedStyle(el).color, bg: effBg(el) };
        };
        return {
          masthead: cs('.masthead'), brandName: textProbe('.brand-name'), brandSub: textProbe('.brand-sub'),
          nav: cs('.site-nav'), menuBtn: cs('.menu-button'), mastheadH: document.querySelector('.masthead').getBoundingClientRect().height,
          plan: textProbe('.hero-actions .btn'), quiet: textProbe('.hero-actions .quiet-link'),
          assemblyLink: textProbe('.assembly-switch a'), bodyBg: getComputedStyle(document.body).backgroundColor,
        };
      });
      const tag = `${scheme} ${w}px`;
      check(`${tag} masthead bg matches body bg (theme-consistent)`, probe.masthead.bg === probe.bodyBg, `${probe.masthead.bg} vs ${probe.bodyBg}`);
      check(`${tag} brand name contrast >= 4.5`, ratio(probe.brandName.color, probe.brandName.bg) >= 4.5, ratio(probe.brandName.color, probe.brandName.bg).toFixed(2));
      check(`${tag} brand sub contrast >= 4.5`, ratio(probe.brandSub.color, probe.brandSub.bg) >= 4.5, ratio(probe.brandSub.color, probe.brandSub.bg).toFixed(2));
      check(`${tag} nav collapsed behind menu`, probe.nav.display === 'none');
      check(`${tag} menu button visible`, probe.menuBtn.display !== 'none' && probe.menuBtn.h >= 44);
      check(`${tag} masthead compact (<=120px)`, probe.mastheadH <= 120, `${Math.round(probe.mastheadH)}px`);
      check(`${tag} Plan your visit contrast >= 4.5`, ratio(probe.plan.color, probe.plan.bg) >= 4.5, ratio(probe.plan.color, probe.plan.bg).toFixed(2));
      check(`${tag} sermon link contrast >= 4.5`, ratio(probe.quiet.color, probe.quiet.bg) >= 4.5, ratio(probe.quiet.color, probe.quiet.bg).toFixed(2));
      check(`${tag} assembly switcher link contrast >= 4.5`, ratio(probe.assemblyLink.color, probe.assemblyLink.bg) >= 4.5, ratio(probe.assemblyLink.color, probe.assemblyLink.bg).toFixed(2));
      // open the menu: links must stack with spacing, >=44px tall, theme toggle present
      await page.click('#menu-button');
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(OUT, `menu-${scheme}-${w}.png`) });
      const menu = await page.evaluate(() => {
        const links = [...document.querySelectorAll('.nav-group a')].map((a) => {
          const r = a.getBoundingClientRect();
          return { t: a.textContent.trim(), x: r.x, y: r.y, w: r.width, h: r.height, color: getComputedStyle(a).color };
        });
        const tg = document.querySelector('.theme-toggle-menu');
        const tr = tg ? tg.getBoundingClientRect() : null;
        return { links, toggle: tr ? { h: tr.height, visible: tr.height > 0 } : null, navBg: getComputedStyle(document.querySelector('.site-nav')).backgroundColor };
      });
      check(`${tag} menu links stacked (distinct rows)`, menu.links.length >= 8 && menu.links[1].y > menu.links[0].y + 20);
      check(`${tag} menu links >=44px tall`, menu.links.every((l) => l.h >= 44));
      check(`${tag} menu link contrast >= 4.5`, ratio(menu.links[0].color, menu.navBg) >= 4.5, ratio(menu.links[0].color, menu.navBg).toFixed(2));
      check(`${tag} menu theme toggle present`, Boolean(menu.toggle && menu.toggle.visible && menu.toggle.h >= 44));
      // every public page: no invisible text (sampled elements with direct text)
      for (const p of pages) {
        await page.goto(BASE + p, { waitUntil: 'networkidle', timeout: 60000 });
        const bad = await page.evaluate(() => {
          const out = [];
          const effBg = (el) => {
            let n = el;
            while (n) { const b = getComputedStyle(n).backgroundColor; if (b && b !== 'rgba(0, 0, 0, 0)' && b !== 'transparent') return b; n = n.parentElement; }
            return getComputedStyle(document.body).backgroundColor;
          };
          const lum = (rgb) => {
            const m = rgb.match(/[\d.]+/g).map(Number);
            const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
            return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
          };
          const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
          document.querySelectorAll('a, button, p, h1, h2, h3, li, label, td, span').forEach((el) => {
            const txt = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
            if (!txt) return;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return;
            const s = getComputedStyle(el);
            if (s.visibility === 'hidden' || s.display === 'none') return;
            const rr = ratio(s.color, effBg(el));
            if (rr < 4.5) out.push(`${el.tagName}.${el.className} "${txt.slice(0, 24)}" ${rr.toFixed(2)}`);
          });
          return out.slice(0, 8);
        });
        check(`${tag} ${p} no low-contrast text`, bad.length === 0, bad.join(' | '));
      }
      await ctx.close();
    }
  }
  await browser.close();
  console.log(`\nBROWSER RESULT: ${pass} passed, ${fail} failed`);
  if (failures.length) console.log('Failures:', failures.join('; '));
  process.exitCode = fail ? 1 : 0;
}
main().catch((e) => { console.error('BROWSER CHECK ERROR', e); process.exitCode = 2; });
