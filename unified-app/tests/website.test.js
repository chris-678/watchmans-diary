'use strict';
// Website verification: schedule engine unit tests + full HTTP integration
// tests against a fixture content file with a pinned "now".
// Fixture scenario (now = Sat 2026-12-19 09:45 EST):
//   - Sunday Light Service on 2026-12-20 is CANCELLED (exception)
//   - Charismatic Hour on 2026-12-23 is MOVED to 19:00 (holiday exception)
//   - one past event (must disappear) and one future event
//   - a filled sermon feature slot
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('../src/schedule');

const PORT = 18795;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-web-'));
let pass = 0; let fail = 0; const failures = [];
function check(name, cond, extra = '') {
  if (cond) { pass += 1; console.log(`  PASS ${name}`); }
  else { fail += 1; failures.push(name); console.log(`  FAIL ${name} ${extra}`); }
}

// ---------- unit: schedule engine ----------
function unitTests() {
  console.log('— schedule engine —');
  const services = [
    { id: 'sunday-light', name: 'Sunday Light Service', assembly: 'toronto', recurrence: { type: 'weekly', weekday: 0 }, time: '10:00' },
    { id: 'charismatic-hour', name: 'Charismatic Hour', assembly: 'toronto', recurrence: { type: 'weekly', weekday: 3 }, time: '18:30' },
    { id: 'charismatic-night', name: 'Charismatic Night', assembly: 'toronto', recurrence: { type: 'monthly-nth', weekday: 5, nth: 3 }, time: '22:00' },
  ];
  const toronto = { slug: 'toronto', timezone: 'America/Toronto' };
  const sat = new Date('2026-12-19T14:45:00Z'); // Sat 09:45 EST

  let occ = S.nextService(services, [], sat, toronto);
  check('next service is Sunday Light Dec 20 10:00 EST', occ.service.id === 'sunday-light' && occ.instant.toISOString() === '2026-12-20T15:00:00.000Z', occ && occ.instant.toISOString());

  occ = S.nextService(services, [], new Date('2026-12-20T15:30:00Z'), toronto); // Sun 10:30 EST, service started
  check('after Sunday start, next is Charismatic Hour Wed Dec 23', occ.service.id === 'charismatic-hour' && occ.instant.toISOString() === '2026-12-23T23:30:00.000Z');

  occ = S.nextOccurrence(services[2], [], new Date('2026-12-01T12:00:00Z'), 'America/Toronto');
  check('Charismatic Night lands on 3rd Friday (Dec 18)', occ.localDate === '2026-12-18' && occ.instant.toISOString() === '2026-12-19T03:00:00.000Z', occ.localDate);
  occ = S.nextOccurrence(services[2], [], sat, 'America/Toronto');
  check('next Charismatic Night after Dec 19 is Jan 15 2027', occ.localDate === '2027-01-15', occ.localDate);

  occ = S.nextService(services, [{ service_id: 'sunday-light', date: '2026-12-20', type: 'cancelled', note: 'No service' }], sat, toronto);
  check('cancellation exception skips Dec 20 Sunday', occ.service.id === 'charismatic-hour' && occ.localDate === '2026-12-23');

  occ = S.nextOccurrence(services[1], [{ service_id: 'charismatic-hour', date: '2026-12-23', type: 'changed', time: '19:00', note: 'Christmas week' }], new Date('2026-12-21T12:00:00Z'), 'America/Toronto');
  check('holiday exception moves start to 19:00 with note', occ.instant.toISOString() === '2026-12-24T00:00:00.000Z' && occ.changed && occ.note === 'Christmas week');

  occ = S.nextService(services.map((s) => ({ ...s, assembly: 'regina' })), [], sat, { slug: 'regina', timezone: 'America/Regina' });
  check('timezone change shifts instant (Regina 16:00Z vs Toronto 15:00Z)', occ.instant.toISOString() === '2026-12-20T16:00:00.000Z', occ.instant.toISOString());

  occ = S.nextOccurrence({ ...services[0], timezone: 'America/St_Johns' }, [], sat, 'America/Toronto');
  check('service-level timezone override wins over assembly (St. John\'s NST = 13:30Z)', occ.instant.toISOString() === '2026-12-20T13:30:00.000Z', occ.instant.toISOString());
  check('override keeps 10:00 AM local wall time', S.fmtTime(occ.instant, 'America/St_Johns') === '10:00 AM');

  occ = S.nextOccurrence(services[0], [], new Date('2027-03-13T12:00:00Z'), 'America/Toronto');
  check('DST spring-forward: Mar 14 2027 10:00 EDT = 14:00Z', occ.instant.toISOString() === '2027-03-14T14:00:00.000Z', occ.instant.toISOString());

  const content = {
    services, service_exceptions: [],
    events: [
      { id: 'past', title: 'Past gathering', date: '2026-12-01', time: '19:00', assembly: 'toronto' },
      { id: 'future', title: 'Future gathering', date: '2027-01-09', time: '19:00', assembly: 'toronto' },
      { id: 'today', title: 'Today gathering', date: '2026-12-19', time: '08:00', assembly: 'toronto' },
    ],
  };
  const evs = S.upcomingEvents(content, sat, toronto);
  const titles = evs.map((e) => e.event.title);
  check('expired one-off event removed', !titles.includes('Past gathering'));
  check('future one-off event listed', titles.includes('Future gathering'));
  check('same-day event stays listed through its day', titles.includes('Today gathering'));
  check('Charismatic Night derived from service record', titles.includes('Charismatic Night'));
  check('events sorted by date', evs.every((e, i) => i === 0 || evs[i - 1].instant <= e.instant));
}

