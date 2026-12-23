'use strict';
// WCCRM Canada public website — lightweight server (Node 22+, zero dependencies).
//
// Pages render from templates/ + content.json (CMS-lite). Services, events
// and assemblies are structured records; the next-service block, Visit page,
// footer and structured data are all computed from them (see src/schedule.js).
// Contact and prayer messages are stored in SQLite for office review; no
// email is sent by this server and prayer text never leaves the inbox.
//
// Draft preview: copy content.json to content.draft.json and open any page
// with ?preview=1&token=<PREVIEW_TOKEN> (env). Preview responses are noindex.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const S = require('./schedule');

const ROOT = path.join(__dirname, '..');
const cfg = {
  PORT: Number(process.env.PORT || 8790),
  HOST: process.env.HOST || '127.0.0.1',
  DB_PATH: process.env.DB_PATH || path.join(ROOT, 'data', 'website.db'),
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || '',
  COOKIE_SECURE: process.env.COOKIE_SECURE === '1',
  SITE_URL: (process.env.SITE_URL || 'https://wccrm.skillzversity.com').replace(/\/$/, ''),
  CONTENT_PATH: process.env.CONTENT_PATH || path.join(ROOT, 'content.json'),
  DRAFT_PATH: process.env.DRAFT_PATH || path.join(ROOT, 'content.draft.json'),
  PREVIEW_TOKEN: process.env.PREVIEW_TOKEN || '',
  SITE_NOW: process.env.SITE_NOW || '', // test hook: pin "now" (ISO string)
};

fs.mkdirSync(path.dirname(cfg.DB_PATH), { recursive: true });
const db = new DatabaseSync(cfg.DB_PATH);
db.exec(`CREATE TABLE IF NOT EXISTS contact_messages (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT,
  topic TEXT, message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL
);`);
// Migrations: message kind + explicit follow-up permission (prayer/contact).
const cols = db.prepare('PRAGMA table_info(contact_messages)').all().map((c) => c.name);
if (!cols.includes('kind')) db.exec("ALTER TABLE contact_messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'contact'");
if (!cols.includes('follow_up_permission')) db.exec('ALTER TABLE contact_messages ADD COLUMN follow_up_permission INTEGER NOT NULL DEFAULT 0');
const adminSessions = new Map(); // token -> expiry

function loadContent(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
let content = loadContent(cfg.CONTENT_PATH);
setInterval(() => { try { content = loadContent(cfg.CONTENT_PATH); } catch (_) { /* keep last good */ } }, 30_000).unref();

function nowDate() { return cfg.SITE_NOW ? new Date(cfg.SITE_NOW) : new Date(); }

const esc = (v) => String(v === null || v === undefined ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- asset versioning ----------
// Every CSS/JS/SVG/font URL carries a content hash (?v=…). HTML revalidates
// on every load (ETag + must-revalidate), so a redeploy can never pair new
// HTML with a stale cached stylesheet — the failure Chris's phone showed on
// 2026-12-19 (pre-redesign CSS cached for 4h under an unversioned URL).
const ASSET_FILES = ['styles.css', 'site.js', 'contact.js', 'prayer.js', 'emblem.svg', 'arch.svg',
  'fonts/newsreader-latin.woff2', 'fonts/newsreader-italic-latin.woff2',
  'fonts/sourcesans3-latin.woff2', 'fonts/sourcesans3-italic-latin.woff2'];
const assetHash = new Map();
for (const rel of ASSET_FILES) {
  try {
    const buf = fs.readFileSync(path.join(ROOT, 'public', rel));
    assetHash.set('/' + rel, crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10));
  } catch (_) { /* asset absent: leave unversioned */ }
}
function versionAssets(html) {
  let out = html;
  for (const [p, h] of assetHash) out = out.split(`"${p}"`).join(`"${p}?v=${h}"`);
  return out;
}
function etagFor(body) {
  return '"' + crypto.createHash('sha256').update(body).digest('hex').slice(0, 16) + '"';
}

function telHref(phone) {
  const digits = String(phone).replace(/\D/g, '');
  return 'tel:+' + (digits.length === 10 ? '1' + digits : digits);
}
function telLink(phone) { return `<a href="${telHref(phone)}">${esc(phone)}</a>`; }
function ordinal(n) { return ['1st', '2nd', '3rd', '4th', '5th'][n - 1] || `${n}th`; }
function recurrenceLabel(rec) {
  if (!rec) return '';
  if (rec.type === 'weekly') return `Every ${S.WEEKDAYS[rec.weekday]}`;
  if (rec.type === 'monthly-nth') return `Every ${ordinal(rec.nth)} ${S.WEEKDAYS[rec.weekday]}`;
  return '';
}
function timeLabel(time) {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
}

// ---------- request context: assembly + content (draft-aware) ----------
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
function primaryAssembly(c) { return c.assemblies.find((a) => a.primary) || c.assemblies[0]; }
function resolveAssembly(c, req) {
  const slug = parseCookies(req).wccrm_assembly;
  return c.assemblies.find((a) => a.slug === slug) || primaryAssembly(c);
}
function isPreview(url) {
  if (!cfg.PREVIEW_TOKEN || url.searchParams.get('preview') !== '1') return false;
  const given = url.searchParams.get('token') || '';
  return given.length === cfg.PREVIEW_TOKEN.length
    && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(cfg.PREVIEW_TOKEN));
}
function contextFor(req, url) {
  let c = content; let preview = false;
  if (isPreview(url)) {
    try { c = loadContent(cfg.DRAFT_PATH); preview = true; } catch (_) { /* no draft file: serve live */ }
  }
  return { content: c, assembly: resolveAssembly(c, req), now: nowDate(), preview };
}

