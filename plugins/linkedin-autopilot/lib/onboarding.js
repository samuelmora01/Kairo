'use strict';
/**
 * Progressive setup: work out where the user is and offer only the next step. Nothing is
 * required up front — posts can be written, scored and exported to paste by hand without any
 * LinkedIn app or token; connecting is only for automatic publishing; SMTP only when an offer
 * publishes an email; image-AI keys never at the start.
 */
const fs = require('fs');
const path = require('path');
const store = require('./store');

const DEFAULTS = { approval: 'autopilot in the cloud, review on this computer (a choice in profile.md is kept)', posts_per_week: 2, voice: 'auto', weekly_email: 'on when SMTP is set (informative only)', jobs_mode: 'email_and_list' };

function slug(s) {
  return String(s || 'post').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'post';
}

/** Where the user is, what is done, and the single next step. */
function nextStep() {
  const prof = require('./profession').loadProfile();
  const tok = store.tokenStatus();
  const s = require('./planner').settings();
  const hist = store.loadHistory();
  const queue = store.loadQueue();
  const exportsList = store.readJson('exports.json', []);
  const jobs = require('./jobs').config();
  let schedulerOn = false;
  try { schedulerOn = require('./system').schedulerInstalled(); } catch { /* no crontab */ }
  const cloud = !!s.cloud_repo || !!process.env.GITHUB_ACTIONS;
  const state = {
    profile: prof.exists && !!prof.fields.role && prof.fields.role !== '-',
    first_post: hist.length > 0 || queue.length > 0 || exportsList.length > 0,
    connected: tok.ok,
    token_days_left: tok.days_left,
    token_expired: !tok.ok && /EXPIRED/.test(tok.message || ''),
    auto_publishing: schedulerOn || cloud,
    cloud,
    voice: require('./voice').mode(),
    wants_job: prof.derived.goal === 'job',
    cv: !!jobs.cv,
  };
  const steps = [
    { id: 'profile', done: state.profile, title: 'Your professional profile', how: 'Upload your CV or your LinkedIn profile as PDF (LinkedIn → your profile → More → Save to PDF): linkedin_profile action "from_file" deduces profession, level, city and job keywords and asks only what is missing. Or the 1-minute form (linkedin_setup).', minutes: 1 },
    { id: 'first_post', done: state.first_post, title: 'Your first post, no connection needed', how: 'Give an idea → a post for your trade, scored, with its picture; linkedin_export_post saves the text and the image/carousel in a folder to paste into LinkedIn yourself.', minutes: 2 },
    { id: 'renew', done: !(state.token_expired || (state.connected && state.token_days_left !== undefined && state.token_days_left <= 7)), title: 'Renew LinkedIn access (1 step)', how: 'linkedin_setup with renew: true opens a one-step page: paste a new token; with the cloud set up it also updates the GitHub secret. Queued posts wait, none is lost.', minutes: 1 },
    { id: 'connect', done: state.connected || state.token_expired, optional: true, title: 'Connect LinkedIn to publish automatically', how: 'linkedin_setup: free LinkedIn app + token (3 minutes). Only needed for automatic publishing; until then you paste posts yourself.', minutes: 3 },
    { id: 'auto_publishing', done: !state.connected || state.auto_publishing, optional: true, title: 'Publish on its own', how: 'Cloud (no computer needed): /linkedin-autopilot:cloud. Or on this computer: linkedin_install_scheduler.', minutes: 5 },
    { id: 'jobs', done: !state.wants_job || state.cv, optional: true, title: 'Job search on LinkedIn', how: '/linkedin-autopilot:jobs: your CV and the search from your profile.', minutes: 2 },
  ];
  const next = steps.find((x) => !x.done && !x.optional) || steps.find((x) => !x.done) || null;
  return {
    state,
    next: next ? { id: next.id, title: next.title, how: next.how, minutes: next.minutes, optional: !!next.optional } : null,
    later: steps.filter((x) => !x.done && x !== next).map((x) => ({ id: x.id, title: x.title, optional: !!x.optional })),
    done: steps.filter((x) => x.done).map((x) => x.id),
    defaults: { ...DEFAULTS, timezone: s.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone, slots: 'automatic (learned from your results)' },
  };
}

/**
 * Offline mode: save a post ready to paste into LinkedIn by hand — text file plus copies of its
 * image(s) or carousel PDF — in <data>/ready/<date>-<slug>/. No token needed.
 */
