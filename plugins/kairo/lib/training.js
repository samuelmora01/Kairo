'use strict';

// A training pack: everything the plugin should know about what works for the
// user, in one JSON file that can be built anywhere and loaded on their PC.
// { "profile_md": "...", "lessons": [{kind,text,evidence,source}],
//   "past_posts": [{text, published_at, format, tags, notes, impressions, ...}] }

const fs = require('fs');
const store = require('./store');

const METRIC_KEYS = ['impressions', 'engagements', 'reactions', 'comments', 'reposts', 'saves', 'profile_views', 'followers_gained'];

function importTraining(p) {
  let pack;
  try {
    pack = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    throw new Error(`Could not read the training pack ${p}: ${e.message}`);
  }
  const out = { lessons_added: 0, lessons_already_known: 0, posts_added: 0, posts_already_known: 0, profile: null, errors: [] };

  for (const l of pack.lessons || []) {
    try {
      const r = store.addLesson(l);
      r.duplicate ? out.lessons_already_known++ : out.lessons_added++;
    } catch (e) { out.errors.push(`lesson "${String(l.text).slice(0, 40)}": ${e.message}`); }
  }

  for (const post of pack.past_posts || []) {
    const metrics = {};
    for (const k of METRIC_KEYS) if (typeof post[k] === 'number') metrics[k] = post[k];
    try {
      store.addPastPost({ ...post, metrics });
      out.posts_added++;
    } catch (e) {
      if (/already/.test(e.message)) out.posts_already_known++;
      else out.errors.push(`post "${String(post.text).slice(0, 40)}": ${e.message}`);
    }
  }

  if (pack.profile_md) {
    const f = store.file('profile.md');
    const current = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
    if (current.trim() === String(pack.profile_md).trim()) {
      out.profile = 'profile.md already up to date';
    } else if (current.trim()) {
      const draft = store.file('profile.suggested.md');
      fs.writeFileSync(draft, pack.profile_md);
      out.profile = `profile.md already exists: kept it, the pack's version is in ${draft} to merge.`;
    } else {
      fs.writeFileSync(f, pack.profile_md);
      out.profile = `created ${f}`;
    }
  }

  // Voice reference from the posts the pack marks as the user's own wording.
  const voice = (pack.past_posts || []).filter((x) => x.voice_sample !== false);
  if (voice.length) {
    const vf = store.file('voice-samples.md');
    const old = fs.existsSync(vf) ? fs.readFileSync(vf, 'utf8') : '# Voice samples\n\nReal posts by the user. Match their vocabulary, sentence length, tone and formatting — not their topics.\n';
    const add = voice.filter((x) => !old.includes(x.text.trim().split('\n')[0])).map((x) => `\n## ${(x.published_at || 'undated').slice(0, 10)}${x.result ? ` — ${x.result}` : ''}\n\n${x.text.trim()}\n`).join('');
    fs.writeFileSync(vf, old + add);
  }

  out.total = { lessons: store.loadLessons().length, past_posts: store.loadHistory().filter((h) => h.imported).length };
  return out;
}

module.exports = { importTraining };