// ---------- schedule-derived render pieces ----------
function exceptionNotices(ctx) {
  const { content: c, assembly, now } = ctx;
  const today = S.zonedParts(now, assembly.timezone);
  const horizon = S.dateKey({ year: today.year, month: today.month, day: today.day });
  const out = [];
  for (const ex of c.service_exceptions || []) {
    const svc = (c.services || []).find((s) => s.id === ex.service_id);
    if (!svc || (svc.assembly && svc.assembly !== assembly.slug)) continue;
    const [y, m, d] = ex.date.split('-').map(Number);
    const instant = S.wallToInstant({ year: y, month: m, day: d, hour: 12 }, assembly.timezone);
    const days = Math.round((instant - now) / 86400000);
    if (ex.date < horizon || days > 21) continue;
    const when = S.fmtDate(instant, assembly.timezone);
    if (ex.type === 'cancelled') out.push(`There will be no ${svc.name} on ${when}.${ex.note ? ` ${ex.note}` : ''}`);
    else if (ex.type === 'changed') out.push(`${svc.name} on ${when} begins at ${timeLabel(ex.time)}.${ex.note ? ` ${ex.note}` : ''}`);
  }
  return out;
}

function nextServiceBlock(ctx) {
  const { content: c, assembly, now } = ctx;
  const occ = S.nextService(c.services, c.service_exceptions, now, assembly);
  const notices = exceptionNotices(ctx).map((n) => `<p class="service-notice" role="note">${esc(n)}</p>`).join('');
  let inner;
  if (occ) {
    const date = S.fmtDate(occ.instant, occ.timeZone);
    const time = S.fmtTime(occ.instant, occ.timeZone);
    inner = `<p class="next-service-name">${esc(occ.service.name)}</p>
      <p class="next-service-when"><time datetime="${occ.instant.toISOString()}">${esc(date)} · ${esc(time)}</time></p>
      <p class="next-service-where">${esc(assembly.address)}</p>
      ${occ.changed && occ.note ? `<p class="service-notice">${esc(occ.note)}</p>` : ''}
      ${assembly.directions_url ? `<p class="next-service-actions"><a class="text-link" href="${esc(assembly.directions_url)}" rel="noopener">Get directions</a></p>` : ''}`;
  } else {
    const contact = assembly.contacts[0];
    inner = `<p class="next-service-name">${esc(assembly.name)} assembly</p>
      <p class="next-service-where">${esc(assembly.address)}</p>
      ${contact ? `<p class="next-service-when">Call ${esc(contact.name)} — ${contact.phones.map(telLink).join(' · ')} — for current meeting times.</p>` : ''}`;
  }
  const switcher = c.assemblies.map((a) => a.slug === assembly.slug
    ? `<span class="assembly-current" aria-current="true">${esc(a.name)}</span>`
    : `<a href="?assembly=${esc(a.slug)}">${esc(a.name)}</a>`).join('<span class="assembly-sep" aria-hidden="true">·</span>');
  return `<div class="next-service">
    <p class="next-service-label">Next service — ${esc(assembly.name)} assembly</p>
    ${inner}${notices}
    <p class="assembly-switch"><span class="assembly-switch-label">Assembly:</span> ${switcher}</p>
  </div>`;
}

function servicesList(ctx, { withNext = true } = {}) {
  const { content: c, assembly, now } = ctx;
  const outlook = S.serviceOutlook(c.services, c.service_exceptions, now, assembly);
  if (!outlook.length) {
    const contact = assembly.contacts[0];
    return `<p>Meeting times for the ${esc(assembly.name)} assembly are confirmed by phone${contact ? ` — call ${esc(contact.name)} at ${contact.phones.map(telLink).join(' · ')}` : ''}.</p>`;
  }
  return `<ul class="service-rows">${outlook.map(({ service, next }) => `<li class="service-row">
    <div class="service-row-main">
      <h3>${esc(service.name)}</h3>
      <p>${esc(service.about)}</p>
      ${withNext && next ? `<p class="service-next">Next: <time datetime="${next.instant.toISOString()}">${esc(S.fmtDate(next.instant, next.timeZone))} · ${esc(S.fmtTime(next.instant, next.timeZone))}</time>${next.changed && next.note ? ` — ${esc(next.note)}` : ''}</p>` : ''}
    </div>
    <p class="service-row-when">${esc(recurrenceLabel(service.recurrence))}<br><span class="service-row-time">${esc(timeLabel(service.time))}</span></p>
  </li>`).join('')}</ul>`;
}

