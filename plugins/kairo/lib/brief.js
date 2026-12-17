'use strict';
/**
 * One compact text with everything the weekly writer needs — profile, settings, lessons, what the
 * numbers say, topics already used, queued posts, a few voice samples and the next free slots —
 * so a scheduled run reads ~4k tokens instead of the whole history, voice file and lessons JSON.
 */
const fs = require('fs');
const store = require('./store');
const planner = require('./planner');

const read = (f) => { try { return fs.readFileSync(store.file(f), 'utf8'); } catch { return ''; } };
const one = (s, n) => { s = String(s || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

function voiceSamples(max = 3, maxChars = 900) {
  const parts = read('voice-samples.md').split(/\n(?=## )/).filter((p) => p.startsWith('## '));
  return parts.slice(0, max).map((p) => (p.length > maxChars ? p.slice(0, maxChars) + '…' : p).trim());
}

function buildBrief({ now = new Date(), slots } = {}) {
  const s = planner.settings();
  const out = [];
  const section = (t, body) => { if (body && String(body).trim()) out.push(`## ${t}\n${String(body).trim()}\n`); };

  section('Profile (profile.md)', read('profile.md'));
  section('Settings', `timezone ${s.timezone} · slots ${(s.slots || []).join(', ')} · days (best first) ${(s.days || []).join(',')} · ${s.posts_per_week || 2} posts/week · min gap ${s.min_gap_hours} h · self_comments ${s.self_comments === true}`);

  const lessons = store.loadLessons();
  section(`Lessons — obey them (${lessons.length})`, lessons.map((l) => `- [${l.kind}] ${one(l.text, 260)} (id ${l.id})`).join('\n'));

  let ins = null;
  try { ins = require('./insights').buildInsights(); } catch { /* none yet */ }
  if (ins && ins.rows) {
    const md = ins.markdown;
    const pick = (h) => { const m = md.match(new RegExp(`## ${h}\\n([\\s\\S]*?)(?=\\n## |$)`)); return m ? m[1].trim() : ''; };
    const keys = ins.lang === 'es' ? ['Qué hacer ahora', 'Días', 'Horas'] : ['What to do now', 'Days', 'Hours'];
    section('What the numbers say (INSIGHTS.md)', [
      `Best topics: ${(ins.best_topics || []).join(', ') || '—'} · Weak topics: ${(ins.weak_topics || []).join(', ') || '—'}`,
      pick(keys[0]), pick(keys[1]), pick(keys[2]),
    ].filter(Boolean).join('\n\n'));
  } else section('What the numbers say', 'No numbers yet: follow the playbook and the lessons.');

  const since = now.getTime() - 90 * 86400000;
  const recent = store.loadHistory().filter((h) => h.published_at && new Date(h.published_at).getTime() >= since)
    .sort((a, b) => b.published_at.localeCompare(a.published_at))
    .map((h) => { const m = (h.metrics || []).at(-1); return `- ${h.published_at.slice(0, 10)} ${one(h.hook || h.text, 90)}${(h.tags || []).length ? ` [${h.tags.join(', ')}]` : ''}${m && m.impressions != null ? ` — ${m.impressions} impr.` : ''}`; });
  section('Published in the last 90 days (do not repeat these topics)', recent.join('\n') || '—');

  const q = store.loadQueue().filter((x) => x.status === 'scheduled');
  section('Already queued', q.map((x) => `- ${x.publish_at} ${one(x.text, 90)}${(x.tags || []).length ? ` [${x.tags.join(', ')}]` : ''}`).join('\n') || '—');

  // Ideas the user dropped (optional, never asked for): data/inbox/ideas/*.
  try {
    const dir = require('path').join(store.dataDir(), 'inbox', 'ideas');
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => !/^(README\.md|done|\.)/.test(f)) : [];
    if (files.length) section('Ideas from the user (inbox/ideas — use them, then move them to inbox/ideas/done/)', files.map((f) => {
      const p = require('path').join(dir, f);
      return /\.(txt|md)$/i.test(f) ? `- ${f}: ${one(fs.readFileSync(p, 'utf8'), 300)}` : `- ${f} (photo: use it in a "photo" style design)`;
    }).join('\n'));
  } catch { /* no inbox */ }
  const exp = store.readJson('experiment.json', null);
  if (exp) section('Running experiment (experiment.json)', one(JSON.stringify(exp), 500));

  const v = voiceSamples();
  section('Voice (copy the style, not the topics)', v.join('\n\n'));

  const n = slots || s.posts_per_week || 2;
  try { section(`Next ${n} free slots`, planner.suggestSlots(n).map((x) => `- ${x.local || x.at || JSON.stringify(x)}`).join('\n')); } catch { /* no slots */ }

  return out.join('\n');
}

module.exports = { buildBrief };
