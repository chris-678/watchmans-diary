'use strict';
/* The Watchman's Diary — production frontend.
   Codes strictly to docs/API-CONTRACT.md.
   - Session: HttpOnly cookie (never read/stored in JS).
   - CSRF: wd_csrf cookie -> x-wd-csrf header on every POST.
   - No inline handlers/styles (CSP default-src 'self'); all events bound here.
   BRANDING: text wordmark only until WCCRM artwork is supplied (see index.html). */

/* ============================ utilities ============================ */

function $(sel, root) { return (root || document).querySelector(sel); }
function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* First defined value among candidate keys on obj (defensive vs payload naming). */
function pick(obj, keys, fallback) {
  if (!obj || typeof obj !== 'object') return fallback;
  for (var i = 0; i < keys.length; i++) {
    var v = obj[keys[i]];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return fallback;
}
function asArray(v) {
  if (Array.isArray(v)) return v;
  if (v && Array.isArray(v.items)) return v.items;
  if (v && Array.isArray(v.results)) return v.results;
  return [];
}
function listFrom(data, keys) {
  if (Array.isArray(data)) return data;
  for (var i = 0; i < keys.length; i++) {
    if (data && Array.isArray(data[keys[i]])) return data[keys[i]];
  }
  return [];
}

function idempotencyKey() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
  return 'k-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

function fmtDate(iso) {
  if (!iso) return '';
  var s = String(iso);
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m && s.length <= 10) {
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  var dt = new Date(s);
  if (isNaN(dt.getTime())) return s;
  return dt.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtDateTime(iso) {
  if (!iso) return '';
  var dt = new Date(iso);
  if (isNaN(dt.getTime())) return String(iso);
  return dt.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
function todayInTz(tz) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch (e) {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
}
function localInputToIso(v) {
  if (!v) return undefined;
  var d = new Date(v);
  return isNaN(d.getTime()) ? undefined : d.toISOString();
}

/* ============================ constants ============================ */

var AGE_BANDS = ['Below 18', '18 to 30', '30 to 45', '45 to 60', '60 and above', 'Unknown'];
var CHANNELS = ['call', 'message', 'visit', 'email'];
var CHANNEL_LABELS = { call: 'Call', message: 'Message', visit: 'Visit', email: 'Email', any: 'Any contact' };
var PERM_STATUSES = ['granted', 'declined', 'unknown'];
var OUTCOMES = [
  ['reached', 'Reached — spoke with them'],
  ['no_answer', 'No answer'],
  ['requested_another_time', 'Requested another time'],
  ['wants_a_visit', 'Wants a visit'],
  ['attended', 'Attended a service / event'],
  ['wrong_number', 'Wrong number'],
  ['declined_further_contact', 'Declined further contact'],
  ['referred_to_pastor', 'Referred to pastor']
];
var OUTCOME_LABELS = {};
OUTCOMES.forEach(function (o) { OUTCOME_LABELS[o[0]] = o[1]; });
var QUEUES = [
  ['first_time', 'First-time visitors', 'People whose first visit is recent in this scope'],
  ['awaiting_assignment', 'Awaiting assignment', 'Permission granted, no active worker yet'],
  ['due_today', 'Due today', 'Follow-ups due today'],
  ['overdue', 'Overdue', 'Follow-ups past their due time'],
  ['feedback_review', 'Feedback awaiting review', 'Latest feedback needs a pastor or leader review'],
  ['no_next_action', 'No next action', 'No next step is scheduled'],
  ['safeguarding', 'Safeguarding review', 'Under 18 — pastor decision needed']
];
var QUEUE_LABELS = { all: 'Everyone in my scope' };
QUEUES.forEach(function (q) { QUEUE_LABELS[q[0]] = q[1]; });
var STAGE_LABELS = {
  new: 'New', in_followup: 'In follow-up', in_follow_up: 'In follow-up',
  returning: 'Returning', closed: 'Closed', safeguarding_review: 'Safeguarding review'
};
var STATE_LABELS = {
  awaiting_assignment: 'Awaiting assignment', awaiting_permission: 'Awaiting permission',
  restricted_safeguarding: 'Restricted — safeguarding', safeguarding: 'Restricted — safeguarding',
  missing_contact: 'Missing contact details', missing_contact_details: 'Missing contact details',
  contact_declined: 'Contact declined', declined: 'Contact declined',
  assigned: 'Assigned', in_followup: 'In follow-up', closed: 'Closed',
  due_today: 'Due today', overdue: 'Overdue', feedback_review: 'Feedback awaiting review'
};
var ROLE_LABELS = {
  missionary: 'Missionary', team_leader: 'Team leader', pastor: 'Pastor',
  admin: 'Administrator', administrator: 'Administrator', nonworker: 'Authorized helper', non_worker: 'Authorized helper'
};
var FALLBACK_TIMEZONES = ['America/Toronto', 'America/St_Johns', 'America/Vancouver', 'America/Winnipeg', 'America/Halifax', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Africa/Lagos', 'Europe/London', 'UTC'];
function timezoneList() {
  var list = FALLBACK_TIMEZONES.slice();
  try {
    if (Intl.supportedValuesOf) {
      var all = Intl.supportedValuesOf('timeZone');
      var seen = {};
      list.forEach(function (z) { seen[z] = true; });
      all.forEach(function (z) { if (!seen[z]) list.push(z); });
    }
  } catch (e) { /* keep fallback */ }
  return list;
}
function tzOptions(selected) {
  return timezoneList().map(function (z) {
    return '<option value="' + esc(z) + '"' + (z === selected ? ' selected' : '') + '>' + esc(z.replace(/_/g, ' ')) + '</option>';
  }).join('');
}

/* ============================ API client ============================ */

function csrfToken() {
  var parts = document.cookie.split(';');
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i].trim();
    if (p.indexOf('wd_csrf=') === 0) return decodeURIComponent(p.slice('wd_csrf='.length));
  }
  return '';
}

function ApiError(code, message, status) {
  this.code = code || 'UNKNOWN';
  this.message = message || 'Something went wrong. Please try again.';
  this.status = status || 0;
}

function api(path, opts) {
  opts = opts || {};
  var method = opts.method || 'GET';
  var headers = {};
  var init = { method: method, credentials: 'same-origin', headers: headers };
  if (method === 'POST') {
    headers['x-wd-csrf'] = csrfToken();
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(opts.body || {});
  }
  return fetch(path, init).then(function (res) {
    return res.text().then(function (text) {
      var data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
      if (res.ok && data && data.ok !== false) return data || { ok: true };
      var code = (data && data.code) || (res.status === 401 ? 'UNAUTHORIZED' : res.status === 429 ? 'RATE_LIMITED' : res.status === 404 ? 'NOT_FOUND' : 'UNKNOWN');
      var message = (data && data.message) || defaultMessageFor(code);
      var err = new ApiError(code, message, res.status);
      err.data = data;
      throw err;
    });
  }, function () {
    throw new ApiError('NETWORK', 'Could not reach the server. Check your connection and try again — what you typed is still on this screen.', 0);
  });
}
function defaultMessageFor(code) {
  switch (code) {
    case 'VALIDATION': return 'Please check the highlighted details and try again.';
    case 'AUTH_FAILED': return 'That email or password was not recognised.';
    case 'UNAUTHORIZED': return 'Please sign in again.';
    case 'FORBIDDEN': return 'You do not have permission to do that.';
    case 'NOT_FOUND': return 'That record is not available.';
    case 'CONFLICT_ACTIVE_ASSIGNMENT': return 'This person already has an active follow-up worker.';
    case 'STALE_ASSIGNMENT': return 'This follow-up has moved to another worker — refresh to see the latest.';
    case 'PERMISSION_BLOCKED': return 'Contact is not permitted for this person right now.';
    case 'DUPLICATE_POSSIBLE': return 'Someone with this phone or email may already be registered.';
    case 'RATE_LIMITED': return 'Too many attempts. Please wait a little and try again.';
    case 'SETUP_REQUIRED': return 'This app still needs its first setup.';
    default: return 'Something went wrong. Please try again.';
  }
}

/* Central handling for session-level codes. Returns true if handled by navigation. */
function handleGlobalError(err) {
  if (!err || !err.code) return false;
  if (err.code === 'UNAUTHORIZED') {
    /* Remember where the worker was headed so sign-in returns them there. */
    var h = window.location.hash;
    if (h && h !== '#/login' && h !== '#/home') state.pendingRoute = h.replace(/^#\/?/, '');
    showLogin('Your session has ended. Please sign in again — we will take you back to where you were.');
    return true;
  }
  if (err.code === 'SETUP_REQUIRED') { showSetup(); return true; }
  return false;
}

/* ============================ app state ============================ */

var state = {
  session: null,          // {account, memberships, assemblies, permissions}
  workers: null,          // cached GET /api/workers list
  teamsByAssembly: {},    // assembly_id -> teams
  unread: 0,
  peopleFilters: { queue: 'all', search: '', assembly_id: '', worker_id: '', status: '', from: '', to: '', event: '' },
  taskScope: 'mine',
  pendingRoute: '',        /* deep link to restore after sign-in */
  listScroll: {},          /* route -> scrollY, restored on back navigation */
  peopleSelection: ''      /* person shown in the pastor desktop detail panel */
};

function account() { return (state.session && state.session.account) || {}; }
function memberships() { return asArray(state.session && state.session.memberships); }
function assemblies() {
  var a = listFrom(state.session || {}, ['assemblies']);
  return a;
}
function roles() {
  var set = {};
  memberships().forEach(function (m) { if (m && m.role) set[m.role] = true; });
  return set;
}
function hasRole(r) { return !!roles()[r]; }
function isPastor() { return hasRole('pastor'); }
function isAdmin() { return hasRole('admin') || hasRole('administrator'); }
function isLeader() { return hasRole('team_leader'); }
function isMissionary() { return hasRole('missionary'); }
function isNonworkerOnly() {
  var r = roles();
  return (r.nonworker || r.non_worker) && !r.missionary && !r.team_leader && !r.pastor && !r.admin && !r.administrator;
}
function canViewConfidential() {
  var perms = (state.session && state.session.permissions) || {};
  if (perms.can_view_confidential) return true;
  return memberships().some(function (m) { return m && (m.can_view_confidential === true || m.can_view_confidential === 1); });
}
function canAssign() {
  if (isPastor()) return true;
  if (!isLeader()) return false;
  return memberships().some(function (m) { return m && m.role === 'team_leader' && (m.can_assign_within_team === true || m.can_assign_within_team === 1); });
}
function canRegister() { return isMissionary() || isLeader() || isPastor(); }
function myAssemblyIds() {
  var ids = {};
  memberships().forEach(function (m) { if (m && m.assembly_id) ids[m.assembly_id] = true; });
  assemblies().forEach(function (a) { if (a && a.id) ids[a.id] = true; });
  return Object.keys(ids);
}
function assemblyById(id) {
  var found = null;
  assemblies().forEach(function (a) { if (String(a.id) === String(id)) found = a; });
  return found;
}
function assemblyName(id) {
  var a = assemblyById(id);
  return a ? pick(a, ['name'], '') : '';
}
function assemblyTz(id) {
  var a = assemblyById(id) || assemblies()[0];
  return (a && a.timezone) || 'America/Toronto';
}
function displayNameOf(a) { return pick(a, ['display_name', 'name', 'full_name'], ''); }
/* Greeting name: first given name, skipping a leading title ("Pastor Samuel"
   greets as "Samuel", never "Good day, Pastor"). */
function greetingName(a) {
  var parts = String(displayNameOf(a) || '').trim().split(/\s+/).filter(Boolean);
  var titles = ['pastor', 'rev', 'rev.', 'reverend', 'dr', 'dr.', 'mr', 'mr.', 'mrs', 'mrs.', 'miss', 'ms', 'ms.', 'elder', 'deacon', 'deaconess', 'bishop', 'apostle', 'prophet', 'evangelist', 'brother', 'sister', 'bro', 'sis'];
  while (parts.length > 1 && titles.indexOf(parts[0].toLowerCase()) !== -1) parts.shift();
  return parts[0] || '';
}
function roleSummary() {
  var labels = [];
  memberships().forEach(function (m) {
    var l = ROLE_LABELS[m.role] || m.role;
    if (l && labels.indexOf(l) === -1) labels.push(l);
  });
  return labels.join(' · ');
}

function loadWorkers(force) {
  if (state.workers && !force) return Promise.resolve(state.workers);
  return api('/api/workers').then(function (data) {
    state.workers = listFrom(data, ['workers', 'accounts', 'people']);
    return state.workers;
  }).catch(function () { state.workers = state.workers || []; return state.workers; });
}
function loadTeams(assemblyId) {
  if (!assemblyId) return Promise.resolve([]);
  if (state.teamsByAssembly[assemblyId]) return Promise.resolve(state.teamsByAssembly[assemblyId]);
  return api('/api/teams?assembly_id=' + encodeURIComponent(assemblyId)).then(function (data) {
    var teams = listFrom(data, ['teams']);
    state.teamsByAssembly[assemblyId] = teams;
    return teams;
  }).catch(function () { return []; });
}
function refreshSession() {
  return api('/api/auth/session').then(function (data) {
    state.session = data;
    return data;
  });
}
function refreshUnread() {
  return api('/api/notifications').then(function (data) {
    var list = listFrom(data, ['notifications', 'items']);
    var unread = 0;
    list.forEach(function (n) { if (!pick(n, ['read_at', 'read'], null) && n.is_read !== true && n.read !== true) unread++; });
    if (typeof data.unread_count === 'number') unread = data.unread_count;
    state.unread = unread;
    renderNav();
    return list;
  }).catch(function () { return null; });
}

/* ============================ theme, offline, scroll ============================ */

function themeStorageKey() {
  var id = account().id;
  return id ? 'wd-theme:' + id : 'wd-theme';
}
function savedTheme() {
  try {
    var perUser = window.localStorage.getItem(themeStorageKey());
    if (perUser === 'light' || perUser === 'dark' || perUser === 'system') return perUser;
    // Unified theme: the public site's device key wins over the Diary
    // device key; the per-user preference above still wins after sign-in.
    var device = window.localStorage.getItem('wccrm-theme');
    if (device === 'light' || device === 'dark') return device;
    device = window.localStorage.getItem('wd-theme');
    if (device === 'light' || device === 'dark' || device === 'system') return device;
  } catch (e) { /* storage unavailable */ }
  return 'system';
}
function applyTheme(choice) {
  var root = document.documentElement;
  if (choice === 'light' || choice === 'dark') root.setAttribute('data-theme', choice);
  else root.removeAttribute('data-theme');
  try {
    window.localStorage.setItem(themeStorageKey(), choice);
    window.localStorage.setItem('wd-theme', choice);
    // Keep the public site's device key in sync ('system' has no public
    // equivalent, so clear it and let the public site follow the OS).
    if (choice === 'light' || choice === 'dark') window.localStorage.setItem('wccrm-theme', choice);
    else window.localStorage.removeItem('wccrm-theme');
  } catch (e) { /* storage unavailable: theme applies for this visit only */ }
}
function effectiveDark() {
  var t = savedTheme();
  if (t === 'dark') return true;
  if (t === 'light') return false;
  return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

function updateOfflineBar() {
  var bar = $('#offline-bar');
  if (!bar) return;
  bar.hidden = !(window.navigator && window.navigator.onLine === false);
}
function bindOffline() {
  window.addEventListener('offline', updateOfflineBar);
  window.addEventListener('online', function () { updateOfflineBar(); toast('Back online. You can save again now.', 'ok'); });
  var retry = $('#offline-retry');
  if (retry) retry.addEventListener('click', function () { updateOfflineBar(); if (state.session) route(); });
  updateOfflineBar();
}

function rememberScroll() {
  var r = currentRoute();
  state.listScroll[r.name + (r.param ? '/' + r.param : '')] = window.scrollY || 0;
}
function restoreScroll(key) {
  var y = state.listScroll[key];
  if (typeof y === 'number' && y > 0) {
    requestAnimationFrame(function () { window.scrollTo(0, y); });
  }
}

/* Preserve an unsent form draft in memory only (never in storage, so a
   shared device keeps nothing after sign-out). */
var formDrafts = {};
function saveDraft(id, fields) { formDrafts[id] = fields; }
function readDraft(id) { return formDrafts[id] || null; }
function clearDraft(id) { delete formDrafts[id]; }
function clearAllDrafts() { formDrafts = {}; }

/* ============================ UI primitives ============================ */

function toast(message, kind) {
  var root = $('#toast-root');
  var el = document.createElement('div');
  el.className = 'toast' + (kind === 'error' ? ' toast-error' : kind === 'ok' ? ' toast-ok' : '');
  el.textContent = message;
  root.appendChild(el);
  setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 5200);
}

function showModal(html) {
  var root = $('#modal-root');
  root.innerHTML = '<div class="modal-backdrop" id="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
  var backdrop = $('#modal-backdrop');
  backdrop.addEventListener('click', function (e) { if (e.target === backdrop) closeModal(); });
  var first = $('.modal .btn, .modal input, .modal select, .modal textarea, .modal button');
  if (first) first.focus();
}
function closeModal() { $('#modal-root').innerHTML = ''; }

function confirmDialog(title, bodyText, confirmLabel, cancelLabel) {
  return new Promise(function (resolve) {
    showModal(
      '<h2>' + esc(title) + '</h2><p>' + esc(bodyText) + '</p>' +
      '<div class="modal-actions">' +
      '<button type="button" class="btn" id="modal-confirm">' + esc(confirmLabel || 'Confirm') + '</button>' +
      '<button type="button" class="btn btn-secondary" id="modal-cancel">' + esc(cancelLabel || 'Cancel') + '</button>' +
      '</div>'
    );
    $('#modal-confirm').addEventListener('click', function () { closeModal(); resolve(true); });
    $('#modal-cancel').addEventListener('click', function () { closeModal(); resolve(false); });
  });
}

function loadingHtml(text) {
  return '<div class="skeleton-list" role="status" aria-busy="true" aria-label="' + esc(text || 'Loading') + '">' +
    '<span class="sr-only">' + esc(text || 'Loading…') + '</span>' +
    '<div class="skeleton-row" aria-hidden="true"><div class="skeleton-bar w60"></div><div class="skeleton-bar w40"></div></div>' +
    '<div class="skeleton-row" aria-hidden="true"><div class="skeleton-bar w80"></div><div class="skeleton-bar w40"></div></div>' +
    '<div class="skeleton-row" aria-hidden="true"><div class="skeleton-bar w60"></div><div class="skeleton-bar w40"></div></div></div>';
}
function emptyHtml(title, text) {
  return '<div class="empty"><strong>' + esc(title) + '</strong><span>' + esc(text || '') + '</span></div>';
}
function alertHtml(kind, message) {
  return '<div class="alert alert-' + kind + '" role="alert">' + esc(message) + '</div>';
}
function setAlert(container, kind, message) {
  if (!container) return;
  container.innerHTML = message ? alertHtml(kind, message) : '';
}
function errorAlertFor(err) {
  if (err.code === 'NOT_FOUND') return alertHtml('warn', 'That record is not available. It may have been removed, or it may be outside your area of responsibility.');
  if (err.code === 'STALE_ASSIGNMENT') return alertHtml('warn', 'This follow-up has moved to another worker — refresh to see the latest before recording anything.');
  if (err.code === 'RATE_LIMITED') return alertHtml('warn', err.message);
  return alertHtml('error', err.message || defaultMessageFor(err.code));
}

/* Disable a submit button while its request is in flight (double-tap safe),
   with visible progress so a second tap is never needed. */
function withBusy(btn, promise, busyLabel) {
  var original = null;
  if (btn) {
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    original = btn.textContent;
    btn.textContent = busyLabel || 'Saving…';
  }
  function done() {
    if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); if (original !== null) btn.textContent = original; }
  }
  return promise.then(function (v) { done(); return v; }, function (e) { done(); throw e; });
}

function badge(text, kind) {
  return '<span class="badge' + (kind ? ' badge-' + kind : '') + '">' + esc(text) + '</span>';
}
function personBadges(person) {
  var stage = stageBadge(person);
  var state = stateBadge(person);
  var stageText = stage.replace(/<[^>]*>/g, '');
  var stateText = state.replace(/<[^>]*>/g, '');
  if (stageText && stageText === stateText) return stage;
  return stage + state;
}
function stageBadge(person) {
  var stage = pick(person, ['person_stage', 'stage'], '');
  var label = STAGE_LABELS[stage] || (stage ? stage.replace(/_/g, ' ') : '');
  if (!label) return '';
  var kind = stage === 'closed' ? '' : stage === 'safeguarding_review' ? 'danger' : stage === 'returning' ? 'ok' : 'brand';
  return badge(label, kind);
}
function stateBadge(person) {
  var st = pick(person, ['state', 'person_state', 'status_label', 'display_state'], '');
  var label = STATE_LABELS[st] || '';
  if (!label && st) label = String(st).replace(/_/g, ' ');
  if (!label) {
    if (person.safeguarding_flag || person.safeguarding) label = 'Restricted — safeguarding';
    else if (person.closed_reason || person.person_stage === 'closed') label = 'Closed';
    else if (pick(person, ['current_worker_name', 'assigned_worker_name', 'current_worker_id', 'assigned_to'], '')) label = 'Assigned';
  }
  if (!label) return '';
  var kind = /overdue|safeguarding|declined/i.test(label) ? 'danger' : /awaiting|missing|due/i.test(label) ? 'warn' : /assigned|follow/i.test(label) ? 'info' : '';
  return badge(label, kind);
}
function dueBadge(task) {
  var due = pick(task, ['due_at', 'deadline', 'next_contact_date', 'due_date'], '');
  if (!due) return '';
  var status = String(pick(task, ['status'], 'open')).toLowerCase();
  if (status === 'done' || status === 'completed' || status === 'cancelled') return badge('Done', 'ok');
  var d = new Date(due);
  if (isNaN(d.getTime())) return badge('Due ' + fmtDate(due), 'info');
  var now = new Date();
  var todayStr = todayInTz(assemblyTz(pick(task, ['assembly_id'], '')));
  var dueStr = /^\d{4}-\d{2}-\d{2}$/.test(String(due).slice(0, 10)) ? String(due).slice(0, 10) : null;
  if (dueStr) {
    if (dueStr < todayStr) return badge('Overdue — was due ' + fmtDate(dueStr), 'danger');
    if (dueStr === todayStr) return badge('Due today', 'warn');
    return badge('Due ' + fmtDate(dueStr), 'info');
  }
  if (d.getTime() < now.getTime()) return badge('Overdue — was due ' + fmtDateTime(due), 'danger');
  var isToday = d.toLocaleDateString('en-CA') === now.toLocaleDateString('en-CA');
  return badge(isToday ? 'Due today, ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : 'Due ' + fmtDateTime(due), isToday ? 'warn' : 'info');
}

function personName(person) {
  return pick(person, ['full_name', 'name', 'first_name', 'display_name'], 'Person');
}
function personSubline(person) {
  var bits = [];
  var kind = pick(person, ['person_kind', 'kind'], '');
  if (kind === 'first_time_visitor') bits.push('First-time visitor');
  else if (kind === 'outreach_contact') bits.push('Outreach contact');
  var visit = pick(person, ['first_visit_date', 'visit_date', 'date_met'], '');
  if (visit) bits.push((kind === 'outreach_contact' ? 'Met ' : 'First visit ') + fmtDate(visit));
  var worker = pick(person, ['current_worker_name', 'current_worker', 'assigned_worker_name', 'worker_name'], '');
  if (worker) bits.push('Worker: ' + worker);
  var asm = assemblyName(pick(person, ['assembly_id'], ''));
  if (asm) bits.push(asm);
  return bits.join(' · ');
}
function shortName(person) {
  var parts = String(personName(person)).trim().split(/\s+/);
  if (parts.length < 2) return parts[0] || 'Person';
  return parts[0] + ' ' + parts[parts.length - 1].charAt(0) + '.';
}
/* Task titles are stored as e.g. "Follow up with Chinedu". Wherever the
   person's name is already shown as the heading, strip the repeated name
   from the action text so the name never appears twice in one row. */
function cleanActionTitle(title, person) {
  var t = String(title || '').trim();
  if (!t) return 'Follow-up';
  var names = [];
  if (person) {
    var full = String(personName(person) || '').trim();
    if (full && full !== 'Person') {
      names.push(full);
      var first = full.split(/\s+/)[0];
      if (first && first !== full) names.push(first);
    }
  }
  names.forEach(function (n) {
    var re = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp('\\s+(?:with|for)\\s+' + re + '\\s*$', 'i'), '');
    t = t.replace(new RegExp('\\s*[—–-]\\s*' + re + '\\s*$', 'i'), '');
  });
  t = t.trim();
  if (!t) return 'Follow-up';
  if (/^follow up$/i.test(t)) return 'Follow-up';
  return t;
}
/* Action line for a task row: cleaned title, upgraded with the recorded
   contact channel when the title is generic ("Follow-up call"). */
function actionLineFor(task, person) {
  var title = cleanActionTitle(pick(task || {}, ['title', 'next_action', 'next_step', 'action_title'], ''), person || (task && task.person));
  var ch = CHANNEL_LABELS[pick(task || {}, ['action_type'], '')] || '';
  if (/^follow-?up$/i.test(title) && ch && ch !== 'Any contact') return 'Follow-up ' + ch.toLowerCase();
  return title;
}
function dueText(task) {
  var due = pick(task, ['due_at', 'deadline', 'next_contact_date', 'due_date'], '');
  if (!due) return { text: '', cls: '' };
  var status = String(pick(task, ['status'], 'open')).toLowerCase();
  if (status === 'done' || status === 'completed' || status === 'cancelled') return { text: 'Done', cls: '' };
  var todayStr = todayInTz(assemblyTz(pick(task, ['assembly_id'], '')));
  var dueStr = /^\d{4}-\d{2}-\d{2}/.test(String(due)) ? String(due).slice(0, 10) : '';
  var dt = new Date(due);
  if (!dueStr && !isNaN(dt.getTime())) {
    try { dueStr = new Intl.DateTimeFormat('en-CA', { timeZone: assemblyTz(pick(task, ['assembly_id'], '')), year: 'numeric', month: '2-digit', day: '2-digit' }).format(dt); } catch (e) { dueStr = ''; }
  }
  if (dueStr && dueStr < todayStr) return { text: 'Overdue — was due ' + fmtDate(dueStr), cls: 'is-overdue' };
  if (dueStr === todayStr) return { text: 'Due today' + (!isNaN(dt.getTime()) && String(due).length > 10 ? ', ' + dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : ''), cls: 'is-today' };
  return { text: 'Due ' + fmtDateTime(due), cls: '' };
}
function previousOutcome(task) {
  var attempts = asArray(task && task.attempts);
  if (!attempts.length) return '';
  var last = attempts[attempts.length - 1];
  var label = OUTCOME_LABELS[pick(last, ['outcome'], '')] || pick(last, ['outcome'], '');
  if (!label) return '';
  return 'Last time: ' + label + (pick(last, ['occurred_at', 'created_at'], '') ? ' · ' + fmtDate(pick(last, ['occurred_at', 'created_at'], '')) : '');
}
function personCardHtml(person) {
  var id = pick(person, ['id', 'person_id'], '');
  var nextRaw = pick(person, ['next_action', 'next_step'], '');
  var nextTask = (nextRaw && typeof nextRaw === 'object') ? nextRaw : { title: nextRaw, action_type: pick(person, ['action_type'], '') };
  var next = nextRaw ? actionLineFor(nextTask, person) : '';
  var due = dueText(person);
  return '<a class="person-card diary-row" href="#/people/' + encodeURIComponent(id) + '">' +
    '<div class="card-title">' + esc(shortName(person)) + '</div>' +
    (next ? '<div class="card-next">' + esc(next) + '</div>' : '') +
    '<div class="card-meta">' + esc(personSubline(person)) + '</div>' +
    (due.text ? '<div class="row-due ' + due.cls + '">' + esc(due.text) + '</div>' : '') +
    '<div class="card-badges">' + personBadges(person) + '</div></a>';
}
function taskCardHtml(task) {
  var id = pick(task, ['id', 'task_id'], '');
  var who = '';
  if (task.person) who = shortName(task.person);
  if (!who) who = pick(task, ['person_name', 'person_first_name', 'full_name'], '');
  var action = actionLineFor(task, task.person || (who ? { full_name: who } : null));
  var due = dueText(task);
  var prev = previousOutcome(task);
  var workerBit = pick(task, ['worker_name'], '') && String(pick(task, ['worker_account_id', 'worker_id'], '')) !== String(account().id)
    ? 'Worker: ' + pick(task, ['worker_name'], '') : '';
  return '<a class="task-card diary-row" href="#/tasks/' + encodeURIComponent(id) + '">' +
    '<div class="card-title">' + esc(who || action) + '</div>' +
    (who ? '<div class="card-next">' + esc(action) + '</div>' : '') +
    (prev ? '<div class="card-prev">' + esc(prev) + '</div>' : '') +
    (workerBit ? '<div class="card-meta">' + esc(workerBit) + '</div>' : '') +
    (due.text ? '<div class="row-due ' + due.cls + '">' + esc(due.text) + '</div>' : '') +
    (pick(task, ['pastor_review_status'], '') === 'pending' || pick(task, ['pastor_review_status'], '') === 'awaiting_review' ? '<div class="card-badges">' + badge('Feedback awaiting review', 'warn') + '</div>' : '') +
    (task.whatsapp ? '<div class="card-badges">' + (task.whatsapp.eligible
      ? badge('WhatsApp ready', 'ok')
      : badge('WhatsApp not available', 'warn')) + '</div>' : '') +
    '</a>';
}

/* ============================ shell & navigation ============================ */

function navItems() {
  var items = [
    { route: 'home', label: 'Home', icon: '⌂' },
    { route: 'people', label: 'People', icon: '☰' },
    { route: 'tasks', label: 'Tasks', icon: '✓' },
    { route: 'whatsapp', label: 'WhatsApp', icon: '✆' },
    { route: 'inbox', label: 'Inbox', icon: '✉', badge: state.unread },
    { route: 'profile', label: 'Profile', icon: '◉' }
  ];
  if (isNonworkerOnly()) {
    items = [
      { route: 'home', label: 'Home', icon: '⌂' },
      { route: 'tasks', label: 'Tasks', icon: '✓' },
      { route: 'whatsapp', label: 'WhatsApp', icon: '✆' },
      { route: 'inbox', label: 'Inbox', icon: '✉', badge: state.unread },
      { route: 'profile', label: 'Profile', icon: '◉' }
    ];
  }
  return items;
}
function currentRoute() {
  var h = window.location.hash.replace(/^#\/?/, '');
  var parts = h.split('?')[0].split('/').filter(Boolean);
  return { name: parts[0] || 'home', param: parts[1] ? decodeURIComponent(parts[1]) : '', query: parseQuery(h) };
}
function parseQuery(h) {
  var out = {};
  var idx = h.indexOf('?');
  if (idx === -1) return out;
  h.slice(idx + 1).split('&').forEach(function (pair) {
    var kv = pair.split('=');
    if (kv[0]) out[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
  });
  return out;
}
function go(route) { window.location.hash = '#/' + route; }

function renderNav() {
  var route = currentRoute().name;
  var items = navItems();
  var bottom = $('#bottomnav');
  if (bottom) {
    bottom.innerHTML = items.map(function (it) {
      var active = route === it.route || (it.route === 'people' && route === 'person') || (it.route === 'tasks' && route === 'task');
      return '<a href="#/' + it.route + '"' + (active ? ' class="active" aria-current="page"' : '') + '>' +
        '<span class="nav-icon" aria-hidden="true">' + it.icon + '</span>' +
        '<span class="nav-label">' + esc(it.label) + (it.badge ? ' <span class="nav-badge">' + it.badge + '</span>' : '') + '</span></a>';
    }).join('');
  }
  var side = $('#sidebar');
  if (side) {
    var html = items.map(function (it) {
      var active = route === it.route || (it.route === 'people' && route === 'person') || (it.route === 'tasks' && route === 'task');
      return '<a href="#/' + it.route + '"' + (active ? ' class="active" aria-current="page"' : '') + '><span aria-hidden="true">' + it.icon + '</span> ' + esc(it.label) + (it.badge ? ' <span class="nav-badge">' + it.badge + '</span>' : '') + '</a>';
    }).join('');
    if (!isNonworkerOnly()) {
      html += '<div class="side-section">Oversight</div>';
      html += '<a href="#/reports"' + (route === 'reports' ? ' class="active" aria-current="page"' : '') + '><span aria-hidden="true">▦</span> Reports</a>';
      if (isPastor() || isAdmin()) {
        html += '<a href="#/whatsapp-templates"' + (route === 'whatsapp-templates' ? ' class="active" aria-current="page"' : '') + '><span aria-hidden="true">✎</span> Message templates</a>';
      }
      if (isPastor() || isAdmin()) {
        html += '<a href="#/admin"' + (route === 'admin' ? ' class="active" aria-current="page"' : '') + '><span aria-hidden="true">⚙</span> Admin</a>';
      }
    }
    if (canRegister()) {
      html += '<div class="side-section">Quick action</div>';
      html += '<a href="#/register"' + (route === 'register' ? ' class="active" aria-current="page"' : '') + '><span aria-hidden="true">＋</span> Register newcomer</a>';
    }
    html += '<div class="side-church"><a href="/"><span aria-hidden="true">↗</span> Church website</a></div>';
    html += '<div class="side-user"><strong>' + esc(displayNameOf(account())) + '</strong><br>' + esc(roleSummary()) + '</div>';
    side.innerHTML = html;
  }
  var tu = $('#topbar-user');
  if (tu) tu.textContent = displayNameOf(account());
}

function showShell() {
  $('#shell').hidden = false;
  $('#auth-root').hidden = true;
  renderNav();
}
function showAuth(html) {
  $('#shell').hidden = true;
  var root = $('#auth-root');
  root.hidden = false;
  root.innerHTML = html;
}
function mainEl() { return $('#main'); }
function setMain(html, opts) {
  mainEl().innerHTML = html;
  renderNav();
  var thumb = $('#thumb-action');
  if (thumb) thumb.remove();
  mainEl().classList.remove('has-thumb');
  if (opts && opts.restoreScroll) { restoreScroll(opts.restoreScroll); }
  else { mainEl().focus({ preventScroll: true }); window.scrollTo(0, 0); }
}
function setThumbAction(html) {
  var existing = $('#thumb-action');
  if (existing) existing.remove();
  if (!html) { mainEl().classList.remove('has-thumb'); return; }
  var el = document.createElement('div');
  el.className = 'thumb-action';
  el.id = 'thumb-action';
  el.innerHTML = html;
  document.body.appendChild(el);
  /* Reserve scroll room so the last row clears the pinned bar + bottom nav. */
  mainEl().classList.add('has-thumb');
}

/* ============================ auth screens ============================ */

function authBrandHtml(subtitle) {
  return '<div class="auth-brand"><img class="auth-emblem logo-on-light" src="logo.png" alt="" aria-hidden="true"><img class="auth-emblem logo-on-dark" src="logo-on-dark.png" alt="" aria-hidden="true">' +
    '<h1>The Watchman\'s Diary</h1>' +
    '<p class="wordmark-tagline">“A place where God has placed His name, His word, His spirit and His power.”</p>' +
    '<p>' + esc(subtitle || 'Evangelism · Newcomer registration · Pastoral follow-up') + '</p>' +
    '<p class="muted small">Watchman Catholic Charismatic Renewal Movement, Canada</p></div>';
}
function passwordField(id, label, autocomplete, hint) {
  return '<div class="field"><label for="' + id + '">' + esc(label) + '</label>' +
    '<input type="password" id="' + id + '" autocomplete="' + autocomplete + '" required minlength="10">' +
    (hint ? '<p class="hint">' + esc(hint) + '</p>' : '') + '</div>';
}

function showPrivacy() {
  showAuth(
    '<div class="auth-card">' + authBrandHtml('Privacy notice') +
    '<div class="privacy-text">' +
    '<p>The Watchman\'s Diary is used by the <strong>Watchman Catholic Charismatic Renewal Movement, Canada</strong> (an evangelistic arm of Voice of the Last Days Ministry, registered charity BN 862939550RR0001) to care for people who visit our services or meet our evangelism workers.</p>' +
    '<h2>What we record</h2><p>With a person\'s knowledge, workers may record their name, contact details they choose to share, the service or outreach where they were met, who introduced them, and whether they agreed to be contacted. Follow-up notes record what was agreed next so the person is not asked to repeat their story.</p>' +
    '<h2>Contact only with permission</h2><p>Nobody is contacted unless permission was recorded for that channel. Permission can be withdrawn at any time, and withdrawal stops outreach immediately. Children under 18 are never contacted directly; any follow-up goes through a parent or guardian process approved by a pastor.</p>' +
    '<h2>Who can see records</h2><p>Access is limited by role and assembly: workers see their own registrations and assignments, pastors oversee their assemblies, and restricted pastoral notes are visible only to pastors and explicitly authorized people. Records are never sold or shared for marketing.</p>' +
    '<h2>Your rights</h2><p>You may ask to see, correct or delete personal information we hold about you, or withdraw contact permission, at any time. Contact our Data Protection Officer, Godswill Ezeorah, at it@cwccrm.ca or 647-425-0714, or by post: Voice of the Last Days Ministry, 190 Milvan Drive, Unit 3, Toronto, ON M9L 1Z9, Canada.</p>' +
    '<h2>How long we keep information</h2><p>We keep personal information only as long as necessary for pastoral follow-up and our legal obligations, in line with the WCCRM Canada privacy notice. When it is no longer needed, it is deleted or anonymized.</p>' +
    '</div>' +
    '<div class="form-actions"><button type="button" class="btn btn-block" id="privacy-back">Back to sign in</button></div>' +
    '</div>'
  );
  $('#privacy-back').addEventListener('click', function () { showLogin(); });
}

function showLogin(message) {
  state.session = null;
  showAuth(
    '<div class="auth-card">' + authBrandHtml() +
    (message ? '<div class="session-note" role="status">' + esc(message) + '</div>' : '') +
    '<div id="auth-alert"></div>' +
    '<div class="auth-tabs" role="tablist">' +
    '<button type="button" id="tab-login" class="active" role="tab" aria-selected="true">Sign in</button>' +
    '<button type="button" id="tab-request" role="tab" aria-selected="false">Request an account</button>' +
    '</div>' +
    '<form id="login-form" novalidate>' +
    '<div class="field"><label for="login-email">Email</label><input type="email" id="login-email" autocomplete="email" required></div>' +
    passwordField('login-password', 'Password', 'current-password') +
    '<div class="form-actions"><button type="submit" class="btn btn-block" id="login-submit">Sign in</button></div>' +
    '</form>' +
    '<p class="auth-switch"><button type="button" class="btn btn-ghost btn-small" id="forgot-link">Forgot password?</button> · <button type="button" class="btn btn-ghost btn-small" id="privacy-link">Privacy notice</button></p>' +
    '<p class="auth-church-link"><a href="/">← Church website</a></p>' +
    '<div id="forgot-box" hidden>' +
    '<hr class="divider"><h2>Reset your password</h2>' +
    '<form id="reset-request-form" novalidate>' +
    '<div class="field"><label for="reset-email">Email</label><input type="email" id="reset-email" autocomplete="email" required></div>' +
    '<div class="form-actions"><button type="submit" class="btn btn-secondary btn-block" id="reset-request-submit">Send me a code</button></div>' +
    '</form>' +
    '<div id="reset-step2" hidden>' +
    '<p class="auth-note">If an account exists, a code has been sent. Enter the 6-digit code and choose a new password (at least 10 characters). The code expires in 30 minutes.</p>' +
    '<form id="reset-form" novalidate>' +
    '<div class="field"><label for="reset-code">6-digit code</label><input type="text" id="reset-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></div>' +
    passwordField('reset-new-password', 'New password', 'new-password', 'At least 10 characters.') +
    '<div class="form-actions"><button type="submit" class="btn btn-block" id="reset-submit">Set new password</button></div>' +
    '</form></div></div>' +
    '<form id="request-form" novalidate hidden>' +
    '<p class="lead">New accounts start as <strong>pending</strong>. A pastor or administrator reviews each request and assigns the role and assembly — you cannot choose a privileged role yourself.</p>' +
    '<div class="field"><label for="req-name">Your full name</label><input type="text" id="req-name" autocomplete="name" required></div>' +
    '<div class="field"><label for="req-email">Email</label><input type="email" id="req-email" autocomplete="email" required></div>' +
    '<div class="field"><label for="req-phone">Phone (optional)</label><input type="tel" id="req-phone" autocomplete="tel"></div>' +
    passwordField('req-password', 'Choose a password', 'new-password', 'At least 10 characters.') +
    '<div class="field"><label for="req-assembly">Assembly (optional)</label><select id="req-assembly"><option value="">Not sure yet</option></select><p class="hint">If you know which assembly you serve in, choose it. Your approver can correct it.</p></div>' +
    '<div class="form-actions"><button type="submit" class="btn btn-block" id="req-submit">Request account</button></div>' +
    '</form>' +
    '</div>'
  );

  api('/api/assemblies').then(function (data) {
    var sel = $('#req-assembly');
    if (!sel) return;
    listFrom(data, ['assemblies']).forEach(function (a) {
      var opt = document.createElement('option');
      opt.value = a.id; opt.textContent = pick(a, ['name'], '');
      sel.appendChild(opt);
    });
  }).catch(function () { /* assembly list is optional pre-login */ });

  function setTab(which) {
    $('#tab-login').classList.toggle('active', which === 'login');
    $('#tab-request').classList.toggle('active', which === 'request');
    $('#tab-login').setAttribute('aria-selected', which === 'login' ? 'true' : 'false');
    $('#tab-request').setAttribute('aria-selected', which === 'request' ? 'true' : 'false');
    $('#login-form').hidden = which !== 'login';
    $('#request-form').hidden = which !== 'request';
    $('#forgot-box').hidden = true;
    setAlert($('#auth-alert'), '', '');
  }
  $('#tab-login').addEventListener('click', function () { setTab('login'); });
  $('#tab-request').addEventListener('click', function () { setTab('request'); });
  $('#forgot-link').addEventListener('click', function () {
    var box = $('#forgot-box');
    box.hidden = !box.hidden;
    if (!box.hidden) $('#reset-email').focus();
  });
  $('#privacy-link').addEventListener('click', showPrivacy);

  $('#login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('#login-email').value.trim();
    var password = $('#login-password').value;
    if (!email || !password) { setAlert($('#auth-alert'), 'error', 'Enter your email and password.'); return; }
    withBusy($('#login-submit'), api('/api/auth/login', { method: 'POST', body: { email: email, password: password } }))
      .then(function () { return refreshSession(); })
      .then(function () { onSignedIn(); })
      .catch(function (err) {
        if (handleGlobalError(err)) return;
        setAlert($('#auth-alert'), 'error', err.code === 'AUTH_FAILED' ? 'That email or password was not recognised. Please check and try again.' : err.message);
      });
  });

  $('#request-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('#req-name').value.trim();
    var email = $('#req-email').value.trim();
    var password = $('#req-password').value;
    if (!name || !email || password.length < 10) {
      setAlert($('#auth-alert'), 'error', 'Enter your name and email, and choose a password of at least 10 characters.');
      return;
    }
    var body = { display_name: name, email: email, password: password };
    var phone = $('#req-phone').value.trim();
    if (phone) body.phone = phone;
    var asm = $('#req-assembly').value;
    if (asm) body.assembly_id = asm;
    withBusy($('#req-submit'), api('/api/auth/register_request', { method: 'POST', body: body }))
      .then(function () {
        setTab('login');
        setAlert($('#auth-alert'), 'ok', 'Your request has been received and is pending approval. A pastor or administrator will review it and assign your role and assembly. You will be able to sign in once approved.');
      })
      .catch(function (err) {
        if (handleGlobalError(err)) return;
        setAlert($('#auth-alert'), 'error', err.message);
      });
  });

  $('#reset-request-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('#reset-email').value.trim();
    if (!email) { setAlert($('#auth-alert'), 'error', 'Enter the email for your account.'); return; }
    withBusy($('#reset-request-submit'), api('/api/auth/request_password_reset', { method: 'POST', body: { email: email } }))
      .then(function () {
        $('#reset-step2').hidden = false;
        setAlert($('#auth-alert'), 'info', 'If an account exists, a code has been sent.');
        $('#reset-code').focus();
      })
      .catch(function (err) { setAlert($('#auth-alert'), 'error', err.message); });
  });

  $('#reset-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('#reset-email').value.trim();
    var code = $('#reset-code').value.trim();
    var pw = $('#reset-new-password').value;
    if (!code || pw.length < 10) { setAlert($('#auth-alert'), 'error', 'Enter the 6-digit code and a new password of at least 10 characters.'); return; }
    withBusy($('#reset-submit'), api('/api/auth/reset_password', { method: 'POST', body: { email: email, code: code, new_password: pw } }))
      .then(function () {
        $('#forgot-box').hidden = true;
        setAlert($('#auth-alert'), 'ok', 'Your password has been changed. Please sign in with your new password.');
      })
      .catch(function (err) { setAlert($('#auth-alert'), 'error', err.message); });
  });
}