function scheduleSummary(ctx) {
  const { content: c, assembly } = ctx;
  const list = (c.services || []).filter((s) => !s.assembly || s.assembly === assembly.slug);
  if (!list.length) {
    const contact = assembly.contacts[0];
    return contact ? `Call ${esc(contact.name)} — ${contact.phones.map(telLink).join(' · ')} — for meeting times.` : '';
  }
  return list.map((s) => `${esc(s.name)} — ${esc(recurrenceLabel(s.recurrence).replace(/^Every /, ''))}s <span class="nowrap">${esc(timeLabel(s.time))}</span>`.replace('Fridays', 'Friday')).join('<br>');
}

function eventsList(ctx, { limit = 6 } = {}) {
  const { content: c, assembly, now } = ctx;
  const items = S.upcomingEvents(c, now, assembly).slice(0, limit);
  if (!items.length) {
    return `<p class="events-empty">${esc(c.events_announcement || 'Special programs will be announced here.')}</p>`;
  }
  return `<ul class="event-rows">${items.map(({ event, instant, timeZone, changed, note }) => {
    const d = S.fmtDateShort(instant, timeZone);
    const where = event.where || (assembly ? `${assembly.name} assembly` : '');
    return `<li class="event-row">
      <div class="event-date" aria-hidden="true"><span class="event-day">${esc(d.day)}</span><span class="event-month">${esc(d.month)}</span></div>
      <div class="event-main">
        <h3>${esc(event.title)}</h3>
        <p class="event-when"><time datetime="${instant.toISOString()}">${esc(d.weekday)}, ${esc(S.fmtDate(instant, timeZone).split(', ').slice(1).join(', '))} · ${esc(S.fmtTime(instant, timeZone))}</time>${where ? ` · ${esc(where)}` : ''}</p>
        ${event.about ? `<p>${esc(event.about)}</p>` : ''}
        ${changed && note ? `<p class="service-notice">${esc(note)}</p>` : ''}
      </div>
    </li>`;
  }).join('')}</ul>`;
}

function sermonFeature(ctx) {
  const f = ctx.content.sermon_feature;
  if (!f || !f.title || !f.url) return '';
  const meta = [f.speaker, f.date, f.passage, f.duration].filter(Boolean).map(esc).join(' · ');
  return `<div class="sermon-feature">
    <p class="sermon-feature-label">A message to take with you</p>
    <h3 class="sermon-feature-title">${esc(f.title)}</h3>
    ${meta ? `<p class="sermon-feature-meta">${meta}</p>` : ''}
    <p><a class="btn btn-primary" href="${esc(f.url)}" rel="noopener">Watch this message</a></p>
  </div>`;
}

function channelsList(ctx) {
  const { content: c } = ctx;
  return `<ul class="channel-rows">${(c.channels || []).map((ch) => `<li class="channel-row">
    <h3><a href="${esc(c.site.socials[ch.key] || '#')}" rel="noopener">${esc(ch.title)}</a></h3>
    <p>${esc(ch.about)}</p>
  </li>`).join('')}</ul>`;
}

function assembliesSections(ctx) {
  const { content: c, assembly } = ctx;
  return c.assemblies.map((a) => {
    const contacts = a.contacts.map((ct) => `<p class="assembly-contact"><strong>${esc(ct.name)}</strong><br>${ct.phones.map(telLink).join(' · ')}</p>`).join('');
    const isCurrent = a.slug === assembly.slug;
    return `<section class="assembly-block" id="assembly-${esc(a.slug)}" aria-labelledby="assembly-${esc(a.slug)}-h">
      <h2 id="assembly-${esc(a.slug)}-h">${esc(a.name)}${a.badge ? ` <span class="badge">${esc(a.badge)}</span>` : ''}${isCurrent ? ' <span class="badge badge-current">Shown on this site</span>' : ''}</h2>
      <p class="assembly-address">${esc(a.address)}</p>
      ${a.directions_url ? `<p><a class="text-link" href="${esc(a.directions_url)}" rel="noopener">Get directions</a></p>` : ''}
      ${contacts}
      ${a.note ? `<p class="muted">${esc(a.note)}</p>` : ''}
      ${isCurrent ? '' : `<p><a class="text-link" href="?assembly=${esc(a.slug)}">View the site for the ${esc(a.name)} assembly</a></p>`}
    </section>`;
  }).join('');
}

function contactTableRows(ctx) {
  return ctx.content.assemblies.map((a) => {
    const names = a.contacts.map((ct) => esc(ct.name)).join('<br>');
    const phones = a.contacts.flatMap((ct) => ct.phones).map(telLink).join('<br>');
    return `<tr><td data-label="Assembly"><strong>${esc(a.name)}</strong></td><td data-label="Address">${esc(a.address)}</td><td data-label="Contact">${names}</td><td data-label="Telephone">${phones}</td></tr>`;
  }).join('');
}

