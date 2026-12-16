'use strict';
/**
 * Job applications for offers found on LinkedIn Jobs (lib/linkedinjobs.js): Claude reads each
 * offer and writes a specific letter; this module keeps them in <data>/jobs/applications.json.
 * Channel "linkedin" (the default): the user applies on LinkedIn with their own session —
 * jobs/PENDIENTES.md lists the link and the letter. Channel "email": only when the offer's own
 * text publishes an application address (checked against the offer that was read); those are
 * sent with the CV attached a few per day, in working hours, never twice to the same company.
 * Without SMTP credentials nothing is lost: they wait in PENDIENTES.md to send by hand.
 */
const fs = require('fs');
const path = require('path');
const store = require('./store');
const planner = require('./planner');
const mailer = require('./mailer');
const lj = require('./linkedinjobs');

const FILE = 'jobs/applications.json';
const DEFAULTS = {
  cv: null, // path relative to the data folder, e.g. "jobs/CV - Ana Pérez.pdf"
  name: null, // sender name shown in the email
  daily_limit: 5,
  min_gap_minutes: 25,
  hours: ['08:00', '18:00'],
  days: [1, 2, 3, 4, 5],
  repeat_company_days: 90,
  // email_and_list (default): email the offers that publish an address, list the LinkedIn ones in
  // the weekly email; email_only: only offers that publish an application email.
  mode: 'email_and_list',
};

function ensureDir() { fs.mkdirSync(path.join(store.dataDir(), 'jobs'), { recursive: true }); }
function config() { return { ...DEFAULTS, ...store.readJson('jobs/config.json', {}) }; }
function saveConfig(patch) {
  ensureDir();
  const next = { ...config(), ...patch };
  if (next.cv && !fs.existsSync(path.resolve(store.dataDir(), next.cv))) throw new Error(`CV not found: ${next.cv} (path relative to the data folder).`);
  store.writeJson('jobs/config.json', next);
  return next;
}
function load() { return store.readJson(FILE, []); }
function save(list) { ensureDir(); store.writeJson(FILE, list); }

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b(s\.?a\.?s?|ltda|inc|llc|sas|s\.?a)\b|[^a-z0-9]/g, '');

