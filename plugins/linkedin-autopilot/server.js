#!/usr/bin/env node
'use strict';

// Zero-dependency MCP server (JSON-RPC 2.0 over stdio, newline-delimited).
// Exposes LinkedIn publishing, a local scheduling queue and a metrics loop.

const readline = require('readline');
const store = require('./lib/store');
const li = require('./lib/linkedin');
const { lintPost, formatCommentary } = require('./lib/text');
const { publishDue } = require('./lib/scheduler');
const { performanceReport } = require('./lib/report');
const pkg = require('./package.json');

const postProps = {
  text: { type: 'string', description: 'Post text, written plainly (max 3,000 characters). "#tag" becomes a real hashtag and "@[Name](urn:li:person:ID)" a real mention; everything else is escaped automatically.' },
  images: { type: 'array', items: { type: 'string' }, description: 'Absolute paths of 1-20 JPG/PNG/GIF images.' },
  alt_texts: { type: 'array', items: { type: 'string' }, description: 'Alt text for each image, same order.' },
  document: { type: 'string', description: 'Absolute path of a PDF/PPTX/DOCX shown as a swipeable carousel (best format for dwell time).' },
  document_title: { type: 'string', description: 'Title shown on the carousel.' },
  article_url: { type: 'string', description: 'Link preview card. Usually cuts reach: prefer first_comment for links.' },
  article_title: { type: 'string' },
  article_description: { type: 'string' },
  poll_question: { type: 'string', description: 'Poll question (max 140 chars).' },
  poll_options: { type: 'array', items: { type: 'string' }, description: '2-4 options, max 30 chars each.' },
  poll_duration: { type: 'string', enum: ['ONE_DAY', 'THREE_DAYS', 'SEVEN_DAYS', 'FOURTEEN_DAYS'] },
  first_comment: { type: 'string', description: 'Comment posted on the post right after publishing: put links or extra resources here.' },
  visibility: { type: 'string', enum: ['PUBLIC', 'CONNECTIONS'], description: 'Default PUBLIC.' },
};