function assemblyFacts(ctx) {
  const { assembly } = ctx;
  const contact = assembly.contacts[0];
  return {
    assembly_name: esc(assembly.name),
    assembly_address: esc(assembly.address),
    assembly_directions: assembly.directions_url
      ? `<a class="text-link" href="${esc(assembly.directions_url)}" rel="noopener">Get directions</a>` : '',
    assembly_contact_line: contact
      ? `${esc(contact.name)} · ${contact.phones.map(telLink).join(' · ')}` : '',
    assembly_call_note: assembly.note ? esc(assembly.note) : '',
  };
}

function renderTokens(html, ctx) {
  const c = ctx.content;
  const facts = assemblyFacts(ctx);
  const map = {
    '{{next_service}}': () => nextServiceBlock(ctx),
    '{{services_list}}': () => servicesList(ctx),
    '{{schedule_summary}}': () => scheduleSummary(ctx),
    '{{events_list}}': () => eventsList(ctx),
    '{{sermon_feature}}': () => sermonFeature(ctx),
    '{{channels_list}}': () => channelsList(ctx),
    '{{assemblies_sections}}': () => assembliesSections(ctx),
    '{{contact_table_rows}}': () => contactTableRows(ctx),
    '{{exception_notices}}': () => exceptionNotices(ctx).map((n) => `<p class="service-notice" role="note">${esc(n)}</p>`).join(''),
    '{{welcome_headline}}': () => esc(c.site.welcome_headline),
    '{{welcome_line}}': () => esc(c.site.welcome_line),
    '{{tagline}}': () => esc(c.site.tagline),
    '{{canadahelps_url}}': () => esc(c.site.canadahelps_url),
    '{{diary_url}}': () => esc(c.site.diary_url),
    '{{youtube_url}}': () => esc(c.site.socials.youtube),
    '{{events_announcement}}': () => esc(c.events_announcement || ''),
    '{{assembly_name}}': () => facts.assembly_name,
    '{{assembly_address}}': () => facts.assembly_address,
    '{{assembly_directions}}': () => facts.assembly_directions,
    '{{assembly_contact_line}}': () => facts.assembly_contact_line,
    '{{assembly_call_note}}': () => facts.assembly_call_note,
  };
  let out = html;
  for (const [token, fn] of Object.entries(map)) {
    if (out.includes(token)) out = out.replaceAll(token, fn());
  }
  return out;
}

// ---------- structured data ----------
function jsonLd(ctx, page) {
  const { content: c, assembly, now } = ctx;
  const church = {
    '@context': 'https://schema.org',
    '@type': 'Church',
    name: c.site.name,
    url: `${cfg.SITE_URL}/`,
    slogan: c.site.tagline,
    sameAs: Object.values(c.site.socials),
  };
  if (assembly.address_parts) {
    church.address = {
      '@type': 'PostalAddress',
      streetAddress: assembly.address_parts.street,
      addressLocality: assembly.address_parts.city,
      addressRegion: assembly.address_parts.region,
      postalCode: assembly.address_parts.postal_code,
      addressCountry: assembly.address_parts.country,
    };
  }
  const phone = assembly.contacts[0] && assembly.contacts[0].phones[0];
  if (phone) church.telephone = phone;
  const weekly = (c.services || []).filter((s) => (!s.assembly || s.assembly === assembly.slug) && s.recurrence && s.recurrence.type === 'weekly');
  if (weekly.length) {
    church.openingHoursSpecification = weekly.map((s) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: S.WEEKDAYS[s.recurrence.weekday],
      opens: s.time,
    }));
  }
  const graph = [church];
  if (page === '/' || page === '/events' || page === '/services' || page === '/visit') {
    const occ = S.nextService(c.services, c.service_exceptions, now, assembly);
    if (occ) {
      graph.push({
        '@context': 'https://schema.org', '@type': 'Event',
        name: occ.service.name,
        startDate: occ.instant.toISOString(),
        eventStatus: 'https://schema.org/EventScheduled',
        location: { '@type': 'Place', name: `${assembly.name} assembly`, address: assembly.address },
        organizer: { '@type': 'Organization', name: c.site.name },
      });
    }
    for (const { event, instant } of S.upcomingEvents(c, now, assembly).slice(0, 4)) {
      graph.push({
        '@context': 'https://schema.org', '@type': 'Event',
        name: event.title, startDate: instant.toISOString(),
        eventStatus: 'https://schema.org/EventScheduled',
        location: { '@type': 'Place', name: `${assembly.name} assembly`, address: assembly.address },
        organizer: { '@type': 'Organization', name: c.site.name },
      });
    }
  }
  return graph.map((g) => `<script type="application/ld+json">${JSON.stringify(g).replace(/</g, '\\u003c')}</script>`).join('\n');
}