function problems(a, list, cfg, now = new Date()) {
  const out = [];
  for (const k of ['company', 'role', 'subject', 'body']) if (!String(a[k] || '').trim()) out.push(`missing ${k}`);
  if (!lj.isLinkedInJobUrl(a.url)) out.push(`"url" must be the LinkedIn Jobs offer (https://www.linkedin.com/jobs/view/<id>/), got ${a.url || 'nothing'}`);
  const offer = a.job_id ? lj.cachedOffer(a.job_id) : null;
  if (a.job_id && !offer) out.push(`read the offer first (linkedin_jobs action "read", id ${a.job_id}): never apply from a search result`);
  if (offer && offer.closed) out.push('LinkedIn says this offer no longer accepts applications');
  if (offer && offer.mode_mismatch && !a.accept_mode) out.push(`the offer's text says "${offer.work_mode_in_text}" and the user wants ${offer.wanted_work_mode} (LinkedIn's filter is wrong here): skip it, or pass accept_mode: true if the user said yes`);
  if (a.channel === 'email') {
    if (!mailer.isEmail(a.to)) out.push(`"to" must be the application email published in the offer (got ${a.to || 'nothing'})`);
    else if (offer && !(offer.emails || []).includes(String(a.to).toLowerCase())) out.push(`${a.to} does not appear in the offer's text${(offer.emails || []).length ? ` (it publishes: ${offer.emails.join(', ')})` : ' (it publishes no email: use channel "linkedin")'} — never guess addresses`);
  } else if (a.channel !== 'linkedin') out.push(`channel must be "linkedin" or "email" (got ${a.channel})`);
  else if (cfg.mode === 'email_only') out.push('jobs mode is email_only: only offers that publish an application email are kept');
  const body = String(a.body || '');
  if (body.length < 350) out.push('the letter is too short: write 120-250 words for this company');
  if (body.length > 2600) out.push('the letter is too long: keep it under ~250 words');
  if (/\[[^\]]{2,40}\]|\{\{|<\s*(nombre|empresa|name|company)|XXX|lorem/i.test(body + a.subject)) out.push('it still has a placeholder ([…], {{…}}, XXX)');
  const since = now - cfg.repeat_company_days * 86400000;
  const dup = list.find((x) => x.status !== 'skipped' && x.status !== 'cancelled' && (
    (a.url && x.url && a.url === x.url) ||
    (a.job_id && (x.job_id || lj.jobIdOf(x.url)) === a.job_id) ||
    (a.to && x.to && a.to.toLowerCase() === x.to.toLowerCase() && new Date(x.created_at) > since) ||
    (norm(a.company) && norm(a.company) === norm(x.company) && new Date(x.created_at) > since)));
  if (dup) out.push(`already applied to ${dup.company} (${dup.id}, ${dup.status}, ${String(dup.created_at).slice(0, 10)})`);
  if (!cfg.cv) out.push('no CV configured: run jobs-config --cv <file> first');
  else if (!fs.existsSync(path.resolve(store.dataDir(), cfg.cv))) out.push(`CV not found: ${cfg.cv}`);
  return out;
}

/**
 * Add one application for a LinkedIn offer that was read (linkedin_jobs read). channel "linkedin"
 * (default: the user applies on LinkedIn with the letter ready) or "email" (to = the address the
 * offer publishes). Fields: company, role, url, to, subject, body, notes, match.
 */
function addApplication(a, { now = new Date() } = {}) {
  const cfg = config();
  const list = load();
  const channel = a.channel === 'portal' ? 'linkedin' : a.channel || (a.to ? 'email' : 'linkedin'); // "portal" = the old name
  const job_id = lj.jobIdOf(a.job_id || a.url);
  const app = { ...a, channel, job_id, url: job_id ? lj.jobUrl(job_id) : a.url };
  app.to = app.to ? String(app.to).trim() : undefined;
  const p = problems(app, list, cfg, now);
  if (p.length) throw new Error(`Application not added: ${p.join('; ')}.`);
  const item = {
    id: require('crypto').randomBytes(4).toString('hex'),
    company: app.company.trim(), role: app.role.trim(), channel: app.channel, url: app.url, job_id, to: app.channel === 'email' ? app.to : undefined,
    subject: app.subject.trim(), body: app.body.trim(), match: app.match, notes: app.notes, source: 'linkedin',
    status: app.channel === 'email' ? 'queued' : 'manual', created_at: now.toISOString(),
  };
  list.push(item);
  save(list);
  writePending();
  // Progressive setup: the email account is asked only now, the first time it is needed.
  if (item.channel === 'email' && !mailer.smtpConfig()) return { ...item, needs_smtp: 'This offer publishes an email: to send it automatically the user needs SMTP_USER / SMTP_PASSWORD (Gmail: an app password). Until then it waits in jobs/PENDIENTES.md.' };
  return item;
}

function inWindow(now, cfg) {
  const tz = planner.settings().timezone;
  const l = planner.localParts(now, tz);
  const mins = l.hh * 60 + l.mm;
  const [a, b] = cfg.hours.map((h) => { const [x, y] = h.split(':').map(Number); return x * 60 + y; });
  return { ok: cfg.days.includes(l.dow) && mins >= a && mins < b, today: `${l.y}-${l.m}-${l.d}`, tz };
}

/**
 * Send what is due: at most one email per call (the cloud runs every ~20 min, which spaces
 * them out), daily_limit per local day, only on working days and hours.
 */
async function sendDue({ now = new Date(), dry = false, force = false } = {}) {
  const cfg = config();
  const list = load();
  const queued = list.filter((x) => x.status === 'queued');
  if (!queued.length) return { sent: 0, queued: 0 };
  const smtp = mailer.smtpConfig();
  if (!smtp) { writePending(); return { sent: 0, queued: queued.length, no_smtp: true, hint: 'Add SMTP_USER and SMTP_PASSWORD (for Gmail an app password) to send them automatically; meanwhile jobs/PENDIENTES.md lists them.' }; }
  const w = inWindow(now, cfg);
  if (!w.ok && !force) return { sent: 0, queued: queued.length, waiting: `outside sending hours (${cfg.hours.join('-')}, days ${cfg.days.join(',')}, ${w.tz})` };
  const tz = w.tz;
  const sentToday = list.filter((x) => x.sent_at && inWindow(new Date(x.sent_at), cfg).today === w.today && x.status === 'sent');
  if (sentToday.length >= cfg.daily_limit) return { sent: 0, queued: queued.length, waiting: `daily limit reached (${cfg.daily_limit})` };
  const last = list.filter((x) => x.sent_at).map((x) => new Date(x.sent_at).getTime()).sort().pop();
  if (last && now - last < cfg.min_gap_minutes * 60000 && !force) return { sent: 0, queued: queued.length, waiting: `spacing emails (${cfg.min_gap_minutes} min)` };
  const item = queued.sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  const cv = path.resolve(store.dataDir(), cfg.cv);
  if (dry) return { sent: 0, would_send: { id: item.id, to: item.to, subject: item.subject, cv: path.basename(cv) }, tz };
  try {
    const r = await mailer.sendMail({ to: item.to, fromName: cfg.name, subject: item.subject, text: item.body, attachments: [{ path: cv }] }, smtp);
    Object.assign(item, { status: 'sent', sent_at: now.toISOString(), server: r.server });
    delete item.last_error;
  } catch (e) {
    item.attempts = (item.attempts || 0) + 1;
    item.last_error = e.message;
    if (e.smtp === 535 || e.smtp === 534 || /AUTH/.test(e.message)) {
      save(list);
      require('./system').addAlert(`Job applications NOT sent: the mail server rejected SMTP_USER / SMTP_PASSWORD (${e.message}). For Gmail use an app password.`, { level: 'action', key: 'smtp-auth' });
      return { sent: 0, queued: queued.length, error: e.message, auth_failed: true };
    }
    if ((e.smtp >= 550 && e.smtp < 560) || item.attempts >= 3) {
      item.status = 'failed';
      require('./system').addAlert(`Application to ${item.company} (${item.to}) failed: ${e.message}`, { level: 'info' });
    }
  }
  save(list);
  writePending();
  return { sent: item.status === 'sent' ? 1 : 0, id: item.id, company: item.company, to: item.to, status: item.status, error: item.last_error, queued: list.filter((x) => x.status === 'queued').length };
}

/** jobs/PENDIENTES.md: what the user still has to do by hand (portal offers, unsent emails). */
function writePending() {
  const list = load();
  const manual = list.filter((x) => x.status === 'manual');
  const unsent = mailer.smtpConfig() ? [] : list.filter((x) => x.status === 'queued');
  const lines = ['# Postulaciones pendientes / Pending applications', '', '_Generado por linkedin-autopilot. Marca una como hecha con `jobs-done <id>`._', ''];
  const block = (x) => [`## ${x.company} — ${x.role} (${x.id})`, ...(x.url ? [`Oferta: ${x.url}`] : []), ...(x.to ? [`Para: ${x.to}`] : []), `Asunto: ${x.subject}`, '', '```', x.body, '```', ''];
  const onLinkedIn = manual.filter((x) => lj.isLinkedInJobUrl(x.url));
  const older = manual.filter((x) => !lj.isLinkedInJobUrl(x.url)); // applications from before the LinkedIn-only search
  if (onLinkedIn.length) lines.push('### Postular en LinkedIn (abre la oferta con tu sesión, pulsa Solicitar / Easy Apply y pega la carta)', '', ...onLinkedIn.flatMap(block));
  if (older.length) lines.push('### Otras ofertas guardadas antes (aplica en su página)', '', ...older.flatMap(block));
  if (unsent.length) lines.push('### Enviar por correo (adjunta tu hoja de vida)', '', ...unsent.flatMap(block));
  if (!manual.length && !unsent.length) lines.push('Nada pendiente.');
  ensureDir();
  fs.writeFileSync(path.join(store.dataDir(), 'jobs', 'PENDIENTES.md'), lines.join('\n') + '\n');
}

function updateApplication(id, patch) {
  const list = load();
  const it = list.find((x) => x.id === id);
  if (!it) throw new Error(`No application ${id}.`);
  Object.assign(it, patch, { updated_at: new Date().toISOString() });
  save(list);
  writePending();
  return it;
}

function summary() {
  const list = load();
  const by = {};
  for (const x of list) by[x.status] = (by[x.status] || 0) + 1;
  let search = null;
  try { search = require('./profession').loadProfile().derived.jobs; } catch { /* no profile */ }
  return { total: list.length, by_status: by, config: config(), smtp: !!mailer.smtpConfig(), linkedin_search: search, pending_file: 'jobs/PENDIENTES.md', recent: list.slice(-15).map(({ body, ...x }) => x) };
}

module.exports = { config, saveConfig, addApplication, sendDue, updateApplication, summary, writePending, load };