function showSetup() {
  showAuth(
    '<div class="auth-card">' + authBrandHtml('First-time setup') +
    '<div id="auth-alert"></div>' +
    '<p class="lead">Welcome. This creates your first assembly, an administrator account, and — recommended — a pastor account. The administrator does not automatically see confidential pastoral records; the pastor can grant that later if your church practice requires it.</p>' +
    '<form id="setup-form" novalidate>' +
    '<fieldset><legend>Your assembly</legend>' +
    '<div class="field"><label for="setup-assembly">Assembly name</label><input type="text" id="setup-assembly" required value="Toronto"></div>' +
    '<div class="field"><label for="setup-address">Assembly address (optional)</label><input type="text" id="setup-address" value="190 Milvan Drive, Unit 3, Toronto, ON M9L 1Z9"></div>' +
    '<div class="field"><label for="setup-tz">Assembly timezone</label><select id="setup-tz">' + tzOptions('America/Toronto') + '</select><p class="hint">“Due today” and “overdue” are worked out in this timezone.</p></div>' +
    '<div class="checkline"><input type="checkbox" id="setup-templates" checked><label for="setup-templates">Add Regina, Calgary and Winnipeg as inactive assembly templates (activate each later when ready)</label></div>' +
    '</fieldset>' +
    '<fieldset><legend>Administrator account</legend>' +
    '<div class="field"><label for="setup-admin-name">Administrator name</label><input type="text" id="setup-admin-name" autocomplete="name" required></div>' +
    '<div class="field"><label for="setup-admin-email">Administrator email</label><input type="email" id="setup-admin-email" autocomplete="email" required></div>' +
    passwordField('setup-admin-password', 'Administrator password', 'new-password', 'At least 10 characters.') +
    '</fieldset>' +
    '<fieldset><legend>Pastor account (recommended)</legend>' +
    '<div class="checkline"><input type="checkbox" id="setup-pastor-toggle" checked><label for="setup-pastor-toggle">Create a pastor account now</label></div>' +
    '<div id="setup-pastor-fields">' +
    '<div class="field"><label for="setup-pastor-name">Pastor name</label><input type="text" id="setup-pastor-name" autocomplete="name"></div>' +
    '<div class="field"><label for="setup-pastor-email">Pastor email</label><input type="email" id="setup-pastor-email" autocomplete="email"></div>' +
    passwordField('setup-pastor-password', 'Pastor password', 'new-password', 'At least 10 characters. The pastor can change it after signing in.') +
    '</div></fieldset>' +
    '<div class="form-actions"><button type="submit" class="btn btn-block" id="setup-submit">Create assembly and accounts</button></div>' +
    '</form></div>'
  );
  $('#setup-pastor-toggle').addEventListener('change', function (e) {
    $('#setup-pastor-fields').hidden = !e.target.checked;
  });
  $('#setup-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var body = {
      assembly_name: $('#setup-assembly').value.trim(),
      assembly_address: $('#setup-address').value.trim(),
      timezone: $('#setup-tz').value,
      template_assemblies: $('#setup-templates').checked ? true : [],
      admin_name: $('#setup-admin-name').value.trim(),
      admin_email: $('#setup-admin-email').value.trim(),
      admin_password: $('#setup-admin-password').value
    };
    if ($('#setup-pastor-toggle').checked) {
      body.pastor_name = $('#setup-pastor-name').value.trim();
      body.pastor_email = $('#setup-pastor-email').value.trim();
      body.pastor_password = $('#setup-pastor-password').value;
    }
    if (!body.assembly_name || !body.admin_name || !body.admin_email || body.admin_password.length < 10) {
      setAlert($('#auth-alert'), 'error', 'Complete the assembly name and the administrator name, email and a password of at least 10 characters.');
      return;
    }
    if ($('#setup-pastor-toggle').checked && (!body.pastor_name || !body.pastor_email || (body.pastor_password || '').length < 10)) {
      setAlert($('#auth-alert'), 'error', 'Complete the pastor name, email and a password of at least 10 characters — or untick “Create a pastor account now”.');
      return;
    }
    withBusy($('#setup-submit'), api('/api/setup/bootstrap', { method: 'POST', body: body }))
      .then(function () { showLogin('Setup is complete. Sign in with the administrator or pastor account you just created.'); })
      .catch(function (err) { setAlert($('#auth-alert'), 'error', err.message); });
  });
}

function onSignedIn() {
  applyTheme(savedTheme());
  showShell();
  loadWorkers(true);
  refreshUnread();
  var dest = state.pendingRoute;
  state.pendingRoute = '';
  if (dest) {
    /* The hash may already hold the destination (deep link): setting it
       again fires no hashchange, so route directly in that case. */
    if (window.location.hash === '#/' + dest) route();
    else go(dest);
    return;
  }
  if (!window.location.hash || window.location.hash === '#/login') go('home');
  else route();
}

