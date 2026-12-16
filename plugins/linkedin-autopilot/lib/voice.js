'use strict';
/**
 * The user's voice, three ways (profile field "Voz / Voice"):
 *   auto     (default) start with a neutral tone for their trade and learn by itself from what
 *            they publish, its results and the edits they make to drafts — nothing to do.
 *   samples  they pasted 2-3 of their own posts.
 *   archive  they imported LinkedIn's full data export (lib/archive.js).
 * voice-samples.md is rebuilt from all of it (pasted posts first, then their best-performing and
 * most recent published posts); voice-edits.json keeps the last edits to drafts so the writers
 * can turn repeated corrections into style lessons.
 */
const fs = require('fs');
const store = require('./store');

const MODES = ['auto', 'samples', 'archive'];
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

function mode() {
  try {
    const v = String(require('./profession').loadProfile().fields.voice || '').toLowerCase();
    if (/pega|paste|sample|muestra/.test(v)) return 'samples';
    if (/archiv|export|import/.test(v)) return 'archive';
  } catch { /* no profile */ }
  return 'auto';
}

const impressions = (h) => Math.max(0, ...(h.metrics || []).map((m) => Number(m.impressions) || 0));

/** Rebuild voice-samples.md. Returns { samples, from_pasted, from_history, mode }. */
function refresh({ max = 12 } = {}) {
  const pasted = store.readJson('voice.json', { pasted: [] }).pasted || [];
  const seen = new Set(pasted.map((p) => norm(p.text)));
  const hist = store.loadHistory().filter((h) => h.text && h.text.trim().length >= 60 && !seen.has(norm(h.text)));
  const withNumbers = hist.filter((h) => impressions(h) > 0).sort((a, b) => impressions(b) - impressions(a));
  const recent = hist.slice().sort((a, b) => String(b.published_at || '').localeCompare(String(a.published_at || '')));
  const picked = [];
  for (const h of [...withNumbers.slice(0, Math.ceil(max / 2)), ...recent]) {
    if (picked.length + pasted.length >= max) break;
    if (!picked.includes(h)) picked.push(h);
  }
  if (!pasted.length && !picked.length) return { samples: 0, mode: mode(), note: 'Nothing published yet: posts use a neutral tone for the trade until there are real posts to learn from.' };
  const md = [
    `# Voice samples (updated ${new Date().toISOString().slice(0, 10)}, mode: ${mode()})`,
    '',
    'Real posts by the user. Match their vocabulary, sentence length, tone and formatting — not their topics.',
    'Rebuilt automatically from pasted posts and published posts (best results first); edits to drafts are in voice-edits.json.',
    '',
    ...pasted.map((p, i) => `## Pasted sample ${i + 1}\n\n${p.text.trim()}\n`),
    ...picked.map((h, i) => `## Published ${i + 1} (${String(h.published_at || 'undated').slice(0, 10)}${impressions(h) ? `, ${impressions(h)} impressions` : ''})\n\n${h.text.trim()}\n`),
  ].join('\n');
  fs.writeFileSync(store.file('voice-samples.md'), md);
  return { samples: pasted.length + picked.length, from_pasted: pasted.length, from_history: picked.length, mode: mode(), file: store.file('voice-samples.md') };
}

/** Option (b): the user pastes 2-3 of their posts. They also become duplicate-check history. */
function addSamples(texts) {
  const list = [].concat(texts || []).map((t) => String(t || '').trim()).filter((t) => t.length >= 60);
  if (!list.length) throw new Error('Paste at least one real post (60+ characters).');
  const v = store.readJson('voice.json', { pasted: [] });
  v.pasted = v.pasted || [];
  let added = 0;
  for (const t of list) {
    if (v.pasted.some((p) => norm(p.text) === norm(t))) continue;
    v.pasted.push({ text: t, added_at: new Date().toISOString() });
    added++;
    try { store.addPastPost({ text: t, notes: 'pasted as a voice sample' }); } catch { /* already in history */ }
  }
  v.pasted = v.pasted.slice(-6);
  store.writeJson('voice.json', v);
  try { require('./profession').saveProfile({ voice: 'samples' }); } catch { /* no profile yet */ }
  return { added, ...refresh() };
}

/** A draft edited by the user before it went out: a signal about their voice. */
function recordEdit(before, after, ref) {
  if (!before || !after || norm(before) === norm(after)) return null;
  const e = store.readJson('voice-edits.json', []);
  e.push({ at: new Date().toISOString(), ref, before: String(before).slice(0, 3000), after: String(after).slice(0, 3000), chars: String(after).length - String(before).length });
  store.writeJson('voice-edits.json', e.slice(-30));
  return e.length;
}

function status() {
  const edits = store.readJson('voice-edits.json', []);
  const pasted = (store.readJson('voice.json', { pasted: [] }).pasted || []).length;
  const published = store.loadHistory().filter((h) => h.text).length;
  return {
    mode: mode(), modes: MODES, pasted_samples: pasted, posts_to_learn_from: published,
    voice_file: fs.existsSync(store.file('voice-samples.md')) ? store.file('voice-samples.md') : null,
    recent_edits: edits.slice(-5).map((x) => ({ at: x.at, ref: x.ref, chars_changed: x.chars, before: x.before.slice(0, 200), after: x.after.slice(0, 200) })),
    hint: 'auto: nothing to do — every published post, its results and every edit you make teach the plugin. Turn repeated edits into `style` lessons (linkedin_learn).',
  };
}

module.exports = { MODES, mode, refresh, addSamples, recordEdit, status };
