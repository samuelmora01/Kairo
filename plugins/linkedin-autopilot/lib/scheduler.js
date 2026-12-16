'use strict';

const path = require('path');
const store = require('./store');
const li = require('./linkedin');
const planner = require('./planner');
const system = require('./system');

/**
 * Publish every queued post whose time has come. Safe to run often (every
 * 10 min): each post is marked "publishing" before the API call so overlapping
 * runs never publish twice. If the computer was off and a post is more than
 * `max_late_hours` late, it is moved to the next good slot instead of going
 * out at 3 a.m.
 */
async function publishDue({ now = new Date(), max = 1 } = {}) {
  const s = planner.settings();
  const queue = store.loadQueue().filter((x) => x.status === 'scheduled' && new Date(x.publish_at) <= now);
  const results = [];

  for (const item of queue) {
    const lateH = (now - new Date(item.publish_at)) / 3600000;
    if (lateH > s.max_late_hours && !item.publish_even_if_late) {
      store.updateQueueItem(item.id, { status: 'rescheduling' }); // keep it out of its own slot search
      const [slot] = planner.suggestSlots(1, { from: now });
      const when = slot ? slot.publish_at : new Date(now.getTime() + 86400000).toISOString();
      store.updateQueueItem(item.id, { status: 'scheduled', publish_at: new Date(when).toISOString(), note: `Moved: was ${Math.round(lateH)} h late (computer off?).` });
      system.addAlert(`Post ${item.id} was ${Math.round(lateH)} h late and was moved to ${when}.`, { level: 'info' });
      results.push({ id: item.id, ok: false, rescheduled_to: when });
    }
  }

  // No usable token: publish nothing (posts stay scheduled; token-check makes the run fail and GitHub emails).
  const tok = store.tokenStatus();
  if (!tok.ok) {
    const waiting = store.loadQueue().filter((x) => x.status === 'scheduled' && new Date(x.publish_at) <= now);
    if (waiting.length) system.addAlert(`${waiting.length} post(s) waiting, none lost: ${tok.message} ${renewHint()}`, { level: 'action', key: 'token-invalid' });
    return { checked_at: now.toISOString(), published: 0, blocked: tok.message, results, follow_up_comments: [] };
  }

  // At most `max` posts published per run (never dump a backlog on the feed), but one post that
  // fails does not block the others: it is retried later with backoff, or marked failed and skipped.
  const due = store.loadQueue().filter((x) => x.status === 'scheduled' && new Date(x.publish_at) <= now);
  let published = 0;
  for (let item of due) {
    if (published >= max) break;
    // A post whose picture is still to be generated: render it now, never publish it without it.
    if (item.render && !item.render.done) {
      await require('./imagegen').renderPending();
      item = store.loadQueue().find((x) => x.id === item.id);
      if (!item.render.done) {
        store.updateQueueItem(item.id, { status: 'failed', last_error: `Image not rendered: ${item.render.last_error || 'unknown error'}` });
        system.addAlert(`Post ${item.id} NOT published: its image could not be generated (${item.render.last_error}).`, { level: 'action', key: `render-${item.id}` });
        results.push({ id: item.id, ok: false, error: 'image not rendered' });
        continue;
      }
    }
    store.updateQueueItem(item.id, { status: 'publishing', attempt_at: new Date().toISOString() });
    try {
      const own = planner.settings().self_comments === true;
      const r = await li.createPost({ ...withMediaPaths(item), ...(own ? {} : { first_comment: undefined }) });
      store.updateQueueItem(item.id, { status: 'published', post_urn: r.post_urn, url: r.url, published_at: new Date().toISOString() });
      const followUp = own && item.follow_up_comment ? { text: item.follow_up_comment, due_at: new Date(Date.now() + (item.follow_up_after_minutes ?? 150) * 60000).toISOString(), status: 'pending' } : undefined;
      // First comment still not accepted: retry it on the next runs instead of losing it.
      const firstRetry = r.first_comment_error && item.first_comment ? { text: item.first_comment, due_at: new Date().toISOString(), status: 'pending', last_error: r.first_comment_error } : undefined;
      store.recordPublished({ local_id: item.id, post_urn: r.post_urn, url: r.url, text: item.text, format: formatOf(item), tags: item.tags || [], hook: firstLine(item.text), scheduled_for: item.publish_at, ...(followUp ? { follow_up: followUp } : {}), ...(firstRetry ? { first_comment_retry: firstRetry } : {}) });
      results.push({ id: item.id, ok: true, ...r });
      published++;
    } catch (e) {
      const attempts = (item.attempts || 0) + 1;
      if (e.status === 401) {
        // Bad/expired token: the post itself is fine — keep it scheduled and stop this run.
        store.updateQueueItem(item.id, { status: 'scheduled', last_error: e.message });
        system.addAlert(`LinkedIn rejected the token (401): posts wait in the queue, none is lost. ${renewHint()}`, { level: 'action', key: 'token-invalid' });
        results.push({ id: item.id, ok: false, error: e.message, will_retry: true });
        break;
      }
      // Network errors, rate limits and 5xx are temporary: retry with backoff (15, 30, 60, 120 min).
      const temporary = !e.status || e.status === 429 || e.status >= 500;
      const fatal = !temporary || attempts >= 5;
      const retryAt = new Date(now.getTime() + 15 * 60000 * 2 ** (attempts - 1)).toISOString();
      store.updateQueueItem(item.id, fatal ? { status: 'failed', attempts, last_error: e.message } : { status: 'scheduled', attempts, last_error: e.message, publish_at: retryAt, publish_even_if_late: true });
      if (fatal) system.addAlert(`Post ${item.id} FAILED after ${attempts} attempt(s): ${e.message}. The rest of the queue goes on.`, { level: 'action', key: `failed-${item.id}` });
      results.push({ id: item.id, ok: false, error: e.message, will_retry: !fatal, ...(fatal ? {} : { retry_at: retryAt }) });
    }
  }

  // Follow-up comments: a second, useful comment a couple of hours later keeps
  // the post alive in the feed while people are still reacting.
  const followUps = [];
  const hist = store.loadHistory();
  const ownComments = planner.settings().self_comments === true;
  let changed = false;
  for (const h of hist) {
    // first_comment_retry: a first comment LinkedIn refused right after publishing; follow_up: the later one.
    for (const key of ['first_comment_retry', 'follow_up']) {
      const c = h[key];
      if (!c || c.status !== 'pending' || new Date(c.due_at) > now || !h.post_urn) continue;
      if (!ownComments) { c.status = 'skipped'; c.reason = 'self_comments is off'; changed = true; continue; }
      try {
        await li.comment(h.post_urn, c.text);
        c.status = 'done';
        c.done_at = new Date().toISOString();
        followUps.push({ post: h.post_urn, kind: key, ok: true });
      } catch (e) {
        c.attempts = (c.attempts || 0) + 1;
        const max = key === 'follow_up' ? 3 : 6;
        if (c.attempts >= max) { c.status = 'failed'; system.addAlert(`${key === 'follow_up' ? 'Follow-up' : 'First'} comment on ${h.post_urn} failed — post it by hand: ${c.text} (${e.message})`, { level: 'info' }); }
        c.last_error = e.message;
        followUps.push({ post: h.post_urn, kind: key, ok: false, error: e.message });
      }
    }
  }
  if (followUps.length || changed) store.writeJson('history.json', hist);

  const st = store.tokenStatus();
  if (st.days_left !== undefined && st.days_left <= 7 && store.loadQueue().some((x) => x.status === 'scheduled')) {
    const already = store.readJson('alerts.json', []).some((a) => a.message.startsWith('Token') && Date.now() - new Date(a.at) < 86400000);
    if (!already) system.addAlert(`Token expires in ${st.days_left} days. ${renewHint()}`, { level: 'action', key: 'token-expiring' });
  }
  return { checked_at: now.toISOString(), published: results.filter((r) => r.ok).length, results, follow_up_comments: followUps };
}

