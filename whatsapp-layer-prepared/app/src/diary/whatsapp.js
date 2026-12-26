'use strict';
// WhatsApp-first follow-up layer (prepared 2026-12-25, fictional-data proof).
//
// Zero-spend by design: the Diary never sends a message. It prepares a
// pastor-approved template, builds a wa.me deep link, and the worker reviews
// and sends from their own WhatsApp. Only the template used + the outcome are
// stored — never message content (privacy by design).
//
// Consent model: WhatsApp is a "message" channel. A prompt is offered only
// when the latest message/any permission is "granted", a usable mobile number
// exists, the person is not a minor / in safeguarding review, and follow-up is
// not closed. Opt-out records a message-channel withdrawal, which suppresses
// every future WhatsApp prompt for that person.
const D = require('./domain');

const WHATSAPP_OUTCOMES = ['sent', 'replied', 'no_reply', 'wrong_number', 'opted_out', 'visit_planned'];
const OUTCOME_LABELS = {
  sent: 'Message sent',
  replied: 'They replied',
  no_reply: 'No reply yet',
  wrong_number: 'Wrong number',
  opted_out: 'Asked not to be messaged',
  visit_planned: 'Visit planned',
};

// Variables a template may use. Rendered server-side for the preview and the
// deep link; unknown variables are left visible so editors notice mistakes.
const TEMPLATE_VARIABLES = [
  'first_name', 'full_name', 'assembly', 'church_name',
  'sender_name', 'sender_role',
  'sunday_service', 'midweek_service', 'vigil_service', 'address',
];

const SERVICE_DEFAULTS = {
  sunday_service: 'Sunday Light Service at 10:00 AM',
  midweek_service: 'Charismatic Hour on Wednesday at 6:30 PM',
  vigil_service: 'Charismatic Night on the third Friday of the month at 10:00 PM',
};

// Warm, plain church voice. Every template identifies the sender and the
// church (CASL-aware practice); first-contact and invitation templates carry
// a plain opt-out line. Pastor/admin editable; edits create a new version.
const DEFAULT_TEMPLATES = [
  {
    key: 'first_welcome',
    name: 'First welcome (same day)',
    moment: 'Same day a newcomer is registered',
    body: 'Hello {first_name}, this is {sender_name} from {church_name}, {assembly}. Thank you for worshipping with us today — we are glad you came. If you need prayer or have any question, just reply here. We hope to see you again at {sunday_service}. God bless you.\n\nIf you would rather not receive messages from us, reply STOP and we will not message you again.',
  },
  {
    key: 'thank_you_visit',
    name: 'Thank you for visiting',
    moment: 'A day or two after a first visit',
    body: 'Hello {first_name}, {sender_name} here from {church_name}, {assembly}. Thank you again for joining us. We prayed for you today and trust the Lord is keeping you. You are warmly welcome any time — {sunday_service}, {address}.',
  },
  {
    key: 'midweek_checkin',
    name: 'Midweek check-in',
    moment: 'Midweek encouragement during follow-up',
    body: 'Hello {first_name}, this is {sender_name} from {church_name}, {assembly}. Just checking in on you this week — how are you doing? We are praying for you. If there is anything you would like us to stand with you in prayer about, you can share it here.',
  },
  {
    key: 'service_invitation',
    name: 'Service invitation',
    moment: 'Inviting them to the next Sunday service',
    body: 'Hello {first_name}, {sender_name} from {church_name}, {assembly}. We would love to see you this Sunday at {sunday_service}, {address}. Come as you are — there is a seat for you. Let me know if you need directions or a ride.\n\nReply STOP if you would rather not receive invitations from us.',
  },
  {
    key: 'charismatic_invitation',
    name: 'Charismatic Hour / Night invitation',
    moment: 'Inviting them to midweek or vigil',
    body: 'Hello {first_name}, this is {sender_name} from {church_name}, {assembly}. You are invited to {midweek_service}, and to {vigil_service}. These are times of prayer and refreshing in God\u2019s presence, and we would be glad to have you with us at {address}.',
  },
  {
    key: 'prayer_followup',
    name: 'Prayer follow-up',
    moment: 'Following up a prayer request',
    body: 'Hello {first_name}, {sender_name} here from {church_name}, {assembly}. We have been praying concerning what you shared with us, and we wanted you to know you are not forgotten. How are things now? Please keep us posted — we are standing with you.',
  },
  {
    key: 'missed_you',
    name: 'Missed you',
    moment: 'They have not been seen for a while',
    body: 'Hello {first_name}, this is {sender_name} from {church_name}, {assembly}. We have missed you in church and just wanted to check that you are well. No pressure at all — we simply care. Whenever you are ready, {sunday_service} at {address}, and we will be glad to see you.',
  },
  {
    key: 'handover_intro',
    name: 'Handover introduction',
    moment: 'A new worker takes over follow-up',
    body: 'Hello {first_name}, my name is {sender_name} from {church_name}, {assembly}. I will be the one keeping in touch with you from now on, so I wanted to introduce myself properly. I am here if you need prayer, have questions, or would like to visit again. God bless you.',
  },
  {
    key: 'birthday',
    name: 'Birthday greeting',
    moment: 'On their birthday, where recorded',
    body: 'Happy birthday, {first_name}! This is {sender_name} from {church_name}, {assembly}. We thank God for your life and pray this new year brings you health, favour and open doors. Enjoy your day — we celebrate you.',
  },
  {
    key: 'anniversary',
    name: 'Anniversary greeting',
    moment: 'On a recorded anniversary',
    body: 'Happy anniversary, {first_name}! {sender_name} here from {church_name}, {assembly}. We rejoice with you and pray the Lord continues to bless and keep your home. Congratulations from all of us.',
  },
];

