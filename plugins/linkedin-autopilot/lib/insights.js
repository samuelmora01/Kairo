'use strict';
/**
 * INSIGHTS.md: what works and what does not, written for the user from their own numbers —
 * topics, days, hours, length, trend and concrete recommendations. Regenerated automatically
 * after every analytics import (and by the cloud workflow), so nobody has to ask for it.
 * Deterministic: the same data gives the same file (no "generated now" noise in git).
 */
const fs = require('fs');
const store = require('./store');
const planner = require('./planner');

const T = {
  es: {
    title: 'Qué funciona en tu LinkedIn', updated: 'Actualizado con datos hasta', posts: 'posts con números', median: 'mediana de impresiones por post',
    year: 'Cuenta', impressions: 'impresiones', reached: 'personas alcanzadas', followers: 'seguidores',
    works: 'Lo que funciona', fails: 'Lo que no funciona', top: 'Tus mejores posts', worst: 'Los que menos rindieron',
    topics: 'Temas', days: 'Días', hours: 'Horas', length: 'Largo del texto', trend: 'Impresiones por mes', recs: 'Qué hacer ahora',
    day: 'Día', hour: 'Hora', n: 'Posts', med: 'Mediana', note: 'Con menos de 3 posts es un indicio, no una tendencia.',
    noHours: 'LinkedIn no da la hora de los posts antiguos. El piloto automático reparte los próximos posts entre tus horarios y aquí aparecerá la mejor hora cuando cada uno tenga 3 posts con números.',
    concentration: (p, n) => `El ${p} % de tus impresiones viene de tus ${n} mejores posts: crecer depende de repetir esos temas, no de publicar más.`,
    repeat: (t) => `Repite temas que ya probaron funcionar: ${t}.`, avoid: (t) => `Evita o cambia el enfoque de: ${t}.`,
    bestDays: (d) => `Prioriza ${d}.`, len: (a, b) => `Texto de ${a} caracteres rinde mejor (mediana ${b}).`,
    gap: (m) => `Hubo meses sin publicar (${m}): la constancia ayuda a que LinkedIn te muestre.`,
    hourTest: 'Prueba de horas en curso.', bestHour: (h, m) => `Mejor hora hasta ahora: ${h} (mediana ${m}).`,
    lessons: 'Reglas que sigue el piloto automático', none: 'Aún no hay números: sube el Excel de estadísticas de LinkedIn (Estadísticas → Contenido → Exportar).',
    weekdays: ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'], and: ' y ',
  },
  en: {
    title: 'What works on your LinkedIn', updated: 'Updated with data up to', posts: 'posts with numbers', median: 'median impressions per post',
    year: 'Account', impressions: 'impressions', reached: 'members reached', followers: 'followers',
    works: 'What works', fails: 'What does not', top: 'Your best posts', worst: 'Weakest posts',
    topics: 'Topics', days: 'Days', hours: 'Hours', length: 'Text length', trend: 'Impressions per month', recs: 'What to do now',
    day: 'Day', hour: 'Hour', n: 'Posts', med: 'Median', note: 'Fewer than 3 posts is a hint, not a trend.',
    noHours: 'LinkedIn does not give the time of older posts. The autopilot spreads the next posts across your slots; the best hour shows up here once each has 3 posts with numbers.',
    concentration: (p, n) => `${p}% of your impressions come from your ${n} best posts: growth depends on repeating those topics, not on posting more.`,
    repeat: (t) => `Repeat topics that proved to work: ${t}.`, avoid: (t) => `Avoid or change the angle of: ${t}.`,
    bestDays: (d) => `Prefer ${d}.`, len: (a, b) => `Texts of ${a} characters do better (median ${b}).`,
    gap: (m) => `Months without posts (${m}): consistency helps LinkedIn show you.`,
    hourTest: 'Hour test in progress.', bestHour: (h, m) => `Best hour so far: ${h} (median ${m}).`,
    lessons: 'Rules the autopilot follows', none: 'No numbers yet: upload LinkedIn\'s analytics export (Analytics → Content → Export).',
    weekdays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], and: ' and ',
  },
};

function language() {
  let p = '';
  try { p = fs.readFileSync(store.file('profile.md'), 'utf8'); } catch { /* none */ }
  if (/language[^\n]*\b(en|english|inglés)\b/i.test(p)) return 'en';
  if (/español|spanish|idioma|\b(es)\b|[áéíóúñ]/i.test(p)) return 'es';
  return 'en';
}

