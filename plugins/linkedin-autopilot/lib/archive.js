'use strict';

// Import your past posts from LinkedIn's data export
// (Settings → Data privacy → Get a copy of your data → "Posts" → Shares.csv).
// They become a style reference for your voice and a duplicate-check baseline.

const fs = require('fs');
const path = require('path');
const store = require('./store');

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

function findSharesCsv(p) {
  const abs = path.resolve(p);
  if (fs.statSync(abs).isFile()) return abs;
  const direct = path.join(abs, 'Shares.csv');
  if (fs.existsSync(direct)) return direct;
  throw new Error(`No Shares.csv in ${abs}. Unzip LinkedIn's export and point to that folder or to Shares.csv. (Zip files: unzip them first.)`);
}

function importArchive(p) {
  const file = findSharesCsv(p);
  const rows = parseCsv(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  const header = rows.shift().map((h) => h.trim().toLowerCase());
  const col = (name) => header.findIndex((h) => h === name);
  const iDate = col('date');
  const iText = col('sharecommentary');
  const iLink = col('sharelink');
  if (iText < 0) throw new Error(`Unexpected Shares.csv columns: ${header.join(', ')}`);

  const history = store.loadHistory();
  const known = new Set(history.map((h) => h.url));
  let added = 0;
  const posts = [];
  for (const r of rows) {
    // LinkedIn's export wraps long posts with stray quotes; normalise.
    const text = (r[iText] || '').replace(/^"+|"+$/g, '').replace(/\\n/g, '\n').trim();
    if (text.length < 40) continue;
    const url = iLink >= 0 ? r[iLink] : null;
    posts.push({ text, date: r[iDate] });
    if (url && known.has(url)) continue;
    const urn = (String(url || '').replace(/%3A/gi, ':').match(/urn:li:(?:share|ugcPost):\d{10,}/) || [])[0];
    history.push({ imported: true, ...(urn ? { post_urn: urn } : {}), published_at: r[iDate] ? new Date(r[iDate].replace(' ', 'T') + 'Z').toISOString() : null, url, text, format: 'text', tags: [], hook: text.split('\n').find((l) => l.trim()), metrics: [] });
    added++;
  }
  store.writeJson('history.json', history);
  // Numbers imported earlier from the analytics export now get their text and exact hour.
  const merged = require('./analytics').mergeOrphans();
  let insights = null;
  try { insights = require('./insights').writeInsights(); } catch { /* optional */ }

  // Voice reference: the 12 most substantial recent posts.
  const samples = posts.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 40).sort((a, b) => b.text.length - a.text.length).slice(0, 12);
  const md = `# Voice samples (imported ${new Date().toISOString().slice(0, 10)})\n\nReal posts by the user. Match their vocabulary, sentence length, tone and formatting — not their topics.\n\n` + samples.map((s, i) => `## Sample ${i + 1} (${s.date || 'undated'})\n\n${s.text}\n`).join('\n');
  fs.writeFileSync(store.file('voice-samples.md'), md);
  try { if (fs.existsSync(store.file('profile.md'))) require('./profession').saveProfile({ voice: 'archive' }); } catch { /* keep going */ }
  return { found: posts.length, added_to_history: added, voice_samples: samples.length, voice_file: store.file('voice-samples.md'), matched_with_analytics: merged, insights };
}

module.exports = { importArchive, parseCsv };
