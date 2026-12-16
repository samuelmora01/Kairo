'use strict';
/**
 * Automatic post statistics through LinkedIn's official Member Post Analytics API
 * (memberCreatorPostAnalytics, permission r_member_postAnalytics, Community Management API —
 * free, granted by LinkedIn on request). With it the analysis needs no Excel at all: every day the
 * cloud run reads the impressions of recent posts and INSIGHTS.md updates itself.
 *
 * Token: LINKEDIN_ANALYTICS_TOKEN (a token of the app that has the Community Management API), or the
 * main LINKEDIN_ACCESS_TOKEN when that same app has both. Without access it does nothing and says so.
 * Development tier allows 100 calls per member a day: by default this uses at most 80 (5 per post).
 */
const store = require('./store');
const li = require('./linkedin');

const METRICS = [['IMPRESSION', 'impressions'], ['MEMBERS_REACHED', 'members_reached'], ['REACTION', 'reactions'], ['COMMENT', 'comments'], ['RESHARE', 'reposts']];
const DAY = 86400000;

/** The share/ugcPost URN of a history entry (the only kinds the API accepts), or null. */
function urnOf(h) {
  for (const x of [h.post_urn, h.url, h.analytics_url]) {
    const m = String(x || '').replace(/%3A/gi, ':').match(/urn:li:(share|ugcPost):(\d{10,})/);
    if (m) return `urn:li:${m[1]}:${m[2]}`;
  }
  return null;
}

const entityParam = (urn) => `(${urn.includes(':ugcPost:') ? 'ugc' : 'share'}:${encodeURIComponent(urn)})`;

async function postMetrics(urn, bearer) {
  const out = {};
  for (const [q, key] of METRICS) {
    const r = await li.rest('GET', `/memberCreatorPostAnalytics?q=entity&entity=${entityParam(urn)}&queryType=${q}&aggregation=TOTAL`, undefined, {}, { bearer });
    const els = (r.json && r.json.elements) || [];
    out[key] = els.reduce((a, e) => a + (Number(e.count) || 0), 0);
  }
  return out;
}

function analyticsToken() {
  return store.envValue('LINKEDIN_ANALYTICS_TOKEN') || null;
}

/**
 * Refresh the numbers of the posts that need it: posts of the last 30 days once a day (newest
 * first), then older posts once each, within the daily call budget.
 */
async function fetchMetrics({ now = new Date(), dry = false, limit } = {}) {
  const own = analyticsToken();
  let bearer = own;
  if (!bearer) { try { bearer = (store.loadCredentials() || {}).access_token || null; } catch { bearer = null; } }
  const state = store.readJson('post-analytics.json', {});
  const today = now.toISOString().slice(0, 10);
  if (state.day !== today) { state.day = today; state.calls = 0; }
  const budget = limit != null ? limit : Number(process.env.LINKEDIN_ANALYTICS_DAILY_CALLS || 80);
  if (!bearer) return { enabled: false, reason: 'No LinkedIn token. Statistics come from the Excel export until LINKEDIN_ANALYTICS_TOKEN is set.' };
  // Without its own token, only try the main token once a week: most apps don't have the permission.
  if (!own && state.denied_at && now - new Date(state.denied_at) < 7 * DAY) return { enabled: false, reason: state.denied };

  const history = store.loadHistory();
  const lastApi = (h) => [...(h.metrics || [])].reverse().find((m) => m.source === 'linkedin-api');
  const due = history.map((h) => ({ h, urn: urnOf(h), last: lastApi(h) })).filter((x) => x.urn && x.h.published_at && new Date(x.h.published_at) <= now)
    .filter((x) => {
      const age = now - new Date(x.h.published_at);
      if (!x.last) return true;
      return age < 30 * DAY && now - new Date(x.last.at) > 20 * 3600000;
    })
    .sort((a, b) => (!!a.last - !!b.last) || new Date(b.h.published_at) - new Date(a.h.published_at));
  const perPost = METRICS.length;
  const room = Math.max(0, Math.floor((budget - state.calls) / perPost));
  const batch = due.slice(0, room);
  if (dry) return { enabled: true, due: due.length, would_fetch: batch.map((x) => x.urn), calls_left: budget - state.calls };

  const updated = [];
  let error = null;
  for (const x of batch) {
    try {
      const m = await postMetrics(x.urn, bearer);
      state.calls += perPost;
      const prev = x.last;
      const same = prev && METRICS.every(([, k]) => prev[k] === m[k]);
      if (same) prev.at = now.toISOString();
      else x.h.metrics = [...(x.h.metrics || []), { at: now.toISOString(), source: 'linkedin-api', ...m }];
      if (!x.h.post_urn) x.h.post_urn = x.urn;
      updated.push({ urn: x.urn, impressions: m.impressions });
    } catch (e) {
      if (e.status === 403 || e.status === 401) {
        state.denied = e.status === 403
          ? 'LinkedIn has not granted this app the r_member_postAnalytics permission yet (Community Management API). Statistics come from the Excel export meanwhile.'
          : 'The analytics token is invalid or expired: generate a new one and update LINKEDIN_ANALYTICS_TOKEN.';
        state.denied_at = now.toISOString();
        error = state.denied;
        break;
      }
      if (e.status === 429) { error = 'LinkedIn daily limit reached; continues tomorrow.'; state.calls = budget; break; }
      error = e.message; // one bad post must not stop the rest
    }
  }
  if (updated.length) { delete state.denied; delete state.denied_at; store.writeJson('history.json', history); }
  store.writeJson('post-analytics.json', state);
  let insights = null;
  if (updated.length) { try { insights = require('./insights').writeInsights(); } catch { /* optional */ } }
  return { enabled: !state.denied, updated: updated.length, posts: updated, pending: due.length - updated.length, calls_today: state.calls, ...(error ? { error } : {}), ...(insights ? { insights_changed: insights.changed } : {}) };
}

module.exports = { fetchMetrics, urnOf, entityParam };
