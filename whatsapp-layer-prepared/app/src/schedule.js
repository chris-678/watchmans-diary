'use strict';
// Schedule engine for the WCCRM public website.
//
// Service records carry structured recurrence (weekly / monthly-nth-weekday),
// a local start time, and an optional timezone (default: the assembly's).
// Exceptions cancel or move a single dated occurrence. Everything public —
// hero next-service block, Visit page, Services page, footer, structured
// data — is computed from these records, so one edit updates every surface.
//
// All date maths is done in the assembly's IANA timezone via Intl, so DST
// and timezone changes are handled by changing one value in content.json.

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function zonedParts(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(instant);
  const get = (t) => parts.find((p) => p.type === t).value;
  return {
    year: Number(get('year')), month: Number(get('month')), day: Number(get('day')),
    hour: Number(get('hour')), minute: Number(get('minute')), second: Number(get('second')),
    weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday')),
  };
}

// Convert a local wall-clock time in `timeZone` to the matching UTC instant.
function wallToInstant({ year, month, day, hour = 0, minute = 0 }, timeZone) {
  let guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(new Date(guess), timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const diff = Date.UTC(year, month - 1, day, hour, minute, 0) - asUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

function parseTime(time) {
  const [h, m] = String(time || '00:00').split(':').map(Number);
  return { hour: h || 0, minute: m || 0 };
}

function dateKey({ year, month, day }) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function addDays({ year, month, day }, n) {
  const d = new Date(Date.UTC(year, month - 1, day + n));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: d.getUTCDay() };
}

function nthWeekdayOfMonth(year, month, weekday, nth) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const offset = (weekday - first.getUTCDay() + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1) return null; // e.g. no 5th Friday
  return { year, month, day, weekday };
}

function exceptionFor(exceptions, serviceId, key) {
  return (exceptions || []).find((e) => e.service_id === serviceId && e.date === key) || null;
}

// Next occurrence of one service strictly after `now`.
// Returns { service, instant, localDate, time, changed, note } or null.
function nextOccurrence(service, exceptions, now, fallbackTimeZone) {
  const tz = service.timezone || fallbackTimeZone || 'America/Toronto';
  const today = zonedParts(now, tz);
  const rec = service.recurrence || {};
  const candidates = [];
  if (rec.type === 'weekly') {
    for (let i = 0; i < 70; i++) {
      const d = addDays(today, i);
      if (d.weekday === rec.weekday) candidates.push(d);
    }
  } else if (rec.type === 'monthly-nth') {
    let { year, month } = today;
    for (let i = 0; i < 8; i++) {
      const d = nthWeekdayOfMonth(year, month, rec.weekday, rec.nth);
      if (d) candidates.push(d);
      month += 1; if (month > 12) { month = 1; year += 1; }
    }
  } else {
    return null;
  }
  for (const d of candidates) {
    const key = dateKey(d);
    const ex = exceptionFor(exceptions, service.id, key);
    if (ex && ex.type === 'cancelled') continue;
    const time = ex && ex.type === 'changed' && ex.time ? ex.time : service.time;
    const { hour, minute } = parseTime(time);
    const instant = wallToInstant({ ...d, hour, minute }, tz);
    if (instant.getTime() > now.getTime()) {
      return {
        service, instant, localDate: key, time,
        changed: Boolean(ex && ex.type === 'changed'),
        note: ex && ex.note ? ex.note : null,
        timeZone: tz,
      };
    }
  }
  return null;
}

// The next service across all services of one assembly.
function nextService(services, exceptions, now, assembly) {
  const list = (services || []).filter((s) => !s.assembly || s.assembly === assembly.slug);
  let best = null;
  for (const s of list) {
    const occ = nextOccurrence(s, exceptions, now, assembly.timezone);
    if (occ && (!best || occ.instant < best.instant)) best = occ;
  }
  return best;
}

// Upcoming occurrences for every service of an assembly (Services page).
function serviceOutlook(services, exceptions, now, assembly) {
  return (services || [])
    .filter((s) => !s.assembly || s.assembly === assembly.slug)
    .map((s) => ({ service: s, next: nextOccurrence(s, exceptions, now, assembly.timezone) }))
    .sort((a, b) => {
      if (!a.next) return 1; if (!b.next) return -1;
      return a.next.instant - b.next.instant;
    });
}

// Upcoming dated events: one-off events whose date has not passed, recurring
// events at their next occurrence, plus Charismatic Night derived from its
// service record so the event list can never disagree with the schedule.
function upcomingEvents(content, now, assembly) {
  const exceptions = content.service_exceptions || [];
  const out = [];
  for (const ev of content.events || []) {
    if (ev.assembly && ev.assembly !== 'all' && assembly && ev.assembly !== assembly.slug) continue;
    const tz = ev.timezone || (assembly && assembly.timezone) || 'America/Toronto';
    if (ev.recurrence) {
      const occ = nextOccurrence(
        { id: ev.id || ev.title, recurrence: ev.recurrence, time: ev.time, timezone: tz },
        exceptions, now, tz);
      if (occ) out.push({ event: ev, instant: occ.instant, localDate: occ.localDate, time: occ.time, timeZone: tz, derived: false });
    } else if (ev.date) {
      const [y, m, d] = ev.date.split('-').map(Number);
      const { hour, minute } = parseTime(ev.time || '00:00');
      const instant = wallToInstant({ year: y, month: m, day: d, hour, minute }, tz);
      // A dated event stays listed through its local day, then disappears.
      const endOfDay = wallToInstant({ year: y, month: m, day: d, hour: 23, minute: 59 }, tz);
      if (endOfDay.getTime() >= now.getTime()) {
        out.push({ event: ev, instant, localDate: ev.date, time: ev.time || null, timeZone: tz, derived: false });
      }
    }
  }
  // Charismatic Night: derived from the service record (single source of truth).
  const cn = (content.services || []).find((s) => s.id === 'charismatic-night');
  if (cn && assembly && (!cn.assembly || cn.assembly === assembly.slug)) {
    const occ = nextOccurrence(cn, exceptions, now, assembly.timezone);
    if (occ) {
      out.push({
        event: { id: 'charismatic-night', title: cn.name, about: cn.about, assembly: cn.assembly },
        instant: occ.instant, localDate: occ.localDate, time: occ.time, timeZone: occ.timeZone,
        derived: true, changed: occ.changed, note: occ.note,
      });
    }
  }
  return out.sort((a, b) => a.instant - b.instant);
}

function fmtDate(instant, timeZone, { year = false } = {}) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone, weekday: 'long', month: 'long', day: 'numeric', ...(year ? { year: 'numeric' } : {}),
  }).format(instant);
}

function fmtTime(instant, timeZone) {
  return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(instant);
}

function fmtDateShort(instant, timeZone) {
  const p = zonedParts(instant, timeZone);
  const month = new Intl.DateTimeFormat('en-CA', { timeZone, month: 'short' }).format(instant);
  return { day: String(p.day), month, weekday: WEEKDAYS[p.weekday] };
}

module.exports = {
  WEEKDAYS, zonedParts, wallToInstant, nextOccurrence, nextService,
  serviceOutlook, upcomingEvents, fmtDate, fmtTime, fmtDateShort, dateKey,
};
