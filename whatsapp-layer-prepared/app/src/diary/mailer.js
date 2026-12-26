'use strict';
// Mail transport for password-reset codes ONLY (the only email Release 1 sends).
// MAIL_TRANSPORT=log (default, safe) | sendmail | smtp. No mail leaves the server
// in log mode; switch only after the project lead approves a sender.
const net = require('net');
const tls = require('tls');
const { spawn } = require('child_process');

function buildMessage({ from, to, subject, text }) {
  const headers = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    `Date: ${new Date().toUTCString()}`,
  ].join('\r\n');
  return `${headers}\r\n\r\n${text}\r\n`;
}

async function sendViaSendmail(msg, to) {
  return new Promise((resolve, reject) => {
    const p = spawn('/usr/sbin/sendmail', ['-t', '-i']);
    let err = '';
    let settled = false;
    const done = (fn, v) => { if (!settled) { settled = true; fn(v); } };
    p.stderr.on('data', (d) => { err += d; });
    // A sendmail that exits before reading stdin raises EPIPE on the pipe;
    // without this handler Node crashes the whole server. Treat pipe errors
    // as a failed send, never a fatal one.
    p.stdin.on('error', (e) => done(reject, new Error(`sendmail stdin: ${e.message}`)));
    p.on('error', (e) => done(reject, e));
    p.on('close', (code) => (code === 0 ? done(resolve) : done(reject, new Error(`sendmail exited ${code}: ${err}`))));
    try { p.stdin.write(msg); p.stdin.end(); } catch (e) { done(reject, e); }
  });
}

// Minimal SMTP client (EHLO, optional STARTTLS, AUTH LOGIN, MAIL/RCPT/DATA).
async function sendViaSmtp(msg, to, cfg) {
  const port = Number(cfg.SMTP_PORT || 587);
  const useImplicitTls = port === 465;
  return new Promise((resolve, reject) => {
    // SMTP_SERVERNAME lets us connect to 127.0.0.1 while presenting the
    // mail host's SNI name (the certificate is issued for the hostname).
    const servername = cfg.SMTP_SERVERNAME || cfg.SMTP_HOST;
    let socket = useImplicitTls
      ? tls.connect(port, cfg.SMTP_HOST, { servername })
      : net.connect(port, cfg.SMTP_HOST);
    let buffer = '';
    let step = 0;
    const fail = (e) => { try { socket.destroy(); } catch (_) {} reject(e); };
    const timer = setTimeout(() => fail(new Error('SMTP timeout')), 20000);
    const send = (line) => socket.write(line + '\r\n');
    const steps = [
      () => send(`EHLO ${cfg.SMTP_HELO || 'watchmans-diary'}`),
      () => { // after EHLO: STARTTLS if offered and not implicit TLS
        if (!useImplicitTls && /STARTTLS/.test(buffer)) { send('STARTTLS'); step = 1.5; }
        else next();
      },
      () => { // upgrade socket
        const plain = socket;
        socket = tls.connect({ socket: plain, servername }, () => { attach(); send(`EHLO ${cfg.SMTP_HELO || 'watchmans-diary'}`); });
        socket.on('error', fail);
      },
      () => { if (cfg.SMTP_USER) send('AUTH LOGIN'); else next(); },
      () => send(Buffer.from(cfg.SMTP_USER).toString('base64')),
      () => send(Buffer.from(cfg.SMTP_PASS || '').toString('base64')),
      () => send(`MAIL FROM:<${cfg.MAIL_FROM}>`),
      () => send(`RCPT TO:<${to}>`),
      () => send('DATA'),
      () => { socket.write(msg.replace(/\r\n\./g, '\r\n..') + '\r\n.\r\n'); },
      () => send('QUIT'),
      () => { clearTimeout(timer); socket.end(); resolve(); },
    ];
    function next() { step += 1; if (steps[Math.floor(step)]) steps[Math.floor(step)](); }
    function attach() {
      socket.on('data', (d) => {
        buffer += d.toString();
        if (!/\r\n$/.test(buffer) && !/^\d{3} /.test(buffer.slice(-5))) return;
        const code = Number(buffer.slice(0, 3));
        const last = buffer;
        buffer = '';
        if (code >= 400) return fail(new Error(`SMTP error ${code}: ${last.trim()}`));
        if (step === 1.5 && code === 220) { steps[2](); step = 2; return; }
        next();
      });
    }
    socket.on('error', fail);
    attach();
  });
}

async function sendMail(cfg, { to, subject, text }) {
  const transport = (cfg.MAIL_TRANSPORT || 'log').toLowerCase();
  const from = cfg.MAIL_FROM || 'watchmans-diary@localhost';
  const msg = buildMessage({ from, to, subject, text });
  if (transport === 'log') {
    // Safe default: no mail leaves the server. The code is recoverable by an
    // operator reading the server log; the API response never reveals it.
    console.log(`[mail:log] to=${to} subject="${subject}"\n${text}`);
    return { delivered: false, transport };
  }
  if (transport === 'sendmail') { await sendViaSendmail(msg, to); return { delivered: true, transport }; }
  if (transport === 'smtp') { await sendViaSmtp(msg, to, cfg); return { delivered: true, transport }; }
  throw new Error(`Unknown MAIL_TRANSPORT: ${transport}`);
}

async function sendResetCode(cfg, email, code) {
  return sendMail(cfg, {
    to: email,
    subject: "The Watchman's Diary — password reset code",
    text: `Your password reset code is: ${code}\n\nIt expires in 30 minutes. If you did not request this, ignore this message — your password stays unchanged.`,
  });
}

module.exports = { sendMail, sendResetCode };