// Canadian-first phone handling for wa.me (digits only, full international
// form). Accepts +1 (416) 555-0100, 416-555-0100, 1-416-555-0100, and other
// international numbers written with a leading +. Returns null when the
// number cannot be a mobile WhatsApp can reach.
function whatsappNumber(rawPhone, normalized) {
  const raw = rawPhone ? String(rawPhone).trim() : '';
  const digits = raw.replace(/[^\d]/g, '');
  if (raw.startsWith('+')) {
    return digits.length >= 8 && digits.length <= 15 ? digits : null;
  }
  const d = digits || (normalized ? String(normalized).replace(/[^\d]/g, '') : '');
  if (d.length === 10) return '1' + d; // Canadian / NANP mobile
  if (d.length === 11 && d.startsWith('1')) return d;
  return null;
}

function renderTemplate(body, vars) {
  return String(body || '').replace(/\{([a-z_]+)\}/g, (whole, name) =>
    (vars && vars[name] !== undefined && vars[name] !== null && vars[name] !== '' ? String(vars[name]) : whole));
}

// Seed the default library for an assembly the first time it is needed.
// Idempotent; existing (possibly edited) templates are never overwritten.
function ensureTemplates(db, assemblyId, newId, nowISO) {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM message_templates WHERE assembly_id = ?').get(assemblyId).c;
  if (existing > 0) return;
  const insert = db.prepare(
    `INSERT INTO message_templates (id, assembly_id, key, name, moment, body, version, active, updated_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, 1, NULL, ?, ?)`
  );
  for (const t of DEFAULT_TEMPLATES) {
    insert.run(newId(), assemblyId, t.key, t.name, t.moment, t.body, nowISO(), nowISO());
  }
}

function activeTemplates(db, assemblyId) {
  return db.prepare(
    'SELECT * FROM message_templates WHERE assembly_id = ? AND active = 1 ORDER BY name'
  ).all(assemblyId);
}

// Eligibility is decided server-side every time. Returns a plain reason the
// UI can show verbatim; wa.me links are only built when eligible is true.
function whatsappEligibility(db, person) {
  const perms = D.currentPermissions(db, person.id);
  const messageStatus = D.channelStatus(perms, 'message');
  const number = whatsappNumber(person.phone, person.phone_normalized);
  const base = { consent_status: messageStatus, has_mobile: Boolean(number) };
  if (person.person_stage === 'closed') {
    return { ...base, eligible: false, reason_code: 'closed', reason: 'This follow-up is closed, so no WhatsApp prompt is offered.' };
  }
  if (person.safeguarding_flag || person.age_band === 'Below 18') {
    return { ...base, eligible: false, reason_code: 'safeguarding', reason: 'Safeguarding applies: no direct WhatsApp prompt for a minor or a person in safeguarding review. Contact follows the pastor-approved guardian process only.' };
  }
  if (messageStatus === 'declined' || messageStatus === 'withdrawn') {
    return { ...base, eligible: false, reason_code: 'opted_out', reason: 'This person asked not to be messaged. WhatsApp prompts are suppressed. Record a new permission only if they clearly give one.' };
  }
  if (messageStatus !== 'granted') {
    return { ...base, eligible: false, reason_code: 'no_consent', reason: 'No message consent recorded. Record their permission to receive messages before any WhatsApp prompt is offered.' };
  }
  if (!number) {
    return { ...base, eligible: false, reason_code: 'no_mobile', reason: 'No usable mobile number is recorded, so WhatsApp cannot be opened for this person.' };
  }
  return { ...base, eligible: true, reason_code: null, reason: null, number };
}

function templateVars(db, person, senderAccount, senderRole) {
  const assembly = db.prepare('SELECT name, address FROM assemblies WHERE id = ?').get(person.assembly_id) || {};
  const first = String(person.full_name || '').split(/\s+/)[0] || '';
  return {
    first_name: first,
    full_name: person.full_name,
    assembly: assembly.name || '',
    church_name: 'WCCRM',
    sender_name: senderAccount ? senderAccount.display_name : '',
    sender_role: senderRole ? senderRole.replace(/_/g, ' ') : '',
    address: assembly.address || 'our church address',
    ...SERVICE_DEFAULTS,
  };
}

function waLink(number, text) {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

// Suggested template for a cadence row, from where the person is in follow-up.
function suggestedTemplateKey(db, person, dueStateValue, todayLocal) {
  const lastOutcome = db.prepare(
    'SELECT outcome, occurred_at FROM whatsapp_outcomes WHERE person_id = ? ORDER BY occurred_at DESC, rowid DESC LIMIT 1'
  ).get(person.id);
  const anyOutcome = Boolean(lastOutcome);
  const visitDate = person.first_visit_date || person.date_met;
  if (person.birth_month && person.birth_day && todayLocal) {
    const [, m, d] = todayLocal.split('-').map(Number);
    if (person.birth_month === m && person.birth_day === d) return 'birthday';
  }
  if (!anyOutcome && visitDate && todayLocal && visitDate === todayLocal) return 'first_welcome';
  if (!anyOutcome) return 'thank_you_visit';
  if (dueStateValue === 'overdue') return 'missed_you';
  if (lastOutcome.outcome === 'no_reply') return 'midweek_checkin';
  if (lastOutcome.outcome === 'replied') return 'service_invitation';
  return 'midweek_checkin';
}

module.exports = {
  WHATSAPP_OUTCOMES, OUTCOME_LABELS, TEMPLATE_VARIABLES, DEFAULT_TEMPLATES,
  whatsappNumber, renderTemplate, ensureTemplates, activeTemplates,
  whatsappEligibility, templateVars, waLink, suggestedTemplateKey,
};