function signOut() {
  api('/api/auth/logout', { method: 'POST', body: {} })
    .catch(function () { /* clear local state regardless */ })
    .then(function () {
      state.session = null;
      state.workers = null;
      state.teamsByAssembly = {};
      state.unread = 0;
      state.peopleFilters = { queue: 'all', search: '', assembly_id: '', worker_id: '', status: '', from: '', to: '', event: '' };
      state.pendingRoute = '';
      clearAllDrafts();
      closeModal();
      showLogin('You have signed out.');
    });
}

/* ============================ Home ============================ */

function queueCount(data, key) {
  var queues = (data && (data.queues || data.counts)) || {};
  var v = queues[key];
  if (v === undefined && data) v = data[key];
  if (typeof v === 'number') return v;
  if (v && typeof v.count === 'number') return v.count;
  if (Array.isArray(v)) return v.length;
  var alt = { first_time: 'first_time_visitors', feedback_review: 'feedback_awaiting_review' }[key];
  if (alt) return queueCount(data, alt);
  return 0;
}

function renderHome() {
  setMain(loadingHtml('Loading your home…'));
  if (isPastor() || isLeader()) return renderPastorHome();
  if (isAdmin() && !isMissionary()) return renderAdminHome();
  return renderMissionaryHome();
}

function renderPastorHome() {
  return api('/api/home/pastor').then(function (data) {
    var leadKeys = ['awaiting_assignment', 'overdue', 'feedback_review'];
    var restKeys = ['due_today', 'no_next_action', 'safeguarding', 'first_time'];
    function queueRow(key) {
      var q = QUEUES.filter(function (x) { return x[0] === key; })[0];
      if (!q) return '';
      var count = queueCount(data, key);
      var cls = count === 0 ? ' is-zero' : key === 'overdue' || key === 'safeguarding' ? ' is-urgent' : key === 'awaiting_assignment' || key === 'feedback_review' || key === 'due_today' ? ' is-attention' : '';
      return '<button type="button" class="queue-row' + cls + '" data-queue="' + key + '" aria-label="' + esc(q[1]) + ': ' + count + '. Open this list.">' +
        '<span class="q-count" aria-hidden="true">' + count + '</span>' +
        '<span class="q-main"><span class="q-label">' + esc(q[1]) + '</span><span class="q-desc">' + esc(q[2]) + '</span></span>' +
        '<span class="q-arrow" aria-hidden="true">›</span></button>';
    }
    var workers = listFrom(data, ['workers', 'worker_summaries']);
    var firstName = greetingName(account());
    var html =
      '<div class="page-head">' + diaryDateLine() +
      (firstName ? '<h1>Good day, ' + esc(firstName) + '</h1><p class="page-subline">' + (isPastor() ? 'Pastoral overview' : 'Team overview') + '</p>'
        : '<h1>' + (isPastor() ? 'Pastoral overview' : 'Team overview') + '</h1>') +
      '<p>Start with what is waiting. Every number opens the exact list behind it; counts cover only the assemblies and teams you oversee.</p></div>' +
      '<div class="split-layout"><div class="split-main">' +
      '<p class="section-kicker">Needs attention first</p><div class="queue-list">' + leadKeys.map(queueRow).join('') + '</div>' +
      '<p class="section-kicker">Also today</p><div class="queue-list">' + restKeys.map(queueRow).join('') + '</div>' +
      (data.whatsapp ? '<div class="card wa-home-card"><h2>WhatsApp follow-up</h2><p>' +
        badge(data.whatsapp.overdue + ' overdue', data.whatsapp.overdue ? 'danger' : 'ok') + ' ' +
        badge(data.whatsapp.due_today + ' due today', 'info') + ' ' +
        badge(data.whatsapp.sent_today + ' sent today', 'ok') + ' ' +
        badge(data.whatsapp.replies_7d + ' replies this week', 'info') +
        (data.whatsapp.opted_out_people ? ' ' + badge(data.whatsapp.opted_out_people + ' opted out', 'warn') : '') +
        '</p><p><a href="#/whatsapp">Open WhatsApp today</a></p></div>' : '') +
      '<div class="card"><h2>Find a person</h2><form id="home-search" novalidate><div class="field"><label for="home-search-input">Search by name</label>' +
      '<input type="search" id="home-search-input" placeholder="Type a name…"></div>' +
      '<div class="form-actions"><button type="submit" class="btn btn-secondary" id="home-search-submit">Search people</button></div></form></div>' +
      '<h2 class="section-title">Workers</h2><div id="home-workers">' +
      (workers.length ? '<div class="diary-list">' + workers.map(workerRowHtml).join('') + '</div>' : loadingHtml('Loading workers…')) + '</div>' +
      '<h2 class="section-title">Your own follow-ups</h2><div id="home-my-tasks">' + loadingHtml('Loading your tasks…') + '</div>' +
      '<p class="section-kicker">Oversight</p><p><a href="#/reports">Reports — numbers with denominators</a>' +
      (isPastor() || isAdmin() ? ' · <a href="#/admin">Admin — accounts, teams, assemblies</a>' : '') + '</p>' +
      '</div>' +
      '<aside class="split-detail" id="home-detail" aria-label="Person detail preview"><div class="card"><h2>Person detail</h2>' +
      '<p class="muted">Choose a queue, then a person. On a wide screen their timeline opens here beside the list; on a phone it opens full-screen and Back returns you to your place.</p></div></aside>' +
      '</div>';
    setMain(html);
    if (canRegister()) {
      setThumbAction('<button type="button" class="btn btn-large" id="thumb-register">＋ Register newcomer</button>');
      $('#thumb-register').addEventListener('click', function () { go('register'); });
    }
    $all('.queue-row').forEach(function (card) {
      card.addEventListener('click', function () {
        state.peopleFilters = { queue: card.getAttribute('data-queue'), search: '', assembly_id: '', worker_id: '', status: '', from: '', to: '', event: '' };
        go('people');
      });
    });
    $('#home-search').addEventListener('submit', function (e) {
      e.preventDefault();
      state.peopleFilters = { queue: 'all', search: $('#home-search-input').value.trim(), assembly_id: '', worker_id: '', status: '', from: '', to: '', event: '' };
      go('people');
    });
    if (!workers.length) {
      loadWorkers().then(function (list) {
        var el = $('#home-workers');
        if (!el) return;
        el.innerHTML = list.length ? '<div class="diary-list">' + list.map(workerRowHtml).join('') + '</div>' : emptyHtml('No workers yet', 'Approved missionaries and leaders will appear here.');
        bindWorkerRows(el);
      });
    } else bindWorkerRows($('#home-workers'));
    api('/api/tasks/mine').then(function (tdata) {
      var el = $('#home-my-tasks');
      if (!el) return;
      var tasks = listFrom(tdata, ['tasks']);
      el.innerHTML = tasks.length ? '<div class="diary-list">' + tasks.slice(0, 5).map(taskCardHtml).join('') + '</div><p><a href="#/tasks">See all my tasks</a></p>'
        : emptyHtml('No follow-ups assigned to you', 'When a follow-up is assigned to you it will appear here.');
    }).catch(function () { var el = $('#home-my-tasks'); if (el) el.innerHTML = ''; });
  }).catch(function (err) {
    if (handleGlobalError(err)) return;
    setMain(errorAlertFor(err));
  });
}
function workerRowHtml(w) {
  var id = pick(w, ['id', 'account_id'], '');
  var open = pick(w, ['open_tasks', 'open_count', 'workload', 'active_assignments'], null);
  var overdue = pick(w, ['overdue', 'overdue_count'], null);
  var bits = [];
  if (open !== null) bits.push(open + ' open');
  if (overdue !== null) bits.push(overdue + ' overdue');
  var regs = pick(w, ['registrations'], null);
  if (regs !== null) bits.push(regs + ' registrations');
  var role = ROLE_LABELS[pick(w, ['role'], '')] || pick(w, ['role'], '');
  return '<button type="button" class="person-card diary-row" data-worker="' + esc(id) + '">' +
    '<div class="card-title">' + esc(displayNameOf(w)) + '</div>' +
    '<div class="card-meta">' + esc([role].concat(bits).filter(Boolean).join(' · ')) + '</div></button>';
}
function bindWorkerRows(root) {
  if (!root) return;
  $all('[data-worker]', root).forEach(function (el) {
    el.addEventListener('click', function () { go('worker/' + encodeURIComponent(el.getAttribute('data-worker'))); });
  });
}

function renderWorkerDrilldown(workerId) {
  setMain(loadingHtml('Loading worker…'));
  api('/api/workers/' + encodeURIComponent(workerId) + '/drilldown').then(function (data) {
    var worker = data.worker || data.account || data;
    var assignments = listFrom(data, ['assignments']);
    var people = listFrom(data, ['registrations', 'people']);
    var attempts = listFrom(data, ['attempts']);
    var counts = data.counts || data.stats || data.summary || {};
    var html = '<div class="page-head"><p><a href="#/home">← Back to queues</a></p>' +
      '<h1>' + esc(displayNameOf(worker) || 'Worker') + '</h1>' +
      '<p>' + esc(ROLE_LABELS[pick(worker, ['role'], '')] || '') + '</p></div>';
    var statBits = [];
    if (typeof counts.active_assignments === 'number') statBits.push(badge(counts.active_assignments + ' active follow-ups', 'info'));
    if (typeof counts.registrations === 'number') statBits.push(badge(counts.registrations + ' registrations', ''));
    if (typeof counts.attempts === 'number') statBits.push(badge(counts.attempts + ' contact attempts', ''));
    if (statBits.length) html += '<div class="card"><div class="card-badges">' + statBits.join('') + '</div></div>';
    html += '<h2 class="section-title">Open follow-ups</h2>' +
      (assignments.length ? assignments.map(function (a) {
        return '<a class="task-card" href="#/people/' + encodeURIComponent(pick(a, ['person_id'], '')) + '">' +
          '<div class="card-title">Follow-up — ' + esc(CHANNEL_LABELS[pick(a, ['action_type'], '')] || pick(a, ['action_type'], 'Follow-up')) + '</div>' +
          '<div class="card-badges">' + dueBadge({ due_at: pick(a, ['deadline'], ''), status: 'open' }) + '</div></a>';
      }).join('') : emptyHtml('No open follow-ups', 'This worker has no open follow-up tasks right now.'));
    if (people.length) {
      html += '<h2 class="section-title">People they registered</h2>' + people.map(personCardHtml).join('');
    }
    if (attempts.length) {
      html += '<h2 class="section-title">Recent contact attempts</h2><ol class="timeline">' + attempts.slice(0, 10).map(function (a) {
        return '<li><div class="t-when">' + esc(fmtDateTime(pick(a, ['occurred_at', 'created_at'], ''))) + '</div>' +
          '<div class="t-title">' + esc(OUTCOME_LABELS[pick(a, ['outcome'], '')] || pick(a, ['outcome'], '')) + (pick(a, ['person_name'], '') ? ' — ' + esc(pick(a, ['person_name'], '')) : '') + '</div>' +
          (pick(a, ['summary'], '') ? '<div class="t-body">' + esc(pick(a, ['summary'], '')) + '</div>' : '') + '</li>';
      }).join('') + '</ol>';
    }
    setMain(html);
  }).catch(function (err) {
    if (handleGlobalError(err)) return;
    setMain(errorAlertFor(err));
  });
}

function diaryDateLine() {
  var tz = assemblyTz('');
  var label;
  try {
    label = new Intl.DateTimeFormat(undefined, { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  } catch (e) {
    label = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }
  return '<p class="diary-date">' + esc(label) + '<span class="diary-rule" aria-hidden="true"></span></p>';
}

function renderMissionaryHome() {
  return api('/api/home/missionary').then(function (data) {
    var registrations = listFrom(data, ['my_registrations', 'registrations']);
    var followups = listFrom(data, ['my_followups', 'my_follow_ups', 'followups', 'follow_ups', 'my_tasks', 'tasks']);
    function taskDueDay(t) {
      var dueAt = pick(t, ['due_at', 'deadline'], '');
      if (!dueAt) return '';
      var tz = assemblyTz(t.person ? pick(t.person, ['assembly_id'], '') : pick(t, ['assembly_id'], ''));
      try {
        return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(dueAt));
      } catch (e) { return String(dueAt).slice(0, 10); }
    }
    var todayStr = todayInTz(assemblyTz(''));
    var sorted = followups.slice().sort(function (a, b) { return String(taskDueDay(a)).localeCompare(String(taskDueDay(b))); });
    var nextTask = sorted.length ? sorted[0] : null;
    var rest = sorted.slice(1); /* the hero above already shows the first task */
    var overdue = rest.filter(function (t) { var d = taskDueDay(t); return d && d < todayStr; });
    var dueToday = rest.filter(function (t) { return taskDueDay(t) === todayStr; });
    var later = rest.filter(function (t) { var d = taskDueDay(t); return d > todayStr || !d; });
    var comments = listFrom(data, ['recent_comments', 'leader_comments', 'recent_leader_comments']);
    var firstName = greetingName(account()) || 'friend';

    var html = '<div class="page-head">' + diaryDateLine() +
      '<h1>Good day, ' + esc(firstName) + '</h1>' +
      '<p>Here is your page for today — what needs doing next, and the people in your care.</p></div>';

    if (nextTask) {
      var nWho = nextTask.person ? shortName(nextTask.person) : pick(nextTask, ['person_name', 'person_first_name', 'full_name'], '');
      var nAction = actionLineFor(nextTask, nextTask.person || (nWho ? { full_name: nWho } : null));
      var nDue = dueText(nextTask);
      var nPrev = previousOutcome(nextTask);
      html += '<section class="next-hero" aria-label="Your next follow-up">' +
        '<p class="next-kicker">Next follow-up</p>' +
        '<p class="next-title">' + esc(nWho || nAction) + '</p>' +
        '<p class="next-action">' + (nWho ? esc(nAction) : '') + (nWho && nDue.text ? ' · ' : '') + (nDue.text ? '<span class="row-due ' + nDue.cls + '">' + esc(nDue.text) + '</span>' : '') + '</p>' +
        (nPrev ? '<p class="next-prev">' + esc(nPrev) + '</p>' : '') +
        '<div class="form-actions"><button type="button" class="btn" id="home-next-task">Open this follow-up</button></div></section>';
    } else {
      html += '<section class="next-hero" aria-label="Your next follow-up"><p class="next-kicker">Next follow-up</p>' +
        '<p class="next-title">No follow-ups due today</p>' +
        '<p class="next-meta">When a pastor or leader assigns a follow-up to you, it will appear here and in your inbox.</p></section>';
    }

    html += '<h2 class="section-title">My follow-ups</h2>';
    if (!sorted.length) {
      html += emptyHtml('No follow-ups yet', 'Your assigned follow-ups will be listed here, soonest first.');
    } else if (!rest.length) {
      html += '<p class="muted">That is everything due right now — your next follow-up is at the top of this page.</p><p><a href="#/tasks">See all my tasks</a></p>';
    } else {
      if (overdue.length) html += '<p class="section-kicker">Overdue — please act on these first</p><div class="diary-list">' + overdue.map(taskCardHtml).join('') + '</div>';
      if (dueToday.length) html += '<p class="section-kicker">Due today</p><div class="diary-list">' + dueToday.map(taskCardHtml).join('') + '</div>';
      if (later.length) html += '<p class="section-kicker">Coming up</p><div class="diary-list">' + later.map(taskCardHtml).join('') + '</div>';
      html += '<p><a href="#/tasks">See all my tasks</a></p>';
    }

    html += '<h2 class="section-title">My registrations</h2>' +
      (registrations.length ? '<div class="diary-list">' + registrations.slice(0, 8).map(personCardHtml).join('') + '</div><p><a href="#/people?mine=1">See all my registrations</a></p>'
        : emptyHtml('No registrations yet', 'Use “Register newcomer” when you meet a first-time visitor or someone through outreach.'));

    if (comments.length) {
      html += '<h2 class="section-title">Notes from your leaders</h2><div class="diary-list">' + comments.map(function (c) {
        return '<div class="diary-row"><div class="card-meta">' + esc([pick(c, ['author_name', 'author'], ''), pick(c, ['person_name'], ''), fmtDateTime(pick(c, ['created_at'], ''))].filter(Boolean).join(' · ')) + '</div>' +
          '<p>' + esc(pick(c, ['body', 'text'], '')) + '</p>' +
          (pick(c, ['person_id'], '') ? '<p><a href="#/people/' + encodeURIComponent(pick(c, ['person_id'], '')) + '">Open person</a></p>' : '') + '</div>';
      }).join('') + '</div>';
    }
    html += '<p class="section-kicker">Reports</p><p><a href="#/reports">My reports — your numbers with denominators</a></p>';
    setMain(html);
    if (canRegister()) {
      setThumbAction('<button type="button" class="btn btn-large" id="thumb-register">＋ Register newcomer</button>');
      $('#thumb-register').addEventListener('click', function () { go('register'); });
    }
    var nt = $('#home-next-task');
    if (nt && nextTask) nt.addEventListener('click', function () { go('tasks/' + encodeURIComponent(pick(nextTask, ['id', 'task_id'], ''))); });
  }).catch(function (err) {
    if (handleGlobalError(err)) return;
    setMain(errorAlertFor(err));
  });
}

function renderAdminHome() {
  setMain(
    '<div class="page-head"><h1>Administration</h1><p>You manage accounts, assemblies and teams. Pastoral records are visible to you only if a pastor has granted confidential access.</p></div>' +
    '<div class="queue-list">' +
    '<button type="button" class="queue-row" id="adm-pending"><span class="q-main"><span class="q-label">Pending approvals</span><span class="q-desc">Review new account requests</span></span><span class="q-arrow" aria-hidden="true">›</span></button>' +
    '<button type="button" class="queue-row" id="adm-accounts"><span class="q-main"><span class="q-label">Accounts</span><span class="q-desc">Activate, deactivate, confidential access</span></span><span class="q-arrow" aria-hidden="true">›</span></button>' +
    '<button type="button" class="queue-row" id="adm-assemblies"><span class="q-main"><span class="q-label">Assemblies &amp; teams</span><span class="q-desc">Manage assemblies and teams</span></span><span class="q-arrow" aria-hidden="true">›</span></button>' +
    '<button type="button" class="queue-row" id="adm-reports"><span class="q-main"><span class="q-label">Reports</span><span class="q-desc">Aggregate reporting</span></span><span class="q-arrow" aria-hidden="true">›</span></button>' +
    '</div>'
  );
  $('#adm-pending').addEventListener('click', function () { go('admin?tab=pending'); });
  $('#adm-accounts').addEventListener('click', function () { go('admin?tab=accounts'); });
  $('#adm-assemblies').addEventListener('click', function () { go('admin?tab=assemblies'); });
  $('#adm-reports').addEventListener('click', function () { go('reports'); });
}

/* ============================ People list ============================ */

function previewPerson(personId) {
  var panel = $('#people-detail');
  if (!panel || !personId) return;
  state.peopleSelection = personId;
  panel.innerHTML = '<div class="card">' + loadingHtml('Loading person…') + '</div>';
  api('/api/people/' + encodeURIComponent(personId)).then(function (data) {
    var person = data.person || data;
    var tier = pick(data, ['tier', 'visibility'], pick(person, ['tier', 'visibility'], 'full'));
    var next = person.next_action && typeof person.next_action === 'object' ? pick(person.next_action, ['title'], '') : pick(person, ['next_action', 'next_step'], '');
    var nextDue = person.next_action && typeof person.next_action === 'object' ? pick(person.next_action, ['due_at'], '') : pick(person, ['next_contact_date'], '');
    var timeline = tier === 'full' ? buildTimeline(data, person).slice(-5).reverse() : [];
    panel.innerHTML = '<div class="card"><p class="section-kicker">Selected person</p>' +
      '<h2>' + esc(personName(person)) + '</h2>' +
      '<div class="card-badges">' + personBadges(person) + '</div>' +
      (next ? '<div class="detail-next"><p class="next-kicker">Next action</p><p class="next-title">' + esc(cleanActionTitle(next, person)) + '</p>' +
        (nextDue ? '<p class="next-due">' + esc(fmtDateTime(nextDue)) + '</p>' : '') + '</div>'
        : '<p class="muted">No next action is scheduled.</p>') +
      '<dl class="kv"><dt>Registered by</dt><dd>' + esc(pick(person, ['registered_by', 'registered_by_name'], '—')) + '</dd>' +
      '<dt>Introduced by</dt><dd>' + esc(pick(person, ['introduced_by', 'introduced_by_name'], '') || 'Not recorded') + '</dd>' +
      '<dt>Current worker</dt><dd>' + esc(pick(person, ['current_worker', 'current_worker_name'], '') || 'No active worker') + '</dd></dl>' +
      (timeline.length ? '<h3>Recent history</h3><ol class="timeline">' + timeline.map(function (t) {
        return '<li' + (t.restricted ? ' class="is-restricted"' : '') + '><div class="t-when">' + esc(fmtDateTime(t.when) || fmtDate(t.when)) + '</div><div class="t-title">' + esc(t.title) + '</div>' +
          (t.body ? '<div class="t-body">' + esc(t.body) + '</div>' : '') + '</li>';
      }).join('') + '</ol>' : '') +
      '<div class="form-actions"><button type="button" class="btn" id="preview-open">Open full record</button></div></div>';
    var open = $('#preview-open');
    if (open) open.addEventListener('click', function () { go('people/' + encodeURIComponent(personId)); });
  }).catch(function (err) {
    panel.innerHTML = '<div class="card">' + errorAlertFor(err) + '</div>';
  });
}

function renderPeople(query) {
  var mine = query && query.mine === '1';
  if (query && query.queue && QUEUE_LABELS[query.queue] !== undefined) state.peopleFilters.queue = query.queue;
  var f = state.peopleFilters;
  var asmOptions = '<option value="">All my assemblies</option>' + assemblies().map(function (a) {
    return '<option value="' + esc(a.id) + '"' + (String(f.assembly_id) === String(a.id) ? ' selected' : '') + '>' + esc(pick(a, ['name'], '')) + '</option>';
  }).join('');
  var queueOptions = '<option value="all"' + (f.queue === 'all' ? ' selected' : '') + '>Everyone in my scope</option>' + QUEUES.map(function (q) {
    return '<option value="' + q[0] + '"' + (f.queue === q[0] ? ' selected' : '') + '>' + esc(q[1]) + '</option>';
  }).join('');
  var statusOptions = ['', 'new', 'in_followup', 'returning', 'closed', 'safeguarding_review'].map(function (s) {
    return '<option value="' + s + '"' + (f.status === s ? ' selected' : '') + '>' + esc(s ? (STAGE_LABELS[s] || s) : 'Any stage') + '</option>';
  }).join('');
  var html =
    '<div class="page-head"><h1>' + (mine ? 'My registrations' : 'People') + '</h1>' +
    '<p>' + (mine ? 'People you registered. After a follow-up moves to another worker you keep a summary view here.' : 'Only people inside your assemblies, team or assignments are shown.') + '</p></div>' +
    (canRegister() ? '<button type="button" class="btn btn-large" id="people-register">＋ Register newcomer</button><div class="spacer"></div>' : '') +
    (mine ? '<p><a href="#/people">← All people in my scope</a></p>' :
    '<div class="card"><form id="people-filters" novalidate><div class="filter-grid">' +
    '<div class="field"><label for="pf-search">Search by name</label><input type="search" id="pf-search" value="' + esc(f.search) + '" placeholder="Type a name…"></div>' +
    '<div class="field"><label for="pf-queue">Queue</label><select id="pf-queue">' + queueOptions + '</select></div>' +
    '<div class="field"><label for="pf-assembly">Assembly</label><select id="pf-assembly">' + asmOptions + '</select></div>' +
    '<div class="field"><label for="pf-worker">Worker</label><select id="pf-worker"><option value="">Any worker</option></select></div>' +
    '<div class="field"><label for="pf-status">Stage</label><select id="pf-status">' + statusOptions + '</select></div>' +
    '<div class="field"><label for="pf-event">Service or event</label><input type="text" id="pf-event" value="' + esc(f.event) + '" placeholder="e.g. Sunday service"></div>' +
    '<div class="field"><label for="pf-from">From date</label><input type="date" id="pf-from" value="' + esc(f.from) + '"></div>' +
    '<div class="field"><label for="pf-to">To date</label><input type="date" id="pf-to" value="' + esc(f.to) + '"></div>' +
    '</div><div class="form-actions"><button type="submit" class="btn" id="pf-apply">Apply filters</button>' +
    '<button type="button" class="btn btn-secondary" id="pf-clear">Clear filters</button></div></form></div>') +
    '<div id="people-alert"></div><div class="split-layout"><div class="split-main"><div id="people-results">' + loadingHtml('Loading people…') + '</div></div>' +
    '<aside class="split-detail" id="people-detail" aria-label="Selected person"><div class="card"><h2>Person detail</h2><p class="muted">Select a person to preview their next action and history here. Open the full record for actions.</p></div></aside></div>';
  setMain(html);
  var reg = $('#people-register');
  if (reg) reg.addEventListener('click', function () { go('register'); });

  function load() {
    var results = $('#people-results');
    results.innerHTML = loadingHtml('Loading people…');
    var promise;
    if (mine) {
      promise = api('/api/people/mine/registrations');
    } else {
      var params = [];
      if (f.queue && f.queue !== 'all') params.push('queue=' + encodeURIComponent(f.queue));
      else params.push('queue=all');
      if (f.search) params.push('search=' + encodeURIComponent(f.search));
      if (f.assembly_id) params.push('assembly_id=' + encodeURIComponent(f.assembly_id));
      if (f.worker_id) params.push('worker_id=' + encodeURIComponent(f.worker_id));
      if (f.status) params.push('status=' + encodeURIComponent(f.status));
      if (f.from) params.push('from=' + encodeURIComponent(f.from));
      if (f.to) params.push('to=' + encodeURIComponent(f.to));
      if (f.event) params.push('event=' + encodeURIComponent(f.event));
      promise = api('/api/people?' + params.join('&'));
    }
    promise.then(function (data) {
      var people = listFrom(data, ['people', 'registrations', 'results']);
      renderPeopleResults(people, mine);
    }).catch(function (err) {
      if (handleGlobalError(err)) return;
      results.innerHTML = '';
      setAlert($('#people-alert'), 'error', err.message);
    });
  }
  function renderPeopleResults(people, isMine) {
    var results = $('#people-results');
    var queueLabel = isMine ? 'My registrations' : (QUEUE_LABELS[f.queue] || 'People');
    if (!people.length) {
      results.innerHTML = '<p class="muted">' + esc(queueLabel) + ' · 0 people</p>' +
        emptyHtml('Nobody here yet', isMine ? 'When you register a newcomer or outreach contact, they will appear here.' : 'No one matches this queue and filters. Try clearing a filter, or register a newcomer.');
      return;
    }
    var cards = people.map(personCardHtml).join('');
    var rows = people.map(function (p) {
      var id = pick(p, ['id', 'person_id'], '');
      var due = dueText(p);
      return '<tr data-person="' + esc(id) + '" tabindex="0" aria-label="Preview ' + esc(personName(p)) + '"><td><strong>' + esc(personName(p)) + '</strong><br><span class="muted small">' + esc(personSubline(p)) + '</span></td>' +
        '<td>' + personBadges(p) + '</td>' +
        '<td>' + esc(pick(p, ['current_worker', 'current_worker_name', 'assigned_worker_name', 'worker_name'], '—')) + '</td>' +
        '<td>' + esc(pick(p, ['next_action', 'next_step'], '—')) + (due.text ? '<br><span class="row-due ' + due.cls + '">' + esc(due.text) + '</span>' : '') + '</td>' +
        '<td>' + esc(fmtDate(pick(p, ['first_visit_date', 'visit_date', 'date_met'], ''))) + '</td></tr>';
    }).join('');
    results.innerHTML =
      '<p class="muted">' + esc(queueLabel) + ' · ' + people.length + (people.length === 1 ? ' person' : ' people') + '</p>' +
      '<div class="people-cards diary-list">' + cards + '</div>' +
      '<div class="people-table-wrap"><table><thead><tr><th scope="col">Person</th><th scope="col">Stage &amp; state</th><th scope="col">Current worker</th><th scope="col">Next action</th><th scope="col">First visit / met</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    function selectRow(tr) {
      $all('tr[data-person]', results).forEach(function (x) { x.classList.toggle('selected', x === tr); });
      previewPerson(tr.getAttribute('data-person'));
    }
    $all('tr[data-person]', results).forEach(function (tr) {
      tr.addEventListener('click', function () { selectRow(tr); });
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectRow(tr); } });
      tr.addEventListener('dblclick', function () { go('people/' + encodeURIComponent(tr.getAttribute('data-person'))); });
    });
    restoreScroll('people');
    if (state.peopleSelection) {
      var sel = $('tr[data-person="' + state.peopleSelection + '"]', results);
      if (sel) selectRow(sel);
    }
  }

  if (!mine) {
    loadWorkers().then(function (workers) {
      var sel = $('#pf-worker');
      if (!sel) return;
      workers.forEach(function (w) {
        var opt = document.createElement('option');
        opt.value = pick(w, ['id', 'account_id'], '');
        opt.textContent = displayNameOf(w);
        if (String(opt.value) === String(f.worker_id)) opt.selected = true;
        sel.appendChild(opt);
      });
    });
    $('#people-filters').addEventListener('submit', function (e) {
      e.preventDefault();
      state.peopleFilters = {
        queue: $('#pf-queue').value, search: $('#pf-search').value.trim(),
        assembly_id: $('#pf-assembly').value, worker_id: $('#pf-worker').value,
        status: $('#pf-status').value, from: $('#pf-from').value, to: $('#pf-to').value,
        event: $('#pf-event').value.trim()
      };
      f = state.peopleFilters;
      load();
    });
    $('#pf-clear').addEventListener('click', function () {
      state.peopleFilters = { queue: 'all', search: '', assembly_id: '', worker_id: '', status: '', from: '', to: '', event: '' };
      renderPeople({});
    });
    var searchTimer = null;
    $('#pf-search').addEventListener('input', function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        state.peopleFilters.search = $('#pf-search').value.trim();
        f = state.peopleFilters;
        load();
      }, 450);
    });
  }
  load();
}

