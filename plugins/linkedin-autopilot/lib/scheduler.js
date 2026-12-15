'use strict';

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
      system.addAlert(`Post ${item.id} was ${Math.round(lateH)} h late and was moved to ${when}.`);
      results.push({ id: item.id, ok: false, rescheduled_to: when });
    }
  }

  // At most `max` posts per run: never dump a backlog on the feed at once.
  const due = store.loadQueue().filter((x) => x.status === 'scheduled' && new Date(x.publish_at) <= now).slice(0, max);
  for (const item of due) {
    store.updateQueueItem(item.id, { status: 'publishing', attempt_at: new Date().toISOString() });
    try {
      const r = await li.createPost(item);
      store.updateQueueItem(item.id, { status: 'published', post_urn: r.post_urn, url: r.url, published_at: new Date().toISOString() });
      store.recordPublished({ local_id: item.id, post_urn: r.post_urn, url: r.url, text: item.text, format: formatOf(item), tags: item.tags || [], hook: firstLine(item.text), scheduled_for: item.publish_at });
      if (r.first_comment_error) system.addAlert(`Post ${item.id} published but the first comment failed: ${r.first_comment_error}`);
      results.push({ id: item.id, ok: true, ...r });
    } catch (e) {
      const attempts = (item.attempts || 0) + 1;
      const fatal = e.status === 401 || e.status === 403 || e.status === 422 || attempts >= 3 || !e.status;
      store.updateQueueItem(item.id, { status: fatal ? 'failed' : 'scheduled', attempts, last_error: e.message });
      if (fatal) system.addAlert(`Post ${item.id} FAILED: ${e.message}`);
      results.push({ id: item.id, ok: false, error: e.message, will_retry: !fatal });
    }
  }

  const st = store.tokenStatus();
  if (st.days_left !== undefined && st.days_left <= 7 && store.loadQueue().some((x) => x.status === 'scheduled')) {
    const already = store.readJson('alerts.json', []).some((a) => a.message.startsWith('Token') && Date.now() - new Date(a.at) < 86400000);
    if (!already) system.addAlert(`Token expires in ${st.days_left} days: reconnect with /linkedin-autopilot:setup.`);
  }
  return { checked_at: now.toISOString(), published: results.filter((r) => r.ok).length, results };
}

function formatOf(item) {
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

module.exports = { publishDue, formatOf, firstLine };
