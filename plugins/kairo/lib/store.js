'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const store_env = (k) => (process.env[k] || '').trim();

// One fixed folder, so the MCP server (inside Claude Code) and the CLI
// (run from cron) always see the same token, queue and metrics.
// KAIRO_HOME wins; LINKEDIN_AUTOPILOT_HOME and ~/.linkedin-autopilot (the name before Kairo) keep working.
function dataDir() {
  const home = os.homedir();
  const legacy = path.join(home, '.linkedin-autopilot');
  const fresh = path.join(home, '.kairo');
  const dir = store_env('KAIRO_HOME') || store_env('LINKEDIN_AUTOPILOT_HOME') || (!fs.existsSync(fresh) && fs.existsSync(legacy) ? legacy : fresh);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function file(name) {
  return path.join(dataDir(), name);
}

function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file(name), 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(name, value, secret = false) {
  const target = file(name);
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: secret ? 0o600 : 0o644 });
  fs.renameSync(tmp, target);
}

// A plugin option that was never set can arrive as an empty string or as the
// unresolved "${user_config.x}" text: treat both as "not set".
function envValue(name) {
  const v = (process.env[name] || '').trim();
  if (!v || v.includes('${')) return '';
  return v;
}

// ---- credentials -------------------------------------------------------
function loadCredentials() {
  const saved = readJson('credentials.json', null);
  const envToken = envValue('LINKEDIN_ACCESS_TOKEN');
  if (envToken) {
    return { access_token: envToken, source: 'env', expires_at: envValue('LINKEDIN_TOKEN_EXPIRES_AT') || (saved && saved.access_token === envToken ? saved.expires_at : null), person_urn: saved && saved.access_token === envToken ? saved.person_urn : null };
  }
  if (saved && saved.access_token) return { ...saved, source: 'file' };
  return null;
}

function saveCredentials(creds) {
  writeJson('credentials.json', creds, true);
}

function tokenStatus(creds = loadCredentials()) {
  if (!creds) return { ok: false, message: 'Not connected (optional): posts can be written and exported to paste by hand. To publish automatically run /kairo:start.' };
  const tok = String(creds.access_token || '');
  if (tok.length < 30 || /^[A-Z_]+$/.test(tok) || /\s/.test(tok)) return { ok: false, source: creds.source, placeholder: true, message: 'The LinkedIn token is not a real token (placeholder or incomplete). Paste the whole access token from LinkedIn\'s token generator (in cloud mode: the LINKEDIN_ACCESS_TOKEN secret).' };
  if (!creds.expires_at) return { ok: true, source: creds.source, message: 'Token present (expiry unknown).' };
  const ms = new Date(creds.expires_at).getTime() - Date.now();
  const days = Math.floor(ms / 86400000);
  if (ms <= 0) return { ok: false, source: creds.source, days_left: 0, message: 'The LinkedIn token EXPIRED. Renew it in 1 step: /kairo:start or `kairo renew` (queued posts wait, none is lost).' };
  return { ok: true, source: creds.source, days_left: days, expires_at: creds.expires_at, message: days <= 7 ? `Token expires in ${days} days: renew it in 1 step with /kairo:start or \`kairo renew\`.` : `Token valid for ${days} more days.` };
}

// ---- queue (LinkedIn's API cannot schedule member posts, so we do) -----
function loadQueue() {
  return readJson('queue.json', []);
}

function saveQueue(q) {
  writeJson('queue.json', q);
}

function addToQueue(item) {
  const when = new Date(item.publish_at);
  if (Number.isNaN(when.getTime())) throw new Error(`Invalid publish_at date: ${item.publish_at}. Use ISO 8601, e.g. 2026-12-16T08:30:00+01:00`);
  const q = loadQueue();
  const entry = { id: crypto.randomUUID().slice(0, 8), status: 'scheduled', created_at: new Date().toISOString(), ...item, publish_at: when.toISOString() };
  q.push(entry);
  q.sort((a, b) => a.publish_at.localeCompare(b.publish_at));
  saveQueue(q);
  return entry;
}

function updateQueueItem(id, patch) {
  const q = loadQueue();
  const item = q.find((x) => x.id === id);
  if (!item) throw new Error(`No queued post with id ${id}.`);
  Object.assign(item, patch);
  saveQueue(q);
  return item;
}

