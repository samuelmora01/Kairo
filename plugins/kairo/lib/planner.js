'use strict';

// Timezone-aware slot planning, posting cadence rules and duplicate detection.

const store = require('./store');

const DEFAULTS = {
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  slots: ['08:00', '12:15', '17:30'],
  // 0=Sun … 6=Sat, best first
  days: [2, 3, 4, 1, 5],
  min_gap_hours: 18,
  max_late_hours: 3,
  duplicate_threshold: 0.6,
  posts_per_week: 3,
  // MM-DD dates nobody reads LinkedIn on (holidays): never suggested.
  skip_dates: ['12-24', '12-25', '12-31', '01-01'],
  // Comments by the author on their own post (first_comment, follow_up_comment). Off: the
  // author only comments to reply to people.
  self_comments: false,
};

function settings() {
  return { ...DEFAULTS, ...store.readJson('settings.json', {}) };
}

function saveSettings(patch) {
  const next = { ...settings(), ...patch };
  if (next.timezone) tzOffsetMinutes(new Date(), next.timezone); // throws on bad tz
  if (!Array.isArray(next.slots) || next.slots.some((s) => !/^\d{2}:\d{2}$/.test(s))) throw new Error('slots must look like ["08:00","12:15"]');
  store.writeJson('settings.json', next);
  return next;
}

// ---- timezones without dependencies -----------------------------------
function tzOffsetMinutes(date, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(date).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
  return Math.round((asUtc - date.getTime()) / 60000);
}

function zonedToUtc(y, m, d, hh, mm, timeZone) {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - tzOffsetMinutes(new Date(guess), timeZone) * 60000;
  t = guess - tzOffsetMinutes(new Date(t), timeZone) * 60000; // DST edge
  return new Date(t);
}

function localParts(date, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour % 24, mm: +p.minute, dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}

function isoWithOffset(date, timeZone) {
  const off = tzOffsetMinutes(date, timeZone);
  const local = new Date(date.getTime() + off * 60000);
  const sign = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return local.toISOString().slice(0, 19) + `${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

// ---- cadence ------------------------------------------------------------
function busyTimes(excludeId) {
  const q = store.loadQueue().filter((x) => x.id !== excludeId && (x.status === 'scheduled' || x.status === 'publishing')).map((x) => new Date(x.publish_at));
  const h = store.loadHistory().filter((x) => !x.imported).map((x) => new Date(x.published_at));
  return [...q, ...h];
}

function gapConflict(when, excludeId) {
  const gap = settings().min_gap_hours * 3600000;
  const hit = busyTimes(excludeId).find((t) => Math.abs(t - when) < gap);
  return hit ? `Another post is at ${hit.toISOString()} — less than ${settings().min_gap_hours} h apart. Back-to-back posts steal reach from each other.` : null;
}

/** Best upcoming free slots, using your own results once there is enough data. */
function suggestSlots(count = 4, { from = new Date(), horizonDays = 21 } = {}) {
  const s = settings();
  const perf = learnedWeights();
  const cands = [];
  for (let i = 0; i <= horizonDays; i++) {
    const day = localParts(new Date(from.getTime() + i * 86400000), s.timezone);
    if (!s.days.includes(day.dow)) continue;
    const mmdd = `${String(day.m).padStart(2, '0')}-${String(day.d).padStart(2, '0')}`;
    if ((s.skip_dates || []).includes(mmdd)) continue;
    for (const slot of s.slots) {
      const [hh, mm] = slot.split(':').map(Number);
      const when = zonedToUtc(day.y, day.m, day.d, hh, mm, s.timezone);
      if (when <= new Date(from.getTime() + 15 * 60000)) continue;
      const dayRank = s.days.indexOf(day.dow);
      const slotRank = s.slots.indexOf(slot);
      let score = 100 - dayRank * 6 - slotRank * 4 - i * 0.8;
      score += (perf.day[day.dow] || 0) + (perf.hour[hh] || 0);
      cands.push({ when, score, week: Math.floor(i / 7) });
    }
  }
  // Fill the nearest weeks first (best slots inside each week), so a strong
  // weekday never pushes the next posts weeks away.
  cands.sort((a, b) => a.week - b.week || b.score - a.score);
  const gap = s.min_gap_hours * 3600000;
  const taken = busyTimes();
  const perWeek = Math.max(1, Number(s.posts_per_week) || 3);
  const inWeek = (w) => [...taken.filter((t) => Math.floor((t - from.getTime()) / 604800000) === w), ...picked.filter((p) => p.week === w)].length;
  const picked = [];
  for (const c of cands) {
    if (picked.length >= count) break;
    if (inWeek(c.week) >= perWeek) continue;
    if ([...taken, ...picked.map((p) => p.when)].some((t) => Math.abs(t - c.when) < gap)) continue;
    picked.push(c);
  }
  return picked.sort((a, b) => a.when - b.when).map((p) => ({ publish_at: isoWithOffset(p.when, s.timezone), local: new Intl.DateTimeFormat('es', { timeZone: s.timezone, weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(p.when), timezone: s.timezone }));
}

// Bonus points for weekdays/hours that beat your median (needs ≥3 posts each).
function learnedWeights() {
  const rows = store.loadHistory().filter((h) => h.metrics && h.metrics.length && h.published_at);
  const out = { day: {}, hour: {} };
  if (rows.length < 8) return out;
  const tz = settings().timezone;
  const imp = (h) => h.metrics[h.metrics.length - 1].impressions || 0;
  const all = rows.map(imp).sort((a, b) => a - b);
  const med = all[Math.floor(all.length / 2)] || 1;
  const bucketOf = (list, key) => {
    const g = {};
    for (const h of list) (g[key(h)] = g[key(h)] || []).push(imp(h));
    const res = {};
    for (const [k, v] of Object.entries(g)) if (v.length >= 3) { v.sort((a, b) => a - b); res[k] = Math.max(-15, Math.min(15, ((v[Math.floor(v.length / 2)] / med) - 1) * 20)); }
    return res;
  };
  out.day = bucketOf(rows, (h) => localParts(new Date(h.published_at), tz).dow);
  const timed = rows.filter((h) => !h.time_unknown);
  out.hour = timed.length >= 8 ? bucketOf(timed, (h) => localParts(new Date(h.published_at), tz).hh) : {};
  return out;
}

// ---- duplicates ---------------------------------------------------------
function shingles(text) {
  const w = String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const s = new Set();
  for (let i = 0; i + 2 < w.length; i++) s.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
  if (!s.size && w.length) s.add(w.join(' '));
  return s;
}

function similarity(a, b) {
  const A = shingles(a);
  const B = shingles(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / Math.min(A.size, B.size);
}

function findDuplicate(text, excludeId) {
  const th = settings().duplicate_threshold;
  const pool = [
    ...store.loadHistory().map((h) => ({ where: h.imported ? 'old post' : 'published', text: h.text, ref: h.url || h.post_urn })),
    ...store.loadQueue().filter((x) => x.id !== excludeId && x.status !== 'published').map((x) => ({ where: 'queue', text: x.text, ref: x.id })),
  ];
  let best = null;
  for (const p of pool) {
    const sc = similarity(text, p.text || '');
    if (sc >= th && (!best || sc > best.score)) best = { score: Math.round(sc * 100) / 100, where: p.where, ref: p.ref, preview: String(p.text).slice(0, 90) };
  }
  return best;
}

module.exports = { settings, saveSettings, suggestSlots, gapConflict, findDuplicate, similarity, tzOffsetMinutes, zonedToUtc, isoWithOffset, localParts };