// ---------- layout ----------
const PAGES = {
  '/': { template: 'index.html', title: 'Watchman Catholic Charismatic Renewal Movement, Canada', desc: 'WCCRM Canada — a place where God has placed His name, His word, His spirit and His power. Toronto, Regina, Calgary and Winnipeg assemblies. Come worship with us.' },
  '/visit': { template: 'visit.html', title: 'Plan your visit — WCCRM Canada', desc: 'What to expect when you visit WCCRM Canada: service times, directions to 190 Milvan Drive, Unit 3, Toronto, and who will welcome you. No registration required.' },
  '/about': { template: 'about.html', title: 'About & Vision — WCCRM Canada', desc: "The story of WCCRM, the five-fold vision, the Lord's three-fold end-time project, and the 11th Hour Business." },
  '/assemblies': { template: 'assemblies.html', title: 'Assemblies — WCCRM Canada', desc: 'Toronto, Regina, Calgary and Winnipeg assemblies with addresses and contacts.' },
  '/services': { template: 'services.html', title: 'Services — WCCRM Canada', desc: 'Sunday Light Service Sundays 10:00 AM, Charismatic Hour Wednesdays 6:30 PM, Charismatic Night every 3rd Friday 10:00 PM in Toronto.' },
  '/events': { template: 'events.html', title: 'Events — WCCRM Canada', desc: 'Upcoming gatherings at WCCRM Canada, including Charismatic Night every 3rd Friday.' },
  '/sermons': { template: 'sermons.html', title: 'Sermons & Media — WCCRM Canada', desc: 'Watch and listen to messages from WCCRM Canada — @wccrmcanada on YouTube, Facebook, Instagram and TikTok.' },
  '/give': { template: 'give.html', title: 'Give — WCCRM Canada', desc: 'Support the work of WCCRM Canada through CanadaHelps (Voice of the Last Days Ministry, registered charity BN 862939550RR0001).' },
  '/contact': { template: 'contact.html', title: 'Contact — WCCRM Canada', desc: 'Contact WCCRM Canada — 190 Milvan Drive, Unit 3, Toronto, ON M9L 1Z9, and assemblies in Regina, Calgary and Winnipeg.' },
  '/privacy': { template: 'privacy.html', title: 'Privacy Notice — WCCRM Canada', desc: 'How WCCRM Canada handles personal information. Data Protection Officer: Godswill Ezeorah, it@cwccrm.ca.' },
};
const NAV_MAIN = [['/visit', 'Visit'], ['/about', 'About'], ['/sermons', 'Sermons'], ['/events', 'Events'], ['/contact', 'Contact']];
const NAV_MORE = [['/assemblies', 'Assemblies'], ['/services', 'Services'], ['/give', 'Give']];

