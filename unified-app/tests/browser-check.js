'use strict';
// Browser regression checks for the UNIFIED app (public website + Diary
// workspace on one origin):
//   - public pages at 360/390px in dark+light: masthead theme consistency,
//     nav collapse, contrast (the 2026-12-19 phone-screenshot defects)
//   - /app sign-in at 360/390px dark+light: contrast + screenshots
//   - signed-in dashboard walk at 360/390/768/1440 (bootstrap test admin)
//   - masthead flips Sign in -> Open my diary after real sign-in
//   - theme choice persists across / and /app (unified theme keys)
//   - ANY console error (incl. CSP violations) fails the run
// Self-contained: spawns the unified server on 127.0.0.1 with a throwaway
// database (fictional data only). Requires playwright-core + Chromium;
// skips cleanly when unavailable.
//
// Usage: node tests/browser-check.js [outdir]
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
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

const PORT = 18799;
const BASE = `http://127.0.0.1:${PORT}`;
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

async function lowContrastText(page) {
  return page.evaluate(() => {
    const out = [];
    const effBg = (el) => {
      let n = el;
      while (n) { const b = getComputedStyle(n).backgroundColor; if (b && b !== 'rgba(0, 0, 0, 0)' && b !== 'transparent') return b; n = n.parentElement; }
      return getComputedStyle(document.body).backgroundColor;
    };
    const lum2 = (rgb) => {
      const m = rgb.match(/[\d.]+/g).map(Number);
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
    };
    const ratio2 = (a, b) => { const [x, y] = [lum2(a), lum2(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    document.querySelectorAll('a, button, p, h1, h2, h3, li, label, td, span').forEach((el) => {
      const txt = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
      if (!txt) return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const s = getComputedStyle(el);
      if (s.visibility === 'hidden' || s.display === 'none') return;
      const rr = ratio2(s.color, effBg(el));
      if (rr < 4.5) out.push(`${el.tagName}.${el.className} "${txt.slice(0, 24)}" ${rr.toFixed(2)}`);
    });
    return out.slice(0, 8);
  });
}

async function bootstrap() {
  const cookies = {};
  async function req(method, url, body) {
    const headers = { 'Content-Type': 'application/json' };
    const cs = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    if (cs) headers.Cookie = cs;
    if (method !== 'GET' && cookies.wd_csrf) headers['x-wd-csrf'] = cookies.wd_csrf;
    const res = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    for (const sc of (res.headers.getSetCookie ? res.headers.getSetCookie() : [])) {
      const [pair] = sc.split(';'); const idx = pair.indexOf('=');
      const k = pair.slice(0, idx); const v = pair.slice(idx + 1);
      if (v === '') delete cookies[k]; else cookies[k] = v;
    }
    return res.json();
  }
  await req('GET', '/api/setup/status');
  const r = await req('POST', '/api/setup/bootstrap', {
    assembly_name: 'Toronto', timezone: 'America/Toronto',
    assembly_address: '190 Milvan Drive, Unit 3, Toronto, ON M9L 1Z9',
    admin_name: 'Mary Admin', admin_email: 'admin@test.local', admin_password: 'admin-password-1',
    pastor_name: 'Pastor Samuel', pastor_email: 'pastor@test.local', pastor_password: 'pastor-password-1',
  });
  if (!r.ok) throw new Error('bootstrap failed: ' + JSON.stringify(r));
}

async function main() {
  const pw = loadPlaywright();
  if (!pw) { console.log('SKIP browser-check: playwright-core not available'); return; }
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-unified-browser-'));
  const server = spawn('node', [path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DB_PATH: path.join(tmp, 'wccrm.db'), MAIL_TRANSPORT: 'log', ADMIN_PASSWORD: 'office-test-password' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const consoleErrors = [];
  try {
    for (let i = 0; i < 50; i++) {
      try { const r = await fetch(BASE + '/api/setup/status'); if (r.ok) break; } catch (_) {}
      await new Promise((r) => setTimeout(r, 200));
    }
    await bootstrap();

    const exe = process.env.CHROMIUM_PATH
      || `${process.env.HOME}/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome`;
    const browser = await pw.chromium.launch({ executablePath: fs.existsSync(exe) ? exe : undefined, args: ['--no-sandbox', '--no-proxy-server'] });
    const badResponses = [];
    const watch = (page, tag) => {
      page.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const text = msg.text();
        // The Diary SPA probes GET /api/auth/session on boot; anonymous
        // visitors get an expected 401 (that is how it knows to show the
        // sign-in form). Those resource-load messages are not CSP
        // violations or JS errors — every other console error fails,
        // and unexpected HTTP statuses are caught via badResponses.
        if (/Failed to load resource: the server responded with a status of 401/.test(text)) return;
        consoleErrors.push(`${tag}: ${text}`);
      });
      page.on('pageerror', (err) => consoleErrors.push(`${tag}: pageerror ${err.message}`));
      page.on('response', (res) => {
        const status = res.status();
        if (status < 400) return;
        // Expected anonymous probes on the sign-in screen: the session
        // check and the (optional pre-login) assembly list both 401.
        if (status === 401 && (res.url().includes('/api/auth/session') || res.url().includes('/api/assemblies'))) return;
        badResponses.push(`${tag}: ${status} ${res.url()}`);
      });
    };

    const pages = ['/', '/visit', '/about', '/services', '/contact'];
    for (const scheme of ['dark', 'light']) {
      for (const w of [390, 360]) {
        const ctx = await browser.newContext({
          viewport: { width: w, height: 844 }, colorScheme: scheme,
          deviceScaleFactor: 2, isMobile: true, hasTouch: true,
        });
        const page = await ctx.newPage();
        watch(page, `public ${scheme} ${w}`);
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
          const signinEl = document.querySelector('[data-signin-link]');
          return {
            masthead: cs('.masthead'), brandName: textProbe('.brand-name'), brandSub: textProbe('.brand-sub'),
            nav: cs('.site-nav'), menuBtn: cs('.menu-button'), mastheadH: document.querySelector('.masthead').getBoundingClientRect().height,
            plan: textProbe('.hero-actions .btn'), quiet: textProbe('.hero-actions .quiet-link'),
            assemblyLink: textProbe('.assembly-switch a'), bodyBg: getComputedStyle(document.body).backgroundColor,
            signin: signinEl ? signinEl.textContent : null,
            signinHref: signinEl ? signinEl.getAttribute('href') : null,
          };
        });
        const tag = `${scheme} ${w}px`;
        check(`${tag} masthead is the evergreen field`, probe.masthead.bg === 'rgb(11, 61, 52)', `${probe.masthead.bg} vs body ${probe.bodyBg}`);
        check(`${tag} brand name contrast >= 4.5`, ratio(probe.brandName.color, probe.brandName.bg) >= 4.5, ratio(probe.brandName.color, probe.brandName.bg).toFixed(2));
        check(`${tag} brand sub contrast >= 4.5`, ratio(probe.brandSub.color, probe.brandSub.bg) >= 4.5, ratio(probe.brandSub.color, probe.brandSub.bg).toFixed(2));
        check(`${tag} nav collapsed behind menu`, probe.nav.display === 'none');
        check(`${tag} menu button visible`, probe.menuBtn.display !== 'none' && probe.menuBtn.h >= 44);
        check(`${tag} masthead compact (<=120px)`, probe.mastheadH <= 120, `${Math.round(probe.mastheadH)}px`);
        check(`${tag} Plan your visit contrast >= 4.5`, ratio(probe.plan.color, probe.plan.bg) >= 4.5, ratio(probe.plan.color, probe.plan.bg).toFixed(2));
        check(`${tag} sermon link contrast >= 4.5`, ratio(probe.quiet.color, probe.quiet.bg) >= 4.5, ratio(probe.quiet.color, probe.quiet.bg).toFixed(2));
        check(`${tag} assembly switcher link contrast >= 4.5`, ratio(probe.assemblyLink.color, probe.assemblyLink.bg) >= 4.5, ratio(probe.assemblyLink.color, probe.assemblyLink.bg).toFixed(2));
        check(`${tag} signed-out masthead shows Sign in -> /app`, probe.signin && probe.signin.trim() === 'Sign in' && probe.signinHref === '/app', `${probe.signin} ${probe.signinHref}`);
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
        for (const p of pages) {
          await page.goto(BASE + p, { waitUntil: 'networkidle', timeout: 60000 });
          const bad = await lowContrastText(page);
          check(`${tag} ${p} no low-contrast text`, bad.length === 0, bad.join(' | '));
        }
        await ctx.close();
      }
    }

    // ---- /app sign-in: dark + light contrast ----
    for (const scheme of ['dark', 'light']) {
      for (const w of [390, 360]) {
        const ctx = await browser.newContext({
          viewport: { width: w, height: 844 }, colorScheme: scheme,
          deviceScaleFactor: 2, isMobile: true, hasTouch: true,
        });
        const page = await ctx.newPage();
        watch(page, `app-signin ${scheme} ${w}`);
        await page.goto(BASE + '/app', { waitUntil: 'networkidle', timeout: 60000 });
        await page.waitForSelector('#login-email', { timeout: 30000 });
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(OUT, `app-signin-${scheme}-${w}.png`) });
        const bad = await lowContrastText(page);
        check(`app sign-in ${scheme} ${w}px no low-contrast text`, bad.length === 0, bad.join(' | '));
        const churchHref = await page.evaluate(() => {
          const a = document.querySelector('.auth-church-link a') || document.querySelector('.church-link');
          return a ? a.getAttribute('href') : null;
        });
        check(`app sign-in ${scheme} ${w}px Church website link -> /`, churchHref === '/', String(churchHref));
        await ctx.close();
      }
    }

    // ---- signed-in walk: real UI sign-in, dashboard at 4 widths,
    //      masthead flip, theme persistence across / and /app ----
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light', deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    watch(page, 'signed-in walk');
    await page.goto(BASE + '/app', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForSelector('#login-email', { timeout: 30000 });
    await page.fill('#login-email', 'pastor@test.local');
    await page.fill('#login-password', 'pastor-password-1');
    await page.click('#login-submit');
    await page.waitForSelector('#shell:not([hidden])', { timeout: 30000 });
    await page.waitForTimeout(600);
    const dashText = await page.evaluate(() => document.querySelector('#main').textContent.trim().length);
    check('signed-in dashboard renders content', dashText > 20, `${dashText} chars`);
    for (const w of [360, 390, 768, 1440]) {
      await page.setViewportSize({ width: w, height: w >= 768 ? 900 : 844 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(OUT, `app-dashboard-${w}.png`) });
      const bad = await lowContrastText(page);
      check(`dashboard ${w}px no low-contrast text`, bad.length === 0, bad.join(' | '));
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      check(`dashboard ${w}px no horizontal overflow`, !overflow);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE + '/', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(600);
    const masthead = await page.evaluate(() => {
      const a = document.querySelector('[data-signin-link]');
      return a ? { text: a.textContent.trim(), href: a.getAttribute('href') } : null;
    });
    check('signed-in masthead shows Open my diary -> /app', masthead && masthead.text === 'Open my diary' && masthead.href === '/app', JSON.stringify(masthead));
    await page.screenshot({ path: path.join(OUT, 'home-signed-in-390.png') });

    // Theme persistence: choose dark on /, /app must open dark.
    // (Masthead toggle is hidden behind the mobile menu at 390px, so
    // click it via the DOM — the same handler the menu toggle uses.)
    await page.evaluate(() => document.querySelector('#theme-toggle').click());
    await page.waitForTimeout(200);
    const pubTheme = await page.evaluate(() => document.documentElement.dataset.theme);
    check('public toggle sets dark', pubTheme === 'dark', String(pubTheme));
    await page.goto(BASE + '/app', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#shell:not([hidden])', { timeout: 30000 });
    await page.waitForTimeout(400);
    const appTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    check('theme persists / -> /app (dark)', appTheme === 'dark', String(appTheme));
    await page.screenshot({ path: path.join(OUT, 'app-dashboard-dark-390.png') });
    await ctx.close();

    await browser.close();
    check('no console errors / CSP violations anywhere', consoleErrors.length === 0, consoleErrors.slice(0, 6).join(' | '));
    check('no unexpected HTTP errors (only anonymous session/assembly probes may 401)', badResponses.length === 0, badResponses.slice(0, 6).join(' | '));
    console.log(`\nBROWSER RESULT: ${pass} passed, ${fail} failed`);
    if (failures.length) console.log('Failures:', failures.join('; '));
    process.exitCode = fail ? 1 : 0;
  } finally {
    server.kill();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
main().catch((e) => { console.error('BROWSER CHECK ERROR', e); process.exitCode = 2; });