function removeFromQueue(id) {
  const q = loadQueue();
  const next = q.filter((x) => x.id !== id);
  if (next.length === q.length) throw new Error(`No queued post with id ${id}.`);
  saveQueue(next);
}

// ---- history & metrics (the learning loop) ------------------------------
function loadHistory() {
  return readJson('history.json', []);
}

function recordPublished(entry) {
  const h = loadHistory();
  h.push({ published_at: new Date().toISOString(), metrics: [], ...entry });
  writeJson('history.json', h);
  // Voice "auto": every published post teaches the plugin how the user writes.
  try { require('./voice').refresh(); } catch { /* never block publishing */ }
}

function logMetrics(postRef, metrics) {
  const h = loadHistory();
  const item = h.find((x) => x.post_urn === postRef || (x.post_urn && x.post_urn.endsWith(postRef)) || x.local_id === postRef);
  if (!item) throw new Error(`Post ${postRef} is not in the history. Use linkedin_history to see the ids.`);
  item.metrics.push({ at: new Date().toISOString(), ...metrics });
  writeJson('history.json', h);
  return item;
}

// ---- lessons (what the user taught the plugin works or fails) -----------
const LESSON_KINDS = ['works', 'avoid', 'style', 'audience', 'fact'];

function loadLessons() {
  return readJson('lessons.json', []);
}

function addLesson({ kind, text, evidence, source }) {
  if (!LESSON_KINDS.includes(kind)) throw new Error(`kind must be one of: ${LESSON_KINDS.join(', ')}`);
  if (!text || !String(text).trim()) throw new Error('text is required');
  const lessons = loadLessons();
  const norm = (x) => String(x).toLowerCase().replace(/\s+/g, ' ').trim();
  const same = lessons.find((l) => l.kind === kind && norm(l.text) === norm(text));
  if (same) {
    if (evidence) same.evidence = [same.evidence, evidence].filter(Boolean).join(' | ');
    same.updated_at = new Date().toISOString();
    writeJson('lessons.json', lessons);
    return { ...same, duplicate: true };
  }
  const entry = { id: crypto.randomUUID().slice(0, 6), kind, text: String(text).trim(), ...(evidence ? { evidence } : {}), ...(source ? { source } : {}), created_at: new Date().toISOString() };
  lessons.push(entry);
  writeJson('lessons.json', lessons);
  return entry;
}

function removeLesson(id) {
  const lessons = loadLessons();
  const next = lessons.filter((l) => l.id !== id);
  if (next.length === lessons.length) throw new Error(`No lesson with id ${id}.`);
  writeJson('lessons.json', next);
}

/** A past post the user shares by hand (pasted text, screenshots, another chat). */
function addPastPost({ text, published_at, url, format = 'text', tags = [], metrics, notes, time_unknown }) {
  if (!text || text.trim().length < 20) throw new Error('text is required (the full post).');
  const h = loadHistory();
  const norm = (x) => String(x).replace(/\s+/g, ' ').trim();
  if (h.some((x) => x.text && norm(x.text) === norm(text))) throw new Error('This post is already in the history.');
  const when = published_at ? new Date(published_at) : null;
  if (when && Number.isNaN(when.getTime())) throw new Error(`Invalid published_at: ${published_at}`);
  const m = metrics && Object.keys(metrics).length ? [{ at: new Date().toISOString(), ...metrics }] : [];
  const entry = { imported: true, local_id: 'past-' + crypto.randomUUID().slice(0, 6), published_at: when ? when.toISOString() : null, url: url || null, text: text.trim(), format, tags, hook: text.split('\n').find((l) => l.trim()), metrics: m, ...(notes ? { notes } : {}), ...(time_unknown || (published_at && !/T\d/.test(published_at)) ? { time_unknown: true } : {}) };
  h.push(entry);
  writeJson('history.json', h);
  return entry;
}

module.exports = {
  LESSON_KINDS, loadLessons, addLesson, removeLesson, addPastPost,
  dataDir, file, readJson, writeJson, envValue,
  loadCredentials, saveCredentials, tokenStatus,
  loadQueue, saveQueue, addToQueue, updateQueueItem, removeFromQueue,
  loadHistory, recordPublished, logMetrics,
};
