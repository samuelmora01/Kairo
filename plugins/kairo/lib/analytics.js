'use strict';

// Imports LinkedIn's own analytics export (profile → Analytics → Content →
// Export, .xlsx). Self-serve API apps can't read personal analytics, so this
// is how real numbers reach the learning loop. Works with Spanish and English
// exports; posts are matched to the history by their URL / post id.

const store = require('./store');
const { readXlsx } = require('./xlsx');

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const num = (s) => {
  const n = Number(String(s ?? '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) && String(s ?? '').trim() !== '' ? n : undefined;
};

// Header → metric. Order matters: the first match wins.
const COLUMNS = [
  ['url', (h) => /url/.test(h)],
  ['date', (h) => /^(fecha|date|post publish date|publish date)/.test(h)],
  ['type', (h) => /^(tipo|post type|type)/.test(h)],
  ['impressions', (h) => /^(impresiones|impressions)$/.test(h)],
  ['members_reached', (h) => /(alcanzad|reached)/.test(h)],
  ['followers_gained', (h) => /(seguidores|follower)/.test(h)],
  ['profile_views', (h) => /(perfil|profile)/.test(h)],
  ['reactions', (h) => /^(reacciones|reactions)/.test(h)],
  ['comments', (h) => /^(comentarios|comments)/.test(h)],
  ['reposts', (h) => /(compartid|repost|shares?$)/.test(h)],
  ['saves', (h) => /(guardad|saves?$)/.test(h)],
  ['sends', (h) => /^(envios|sends)/.test(h)],
  ['engagements', (h) => /^(interacciones|engagements?)$/.test(h)],
];

function mapHeader(row) {
  const out = {};
  row.forEach((cell, i) => {
    const h = norm(cell);
    if (!h) return;
    for (const [key, test] of COLUMNS) if (test(h)) { if (!(key in out)) out[key] = i; break; }
  });
  return out;
}

function postId(url) {
  const m = String(url || '').match(/(?:share|activity|ugcPost)[-:%3A]+(\d{15,})/i);
  return m ? m[1] : null;
}

function parseDate(s, dayFirst) {
  const v = String(s || '').trim();
  if (/^\d+(\.\d+)?$/.test(v) && +v > 30000) return new Date(Math.round((+v - 25569) * 86400000)); // Excel serial
  const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const [d, mo] = dayFirst ? [+m[1], +m[2]] : [+m[2], +m[1]];
    return new Date(Date.UTC(+m[3], mo - 1, d, 17, 0)); // midday in the Americas; hour unknown
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatOfType(t) {
  const x = norm(t);
  if (/imagen|image/.test(x)) return 'image';
  if (/document|carrusel|carousel/.test(x)) return 'document';
  if (/video/.test(x)) return 'video';
  if (/encuesta|poll/.test(x)) return 'poll';
  if (/articulo|article|enlace|link/.test(x)) return 'link';
  return x ? 'text' : undefined;
}

function hookFromUrl(url) {
  const m = String(url || '').match(/_([^/]+?)-(?:share|activity|ugcPost)/i);
  return m ? decodeURIComponent(m[1]).replace(/-/g, ' ') : null;
}

function importAnalytics(file) {
  const sheets = readXlsx(file);
  const spanish = sheets.some((s) => /descubrimiento|interaccion|publicaciones/.test(norm(s.name)));
  const posts = new Map(); // url → merged metrics

  for (const sheet of sheets) {
    const hi = sheet.rows.findIndex((r, i) => i < 6 && r.some((c) => /url/.test(norm(c))));
    if (hi < 0) continue;
    const header = sheet.rows[hi];
    // "Top posts" puts two tables side by side (by engagements | by impressions).
    const blocks = [];
    header.forEach((c, i) => { if (/url/.test(norm(c))) blocks.push(i); });
    blocks.push(header.length);
    for (let b = 0; b < blocks.length - 1; b++) {
      const from = blocks[b];
      const cols = mapHeader(header.slice(from, blocks[b + 1]));
      for (const row of sheet.rows.slice(hi + 1)) {
        const url = row[from + cols.url];
        if (!url || !/^https?:/.test(url)) continue;
        const cur = posts.get(url) || { url };
        for (const [key, i] of Object.entries(cols)) {
          if (key === 'url') continue;
          const raw = row[from + i];
          if (key === 'date') { if (!cur.date) cur.date = parseDate(raw, spanish); continue; }
          if (key === 'type') { cur.format = cur.format || formatOfType(raw); continue; }
          const n = num(raw);
          if (n !== undefined && !String(raw).includes('%')) cur[key] = Math.max(cur[key] || 0, n);
        }
        posts.set(url, cur);
      }
    }
  }

  // Account totals for the writer's context.
  const totals = {};
  for (const sheet of sheets) {
    for (const r of sheet.rows.slice(0, 4)) {
      const k = norm(r[0]);
      if (/^(impresiones|impressions)$/.test(k)) totals.impressions = num(r[1]);
      if (/(alcanzad|reached)/.test(k)) totals.members_reached = num(r[1]);
      if (/^(total de seguidores|total followers)/.test(k)) totals.followers = num(r[1]);
      if (/^(rendimiento general|overall performance)/.test(k)) totals.period = r[1];
    }
  }
  const audience = (sheets.find((s) => /(publi$|audience|demograph)/.test(norm(s.name))) || { rows: [] }).rows.slice(1, 40).map((r) => ({ type: r[0], value: r[1], share: r[2] }));

  const history = store.loadHistory();
  const byId = new Map();
  for (const h of history) {
    const id = postId(h.url) || (h.post_urn && (h.post_urn.match(/(\d{15,})$/) || [])[1]);
    if (id) byId.set(id, h);
    if (h.url) byId.set(h.url, h);
    if (h.analytics_url) { byId.set(h.analytics_url, h); const a = postId(h.analytics_url); if (a) byId.set(a, h); }
  }
  // The export's URLs carry the *activity* id, while posts published through the API or listed in
  // the data archive (Shares.csv) carry the *share* id — different numbers for the same post. So when
  // the id does not match, fall back to the publication day: if exactly one known post (with text)
  // was published that local day and has no export numbers yet, it is that post. This is what gives
  // a brand-new user topics and exact hours for the numbers in the export.
  const tz = require('./planner').settings().timezone;
  const localDay = (iso) => { const l = require('./planner').localParts(new Date(iso), tz); return `${l.y}-${String(l.m).padStart(2, '0')}-${String(l.d).padStart(2, '0')}`; };
  const claimed = new Set();
  const fromExport = (h) => (h.metrics || []).some((m) => m.source === 'linkedin-export');
  function byDay(date) {
    if (!date) return null;
    const day = date.toISOString().slice(0, 10);
    const c = history.filter((h) => !h.from_analytics && h.published_at && (h.text || '').trim() && !claimed.has(h) && !fromExport(h) && localDay(h.published_at) === day);
    return c.length === 1 ? c[0] : null;
  }
  const at = new Date().toISOString();
  let matched = 0;
  let added = 0;
  for (const p of posts.values()) {
    if (p.impressions === undefined) continue;
    const metrics = { at, source: 'linkedin-export' };
    for (const k of ['impressions', 'engagements', 'reactions', 'comments', 'reposts', 'saves', 'sends', 'followers_gained', 'profile_views', 'members_reached']) if (p[k] !== undefined) metrics[k] = p[k];
    let h = byId.get(postId(p.url)) || byId.get(p.url);
    if (h && h.from_analytics) { const better = byDay(p.date); if (better) { history.splice(history.indexOf(h), 1); better.metrics = [...(better.metrics || []), ...(h.metrics || [])]; h = better; } }
    if (!h) h = byDay(p.date);
    if (h) {
      claimed.add(h);
      if (h.url !== p.url && !h.analytics_url) h.analytics_url = p.url;
      const last = (h.metrics || []).at(-1);
      const same = last && ['impressions', 'engagements', 'reactions', 'comments'].every((k) => last[k] === metrics[k]);
      if (!same) { h.metrics = [...(h.metrics || []), metrics]; }
      if (!h.url) h.url = p.url;
      if ((!h.format || h.format === 'text') && p.format) h.format = p.format;
      matched++;
    } else {
      history.push({ imported: true, from_analytics: true, local_id: 'li-' + (postId(p.url) || added), url: p.url, published_at: p.date ? p.date.toISOString() : null, time_unknown: true, format: p.format || 'image', tags: [], text: '', hook: hookFromUrl(p.url), metrics: [metrics] });
      added++;
    }
  }
  store.writeJson('history.json', history);
  mergeOrphans();
  store.writeJson('analytics.json', { imported_at: at, file: require('path').basename(file), totals, audience });
  let insights = null;
  try { insights = require('./insights').writeInsights(); } catch { /* report still useful without it */ }
  return { posts_in_export: posts.size, updated: matched, added_without_text: added, totals, insights, note: added ? 'Posts not in the history were added with their numbers but no text; add the text with linkedin_add_past_post if you have it.' : undefined };
}

/**
 * Posts that came only from the analytics export (numbers, no text, no hour) are merged into the
 * post with text published that same local day, when there is exactly one — e.g. after the data
 * archive (Shares.csv) is imported after the export. Returns how many were merged.
 */
function mergeOrphans() {
  const planner = require('./planner');
  const tz = planner.settings().timezone;
  const history = store.loadHistory();
  const localDay = (iso) => { const l = planner.localParts(new Date(iso), tz); return `${l.y}-${String(l.m).padStart(2, '0')}-${String(l.d).padStart(2, '0')}`; };
  const fromExport = (h) => (h.metrics || []).some((m) => m.source === 'linkedin-export');
  let merged = 0;
  for (const o of history.filter((h) => h.from_analytics && h.published_at)) {
    const day = new Date(o.published_at).toISOString().slice(0, 10);
    const c = history.filter((h) => !h.from_analytics && h.published_at && (h.text || '').trim() && !fromExport(h) && localDay(h.published_at) === day);
    if (c.length !== 1) continue;
    const h = c[0];
    h.metrics = [...(h.metrics || []), ...(o.metrics || [])];
    if (o.url && h.url !== o.url) h.analytics_url = o.url;
    if ((!h.format || h.format === 'text') && o.format) h.format = o.format;
    history.splice(history.indexOf(o), 1);
    merged++;
  }
  if (merged) store.writeJson('history.json', history);
  return merged;
}

module.exports = { importAnalytics, mergeOrphans, postId, parseDate };