const median = (xs) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const fmt = (n, lang) => Number(n || 0).toLocaleString(lang === 'es' ? 'es-CO' : 'en-US');
const cut = (s, n = 70) => { s = String(s || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

function rowsFromHistory() {
  const tz = planner.settings().timezone;
  return store.loadHistory().map((h) => {
    const m = h.metrics && h.metrics.length ? h.metrics[h.metrics.length - 1] : null;
    if (!m || typeof m.impressions !== 'number' || !h.published_at) return null;
    const d = new Date(h.published_at);
    if (Number.isNaN(d.getTime())) return null;
    const l = planner.localParts(d, tz);
    const tags = (h.tags || []).filter((t) => !/^(formato-|hora-|experimento|diseño-)/.test(t));
    return { h, imp: m.impressions, dow: l.dow, hour: h.time_unknown ? null : `${String(l.hh).padStart(2, '0')}:${String(l.mm).padStart(2, '0')}`, month: `${l.y}-${String(l.m).padStart(2, '0')}`, len: [...(h.text || '')].length, tags };
  }).filter(Boolean);
}

function groups(rows, key) {
  const g = new Map();
  for (const r of rows) for (const k of [].concat(key(r)).filter((x) => x != null && x !== '')) { if (!g.has(k)) g.set(k, []); g.get(k).push(r.imp); }
  return [...g].map(([k, v]) => ({ key: k, n: v.length, med: median(v), sum: v.reduce((a, b) => a + b, 0) })).sort((a, b) => b.med - a.med || b.n - a.n);
}

function buildInsights() {
  const lang = language();
  const t = T[lang];
  const rows = rowsFromHistory();
  const lessons = store.loadLessons();
  const out = [`# ${t.title}`, ''];
  if (!rows.length) { out.push(t.none, ''); return { lang, markdown: out.join('\n') + '\n', rows: 0 }; }

  const last = rows.map((r) => r.h.published_at).sort().pop().slice(0, 10);
  const med = median(rows.map((r) => r.imp));
  const total = rows.reduce((a, r) => a + r.imp, 0);
  out.push(`_${t.updated} ${last} · ${rows.length} ${t.posts} · ${fmt(med, lang)} ${t.median}._`, '');
  const acc = store.readJson('analytics.json', null);
  if (acc && acc.totals) out.push(`**${t.year}** (${acc.totals.period || ''}): ${fmt(acc.totals.impressions, lang)} ${t.impressions} · ${fmt(acc.totals.members_reached, lang)} ${t.reached} · ${fmt(acc.totals.followers, lang)} ${t.followers}.`, '');

  const sorted = [...rows].sort((a, b) => b.imp - a.imp);
  const topN = Math.min(3, sorted.length);
  const share = total ? Math.round((sorted.slice(0, topN).reduce((a, r) => a + r.imp, 0) / total) * 100) : 0;

  const tagG = groups(rows, (r) => r.tags);
  const good = tagG.filter((g) => g.med >= Math.max(med * 1.5, 500) && g.n >= 1).slice(0, 6);
  const bad = tagG.filter((g) => g.n >= 2 && g.med <= med * 0.6).sort((a, b) => a.med - b.med).slice(0, 6);

  out.push(`## ${t.works}`, '');
  out.push(`### ${t.top}`, '', `| ${t.n === 'Posts' ? 'Impr.' : 'Impr.'} | ${lang === 'es' ? 'Fecha' : 'Date'} | Post |`, '|---:|---|---|');
  for (const r of sorted.slice(0, 5)) out.push(`| ${fmt(r.imp, lang)} | ${r.h.published_at.slice(0, 10)} | ${cut(r.h.hook || r.h.text)} |`);
  out.push('');
  if (good.length) { out.push(`### ${t.topics}`, ''); for (const g of good) out.push(`- **${g.key}**: ${t.med.toLowerCase()} ${fmt(g.med, lang)} (${g.n} ${t.n.toLowerCase()})`); out.push(''); }

  out.push(`## ${t.fails}`, '');
  out.push(`### ${t.worst}`, '', `| Impr. | ${lang === 'es' ? 'Fecha' : 'Date'} | Post |`, '|---:|---|---|');
  for (const r of sorted.slice(-5).reverse()) out.push(`| ${fmt(r.imp, lang)} | ${r.h.published_at.slice(0, 10)} | ${cut(r.h.hook || r.h.text)} |`);
  out.push('');
  if (bad.length) { out.push(`### ${t.topics}`, ''); for (const g of bad) out.push(`- **${g.key}**: ${t.med.toLowerCase()} ${fmt(g.med, lang)} (${g.n} ${t.n.toLowerCase()})`); out.push(''); }

  const dayG = groups(rows, (r) => r.dow);
  out.push(`## ${t.days}`, '', `| ${t.day} | ${t.n} | ${t.med} |`, '|---|---:|---:|');
  for (const g of dayG) out.push(`| ${t.weekdays[g.key]}${g.n < 3 ? ' *' : ''} | ${g.n} | ${fmt(g.med, lang)} |`);
  out.push('', `\\* ${t.note}`, '');

  const hourG = groups(rows, (r) => r.hour);
  out.push(`## ${t.hours}`, '');
  if (hourG.length) { out.push(`| ${t.hour} | ${t.n} | ${t.med} |`, '|---|---:|---:|'); for (const g of hourG) out.push(`| ${g.key}${g.n < 3 ? ' *' : ''} | ${g.n} | ${fmt(g.med, lang)} |`); out.push(''); }
  const slotsCovered = hourG.filter((g) => g.n >= 3);
  if (slotsCovered.length < 2) out.push(t.noHours, '');

  const lenG = groups(rows, (r) => (r.len < 600 ? '<600' : r.len < 1200 ? '600-1199' : r.len < 1800 ? '1200-1799' : '1800+'));
  out.push(`## ${t.length}`, '', `| ${lang === 'es' ? 'Caracteres' : 'Characters'} | ${t.n} | ${t.med} |`, '|---|---:|---:|');
  for (const g of lenG) out.push(`| ${g.key} | ${g.n} | ${fmt(g.med, lang)} |`);
  out.push('');

  const monthG = groups(rows, (r) => r.month).sort((a, b) => a.key.localeCompare(b.key));
  out.push(`## ${t.trend}`, '');
  const max = Math.max(...monthG.map((g) => g.sum), 1);
  for (const g of monthG) out.push(`- ${g.key} ${'█'.repeat(Math.max(1, Math.round((g.sum / max) * 20)))} ${fmt(g.sum, lang)} (${g.n})`);
  out.push('');

  // Recommendations from the numbers.
  const recs = [];
  if (share >= 50 && rows.length >= 8) recs.push(t.concentration(share, topN));
  if (good.length) recs.push(t.repeat(good.slice(0, 3).map((g) => g.key).join(', ')));
  if (bad.length) recs.push(t.avoid(bad.slice(0, 3).map((g) => g.key).join(', ')));
  const solidDays = dayG.filter((g) => g.n >= 3).slice(0, 2);
  if (solidDays.length) recs.push(t.bestDays(solidDays.map((g) => t.weekdays[g.key]).join(t.and)));
  const solidLen = lenG.filter((g) => g.n >= 5)[0];
  if (solidLen && lenG.filter((g) => g.n >= 5).length > 1) recs.push(t.len(solidLen.key, fmt(solidLen.med, lang)));
  if (slotsCovered.length >= 2) recs.push(t.bestHour(slotsCovered[0].key, fmt(slotsCovered[0].med, lang))); else recs.push(t.hourTest);
  const months = monthG.map((g) => g.key);
  const missing = [];
  if (months.length > 1) {
    let [y, m] = months[0].split('-').map(Number);
    const end = months[months.length - 1];
    while (`${y}-${String(m).padStart(2, '0')}` < end) { const k = `${y}-${String(m).padStart(2, '0')}`; if (!months.includes(k)) missing.push(k); m++; if (m > 12) { m = 1; y++; } }
  }
  if (missing.length) recs.push(t.gap(missing.join(', ')));
  out.push(`## ${t.recs}`, '', ...recs.map((r) => `- ${r}`), '');

  if (lessons.length) {
    out.push(`## ${t.lessons}`, '');
    for (const l of lessons) out.push(`- _${l.kind}_ — ${cut(l.text, 220)}`);
    out.push('');
  }
  return { lang, markdown: out.join('\n'), rows: rows.length, recommendations: recs, best_topics: good.map((g) => g.key), weak_topics: bad.map((g) => g.key) };
}

/** Write <data>/INSIGHTS.md; returns the summary (and whether it changed). */
function writeInsights() {
  const r = buildInsights();
  const file = store.file('INSIGHTS.md');
  let before = '';
  try { before = fs.readFileSync(file, 'utf8'); } catch { /* new */ }
  const changed = before !== r.markdown;
  if (changed) fs.writeFileSync(file, r.markdown);
  return { file, changed, posts: r.rows, recommendations: r.recommendations || [], best_topics: r.best_topics || [], weak_topics: r.weak_topics || [] };
}

/**
 * Import every LinkedIn export dropped in <data>/inbox (moved to inbox/done afterwards),
 * then rewrite INSIGHTS.md. Run by the cloud workflow, so uploading the Excel to the
 * private repo is all the user ever does.
 */
function processInbox() {
  const path = require('path');
  const dir = store.file('inbox');
  const imported = [];
  if (fs.existsSync(dir)) {
    const files = fs.readdirSync(dir).filter((f) => /\.xlsx$/i.test(f)).sort();
    for (const f of files) {
      const src = path.join(dir, f);
      try {
        const r = require('./analytics').importAnalytics(src);
        fs.mkdirSync(path.join(dir, 'done'), { recursive: true });
        fs.renameSync(src, path.join(dir, 'done', f));
        imported.push({ file: f, posts: r.posts_in_export, updated: r.updated, added: r.added_without_text });
      } catch (e) { imported.push({ file: f, error: e.message }); }
    }
  }
  return { imported, ...writeInsights() };
}

module.exports = { buildInsights, writeInsights, processInbox };