const tools = [
  {
    name: 'linkedin_connect',
    description: 'Start the LinkedIn login (OAuth). Opens the browser and returns the authorize URL immediately; the token is saved when the user approves. Needs the plugin options client_id and client_secret (set with /plugin configure). Never ask the user to paste secrets in the chat.',
    inputSchema: { type: 'object', properties: { port: { type: 'number', description: 'Local callback port, default 8765 (must match the Redirect URL in the LinkedIn app).' } } },
    handler: async ({ port = 8765 }) => {
      const clientId = store.envValue('LINKEDIN_CLIENT_ID');
      const clientSecret = store.envValue('LINKEDIN_CLIENT_SECRET');
      if (!clientId || !clientSecret) {
        return { ok: false, message: 'Client ID / Client Secret are not configured. The user must run `/plugin configure linkedin-autopilot@linkedin-autopilot` (the secret is stored in Claude Code\'s credential store), or run `linkedin-autopilot auth` in their own terminal.' };
      }
      const info = await require('./lib/auth').startOAuth({ clientId, clientSecret, port });
      return { ok: true, ...info };
    },
  },
  {
    name: 'linkedin_status',
    description: 'Check the LinkedIn connection: who is connected, token days left, queue size. Call this first.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const st = store.tokenStatus();
      let profile = null;
      if (st.ok) { try { profile = await li.whoami(); } catch (e) { st.ok = false; st.message = e.message; } }
      const q = store.loadQueue();
      return { connection: st, profile, data_dir: store.dataDir(), queue: { scheduled: q.filter((x) => x.status === 'scheduled').length, failed: q.filter((x) => x.status === 'failed').length, next: q.find((x) => x.status === 'scheduled')?.publish_at || null } };
    },
  },
  {
    name: 'linkedin_check_post',
    description: 'Lint a draft before publishing: length, hook length, links, hashtags, engagement bait, and the exact escaped text LinkedIn will receive. Does not publish.',
    inputSchema: { type: 'object', properties: { text: postProps.text }, required: ['text'] },
    handler: async ({ text }) => ({ ...lintPost(text), commentary_sent_to_api: formatCommentary(text) }),
  },
  {
    name: 'linkedin_publish_post',
    description: 'Publish a post NOW on the connected member\'s personal LinkedIn profile. Only call after the user approved this exact text (unless they set up autopilot). Returns the post URL.',
    inputSchema: { type: 'object', properties: { ...postProps, dry_run: { type: 'boolean', description: 'Build the request without sending it.' }, tags: { type: 'array', items: { type: 'string' }, description: 'Your own labels (topic/pillar) for the performance report.' } }, required: ['text'] },
    handler: async (args) => {
      const r = await li.createPost(args);
      if (!args.dry_run && r.post_urn) {
        const { formatOf, firstLine } = require('./lib/scheduler');
        store.recordPublished({ post_urn: r.post_urn, url: r.url, text: args.text, format: formatOf(args), tags: args.tags || [], hook: firstLine(args.text) });
      }
      return r;
    },
  },
  {
    name: 'linkedin_schedule_post',
    description: 'Add a post to the local queue to publish at a given time (LinkedIn\'s API cannot schedule member posts, so the queue is published by `linkedin-autopilot publish-due`, run by cron or a scheduled task).',
    inputSchema: { type: 'object', properties: { ...postProps, publish_at: { type: 'string', description: 'ISO 8601 with timezone offset, e.g. 2026-12-16T08:30:00+01:00' }, tags: { type: 'array', items: { type: 'string' } } }, required: ['text', 'publish_at'] },
    handler: async (args) => {
      const lint = lintPost(args.text);
      require('./lib/text').validateCommentary(args.text);
      return { queued: store.addToQueue(args), lint_warnings: lint.warnings };
    },
  },
  {
    name: 'linkedin_queue',
    description: 'List queued posts (scheduled, publishing, failed, published).',
    inputSchema: { type: 'object', properties: { status: { type: 'string', enum: ['scheduled', 'failed', 'published', 'all'], description: 'Default: all but published.' } } },
    handler: async ({ status }) => {
      const q = store.loadQueue();
      const f = status === 'all' ? q : status ? q.filter((x) => x.status === status) : q.filter((x) => x.status !== 'published');
      return f.map((x) => ({ id: x.id, status: x.status, publish_at: x.publish_at, preview: x.text.slice(0, 120), last_error: x.last_error, url: x.url }));
    },
  },
  {
    name: 'linkedin_queue_update',
    description: 'Edit, reschedule, retry (status "scheduled") or delete a queued post.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, delete: { type: 'boolean' }, text: { type: 'string' }, publish_at: { type: 'string' }, status: { type: 'string', enum: ['scheduled'] }, first_comment: { type: 'string' } }, required: ['id'] },
    handler: async ({ id, delete: del, ...patch }) => {
      if (del) { store.removeFromQueue(id); return { deleted: id }; }
      if (patch.publish_at) patch.publish_at = new Date(patch.publish_at).toISOString();
      if (patch.status === 'scheduled') { patch.attempts = 0; patch.last_error = null; }
      return store.updateQueueItem(id, patch);
    },
  },
  {
    name: 'linkedin_publish_due',
    description: 'Publish queued posts whose time has passed (what cron runs).',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => publishDue(),
  },
  {
    name: 'linkedin_comment',
    description: 'Comment on a post as the connected member (e.g. reply on your own post to keep the conversation going).',
    inputSchema: { type: 'object', properties: { post_urn: { type: 'string' }, text: { type: 'string' } }, required: ['post_urn', 'text'] },
    handler: async ({ post_urn, text }) => li.comment(post_urn, text),
  },
  {
    name: 'linkedin_delete_post',
    description: 'Delete one of the member\'s posts by URN. Ask the user first.',
    inputSchema: { type: 'object', properties: { post_urn: { type: 'string' } }, required: ['post_urn'] },
    handler: async ({ post_urn }) => li.deletePost(post_urn),
  },
  {
    name: 'linkedin_log_metrics',
    description: 'Save the numbers shown under a published post (LinkedIn does not give personal-profile analytics to self-serve apps, so the user reads them and you log them). Feeds linkedin_performance_report.',
    inputSchema: { type: 'object', properties: { post: { type: 'string', description: 'post URN, its numeric tail, or the local queue id' }, impressions: { type: 'number' }, reactions: { type: 'number' }, comments: { type: 'number' }, reposts: { type: 'number' }, saves: { type: 'number' }, profile_views: { type: 'number' }, followers_gained: { type: 'number' } }, required: ['post', 'impressions'] },
    handler: async ({ post, ...m }) => { const it = store.logMetrics(post, m); return { saved: true, post: it.post_urn, metrics: it.metrics.at(-1) }; },
  },
  {
    name: 'linkedin_history',
    description: 'Published posts with their logged metrics (most recent first).',
    inputSchema: { type: 'object', properties: { limit: { type: 'number' } } },
    handler: async ({ limit = 20 }) => store.loadHistory().slice(-limit).reverse().map((h) => ({ post_urn: h.post_urn, url: h.url, published_at: h.published_at, format: h.format, tags: h.tags, hook: h.hook, latest_metrics: h.metrics.at(-1) || null })),
  },
  {
    name: 'linkedin_performance_report',
    description: 'What is working: median impressions by format, weekday, hour, length and tag, plus best and worst hooks. Use it to plan the next week.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => performanceReport(),
  },
];

// ---- JSON-RPC plumbing ----------------------------------------------------
const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

async function handle(msg) {
  const { id, method, params = {} } = msg;
  if (method === 'initialize') {
    return reply(id, {
      protocolVersion: params.protocolVersion || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'linkedin-autopilot', version: pkg.version },
      instructions: 'Publishes to the user\'s own LinkedIn profile. Never publish text the user has not approved unless they explicitly set up autopilot. For writing guidance load the linkedin-growth skill.',
    });
  }
  if (method === 'ping') return reply(id, {});
  if (method === 'tools/list') return reply(id, { tools: tools.map(({ handler, ...t }) => t) });
  if (method === 'tools/call') {
    const tool = tools.find((t) => t.name === params.name);
    if (!tool) return fail(id, -32602, `Unknown tool ${params.name}`);
    try {
      const out = await tool.handler(params.arguments || {});
      return reply(id, { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] });
    } catch (e) {
      return reply(id, { content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true });
    }
  }
  if (id !== undefined && id !== null) return fail(id, -32601, `Method not found: ${method}`);
}

if (require.main === module) {
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return fail(null, -32700, 'Parse error'); }
    handle(msg).catch((e) => fail(msg.id ?? null, -32603, e.message));
  });
}

module.exports = { tools, handle };