function layout(page, bodyHtml, ctx, metaOverride) {
  const meta = metaOverride || PAGES[page];
  const c = ctx.content; const assembly = ctx.assembly;
  const pageUrl = `${cfg.SITE_URL}${page === '/' ? '/' : page}`;
  const navLinks = (list) => list.map(([href, label]) => `<a href="${href}"${href === page ? ' class="active" aria-current="page"' : ''}>${label}</a>`).join('');
  const phones = assembly.contacts.flatMap((ct) => ct.phones).map(telLink).join(' · ');
  const socials = Object.entries(c.site.socials).map(([k, v]) => `<a href="${esc(v)}" rel="noopener">${esc(k[0].toUpperCase() + k.slice(1))}</a>`).join('');
  const scripts = ['/site.js'];
  if (page === '/contact') scripts.push('/contact.js');
  if (page === '/') scripts.push('/prayer.js');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${esc(meta.desc)}">
<meta name="theme-color" content="#FAF8F2" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#101E24" media="(prefers-color-scheme: dark)">
<meta name="color-scheme" content="light dark">
${ctx.preview ? '<meta name="robots" content="noindex, nofollow">' : ''}
<meta property="og:title" content="${esc(meta.title)}">
<meta property="og:description" content="${esc(meta.desc)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${pageUrl}">
<meta property="og:image" content="${cfg.SITE_URL}/emblem.svg">
<meta name="twitter:card" content="summary">
<link rel="canonical" href="${pageUrl}">
<title>${esc(meta.title)}</title>
<link rel="icon" href="/emblem.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/newsreader-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/sourcesans3-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/styles.css">
<script>(function(){try{var t=localStorage.getItem('wccrm-theme');if(t==='dark'||t==='light')document.documentElement.dataset.theme=t;}catch(e){}})();</script>
${jsonLd(ctx, page)}
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
${ctx.preview ? '<p class="preview-banner" role="status">Previewing draft content — not yet published.</p>' : ''}
<header class="masthead">
  <div class="wrap masthead-in">
    <a class="brand" href="/">
      <img src="/emblem.svg" alt="" width="44" height="44">
      <span class="brand-text"><span class="brand-name">Watchman Catholic Charismatic Renewal Movement</span><span class="brand-sub">Canada · ${esc(assembly.name)} assembly</span></span>
    </a>
    <div class="masthead-actions">
      <button class="theme-toggle" id="theme-toggle" type="button" aria-pressed="false">Dark mode</button>
      <a class="signin-link" data-signin-link href="${esc(c.site.diary_url)}">Sign in</a>
      <button class="menu-button" id="menu-button" type="button" aria-expanded="false" aria-controls="site-nav">Menu</button>
    </div>
  </div>
  <nav class="site-nav" id="site-nav" aria-label="Main">
    <div class="wrap nav-in">
      <div class="nav-group">${navLinks(NAV_MAIN)}</div>
      <div class="nav-group nav-group-more">${navLinks(NAV_MORE)}</div>
      <div class="nav-theme"><button class="theme-toggle theme-toggle-menu" type="button" aria-pressed="false">Dark mode</button></div>
    </div>
  </nav>
</header>
<main id="main">
${bodyHtml}
</main>
<footer class="site-footer">
  <div class="wrap">
    <div class="footer-grid">
      <div class="footer-identity">
        <p class="footer-name">Watchman Catholic Charismatic Renewal Movement, Canada</p>
        <p class="muted">${esc(assembly.name)} assembly · ${esc(assembly.address)}</p>
        <p class="muted">${phones}</p>
        <p class="muted">An evangelistic arm of Voice of the Last Days Ministry (registered charity BN 862939550RR0001).</p>
      </div>
      <div>
        <h2 class="footer-h">Service times</h2>
        <p class="muted">${scheduleSummary(ctx)}</p>
        <p><a class="text-link" href="/visit">Plan your visit</a></p>
      </div>
      <nav aria-label="Footer">
        <h2 class="footer-h">Explore</h2>
        <ul class="footer-links">
          <li><a href="/visit">Visit</a></li>
          <li><a href="/about">About &amp; Vision</a></li>
          <li><a href="/assemblies">Assemblies</a></li>
          <li><a href="/services">Services</a></li>
          <li><a href="/events">Events</a></li>
          <li><a href="/sermons">Sermons</a></li>
          <li><a href="/contact">Contact</a></li>
        </ul>
      </nav>
      <div>
        <h2 class="footer-h">Follow &amp; give</h2>
        <p class="muted">@wccrmcanada</p>
        <ul class="footer-links">${socials.split('</a>').filter(Boolean).map((s) => `<li>${s}</a></li>`).join('')}</ul>
        <p><a class="text-link" href="${esc(c.site.canadahelps_url)}" rel="noopener">Give through CanadaHelps</a></p>
      </div>
    </div>
    <div class="footer-legal">
      <p>© Watchman Catholic Charismatic Renewal Movement, Canada.</p>
      <p><a href="/privacy">Privacy notice</a> · <a data-signin-link href="${esc(c.site.diary_url)}">Staff sign-in — The Watchman’s Diary</a></p>
      <p class="footer-note">Emblem artwork is a placeholder pending the church’s official logo file.</p>
    </div>
  </div>
</footer>
${scripts.map((s) => `<script src="${s}" defer></script>`).join('\n')}
</body>
</html>`;
}

function pageHtml(page, ctx) {
  const tpl = fs.readFileSync(path.join(ROOT, 'templates', PAGES[page].template), 'utf8');
  return versionAssets(layout(page, renderTokens(tpl, ctx), ctx));
}

function sitemap() {
  let lastmod = '';
  try { lastmod = `<lastmod>${fs.statSync(cfg.CONTENT_PATH).mtime.toISOString().slice(0, 10)}</lastmod>`; } catch (_) {}
  const urls = Object.keys(PAGES).map((p) => `  <url><loc>${cfg.SITE_URL}${p === '/' ? '/' : p}</loc>${lastmod}</url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`;
}

// ---------- admin (message inbox) ----------
function adminAuthed(req) {
  const t = parseCookies(req).wd_site_admin;
  return t && adminSessions.has(t) && adminSessions.get(t) > Date.now();
}
function adminShell(title, inner) {
  return versionAssets(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><meta name="color-scheme" content="light dark"><title>${esc(title)}</title><link rel="stylesheet" href="/styles.css"></head><body><main id="main"><section class="section"><div class="wrap">${inner}</div></section></main></body></html>`);
}
function adminPage(req, res) {
  if (!cfg.ADMIN_PASSWORD) {
    return send(res, 503, 'text/html; charset=utf-8', adminShell('Admin disabled', '<h1>Admin disabled</h1><p>Set ADMIN_PASSWORD in the environment to enable the message inbox.</p>'));
  }
  if (!adminAuthed(req)) {
    return send(res, 200, 'text/html; charset=utf-8', adminShell('Office sign-in', '<div class="admin-card"><h1>Church office sign-in</h1><form method="POST" action="/admin/login"><div class="field"><label for="pw">Office password</label><input type="password" id="pw" name="password" required autocomplete="current-password"></div><button class="btn btn-primary" type="submit">Sign in</button></form></div>'));
  }
  const rows = db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 200').all();
  const items = rows.map((m) => {
    const perm = m.follow_up_permission
      ? '<span class="badge badge-ok">Follow-up permission: yes</span>'
      : '<span class="badge badge-no">No follow-up permission — do not add to follow-up list</span>';
    const kind = m.kind === 'prayer' ? 'Prayer request' : 'Contact message';
    return `<article class="admin-msg"><p><strong>${esc(m.name)}</strong> · ${esc(m.email)}${m.phone ? ' · ' + esc(m.phone) : ''}</p><p class="muted">${esc(kind)} · ${esc(m.topic || 'General')} · ${esc(m.created_at)} · ${esc(m.status)}</p><p>${perm}</p><p>${esc(m.message)}</p>${m.status === 'new' ? `<form method="POST" action="/admin/messages/${m.id}/read"><button class="btn btn-primary" type="submit">Mark read</button></form>` : ''}</article>`;
  }).join('');
  return send(res, 200, 'text/html; charset=utf-8', adminShell('Messages — WCCRM office', `<h1>Messages</h1><p>${rows.filter((r) => r.status === 'new').length} new · ${rows.length} total</p>${items || '<p>No messages yet.</p>'}`));
}