/* ============================ Register newcomer ============================ */

function permissionRowsHtml() {
  return CHANNELS.map(function (ch) {
    return '<div class="perm-row"><div class="perm-channel">' + CHANNEL_LABELS[ch] + '</div>' +
      '<label for="perm-' + ch + '-status" class="small">Permission to ' + ch + '</label>' +
      '<select id="perm-' + ch + '-status">' +
      '<option value="unknown">Not asked yet / unknown</option>' +
      '<option value="granted">Granted — they said yes</option>' +
      '<option value="declined">Declined — they said no</option>' +
      '</select>' +
      '<div class="perm-how-field" id="perm-' + ch + '-how-wrap" hidden>' +
      '<label for="perm-' + ch + '-how" class="small">How was this agreed? (optional)</label>' +
      '<input type="text" id="perm-' + ch + '-how" placeholder="e.g. Gave number on welcome card">' +
      '</div></div>';
  }).join('');
}
function bindPermissionDisclosure() {
  CHANNELS.forEach(function (ch) {
    var sel = $('#perm-' + ch + '-status');
    var wrap = $('#perm-' + ch + '-how-wrap');
    if (!sel || !wrap) return;
    function sync() { wrap.hidden = sel.value === 'unknown'; }
    sel.addEventListener('change', sync);
    sync();
  });
}

