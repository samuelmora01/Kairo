'use strict';

const store = require('./store');
const li = require('./linkedin');

/**
 * Publish every queued post whose time has come. Safe to run often (cron every
 * 10-15 minutes): each post is marked "publishing" before the API call so two
 * overlapping runs never publish it twice.
 */
async function publishDue({ now = new Date(), max = 3 } = {}) {
  const due = store.loadQueue().filter((x) => x.status === 'scheduled' && new Date(x.publish_at) <= now).slice(0, max);
  const results = [];
  for (const item of due) {
    store.updateQueueItem(item.id, { status: 'publishing', attempt_at: new Date().toISOString() });
    try {
      const r = await li.createPost(item);
      store.updateQueueItem(item.id, { status: 'published', post_urn: r.post_urn, url: r.url, published_at: new Date().toISOString() });
      store.recordPublished({ local_id: item.id, post_urn: r.post_urn, url: r.url, text: item.text, format: formatOf(item), tags: item.tags || [], hook: firstLine(item.text), scheduled_for: item.publish_at });
      results.push({ id: item.id, ok: true, ...r });
    } catch (e) {
      const attempts = (item.attempts || 0) + 1;
      // Auth problems will not fix themselves: stop retrying and surface it.
      const fatal = e.status === 401 || e.status === 403 || e.status === 422 || attempts >= 3;
      store.updateQueueItem(item.id, { status: fatal ? 'failed' : 'scheduled', attempts, last_error: e.message });
      results.push({ id: item.id, ok: false, error: e.message, will_retry: !fatal });
    }
  }
  return { checked_at: now.toISOString(), published: results.filter((r) => r.ok).length, results };
}

function formatOf(item) {
  if (item.document) return 'document';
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
