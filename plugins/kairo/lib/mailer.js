'use strict';
/**
 * Minimal SMTP client (no dependencies): implicit TLS (465) or STARTTLS (587), AUTH PLAIN,
 * a plain-text UTF-8 body and file attachments. Credentials: SMTP_USER / SMTP_PASSWORD
 * (for Gmail an "app password", https://myaccount.google.com/apppasswords).
 * SMTP_HOST / SMTP_PORT / SMTP_SECURE override the server guessed from the address.
 */
const net = require('net');
const tls = require('tls');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KNOWN = {
  'gmail.com': ['smtp.gmail.com', 465], 'googlemail.com': ['smtp.gmail.com', 465],
  'outlook.com': ['smtp-mail.outlook.com', 587], 'hotmail.com': ['smtp-mail.outlook.com', 587], 'live.com': ['smtp-mail.outlook.com', 587],
  'yahoo.com': ['smtp.mail.yahoo.com', 465], 'icloud.com': ['smtp.mail.me.com', 587], 'zoho.com': ['smtp.zoho.com', 465],
};

const clean = (v) => String(v || '').trim().replace(/^["']|["']$/g, '');

function smtpConfig(env = process.env) {
  const user = clean(env.SMTP_USER);
  const pass = clean(env.SMTP_PASSWORD).replace(/\s+/g, ''); // Google shows app passwords as "abcd efgh …"
  if (!user || !pass) return null;
  if (pass === 'SMTP_PASSWORD' || pass.length < 8) return null; // placeholder
  const domain = user.split('@')[1] || '';
  const [h, p] = KNOWN[domain.toLowerCase()] || [`smtp.${domain}`, 465];
  const port = Number(env.SMTP_PORT) || (env.SMTP_HOST ? 465 : p);
  const secure = env.SMTP_SECURE ? !/^(0|false|no)$/i.test(env.SMTP_SECURE) : port === 465;
  return { user, pass, host: clean(env.SMTP_HOST) || h, port, secure, starttls: !secure && env.SMTP_STARTTLS !== '0' };
}

const isEmail = (s) => /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/i.test(String(s || '').trim());

function encWord(s) {
  return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;
}
function addr(name, email) { return name ? `${encWord(String(name).replace(/["\r\n]/g, ''))} <${email}>` : `<${email}>`; }
function b64lines(buf) { return buf.toString('base64').replace(/.{1,76}/g, '$&\r\n'); }

/** Build the RFC 5322 message. attachments: [{ path, filename?, type? }] */
function buildMessage({ from, fromName, to, subject, text, replyTo, attachments = [] }) {
  const boundary = `=_lap_${crypto.randomBytes(12).toString('hex')}`;
  const domain = from.split('@')[1] || 'localhost';
  const head = [
    `From: ${addr(fromName, from)}`,
    `To: <${to}>`,
    ...(replyTo ? [`Reply-To: <${replyTo}>`] : []),
    `Subject: ${encWord(subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomBytes(16).toString('hex')}@${domain}>`,
    'MIME-Version: 1.0',
  ];
  const body = Buffer.from(String(text).replace(/\r?\n/g, '\r\n'), 'utf8');
  if (!attachments.length) {
    return [...head, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64lines(body)].join('\r\n');
  }
  const parts = [`--${boundary}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64lines(body)];
  for (const a of attachments) {
    const name = a.filename || path.basename(a.path);
    const type = a.type || (/\.pdf$/i.test(name) ? 'application/pdf' : /\.docx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/octet-stream');
    const fn = /^[\x20-\x7e]*$/.test(name) ? `"${name.replace(/"/g, '')}"` : `"${encWord(name)}"; filename*=UTF-8''${encodeURIComponent(name)}`;
    parts.push(`--${boundary}`, `Content-Type: ${type}; name=${fn.split(';')[0]}`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename=${fn}`, '', b64lines(fs.readFileSync(a.path)));
  }
  parts.push(`--${boundary}--`, '');
  return [...head, `Content-Type: multipart/mixed; boundary="${boundary}"`, '', ...parts].join('\r\n');
}

/** Talk SMTP: resolves with the server's final answer to DATA. */
function sendMail(msg, cfg = smtpConfig()) {
  if (!cfg) { const e = new Error('No SMTP credentials (SMTP_USER / SMTP_PASSWORD).'); e.code = 'NO_SMTP'; return Promise.reject(e); }
  if (!isEmail(msg.to)) return Promise.reject(new Error(`Bad recipient: ${msg.to}`));
  const data = buildMessage({ from: cfg.user, ...msg });
  return new Promise((resolve, reject) => {
    let sock;
    let buf = '';
    let waiter = null;
    const timeout = Number(process.env.SMTP_TIMEOUT_MS) || 30000;
    const fail = (e) => { try { sock && sock.destroy(); } catch { /* closed */ } reject(e); };
    const onData = (d) => {
      buf += d.toString('utf8');
      if (!waiter) return; // keep it until someone reads
      const lines = buf.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3} /.test(lines[i])) {
          const reply = lines.slice(0, i + 1).join('\n');
          buf = lines.slice(i + 1).join('\r\n');
          const w = waiter; waiter = null;
          if (w) w(reply);
          return;
        }
      }
    };
    const read = () => new Promise((res) => { waiter = res; if (buf) onData(''); });
    const cmd = async (line, expect) => {
      if (line !== null) sock.write(`${line}\r\n`);
      const r = await read();
      if (!String(expect).split('|').includes(r.slice(0, 3))) {
        const shown = /^AUTH/.test(line || '') ? 'AUTH' : (line || 'connect');
        const e = new Error(`SMTP ${shown} → ${r.split('\n').pop()}`);
        e.smtp = Number(r.slice(0, 3));
        throw e;
      }
      return r;
    };
    const attach = (s) => { sock = s; sock.setTimeout(timeout, () => fail(new Error('SMTP timeout'))); sock.on('data', onData); sock.on('error', fail); };
    const opts = { host: cfg.host, port: cfg.port, servername: cfg.host };
    const run = async () => {
      try {
        await cmd(null, '220');
        const ehlo = await cmd(`EHLO ${process.env.SMTP_EHLO || 'localhost'}`, '250');
        if (!cfg.secure && cfg.starttls && /STARTTLS/i.test(ehlo)) {
          await cmd('STARTTLS', '220');
          sock.removeListener('data', onData);
          const plain = sock;
          await new Promise((res, rej) => { const t = tls.connect({ socket: plain, servername: cfg.host }, res); t.on('error', rej); attach(t); });
          await cmd(`EHLO ${process.env.SMTP_EHLO || 'localhost'}`, '250');
        }
        await cmd(`AUTH PLAIN ${Buffer.from(`\0${cfg.user}\0${cfg.pass}`).toString('base64')}`, '235');
        await cmd(`MAIL FROM:<${cfg.user}>`, '250');
        await cmd(`RCPT TO:<${msg.to.trim()}>`, '250|251');
        await cmd('DATA', '354');
        const out = await cmd(`${data.replace(/\r\n\./g, '\r\n..')}\r\n.`, '250');
        sock.write('QUIT\r\n');
        sock.end();
        resolve({ ok: true, to: msg.to, server: out.split('\n').pop() });
      } catch (e) { fail(e); }
    };
    const s = cfg.secure ? tls.connect(opts, run) : net.connect(opts, run);
    attach(s);
  });
}

module.exports = { smtpConfig, sendMail, buildMessage, isEmail };