function renderRegister() {
  if (!canRegister()) { setMain(alertHtml('warn', 'Your role does not include registering newcomers.')); return; }
  var asmList = assemblies();
  var defaultAsm = asmList.length ? asmList[0].id : '';
  var today = todayInTz(assemblyTz(defaultAsm));
  var html =
    '<div class="page-head"><h1>Register newcomer</h1><p>Record only what the person has shared. Unknown or declined contact permission is respected — no outreach happens without a clear yes.</p></div>' +
    '<div id="reg-alert"></div>' +
    '<form id="register-form" novalidate>' +
    '<div class="segmented" role="group" aria-label="Person type">' +
    '<button type="button" id="kind-first" class="active" aria-pressed="true">First-time visitor</button>' +
    '<button type="button" id="kind-outreach" aria-pressed="false">Outreach contact</button>' +
    '</div>' +
    '<fieldset><legend>About the person</legend>' +
    '<div class="field"><label for="reg-assembly">Assembly</label><select id="reg-assembly" required>' +
    asmList.map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(pick(a, ['name'], '')) + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label for="reg-name">Full name</label><input type="text" id="reg-name" autocomplete="off" required aria-describedby="reg-name-error"><p class="field-error" id="reg-name-error" hidden>Enter the person’s name.</p></div>' +
    '<div class="field"><label for="reg-gender">Gender (optional)</label><select id="reg-gender"><option value="">Not recorded</option><option value="female">Female</option><option value="male">Male</option></select></div>' +
    '<div class="field"><label for="reg-age">Age group</label><select id="reg-age" required aria-describedby="reg-age-error">' +
    '<option value="">Choose an age group</option>' + AGE_BANDS.map(function (b) { return '<option value="' + esc(b) + '">' + esc(b) + '</option>'; }).join('') + '</select>' +
    '<p class="field-error" id="reg-age-error" hidden>Choose an age group.</p>' +
    '<p class="hint">If they are exactly 30, 45 or 60, choose the group that starts at that age.</p>' +
    '<div class="safeguard-note" id="reg-minor-note" role="note" hidden><strong>Under 18 — safeguarding applies.</strong> This registration goes to a pastor for safeguarding review. Direct outreach to the young person stays off; any follow-up happens only through a parent or guardian process the pastor approves.</div></div></fieldset>' +
    '<fieldset><legend>Visit or outreach</legend>' +
    '<div id="reg-visit-fields">' +
    '<div class="field"><label for="reg-visit-date">Visit date</label><input type="date" id="reg-visit-date" value="' + esc(today) + '" required></div>' +
    '</div>' +
    '<div id="reg-outreach-fields" hidden>' +
    '<div class="field"><label for="reg-date-met">Date met</label><input type="date" id="reg-date-met" value="' + esc(today) + '"></div>' +
    '</div>' +
    '<div class="field"><label for="reg-event">Service or event (optional)</label><input type="text" id="reg-event" list="wd-services" placeholder="e.g. Sunday Light Service"><datalist id="wd-services"><option value="Sunday Light Service"></option><option value="Charismatic Hour"></option><option value="Charismatic Night"></option><option value="Outreach"></option></datalist></div>' +
    '<div class="field"><label for="reg-source">How did they hear about us? (optional)</label><input type="text" id="reg-source" placeholder="e.g. Invited by a friend, outreach, online"></div></fieldset>' +
    '<fieldset><legend>Introduced by</legend>' +
    '<div class="field"><label for="reg-introduced-worker">Worker who introduced them (optional)</label><select id="reg-introduced-worker"><option value="">Not a worker / not recorded</option></select></div>' +
    '<div class="field"><label for="reg-introduced-name">Or their name (optional)</label><input type="text" id="reg-introduced-name" placeholder="Name of the person who brought them"></div>' +
    '<p class="hint">“Registered by” is recorded automatically from your sign-in and stays separate from who introduced them.</p></fieldset>' +
    '<fieldset><legend>Contact details &amp; permission</legend>' +
    '<div class="field"><label for="reg-phone">Phone (optional)</label><input type="tel" id="reg-phone" autocomplete="off"></div>' +
    '<div class="field"><label for="reg-email">Email (optional)</label><input type="email" id="reg-email" autocomplete="off"></div>' +
    '<div class="field"><label for="reg-birthday">Birthday (optional)</label><input type="date" id="reg-birthday" autocomplete="off"><p class="hint">Only the month and day are kept, for a birthday greeting. The year is never stored.</p></div>' +
    '<div class="field"><label for="reg-pref-method">Preferred contact method (optional)</label><select id="reg-pref-method"><option value="">No preference recorded</option>' +
    CHANNELS.map(function (ch) { return '<option value="' + ch + '">' + CHANNEL_LABELS[ch] + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label for="reg-pref-time">Preferred time (optional)</label><input type="text" id="reg-pref-time" placeholder="e.g. Evenings after 6 pm"></div>' +
    '<p class="hint">For each channel, record exactly what the person agreed to. “Unknown” means we do not contact them that way until they say yes.</p>' +
    '<div class="perm-grid">' + permissionRowsHtml() + '</div>' +
    '</fieldset>' +
    '<div class="field"><label for="reg-note">Registration note (optional)</label><textarea id="reg-note" placeholder="Anything the follow-up worker should know"></textarea></div>' +
    '<div class="form-actions"><button type="submit" class="btn" id="reg-submit">Save registration</button>' +
    '<button type="button" class="btn btn-secondary" id="reg-cancel">Cancel</button></div>' +
    '</form>';
  setMain(html);

  var kind = 'first_time_visitor';
  var submitKey = idempotencyKey();
  function setKind(k) {
    kind = k;
    $('#kind-first').classList.toggle('active', k === 'first_time_visitor');
    $('#kind-outreach').classList.toggle('active', k === 'outreach_contact');
    $('#kind-first').setAttribute('aria-pressed', k === 'first_time_visitor' ? 'true' : 'false');
    $('#kind-outreach').setAttribute('aria-pressed', k === 'outreach_contact' ? 'true' : 'false');
    $('#reg-visit-fields').hidden = k !== 'first_time_visitor';
    $('#reg-outreach-fields').hidden = k !== 'outreach_contact';
  }
  $('#kind-first').addEventListener('click', function () { setKind('first_time_visitor'); });
  $('#kind-outreach').addEventListener('click', function () { setKind('outreach_contact'); });
  $('#reg-assembly').addEventListener('change', function () {
    var t = todayInTz(assemblyTz($('#reg-assembly').value));
    $('#reg-visit-date').value = t;
    $('#reg-date-met').value = t;
  });
  bindPermissionDisclosure();
  $('#reg-age').addEventListener('change', function () {
    $('#reg-minor-note').hidden = $('#reg-age').value !== 'Below 18';
    $('#reg-age').removeAttribute('aria-invalid');
    $('#reg-age-error').hidden = true;
  });
  $('#reg-name').addEventListener('input', function () {
    $('#reg-name').removeAttribute('aria-invalid');
    $('#reg-name-error').hidden = true;
  });
  var regDraftKey = 'register';
  var regDraft = readDraft(regDraftKey);
  if (regDraft) {
    if (regDraft.kind) setKind(regDraft.kind);
    ['reg-name', 'reg-gender', 'reg-age', 'reg-event', 'reg-source', 'reg-introduced-name', 'reg-phone', 'reg-email', 'reg-pref-method', 'reg-pref-time', 'reg-note'].forEach(function (id) {
      var el = $('#' + id);
      if (el && regDraft[id] !== undefined) el.value = regDraft[id];
    });
    CHANNELS.forEach(function (ch) {
      var st = $('#perm-' + ch + '-status'); var how = $('#perm-' + ch + '-how');
      if (st && regDraft['perm-' + ch + '-status']) { st.value = regDraft['perm-' + ch + '-status']; st.dispatchEvent(new Event('change')); }
      if (how && regDraft['perm-' + ch + '-how']) how.value = regDraft['perm-' + ch + '-how'];
    });
    $('#reg-minor-note').hidden = $('#reg-age').value !== 'Below 18';
    setAlert($('#reg-alert'), 'info', 'Your unsaved registration is still here. Review it, then save when ready.');
  }
  $('#register-form').addEventListener('input', function () {
    var d = { kind: kind };
    ['reg-name', 'reg-gender', 'reg-age', 'reg-event', 'reg-source', 'reg-introduced-name', 'reg-phone', 'reg-email', 'reg-pref-method', 'reg-pref-time', 'reg-note'].forEach(function (id) {
      var el = $('#' + id); if (el) d[id] = el.value;
    });
    CHANNELS.forEach(function (ch) {
      var st = $('#perm-' + ch + '-status'); var how = $('#perm-' + ch + '-how');
      if (st) d['perm-' + ch + '-status'] = st.value;
      if (how) d['perm-' + ch + '-how'] = how.value;
    });
    saveDraft(regDraftKey, d);
  });
  loadWorkers().then(function (workers) {
    var sel = $('#reg-introduced-worker');
    if (!sel) return;
    workers.forEach(function (w) {
      var opt = document.createElement('option');
      opt.value = pick(w, ['id', 'account_id'], '');
      opt.textContent = displayNameOf(w);
      sel.appendChild(opt);
    });
  });
  $('#reg-cancel').addEventListener('click', function () { go('people'); });

  function buildBody(confirmDuplicate, key) {
    var permissions = CHANNELS.map(function (ch) {
      var p = { channel: ch, status: $('#perm-' + ch + '-status').value };
      var how = $('#perm-' + ch + '-how').value.trim();
      if (how) p.how = how;
      return p;
    });
    var body = {
      assembly_id: $('#reg-assembly').value,
      person_kind: kind,
      full_name: $('#reg-name').value.trim(),
      age_band: $('#reg-age').value,
      permissions: permissions,
      idempotency_key: key || submitKey
    };
    var gender = $('#reg-gender').value; if (gender) body.gender = gender;
    var phone = $('#reg-phone').value.trim(); if (phone) body.phone = phone;
    var email = $('#reg-email').value.trim(); if (email) body.email = email;
    var bday = $('#reg-birthday') ? $('#reg-birthday').value : '';
    if (bday) { var bp = bday.split('-'); body.birth_month = Number(bp[1]); body.birth_day = Number(bp[2]); }
    var pm = $('#reg-pref-method').value; if (pm) body.preferred_method = pm;
    var pt = $('#reg-pref-time').value.trim(); if (pt) body.preferred_time = pt;
    if (kind === 'first_time_visitor') body.visit_date = $('#reg-visit-date').value;
    else { var dm = $('#reg-date-met').value; if (dm) body.date_met = dm; }
    var ev = $('#reg-event').value.trim(); if (ev) body.service_or_event = ev;
    var src = $('#reg-source').value.trim(); if (src) body.invitation_source = src;
    var iw = $('#reg-introduced-worker').value;
    var iname = $('#reg-introduced-name').value.trim();
    if (iw) body.introduced_by_account_id = iw;
    else if (iname) body.introduced_by_name = iname;
    var note = $('#reg-note').value.trim(); if (note) body.registration_note = note;
    if (confirmDuplicate) body.confirm_duplicate = true;
    return body;
  }
  function submit(confirmDuplicate) {
    var btn = $('#reg-submit');
    /* A confirmed-duplicate resend is a new submission, so it gets a fresh
       idempotency key (the first attempt created nothing). */
    var key = confirmDuplicate ? idempotencyKey() : submitKey;
    return withBusy(btn, api('/api/people/register', { method: 'POST', body: buildBody(confirmDuplicate, key) }))
      .then(function (data) {
        clearDraft(regDraftKey);
        var person = data.person || data;
        var id = pick(person, ['id', 'person_id'], '');
        toast('Registration saved.', 'ok');
        if (id) go('people/' + encodeURIComponent(id));
        else go('people?mine=1');
      })
      .catch(function (err) {
        if (handleGlobalError(err)) return;
        if (err.code === 'DUPLICATE_POSSIBLE' && !confirmDuplicate) {
          return confirmDialog('Possible duplicate — please review',
            'Someone with this phone or email may already be registered. To protect their privacy we do not show you that record. Families sometimes share a phone number, so you may save this as a separate person — records are never merged automatically.',
            'Save as a separate person', 'Go back and check')
            .then(function (yes) { if (yes) return submit(true); });
        }
        submitKey = idempotencyKey(); /* corrected resubmit must not replay this attempt */
        setAlert($('#reg-alert'), 'error', err.code === 'NETWORK'
          ? 'Couldn’t save the registration. Everything you typed is still here — check your connection and save again.'
          : err.message);
        $('#reg-alert').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
  }
  $('#register-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var firstBad = null;
    if (!$('#reg-name').value.trim()) { $('#reg-name').setAttribute('aria-invalid', 'true'); $('#reg-name-error').hidden = false; firstBad = firstBad || $('#reg-name'); }
    if (!$('#reg-age').value) { $('#reg-age').setAttribute('aria-invalid', 'true'); $('#reg-age-error').hidden = false; firstBad = firstBad || $('#reg-age'); }
    if (!$('#reg-assembly').value) { firstBad = firstBad || $('#reg-assembly'); }
    if (firstBad) {
      setAlert($('#reg-alert'), 'error', 'A few details still need attention — they are marked below.');
      firstBad.focus();
      return;
    }
    if (kind === 'first_time_visitor' && !$('#reg-visit-date').value) {
      setAlert($('#reg-alert'), 'error', 'Enter the visit date for a first-time visitor.');
      return;
    }
    setAlert($('#reg-alert'), '', '');
    submit(false);
  });
}

/* ============================ Person detail ============================ */

function permissionSummaryHtml(permissions, person) {
  var list = asArray(permissions);
  var byChannel = {};
  list.forEach(function (p) { byChannel[p.channel] = p; });
  var rows = CHANNELS.map(function (ch) {
    var p = byChannel[ch];
    var status = p ? String(pick(p, ['status'], 'unknown')).toLowerCase() : 'unknown';
    var kind = status === 'granted' ? 'ok' : status === 'declined' || status === 'withdrawn' ? 'danger' : 'warn';
    var label = status === 'granted' ? 'Granted' : status === 'declined' ? 'Declined' : status === 'withdrawn' ? 'Withdrawn' : 'Unknown — do not use';
    var how = p ? pick(p, ['how', 'how_agreed'], '') : '';
    return '<div class="row-between"><span><strong>' + CHANNEL_LABELS[ch] + '</strong>' + (how ? ' <span class="muted small">(' + esc(how) + ')</span>' : '') + '</span>' + badge(label, kind) + '</div>';
  }).join('');
  return '<div class="stack">' + rows + '</div>';
}

function buildTimeline(data, person) {
  var timeline = listFrom(person, ['timeline', 'history', 'events']);
  if (!timeline.length) timeline = listFrom(data, ['timeline', 'history', 'events']);
  if (timeline.length) {
    return timeline.map(function (t) {
      var kind = pick(t, ['type', 'kind'], '');
      var body = pick(t, ['body', 'summary', 'text', 'note', 'details'], '');
      var restricted = t.audience === 'restricted' || t.restricted === true || (kind === 'comment' && /\(restricted\)/.test(body));
      var title = pick(t, ['title', 'label', 'type_label'], '');
      if (!title) {
        if (kind === 'visit') title = /^Return visit/.test(body) ? 'Return visit' : 'First visit';
        else if (kind === 'comment') title = restricted ? 'Restricted pastoral note' : 'Shared comment';
        else title = humanizeType(kind || 'Update');
      }
      return {
        when: pick(t, ['at', 'occurred_at', 'created_at', 'date', 'visit_date', 'when'], ''),
        title: title,
        body: body,
        restricted: restricted
      };
    }).sort(function (a, b) { return String(a.when).localeCompare(String(b.when)); });
  }
  var src = person && (person.visits || person.attempts || person.comments) ? person : data;
  var items = [];
  listFrom(src, ['visits']).forEach(function (v) {
    items.push({ when: pick(v, ['visit_date', 'date'], ''), title: pick(v, ['kind'], '') === 'return' ? 'Return visit' : 'First visit', body: pick(v, ['service_or_event'], ''), restricted: false });
  });
  listFrom(src, ['attempts', 'feedback']).forEach(function (a) {
    items.push({
      when: pick(a, ['occurred_at', 'created_at'], ''),
      title: 'Contact attempt — ' + (OUTCOME_LABELS[pick(a, ['outcome'], '')] || pick(a, ['outcome'], '')),
      body: [pick(a, ['summary'], ''), pick(a, ['next_step'], '') ? 'Next step: ' + pick(a, ['next_step'], '') : '', pick(a, ['worker_name', 'worker'], '') ? 'By ' + pick(a, ['worker_name', 'worker'], '') : ''].filter(Boolean).join('\n'),
      restricted: false
    });
  });
  listFrom(src, ['comments']).forEach(function (c) {
    items.push({
      when: pick(c, ['created_at'], ''),
      title: (c.audience === 'restricted' ? 'Restricted pastoral note' : 'Shared comment') + (pick(c, ['author_name', 'author'], '') ? ' — ' + pick(c, ['author_name', 'author'], '') : ''),
      body: pick(c, ['body', 'text'], ''),
      restricted: c.audience === 'restricted'
    });
  });
  listFrom(src, ['assignments', 'assignment_history']).forEach(function (a) {
    items.push({
      when: pick(a, ['created_at', 'assigned_at'], ''),
      title: 'Assignment — ' + String(pick(a, ['status'], '')).replace(/_/g, ' '),
      body: [pick(a, ['worker_name'], '') ? 'Worker: ' + pick(a, ['worker_name'], '') : '', pick(a, ['instructions'], '')].filter(Boolean).join('\n'),
      restricted: false
    });
  });
  var note = pick(person, ['registration_note'], '');
  if (note) items.push({ when: pick(person, ['created_at'], ''), title: 'Registration note', body: note, restricted: false });
  return items.sort(function (a, b) { return String(a.when).localeCompare(String(b.when)); });
}
function humanizeType(t) {
  var map = {
    visit: 'Visit', return_visit: 'Return visit', attempt: 'Contact attempt', feedback: 'Feedback',
    comment: 'Comment', assignment: 'Assignment', reassignment: 'Reassignment', whatsapp: 'WhatsApp follow-up',
    permission: 'Permission change', safeguarding: 'Safeguarding decision', closed: 'Follow-up closed', reopened: 'Follow-up reopened'
  };
  return map[t] || String(t || 'Update').replace(/_/g, ' ');
}

function renderPersonDetail(personId) {
  setMain(loadingHtml('Loading person…'));
  api('/api/people/' + encodeURIComponent(personId)).then(function (data) {
    var person = data.person || data;
    var tier = pick(data, ['tier', 'visibility', 'visibility_tier'], pick(person, ['tier', 'visibility'], 'full'));
    if (tier === 'registrar_summary') return renderRegistrarSummary(person, data);
    if (tier === 'task_scoped') return renderTaskScopedPerson(person, data);
    return renderFullPerson(person, data, personId);
  }).catch(function (err) {
    if (handleGlobalError(err)) return;
    setMain('<p><a href="#/people">← Back to people</a></p>' + errorAlertFor(err));
  });
}

function renderRegistrarSummary(person, data) {
  var html =
    '<p><a href="#/people?mine=1">← Back to my registrations</a></p>' +
    '<div class="detail-head"><h1>' + esc(personName(person)) + '</h1>' +
    '<div class="card-badges">' + personBadges(person) + '</div>' +
    '<div class="restricted-note" role="note"><strong>Why you see a summary:</strong> you registered this person, and their follow-up is now with another worker. Contact details, feedback and comments stay with the current worker and the pastoral team, so one person is never contacted twice by mistake.</div>' +
    '<dl class="kv">' +
    '<dt>Stage</dt><dd>' + esc(STAGE_LABELS[pick(person, ['person_stage', 'stage'], '')] || '—') + '</dd>' +
    '<dt>First visit / met</dt><dd>' + esc(fmtDate(pick(person, ['first_visit_date', 'visit_date', 'date_met'], '')) || '—') + '</dd>' +
    '<dt>Assembly</dt><dd>' + esc(assemblyName(pick(person, ['assembly_id'], '')) || '—') + '</dd>' +
    '</dl></div>' +
    '<div class="card"><h2>What you can do</h2><p>If you meet this person again, tell the pastor or the current worker so their record stays accurate. Thank you for registering them.</p>' +
    (canRegister() ? '<div class="form-actions"><button type="button" class="btn" id="summary-register">Register someone else</button></div>' : '') + '</div>';
  setMain(html);
  var b = $('#summary-register');
  if (b) b.addEventListener('click', function () { go('register'); });
}

function renderTaskScopedPerson(person, data) {
  var nextObj = person.next_action && typeof person.next_action === 'object' ? person.next_action : {};
  var assignment = person.assignment || {};
  var task = data.task || data.open_task || {};
  var taskId = pick(task, ['id', 'task_id'], pick(nextObj, ['task_id', 'id'], pick(data, ['task_id', 'open_task_id'], '')));
  var first = pick(person, ['first_name'], (personName(person) || '').split(' ')[0]);
  var allowedList = asArray(pick(person, ['allowed_channels'], pick(data, ['allowed_channels'], pick(task, ['allowed_channels'], []))));
  var html =
    '<p><a href="#/tasks">← Back to my tasks</a></p>' +
    '<div class="detail-head"><h1>' + esc(first || 'Your task') + '</h1>' +
    '<div class="card-badges">' + badge('Task view — limited details', 'info') + dueBadge({ due_at: pick(nextObj, ['due_at'], pick(task, ['due_at', 'deadline'], '')), status: 'open' }) + '</div>' +
    '<div class="restricted-note" role="note"><strong>Why details are limited:</strong> this task view shows only what you need — a first name, the allowed way to make contact, and your instructions. The full record stays with the pastoral team.</div>' +
    '<dl class="kv">' +
    '<dt>Your task</dt><dd>' + esc(pick(nextObj, ['title'], pick(task, ['title', 'next_action', 'next_step'], 'Follow-up'))) + '</dd>' +
    '<dt>Allowed contact</dt><dd>' + esc(allowedList.map(function (c) { return CHANNEL_LABELS[c] || c; }).join(', ') || CHANNEL_LABELS[pick(nextObj, ['action_type'], pick(task, ['action_type'], ''))] || 'As instructed') + '</dd>' +
    '<dt>Due</dt><dd>' + esc(fmtDateTime(pick(nextObj, ['due_at'], pick(task, ['due_at', 'deadline'], ''))) || '—') + '</dd>' +
    '<dt>Instructions</dt><dd>' + esc(pick(assignment, ['instructions'], pick(task, ['instructions'], '—'))) + '</dd>' +
    '</dl>' +
    (taskId ? '<div class="form-actions"><button type="button" class="btn" id="scoped-open-task">Open task &amp; record feedback</button></div>' : '') +
    '</div>';
  setMain(html);
  var b = $('#scoped-open-task');
  if (b) b.addEventListener('click', function () { go('tasks/' + encodeURIComponent(taskId)); });
}

function renderFullPerson(person, data, personId) {
  var permissions = listFrom(data, ['permissions', 'contact_permissions']);
  if (!permissions.length && person.permissions) permissions = asArray(person.permissions);
  var assignment = person.assignment || data.current_assignment || data.assignment || person.current_assignment || null;
  var nextObj = person.next_action && typeof person.next_action === 'object' ? person.next_action : null;
  var openTask = data.open_task || data.current_task || nextObj || null;
  var openTaskId = pick(openTask || {}, ['id', 'task_id'], pick(person, ['open_task_id', 'current_task_id'], ''));
  var isMine = !!openTaskId && ((assignment && String(pick(assignment, ['worker_account_id', 'worker_id'], '')) === String(account().id)) || data.has_open_task === true || data.can_record_feedback === true);
  var canRestricted = data.can_add_restricted === true || data.can_view_restricted === true || person.can_view_restricted === true || isPastor() || canViewConfidential();
  var closed = pick(person, ['person_stage', 'stage'], '') === 'closed' || !!pick(person, ['closed_reason'], '');
  var minor = pick(person, ['age_band'], '') === 'Below 18' || person.safeguarding_flag === true;
  var timeline = buildTimeline(data, person);
  var nextAction = nextObj ? pick(nextObj, ['title', 'next_action', 'next_step'], '') : pick(person, ['next_action', 'next_step'], pick(openTask || {}, ['next_action', 'next_step', 'title'], ''));
  if (nextAction && typeof nextAction === 'object') nextAction = pick(nextAction, ['title'], '');
  var nextDue = pick(nextObj || {}, ['due_at'], pick(person, ['next_contact_date', 'next_due'], pick(openTask || {}, ['due_at', 'deadline'], '')));
  if (!nextDue && nextObj) nextDue = pick(nextObj, ['due_at'], '');

  var trio =
    '<dl class="people-trio">' +
    '<div class="trio-item"><dt>Registered by</dt><dd>' + esc(pick(person, ['registered_by_name', 'registered_by'], '—')) + '</dd></div>' +
    '<div class="trio-item"><dt>Introduced by</dt><dd>' + esc(pick(person, ['introduced_by', 'introduced_by_name', 'introduced_by_worker_name'], '') || 'Not recorded') + '</dd></div>' +
    '<div class="trio-item"><dt>Current worker</dt><dd>' + esc(pick(person, ['current_worker_name', 'current_worker', 'assigned_worker_name'], pick(assignment || {}, ['worker_name', 'worker'], '')) || 'No active worker') + '</dd></div>' +
    '</dl>';
  var kv = '';
  kv += '<dt>Assembly</dt><dd>' + esc(assemblyName(pick(person, ['assembly_id'], '')) || pick(person, ['assembly_name'], '—')) + '</dd>';
  kv += '<dt>Age group</dt><dd>' + esc(pick(person, ['age_band'], '—')) + '</dd>';
  if (pick(person, ['gender'], '')) kv += '<dt>Gender</dt><dd>' + esc(pick(person, ['gender'], '')) + '</dd>';
  kv += '<dt>First visit / met</dt><dd>' + esc(fmtDate(pick(person, ['first_visit_date', 'visit_date', 'date_met'], '')) || '—') + '</dd>';
  if (pick(person, ['service_or_event'], '')) kv += '<dt>Service / event</dt><dd>' + esc(pick(person, ['service_or_event'], '')) + '</dd>';
  if (pick(person, ['invitation_source'], '')) kv += '<dt>Heard about us</dt><dd>' + esc(pick(person, ['invitation_source'], '')) + '</dd>';
  /* Next action is shown prominently above the facts, not buried in them. */
  if (closed && pick(person, ['closed_reason'], '')) kv += '<dt>Closed reason</dt><dd>' + esc(pick(person, ['closed_reason'], '')) + '</dd>';

  var contactHtml = '<h2>Contact details</h2>';
  var phone = pick(person, ['phone'], '');
  var email = pick(person, ['email'], '');
  if (phone || email) {
    contactHtml += '<dl class="kv">' +
      (phone ? '<dt>Phone</dt><dd>' + esc(phone) + '</dd>' : '') +
      (email ? '<dt>Email</dt><dd>' + esc(email) + '</dd>' : '') +
      (pick(person, ['preferred_method'], '') ? '<dt>Preferred method</dt><dd>' + esc(CHANNEL_LABELS[pick(person, ['preferred_method'], '')] || pick(person, ['preferred_method'], '')) + '</dd>' : '') +
      (pick(person, ['preferred_time'], '') ? '<dt>Preferred time</dt><dd>' + esc(pick(person, ['preferred_time'], '')) + '</dd>' : '') +
      '</dl><p class="hint">Only use a channel marked “Granted” below.</p>';
  } else {
    contactHtml += '<p class="muted">No contact details recorded. Follow-up needs a phone or email plus granted permission.</p>';
  }

  var timelineHtml = timeline.length
    ? '<ol class="timeline">' + timeline.map(function (t) {
        var audience = t.restricted
          ? '<div class="t-audience is-restricted">Restricted — pastor &amp; confidential access only</div>'
          : '<div class="t-audience">Shared with the care team</div>';
        return '<li' + (t.restricted ? ' class="is-restricted"' : '') + '><div class="t-when">' + esc(fmtDateTime(t.when) || fmtDate(t.when)) + '</div>' +
          '<div class="t-title">' + esc(t.title) + '</div>' + audience +
          (t.body ? '<div class="t-body' + (t.restricted ? ' comment-restricted' : '') + '">' + esc(t.body) + '</div>' : '') + '</li>';
      }).join('') + '</ol>'
    : emptyHtml('No history yet', 'Visits, contact attempts, comments and assignment changes will appear here in order.');

  var actions = '';
  actions += '<button type="button" class="btn btn-secondary" id="act-return-visit">Record return visit</button>';
  if (isMine && openTaskId) actions += '<button type="button" class="btn" id="act-feedback">Record feedback</button>';
  if (canAssign() && !closed) {
    actions += assignment
      ? '<button type="button" class="btn btn-secondary" id="act-reassign">Reassign follow-up</button>'
      : '<button type="button" class="btn" id="act-assign">Assign follow-up</button>';
  }
  if ((isPastor() || isLeader()) && !closed) actions += '<button type="button" class="btn btn-secondary" id="act-close">Close follow-up</button>';
  if ((isPastor() || isLeader()) && closed) actions += '<button type="button" class="btn" id="act-reopen">Reopen follow-up</button>';
  actions += '<button type="button" class="btn btn-secondary" id="act-permission">Record permission change</button>';
  if (isPastor() && minor) actions += '<button type="button" class="btn btn-accent" id="act-safeguarding">Safeguarding decision</button>';
  if (isPastor() || isLeader()) actions += '<button type="button" class="btn btn-secondary" id="act-update">Correct record</button>';
  actions += '<button type="button" class="btn btn-secondary" id="act-comment">Add comment</button>';

  var html =
    '<p><a href="#/people">← Back to people</a></p>' +
    '<div id="person-alert"></div>' +
    '<div class="detail-layout"><div>' +
    '<div class="detail-head"><h1>' + esc(personName(person)) + '</h1>' +
    '<div class="card-badges">' + personBadges(person) + (minor ? badge('Under 18 — safeguarding applies', 'danger') : '') + '</div>' +
    '<div class="detail-next"><p class="next-kicker">Next action</p><p class="next-title">' + esc(nextAction ? cleanActionTitle(nextAction, person) : 'None scheduled') + '</p>' +
    (nextDue ? '<p class="next-due">' + esc(fmtDateTime(nextDue)) + '</p>' : '<p class="next-due">No due time set. Assign a follow-up or record feedback to set the next step.</p>') + '</div>' +
    trio +
    '<dl class="kv">' + kv + '</dl></div>' +
    '<div class="card">' + contactHtml + '<hr class="divider"><h2>Contact permission</h2>' + permissionSummaryHtml(permissions, person) + '</div>' +
    '<div id="person-whatsapp"></div>' +
    '<div id="person-panel"></div>' +
    '<div class="card"><h2>History</h2>' + timelineHtml + '</div>' +
    '</div>' +
    '<aside class="detail-side"><div class="card"><h2>Actions</h2><div class="action-bar">' + actions + '</div>' +
    '<p class="hint">Actions appear according to your role. Contact permission is checked again when you assign or record feedback.</p></div></aside>' +
    '</div>';
  setMain(html);
  loadWhatsAppCard(personId, openTaskId || null, function () { renderPersonDetail(personId); });

  function panel(htmlInner) {
    var p = $('#person-panel');
    p.innerHTML = htmlInner;
    p.scrollIntoView({ behavior: 'smooth', block: 'start' });
    var first = $('input, select, textarea, button', p);
    if (first) first.focus();
    return p;
  }
  function closePanel() { $('#person-panel').innerHTML = ''; }
  function refresh(msg) {
    if (msg) toast(msg, 'ok');
    renderPersonDetail(personId);
  }
  function panelError(err) {
    if (handleGlobalError(err)) return;
    setAlert($('#person-alert'), 'error', err.message);
    $('#person-alert').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* --- return visit --- */
  $('#act-return-visit').addEventListener('click', function () {
    var today = todayInTz(assemblyTz(pick(person, ['assembly_id'], '')));
    panel('<div class="panel"><h3>Record return visit</h3><p class="hint">This adds a visit. The first visit date never changes. For an outreach contact, a first attendance sets their first visit date.</p>' +
      '<form id="rv-form" novalidate><div class="field"><label for="rv-date">Visit date</label><input type="date" id="rv-date" value="' + esc(today) + '" required></div>' +
      '<div class="field"><label for="rv-event">Service or event (optional)</label><input type="text" id="rv-event" list="wd-services"><datalist id="wd-services"><option value="Sunday Light Service"></option><option value="Charismatic Hour"></option><option value="Charismatic Night"></option></datalist></div>' +
      '<div class="form-actions"><button type="submit" class="btn" id="rv-submit">Save visit</button><button type="button" class="btn btn-secondary" id="rv-cancel">Cancel</button></div></form></div>');
    $('#rv-cancel').addEventListener('click', closePanel);
    $('#rv-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var body = { visit_date: $('#rv-date').value };
      var ev = $('#rv-event').value.trim(); if (ev) body.service_or_event = ev;
      if (!body.visit_date) { panelError(new ApiError('VALIDATION', 'Choose the visit date.')); return; }
      withBusy($('#rv-submit'), api('/api/people/' + encodeURIComponent(personId) + '/return_visit', { method: 'POST', body: body }))
        .then(function () { refresh('Return visit recorded.'); }).catch(panelError);
    });
  });

  /* --- feedback entry --- */
  var fb = $('#act-feedback');
  if (fb) fb.addEventListener('click', function () { go('tasks/' + encodeURIComponent(openTaskId)); });
  if (!fb && openTaskId) {
    /* Payload did not say whose task this is — check my tasks before offering feedback. */
    api('/api/tasks/mine').then(function (tdata) {
      var mine = listFrom(tdata, ['tasks']).some(function (t) { return String(pick(t, ['id', 'task_id'], '')) === String(openTaskId); });
      if (!mine) return;
      var bar = $('.action-bar');
      if (!bar || $('#act-feedback')) return;
      var btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn'; btn.id = 'act-feedback';
      btn.textContent = 'Record feedback';
      btn.addEventListener('click', function () { go('tasks/' + encodeURIComponent(openTaskId)); });
      bar.insertBefore(btn, bar.firstChild);
    }).catch(function () { /* feedback stays reachable from Tasks */ });
  }

  /* --- correct record (leader/pastor, audit-logged by field name) --- */
  var updBtn = $('#act-update');
  if (updBtn) updBtn.addEventListener('click', function () {
    panel('<div class="panel"><h3>Correct record</h3><p class="hint">Fix details recorded in error. Changes are audit-logged by field name. The first visit date is never changed here — use “Record return visit” for visits.</p>' +
      '<form id="upd-form" novalidate>' +
      '<div class="field"><label for="upd-name">Full name</label><input type="text" id="upd-name" value="' + esc(personName(person)) + '"></div>' +
      '<div class="field"><label for="upd-phone">Phone</label><input type="tel" id="upd-phone" value="' + esc(phone) + '"></div>' +
      '<div class="field"><label for="upd-email">Email</label><input type="email" id="upd-email" value="' + esc(email) + '"></div>' +
      '<div class="field"><label for="upd-age">Age group</label><select id="upd-age">' + AGE_BANDS.map(function (b) { return '<option value="' + esc(b) + '"' + (pick(person, ['age_band'], '') === b ? ' selected' : '') + '>' + esc(b) + '</option>'; }).join('') + '</select>' +
      '<p class="hint">If they are exactly 30, 45 or 60, choose the group that starts at that age.</p></div>' +
      '<div class="field"><label for="upd-pref-method">Preferred contact method</label><select id="upd-pref-method"><option value="">No preference recorded</option>' +
      CHANNELS.map(function (ch) { return '<option value="' + ch + '"' + (pick(person, ['preferred_method'], '') === ch ? ' selected' : '') + '>' + CHANNEL_LABELS[ch] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="upd-pref-time">Preferred time</label><input type="text" id="upd-pref-time" value="' + esc(pick(person, ['preferred_time'], '')) + '"></div>' +
      '<div class="form-actions"><button type="submit" class="btn" id="upd-submit">Save correction</button><button type="button" class="btn btn-secondary" id="upd-cancel">Cancel</button></div></form></div>');
    $('#upd-cancel').addEventListener('click', closePanel);
    $('#upd-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var fields = {};
      var name = $('#upd-name').value.trim();
      if (name && name !== personName(person)) fields.full_name = name;
      if ($('#upd-phone').value.trim() !== phone) fields.phone = $('#upd-phone').value.trim();
      if ($('#upd-email').value.trim() !== email) fields.email = $('#upd-email').value.trim();
      if ($('#upd-age').value !== pick(person, ['age_band'], '')) fields.age_band = $('#upd-age').value;
      if ($('#upd-pref-method').value !== pick(person, ['preferred_method'], '')) fields.preferred_method = $('#upd-pref-method').value;
      if ($('#upd-pref-time').value.trim() !== pick(person, ['preferred_time'], '')) fields.preferred_time = $('#upd-pref-time').value.trim();
      if (!Object.keys(fields).length) { panelError(new ApiError('VALIDATION', 'Nothing has changed yet — edit a field first.')); return; }
      withBusy($('#upd-submit'), api('/api/people/' + encodeURIComponent(personId) + '/update', { method: 'POST', body: fields }))
        .then(function () { refresh('Record corrected.'); }).catch(panelError);
    });
  });

  /* --- assign --- */
  var assignBtn = $('#act-assign');
  if (assignBtn) assignBtn.addEventListener('click', function () {
    panel('<div class="panel"><h3>Assign follow-up</h3>' + loadingHtml('Loading eligible workers…') + '</div>');
    api('/api/people/' + encodeURIComponent(personId) + '/assignable_workers').then(function (wdata) {
      var workers = listFrom(wdata, ['workers', 'assignable_workers']);
      var restrictions = pick(wdata, ['contact_restrictions', 'restrictions'], '');
      var restrictionsList = asArray(wdata.contact_restrictions || wdata.restrictions);
      var restrictionText = typeof restrictions === 'string' && restrictions ? restrictions
        : restrictionsList.map(function (r) { return typeof r === 'string' ? r : pick(r, ['text', 'message', 'reason'], ''); }).filter(Boolean).join(' ');
      var workerHtml = workers.length ? workers.map(function (w, i) {
        var wid = pick(w, ['id', 'account_id', 'worker_account_id'], '');
        var open = pick(w, ['open_tasks', 'open_count', 'workload', 'active_assignments'], null);
        var overdueN = pick(w, ['overdue', 'overdue_count'], null);
        var eligible = w.eligible !== false && w.can_assign !== false;
        return '<div class="worker-option"><input type="radio" name="assign-worker" id="aw-' + i + '" value="' + esc(wid) + '"' + (eligible ? '' : ' disabled') + '>' +
          '<label for="aw-' + i + '"><strong>' + esc(displayNameOf(w)) + '</strong>' +
          (pick(w, ['role'], '') ? ' · ' + esc(ROLE_LABELS[pick(w, ['role'], '')] || pick(w, ['role'], '')) : '') +
          '<br><span class="muted small">' + esc([open !== null ? open + ' open follow-ups' : '', overdueN !== null ? overdueN + ' overdue' : '', !eligible ? (pick(w, ['ineligible_reason', 'reason'], 'Not eligible for this person')) : ''].filter(Boolean).join(' · ') || 'No open follow-ups') + '</span></label></div>';
      }).join('') : emptyHtml('No eligible workers', 'No active worker in scope can take this follow-up right now.');
      var permSummary = CHANNELS.map(function (ch) {
        var found = permissions.filter(function (x) { return x.channel === ch; })[0];
        var st = found ? String(found.status).toLowerCase() : 'unknown';
        return CHANNEL_LABELS[ch] + ': ' + (st === 'granted' ? 'granted' : st === 'declined' ? 'declined' : st === 'withdrawn' ? 'withdrawn' : 'unknown — do not use');
      }).join(' · ');
      panel('<div class="panel"><h3>Assign follow-up</h3>' +
        '<div class="audience-note"><strong>Before you assign — contact permission for this person:</strong>' + esc(permSummary) + '. Permission is checked again when the worker records feedback.</div>' +
        (restrictionText ? '<div class="audience-note"><strong>Contact restrictions:</strong> ' + esc(restrictionText) + '</div>' : '') +
        '<form id="assign-form" novalidate>' +
        '<div class="field"><span class="hint" id="assign-worker-label">Choose a worker — each person’s open and overdue follow-ups are shown so you can balance the work.</span><div role="radiogroup" aria-labelledby="assign-worker-label">' + workerHtml + '</div></div>' +
        '<div class="field"><label for="assign-action">Action type</label><select id="assign-action"><option value="call">Call</option><option value="message">Message</option><option value="visit">Visit</option><option value="other">Other</option></select></div>' +
        '<div class="field"><label for="assign-deadline">Deadline</label><input type="datetime-local" id="assign-deadline" required></div>' +
        '<div class="field"><label for="assign-instructions">Instructions</label><textarea id="assign-instructions" required placeholder="What should the worker do? Any helpful context?"></textarea></div>' +
        '<div class="form-actions"><button type="submit" class="btn" id="assign-submit">Assign</button><button type="button" class="btn btn-secondary" id="assign-cancel">Cancel</button></div></form></div>');
      $('#assign-cancel').addEventListener('click', closePanel);
      $('#assign-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var chosen = $('input[name="assign-worker"]:checked');
        if (!chosen) { panelError(new ApiError('VALIDATION', 'Choose a worker for this follow-up.')); return; }
        var deadline = localInputToIso($('#assign-deadline').value);
        var instructions = $('#assign-instructions').value.trim();
        if (!deadline || !instructions) { panelError(new ApiError('VALIDATION', 'Add a deadline and instructions.')); return; }
        withBusy($('#assign-submit'), api('/api/people/' + encodeURIComponent(personId) + '/assign', {
          method: 'POST',
          body: { worker_account_id: chosen.value, action_type: $('#assign-action').value, deadline: deadline, instructions: instructions }
        })).then(function () { refresh('Follow-up assigned. The worker has been notified in the app.'); })
          .catch(function (err) {
            if (err.code === 'CONFLICT_ACTIVE_ASSIGNMENT') {
              panelError(new ApiError(err.code, err.message + ' Reassign instead if the follow-up should move.'));
            } else panelError(err);
          });
      });
    }).catch(panelError);
  });

  /* --- reassign --- */
  var reBtn = $('#act-reassign');
  if (reBtn) reBtn.addEventListener('click', function () {
    panel('<div class="panel"><h3>Reassign follow-up</h3>' + loadingHtml('Loading workers…') + '</div>');
    loadWorkers().then(function (workers) {
      var currentId = pick(person, ['current_worker_id', 'assigned_worker_id'], pick(assignment || {}, ['worker_account_id', 'worker_id'], ''));
      var opts = workers.filter(function (w) { return String(pick(w, ['id', 'account_id'], '')) !== String(currentId); })
        .map(function (w) { return '<option value="' + esc(pick(w, ['id', 'account_id'], '')) + '">' + esc(displayNameOf(w)) + '</option>'; }).join('');
      panel('<div class="panel"><h3>Reassign follow-up</h3><p class="hint">The pending next action moves once to the new worker. The previous worker keeps a summary view only, and their reminders are cancelled. History stays on this record.</p>' +
        '<form id="reassign-form" novalidate>' +
        '<div class="field"><label for="re-worker">New worker</label><select id="re-worker" required><option value="">Choose a worker</option>' + opts + '</select></div>' +
        '<div class="field"><label for="re-reason">Reason</label><textarea id="re-reason" required placeholder="Why is this moving?"></textarea></div>' +
        '<div class="field"><label for="re-deadline">New deadline (optional)</label><input type="datetime-local" id="re-deadline"></div>' +
        '<div class="form-actions"><button type="submit" class="btn" id="re-submit">Reassign</button><button type="button" class="btn btn-secondary" id="re-cancel">Cancel</button></div></form></div>');
      $('#re-cancel').addEventListener('click', closePanel);
      $('#reassign-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var body = { worker_account_id: $('#re-worker').value, reason: $('#re-reason').value.trim() };
        var dl = localInputToIso($('#re-deadline').value);
        if (dl) body.deadline = dl;
        if (!body.worker_account_id || !body.reason) { panelError(new ApiError('VALIDATION', 'Choose the new worker and give a reason.')); return; }
        withBusy($('#re-submit'), api('/api/people/' + encodeURIComponent(personId) + '/reassign', { method: 'POST', body: body }))
          .then(function () { refresh('Follow-up reassigned.'); }).catch(panelError);
      });
    });
  });

  /* --- close / reopen --- */
  var closeBtn = $('#act-close');
  if (closeBtn) closeBtn.addEventListener('click', function () {
    panel('<div class="panel"><h3>Close follow-up</h3><p class="hint">Closing ends active follow-up. It never labels a person as a convert or member — it simply records that follow-up is complete or no longer appropriate. You can reopen later.</p>' +
      '<form id="close-form" novalidate><div class="field"><label for="close-reason">Reason</label><textarea id="close-reason" required></textarea></div>' +
      '<div class="form-actions"><button type="submit" class="btn btn-danger" id="close-submit">Close follow-up</button><button type="button" class="btn btn-secondary" id="close-cancel">Cancel</button></div></form></div>');
    $('#close-cancel').addEventListener('click', closePanel);
    $('#close-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var reason = $('#close-reason').value.trim();
      if (!reason) { panelError(new ApiError('VALIDATION', 'Give a reason for closing.')); return; }
      withBusy($('#close-submit'), api('/api/people/' + encodeURIComponent(personId) + '/close', { method: 'POST', body: { reason: reason } }))
        .then(function () { refresh('Follow-up closed.'); }).catch(panelError);
    });
  });
  var reopenBtn = $('#act-reopen');
  if (reopenBtn) reopenBtn.addEventListener('click', function () {
    confirmDialog('Reopen follow-up?', 'This person will return to the follow-up queues so a worker can be assigned again.', 'Reopen', 'Cancel')
      .then(function (yes) {
        if (!yes) return;
        return api('/api/people/' + encodeURIComponent(personId) + '/reopen', { method: 'POST', body: {} })
          .then(function () { refresh('Follow-up reopened.'); }).catch(panelError);
      });
  });

  /* --- permission change --- */
  $('#act-permission').addEventListener('click', function () {
    panel('<div class="panel"><h3>Record permission change</h3><p class="hint">Withdrawing permission stops outreach on that channel at once, cancels reminders and suspends any active assignment.</p>' +
      '<form id="perm-form" novalidate>' +
      '<div class="field"><label for="perm-channel">Channel</label><select id="perm-channel">' + CHANNELS.map(function (ch) { return '<option value="' + ch + '">' + CHANNEL_LABELS[ch] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="perm-status">New permission</label><select id="perm-status"><option value="granted">Granted — they said yes</option><option value="declined">Declined — they said no</option><option value="withdrawn">Withdrawn — they changed their mind</option><option value="unknown">Unknown — not asked yet</option></select></div>' +
      '<div class="field"><label for="perm-how">How was this agreed? (optional)</label><input type="text" id="perm-how" placeholder="e.g. Told us on the phone today"></div>' +
      '<div class="form-actions"><button type="submit" class="btn" id="perm-submit">Save permission</button><button type="button" class="btn btn-secondary" id="perm-cancel">Cancel</button></div></form></div>');
    $('#perm-cancel').addEventListener('click', closePanel);
    $('#perm-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var body = { channel: $('#perm-channel').value, status: $('#perm-status').value };
      var how = $('#perm-how').value.trim(); if (how) body.how = how;
      withBusy($('#perm-submit'), api('/api/people/' + encodeURIComponent(personId) + '/permission', { method: 'POST', body: body }))
        .then(function () { refresh('Permission recorded.'); }).catch(panelError);
    });
  });

  /* --- safeguarding --- */
  var sgBtn = $('#act-safeguarding');
  if (sgBtn) sgBtn.addEventListener('click', function () {
    panel('<div class="panel"><h3>Safeguarding decision</h3><p class="hint">This person is under 18. Direct outreach stays off. A follow-up can only be assigned after you approve the guardian process, guardian permission is granted, and guardian contact details are recorded. Assignment instructions will automatically say to contact the guardian only.</p>' +
      '<form id="sg-form" novalidate>' +
      '<div class="field"><label for="sg-decision">Decision</label><select id="sg-decision"><option value="approve_guardian_process">Approve guardian process</option><option value="keep_restricted">Keep restricted</option></select></div>' +
      '<div id="sg-guardian-fields">' +
      '<div class="field"><label for="sg-guardian-permission">Guardian permission</label><select id="sg-guardian-permission"><option value="granted">Granted</option><option value="declined">Declined</option><option value="unknown">Unknown</option></select></div>' +
      '<div class="field"><label for="sg-guardian-contact">Guardian contact details</label><input type="text" id="sg-guardian-contact" placeholder="Guardian name and phone or email"></div>' +
      '</div>' +
      '<div class="field"><label for="sg-note">Guardian / decision note (optional)</label><textarea id="sg-note"></textarea></div>' +
      '<div class="form-actions"><button type="submit" class="btn" id="sg-submit">Save decision</button><button type="button" class="btn btn-secondary" id="sg-cancel">Cancel</button></div></form></div>');
    $('#sg-decision').addEventListener('change', function () {
      $('#sg-guardian-fields').hidden = $('#sg-decision').value !== 'approve_guardian_process';
    });
    $('#sg-cancel').addEventListener('click', closePanel);
    $('#sg-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var body = { decision: $('#sg-decision').value };
      if (body.decision === 'approve_guardian_process') {
        body.guardian_permission = $('#sg-guardian-permission').value;
        body.guardian_contact = $('#sg-guardian-contact').value.trim();
      }
      var note = $('#sg-note').value.trim(); if (note) body.guardian_note = note;
      withBusy($('#sg-submit'), api('/api/people/' + encodeURIComponent(personId) + '/safeguarding', { method: 'POST', body: body }))
        .then(function () { refresh('Safeguarding decision saved.'); }).catch(panelError);
    });
  });

  /* --- comment --- */
  $('#act-comment').addEventListener('click', function () {
    var audienceOptions = '<option value="shared">Shared comment</option>' + (canRestricted ? '<option value="restricted">Restricted pastoral note</option>' : '');
    panel('<div class="panel"><h3>Add comment</h3>' +
      '<form id="comment-form" novalidate>' +
      '<div class="field"><label for="comment-audience">Who will see this?</label><select id="comment-audience">' + audienceOptions + '</select></div>' +
      '<div class="audience-note" id="comment-audience-note"></div>' +
      '<div class="field"><label for="comment-body">Comment</label><textarea id="comment-body" required></textarea></div>' +
      '<div class="form-actions"><button type="submit" class="btn" id="comment-submit">Save comment</button><button type="button" class="btn btn-secondary" id="comment-cancel">Cancel</button></div></form></div>');
    function updateNote() {
      var v = $('#comment-audience').value;
      var note = $('#comment-audience-note');
      if (v === 'restricted') {
        note.className = 'audience-note restricted';
        note.innerHTML = '<strong>Restricted pastoral note — who will see this:</strong> only the pastor and people with confidential access. It never appears in exports, list previews or notification previews.';
      } else {
        note.className = 'audience-note';
        note.innerHTML = '<strong>Shared comment — who will see this:</strong> the current worker, team leaders and the pastor for this person.';
      }
    }
    $('#comment-audience').addEventListener('change', updateNote);
    updateNote();
    var commentDraftKey = 'comment:' + personId;
    var savedComment = readDraft(commentDraftKey);
    if (savedComment) { $('#comment-body').value = savedComment.body || ''; $('#comment-audience').value = savedComment.audience || 'shared'; updateNote(); }
    $('#comment-body').addEventListener('input', function () { saveDraft(commentDraftKey, { body: $('#comment-body').value, audience: $('#comment-audience').value }); });
    $('#comment-cancel').addEventListener('click', closePanel);
    $('#comment-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var bodyText = $('#comment-body').value.trim();
      if (!bodyText) { panelError(new ApiError('VALIDATION', 'Write the comment first.')); return; }
      var body = { body: bodyText, audience: $('#comment-audience').value };
      if (openTaskId) body.task_id = openTaskId;
      withBusy($('#comment-submit'), api('/api/people/' + encodeURIComponent(personId) + '/comments', { method: 'POST', body: body }))
        .then(function () { clearDraft(commentDraftKey); refresh('Comment saved.'); })
        .catch(function (err) {
          if (err.code === 'NETWORK') { panelError(new ApiError(err.code, 'Couldn’t save your note. Your draft is still here — check your connection and save again.')); return; }
          panelError(err);
        });
    });
  });
}