function exportPost({ text, images = [], document, title, format } = {}) {
  if (!text || !String(text).trim()) throw new Error('text is required.');
  const lint = require('./text').lintPost(text, { format: format || (document ? 'carousel' : images.length ? 'image' : 'text') });
  const dir = path.join(store.dataDir(), 'ready', `${new Date().toISOString().slice(0, 10)}-${slug(title || String(text).split('\n')[0])}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'post.txt'), String(text).trim() + '\n');
  const files = [path.join(dir, 'post.txt')];
  const resolve = (p) => (path.isAbsolute(p) ? p : path.join(store.dataDir(), p));
  [].concat(images || []).forEach((img, i) => {
    const src = resolve(img);
    if (!fs.existsSync(src)) throw new Error(`Image not found: ${img}`);
    const dst = path.join(dir, `imagen-${i + 1}${path.extname(src) || '.png'}`);
    fs.copyFileSync(src, dst);
    files.push(dst);
  });
  if (document) {
    const src = resolve(document);
    if (!fs.existsSync(src)) throw new Error(`Document not found: ${document}`);
    const dst = path.join(dir, `carrusel${path.extname(src) || '.pdf'}`);
    fs.copyFileSync(src, dst);
    files.push(dst);
  }
  const how = [
    'LinkedIn → Start a post / Comenzar una publicación.',
    'Paste the text of post.txt.',
    document ? 'Carousel: "+" → Add a document / Añadir un documento → carrusel.pdf, give it a title.' : images.length ? 'Picture: the photo icon → imagen-1.png (add the alt text).' : null,
    'Post at the time suggested by linkedin_suggest_slots, and reply to comments in the first hour.',
    'After publishing, give Claude the post URL (linkedin_add_past_post) so it learns from it.',
  ].filter(Boolean);
  const list = store.readJson('exports.json', []);
  list.push({ at: new Date().toISOString(), dir, hook: String(text).split('\n')[0].slice(0, 140), score: lint.score });
  store.writeJson('exports.json', list.slice(-100));
  return { folder: dir, files, score: lint.score, warnings: lint.warnings, how_to_post: how };
}

/** doctor + repairs of what can be repaired safely. */
async function doctorFix() {
  const system = require('./system');
  const fixed = [];
  const fail = [];
  const tryFix = (name, fn) => { try { const r = fn(); if (r) fixed.push(typeof r === 'string' ? r : name); } catch (e) { fail.push(`${name}: ${e.message}`); } };
  for (const d of ['jobs', 'designs', 'media', 'ready']) tryFix(`folder ${d}`, () => { const p = path.join(store.dataDir(), d); if (fs.existsSync(p)) return null; fs.mkdirSync(p, { recursive: true }); return `created ${d}/`; });
  tryFix('timezone', () => {
    const s = store.readJson('settings.json', {});
    if (s.timezone) return null;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    require('./planner').saveSettings({ timezone: tz });
    return `timezone set to ${tz} (detected)`;
  });
  tryFix('profile', () => {
    const f = store.file('profile.md');
    if (!fs.existsSync(f)) return null;
    const md = fs.readFileSync(f, 'utf8');
    if (/^##\s+(Derivado|Derived)\b/m.test(md)) return null;
    require('./profession').saveProfile({});
    return 'profile.md completed with what is derived from your trade (your text kept)';
  });
  tryFix('voice', () => {
    if (fs.existsSync(store.file('voice-samples.md')) || !store.loadHistory().some((h) => h.text)) return null;
    const r = require('./voice').refresh();
    return r.samples ? `voice-samples.md rebuilt from ${r.samples} posts` : null;
  });
  tryFix('failed posts', () => {
    const q = store.loadQueue();
    const retry = q.filter((x) => x.status === 'failed' && /timeout|ECONN|fetch failed|\b5\d\d\b|not rendered|could not draw/i.test(x.last_error || ''));
    for (const x of retry) store.updateQueueItem(x.id, { status: 'scheduled', attempts: 0, note: `Retried by doctor (was: ${x.last_error})`, ...(x.render ? { render: { ...x.render, done: false, last_error: null } } : {}) });
    return retry.length ? `${retry.length} failed post(s) back in the queue (temporary errors)` : null;
  });
  tryFix('jobs list', () => { if (!fs.existsSync(path.join(store.dataDir(), 'jobs', 'applications.json'))) return null; require('./jobs').writePending(); return 'jobs/PENDIENTES.md regenerated'; });
  const tok = store.tokenStatus();
  if (tok.ok && !process.env.GITHUB_ACTIONS && !require('./planner').settings().cloud_repo) {
    tryFix('scheduler', () => { if (system.schedulerInstalled()) return null; system.installScheduler(); return 'automatic publishing installed on this computer'; });
  }
  const report = await system.doctor();
  const manual = report.checks.filter((c) => !c.ok).map((c) => ({ check: c.check, what_to_do: c.detail }));
  if (!tok.ok && tok.source !== undefined) manual.push({ check: 'LinkedIn access', what_to_do: 'Renew in 1 step: linkedin_setup with renew: true (or `linkedin-autopilot renew`). Queued posts wait; none is lost.' });
  return { fixed, could_not_fix: fail, still_needs_you: manual, healthy: report.healthy, checks: report.checks };
}

module.exports = { nextStep, exportPost, doctorFix, DEFAULTS };
