'use strict';

const store = require('./store');

function latest(item) {
  return item.metrics && item.metrics.length ? item.metrics[item.metrics.length - 1] : null;
}

function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

function group(rows, keyFn) {
  const g = {};
  for (const r of rows) {
    const k = keyFn(r);
    if (k == null) continue;
    (g[k] = g[k] || []).push(r);
  }
  return Object.entries(g)
    .map(([key, rs]) => ({ key, posts: rs.length, median_impressions: median(rs.map((r) => r.m.impressions || 0)), median_engagement_rate: median(rs.map((r) => r.rate)) }))
    .sort((a, b) => (b.median_impressions || 0) - (a.median_impressions || 0));
}

/** What is working: by format, weekday, hour, length and tag. */
function performanceReport() {
  const rows = store.loadHistory()
    .map((h) => ({ h, m: latest(h) }))
    .filter((r) => r.m && typeof r.m.impressions === 'number')
    .map((r) => {
      const detailed = ['reactions', 'comments', 'reposts', 'saves'].some((k) => typeof r.m[k] === 'number');
      // LinkedIn's export only gives a total of interactions per post: use it when there is no breakdown.
      const eng = detailed ? (r.m.reactions || 0) + (r.m.comments || 0) * 3 + (r.m.reposts || 0) * 2 + (r.m.saves || 0) * 3 : (r.m.engagements || 0);
      return { ...r, rate: r.m.impressions ? Math.round((eng / r.m.impressions) * 10000) / 100 : 0 };
    });

  if (!rows.length) {
    return { posts_with_metrics: 0, message: 'No metrics yet. After 48-72 h, read the numbers under each post on LinkedIn and save them with linkedin_log_metrics.' };
  }

  const d = (r) => new Date(r.h.published_at);
  const dated = rows.filter((r) => r.h.published_at && !Number.isNaN(d(r).getTime()));
  const len = (r) => { const n = [...(r.h.text || '')].length; return n < 600 ? '<600' : n < 1200 ? '600-1199' : n < 1800 ? '1200-1799' : '1800+'; };
  const top = [...rows].sort((a, b) => b.m.impressions - a.m.impressions);

  return {
    posts_with_metrics: rows.length,
    median_impressions: median(rows.map((r) => r.m.impressions)),
    by_format: group(rows, (r) => r.h.format),
    by_weekday: group(dated, (r) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d(r).getDay()]),
    by_hour_local: group(dated.filter((r) => !r.h.time_unknown), (r) => String(d(r).getHours()).padStart(2, '0') + ':00'),
    by_length: group(rows, len),
    by_tag: group(rows.flatMap((r) => (r.h.tags || []).map((t) => ({ ...r, tag: t }))), (r) => r.tag),
    top_hooks: top.slice(0, 5).map((r) => ({ impressions: r.m.impressions, rate: r.rate, hook: r.h.hook, url: r.h.url })),
    worst_hooks: top.slice(-3).reverse().map((r) => ({ impressions: r.m.impressions, rate: r.rate, hook: r.h.hook })),
    lessons: store.loadLessons().map((l) => `[${l.kind}] ${l.text}`),
    note: 'engagement rate = total interactions / impressions when only LinkedIn\'s export total is known, otherwise (reactions + 3×comments + 2×reposts + 3×saves) / impressions. Groups with 1-2 posts are anecdotes, not trends.',
  };
}

module.exports = { performanceReport };
