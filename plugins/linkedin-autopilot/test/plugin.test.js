'use strict';

// End-to-end tests against a fake LinkedIn API. Run: node --test test/

const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'li-autopilot-'));
process.env.LINKEDIN_AUTOPILOT_HOME = home;
process.env.LINKEDIN_ACCESS_TOKEN = 'test-token';
process.env.LINKEDIN_MEDIA_WAIT_MS = '3000';

const calls = [];
const NEWEST_SUPPORTED = '202610';
let server;

function startFake() {
  return new Promise((resolve) => {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const call = { method: req.method, url: req.url, headers: req.headers, body };
        calls.push(call);
        const json = (status, obj, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(obj ? JSON.stringify(obj) : ''); };
        if (req.headers.authorization !== 'Bearer test-token') return json(401, { message: 'bad token' });
        if (req.url === '/v2/userinfo') return json(200, { sub: 'abc123', name: 'Test User', email: 't@example.com' });
        if (req.url.startsWith('/upload/')) return json(201, null);
        if (req.url.startsWith('/rest/')) {
          const v = req.headers['linkedin-version'];
          if (!v || v > NEWEST_SUPPORTED) return json(426, { message: `Requested version ${v} is not active`, code: 'NONEXISTENT_VERSION' });
          if (req.headers['x-restli-protocol-version'] !== '2.0.0') return json(400, { message: 'missing restli header' });
          if (req.url === '/rest/images?action=initializeUpload') return json(200, { value: { uploadUrl: `http://127.0.0.1:${server.address().port}/upload/img`, image: 'urn:li:image:IMG1' } });
          if (req.url === '/rest/documents?action=initializeUpload') return json(200, { value: { uploadUrl: `http://127.0.0.1:${server.address().port}/upload/doc`, document: 'urn:li:document:DOC1' } });
          if (req.method === 'GET' && (req.url.startsWith('/rest/images/') || req.url.startsWith('/rest/documents/'))) return json(200, { status: 'AVAILABLE' });
          if (req.url === '/rest/posts' && req.method === 'POST') return json(201, null, { 'x-restli-id': `urn:li:share:${7000 + calls.length}` });
          if (req.url.startsWith('/rest/socialActions/') && req.method === 'POST') return json(201, null, { 'x-restli-id': 'urn:li:comment:(urn:li:activity:1,99)' });
          if (req.url.startsWith('/rest/posts/') && req.method === 'DELETE') return json(204, null);
        }
        json(404, { message: 'not found ' + req.url });
      });
    });
    server.listen(0, '127.0.0.1', () => { process.env.LINKEDIN_API_BASE = `http://127.0.0.1:${server.address().port}`; resolve(); });
  });
}

const text = require('../lib/text');
const store = require('../lib/store');
const li = require('../lib/linkedin');
const { publishDue } = require('../lib/scheduler');
const { performanceReport } = require('../lib/report');

test.before(startFake);
test.after(() => server.close());

test('little text: escapes reserved chars, keeps hashtags and mentions', () => {
  assert.strictEqual(text.escapeLittleText('a (b) [c] *d* _e_ ~f~ <g> {h} |i| @j \\k'), 'a \\(b\\) \\[c\\] \\*d\\* \\_e\\_ \\~f\\~ \\<g\\> \\{h\\} \\|i\\| \\@j \\\\k');
  assert.strictEqual(text.formatCommentary('Hola #MarcaPersonal (test)'), 'Hola {hashtag|\\#|MarcaPersonal} \\(test\\)');
  assert.strictEqual(text.formatCommentary('Gracias @[Ana López](urn:li:person:x1Y2)!'), 'Gracias @[Ana López](urn:li:person:x1Y2)!');
  assert.strictEqual(text.formatCommentary('#uno y #dos_tres'), '{hashtag|\\#|uno} y {hashtag|\\#|dos\\_tres}');
  assert.strictEqual(text.formatCommentary('C# y URL https://x.com/#frag'), 'C\\# y URL https://x.com/\\#frag');
  assert.strictEqual(text.formatCommentary('Año #1 → éxito'), 'Año {hashtag|\\#|1} → éxito');
});

test('lint flags links, too many hashtags and long hooks', () => {
  const r = text.lintPost('x'.repeat(200) + '\nmira https://a.com #a #b #c #d');
  assert.ok(r.warnings.some((w) => /link/.test(w)));
  assert.ok(r.warnings.some((w) => /hashtags/.test(w)));
  assert.ok(r.warnings.some((w) => /hook/.test(w)));
  assert.throws(() => text.validateCommentary('a'.repeat(3001)), /3000/);
});

test('version candidates walk back from last month', () => {
  assert.deepStrictEqual(li.candidateVersions(new Date('2026-12-15T00:00:00Z')).slice(0, 3), ['202611', '202610', '202609']);
  assert.deepStrictEqual(li.candidateVersions(new Date('2027-01-10T00:00:00Z'))[0], '202612');
});