// ---------- integration ----------
async function main() {
  unitTests();
  console.log('— integration —');

  const real = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content.json'), 'utf8'));
  const fixture = JSON.parse(JSON.stringify(real));
  fixture.service_exceptions = [
    { service_id: 'sunday-light', date: '2026-12-20', type: 'cancelled', note: 'Christmas week — no Sunday service.' },
    { service_id: 'charismatic-hour', date: '2026-12-23', type: 'changed', time: '19:00', note: 'Christmas week gathering.' },
  ];
  fixture.events = [
    { id: 'past', title: 'Past Test Gathering', date: '2026-12-01', time: '19:00', assembly: 'toronto', about: 'Should not appear.' },
    { id: 'future', title: 'Future Test Gathering', date: '2027-01-09', time: '19:00', assembly: 'toronto', about: 'Should appear.' },
  ];
  fixture.sermon_feature = { title: 'Test Featured Message', speaker: 'Test Speaker', date: '2026-12-13', passage: 'Isaiah 49:5-6', duration: '42 min', url: 'https://www.youtube.com/@wccrmcanada' };
  const contentPath = path.join(tmp, 'content.json');
  fs.writeFileSync(contentPath, JSON.stringify(fixture));
  const draft = JSON.parse(JSON.stringify(fixture));
  draft.site.welcome_headline = 'Draft Welcome Headline';
  const draftPath = path.join(tmp, 'content.draft.json');
  fs.writeFileSync(draftPath, JSON.stringify(draft));

  const server = spawn('node', [path.join(__dirname, '..', 'src', 'server.js')], {
    env: {
      ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DB_PATH: path.join(tmp, 'web.db'),
      ADMIN_PASSWORD: 'office-test-password', CONTENT_PATH: contentPath, DRAFT_PATH: draftPath,
      PREVIEW_TOKEN: 'preview-test-token', SITE_NOW: '2026-12-19T14:45:00Z',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    for (let i = 0; i < 50; i++) {
      try {
        const r = await fetch(BASE + '/');
        if (r.ok && (await r.text()).includes('Watchman Catholic Charismatic Renewal Movement')) break;
      } catch (_) {}
      await new Promise((r) => setTimeout(r, 200));
    }
    const pages = ['/', '/visit', '/about', '/assemblies', '/services', '/events', '/sermons', '/give', '/contact', '/privacy'];
    const bodies = {};
    for (const p of pages) {
      const r = await fetch(BASE + p);
      bodies[p] = await r.text();
      check(`GET ${p} → 200`, r.status === 200);
      check(`${p} has title + meta description`, /<title>.+<\/title>/.test(bodies[p]) && /name="description"/.test(bodies[p]));
      check(`${p} canonical is extensionless`, bodies[p].includes(`rel="canonical" href="https://wccrm.skillzversity.com${p === '/' ? '/' : p}"`));
    }
    const home = bodies['/'];
    check('home carries tagline', home.includes('A place where God has placed His name'));
    check('home headline is the welcome', home.includes('Come <em>worship</em> with us.'));
    check('home primary action plans a visit', home.includes('Plan your visit') && home.includes('href="/visit"'));
    check('home quiet YouTube link is honest (no invented sermon)', home.includes('Watch messages on YouTube'));
    check('next-service block: cancelled Sunday skipped, moved Wednesday shown', home.includes('Charismatic Hour') && home.includes('Wednesday, December 23 · 7:00 PM'));
    check('cancellation notice shown to visitors', home.includes('There will be no Sunday Light Service on Sunday, December 20'));
    check('next service shows Toronto address + directions', home.includes('190 Milvan Drive, Unit 3, Toronto, ON M9L 1Z9') && home.includes('Get directions'));
    check('sermon feature slot renders when filled', home.includes('Test Featured Message') && home.includes('Isaiah 49:5-6'));
    check('coming up: future event present, past event gone', home.includes('Future Test Gathering') && !home.includes('Past Test Gathering'));
    check('coming up: Charismatic Night computed (Jan 15)', home.includes('Friday, January 15'));
    check('prayer form present with permission checkbox', home.includes('id="prayer-form"') && home.includes('id="pf-permission"'));
    check('prayer section states who receives it', home.includes('church office'));
    check('home has main landmark + skip link', home.includes('<main id="main">') && home.includes('Skip to content'));
    check('home has og tags', home.includes('og:title') && home.includes('og:image'));
    check('no placeholder emblem apology on home', !home.includes('Placeholder emblem') && !home.includes('placeholder pending'));
    check('footer credits official logo', home.includes('official logo of the Watchman Catholic Charismatic Renewal Movement'));
    check('official logo in masthead + favicon + og image', home.includes('/logo.png') && home.includes('/logo-on-dark.png') && home.includes('favicon-32.png') && home.includes('/og-image.png'));
    check('quiet Sign in link to diary', home.includes('data-signin-link') && home.includes('href="/app"') && !home.includes('diary.skillzversity.com'));
    check('mobile menu button is accessible', home.includes('aria-expanded="false"') && home.includes('aria-controls="site-nav"'));
    check('theme toggle present', home.includes('id="theme-toggle"'));
    check('fonts preloaded', home.includes('/fonts/newsreader-latin.woff2') && home.includes('/fonts/sourcesans3-latin.woff2'));

    // structured data
    const ld = [...home.matchAll(/<script type="application\/ld\+json">(.+?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const church = ld.find((g) => g['@type'] === 'Church');
    check('JSON-LD Church present with Toronto address', Boolean(church) && church.address && church.address.streetAddress.includes('190 Milvan'));
    const ev = ld.find((g) => g['@type'] === 'Event' && g.name === 'Charismatic Hour');
    check('JSON-LD Event matches computed next service', Boolean(ev) && ev.startDate === '2026-12-24T00:00:00.000Z', ev && ev.startDate);

    check('about carries five-fold vision (typos fixed)', bodies['/about'].includes('riches therein') && !bodies['/about'].includes('abd the riched'));
    check('about has beliefs/leadership/ministries anchors', ['id="beliefs"', 'id="leadership"', 'id="ministries"'].every((a) => bodies['/about'].includes(a)));
    check('about names Toronto contact without invented title', bodies['/about'].includes('John I. Madu') && !/Pastor John/.test(bodies['/about']));
    check('visit page: no registration required', bodies['/visit'].includes('No registration is required'));
    check('visit page: unverified items are invitations, not facts', bodies['/visit'].includes('please contact us before you come'));
    check('assemblies list Toronto address', bodies['/assemblies'].includes('190 Milvan Drive'));
    check('assemblies phones are tap-to-call links', bodies['/assemblies'].includes('href="tel:+14168719194"'));
    check('assemblies page marks Toronto as primary', bodies['/assemblies'].includes('primarily serves the Toronto assembly'));
    check('services list all three gatherings', ['Sunday Light Service', 'Charismatic Hour', 'Charismatic Night'].every((s) => bodies['/services'].includes(s)));
    check('services page shows next dates', bodies['/services'].includes('Next:'));
    check('events page: expired removed', !bodies['/events'].includes('Past Test Gathering') && bodies['/events'].includes('Future Test Gathering'));
    check('sermons page shows feature + channels', bodies['/sermons'].includes('Test Featured Message') && bodies['/sermons'].includes('Watch on YouTube'));
    check('give links to verified CanadaHelps charity page', bodies['/give'].includes('canadahelps.org/en/charities/watchman-catholic-charismatic-renewal-movement-wccrm'));
    check('give processes no payments on-site', !/card number|checkout/i.test(bodies['/give']));
    check('give BN matches CanadaHelps charity', bodies['/give'].includes('862939550RR0001'));
    check('privacy names DPO', bodies['/privacy'].includes('Godswill Ezeorah') && bodies['/privacy'].includes('it@cwccrm.ca'));
    check('contact table renders from content (Riddell spelling)', bodies['/contact'].includes('Riddell Centre') && !bodies['/contact'].includes('Ridell Center'));
    check('contact form marks required fields', bodies['/contact'].includes('Fields marked * are required'));
    check('contact form has permission checkbox', bodies['/contact'].includes('id="cf-permission"'));

    // assets
    const css = await (await fetch(BASE + '/styles.css')).text();
    check('CSS declares both font families', css.includes('Newsreader') && css.includes('Source Sans 3'));
    check('CSS has dark mode + reduced motion', css.includes('[data-theme="dark"]') && css.includes('prefers-reduced-motion'));
    const font = await fetch(BASE + '/fonts/newsreader-latin.woff2');
    check('font file serves as woff2', font.status === 200 && (font.headers.get('content-type') || '').includes('font/woff2'));
    const siteJs = await (await fetch(BASE + '/site.js')).text();
    check('session-check client code present (defensive)', siteJs.includes('session-check') && siteJs.includes('Open my diary') && siteJs.includes('catch'));
    check('session-check is same-origin in unified app', siteJs.includes("fetch('/api/session-check'") && !siteJs.includes('diary.skillzversity.com'));
    check('session-check reads signed_in boolean', siteJs.includes('signed_in'));
    check('theme toggle writes both device keys (unified theme)', siteJs.includes("'wccrm-theme'") && siteJs.includes("'wd-theme'"));
    const arch = await fetch(BASE + '/arch.svg');
    check('arch artwork serves', arch.status === 200);

    // internal link crawl
    const hrefs = new Set();
    for (const html of Object.values(bodies)) {
      for (const m of html.matchAll(/href="([^"#]+)"/g)) {
        const h = m[1];
        if (!h.startsWith('http') && !h.startsWith('mailto:') && !h.startsWith('tel:')) hrefs.add(h.startsWith('/') ? h : '/' + h);
      }
    }
    for (const h of hrefs) {
      const r = await fetch(BASE + h);
      check(`internal link ${h} resolves`, r.status === 200, `status ${r.status}`);
    }

    const sm = await fetch(BASE + '/sitemap.xml');
    const smText = await sm.text();
    check('sitemap serves extensionless URLs incl /visit', sm.status === 200 && smText.includes('/visit') && !smText.includes('.html'));
    const rbText = await (await fetch(BASE + '/robots.txt')).text();
    check('robots.txt excludes admin', rbText.includes('Disallow: /admin'));
    const nf = await fetch(BASE + '/no-such-page');
    check('404 has its own title', nf.status === 404 && (await nf.text()).includes('Page not found — WCCRM Canada'));

    // clean URLs canonical; .html 301s to them
    for (const name of ['visit', 'about', 'assemblies', 'services', 'events', 'sermons', 'give', 'contact', 'privacy']) {
      const cr = await fetch(BASE + '/' + name + '.html', { redirect: 'manual' });
      check(`/${name}.html 301s to /${name}`, cr.status === 301 && cr.headers.get('location') === `/${name}`, `status ${cr.status} loc ${cr.headers.get('location')}`);
      const crs = await fetch(BASE + '/' + name + '/', { redirect: 'manual' });
      check(`/${name}/ 301s to /${name}`, crs.status === 301 && crs.headers.get('location') === `/${name}`);
      const ok = await fetch(BASE + '/' + name);
      check(`/${name} serves 200 directly`, ok.status === 200);
    }
    const idx = await fetch(BASE + '/index.html', { redirect: 'manual' });
    check('/index.html 301s home', idx.status === 301 && idx.headers.get('location') === '/');
    const unknown = await fetch(BASE + '/no-such-clean', { redirect: 'manual' });
    check('unknown clean URL still 404s', unknown.status === 404);

    // assembly switching coherence
    const sw = await fetch(BASE + '/?assembly=calgary', { redirect: 'manual' });
    const setCookie = (sw.headers.getSetCookie() || []).join(';');
    check('assembly switch sets cookie + returns to clean URL', sw.status === 302 && setCookie.includes('wccrm_assembly=calgary') && sw.headers.get('location') === '/');
    const cal = await (await fetch(BASE + '/', { headers: { Cookie: 'wccrm_assembly=calgary' } })).text();
    check('Calgary view: identity + contact + honest venue together', cal.includes('Calgary assembly') && cal.includes('Timothy Ohanekwu') && cal.includes('Call for current venue'));
    check('Calgary view: no Toronto next-service leak', !cal.includes('Next service — Toronto assembly'));
    check('Calgary view: footer follows assembly', cal.includes('Calgary assembly · Call for current venue'));
    const calVisit = await (await fetch(BASE + '/visit', { headers: { Cookie: 'wccrm_assembly=calgary' } })).text();
    check('Calgary visit page: call-for-times, no invented schedule', calVisit.includes('Timothy Ohanekwu') && !calVisit.includes('Sunday Light Service</h3>'));
    const reg = await (await fetch(BASE + '/', { headers: { Cookie: 'wccrm_assembly=regina' } })).text();
    check('Regina view: venue + contact together', reg.includes('Riddell Centre') && reg.includes('Anthony Chukwualuka Okpala'));

    // draft preview
    const badPreview = await (await fetch(BASE + '/?preview=1&token=wrong')).text();
    check('preview with wrong token serves live content', badPreview.includes('Come <em>worship</em> with us.') && !badPreview.includes('Previewing draft'));
    const goodPreview = await (await fetch(BASE + '/?preview=1&token=preview-test-token')).text();
    check('preview with token serves draft + banner + noindex', goodPreview.includes('Draft Welcome Headline') && goodPreview.includes('Previewing draft content') && goodPreview.includes('noindex'));

    // forms: contact + prayer permission handling
    let r = await fetch(BASE + '/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Test Visitor', email: 'visitor@test.local', topic: 'Planning a visit', message: 'I would like to visit this Sunday.', permission: true }) });
    let j = await r.json();
    check('contact message accepted', j.ok === true, JSON.stringify(j));
    r = await fetch(BASE + '/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '', email: 'bad', message: '' }) });
    check('invalid contact rejected', r.status === 400);
    r = await fetch(BASE + '/api/prayer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Please pray for my family.', permission: false }) });
    j = await r.json();
    check('prayer with message only (no name/contact) accepted', j.ok === true, JSON.stringify(j));
    r = await fetch(BASE + '/api/prayer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Prayer Friend', contact: 'friend@test.local', message: 'Please pray for healing.', permission: true }) });
    j = await r.json();
    check('prayer with permission accepted', j.ok === true);
    r = await fetch(BASE + '/api/prayer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: '' }) });
    check('empty prayer rejected', r.status === 400);

    // admin view
    r = await fetch(BASE + '/admin');
    const loginHtml = await r.text();
    check('admin requires sign-in', loginHtml.includes('Office sign-in'));
    check('admin sign-in is phone-ready (viewport + charset)', loginHtml.includes('name="viewport"') && loginHtml.includes('charset="utf-8"'));
    r = await fetch(BASE + '/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'password=wrong', redirect: 'manual' });
    check('wrong office password rejected', r.status === 401);
    r = await fetch(BASE + '/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'password=office-test-password', redirect: 'manual' });
    const cookie = (r.headers.getSetCookie() || []).map((c) => c.split(';')[0]).join('; ');
    check('office sign-in works', r.status === 302 && cookie.includes('wd_site_admin'));
    r = await fetch(BASE + '/admin', { headers: { Cookie: cookie } });
    const adminHtml = await r.text();
    check('stored contact message visible in admin view', adminHtml.includes('Test Visitor') && adminHtml.includes('visit this Sunday'));
    check('prayer stored as prayer kind', adminHtml.includes('Prayer request') && adminHtml.includes('pray for my family'));
    check('no-permission prayer flagged do-not-follow-up', adminHtml.includes('No follow-up permission — do not add to follow-up list'));
    check('permissioned messages flagged yes', adminHtml.includes('Follow-up permission: yes'));
    check('anonymous prayer stored without inventing a name', adminHtml.includes('(name not given)'));
    const idMatch = adminHtml.match(/\/admin\/messages\/([0-9a-f-]+)\/read/);
    check('mark-read action present', Boolean(idMatch));
    if (idMatch) {
      await fetch(BASE + `/admin/messages/${idMatch[1]}/read`, { method: 'POST', headers: { Cookie: cookie }, redirect: 'manual' });
      r = await fetch(BASE + '/admin', { headers: { Cookie: cookie } });
      check('message marked read', (await r.text()).includes('2 new'));
    }

    // ---- regression: stale-cache + dark-mode defects (Chris's 2026-12-19 phone screenshot) ----
    // Root cause was new HTML paired with a pre-redesign stylesheet cached
    // under an unversioned URL. These checks pin the fix in place.
    r = await fetch(BASE + '/');
    const homeHtml = await r.text();
    check('stylesheet URL is content-versioned', /href="\/styles\.css\?v=[0-9a-f]{10}"/.test(homeHtml));
    check('site.js URL is content-versioned', /src="\/site\.js\?v=[0-9a-f]{10}"/.test(homeHtml));
    check('color-scheme meta present (UA knows page supports dark)', homeHtml.includes('<meta name="color-scheme" content="light dark">'));
    check('theme-init is external + versioned (CSP script-src self)', /src="\/theme-init\.js\?v=[0-9a-f]{10}"/.test(homeHtml) && !homeHtml.includes('<script>(function'));
    check('no inline style attributes (CSP style-src self)', !/ style="/.test(homeHtml));
    check('public CSP: script-src self, no unsafe-inline', (r.headers.get('content-security-policy') || '').includes("script-src 'self'") && !(r.headers.get('content-security-policy') || '').includes('unsafe-inline'));
    check('common security headers on public pages', r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('x-frame-options') === 'DENY' && r.headers.get('referrer-policy') === 'no-referrer');
    const ti = await (await fetch(BASE + '/theme-init.js')).text();
    check('public theme-init reads wccrm-theme then wd-theme', ti.indexOf('wccrm-theme') > -1 && ti.indexOf('wccrm-theme') < ti.indexOf('wd-theme'));
    check('mobile menu carries a theme toggle', homeHtml.includes('theme-toggle theme-toggle-menu'));
    const etag = r.headers.get('etag');
    check('HTML carries ETag + must-revalidate', Boolean(etag) && (r.headers.get('cache-control') || '').includes('must-revalidate'));
    r = await fetch(BASE + '/', { headers: { 'If-None-Match': etag } });
    check('HTML revalidation returns 304', r.status === 304);
    const cssUrl = (homeHtml.match(/\/styles\.css\?v=[0-9a-f]{10}/) || [])[0];
    r = await fetch(BASE + cssUrl);
    check('versioned CSS is immutable for a year', (r.headers.get('cache-control') || '').includes('immutable'));
    r = await fetch(BASE + '/styles.css');
    check('unversioned CSS revalidates (never pins stale bytes)', (r.headers.get('cache-control') || '').includes('must-revalidate'));
    // Contrast: every text token pairing must meet WCAG AA (4.5:1) in BOTH themes.
    const cssText = fs.readFileSync(path.join(__dirname, '..', 'public', 'styles.css'), 'utf8');
    const lum = (hex) => {
      const c = hex.replace('#', '');
      const rgb = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
      return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    const tokensIn = (block) => {
      const t = {};
      for (const m of block.matchAll(/(--[\w-]+):(#[0-9A-Fa-f]{6})/g)) t[m[1]] = m[2];
      return t;
    };
    const lightBlock = cssText.match(/:root\{([\s\S]*?)\n\}/)[1];
    const darkBlock = cssText.match(/:root\[data-theme="dark"\]\{([\s\S]*?)\n\}/)[1];
    const pairs = [['--ink', '--bg'], ['--muted', '--bg'], ['--evergreen', '--bg'], ['--brass', '--bg'],
      ['--evergreen-ink', '--evergreen'], ['--ink', '--surface'], ['--muted', '--surface-2'],
      ['--ink', '--surface-2'], ['--brick', '--surface'], ['--evergreen', '--surface']];
    for (const [label, block] of [['light', lightBlock], ['dark', darkBlock]]) {
      const t = tokensIn(block);
      for (const [fg, bg] of pairs) {
        const rr = ratio(t[fg], t[bg]);
        check(`contrast ${label} ${fg} on ${bg} >= 4.5 (${rr.toFixed(2)})`, rr >= 4.5);
      }
    }
    check('CSS declares color-scheme in both themes', cssText.includes('color-scheme:light') && cssText.includes('color-scheme:dark'));
    check('masthead is the evergreen field in both themes', /\.masthead\{[^}]*background:var\(--ever\)[^}]*color:var\(--on-ever\)/.test(cssText) && cssText.includes('--ever:#0B3D34') && cssText.includes('--gold:#D9A441'));
    check('mobile nav collapses behind menu (no inline crammed links)', /@media \(max-width:820px\)\{[\s\S]*?\.site-nav\{display:none\}/.test(cssText));

    console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
    if (failures.length) console.log('Failures:', failures.join('; '));
    process.exitCode = fail ? 1 : 0;
  } finally {
    server.kill();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
main().catch((e) => { console.error('TEST ERROR', e); process.exitCode = 2; });