/* ============================ Tasks ============================ */

function renderTasks() {
  var scopeTabs = '';
  if (isLeader() || isPastor()) {
    scopeTabs = '<div class="segmented" role="group" aria-label="Task scope">' +
      ['mine', 'team', 'all'].map(function (s) {
        var label = s === 'mine' ? 'Mine' : s === 'team' ? 'My team' : 'All in scope';
        return '<button type="button" data-scope="' + s + '"' + (state.taskScope === s ? ' class="active" aria-pressed="true"' : ' aria-pressed="false"') + '>' + label + '</button>';
      }).join('') + '</div>';
  }
  setMain('<div class="page-head"><h1>Tasks</h1><p>Follow-ups assigned to you, with due and overdue flags worked out in assembly time.</p></div>' +
    scopeTabs + '<div id="tasks-alert"></div><div id="tasks-results">' + loadingHtml('Loading tasks…') + '</div>');
  $all('[data-scope]').forEach(function (btn) {
    btn.addEventListener('click', function () { state.taskScope = btn.getAttribute('data-scope'); renderTasks(); });
  });
  var path = (isLeader() || isPastor()) ? '/api/tasks?scope=' + encodeURIComponent(state.taskScope) : '/api/tasks/mine';
  api(path).then(function (data) {
    var tasks = listFrom(data, ['tasks']);
    var el = $('#tasks-results');
    if (!el) return;
    if (!tasks.length) {
      el.innerHTML = emptyHtml('No follow-ups due', state.taskScope === 'mine' ? 'You have no open follow-ups right now. New assignments will appear here and in your inbox.' : 'No open tasks in this scope.');
      return;
    }
    var overdue = tasks.filter(function (t) { return /Overdue/.test(dueBadge(t)); });
    var rest = tasks.filter(function (t) { return !/Overdue/.test(dueBadge(t)); });
    el.innerHTML =
      (overdue.length ? '<p class="section-kicker">Overdue — please act on these first</p><div class="diary-list">' + overdue.map(taskCardHtml).join('') + '</div>' : '') +
      (rest.length ? '<p class="section-kicker">Open</p><div class="diary-list">' + rest.map(taskCardHtml).join('') + '</div>' : '');
    restoreScroll('tasks');
  }).catch(function (err) {
    if (handleGlobalError(err)) return;
    setAlert($('#tasks-alert'), 'error', err.message);
    $('#tasks-results').innerHTML = '';
  });
}

function renderTaskDetail(taskId) {
  setMain(loadingHtml('Loading task…'));
  api('/api/tasks/' + encodeURIComponent(taskId)).then(function (data) {
    var task = data.task || data;
    var person = task.person || data.person || {};
    var personId = pick(person, ['id', 'person_id'], pick(task, ['person_id'], ''));
    var attempts = listFrom(task, ['attempts', 'previous_attempts', 'feedback']);
    if (!attempts.length) attempts = listFrom(data, ['previous_attempts', 'attempts', 'feedback']);
    var comments = listFrom(task, ['comments']);
    if (!comments.length) comments = listFrom(data, ['comments']);
    var allowed = asArray(pick(task, ['allowed_channels'], pick(data, ['allowed_channels'], [])));
    var taskStatus = String(pick(task, ['status'], 'open')).toLowerCase();
    /* The server decides: open task + you are the active worker. */
    var canFeedback = (task.can_record_feedback === true || data.can_record_feedback === true) &&
      taskStatus !== 'done' && taskStatus !== 'cancelled' && taskStatus !== 'completed';
    var taskWorkerId = pick(task, ['worker_account_id', 'worker_id', 'assigned_to'], '');
    var myTask = canFeedback || (taskWorkerId ? String(taskWorkerId) === String(account().id) : data.is_mine === true);
    var reviewStatus = pick(task, ['pastor_review_status', 'review_status'], '');
    var awaitingReview = reviewStatus === 'pending' || reviewStatus === 'awaiting_review' || data.awaiting_review === true;
    var canReview = (isPastor() || isLeader()) && awaitingReview;
    var canRestricted = data.can_add_restricted === true || isPastor() || canViewConfidential();
    var feedbackKey = idempotencyKey();

    var who = pick(person, ['full_name', 'first_name'], pick(task, ['person_name', 'person_first_name'], 'Follow-up'));
    var html =
      '<p><a href="#/tasks">← Back to tasks</a></p><div id="task-alert"></div>' +
      '<div class="detail-head"><h1>' + esc(who) + '</h1>' +
      '<div class="card-badges">' + dueBadge(task) + (awaitingReview ? badge('Feedback awaiting review', 'warn') : '') + '</div>' +
      '<dl class="kv">' +
      '<dt>Your task</dt><dd>' + esc(pick(task, ['title', 'next_action', 'next_step'], 'Follow-up')) + '</dd>' +
      '<dt>Assigned by</dt><dd>' + esc(pick(task, ['assigned_by', 'assigned_by_name', 'assigner_name'], '—')) + '</dd>' +
      '<dt>Worker</dt><dd>' + esc(pick(task, ['worker_name'], '') || pick(person, ['current_worker', 'current_worker_name'], '') || (myTask ? displayNameOf(account()) : '—')) + '</dd>' +
      '<dt>Due</dt><dd>' + esc(fmtDateTime(pick(task, ['due_at', 'deadline'], '')) || '—') + '</dd>' +
      '<dt>Allowed contact</dt><dd>' + esc(allowed.length ? allowed.map(function (c) { return CHANNEL_LABELS[c] || c; }).join(', ') : (CHANNEL_LABELS[pick(task, ['action_type'], '')] || 'As instructed')) + '</dd>' +
      '<dt>Instructions</dt><dd>' + esc(pick(task, ['instructions'], '—')) + '</dd>' +
      '</dl>' +
      (personId && !isNonworkerOnly() ? '<p><a href="#/people/' + encodeURIComponent(personId) + '">Open full person record</a></p>' : '') +
      '</div><div id="task-whatsapp"></div>';

    if (canFeedback && myTask) {
      html += '<div class="card"><h2>Record feedback</h2>' +
        '<p class="lead">Tell the pastor what happened. Save once — the button shows progress while your feedback is being recorded.</p>' +
        '<p class="hint">A missed call is an attempt, never a successful contact. If further contact is appropriate, a next step and next contact date are required — otherwise this goes to the pastor. “Wrong number” and “Declined further contact” also go to the pastor, and declining records a permission withdrawal.</p>' +
        '<form id="feedback-form" novalidate>' +
        '<div class="field"><label for="fb-outcome">Outcome</label><select id="fb-outcome" required><option value="">Choose an outcome</option>' +
        OUTCOMES.map(function (o) { return '<option value="' + o[0] + '">' + esc(o[1]) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="fb-method">Method</label><select id="fb-method" required>' +
        CHANNELS.concat(['other']).map(function (ch) { return '<option value="' + ch + '">' + esc(CHANNEL_LABELS[ch] || 'Other') + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="fb-summary">Summary</label><textarea id="fb-summary" required placeholder="What happened?"></textarea></div>' +
        '<div class="field"><label for="fb-occurred">When did this happen? (optional)</label><input type="datetime-local" id="fb-occurred"></div>' +
        '<div id="fb-next-fields">' +
        '<div class="field"><label for="fb-next-step">Next step</label><input type="text" id="fb-next-step" placeholder="e.g. Call again, invite to Sunday service"></div>' +
        '<div class="field"><label for="fb-next-date">Next contact date</label><input type="date" id="fb-next-date"><p class="hint" id="fb-next-hint">Required when further contact is appropriate, so nothing falls through the cracks.</p></div></div>' +
        '<div class="audience-note" id="fb-pastor-note" hidden>This outcome goes to the pastor for review. No next step is needed from you.</div>' +
        '<div class="form-actions"><button type="submit" class="btn" id="fb-submit">Save feedback</button></div></form></div>';
    } else if (!canFeedback) {
      html += '<div class="card"><h2>Feedback</h2><p class="muted">Feedback cannot be recorded on this task right now — it may be complete, or the follow-up may have moved to another worker. Refresh to see the latest.</p></div>';
    }

    if (canReview) {
      html += '<div class="card"><h2>Pastor review</h2><p class="hint">Acknowledge the feedback, ask the worker for clarification, or schedule another follow-up.</p>' +
        '<form id="review-form" novalidate>' +
        '<div class="field"><label for="rv-action">Action</label><select id="rv-action"><option value="acknowledge">Acknowledge</option><option value="request_clarification">Request clarification</option><option value="schedule_another">Schedule another follow-up</option></select></div>' +
        '<div class="field"><label for="rv-note">Note (optional)</label><textarea id="rv-note"></textarea></div>' +
        '<div id="rv-schedule-fields" hidden>' +
        '<div class="field"><label for="rv-next-step">Next step</label><input type="text" id="rv-next-step"></div>' +
        '<div class="field"><label for="rv-next-date">Next contact date</label><input type="date" id="rv-next-date"></div>' +
        '</div>' +
        '<div class="form-actions"><button type="submit" class="btn" id="rv-submit">Save review</button></div></form></div>';
    }

    html += '<div class="card"><h2>Previous attempts</h2>' +
      (attempts.length ? '<ol class="timeline">' + attempts.map(function (a) {
        return '<li><div class="t-when">' + esc(fmtDateTime(pick(a, ['occurred_at', 'created_at'], ''))) + '</div>' +
          '<div class="t-title">' + esc(OUTCOME_LABELS[pick(a, ['outcome'], '')] || pick(a, ['outcome'], '')) + (pick(a, ['method'], '') ? ' · ' + esc(CHANNEL_LABELS[pick(a, ['method'], '')] || pick(a, ['method'], '')) : '') + (pick(a, ['worker_name', 'worker'], '') ? ' · ' + esc(pick(a, ['worker_name', 'worker'], '')) : '') + '</div>' +
          '<div class="t-audience">Shared with the care team</div>' +
          '<div class="t-body">' + esc([pick(a, ['summary'], ''), pick(a, ['next_step'], '') ? 'Next step: ' + pick(a, ['next_step'], '') + (pick(a, ['next_contact_date'], '') ? ' (' + fmtDate(pick(a, ['next_contact_date'], '')) + ')' : '') : ''].filter(Boolean).join('\n')) + '</div></li>';
      }).join('') + '</ol>' : emptyHtml('No attempts yet', 'Recorded calls, messages and visits will appear here.')) + '</div>';

    html += '<div class="card"><h2>Comments</h2>' +
      (comments.length ? '<ol class="timeline">' + comments.map(function (c) {
        return '<li' + (c.audience === 'restricted' ? ' class="is-restricted"' : '') + '><div class="t-when">' + esc(fmtDateTime(pick(c, ['created_at'], ''))) + '</div>' +
          '<div class="t-title">' + esc(pick(c, ['author_name', 'author'], 'Comment')) + '</div>' +
          '<div class="t-audience' + (c.audience === 'restricted' ? ' is-restricted' : '') + '">' + (c.audience === 'restricted' ? 'Restricted — pastor &amp; confidential access only' : 'Shared with the care team') + '</div>' +
          '<div class="t-body' + (c.audience === 'restricted' ? ' comment-restricted' : '') + '">' + esc(pick(c, ['body', 'text'], '')) + '</div></li>';
      }).join('') + '</ol>' : emptyHtml('No comments yet', 'Guidance from pastors and leaders will appear here.')) +
      (personId ? '<form id="task-comment-form" novalidate><div class="field"><label for="tc-audience">Who will see this?</label><select id="tc-audience"><option value="shared">Shared comment</option>' + (canRestricted ? '<option value="restricted">Restricted pastoral note</option>' : '') + '</select></div>' +
        '<div class="audience-note" id="tc-note"></div>' +
        '<div class="field"><label for="tc-body">Comment</label><textarea id="tc-body" required></textarea></div>' +
        '<div class="form-actions"><button type="submit" class="btn btn-secondary" id="tc-submit">Save comment</button></div></form>' : '') +
      '</div>';

    setMain(html);
    if (personId) loadWhatsAppCard(personId, taskId, function () { renderTaskDetail(taskId); });

    function taskError(err) {
      if (handleGlobalError(err)) return;
      setAlert($('#task-alert'), 'error', err.message);
      $('#task-alert').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    var fbForm = $('#feedback-form');
    if (fbForm) {
      var needsNext = { reached: true, no_answer: true, requested_another_time: true, wants_a_visit: true };
      $('#fb-outcome').addEventListener('change', function () {
        var v = $('#fb-outcome').value;
        var hint = $('#fb-next-hint');
        var pastorRouted = v === 'wrong_number' || v === 'declined_further_contact' || v === 'referred_to_pastor';
        $('#fb-next-fields').hidden = pastorRouted;
        $('#fb-pastor-note').hidden = !pastorRouted;
        if (needsNext[v]) hint.textContent = 'Required for this outcome: add the next step and the date you will make contact again.';
        else if (v === 'attended') hint.textContent = 'Wonderful. Add a next step if follow-up should continue; otherwise this goes to the pastor.';
        else hint.textContent = 'Required when further contact is appropriate, so nothing falls through the cracks.';
      });
      var fbDraftKey = 'feedback:' + taskId;
      var fbDraft = readDraft(fbDraftKey);
      if (fbDraft) {
        $('#fb-outcome').value = fbDraft.outcome || '';
        $('#fb-method').value = fbDraft.method || 'call';
        $('#fb-summary').value = fbDraft.summary || '';
        $('#fb-next-step').value = fbDraft.nextStep || '';
        $('#fb-next-date').value = fbDraft.nextDate || '';
        $('#fb-outcome').dispatchEvent(new Event('change'));
      }
      fbForm.addEventListener('input', function () {
        saveDraft(fbDraftKey, { outcome: $('#fb-outcome').value, method: $('#fb-method').value, summary: $('#fb-summary').value, nextStep: $('#fb-next-step').value, nextDate: $('#fb-next-date').value });
      });
      fbForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var outcome = $('#fb-outcome').value;
        var summary = $('#fb-summary').value.trim();
        var nextStep = $('#fb-next-step').value.trim();
        var nextDate = $('#fb-next-date').value;
        if (!outcome || !summary) { taskError(new ApiError('VALIDATION', 'Choose an outcome and write a short summary.')); return; }
        if (needsNext[outcome] && (!nextStep || !nextDate)) {
          taskError(new ApiError('VALIDATION', 'For this outcome, add a next step and a next contact date — or choose an outcome that routes to the pastor.'));
          return;
        }
        var body = { outcome: outcome, summary: summary, method: $('#fb-method').value, idempotency_key: feedbackKey };
        if (nextStep) body.next_step = nextStep;
        if (nextDate) body.next_contact_date = nextDate;
        var occurred = localInputToIso($('#fb-occurred').value);
        if (occurred) body.occurred_at = occurred;
        withBusy($('#fb-submit'), api('/api/tasks/' + encodeURIComponent(taskId) + '/feedback', { method: 'POST', body: body }))
          .then(function () {
            clearDraft(fbDraftKey);
            toast('Feedback saved.', 'ok');
            renderTaskDetail(taskId);
          })
          .catch(function (err) {
            feedbackKey = idempotencyKey(); /* a corrected resubmit is a new attempt */
            if (err.code === 'NETWORK') {
              taskError(new ApiError(err.code, 'Couldn’t save your feedback. Your draft is still here — check your connection and save again.'));
            } else if (err.code === 'STALE_ASSIGNMENT') {
              taskError(new ApiError(err.code, 'This follow-up has moved to another worker — refresh to see the latest. Your entries are kept below until you leave this screen.'));
            } else taskError(err);
          });
      });
    }

    var rvForm = $('#review-form');
    if (rvForm) {
      $('#rv-action').addEventListener('change', function () {
        $('#rv-schedule-fields').hidden = $('#rv-action').value !== 'schedule_another';
      });
      rvForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var body = { action: $('#rv-action').value };
        var note = $('#rv-note').value.trim(); if (note) body.note = note;
        if (body.action === 'schedule_another') {
          body.next_step = $('#rv-next-step').value.trim();
          body.next_contact_date = $('#rv-next-date').value;
          if (!body.next_step || !body.next_contact_date) { taskError(new ApiError('VALIDATION', 'Add the next step and its date to schedule another follow-up.')); return; }
        }
        withBusy($('#rv-submit'), api('/api/tasks/' + encodeURIComponent(taskId) + '/review', { method: 'POST', body: body }))
          .then(function () { toast('Review saved.', 'ok'); renderTaskDetail(taskId); })
          .catch(taskError);
      });
    }

    var tcForm = $('#task-comment-form');
    if (tcForm) {
      function updateTcNote() {
        var v = $('#tc-audience').value;
        var note = $('#tc-note');
        if (v === 'restricted') {
          note.className = 'audience-note restricted';
          note.innerHTML = '<strong>Restricted pastoral note — who will see this:</strong> only the pastor and people with confidential access. It never appears in exports or notification previews.';
        } else {
          note.className = 'audience-note';
          note.innerHTML = '<strong>Shared comment — who will see this:</strong> the worker, team leaders and the pastor for this person.';
        }
      }
      $('#tc-audience').addEventListener('change', updateTcNote);
      updateTcNote();
      tcForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var bodyText = $('#tc-body').value.trim();
        if (!bodyText) { taskError(new ApiError('VALIDATION', 'Write the comment first.')); return; }
        withBusy($('#tc-submit'), api('/api/people/' + encodeURIComponent(personId) + '/comments', {
          method: 'POST', body: { body: bodyText, audience: $('#tc-audience').value, task_id: taskId }
        })).then(function () { toast('Comment saved.', 'ok'); renderTaskDetail(taskId); }).catch(taskError);
      });
    }
  }).catch(function (err) {
    if (handleGlobalError(err)) return;
    setMain('<p><a href="#/tasks">← Back to tasks</a></p>' + errorAlertFor(err));
  });
}