test('text post: version fallback, headers, body shape, first comment', async () => {
  calls.length = 0;
  const r = await li.createPost({ text: 'Lección de hoy (importante) #liderazgo\n\n¿Qué opinas?', first_comment: 'Enlace: https://example.com' });
  assert.match(r.post_urn, /^urn:li:share:\d+$/);
  assert.strictEqual(r.api_version, '202610');
  assert.strictEqual(r.first_comment.ok, true);
  const posts = calls.filter((c) => c.url === '/rest/posts');
  assert.strictEqual(posts[0].headers['linkedin-version'], '202611'); // rejected first
  const ok = posts.at(-1);
  const body = JSON.parse(ok.body);
  assert.strictEqual(body.author, 'urn:li:person:abc123');
  assert.strictEqual(body.commentary, 'Lección de hoy \\(importante\\) {hashtag|\\#|liderazgo}\n\n¿Qué opinas?');
  assert.strictEqual(body.visibility, 'PUBLIC');
  assert.strictEqual(body.lifecycleState, 'PUBLISHED');
  assert.deepStrictEqual(body.distribution, { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] });
  const cm = calls.find((c) => c.url.startsWith('/rest/socialActions/'));
  assert.strictEqual(cm.url, `/rest/socialActions/${encodeURIComponent(r.post_urn)}/comments`);
  assert.deepStrictEqual(JSON.parse(cm.body), { actor: 'urn:li:person:abc123', object: r.post_urn, message: { text: 'Enlace: https://example.com' } });
  assert.strictEqual(store.readJson('api-version.json').version, '202610');
});

test('image, multi-image, document and poll posts', async () => {
  const img = path.join(home, 'a.png'); fs.writeFileSync(img, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const pdf = path.join(home, 'deck.pdf'); fs.writeFileSync(pdf, '%PDF-1.4');
  calls.length = 0;

  await li.createPost({ text: 'img', images: [img], alt_texts: ['alt'] });
  let body = JSON.parse(calls.filter((c) => c.url === '/rest/posts').at(-1).body);
  assert.deepStrictEqual(body.content, { media: { id: 'urn:li:image:IMG1', altText: 'alt' } });
  assert.ok(calls.some((c) => c.url === '/upload/img' && c.method === 'PUT'));

  await li.createPost({ text: 'multi', images: [img, img] });
  body = JSON.parse(calls.filter((c) => c.url === '/rest/posts').at(-1).body);
  assert.strictEqual(body.content.multiImage.images.length, 2);

  await li.createPost({ text: 'doc', document: pdf, document_title: 'Mi guía' });
  body = JSON.parse(calls.filter((c) => c.url === '/rest/posts').at(-1).body);
  assert.deepStrictEqual(body.content, { media: { id: 'urn:li:document:DOC1', title: 'Mi guía' } });

  await li.createPost({ text: 'poll', poll_question: '¿Cuál?', poll_options: ['A', 'B'] });
  body = JSON.parse(calls.filter((c) => c.url === '/rest/posts').at(-1).body);
  assert.deepStrictEqual(body.content.poll, { question: '¿Cuál?', options: [{ text: 'A' }, { text: 'B' }], settings: { duration: 'THREE_DAYS' } });

  await assert.rejects(li.createPost({ text: 'x', images: [img], document: pdf }), /only one of/);
});

test('queue: publishes only due posts, records history, metrics report', async () => {
  const past = store.addToQueue({ text: 'Post antiguo\n\n¿Y tú?', publish_at: new Date(Date.now() - 60000).toISOString(), tags: ['liderazgo'] });
  const future = store.addToQueue({ text: 'Post futuro', publish_at: new Date(Date.now() + 3600000).toISOString() });
  const r = await publishDue();
  assert.strictEqual(r.published, 1);
  const q = store.loadQueue();
  assert.strictEqual(q.find((x) => x.id === past.id).status, 'published');
  assert.strictEqual(q.find((x) => x.id === future.id).status, 'scheduled');

  store.logMetrics(past.id, { impressions: 1500, reactions: 40, comments: 12 });
  const rep = performanceReport();
  assert.strictEqual(rep.posts_with_metrics, 1);
  assert.strictEqual(rep.by_tag[0].key, 'liderazgo');
});

test('expired token is refused before calling LinkedIn', async () => {
  const saved = process.env.LINKEDIN_ACCESS_TOKEN;
  delete process.env.LINKEDIN_ACCESS_TOKEN;
  store.saveCredentials({ access_token: 'old', expires_at: new Date(Date.now() - 1000).toISOString() });
  await assert.rejects(li.createPost({ text: 'hola' }), /EXPIRED/);
  process.env.LINKEDIN_ACCESS_TOKEN = '${user_config.access_token}'; // unset plugin option
  assert.strictEqual(store.loadCredentials().source, 'file');
  process.env.LINKEDIN_ACCESS_TOKEN = saved;
});

test('MCP server speaks JSON-RPC over stdio', async () => {
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: process.env });
  const out = [];
  let buf = '';
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { out.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  const send = (m) => p.stdin.write(JSON.stringify(m) + '\n');
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'linkedin_check_post', arguments: { text: 'Hola (mundo)' } } });
  send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'linkedin_publish_post', arguments: { text: 'Desde MCP' } } });
  await new Promise((r) => { const t = setInterval(() => { if (out.length >= 4) { clearInterval(t); r(); } }, 20); });
  p.kill();
  const byId = Object.fromEntries(out.map((m) => [m.id, m]));
  assert.strictEqual(byId[1].result.serverInfo.name, 'linkedin-autopilot');
  assert.ok(byId[2].result.tools.length >= 12);
  assert.ok(byId[2].result.tools.every((t) => t.inputSchema && t.inputSchema.type === 'object'));
  assert.match(byId[3].result.content[0].text, /Hola \\\\\(mundo\\\\\)/);
  assert.match(byId[4].result.content[0].text, /urn:li:share:/);
  assert.ok(!byId[4].result.isError);
});