/** How to renew in one step, with direct links (no central server). */
function renewHint() {
  const repo = process.env.GITHUB_REPOSITORY || planner.settings().cloud_repo;
  return `Renew in 1 step: https://www.linkedin.com/developers/tools/oauth/token-generator (your app, scopes openid profile email w_member_social)${repo ? `, then paste it at https://github.com/${repo}/settings/secrets/actions/LINKEDIN_ACCESS_TOKEN` : ''} — or run \`linkedin-autopilot renew\` / /linkedin-autopilot:start.`;
}

// Queue files can live in a git repo: media paths relative to the data folder.
function withMediaPaths(item) {
  const abs = (p) => (p && !path.isAbsolute(p) ? path.join(store.dataDir(), p) : p);
  return { ...item, images: item.images && item.images.map(abs), document: abs(item.document), video: abs(item.video), article_thumbnail: abs(item.article_thumbnail) };
}

function formatOf(item) {
  if (item.render && !item.render.done) return item.render.kind === 'carousel' ? 'document' : 'image';
  if (item.document) return 'document';
  if (item.video) return 'video';
  if (item.images && item.images.length > 1) return 'multi_image';
  if (item.images && item.images.length) return 'image';
  if (item.poll_question) return 'poll';
  if (item.article_url) return 'link';
  return 'text';
}

function firstLine(text) {
  return String(text || '').split('\n').find((l) => l.trim()) || '';
}

module.exports = { publishDue, formatOf, firstLine, withMediaPaths, renewHint };