/* ============================ Inbox ============================ */

function renderInbox() {
  setMain('<div class="page-head"><h1>Inbox</h1><p>Assignments, feedback reviews and reminders. Previews never include phone numbers or private notes.</p></div>' +
    '<div id="inbox-alert"></div>' +
    '<div class="card"><h2>Daily summary</h2><p class="hint">A once-a-day summary of what is due and overdue, in assembly time.</p>' +
    '<div class="form-actions"><button type="button" class="btn btn-secondary" id="inbox-daily">Generate today’s summary</button></div>' +
    '<form id="reminder-form" novalidate><div class="checkline"><input type="checkbox" id="rem-enabled"><label for="rem-enabled">Send me a daily summary in this app</label></div>' +
    '<div class="field"><label for="rem-time">Summary time</label><input type="time" id="rem-time" value="08:00"></div>' +
    '<div class="form-actions"><button type="submit" class="btn btn-secondary" id="rem-submit">Save reminder settings</button></div></form></div>' +
    '<div class="row-between"><h2 class="section-title">Notifications</h2><button type="button" class="btn btn-ghost btn-small" id="inbox-read-all">Mark all read</button></div>' +
    '<div id="inbox-list">' + loadingHtml('Loading notifications…') + '</div>');

  var perms = (state.session && state.session.permissions) || {};
  var settings = (state.session && state.session.settings) || perms;
  if (settings.daily_summary_enabled) $('#rem-enabled').checked = true;
  if (settings.daily_summary_time) $('#rem-time').value = String(settings.daily_summary_time).slice(0, 5);

  function inboxError(err) {
    if (handleGlobalError(err)) return;
    setAlert($('#inbox-alert'), 'error', err.message);
  }
  function load() {
    api('/api/notifications').then(function (data) {
      var list = listFrom(data, ['notifications', 'items']);
      var el = $('#inbox-list');
      if (!el) return;
      var unread = 0;
      list.forEach(function (n) { if (!n.read_at && n.is_read !== true && n.read !== true) unread++; });
      state.unread = typeof data.unread_count === 'number' ? data.unread_count : unread;
      renderNav();
      if (!list.length) {
        el.innerHTML = emptyHtml('Nothing new in your inbox', 'Assignments, feedback reviews and reminders will appear here. Previews never include phone numbers or private notes.');
        return;
      }
      el.innerHTML = '<div class="diary-list">' + list.map(function (n) {
        var id = pick(n, ['id', 'notification_id'], '');
        var isUnread = !n.read_at && n.is_read !== true && n.read !== true;
        var personId = pick(n, ['person_id'], '');
        var taskId = pick(n, ['task_id'], '');
        var link = taskId ? '#/tasks/' + encodeURIComponent(taskId) : personId ? '#/people/' + encodeURIComponent(personId) : '';
        return '<div class="notif-card' + (isUnread ? ' unread' : '') + '">' +
          '<div class="notif-title">' + esc(pick(n, ['title'], 'Notification')) + (isUnread ? ' ' + badge('New', 'warn') : '') + '</div>' +
          '<div class="notif-body">' + esc(pick(n, ['preview', 'body', 'message'], '')) + '</div>' +
          '<div class="notif-time">' + esc(fmtDateTime(pick(n, ['created_at'], ''))) + '</div>' +
          '<div class="row row-gap-top">' +
          (link ? '<a class="btn btn-small" href="' + link + '">Open</a>' : '') +
          (isUnread ? '<button type="button" class="btn btn-secondary btn-small" data-read="' + esc(id) + '">Mark read</button>' : '') +
          '</div></div>';
      }).join('') + '</div>';
      $all('[data-read]', el).forEach(function (btn) {
        btn.addEventListener('click', function () {
          withBusy(btn, api('/api/notifications/' + encodeURIComponent(btn.getAttribute('data-read')) + '/read', { method: 'POST', body: {} }))
            .then(load).catch(inboxError);
        });
      });
    }).catch(inboxError);
  }
  $('#inbox-read-all').addEventListener('click', function () {
    withBusy($('#inbox-read-all'), api('/api/notifications/read_all', { method: 'POST', body: {} }))
      .then(function () { toast('All notifications marked read.', 'ok'); load(); }).catch(inboxError);
  });
  $('#inbox-daily').addEventListener('click', function () {
    withBusy($('#inbox-daily'), api('/api/notifications/daily_summary', { method: 'POST', body: {} }))
      .then(function () { toast('Today’s summary is ready below.', 'ok'); load(); }).catch(inboxError);
  });
  $('#reminder-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var body = { daily_summary_enabled: $('#rem-enabled').checked };
    var t = $('#rem-time').value;
    if (t) body.daily_summary_time = t;
    withBusy($('#rem-submit'), api('/api/notifications/reminder_settings', { method: 'POST', body: body }))
      .then(function () { toast('Reminder settings saved.', 'ok'); }).catch(inboxError);
  });
  load();
}

/* ============================ Reports ============================ */

var REPORT_DEFS = [
  ['unique_first_time_visitors', 'Unique first-time visitors', 'Distinct people whose first visit date falls in the period. Returning visitors are never counted again.'],
  ['total_visits', 'Total visits', 'All visit records (first and return) with a visit date in the period.'],
  ['contact_attempts', 'Contact attempts', 'Every recorded attempt in the period, including missed calls. A missed call is an attempt, never a successful contact.'],
  ['people_reached', 'People reached', 'Distinct people with at least one successful contact (reached, requested another time, wants a visit, or attended) in the period.'],
  ['successful_contact_rate', 'Successful contact rate', 'People reached ÷ people attempted (distinct people with at least one attempt).'],
  ['overdue_now', 'Overdue now', 'Open tasks whose due time has passed.'],
  ['awaiting_assignment_now', 'Awaiting assignment now', 'People with permission granted and no active assignment.'],
  ['feedback_awaiting_review_now', 'Feedback awaiting review now', 'People whose latest feedback awaits pastor review.']
];
var REPORT_ALIASES = {
  unique_first_time_visitors: ['unique_first_time_visitors', 'first_time_visitors', 'unique_first_time'],
  total_visits: ['total_visits', 'visits'],
  contact_attempts: ['contact_attempts', 'attempts'],
  people_reached: ['people_reached', 'reached'],
  successful_contact_rate: ['successful_contact_rate', 'contact_rate', 'success_rate'],
  overdue_now: ['overdue_now', 'overdue'],
  awaiting_assignment_now: ['awaiting_assignment_now', 'awaiting_assignment'],
  feedback_awaiting_review_now: ['feedback_awaiting_review_now', 'feedback_review', 'feedback_awaiting_review']
};

function metricValue(metrics, key) {
  var aliases = REPORT_ALIASES[key] || [key];
  for (var i = 0; i < aliases.length; i++) {
    var v = metrics[aliases[i]];
    if (v !== undefined && v !== null) return v;
  }
  return undefined;
}
function metricDisplay(key, v) {
  if (v === undefined) return null;
  if (key === 'successful_contact_rate') {
    if (typeof v === 'object') {
      var num = pick(v, ['numerator', 'reached', 'people_reached'], null);
      var den = pick(v, ['denominator', 'attempted', 'people_attempted'], null);
      var rate = pick(v, ['rate', 'value', 'percent'], null);
      if (den === 0 || den === null && num === null) return { value: '—', den: 'No eligible records in this period' };
      var pct = rate !== null ? (rate <= 1 ? Math.round(rate * 100) : Math.round(rate)) : (den ? Math.round((num / den) * 100) : 0);
      return { value: pct + '%', den: num + ' of ' + den + ' people attempted were reached' };
    }
    var n = Number(v);
    return { value: (n <= 1 ? Math.round(n * 100) : Math.round(n)) + '%', den: '' };
  }
  if (typeof v === 'object') {
    var val = pick(v, ['value', 'count'], null);
    return val === null ? null : { value: String(val), den: pick(v, ['denominator_text', 'note'], '') };
  }
  return { value: String(v), den: '' };
}

function renderReports() {
  if (isNonworkerOnly()) { setMain(alertHtml('warn', 'Reports are not part of your role. Your tasks are under Tasks.')); return; }
  var today = todayInTz(assemblyTz(''));
  var monthAgo = todayInTz(assemblyTz(''));
  var d = new Date(); d.setDate(d.getDate() - 30);
  monthAgo = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  setMain(
    '<div class="page-head"><h1>Reports</h1><p>Plain numbers with their meanings. Reports cover only your scope: ' +
    esc(isPastor() ? 'your assemblies' : isLeader() ? 'your team' : isAdmin() ? 'aggregates' : 'your own work') + '.</p></div>' +
    '<div class="card"><form id="report-filters" novalidate><div class="filter-grid">' +
    '<div class="field"><label for="rep-from">From</label><input type="date" id="rep-from" value="' + esc(monthAgo) + '"></div>' +
    '<div class="field"><label for="rep-to">To</label><input type="date" id="rep-to" value="' + esc(today) + '"></div>' +
    '<div class="field"><label for="rep-assembly">Assembly</label><select id="rep-assembly"><option value="">All in my scope</option>' +
    assemblies().map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(pick(a, ['name'], '')) + '</option>'; }).join('') + '</select></div>' +
    '</div><div class="form-actions"><button type="submit" class="btn" id="rep-run">Run report</button>' +
    '<button type="button" class="btn btn-secondary" id="rep-export">Download CSV</button></div></form>' +
    '<p class="hint">The CSV respects the same scope. Contact columns appear only for pastors and confidential-access holders; restricted notes are never exported. Exports are recorded in the audit log.</p></div>' +
    '<div id="report-alert"></div><div id="report-results">' + loadingHtml('Loading report…') + '</div>'
  );
  function params() {
    var p = [];
    if ($('#rep-from').value) p.push('from=' + encodeURIComponent($('#rep-from').value));
    if ($('#rep-to').value) p.push('to=' + encodeURIComponent($('#rep-to').value));
    if ($('#rep-assembly').value) p.push('assembly_id=' + encodeURIComponent($('#rep-assembly').value));
    return p.join('&');
  }
  function load() {
    $('#report-results').innerHTML = loadingHtml('Loading report…');
    api('/api/reports?' + params()).then(function (data) {
      var metrics = data.report || data.metrics || data;
      var definitions = metrics.definitions || data.definitions || {};
      var cards = [];
      REPORT_DEFS.forEach(function (def) {
        var key = def[0];
        var disp = metricDisplay(key, metricValue(metrics, key));
        var definition = (definitions[key] && (definitions[key].definition || definitions[key])) || def[2];
        if (key === 'successful_contact_rate' && disp && !disp.den) {
          var reached = metricValue(metrics, 'people_reached');
          var attempted = pick(metrics, ['people_attempted', 'attempted_people'], null);
          if (attempted !== null && attempted !== undefined) disp.den = reached + ' of ' + attempted + ' people attempted were reached';
          else if (attempted === 0) disp.den = 'No eligible records in this period';
        }
        var barHtml = '';
        if (key === 'successful_contact_rate' && disp && /%$/.test(disp.value)) {
          var pct = Math.max(0, Math.min(100, parseInt(disp.value, 10) || 0));
          var step = Math.round(pct / 5) * 5;
          barHtml = '<div class="chart-bar-track" role="img" aria-label="Successful contact rate ' + pct + ' percent"><div class="chart-bar-fill w' + step + '"></div></div>';
        }
        cards.push('<div class="metric-card"><div class="m-value">' + esc(disp ? disp.value : '—') + '</div>' + barHtml +
          '<div class="m-label">' + esc(def[1]) + '</div>' +
          (disp && disp.den ? '<div class="m-den">' + esc(disp.den) + '</div>' : '') +
          '<div class="m-def">' + esc(typeof definition === 'string' ? definition : def[2]) + '</div></div>');
      });
      var perWorker = listFrom(metrics, ['per_worker', 'workers', 'by_worker']);
      if (!perWorker.length) perWorker = listFrom(data, ['per_worker', 'workers', 'by_worker']);
      var workerHtml = '';
      if (perWorker.length) {
        workerHtml = '<h2 class="section-title">Per-worker breakdown</h2><div class="table-scroll"><table><thead><tr><th scope="col">Worker</th><th scope="col">Attempts</th><th scope="col">People reached</th></tr></thead><tbody>' +
          perWorker.map(function (w) {
            return '<tr><td><strong>' + esc(pick(w, ['worker', 'display_name', 'name', 'full_name'], 'Worker')) + '</strong></td><td>' + esc(pick(w, ['attempts', 'contact_attempts'], '—')) + '</td><td>' + esc(pick(w, ['reached', 'people_reached'], '—')) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }
      var anyData = REPORT_DEFS.some(function (def) { var v = metricValue(metrics, def[0]); return v !== undefined && v !== 0 && !(typeof v === 'object' && !pick(v, ['value', 'count', 'numerator'], 0)); });
      $('#report-results').innerHTML =
        (anyData ? '' : '<div class="alert alert-info" role="status">No eligible records in this period for your scope. The definitions below still apply when records exist.</div>') +
        '<div class="metric-grid">' + cards.join('') + '</div>' + workerHtml;
    }).catch(function (err) {
      if (handleGlobalError(err)) return;
      setAlert($('#report-alert'), 'error', err.message);
      $('#report-results').innerHTML = '';
    });
  }
  $('#report-filters').addEventListener('submit', function (e) { e.preventDefault(); load(); });
  $('#rep-export').addEventListener('click', function () {
    var btn = $('#rep-export');
    btn.disabled = true;
    var url = '/api/reports/export.csv?' + params();
    fetch(url, { credentials: 'same-origin' }).then(function (res) {
      if (!res.ok) throw new ApiError(res.status === 401 ? 'UNAUTHORIZED' : 'UNKNOWN', 'The export could not be prepared. Please try again.');
      return res.blob();
    }).then(function (blob) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'watchmans-diary-report.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      toast('CSV downloaded.', 'ok');
    }).catch(function (err) {
      if (handleGlobalError(err)) return;
      setAlert($('#report-alert'), 'error', err.message);
    }).then(function () { btn.disabled = false; });
  });
  load();
}

/* ============================ Admin ============================ */

function renderAdmin(query) {
  if (!isPastor() && !isAdmin()) { setMain(alertHtml('warn', 'Administration is for pastors and administrators.')); return; }
  var tab = (query && query.tab) || 'pending';
  var tabs = [['pending', 'Pending approvals'], ['accounts', 'Accounts'], ['assemblies', 'Assemblies & teams'], ['duplicates', 'Possible duplicates']];
  setMain('<div class="page-head"><h1>Admin</h1><p>Approvals, accounts, assemblies, teams and duplicate review. Every change here is recorded in the audit log.</p></div>' +
    '<div class="admin-tabs" role="tablist">' + tabs.map(function (t) {
      return '<button type="button" data-tab="' + t[0] + '"' + (tab === t[0] ? ' class="active" aria-selected="true"' : ' aria-selected="false"') + '>' + esc(t[1]) + '</button>';
    }).join('') + '</div>' +
    '<div id="admin-alert"></div><div id="admin-body">' + loadingHtml('Loading…') + '</div>');
  $all('[data-tab]').forEach(function (btn) {
    btn.addEventListener('click', function () { go('admin?tab=' + btn.getAttribute('data-tab')); });
  });
  function adminError(err) {
    if (handleGlobalError(err)) return;
    setAlert($('#admin-alert'), 'error', err.message);
  }
  if (tab === 'pending') renderAdminPending(adminError);
  else if (tab === 'accounts') renderAdminAccounts(adminError);
  else if (tab === 'assemblies') renderAdminAssemblies(adminError);
  else renderAdminDuplicates(adminError);
}

function renderAdminPending(adminError) {
  api('/api/admin/pending_accounts').then(function (data) {
    var pending = listFrom(data, ['accounts', 'pending_accounts', 'pending']);
    var body = $('#admin-body');
    if (!pending.length) {
      body.innerHTML = emptyHtml('No pending requests', 'When someone requests an account, it will wait here for approval. New accounts cannot choose their own role.');
      return;
    }
    var asmOpts = assemblies().map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(pick(a, ['name'], '')) + '</option>'; }).join('');
    body.innerHTML = pending.map(function (acct, i) {
      var id = pick(acct, ['id', 'account_id'], '');
      return '<div class="card"><div class="card-title">' + esc(displayNameOf(acct)) + '</div>' +
        '<div class="card-meta">' + esc([pick(acct, ['email'], ''), pick(acct, ['phone'], '')].filter(Boolean).join(' · ')) + '</div>' +
        '<form class="approve-form" data-account="' + esc(id) + '" novalidate>' +
        '<div class="field"><label for="ap-asm-' + i + '">Assembly</label><select id="ap-asm-' + i + '" class="ap-assembly" required><option value="">Choose assembly</option>' + asmOpts + '</select></div>' +
        '<div class="field"><label for="ap-role-' + i + '">Role</label><select id="ap-role-' + i + '" class="ap-role" required>' +
        '<option value="missionary">Missionary</option><option value="team_leader">Team leader</option><option value="pastor">Pastor</option><option value="admin">Administrator</option><option value="nonworker">Authorized helper (task-scoped)</option></select></div>' +
        '<div class="field"><label for="ap-team-' + i + '">Team (optional)</label><select id="ap-team-' + i + '" class="ap-team"><option value="">No team</option></select></div>' +
        '<div class="checkline"><input type="checkbox" id="ap-assign-' + i + '" class="ap-can-assign"><label for="ap-assign-' + i + '">Team leader may assign within their team</label></div>' +
        '<div class="form-actions"><button type="submit" class="btn ap-submit">Approve account</button></div></form></div>';
    }).join('');
    $all('.approve-form', body).forEach(function (form) {
      var asmSel = $('.ap-assembly', form);
      var teamSel = $('.ap-team', form);
      asmSel.addEventListener('change', function () {
        teamSel.innerHTML = '<option value="">No team</option>';
        loadTeams(asmSel.value).then(function (teams) {
          teams.forEach(function (t) {
            var opt = document.createElement('option');
            opt.value = t.id; opt.textContent = pick(t, ['name'], '');
            teamSel.appendChild(opt);
          });
        });
      });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var body2 = {
          account_id: form.getAttribute('data-account'),
          assembly_id: asmSel.value,
          role: $('.ap-role', form).value
        };
        if (teamSel.value) body2.team_id = teamSel.value;
        if ($('.ap-can-assign', form).checked) body2.can_assign_within_team = true;
        if (!body2.assembly_id) { adminError(new ApiError('VALIDATION', 'Choose the assembly for this account.')); return; }
        withBusy($('.ap-submit', form), api('/api/admin/approve_account', { method: 'POST', body: body2 }))
          .then(function () { toast('Account approved.', 'ok'); loadWorkers(true); renderAdminPending(adminError); })
          .catch(adminError);
      });
    });
  }).catch(adminError);
}

function renderAdminAccounts(adminError) {
  api('/api/admin/accounts').then(function (data) {
    var accounts = listFrom(data, ['accounts']);
    var body = $('#admin-body');
    if (!accounts.length) { body.innerHTML = emptyHtml('No accounts yet', 'Approved accounts will appear here.'); return; }
    body.innerHTML = accounts.map(function (acct) {
      var id = pick(acct, ['id', 'account_id'], '');
      var status = String(pick(acct, ['status'], 'active')).toLowerCase();
      var membershipsList = asArray(acct.memberships);
      var roleText = membershipsList.map(function (m) { return (ROLE_LABELS[m.role] || m.role) + (assemblyName(m.assembly_id) ? ' · ' + assemblyName(m.assembly_id) : ''); }).join('; ') ||
        (ROLE_LABELS[pick(acct, ['role'], '')] || '');
      var conf = membershipsList.some(function (m) { return m.can_view_confidential === true || m.can_view_confidential === 1; }) || acct.can_view_confidential === true;
      var asmId = membershipsList.length ? membershipsList[0].assembly_id : pick(acct, ['assembly_id'], '');
      return '<div class="card"><div class="row-between"><div><div class="card-title">' + esc(displayNameOf(acct)) + '</div>' +
        '<div class="card-meta">' + esc([pick(acct, ['email'], ''), roleText].filter(Boolean).join(' · ')) + '</div></div>' +
        badge(status === 'deactivated' ? 'Deactivated' : status === 'pending' ? 'Pending' : 'Active', status === 'active' ? 'ok' : status === 'pending' ? 'warn' : 'danger') + '</div>' +
        '<div class="card-badges">' + (conf ? badge('Confidential access: on', 'restricted') : badge('Confidential access: off', '')) + '</div>' +
        '<div class="form-actions">' +
        (status === 'deactivated'
          ? '<button type="button" class="btn btn-secondary" data-reactivate="' + esc(id) + '">Reactivate</button>'
          : status === 'active' && String(id) !== String(account().id)
            ? '<button type="button" class="btn btn-danger" data-deactivate="' + esc(id) + '">Deactivate</button>' : '') +
        (status === 'active' ? '<button type="button" class="btn btn-secondary" data-confidential="' + esc(id) + '" data-assembly="' + esc(asmId) + '" data-granted="' + (conf ? '0' : '1') + '">' + (conf ? 'Remove confidential access' : 'Grant confidential access') + '</button>' : '') +
        '</div></div>';
    }).join('');
    $all('[data-deactivate]', body).forEach(function (btn) {
      btn.addEventListener('click', function () {
        confirmDialog('Deactivate this account?', 'Their sessions end immediately and their open follow-ups return to the leader queue. History is kept.', 'Deactivate', 'Cancel')
          .then(function (yes) {
            if (!yes) return;
            return withBusy(btn, api('/api/admin/deactivate_account', { method: 'POST', body: { account_id: btn.getAttribute('data-deactivate') } }))
              .then(function () { toast('Account deactivated. Open work returned to the queue.', 'ok'); renderAdminAccounts(adminError); })
              .catch(adminError);
          });
      });
    });
    $all('[data-reactivate]', body).forEach(function (btn) {
      btn.addEventListener('click', function () {
        withBusy(btn, api('/api/admin/reactivate_account', { method: 'POST', body: { account_id: btn.getAttribute('data-reactivate') } }))
          .then(function () { toast('Account reactivated.', 'ok'); renderAdminAccounts(adminError); }).catch(adminError);
      });
    });
    $all('[data-confidential]', body).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var granted = btn.getAttribute('data-granted') === '1';
        confirmDialog(granted ? 'Grant confidential access?' : 'Remove confidential access?',
          granted ? 'This person will be able to read restricted pastoral notes and full contact details in that assembly. Grant this only where church practice requires it.' : 'This person will no longer see restricted pastoral notes or confidential records.',
          granted ? 'Grant access' : 'Remove access', 'Cancel')
          .then(function (yes) {
            if (!yes) return;
            return withBusy(btn, api('/api/admin/set_confidential_permission', {
              method: 'POST',
              body: { account_id: btn.getAttribute('data-confidential'), assembly_id: btn.getAttribute('data-assembly'), granted: granted }
            })).then(function () { toast('Confidential access updated.', 'ok'); renderAdminAccounts(adminError); }).catch(adminError);
          });
      });
    });
  }).catch(adminError);
}