// ---------- plumbing ----------
function send(res, status, type, body, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', ...extraHeaders });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 200_000) { reject(new Error('too large')); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
const formHits = new Map();
// Rate limit counts accepted submissions only — validation errors and
// honeypot hits do not consume a visitor's quota.
function formAllowed(ip) {
  const now = Date.now();
  const arr = (formHits.get(ip) || []).filter((t) => t > now - 3600_000);
  formHits.set(ip, arr);
  return arr.length < 5;
}
function formRecord(ip) {
  const arr = formHits.get(ip) || [];
  arr.push(Date.now()); formHits.set(ip, arr);
}

const STATIC_TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.txt': 'text/plain' };
function serveStatic(res, p, url) {
  const file = path.normalize(path.join(ROOT, 'public', p.slice(1)));
  if (!file.startsWith(path.join(ROOT, 'public'))) return false;
  const type = STATIC_TYPES[path.extname(file)];
  if (!type || !fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
  // Versioned URLs (?v=<content hash>) are immutable for a year; the hash
  // changes with the bytes, so a redeploy always busts stale caches.
  // Unversioned requests revalidate quickly instead of pinning old bytes.
  const versioned = url && assetHash.get(p) && url.searchParams.get('v') === assetHash.get(p);
  const cache = versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate';
  send(res, 200, type, fs.readFileSync(file), { 'Cache-Control': cache, ETag: etagFor(fs.readFileSync(file)) });
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (req.method === 'POST' && p === '/api/contact') {
      const ip = req.socket.remoteAddress || 'unknown';
      if (!formAllowed(ip)) return send(res, 429, 'application/json', JSON.stringify({ ok: false, message: 'Too many messages. Please wait and try again, or call the church office.' }));
      const body = JSON.parse(await readBody(req) || '{}');
      if (body.website) return send(res, 200, 'application/json', JSON.stringify({ ok: true })); // honeypot
      const name = String(body.name || '').trim().slice(0, 120);
      const email = String(body.email || '').trim().slice(0, 320);
      const message = String(body.message || '').trim().slice(0, 4000);
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 3) {
        return send(res, 400, 'application/json', JSON.stringify({ ok: false, message: 'Please give your name, a valid email, and a message.' }));
      }
      db.prepare('INSERT INTO contact_messages (id, name, email, phone, topic, message, kind, follow_up_permission, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), name, email, String(body.phone || '').trim().slice(0, 40) || null,
          String(body.topic || 'General enquiry').slice(0, 60), message, 'contact',
          body.permission === true ? 1 : 0, new Date().toISOString());
      formRecord(ip);
      return send(res, 200, 'application/json', JSON.stringify({ ok: true, message: 'Thank you — your message has been received. The church office will respond soon.' }));
    }
    if (req.method === 'POST' && p === '/api/prayer') {
      const ip = req.socket.remoteAddress || 'unknown';
      if (!formAllowed(ip)) return send(res, 429, 'application/json', JSON.stringify({ ok: false, message: 'Too many messages. Please wait and try again, or call the church office.' }));
      const body = JSON.parse(await readBody(req) || '{}');
      if (body.website) return send(res, 200, 'application/json', JSON.stringify({ ok: true })); // honeypot
      const message = String(body.message || '').trim().slice(0, 4000);
      if (message.length < 3) {
        return send(res, 400, 'application/json', JSON.stringify({ ok: false, message: 'Please write your prayer request, then send.' }));
      }
      const name = String(body.name || '').trim().slice(0, 120) || '(name not given)';
      const contact = String(body.contact || '').trim().slice(0, 320);
      const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? contact : '(not given)';
      const phone = email === '(not given)' && contact ? contact.slice(0, 40) : null;
      db.prepare('INSERT INTO contact_messages (id, name, email, phone, topic, message, kind, follow_up_permission, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), name, email, phone, 'Prayer request', message, 'prayer',
          body.permission === true ? 1 : 0, new Date().toISOString());
      formRecord(ip);
      return send(res, 200, 'application/json', JSON.stringify({ ok: true, message: 'Thank you — your prayer request has been received by the church office.' }));
    }
    if (req.method === 'POST' && p === '/admin/login') {
      const form = new URLSearchParams(await readBody(req));
      const given = form.get('password') || '';
      const ok = cfg.ADMIN_PASSWORD && given.length === cfg.ADMIN_PASSWORD.length
        && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(cfg.ADMIN_PASSWORD));
      if (!ok) return send(res, 401, 'text/html; charset=utf-8', adminShell('Incorrect password', '<h1>Incorrect password</h1><p><a href="/admin">Try again</a></p>'));
      const token = crypto.randomBytes(24).toString('base64url');
      adminSessions.set(token, Date.now() + 8 * 3600_000);
      return send(res, 302, 'text/plain', '', { Location: '/admin', 'Set-Cookie': `wd_site_admin=${token}; Path=/; HttpOnly; SameSite=Lax${cfg.COOKIE_SECURE ? '; Secure' : ''}` });
    }
    if (req.method === 'POST' && p.startsWith('/admin/messages/') && p.endsWith('/read')) {
      if (!adminAuthed(req)) return send(res, 401, 'text/plain', 'Sign in first');
      const id = p.split('/')[3];
      db.prepare("UPDATE contact_messages SET status = 'read' WHERE id = ?").run(id);
      return send(res, 302, 'text/plain', '', { Location: '/admin' });
    }
    if (req.method === 'GET' && p === '/admin') return adminPage(req, res);
    if (req.method === 'GET' && p === '/sitemap.xml') return send(res, 200, 'application/xml', sitemap());
    if (req.method === 'GET' && p === '/robots.txt') return send(res, 200, 'text/plain', `User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${cfg.SITE_URL}/sitemap.xml\n`);
    if (req.method === 'GET' || req.method === 'HEAD') {
      // Assembly switch: remember the choice, return to the clean URL.
      const wanted = url.searchParams.get('assembly');
      if (wanted && content.assemblies.some((a) => a.slug === wanted) && (PAGES[p] || p === '/')) {
        url.searchParams.delete('assembly');
        const qs = url.searchParams.toString();
        return send(res, 302, 'text/plain', '', {
          Location: p + (qs ? `?${qs}` : ''),
          'Set-Cookie': `wccrm_assembly=${wanted}; Path=/; Max-Age=${60 * 60 * 24 * 180}; SameSite=Lax${cfg.COOKIE_SECURE ? '; Secure' : ''}`,
        });
      }
      // Clean URLs are canonical: .html and trailing-slash forms 301 to them.
      if (p === '/index.html' || p === '/index') return send(res, 301, 'text/plain', '', { Location: '/' + url.search });
      const htmlMatch = p.match(/^\/([a-z-]+)\.html$/);
      if (htmlMatch && PAGES[`/${htmlMatch[1]}`]) return send(res, 301, 'text/plain', '', { Location: `/${htmlMatch[1]}${url.search}` });
      if (p.length > 1 && p.endsWith('/') && PAGES[p.slice(0, -1)]) return send(res, 301, 'text/plain', '', { Location: `${p.slice(0, -1)}${url.search}` });
      if (PAGES[p]) {
        const ctx = contextFor(req, url);
        const html = pageHtml(p, ctx);
        const etag = etagFor(html);
        const headers = {
          'Cache-Control': ctx.preview ? 'no-store' : 'public, max-age=0, must-revalidate',
          ETag: etag,
          Vary: 'Cookie',
        };
        if (!ctx.preview && req.headers['if-none-match'] === etag) return send(res, 304, 'text/html; charset=utf-8', '', headers);
        return send(res, 200, 'text/html; charset=utf-8', html, headers);
      }
      if (serveStatic(res, p, url)) return;
    }
    const ctx = contextFor(req, url);
    return send(res, 404, 'text/html; charset=utf-8', versionAssets(layout('/404', '<section class="section"><div class="wrap"><p class="eyebrow">Not found</p><h1>Page not found</h1><p class="lede">The page you are looking for is not here. <a href="/">Return home</a> or <a href="/contact">contact us</a>.</p></div></section>', ctx, { title: 'Page not found — WCCRM Canada', desc: 'The page you are looking for is not here. Return to the WCCRM Canada home page.' })));
  } catch (e) {
    console.error('[website error]', e);
    return send(res, 500, 'text/plain', 'Something went wrong. Please try again.');
  }
});

server.listen(cfg.PORT, cfg.HOST, () => console.log(`WCCRM website listening on http://${cfg.HOST}:${cfg.PORT}`));
