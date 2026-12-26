'use strict';
// Screenshot + accessibility proof for the WhatsApp layer (fictional demo DB).
// Seeds a fresh demo database, serves the prepared app locally, signs in as
// Ruth (missionary) and Pastor Samuel, and captures: WhatsApp cadence,
// composer modal, person WhatsApp card (eligible + blocked), pastor home
// counts, template editor — at 390/1440 in light and dark. Fails on console
// errors, horizontal overflow, or text contrast below WCAG AA 4.5:1.
//
// Usage: PLAYWRIGHT_CORE_PATH=<path> CHROMIUM_PATH=<path> node scripts/shots-whatsapp.js [outdir]
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 18796;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = process.argv[2] || path.join(__dirname, '..', '..', 'screenshots');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-wa-shots-'));
const DB = path.join(tmp, 'demo.db');

let pass = 0; let fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass += 1; console.log(`  PASS ${name}`); }
  else { fail += 1; console.log(`  FAIL ${name} ${extra}`); }
}

function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_CORE_PATH, 'playwright-core', '/tmp/wd-shots/node_modules/playwright-core'].filter(Boolean);
  for (const c of candidates) { try { return require(c); } catch (_) { /* next */ } }
  return null;
}

async function lowContrastText(page) {
  return page.evaluate(() => {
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
    document.querySelectorAll('a, button, p, h1, h2, h3, li, label, td, span, textarea, select').forEach((el) => {
      const txt = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
      if (!txt) return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const s = getComputedStyle(el);
      if (s.visibility === 'hidden' || s.display === 'none') return;
      const [x, y] = [lum(s.color), lum(effBg(el))].sort((a, b) => b - a);
      const ratio = (x + 0.05) / (y + 0.05);
      if (ratio < 4.5) out.push(`${el.tagName}.${el.className} "${txt.slice(0, 28)}" ${ratio.toFixed(2)}`);
    });
    return out.slice(0, 8);
  });
}

async function main() {
  const pw = loadPlaywright();
  if (!pw) { console.log('playwright-core unavailable; skipping screenshots'); return; }
  fs.mkdirSync(OUT, { recursive: true });
  const seedOut = execFileSync('node', [path.join(__dirname, 'seed-demo.js'), DB, '18797'], { encoding: 'utf8' });
  const seed = JSON.parse(seedOut);
  const server = spawn('node', [path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DB_PATH: DB, MAIL_TRANSPORT: 'log' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    for (let i = 0; i < 50; i++) {
      try { const r = await fetch(BASE + '/api/setup/status'); if (r.ok) break; } catch (_) { /* wait */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    const exe = process.env.CHROMIUM_PATH || path.join(os.homedir(), '.cache/ms-playwright/chromium-1260/chrome-linux64/chrome');
    const browser = await pw.chromium.launch({ executablePath: fs.existsSync(exe) ? exe : undefined, args: ['--no-sandbox', '--no-proxy-server'] });
    const consoleErrors = [];
    async function newPage(width, height, theme) {
      const ctx = await browser.newContext({ viewport: { width, height } });
      const page = await ctx.newPage();
      page.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        // Pre-login boot probes /api/auth/session and logs a 401 resource
        // error by design (existing Diary behaviour, not this layer).
        if (/401 \(Unauthorized\)/.test(msg.text())) return;
        consoleErrors.push(msg.text());
      });
      page.on('pageerror', (e) => consoleErrors.push(String(e)));
      await page.addInitScript((t) => {
        try { localStorage.setItem('wccrm-theme', t); localStorage.setItem('wd-theme', t); } catch (_) { /* ignore */ }
      }, theme);
      return { ctx, page };
    }
    async function signIn(page, email) {
      await page.goto(BASE + '/app', { waitUntil: 'networkidle' });
      await page.fill('#login-email', email).catch(async () => {
        await page.locator('input[type="email"]').first().fill(email);
      });
      await page.locator('input[type="password"]').first().fill(seed.logins.password);
      await page.locator('button[type="submit"]').first().click();
      await page.waitForTimeout(900);
    }
    async function shot(page, name) {
      await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: false });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(`${name}: no horizontal overflow`, overflow <= 1, `overflow=${overflow}`);
      const low = await lowContrastText(page);
      check(`${name}: WCAG AA contrast`, low.length === 0, low.join(' | '));
    }

    for (const theme of ['light', 'dark']) {
      for (const [w, h, label] of [[390, 844, '390'], [1440, 900, '1440']]) {
        const { ctx, page } = await newPage(w, h, theme);
        await signIn(page, seed.logins.ruth);
        await page.goto(BASE + '/app#/whatsapp', { waitUntil: 'networkidle' });
        await page.waitForTimeout(700);
        await shot(page, `cadence-${label}-${theme}`);
        // Composer modal from cadence
        const waBtn = page.locator('[data-wa-open]').first();
        if (await waBtn.count()) {
          await waBtn.click();
          await page.waitForTimeout(700);
          const preview = await page.locator('#wa-preview').inputValue().catch(() => '');
          check(`composer preview rendered ${label} ${theme}`, /Funmi|Tunde|Yemi/.test(preview) && preview.includes('WCCRM'), preview.slice(0, 80));
          const href = await page.locator('#wa-open-link').getAttribute('href');
          check(`wa.me link present ${label} ${theme}`, Boolean(href) && href.startsWith('https://wa.me/'), href || '');
          await shot(page, `composer-${label}-${theme}`);
          await page.keyboard.press('Escape').catch(() => {});
          await page.locator('#wa-cancel').click().catch(() => {});
        }
        // Person card: eligible (Funmi) — scroll WhatsApp card into view
        await page.goto(`${BASE}/app#/people/${seed.people.funmi}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(700);
        await page.locator('#person-whatsapp').scrollIntoViewIfNeeded().catch(() => {});
        await page.waitForTimeout(300);
        await shot(page, `person-eligible-${label}-${theme}`);
        await ctx.close();
      }
    }

    // Blocked state + pastor surfaces (390 light/dark, 1440 light)
    for (const [w, h, label, theme] of [[390, 844, '390', 'light'], [390, 844, '390', 'dark'], [1440, 900, '1440', 'light']]) {
      const { ctx, page } = await newPage(w, h, theme);
      await signIn(page, seed.logins.pastor);
      await shot(page, `pastor-home-${label}-${theme}`);
      await page.goto(`${BASE}/app#/people/${seed.people.blessing}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(700);
      await page.locator('#person-whatsapp').scrollIntoViewIfNeeded().catch(() => {});
      await page.waitForTimeout(300);
      const blockedText = await page.locator('#person-whatsapp').innerText().catch(() => '');
      check(`opted-out blocked state visible ${label} ${theme}`, /asked not to be messaged/.test(blockedText), blockedText.slice(0, 100));
      await shot(page, `person-blocked-${label}-${theme}`);
      await page.goto(BASE + '/app#/whatsapp-templates', { waitUntil: 'networkidle' });
      await page.waitForTimeout(700);
      await shot(page, `templates-${label}-${theme}`);
      await ctx.close();
    }

    check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
    await browser.close();
  } finally {
    server.kill();
  }
  console.log(`\nScreenshot/a11y proof: ${pass} passed, ${fail} failed; images in ${OUT}`);
  if (fail) process.exit(1);
}

main().catch((e) => { console.error('SHOTS ERROR:', e); process.exit(1); });