function renderAdminAssemblies(adminError) {
  api('/api/assemblies').then(function (data) {
    var list = listFrom(data, ['assemblies']);
    var body = $('#admin-body');
    var html = '<h2 class="section-title">Assemblies</h2>' +
      (list.length ? list.map(function (a) {
        var inactive = pick(a, ['active'], 1) === 0 || pick(a, ['active'], 1) === false;
        return '<div class="card"><div class="card-title">' + esc(pick(a, ['name'], '')) + (inactive ? ' ' + badge('Inactive template', 'warn') : '') + '</div>' +
          '<div class="card-meta">Timezone: ' + esc(pick(a, ['timezone'], '')) + (pick(a, ['address'], '') ? ' · ' + esc(pick(a, ['address'], '')) : '') + '</div>' +
          (inactive && isAdmin() ? '<div class="form-actions"><button type="button" class="btn btn-small" data-activate="' + esc(a.id) + '">Activate assembly</button></div>' : '') +
          '<div id="teams-' + esc(a.id) + '">' + loadingHtml('Loading teams…') + '</div></div>';
      }).join('') : emptyHtml('No assemblies', 'Create the first assembly below.'));
    if (isAdmin()) {
      html += '<div class="card"><h2>New assembly</h2><form id="asm-form" novalidate>' +
        '<div class="field"><label for="asm-name">Assembly name</label><input type="text" id="asm-name" required></div>' +
        '<div class="field"><label for="asm-address">Address (optional)</label><input type="text" id="asm-address"></div>' +
        '<div class="field"><label for="asm-tz">Timezone</label><select id="asm-tz">' + tzOptions('America/Toronto') + '</select></div>' +
        '<div class="form-actions"><button type="submit" class="btn" id="asm-submit">Create assembly</button></div></form></div>';
    }
    html += '<div class="card"><h2>New team</h2><form id="team-form" novalidate>' +
      '<div class="field"><label for="team-assembly">Assembly</label><select id="team-assembly" required>' +
      list.map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(pick(a, ['name'], '')) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="team-name">Team name</label><input type="text" id="team-name" required></div>' +
      '<div class="field"><label for="team-leader">Team leader (optional)</label><select id="team-leader"><option value="">No leader yet</option></select></div>' +
      '<div class="form-actions"><button type="submit" class="btn" id="team-submit">Create team</button></div></form></div>';
    body.innerHTML = html;
    body.querySelectorAll('[data-activate]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        withBusy(btn, api('/api/admin/assemblies/' + encodeURIComponent(btn.getAttribute('data-activate')) + '/activate', { method: 'POST', body: { active: true } }))
          .then(function () { toast('Assembly activated.', 'ok'); return refreshSession(); })
          .then(function () { renderAdminAssemblies(adminError); }).catch(adminError);
      });
    });
    list.forEach(function (a) {
      loadTeams(a.id).then(function (teams) {
        var el = $('#teams-' + CSS.escape(String(a.id)));
        if (!el) return;
        el.innerHTML = teams.length
          ? '<div class="stack">' + teams.map(function (t) { return '<div class="row-between"><span><strong>' + esc(pick(t, ['name'], '')) + '</strong>' + (pick(t, ['leader_name'], '') ? ' <span class="muted small">Leader: ' + esc(pick(t, ['leader_name'], '')) + '</span>' : '') + '</span>' + badge('Team', 'info') + '</div>'; }).join('') + '</div>'
          : '<p class="muted small">No teams yet in this assembly.</p>';
      });
    });
    loadWorkers().then(function (workers) {
      var sel = $('#team-leader');
      if (!sel) return;
      workers.forEach(function (w) {
        var opt = document.createElement('option');
        opt.value = pick(w, ['id', 'account_id'], '');
        opt.textContent = displayNameOf(w);
        sel.appendChild(opt);
      });
    });
    var asmForm = $('#asm-form');
    if (asmForm) asmForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = $('#asm-name').value.trim();
      if (!name) { adminError(new ApiError('VALIDATION', 'Enter the assembly name.')); return; }
      withBusy($('#asm-submit'), api('/api/admin/assemblies', { method: 'POST', body: { name: name, timezone: $('#asm-tz').value, address: $('#asm-address').value.trim() } }))
        .then(function () { toast('Assembly created.', 'ok'); return refreshSession(); })
        .then(function () { renderAdminAssemblies(adminError); }).catch(adminError);
    });
    $('#team-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var body2 = { assembly_id: $('#team-assembly').value, name: $('#team-name').value.trim() };
      var leader = $('#team-leader').value;
      if (leader) body2.leader_account_id = leader;
      if (!body2.assembly_id || !body2.name) { adminError(new ApiError('VALIDATION', 'Choose an assembly and enter a team name.')); return; }
      withBusy($('#team-submit'), api('/api/admin/teams', { method: 'POST', body: body2 }))
        .then(function () { toast('Team created.', 'ok'); state.teamsByAssembly = {}; renderAdminAssemblies(adminError); }).catch(adminError);
    });
  }).catch(adminError);
}

function renderAdminDuplicates(adminError) {
  var body = $('#admin-body');
  body.innerHTML = '<div class="card"><form id="dup-form" novalidate><div class="field"><label for="dup-assembly">Assembly</label><select id="dup-assembly"><option value="">All in my scope</option>' +
    assemblies().map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(pick(a, ['name'], '')) + '</option>'; }).join('') + '</select></div>' +
    '<div class="form-actions"><button type="submit" class="btn" id="dup-run">Review possible duplicates</button></div></form>' +
    '<p class="hint">Records are never merged automatically. Review each group, then correct records through the person page if needed. Shared family phone numbers are common and may be legitimate.</p></div><div id="dup-results">' + loadingHtml('Loading…') + '</div>';
  function load() {
    var asm = $('#dup-assembly').value;
    api('/api/people/duplicates' + (asm ? '?assembly_id=' + encodeURIComponent(asm) : '')).then(function (data) {
      var groups = listFrom(data, ['duplicates', 'groups', 'possible_duplicates']);
      var flat = listFrom(data, ['people']);
      var el = $('#dup-results');
      if (groups.length) {
        el.innerHTML = groups.map(function (g) {
          var people = asArray(g.people || g.records || g);
          var key = pick(g, ['match', 'key', 'reason', 'shared'], 'Shared phone or email');
          return '<div class="card"><h3>' + esc(String(key)) + '</h3>' + people.map(personCardHtml).join('') + '</div>';
        }).join('');
      } else if (flat.length) {
        el.innerHTML = flat.map(personCardHtml).join('');
      } else {
        el.innerHTML = emptyHtml('No possible duplicates', 'No records in this scope share a phone number or email right now.');
      }
    }).catch(adminError);
  }
  $('#dup-form').addEventListener('submit', function (e) { e.preventDefault(); load(); });
  load();
}

/* ============================ Profile ============================ */

function renderProfile() {
  var acct = account();
  setMain(
    '<div class="page-head"><h1>Profile</h1><p>' + esc(roleSummary()) + '</p></div>' +
    '<div id="profile-alert"></div>' +
    '<div class="card"><h2>Your details</h2><form id="profile-form" novalidate>' +
    '<div class="field"><label for="prof-name">Display name</label><input type="text" id="prof-name" value="' + esc(displayNameOf(acct)) + '" required></div>' +
    '<div class="field"><label for="prof-email">Email</label><input type="email" id="prof-email" value="' + esc(pick(acct, ['email'], '')) + '" disabled><p class="hint">Your sign-in email cannot be changed here. Ask a pastor or administrator if it must change.</p></div>' +
    '<div class="field"><label for="prof-phone">Phone</label><input type="tel" id="prof-phone" value="' + esc(pick(acct, ['phone'], '')) + '"></div>' +
    '<div class="form-actions"><button type="submit" class="btn" id="prof-submit">Save details</button></div></form></div>' +
    '<div class="card"><h2>Appearance</h2><p class="hint">Choose how The Watchman’s Diary looks on this device. “System” follows your phone or computer setting. Your choice is remembered for your account on this device.</p>' +
    '<div class="theme-options" role="group" aria-label="Theme">' +
    '<button type="button" data-theme-choice="system">System</button>' +
    '<button type="button" data-theme-choice="light">Light</button>' +
    '<button type="button" data-theme-choice="dark">Dark</button>' +
    '</div><p class="hint" id="theme-current"></p></div>' +
    '<div class="card"><h2>Assemblies &amp; roles</h2>' +
    (memberships().length ? '<div class="stack">' + memberships().map(function (m) {
      return '<div class="row-between"><span><strong>' + esc(ROLE_LABELS[m.role] || m.role) + '</strong> · ' + esc(assemblyName(m.assembly_id) || '') + '</span>' +
        ((m.can_view_confidential === true || m.can_view_confidential === 1) ? badge('Confidential access', 'restricted') : '') + '</div>';
    }).join('') + '</div>' : '<p class="muted">No roles recorded.</p>') + '</div>' +
    '<div class="card"><h2>Change password</h2><form id="pw-form" novalidate>' +
    passwordField('pw-current', 'Current password', 'current-password') +
    passwordField('pw-new', 'New password', 'new-password', 'At least 10 characters.') +
    '<div class="form-actions"><button type="submit" class="btn" id="pw-submit">Change password</button></div></form></div>' +
    '<div class="card"><h2>Sign out</h2><p class="hint">Signing out ends this session on this device and clears anything you had typed but not saved.</p>' +
    '<div class="form-actions"><button type="button" class="btn btn-danger" id="signout-btn">Sign out</button></div></div>'
  );
  function profileError(err) {
    if (handleGlobalError(err)) return;
    setAlert($('#profile-alert'), 'error', err.message);
  }
  function syncThemeButtons() {
    var current = savedTheme();
    $all('[data-theme-choice]').forEach(function (b) {
      var active = b.getAttribute('data-theme-choice') === current;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    var note = $('#theme-current');
    if (note) note.textContent = 'Current: ' + (current === 'system' ? 'System (' + (effectiveDark() ? 'dark' : 'light') + ' right now)' : current === 'dark' ? 'Dark' : 'Light') + '.';
  }
  $all('[data-theme-choice]').forEach(function (b) {
    b.addEventListener('click', function () {
      applyTheme(b.getAttribute('data-theme-choice'));
      syncThemeButtons();
      toast('Appearance updated.', 'ok');
    });
  });
  syncThemeButtons();
  $('#profile-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('#prof-name').value.trim();
    if (!name) { profileError(new ApiError('VALIDATION', 'Enter your display name.')); return; }
    withBusy($('#prof-submit'), api('/api/auth/update_profile', { method: 'POST', body: { display_name: name, phone: $('#prof-phone').value.trim() } }))
      .then(function () { return refreshSession(); })
      .then(function () { toast('Details saved.', 'ok'); renderNav(); })
      .catch(profileError);
  });
  $('#pw-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var current = $('#pw-current').value;
    var next = $('#pw-new').value;
    if (!current || next.length < 10) { profileError(new ApiError('VALIDATION', 'Enter your current password and a new password of at least 10 characters.')); return; }
    withBusy($('#pw-submit'), api('/api/auth/change_password', { method: 'POST', body: { current_password: current, new_password: next } }))
      .then(function () {
        $('#pw-current').value = ''; $('#pw-new').value = '';
        toast('Password changed.', 'ok');
      }).catch(profileError);
  });
  $('#signout-btn').addEventListener('click', signOut);
}


/* ============================ WhatsApp follow-up ============================ */
/* Zero-spend design: the Diary prepares an approved template and a wa.me
   link; the worker reviews and sends from their own WhatsApp. The Diary
   itself sends nothing and stores only template + outcome. */

function whatsappCardHtml(wa, personId) {
  if (!wa) return '';
  if (!wa.eligible) {
    return '<div class="card wa-card"><h2>WhatsApp follow-up</h2>' +
      '<p class="wa-blocked" role="note"><strong>Not available:</strong> ' + esc(wa.reason || 'WhatsApp contact is not permitted for this person.') + '</p>' +
      '<p class="hint">Message consent: ' + esc(wa.consent_status || 'unknown') + '. Prompts appear only when consent is recorded as granted and a mobile number is on file.</p></div>';
  }
  return '<div class="card wa-card"><h2>WhatsApp follow-up</h2>' +
    '<p class="hint">Consent recorded. Choose an approved message, review it, then send from your own WhatsApp. The Diary sends nothing itself.</p>' +
    '<div class="form-actions"><button type="button" class="btn btn-whatsapp" data-wa-open="' + esc(personId) + '">Message on WhatsApp</button></div></div>';
}

function bindWhatsAppButtons(root, onLogged) {
  $all('[data-wa-open]', root || document).forEach(function (btn) {
    if (btn.getAttribute('data-wa-bound')) return;
    btn.setAttribute('data-wa-bound', '1');
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      openWhatsAppComposer(btn.getAttribute('data-wa-open'), btn.getAttribute('data-wa-task') || null, onLogged);
    });
  });
}

function loadWhatsAppCard(personId, taskId, onLogged) {
  var slot = $('#person-whatsapp') || $('#task-whatsapp');
  if (!slot) return;
  api('/api/people/' + encodeURIComponent(personId) + '/whatsapp').then(function (wa) {
    slot.innerHTML = whatsappCardHtml(wa, personId);
    var btn = $('[data-wa-open]', slot);
    if (btn && taskId) btn.setAttribute('data-wa-task', taskId);
    bindWhatsAppButtons(slot, onLogged);
  }).catch(function () { slot.innerHTML = ''; });
}

function openWhatsAppComposer(personId, taskId, onLogged) {
  showModal('<h2>WhatsApp message</h2>' + loadingHtml('Preparing message…'));
  api('/api/people/' + encodeURIComponent(personId) + '/whatsapp').then(function (wa) {
    if (!wa.eligible) {
      showModal('<h2>WhatsApp follow-up</h2><p class="wa-blocked" role="note"><strong>Not available:</strong> ' +
        esc(wa.reason || 'WhatsApp contact is not permitted for this person.') + '</p>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="wa-close">Close</button></div>');
      $('#wa-close').addEventListener('click', closeModal);
      return;
    }
    var templates = asArray(wa.templates);
    var selected = templates.filter(function (t) { return t.key === wa.suggested_template; })[0] || templates[0];
    var outcomeKey = idempotencyKey();
    showModal(
      '<h2>Message ' + esc(wa.first_name || 'this person') + ' on WhatsApp</h2>' +
      '<p class="hint">Pick an approved message. Review it here — you send it yourself from your own WhatsApp, and you can edit it there before sending.</p>' +
      '<div id="wa-alert"></div>' +
      '<div class="field"><label for="wa-template">Message</label><select id="wa-template">' +
      templates.map(function (t) {
        return '<option value="' + esc(t.key) + '"' + (selected && t.key === selected.key ? ' selected' : '') + '>' +
          esc(t.name) + (t.key === wa.suggested_template ? ' (suggested)' : '') + '</option>';
      }).join('') + '</select>' +
      '<p class="hint" id="wa-moment"></p></div>' +
      '<div class="field"><label for="wa-preview">Preview</label>' +
      '<textarea id="wa-preview" rows="7" readonly aria-readonly="true"></textarea></div>' +
      '<div class="modal-actions">' +
      '<a class="btn btn-whatsapp" id="wa-open-link" href="#" target="_blank" rel="noopener noreferrer">Open WhatsApp</a>' +
      '<button type="button" class="btn btn-secondary" id="wa-cancel">Cancel</button></div>' +
      '<hr class="divider"><h3>After sending, log the outcome</h3>' +
      '<p class="hint">One tap. Only the message type and outcome are saved — never the message itself.</p>' +
      '<div class="field"><label for="wa-next-date">Next contact date (optional)</label><input type="date" id="wa-next-date"></div>' +
      '<div class="wa-outcomes" role="group" aria-label="Log WhatsApp outcome">' +
      asArray(wa.outcomes).map(function (o) {
        return '<button type="button" class="btn btn-secondary btn-small" data-wa-outcome="' + esc(o.value) + '">' + esc(o.label) + '</button>';
      }).join('') + '</div>'
    );
    function sync() {
      var key = $('#wa-template').value;
      var t = templates.filter(function (x) { return x.key === key; })[0];
      if (!t) return;
      $('#wa-preview').value = t.preview;
      $('#wa-moment').textContent = (t.moment || '') + ' · Template version ' + t.version;
      var link = $('#wa-open-link');
      link.setAttribute('href', t.wa_url);
      link.setAttribute('aria-label', 'Open WhatsApp with the ' + t.name + ' message ready to review and send');
    }
    $('#wa-template').addEventListener('change', sync);
    sync();
    $('#wa-cancel').addEventListener('click', closeModal);
    $all('[data-wa-outcome]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var body = {
          template_key: $('#wa-template').value,
          outcome: btn.getAttribute('data-wa-outcome'),
          idempotency_key: outcomeKey,
        };
        if (taskId) body.task_id = taskId;
        var nextDate = $('#wa-next-date').value;
        if (nextDate) body.next_contact_date = nextDate;
        withBusy(btn, api('/api/people/' + encodeURIComponent(personId) + '/whatsapp/outcome', { method: 'POST', body: body }), 'Saving…')
          .then(function (res) {
            closeModal();
            toast(res && res.suppressed
              ? 'Opt-out recorded. WhatsApp prompts are now suppressed for this person.'
              : 'WhatsApp outcome logged.', 'ok');
            if (onLogged) onLogged();
          })
          .catch(function (err) {
            if (handleGlobalError(err)) return;
            setAlert($('#wa-alert'), 'error', err.message);
          });
      });
    });
  }).catch(function (err) {
    if (handleGlobalError(err)) { closeModal(); return; }
    showModal('<h2>WhatsApp follow-up</h2>' + errorAlertFor(err) +
      '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="wa-close">Close</button></div>');
    var c = $('#wa-close'); if (c) c.addEventListener('click', closeModal);
  });
}

function renderWhatsAppCadence() {
  var scope = state.waScope || 'mine';
  var scopeTabs = '';
  if (isLeader() || isPastor()) {
    scopeTabs = '<div class="segmented" role="group" aria-label="Cadence scope">' +
      ['mine', 'team', 'all'].map(function (s) {
        var label = s === 'mine' ? 'Mine' : s === 'team' ? 'My team' : 'All in scope';
        return '<button type="button" data-wa-scope="' + s + '"' + (scope === s ? ' class="active" aria-pressed="true"' : ' aria-pressed="false"') + '>' + label + '</button>';
      }).join('') + '</div>';
  }
  setMain('<div class="page-head"><h1>WhatsApp today</h1>' +
    '<p>Who is due a WhatsApp touch today, from your follow-up tasks. Overdue first. You review and send every message yourself — the Diary sends nothing.</p></div>' +
    scopeTabs + '<div id="wa-cadence-alert"></div><div id="wa-cadence-results">' + loadingHtml('Loading today\u2019s WhatsApp list…') + '</div>' +
    ((isPastor() || isAdmin()) ? '<p class="section-kicker">Oversight</p><p><a href="#/whatsapp-templates">Message templates — review and edit the approved wording</a></p>' : ''));
  $all('[data-wa-scope]').forEach(function (btn) {
    btn.addEventListener('click', function () { state.waScope = btn.getAttribute('data-wa-scope'); renderWhatsAppCadence(); });
  });
  api('/api/whatsapp/cadence?scope=' + encodeURIComponent(scope)).then(function (data) {
    var el = $('#wa-cadence-results');
    if (!el) return;
    var counts = data.counts || {};
    var groups = asArray(data.groups);
    if (!groups.length) {
      el.innerHTML = emptyHtml('No WhatsApp touches due', 'Nobody in this scope is due a WhatsApp message today. New follow-ups will appear here on their due date.');
      return;
    }
    var html = '<p class="wa-counts">' +
      badge(counts.overdue + ' overdue', counts.overdue ? 'danger' : 'ok') + ' ' +
      badge(counts.due_today + ' due today', 'info') +
      (counts.blocked ? ' ' + badge(counts.blocked + ' blocked — see reason', 'warn') : '') + '</p>';
    groups.forEach(function (g) {
      if (scope !== 'mine') html += '<h2 class="section-title">' + esc(g.worker_name || 'Worker') + '</h2>';
      html += '<div class="diary-list">' + asArray(g.rows).map(function (r) {
        var due = r.due_state === 'overdue'
          ? '<span class="row-due is-overdue">Overdue</span>'
          : '<span class="row-due is-today">Due today</span>';
        var action = r.eligible
          ? '<button type="button" class="btn btn-whatsapp btn-small" data-wa-open="' + esc(r.person_id) + '"' +
            (r.task_id ? ' data-wa-task="' + esc(r.task_id) + '"' : '') + '>WhatsApp</button>'
          : '<span class="wa-blocked-inline">' + esc(r.reason || 'Not available') + '</span>';
        return '<div class="diary-row wa-row' + (r.due_state === 'overdue' ? ' is-overdue-row' : '') + '">' +
          '<div class="card-title">' + esc(r.person_name) + (r.birthday_today ? ' ' + badge('Birthday today', 'accent') : '') + '</div>' +
          '<div class="card-next">' + esc(r.task_title || 'Follow-up') + '</div>' +
          (r.last_outcome ? '<div class="card-meta">Last WhatsApp: ' + esc(r.last_outcome.label) + ' · ' + esc(fmtDate(r.last_outcome.occurred_at)) + '</div>' : '<div class="card-meta">No WhatsApp touch logged yet</div>') +
          '<div class="wa-row-foot">' + due + action + '</div></div>';
      }).join('') + '</div>';
    });
    el.innerHTML = html;
    bindWhatsAppButtons(el, renderWhatsAppCadence);
  }).catch(function (err) {
    if (handleGlobalError(err)) return;
    setAlert($('#wa-cadence-alert'), 'error', err.message);
    var el = $('#wa-cadence-results'); if (el) el.innerHTML = '';
  });
}

function renderWhatsAppTemplates() {
  setMain('<div class="page-head"><h1>WhatsApp message templates</h1>' +
    '<p>The approved wording workers send from their own WhatsApp. Every message names the sender and the church. Editing creates a new version; the old wording stays in history.</p></div>' +
    '<div id="wa-tpl-alert"></div><div id="wa-tpl-results">' + loadingHtml('Loading templates…') + '</div>');
  api('/api/whatsapp/templates').then(function (data) {
    var el = $('#wa-tpl-results');
    if (!el) return;
    var canEdit = data.can_edit === true;
    var vars = asArray(data.variables).map(function (v) { return '{' + v + '}'; }).join('  ');
    el.innerHTML =
      '<div class="card"><h2>Variables you can use</h2><p class="hint">' + esc(vars) + '</p>' +
      '<p class="hint">They are filled in for each person when the worker opens the message. Keep the sender and church named in every template, and keep the STOP line in first-contact messages.</p></div>' +
      asArray(data.templates).map(function (t) {
        return '<div class="card wa-template-card"><h2>' + esc(t.name) + ' ' + badge('Version ' + t.version, 'info') + '</h2>' +
          '<p class="hint">' + esc(t.moment || '') + '</p>' +
          '<div class="field"><label for="tpl-' + esc(t.key) + '">Message text</label>' +
          '<textarea id="tpl-' + esc(t.key) + '" rows="6" ' + (canEdit ? '' : 'readonly aria-readonly="true"') + '>' + esc(t.body) + '</textarea></div>' +
          (canEdit ? '<div class="form-actions"><button type="button" class="btn btn-secondary" data-tpl-save="' + esc(t.key) + '">Save as new version</button></div>'
                   : '<p class="hint">Only a pastor or administrator can edit templates.</p>') +
          '</div>';
      }).join('');
    $all('[data-tpl-save]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-tpl-save');
        var body = $('#tpl-' + key).value.trim();
        if (!body) { setAlert($('#wa-tpl-alert'), 'error', 'The template text cannot be empty.'); return; }
        withBusy(btn, api('/api/whatsapp/templates/' + encodeURIComponent(key) + '/update', {
          method: 'POST', body: { assembly_id: data.assembly_id, body: body },
        }), 'Saving…').then(function () {
          toast('Template saved as a new version.', 'ok');
          renderWhatsAppTemplates();
        }).catch(function (err) {
          if (handleGlobalError(err)) return;
          setAlert($('#wa-tpl-alert'), 'error', err.message);
        });
      });
    });
  }).catch(function (err) {
    if (handleGlobalError(err)) return;
    setAlert($('#wa-tpl-alert'), 'error', err.message);
    var el = $('#wa-tpl-results'); if (el) el.innerHTML = '';
  });
}


/* ============================ routing & boot ============================ */

function route() {
  if (!state.session) return;
  rememberScroll();
  var r = currentRoute();
  renderNav();
  switch (r.name) {
    case 'home': case '': renderHome(); break;
    case 'people':
      if (r.param) renderPersonDetail(r.param);
      else renderPeople(r.query);
      break;
    case 'person': renderPersonDetail(r.param); break;
    case 'register': renderRegister(); break;
    case 'tasks':
      if (r.param) renderTaskDetail(r.param);
      else renderTasks();
      break;
    case 'task': renderTaskDetail(r.param); break;
    case 'inbox': renderInbox(); break;
    case 'whatsapp': renderWhatsAppCadence(); break;
    case 'whatsapp-templates': renderWhatsAppTemplates(); break;
    case 'reports': renderReports(); break;
    case 'admin': renderAdmin(r.query); break;
    case 'worker': renderWorkerDrilldown(r.param); break;
    case 'profile': renderProfile(); break;
    default: renderHome(); break;
  }
}

function boot() {
  $('#topbar-signout').addEventListener('click', signOut);
  bindOffline();
  window.addEventListener('hashchange', route);
  api('/api/setup/status').then(function (data) {
    if (data && data.needs_setup) { showSetup(); return null; }
    return refreshSession();
  }).then(function (session) {
    if (!session) return;
    showShell();
    loadWorkers(true);
    refreshUnread();
    if (!window.location.hash) go('home');
    else route();
  }).catch(function (err) {
    if (err && err.code === 'SETUP_REQUIRED') { showSetup(); return; }
    var h = window.location.hash;
    if (h && h !== '#/login' && h !== '#/home') {
      state.pendingRoute = h.replace(/^#\/?/, '');
      showLogin('Please sign in — we will take you to the page you asked for.');
      return;
    }
    showLogin();
  });
}

document.addEventListener('DOMContentLoaded', boot);
