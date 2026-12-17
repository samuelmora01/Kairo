'use strict';

// End-to-end tests against a fake LinkedIn API. Run: npm test

const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'li-autopilot-'));
process.env.LINKEDIN_AUTOPILOT_HOME = home;
process.env.LINKEDIN_ACCESS_TOKEN = 'test-token-0123456789abcdefghijklmnop';
process.env.LINKEDIN_MEDIA_WAIT_MS = '3000';
process.env.LINKEDIN_COMMENT_WAITS_MS = '5,5';
process.env.LINKEDIN_POLL_MS = '10';
process.env.LINKEDIN_BACKOFF_MS = '1';

const calls = [];
const NEWEST_SUPPORTED = '202610';
const mode = { analytics403: false, comment404: 0, restPosts403: false, restComments403: false, fail503Once: false };
let server;
let shareN = 0;

function startFake() {
  return new Promise((resolve) => {
    server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const buf = Buffer.concat(chunks);
        const body = buf.toString('utf8');
        calls.push({ method: req.method, url: req.url, headers: req.headers, body, bytes: buf.length });
        const base = `http://127.0.0.1:${server.address().port}`;
        const json = (status, obj, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(obj ? JSON.stringify(obj) : ''); };
        if (req.headers.authorization !== 'Bearer test-token-0123456789abcdefghijklmnop') return json(401, { message: 'bad token' });
        if (mode.comment404 > 0 && req.method === 'POST' && req.url.includes('/socialActions/')) { mode.comment404--; return json(404, { message: "Unable to obtain activity for urn" }); }
        if (mode.fail503Once) { mode.fail503Once = false; return json(503, { message: 'try later' }); }
        if (req.url === '/v2/userinfo') return json(200, { sub: 'abc123', name: 'Test User', email: 't@example.com' });
        if (req.url.startsWith('/upload/')) return json(201, null, { etag: `etag-${req.url}` });
        if (req.url === '/v2/ugcPosts') return json(201, null, { 'x-restli-id': 'urn:li:ugcPost:555' });
        if (req.url === '/v2/assets?action=registerUpload') return json(200, { value: { asset: 'urn:li:digitalmediaAsset:A1', uploadMechanism: { 'com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest': { uploadUrl: `${base}/upload/legacy` } } } });
        if (req.url.startsWith('/v2/socialActions/')) return json(201, { id: '77' });
        if (req.url.startsWith('/rest/')) {
          const v = req.headers['linkedin-version'];
          if (!v || v > NEWEST_SUPPORTED) return json(426, { message: `Requested version ${v} is not active`, code: 'NONEXISTENT_VERSION' });
          if (req.headers['x-restli-protocol-version'] !== '2.0.0') return json(400, { message: 'missing restli header' });
          if (req.url === '/rest/images?action=initializeUpload') return json(200, { value: { uploadUrl: `${base}/upload/img`, image: 'urn:li:image:IMG1' } });
          if (req.url === '/rest/documents?action=initializeUpload') return json(200, { value: { uploadUrl: `${base}/upload/doc`, document: 'urn:li:document:DOC1' } });
          if (req.url === '/rest/videos?action=initializeUpload') {
            const size = JSON.parse(body).initializeUploadRequest.fileSizeBytes;
            return json(200, { value: { video: 'urn:li:video:V1', uploadToken: '', uploadInstructions: [{ firstByte: 0, lastByte: 4, uploadUrl: `${base}/upload/v1` }, { firstByte: 5, lastByte: size - 1, uploadUrl: `${base}/upload/v2` }] } });
          }
          if (req.url === '/rest/videos?action=finalizeUpload') return json(200, {});
          if (req.method === 'GET' && req.url.startsWith('/rest/images/')) return json(403, { message: 'w_member_social cannot GET images' });
          if (req.method === 'GET' && (req.url.startsWith('/rest/documents/') || req.url.startsWith('/rest/videos/'))) return json(200, { status: 'AVAILABLE' });
          if (req.url === '/rest/posts' && req.method === 'POST') {
            if (mode.restPosts403) return json(403, { message: 'Not enough permissions to access: partnerApiPostsExternal.CREATE' });
            return json(201, null, { 'x-restli-id': `urn:li:share:${7000 + ++shareN}` });
          }
          if (req.url.startsWith('/rest/socialActions/') && req.method === 'POST') {
            if (mode.restComments403) return json(403, { message: 'needs w_member_social_feed' });
            return json(201, null, { 'x-restli-id': 'urn:li:comment:(urn:li:activity:1,99)' });
          }
          if (req.url.startsWith('/rest/posts/') && req.method === 'DELETE') return json(204, null);
          if (req.url.startsWith('/rest/memberCreatorPostAnalytics?')) {
            if (mode.analytics403) return json(403, { message: 'Not enough permissions to access: memberCreatorPostAnalytics' });
            const q = new URL(req.url, base).searchParams;
            const id = Number((q.get('entity').match(/(\d+)\)$/) || [])[1] || 0);
            const base10 = { IMPRESSION: 1000, MEMBERS_REACHED: 600, REACTION: 30, COMMENT: 4, RESHARE: 2 }[q.get('queryType')];
            return json(200, { elements: [{ count: base10 + (id % 7), metricType: q.get('queryType'), targetEntity: { share: 'x' } }], paging: { count: 10, start: 0 } });
          }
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
const planner = require('../lib/planner');
const { publishDue } = require('../lib/scheduler');
const { performanceReport } = require('../lib/report');
const { makeCarousel } = require('../lib/carousel');
const { importArchive } = require('../lib/archive');
const system = require('../lib/system');

const lastPostBody = () => JSON.parse(calls.filter((c) => c.url === '/rest/posts').at(-1).body);
const reset = () => { store.saveQueue([]); store.writeJson('history.json', []); store.writeJson('alerts.json', []); };

test.before(startFake);
test.after(() => server.close());

test('little text: escapes reserved chars, keeps hashtags and mentions', () => {
  assert.strictEqual(text.escapeLittleText('a (b) [c] *d* _e_ ~f~ <g> {h} |i| @j \\k'), 'a \\(b\\) \\[c\\] \\*d\\* \\_e\\_ \\~f\\~ \\<g\\> \\{h\\} \\|i\\| \\@j \\\\k');
  assert.strictEqual(text.formatCommentary('Hola #MarcaPersonal (test)'), 'Hola {hashtag|\\#|MarcaPersonal} \\(test\\)');
  assert.strictEqual(text.formatCommentary('Gracias @[Ana López](urn:li:person:x1Y2)!'), 'Gracias @[Ana López](urn:li:person:x1Y2)!');
  assert.strictEqual(text.formatCommentary('#uno y #dos_tres'), '{hashtag|\\#|uno} y {hashtag|\\#|dos\\_tres}');
  assert.strictEqual(text.formatCommentary('C# y URL https://x.com/#frag'), 'C\\# y URL https://x.com/\\#frag');
});

test('post score rewards the playbook and punishes links, bait and filler', () => {
  const good = text.lintPost('Perdí a mi mayor cliente en 2024. Fue culpa mía.\n\nTe cuento qué pasó:\n\n' + 'Durante meses respondí tarde, prometí plazos imposibles y nunca pregunté qué le preocupaba de verdad.\n\n'.repeat(6) + 'La lección: escucha antes de prometer.\n\n¿Qué señal ignoraste tú alguna vez con un cliente?');
  assert.ok(good.score >= 85, JSON.stringify(good));
  const bad = text.lintPost('Hoy quiero compartir algo. En el mundo actual todo cambia, es un game-changer. Comenta SI si estás de acuerdo https://x.com #a #b #c #d');
  assert.ok(bad.score < 50, JSON.stringify(bad));
  assert.ok(bad.warnings.some((w) => /link/.test(w)));
  assert.ok(bad.warnings.some((w) => /bait/i.test(w)));
  assert.ok(bad.warnings.some((w) => /AI-written/.test(w)));
  assert.throws(() => text.validateCommentary('a'.repeat(3001)), /3000/);
});

test('version candidates walk back from last month', () => {
  assert.deepStrictEqual(li.candidateVersions(new Date('2026-12-15T00:00:00Z')).slice(0, 3), ['202611', '202610', '202609']);
  assert.strictEqual(li.candidateVersions(new Date('2027-01-10T00:00:00Z'))[0], '202612');
});

test('text post: version fallback, headers, body shape, first comment', async () => {
  store.writeJson('api-version.json', { version: '202611', checked_at: '2000-01-01T00:00:00Z' });
  calls.length = 0;
  const r = await li.createPost({ text: 'Lección de hoy (importante) #liderazgo\n\n¿Qué opinas?', first_comment: 'Enlace: https://example.com' });
  assert.match(r.post_urn, /^urn:li:share:\d+$/);
  assert.strictEqual(r.api, 'rest 202610');
  assert.strictEqual(r.first_comment.ok, true);
  const posts = calls.filter((c) => c.url === '/rest/posts');
  assert.strictEqual(posts[0].headers['linkedin-version'], '202611');
  const body = lastPostBody();
  assert.strictEqual(body.author, 'urn:li:person:abc123');
  assert.strictEqual(body.commentary, 'Lección de hoy \\(importante\\) {hashtag|\\#|liderazgo}\n\n¿Qué opinas?');
  assert.deepStrictEqual(body.distribution, { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] });
  const cm = calls.find((c) => c.url.startsWith('/rest/socialActions/'));
  assert.deepStrictEqual(JSON.parse(cm.body), { actor: 'urn:li:person:abc123', object: r.post_urn, message: { text: 'Enlace: https://example.com' } });
  assert.strictEqual(store.readJson('api-version.json').version, '202610');
});

test('media: image (no forbidden GET), multi-image, document, video, poll, article thumbnail', async () => {
  const img = path.join(home, 'a.png'); fs.writeFileSync(img, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const pdf = path.join(home, 'deck.pdf'); fs.writeFileSync(pdf, '%PDF-1.4');
  const mp4 = path.join(home, 'clip.mp4'); fs.writeFileSync(mp4, Buffer.alloc(12, 7));
  calls.length = 0;

  await li.createPost({ text: 'img', images: [img], alt_texts: ['alt'] });
  assert.deepStrictEqual(lastPostBody().content, { media: { id: 'urn:li:image:IMG1', altText: 'alt' } });
  assert.ok(!calls.some((c) => c.method === 'GET' && c.url.startsWith('/rest/images/')), 'must not GET /rest/images with w_member_social');

  await li.createPost({ text: 'multi', images: [img, img] });
  assert.strictEqual(lastPostBody().content.multiImage.images.length, 2);

  await li.createPost({ text: 'doc', document: pdf, document_title: 'Mi guía' });
  assert.deepStrictEqual(lastPostBody().content, { media: { id: 'urn:li:document:DOC1', title: 'Mi guía' } });

  await li.createPost({ text: 'video', video: mp4, video_title: 'Clip' });
  assert.deepStrictEqual(lastPostBody().content, { media: { id: 'urn:li:video:V1', title: 'Clip' } });
  const fin = JSON.parse(calls.find((c) => c.url === '/rest/videos?action=finalizeUpload').body);
  assert.deepStrictEqual(fin.finalizeUploadRequest.uploadedPartIds, ['etag-/upload/v1', 'etag-/upload/v2']);
  assert.strictEqual(calls.find((c) => c.url === '/upload/v2').bytes, 7);

  await li.createPost({ text: 'poll', poll_question: '¿Cuál?', poll_options: ['A', 'B'] });
  assert.deepStrictEqual(lastPostBody().content.poll, { question: '¿Cuál?', options: [{ text: 'A' }, { text: 'B' }], settings: { duration: 'THREE_DAYS' } });

  await li.createPost({ text: 'art', article_url: 'https://e.com', article_title: 'T', article_thumbnail: img });
  assert.deepStrictEqual(lastPostBody().content, { article: { source: 'https://e.com', title: 'T', thumbnail: 'urn:li:image:IMG1' } });

  await assert.rejects(li.createPost({ text: 'x', images: [img], document: pdf }), /only one of/);
  await assert.rejects(li.createPost({ text: 'x', images: ['/nope.png'] }), /not found/);
});

test('falls back to legacy endpoints when /rest is forbidden for the app', async () => {
  mode.restPosts403 = true; mode.restComments403 = true;
  calls.length = 0;
  const r = await li.createPost({ text: 'Hola (sin escapar en legacy)', first_comment: 'link' });
  assert.strictEqual(r.post_urn, 'urn:li:ugcPost:555');
  assert.strictEqual(r.api, 'v2 legacy');
  const ugc = JSON.parse(calls.find((c) => c.url === '/v2/ugcPosts').body);
  assert.strictEqual(ugc.specificContent['com.linkedin.ugc.ShareContent'].shareCommentary.text, 'Hola (sin escapar en legacy)');
  assert.ok(calls.some((c) => c.url.startsWith('/v2/socialActions/')), 'comment fell back to v2');
  await assert.rejects(li.createPost({ text: 'poll', poll_question: 'q', poll_options: ['a', 'b'] }), /legacy/);
  mode.restPosts403 = false; mode.restComments403 = false;
});

test('retries 5xx with backoff', async () => {
  mode.fail503Once = true;
  const r = await li.whoami();
  assert.strictEqual(r.person_urn, 'urn:li:person:abc123');
});

test('timezones: zoned → UTC across DST, ISO with offset', () => {
  assert.strictEqual(planner.zonedToUtc(2026, 1, 15, 8, 0, 'Europe/Madrid').toISOString(), '2026-01-15T07:00:00.000Z');
  assert.strictEqual(planner.zonedToUtc(2026, 7, 15, 8, 0, 'Europe/Madrid').toISOString(), '2026-07-15T06:00:00.000Z');
  assert.strictEqual(planner.zonedToUtc(2026, 7, 15, 8, 0, 'America/Bogota').toISOString(), '2026-07-15T13:00:00.000Z');
  assert.strictEqual(planner.isoWithOffset(new Date('2026-01-15T07:00:00Z'), 'Europe/Madrid'), '2026-01-15T08:00:00+01:00');
});

test('slot suggestions respect days, slots and the minimum gap', () => {
  reset();
  planner.saveSettings({ timezone: 'Europe/Madrid', slots: ['08:00', '12:15'], days: [2, 3, 4], min_gap_hours: 18 });
  const slots = planner.suggestSlots(3, { from: new Date('2026-12-14T10:00:00Z') }); // Monday
  assert.strictEqual(slots.length, 3);
  for (let i = 1; i < slots.length; i++) assert.ok(new Date(slots[i].publish_at) - new Date(slots[i - 1].publish_at) >= 18 * 3600000);
  assert.ok(slots.every((s) => [2, 3, 4].includes(planner.localParts(new Date(s.publish_at), 'Europe/Madrid').dow)));
  assert.strictEqual(slots[0].publish_at, '2026-12-15T08:00:00+01:00');
});

test('slot suggestions fill the nearest weeks first and skip holidays', () => {
  reset();
  planner.saveSettings({ timezone: 'America/Bogota', slots: ['07:30'], days: [4, 2, 6, 1], min_gap_hours: 48, posts_per_week: 2 });
  const slots = planner.suggestSlots(4, { from: new Date('2026-12-15T15:00:00Z') }); // Tue
  const dates = slots.map((s) => s.publish_at.slice(0, 10));
  assert.ok(!dates.includes('2026-12-24') && !dates.includes('2026-12-31'), dates.join());
  assert.strictEqual(dates[0], '2026-12-17');
  assert.ok(new Date(slots[1].publish_at) - new Date(slots[0].publish_at) < 7 * 86400000, 'second post in the first week, not weeks later');
  planner.saveSettings({ posts_per_week: 3, skip_dates: ['12-24', '12-25', '12-31', '01-01'] });
});

test('duplicate detection blocks near-identical posts', () => {
  reset();
  const base = 'Perdí a mi mayor cliente porque respondía tarde y prometía plazos imposibles. La lección fue escuchar antes de prometer.';
  store.addToQueue({ text: base, publish_at: new Date(Date.now() + 86400000).toISOString() });
  assert.ok(planner.findDuplicate(base.replace('mayor', 'principal')));
  assert.strictEqual(planner.findDuplicate('Un tema completamente distinto sobre contratación de talento técnico en startups pequeñas.'), null);
});

test('queue: publishes due posts one per run, reschedules very late ones, logs metrics', async () => {
  reset();
  planner.saveSettings({ max_late_hours: 3, min_gap_hours: 1, days: [0, 1, 2, 3, 4, 5, 6] });
  const due = store.addToQueue({ text: 'Post a tiempo\n\n¿Y tú?', publish_at: new Date(Date.now() - 60000).toISOString(), tags: ['liderazgo'] });
  const late = store.addToQueue({ text: 'Post muy atrasado', publish_at: new Date(Date.now() - 10 * 3600000).toISOString() });
  const future = store.addToQueue({ text: 'Post futuro', publish_at: new Date(Date.now() + 3600000 * 30).toISOString() });
  const r = await publishDue();
  assert.strictEqual(r.published, 1);
  const q = Object.fromEntries(store.loadQueue().map((x) => [x.id, x]));
  assert.strictEqual(q[due.id].status, 'published');
  assert.strictEqual(q[late.id].status, 'scheduled');
  assert.ok(new Date(q[late.id].publish_at) > new Date(), 'late post moved to the future');
  assert.strictEqual(q[future.id].status, 'scheduled');
  assert.ok(system.takeAlerts().some((a) => /late/.test(a.message)));

  store.logMetrics(due.id, { impressions: 1500, reactions: 40, comments: 12 });
  const rep = performanceReport();
  assert.strictEqual(rep.posts_with_metrics, 1);
  assert.strictEqual(rep.by_tag[0].key, 'liderazgo');
});

test('cloud autopilot: relative media, follow-up comments, schedule CLI, init-cloud', async () => {
  reset();
  planner.saveSettings({ max_late_hours: 3, min_gap_hours: 1, days: [0, 1, 2, 3, 4, 5, 6], self_comments: true });
  // a carousel stored inside the data folder, referenced by a relative path (as in a git repo)
  fs.mkdirSync(path.join(home, 'media'), { recursive: true });
  require('../lib/carousel').makeCarousel([{ title: 'Comandos de Git' }, { title: 'git switch', body: 'Cambia de rama' }], { output: path.join(home, 'media', 'git.pdf') });
  const item = store.addToQueue({ text: 'Comandos de Git que uso cada día\n\n¿Cuál usas más?', document: 'media/git.pdf', document_title: 'Git', publish_at: new Date(Date.now() - 60000).toISOString(), follow_up_comment: 'Bonus: git switch - vuelve a la rama anterior.', follow_up_after_minutes: 0 });
  calls.length = 0;
  const r1 = await publishDue();
  assert.strictEqual(r1.published, 1, JSON.stringify(r1));
  assert.ok(calls.some((c) => c.url.includes('initializeUpload')), 'document uploaded from the relative path');
  const h = store.loadHistory().find((x) => x.local_id === item.id);
  assert.strictEqual(h.follow_up.status, 'pending');
  const r2 = await publishDue({ now: new Date(Date.now() + 1000) });
  assert.strictEqual(r2.follow_up_comments.length, 1);
  assert.ok(r2.follow_up_comments[0].ok);
  assert.strictEqual(store.loadHistory().find((x) => x.local_id === item.id).follow_up.status, 'done');
  const r3 = await publishDue({ now: new Date(Date.now() + 2000) });
  assert.strictEqual(r3.follow_up_comments.length, 0, 'follow-up posted once');

  // schedule CLI refuses low scores and missing media, queues good posts
  const cli = path.join(__dirname, '..', 'cli.js');
  const run = (args) => new Promise((res) => require('node:child_process').execFile(process.execPath, [cli, ...args], { env: process.env }, (err, out, errOut) => res({ code: err ? err.code : 0, out, errOut })));
  const spec = path.join(home, 'week.json');
  fs.writeFileSync(spec, JSON.stringify([{ text: 'x', publish_at: new Date(Date.now() + 86400000).toISOString() }]));
  assert.notStrictEqual((await run(['schedule', spec, '--min-score', '85'])).code, 0);
  fs.writeFileSync(spec, JSON.stringify([{ text: '5 comandos de Docker que uso cada día\n\nImágenes, contenedores y logs.\n\n¿Cuál usas más?', document: 'media/missing.pdf', publish_at: new Date(Date.now() + 86400000).toISOString() }]));
  assert.match((await run(['schedule', spec])).errOut, /Media not found/);
  fs.writeFileSync(spec, JSON.stringify([{ text: '5 comandos de Docker que uso cada día\n\nImágenes, contenedores y logs.\n\n¿Cuál usas más?', document: 'media/git.pdf', publish_at: new Date(Date.now() + 86400000).toISOString() }]));
  const ok = await run(['schedule', spec, '--min-score', '60']);
  assert.strictEqual(ok.code, 0, ok.errOut);
  assert.strictEqual(JSON.parse(ok.out)[0].cadence_warning, null, 'a post does not conflict with itself');
  assert.strictEqual(store.loadQueue().filter((x) => x.status === 'scheduled').length, 1);

  // token-check fails when the env token is about to expire
  const tc = await new Promise((res) => require('node:child_process').execFile(process.execPath, [cli, 'token-check'], { env: { ...process.env, LINKEDIN_TOKEN_EXPIRES_AT: new Date(Date.now() + 2 * 86400000).toISOString() } }, (err) => res(err ? err.code : 0)));
  assert.strictEqual(tc, 1);

  // init-cloud builds the private data repo, never copying the token
  store.saveCredentials({ access_token: 'secret-token-0123456789abcdefghijklmnop' });
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'li-cloud-'));
  const ic = require('../lib/cloud').initCloud({ dir: repo, dataRepo: 'me/li-data', timezone: 'America/Bogota' });
  assert.ok(fs.existsSync(path.join(repo, '.github/workflows/kairo.yml')));
  assert.match(fs.readFileSync(path.join(repo, 'WEEKLY_WRITER.md'), 'utf8'), /me\/li-data/);
  assert.ok(ic.copied_from_local_data.includes('history.json'));
  assert.ok(!fs.existsSync(path.join(repo, 'data', 'credentials.json')));
  const all = fs.readdirSync(repo, { recursive: true }).map((f) => path.join(repo, f)).filter((f) => fs.statSync(f).isFile());
  assert.ok(all.every((f) => !fs.readFileSync(f, 'utf8').includes('secret-token')), 'token never written');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(repo, 'data/settings.json'), 'utf8')).timezone, 'America/Bogota');
  fs.unlinkSync(store.file('credentials.json'));
});

test('expired token is refused before calling LinkedIn', async () => {
  const saved = process.env.LINKEDIN_ACCESS_TOKEN;
  delete process.env.LINKEDIN_ACCESS_TOKEN;
  store.saveCredentials({ access_token: 'old-token-0123456789abcdefghijklmnopq', expires_at: new Date(Date.now() - 1000).toISOString() });
  await assert.rejects(li.createPost({ text: 'hola' }), /EXPIRED/);
  process.env.LINKEDIN_ACCESS_TOKEN = '${user_config.access_token}'; // unset plugin option
  assert.strictEqual(store.loadCredentials().source, 'file');
  process.env.LINKEDIN_ACCESS_TOKEN = saved;
});

test('carousel PDF: valid structure, pages, accents', () => {
  const out = path.join(home, 'c.pdf');
  const r = makeCarousel([
    { title: '5 errores que cometí (y cómo evitarlos)', body: 'Lo que aprendí →' },
    { title: 'Delegar', body: ['Uno', 'Dos', 'Tres'] },
    { title: '¿Cuál te pasó?', body: 'Guárdalo 🚀', kind: 'cta' },
  ], { output: out, author_name: 'Nombre Apellido', swipe_label: 'Desliza »', theme: 'dark' });
  assert.strictEqual(r.pages, 3);
  const pdf = fs.readFileSync(out, 'latin1');
  assert.ok(pdf.startsWith('%PDF-1.4'));
  assert.ok(pdf.trimEnd().endsWith('%%EOF'));
  assert.strictEqual((pdf.match(/\/Type \/Page /g) || []).length, 3);
  const xref = Number(/startxref\n(\d+)/.exec(pdf)[1]);
  assert.strictEqual(pdf.slice(xref, xref + 4), 'xref');
  assert.ok(r.warnings.some((w) => /emoji/i.test(w)));
  try { // render check when poppler is installed
    const info = execFileSync('pdfinfo', [out], { encoding: 'utf8' });
    assert.match(info, /Pages:\s+3/);
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  assert.throws(() => makeCarousel([{ title: 'solo' }]), /at least 2/);
});

test('imports LinkedIn data export (Shares.csv) into history and voice samples', () => {
  reset();
  const csv = '﻿Date,ShareLink,ShareCommentary,SharedUrl,MediaUrl,Visibility\n' +
    '2025-03-01 09:00:00,https://www.linkedin.com/feed/update/urn:li:share:1,"Mi primer post largo, con ""comillas"" y\nvarias líneas que cuentan una historia completa.",,,MEMBER_NETWORK\n' +
    '2025-04-01 09:00:00,https://www.linkedin.com/feed/update/urn:li:share:2,"Corto",,,MEMBER_NETWORK\n';
  const f = path.join(home, 'Shares.csv'); fs.writeFileSync(f, csv);
  const r = importArchive(home);
  assert.strictEqual(r.found, 1);
  assert.strictEqual(r.added_to_history, 1);
  assert.match(fs.readFileSync(r.voice_file, 'utf8'), /""?comillas/);
  assert.strictEqual(importArchive(f).added_to_history, 0, 'idempotent');
});

test('training: lessons and hand-added past posts feed the report', () => {
  const store = require('../lib/store');
  const { performanceReport } = require('../lib/report');
  const a = store.addLesson({ kind: 'works', text: 'Historias con un número real en la primera línea', evidence: 'post 1: 12k' });
  const b = store.addLesson({ kind: 'works', text: 'historias con un número real  en la primera línea', evidence: 'post 2: 9k' });
  assert.ok(b.duplicate);
  assert.match(store.loadLessons().find((l) => l.id === a.id).evidence, /12k \| post 2/);
  assert.throws(() => store.addLesson({ kind: 'nope', text: 'x' }), /kind/);
  const p1 = store.addPastPost({ text: 'Ayer cerré mi primer cliente con un mensaje de 3 líneas. Esto fue lo que escribí…', published_at: '2026-11-03T08:30:00-05:00', format: 'text', tags: ['ventas'], metrics: { impressions: 12000, reactions: 210, comments: 40 } });
  store.addPastPost({ text: 'Undated post with no exact day but real numbers anyway, kept for the report.', metrics: { impressions: 900 } });
  assert.throws(() => store.addPastPost({ text: 'Ayer cerré mi primer cliente con un mensaje de 3 líneas. Esto fue lo que escribí…' }), /already/);
  const r = performanceReport();
  assert.ok(r.top_hooks.some((h) => h.impressions === 12000));
  assert.ok(r.by_weekday.every((g) => g.key !== 'undefined'));
  assert.ok(r.lessons.some((l) => l.startsWith('[works]')));
  assert.ok(p1.local_id.startsWith('past-'));
  const pack = path.join(home, 'pack.json');
  fs.writeFileSync(pack, JSON.stringify({ profile_md: '# Perfil\n', lessons: [{ kind: 'style', text: 'Corto y útil' }], past_posts: [{ text: 'Si estás empezando, estos comandos de Git te salvan la vida cada día.', published_at: '2026-03-16', format: 'image', result: 'ÉXITO', impressions: 20000 }] }));
  const { importTraining } = require('../lib/training');
  const t1 = importTraining(pack);
  assert.deepStrictEqual([t1.lessons_added, t1.posts_added, t1.errors.length], [1, 1, 0]);
  const t2 = importTraining(pack);
  assert.deepStrictEqual([t2.lessons_added, t2.lessons_already_known, t2.posts_already_known], [0, 1, 1]);
  assert.match(t2.profile, /up to date/);
  assert.match(fs.readFileSync(path.join(home, 'voice-samples.md'), 'utf8'), /comandos de Git/);
  const caption = '5 comandos de Docker que uso cada día 🐳\n\nCrear imágenes, levantar contenedores y ver logs.\n\n¿Cuál usas más?';
  assert.ok(text.lintPost(caption, { format: 'image' }).score > text.lintPost(caption).score, 'short captions are fine on visual posts');
  assert.ok(text.lintPost('**Negrita** que LinkedIn no pinta, con una pregunta al final?').warnings.some((w) => /Markdown bold/.test(w)));
  store.removeLesson(a.id);
  assert.strictEqual(store.loadLessons().length, 1);
});

test('scheduler launcher finds the plugin and runs the CLI', async () => {
  const launcher = system.writeLauncher();
  // async: the fake API lives in this process and must keep serving
  const out = await new Promise((resolve, reject) => require('node:child_process').execFile(process.execPath, [launcher, 'status'], { encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home } }, (e, so) => (e ? reject(e) : resolve(so))));
  assert.match(out, /"connection"/);
  assert.match(out, /Test User/);
});

test('MCP server speaks JSON-RPC over stdio', async () => {
  reset();
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: process.env });
  const out = [];
  let buf = '';
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { out.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  const send = (m) => p.stdin.write(JSON.stringify(m) + '\n');
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'linkedin_check_post', arguments: { text: 'Hola (mundo)' } } });
  send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'linkedin_publish_post', arguments: { text: 'Desde MCP con un texto único 12345' } } });
  send({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'linkedin_publish_post', arguments: { text: 'Desde MCP con un texto único 12345' } } });
  send({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'nope', arguments: {} } });
  await new Promise((r) => { const t = setInterval(() => { if (out.length >= 6) { clearInterval(t); r(); } }, 20); });
  p.kill();
  const byId = Object.fromEntries(out.map((m) => [m.id, m]));
  assert.strictEqual(byId[1].result.serverInfo.name, 'kairo');
  const names = byId[2].result.tools.map((t) => t.name);
  for (const n of ['linkedin_setup', 'linkedin_profile', 'linkedin_import_analytics', 'linkedin_init_cloud', 'linkedin_import_training', 'linkedin_learn', 'linkedin_add_past_post', 'linkedin_make_carousel', 'linkedin_settings', 'linkedin_insights', 'linkedin_fetch_metrics', 'linkedin_render_design', 'linkedin_job_application', 'linkedin_doctor', 'linkedin_import_archive', 'linkedin_install_scheduler']) assert.ok(names.includes(n), n);
  assert.ok(JSON.stringify(byId[2].result.tools).length < 20000, 'tool list stays small: it is loaded in every session');
  assert.ok(byId[2].result.tools.every((t) => t.inputSchema && t.inputSchema.type === 'object'));
  assert.match(byId[3].result.content[0].text, /"score"/);
  assert.match(byId[4].result.content[0].text, /urn:li:share:/);
  assert.ok(byId[5].result.isError, 'duplicate blocked');
  assert.match(byId[5].result.content[0].text, /similar/);
  assert.ok(byId[6].error);
});

// ---------- analytics export (.xlsx) and infographic ----------
const zlib = require('node:zlib');
function makeXlsx(sheets) { // sheets: [{ name, rows: [[...]] }] → minimal xlsx with inline strings
  const files = {};
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  files['[Content_Types].xml'] = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>';
  files['xl/workbook.xml'] = `<?xml version="1.0"?><workbook xmlns:r="r"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`;
  files['xl/_rels/workbook.xml.rels'] = `<?xml version="1.0"?><Relationships>${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`;
  sheets.forEach((s, i) => {
    const col = (c) => String.fromCharCode(65 + c);
    files[`xl/worksheets/sheet${i + 1}.xml`] = `<?xml version="1.0"?><worksheet><sheetData>${s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => v === '' || v == null ? '' : typeof v === 'number' ? `<c r="${col(ci)}${ri + 1}"><v>${v}</v></c>` : `<c r="${col(ci)}${ri + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
  });
  const locals = []; const central = []; let off = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content); const comp = zlib.deflateRawSync(raw); const nb = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nb, comp); central.push(ch, nb); off += 30 + nb.length + comp.length;
  }
  const cd = Buffer.concat(central); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('analytics export: reads xlsx, matches history by URL, adds new posts, idempotent', () => {
  reset();
  const { readXlsx } = require('../lib/xlsx');
  const { importAnalytics } = require('../lib/analytics');
  store.addPastPost({ text: 'Comandos de Claude Code que uso', published_at: '2026-03-10', url: 'https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000001/' });
  const file = path.join(os.tmpdir(), `la-test-${process.pid}.xlsx`);
  fs.writeFileSync(file, makeXlsx([
    { name: 'DESCUBRIMIENTO', rows: [['Rendimiento general', ''], ['Impresiones', 5000], ['Miembros alcanzados', 2100]] },
    { name: 'PUBLICACIONES PRINCIPALES', rows: [
      ['Publicaciones principales por interacción', '', '', '', 'Publicaciones principales por impresiones'],
      ['URL de la publicación', 'Fecha de publicación de la entrada', 'Interacciones', '', 'URL de la publicación', 'Fecha de publicación de la entrada', 'Impresiones'],
      ['https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000001', '10/03/2026', 120, '', 'https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000001', '10/03/2026', 4000],
      ['https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000002', '05/04/2026', 15, '', 'https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000002', '05/04/2026', 900],
    ] },
  ]));
  const sheets = readXlsx(file);
  assert.strictEqual(sheets.length, 2);
  const r1 = importAnalytics(file);
  assert.strictEqual(r1.posts_in_export, 2);
  assert.strictEqual(r1.updated, 1);
  assert.strictEqual(r1.added_without_text, 1);
  const h = store.loadHistory();
  const known = h.find((p) => p.text.startsWith('Comandos'));
  assert.strictEqual(known.metrics.at(-1).impressions, 4000);
  assert.strictEqual(known.metrics.at(-1).engagements, 120);
  const added = h.find((p) => (p.url || '').includes('7300000000000000002'));
  assert.ok(added && added.published_at.startsWith('2026-04-05'), 'day-first date in Spanish export');
  const r2 = importAnalytics(file);
  assert.strictEqual(r2.added_without_text, 0);
  assert.strictEqual(store.loadHistory().length, h.length);
  assert.strictEqual(store.loadHistory().find((p) => p.text.startsWith('Comandos')).metrics.length, known.metrics.length, 'same numbers are not logged twice');
  fs.unlinkSync(file);
});

test('insights: an export dropped in inbox is imported and INSIGHTS.md says what works, by day and hour', () => {
  reset();
  const ins = require('../lib/insights');
  fs.writeFileSync(store.file('profile.md'), '# Perfil\nIdioma: español\n');
  const days = ['2026-03-07T17:00:00Z', '2026-03-14T17:00:00Z', '2026-03-21T17:00:00Z', '2026-03-10T12:00:00Z', '2026-03-17T12:00:00Z', '2026-03-24T12:00:00Z'];
  days.forEach((d, i) => store.addPastPost({ text: `Post número ${i} que habla sobre ${i < 3 ? "git y ramas" : "teoria de redes"}`, published_at: d, tags: [i < 3 ? 'git' : 'teoria'], url: `https://www.linkedin.com/feed/update/urn:li:activity:73000000000000001${i}/`, metrics: { impressions: i < 3 ? 3000 + i : 80 + i } }));
  const inbox = store.file('inbox');
  fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, 'export.xlsx'), makeXlsx([
    { name: 'DESCUBRIMIENTO', rows: [['Impresiones', 9500], ['Miembros alcanzados', 4000]] },
    { name: 'PUBLICACIONES PRINCIPALES', rows: [
      ['Publicaciones principales por interacción', '', '', '', 'Publicaciones principales por impresiones'],
      ['URL de la publicación', 'Fecha de publicación de la entrada', 'Interacciones', '', 'URL de la publicación', 'Fecha de publicación de la entrada', 'Impresiones'],
      ['https://www.linkedin.com/feed/update/urn:li:activity:730000000000000010', '07/03/2026', 90, '', 'https://www.linkedin.com/feed/update/urn:li:activity:730000000000000010', '07/03/2026', 3500],
    ] },
  ]));
  const r = ins.processInbox();
  assert.strictEqual(r.imported.length, 1);
  assert.ok(!r.imported[0].error, r.imported[0].error);
  assert.ok(fs.existsSync(path.join(inbox, 'done', 'export.xlsx')) && !fs.existsSync(path.join(inbox, 'export.xlsx')), 'moved to done');
  const md = fs.readFileSync(store.file('INSIGHTS.md'), 'utf8');
  assert.match(md, /Qué funciona en tu LinkedIn/);
  assert.match(md, /3\.500/, 'uses the imported numbers');
  assert.match(md, /sábado/);
  assert.match(md, /## Horas/);
  assert.ok(r.best_topics.includes('git'));
  assert.ok(r.weak_topics.includes('teoria'));
  assert.ok(r.recommendations.some((x) => /sábado/.test(x)), 'recommends the best day');
  assert.strictEqual(ins.writeInsights().changed, false, 'same data, same file');
});

test('insights for a brand-new user: archive (text + hour, share ids) and export (numbers, activity ids) are joined by day', () => {
  reset();
  const ins = require('../lib/insights');
  fs.writeFileSync(store.file('profile.md'), '# Profile\n- Language: english\n');
  const empty = ins.buildInsights();
  assert.strictEqual(empty.lang, 'en');
  assert.match(empty.markdown, /No numbers yet[\s\S]*Get a copy of your data/, 'tells a new user how to feed it');
  // Data archive: Shares.csv in UTC with share URNs.
  const posts = [
    ['2026-03-07 13:05:00', 'Kubernetes explained with a pizza shop. Pods, nodes and services in plain words for beginners.', 3000],
    ['2026-03-14 13:40:00', 'Kubernetes mistakes I made in production and how to avoid every single one of them today.', 2800],
    ['2026-03-21 13:10:00', 'Kubernetes cheat sheet: the twenty commands that cover most of my daily work as an engineer.', 3500],
    ['2026-03-10 23:30:00', 'Some thoughts about motivation and discipline after a long week of meetings and deadlines.', 90],
    ['2026-03-17 23:15:00', 'More thoughts about motivation: why routines beat inspiration for most people in tech.', 70],
    ['2026-03-24 23:45:00', 'Motivation is overrated, a short reflection on habits and long-term careers in software.', 60],
  ];
  const dir = path.join(os.tmpdir(), `arch-${process.pid}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Shares.csv'), 'Date,ShareLink,ShareCommentary,SharedUrl,MediaUrl,Visibility\n' + posts.map(([d, t], i) => `${d},https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A74000000000000000${i}/,"${t}",,,MEMBER_NETWORK`).join('\n'));
  const xlsx = path.join(os.tmpdir(), `exp-${process.pid}.xlsx`);
  const rows = posts.map(([d, , imp], i) => { const [y, m, dd] = d.slice(0, 10).split('-'); return [`https://www.linkedin.com/feed/update/urn:li:activity:75000000000000000${i}`, `${+m}/${+dd}/${y}`, imp]; });
  fs.writeFileSync(xlsx, makeXlsx([{ name: 'TOP POSTS', rows: [['Top posts by impressions'], ['Post URL', 'Post publish date', 'Impressions'], ...rows] }]));
  // Export first, archive later (the order a real user may follow).
  const a = require('../lib/analytics').importAnalytics(xlsx);
  assert.strictEqual(a.added_without_text, 6);
  const r = require('../lib/archive').importArchive(dir);
  assert.strictEqual(r.matched_with_analytics, 6, 'numbers joined to the posts with text');
  const h = store.loadHistory();
  assert.strictEqual(h.length, 6, 'no duplicates left');
  assert.ok(h.every((x) => x.text && x.metrics.length && x.analytics_url && !x.time_unknown));
  // Importing the same export again matches by the remembered activity URL.
  const again = require('../lib/analytics').importAnalytics(xlsx);
  assert.strictEqual(again.added_without_text, 0);
  assert.strictEqual(again.updated, 6);
  planner.saveSettings({ timezone: 'America/Bogota' });
  const out = ins.buildInsights();
  assert.ok(out.best_topics.includes('kubernetes'), 'topics found in the text, no tags needed');
  assert.ok(out.weak_topics.includes('motivation'));
  planner.saveSettings({ timezone: 'America/Bogota' });
  const out2 = ins.buildInsights();
  assert.match(out2.markdown, /## Hours\n\n\| Hour \| Posts \| Median \|\n\|---\|---:\|---:\|\n\| 05:00–09:59 \| 3 \| 3,000 \|\n\| 18:00–22:59 \| 3 \| 70 \|/, 'hour ranges from the archive (UTC → Bogotá)');
  assert.ok(out.recommendations.some((x) => /Post between 05:00 and 09:59/.test(x)), out.recommendations.join(' / '));
  assert.match(out.markdown, /Only 6 posts|What does not/);
  fs.rmSync(dir, { recursive: true, force: true }); fs.unlinkSync(xlsx);
});

test('automatic statistics: the analytics API fills impressions daily within the call budget, and stops cleanly without permission', async () => {
  reset();
  const pa = require('../lib/postanalytics');
  const now = new Date('2026-12-20T12:00:00Z');
  store.recordPublished({ local_id: 'q1', post_urn: 'urn:li:share:7539031736245108736', url: 'https://www.linkedin.com/feed/update/urn:li:share:7539031736245108736/', text: 'A post published by the autopilot with enough text to count', tags: [] });
  const h0 = store.loadHistory(); h0[0].published_at = '2026-12-16T18:20:00Z'; store.writeJson('history.json', h0);
  store.addPastPost({ text: 'An old post imported from the data archive of the user', published_at: '2026-03-10T13:00:00Z', url: 'https://www.linkedin.com/feed/update/urn%3Ali%3AugcPost%3A7300000000000000003/' });
  store.addPastPost({ text: 'A post only known by its activity id from the analytics export', published_at: '2026-03-12T13:00:00Z', url: 'https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000009/' });
  assert.strictEqual(pa.entityParam('urn:li:ugcPost:1'), '(ugc:urn%3Ali%3AugcPost%3A1)');
  const before = calls.length;
  const r = await pa.fetchMetrics({ now });
  assert.strictEqual(r.updated, 2, JSON.stringify(r));
  assert.strictEqual(calls.length - before, 10, 'five metrics per post');
  assert.ok(calls.slice(before).every((c) => c.headers['x-restli-protocol-version'] === '2.0.0' && /queryType=(IMPRESSION|MEMBERS_REACHED|REACTION|COMMENT|RESHARE)&aggregation=TOTAL/.test(c.url)));
  const h = store.loadHistory();
  const recent = h.find((x) => x.local_id === 'q1');
  assert.deepStrictEqual(Object.keys(recent.metrics.at(-1)).sort(), ['at', 'comments', 'impressions', 'members_reached', 'reactions', 'reposts', 'source'].sort());
  assert.strictEqual(recent.metrics.at(-1).source, 'linkedin-api');
  assert.ok(fs.existsSync(store.file('INSIGHTS.md')), 'insights refreshed');
  const again = await pa.fetchMetrics({ now: new Date(now.getTime() + 3600000) });
  assert.strictEqual(again.updated, 0, 'not twice the same day');
  const tomorrow = await pa.fetchMetrics({ now: new Date(now.getTime() + 86400000), limit: 5 });
  assert.strictEqual(tomorrow.updated, 1, 'only the recent post is refreshed daily, within the budget');
  mode.analytics403 = true;
  store.recordPublished({ local_id: 'q2', post_urn: 'urn:li:share:7539031736245108999', text: 'Another post from the autopilot that has no numbers yet', tags: [] });
  const denied = await pa.fetchMetrics({ now: new Date(now.getTime() + 2 * 86400000) });
  assert.strictEqual(denied.enabled, false);
  assert.match(denied.error, /r_member_postAnalytics/);
  const n = calls.length;
  const skipped = await pa.fetchMetrics({ now: new Date(now.getTime() + 3 * 86400000) });
  assert.strictEqual(skipped.enabled, false);
  assert.strictEqual(calls.length, n, 'no calls while the permission is missing (retries weekly)');
  mode.analytics403 = false;
});

test('brief: one short text for the writer instead of the whole data folder', () => {
  reset();
  fs.writeFileSync(store.file('profile.md'), '# Perfil\nIdioma: español\nPilares: QA, Git\n');
  fs.writeFileSync(store.file('voice-samples.md'), '# Voice\n\n## A\n\n' + 'muestra larga '.repeat(200) + '\n\n## B\n\notra\n\n## C\n\ntercera\n\n## D\n\ncuarta\n');
  store.addLesson({ kind: 'avoid', text: 'Nada de teoría sin ejemplos', evidence: 'x' });
  store.addPastPost({ text: 'Comandos de Git que uso cada día en el trabajo', published_at: new Date(Date.now() - 5 * 86400000).toISOString(), tags: ['git'], metrics: { impressions: 900 } });
  store.addPastPost({ text: 'Un post muy viejo que ya no cuenta para repetir', published_at: '2020-01-01T10:00:00Z', metrics: { impressions: 10 } });
  const b = require('../lib/brief').buildBrief({ slots: 2 });
  assert.match(b, /Pilares: QA, Git/);
  assert.match(b, /\[avoid\] Nada de teoría/);
  assert.match(b, /Comandos de Git.*\[git\] — 900 impr\./);
  assert.ok(!b.includes('Un post muy viejo'), 'only the last 90 days');
  assert.ok(!b.includes('## D'), 'three voice samples');
  assert.ok(b.length < 6000, 'short');
  assert.match(b, /## Next 2 free slots\n- /);
});

test('infographic: one page PDF with cards, rejects empty specs', () => {
  reset();
  const { makeInfographic } = require('../lib/carousel');
  const out = path.join(os.tmpdir(), `la-info-${process.pid}.pdf`);
  const r = makeInfographic({ title: 'Errores de Git', subtitle: 'y cómo arreglarlos', footer: 'Guárdalo', items: [
    { title: 'Commit en la rama equivocada', body: 'git reset HEAD~1 --soft' }, { title: 'Mensaje mal escrito', body: 'git commit --amend' },
    { title: 'Borré un archivo', body: 'git restore archivo' }, { title: 'Perdí un commit', body: 'git reflog' }] }, { output: out });
  const pdf = fs.readFileSync(r.pdf || out, 'latin1');
  assert.match(pdf, /^%PDF/);
  assert.strictEqual((pdf.match(/\/Type \/Page\b/g) || []).length, 1);
  assert.throws(() => makeInfographic({ title: 'x', items: [] }, { output: out }));
  for (const f of [out, out.replace(/\.pdf$/, '.png')]) if (fs.existsSync(f)) fs.unlinkSync(f);
});

// ---------- AI pictures (Gemini) and render-pending ----------
function tinyPng(w = 40, h = 50) {
  const rows = [];
  for (let y = 0; y < h; y++) { const px = []; for (let x = 0; x < w; x++) px.push((x * 6) & 255, (y * 5) & 255, 160); const sub = y % 2 === 1; rows.push(Buffer.from([sub ? 1 : 0, ...px.map((v, i) => (sub && i >= 3 ? v - px[i - 3] : v) & 255)])); }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32 ? zlib.crc32(Buffer.concat([Buffer.from(type), data])) : 0); return Buffer.concat([len, Buffer.from(type), data, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

test('PNG reader undoes row filters; poster/infographic/carousel embed the picture', () => {
  const { readImage } = require('../lib/image');
  const img = readImage(tinyPng(40, 50));
  assert.strictEqual(img.width, 40);
  const rgb = zlib.inflateSync(img.data);
  assert.strictEqual(rgb.length, 40 * 50 * 3);
  assert.deepStrictEqual([...rgb.slice(3 * 41, 3 * 41 + 3)], [6, 5, 160], 'pixel (1,1) after Sub filter');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'la-art-'));
  fs.writeFileSync(path.join(dir, 'art.png'), tinyPng());
  const c = require('../lib/carousel');
  const poster = c.makePoster({ image: 'art.png', title: 'Nadie te dice esto', subtitle: 'sub' }, { base_dir: dir, output: path.join(dir, 'p.pdf') });
  const pdf = fs.readFileSync(poster.pdf, 'latin1');
  assert.match(pdf, /\/Subtype \/Image/);
  assert.match(pdf, /\/ExtGState/);
  const car = c.makeCarousel([{ title: 'Cover', image: 'art.png' }, { title: 'Two', body: 'b', image: 'art.png' }, { title: 'End', kind: 'cta' }], { base_dir: dir, output: path.join(dir, 'c.pdf') });
  assert.strictEqual(car.pages, 3);
  assert.throws(() => c.makePoster({ title: 'x' }), /image/);
});

test('generate-image calls Gemini without text in the picture; render-pending fills the queue; no key = wait, never publish without it', async () => {
  reset();
  const seen = [];
  const g = http.createServer((req, res) => {
    let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
      seen.push({ url: req.url, key: req.headers['x-goog-api-key'], body: JSON.parse(b) });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }, { inlineData: { mimeType: 'image/png', data: tinyPng().toString('base64') } }] } }] }));
    });
  });
  await new Promise((r) => g.listen(0, '127.0.0.1', r));
  process.env.GEMINI_API_BASE = `http://127.0.0.1:${g.address().port}`;
  const ig = require('../lib/imagegen');
  try {
    // No key yet, post far away: stays pending.
    delete process.env.GEMINI_API_KEY;
    const q = store.addToQueue({ text: 'Post con póster', publish_at: new Date(Date.now() + 3 * 86400000).toISOString(), render: { kind: 'poster', spec: { title: 'Titular exacto', image_prompt: 'a glowing laptop on a desk at night' }, output: 'media/test-poster' } });
    const w = await ig.renderPending();
    assert.ok(w.results[0].waiting_for_key);
    assert.ok(!store.loadQueue().find((x) => x.id === q.id).render.done);

    process.env.GEMINI_API_KEY = 'gem-key-0123456789abcdefghijklmnopqrs';
    const r = await ig.renderPending();
    assert.strictEqual(r.rendered, 1, JSON.stringify(r));
    assert.strictEqual(seen[0].key, 'gem-key-0123456789abcdefghijklmnopqrs');
    assert.match(seen[0].url, /gemini-2\.5-flash-image:generateContent$/);
    const prompt = seen[0].body.contents[0].parts[0].text;
    assert.match(prompt, /glowing laptop/);
    assert.match(prompt, /no text/i);
    assert.strictEqual(seen[0].body.generationConfig.imageConfig.aspectRatio, '4:5');
    const item = store.loadQueue().find((x) => x.id === q.id);
    assert.ok(item.render.done);
    assert.ok(item.images && item.images.length === 1 || item.render.warnings.length, 'image set (or poppler missing)');
    assert.ok(fs.existsSync(path.join(home, item.render.art[0])), 'AI art saved next to the post');
    assert.ok((await ig.renderPending()).rendered === 0, 'not rendered twice');

    // A due post whose picture cannot be made is never published as plain text.
    delete process.env.GEMINI_API_KEY;
    const due = store.addToQueue({ text: 'Otro post con póster distinto', publish_at: new Date(Date.now() - 60000).toISOString(), render: { kind: 'poster', spec: { title: 'T', image_prompt: 'x' } } });
    const before = calls.length;
    const pub = await publishDue({ max: 5 });
    const res = pub.results.find((x) => x.id === due.id);
    assert.strictEqual(res.ok, false);
    assert.strictEqual(store.loadQueue().find((x) => x.id === due.id).status, 'failed');
    assert.ok(!calls.slice(before).some((c) => c.url === '/rest/posts' && c.body.includes('Otro post')), 'not posted');
  } finally {
    delete process.env.GEMINI_API_KEY; delete process.env.GEMINI_API_BASE;
    g.close();
  }
});

test('full AI design: proofread, typo sent back for correction, fallback to exact text when typos survive', async () => {
  reset();
  const seen = [];
  let proofreads = 0;
  let typoForever = false;
  const g = http.createServer((req, res) => {
    let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
      const body = JSON.parse(b);
      seen.push({ url: req.url, body });
      res.writeHead(200, { 'content-type': 'application/json' });
      if (req.url.includes('gemini-2.5-flash:')) { // proofreader
        proofreads++;
        const bad = typoForever || proofreads === 1;
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(bad ? { ok: false, errors: [{ expected: 'especializado', seen: 'especalizado' }] } : { ok: true, errors: [] }) }] } }] }));
      }
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: tinyPng().toString('base64') } }] } }] }));
    });
  });
  await new Promise((r) => g.listen(0, '127.0.0.1', r));
  process.env.GEMINI_API_BASE = `http://127.0.0.1:${g.address().port}`;
  process.env.GEMINI_API_KEY = 'k-0123456789abcdefghijklmnopqrstuvwxyz';
  fs.mkdirSync(path.join(home, 'brand'), { recursive: true });
  fs.writeFileSync(path.join(home, 'brand', 'style-1.png'), tinyPng());
  const ig = require('../lib/imagegen');
  const spec = { layout: 'steps', title: 'Crea tu asistente especializado', highlight: 'especializado', items: [{ title: 'Define tu objetivo', body: '¿Qué debe hacer?' }, { title: 'Conecta tus herramientas', body: 'Gmail, Drive' }], footer: 'Guárdalo', scene: 'a developer and a helpful robot' };
  try {
    const out = path.join(home, 'media', 'ai1');
    const r = await ig.renderDesign('ai', spec, { output: out, baseDir: home });
    assert.strictEqual(r.kind, 'ai');
    assert.strictEqual(r.attempts, 2);
    assert.ok(fs.existsSync(r.image));
    const gens = seen.filter((s) => s.url.includes('-image'));
    const p1 = gens[0].body.contents[0].parts;
    assert.ok(p1[0].inlineData, 'style example sent as reference');
    assert.match(p1.at(-1).text, /"Crea tu asistente especializado"/);
    assert.match(p1.at(-1).text, /ORIGINAL composition/);
    assert.match(p1.at(-1).text, /No mascot/);
    assert.strictEqual(gens[0].body.generationConfig.imageConfig.aspectRatio, '2:3');
    assert.match(gens[1].body.contents[0].parts.at(-1).text, /"especalizado" must read "especializado"/, 'correction round');
    assert.ok(!fs.existsSync(`${out}-v1.png`), 'drafts cleaned up');

    typoForever = true;
    const r2 = await ig.renderDesign('ai', spec, { output: path.join(home, 'media', 'ai2'), baseDir: home });
    assert.strictEqual(r2.kind, 'ai→infographic');
    assert.match(r2.warnings[0], /typos after 3 tries/);
  } finally {
    delete process.env.GEMINI_API_KEY; delete process.env.GEMINI_API_BASE;
    g.close();
  }
});

test('setup page: locked by its key, connects the token, saves the profile in one go', async () => {
  reset();
  const w = require('../lib/wizard');
  const { url } = await w.startWizard({ port: 0, open: false });
  try {
    const base = url.split('?')[0];
    assert.strictEqual((await fetch(base)).status, 403, 'no key, no page');
    const html = await (await fetch(url)).text();
    assert.match(html, /token-generator/);
    assert.match(html, /w_member_social/);
    const k = url.split('k=')[1];
    const post = (p, b) => fetch(`${base}api/${p}?k=${k}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    const bad = await post('token', { token: 'short' });
    assert.strictEqual(bad.status, 400);
    const ok = await (await post('token', { token: 'Bearer AQ' + 'x'.repeat(40) })).json();
    assert.strictEqual(ok.name, 'Test User');
    assert.strictEqual(store.readJson('credentials.json').access_token, 'AQ' + 'x'.repeat(40), 'Bearer prefix removed');
    assert.doesNotThrow(() => new Function(html.match(/<script>([\s\S]*)<\/script>/)[1]), 'the page script is valid JavaScript');
    assert.match(html, /arquitect/i, 'examples from several trades, not only tech');
    assert.match(html, /aseo/i);
    const saved = await (await post('profile', { role: 'Dev', topics: 'IA, Git', language: 'es', per_week: '2', approval: 'review', timezone: 'America/Bogota', auto_publish: false, gemini_key: 'gem-123' })).json();
    assert.ok(saved.ok);
    assert.match(fs.readFileSync(path.join(home, 'profile.md'), 'utf8'), /IA, Git/);
    const nurse = await (await post('profile', { role: 'Enfermera jefe de urgencias', sector: 'salud', level: 'senior', city: 'Medellín', country: 'Colombia', goal: 'job', work_mode: 'onsite', language: 'es', per_week: '2', approval: 'review', timezone: 'America/Bogota', auto_publish: false })).json();
    assert.strictEqual(nurse.derived.family, 'health');
    assert.strictEqual(nurse.derived.jobs.location, 'Medellín, Colombia');
    const md = fs.readFileSync(path.join(home, 'profile.md'), 'utf8');
    assert.match(md, /Profesión u oficio: Enfermera jefe de urgencias/);
    assert.match(md, /Modalidad de trabajo: presencial/);
    assert.match(md, /Objetivo: conseguir empleo/);
    assert.match(md, /Estilo visual: clean-pro/);
    assert.strictEqual(planner.settings().timezone, 'America/Bogota');
    assert.strictEqual(planner.settings().posts_per_week, 2);
    assert.strictEqual(store.readJson('credentials.json').gemini_api_key, 'gem-123');
    require('../lib/auth').saveManualToken('AQ' + 'y'.repeat(40));
    assert.strictEqual(store.readJson('credentials.json').gemini_api_key, 'gem-123', 'reconnecting keeps the image key');
    assert.ok(w.wizardStatus().finished);
  } finally { w.stopWizard(); }
});

test('placeholder secrets: nothing is published or rendered without art, posts keep waiting', async () => {
  reset();
  const real = process.env.LINKEDIN_ACCESS_TOKEN;
  process.env.LINKEDIN_ACCESS_TOKEN = 'LINKEDIN_ACCESS_TOKEN';
  process.env.GEMINI_API_KEY = 'GEMINI_API_KEY';
  try {
    assert.strictEqual(store.tokenStatus().ok, false);
    assert.ok(store.tokenStatus().placeholder);
    const q = store.addToQueue({ text: 'Post que debe esperar a un token real', publish_at: new Date(Date.now() - 60000).toISOString() });
    const before = calls.length;
    const r = await publishDue({ max: 5 });
    assert.match(r.blocked, /not a real token/);
    assert.strictEqual(calls.length, before, 'no API call');
    assert.strictEqual(store.loadQueue().find((x) => x.id === q.id).status, 'scheduled');
    const ig = require('../lib/imagegen');
    const art = store.addToQueue({ text: 'Con imagen', publish_at: new Date(Date.now() + 3 * 86400000).toISOString(), render: { kind: 'carousel', slides: [{ title: 'A', image_prompt: 'x' }, { title: 'B' }] } });
    const rr = await ig.renderPending();
    assert.ok(rr.results.find((x) => x.id === art.id).waiting_for_key, 'fake Gemini key = wait, not plain design');
  } finally { process.env.LINKEDIN_ACCESS_TOKEN = real; delete process.env.GEMINI_API_KEY; }
});

test('free pictures: Cloudflare Workers AI is used when Gemini is missing or rejected', async () => {
  reset();
  const seen = [];
  const cf = http.createServer((req, res) => {
    let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
      seen.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b) });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ success: true, result: { image: tinyPng().toString('base64') } }));
    });
  });
  const gem = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } })); }); });
  await new Promise((r) => cf.listen(0, '127.0.0.1', r));
  await new Promise((r) => gem.listen(0, '127.0.0.1', r));
  process.env.CLOUDFLARE_API_BASE = `http://127.0.0.1:${cf.address().port}`;
  process.env.GEMINI_API_BASE = `http://127.0.0.1:${gem.address().port}`;
  process.env.CLOUDFLARE_ACCOUNT_ID = 'acc0123456789abcdef0123456789ab';
  process.env.CLOUDFLARE_API_TOKEN = 'cftok0123456789abcdef0123456789';
  const ig = require('../lib/imagegen');
  try {
    const r = await ig.generateImage({ prompt: 'a glowing git tree', output: path.join(home, 'media', 'cf-art.png') });
    assert.strictEqual(r.provider, 'cloudflare');
    assert.match(seen[0].url, /\/client\/v4\/accounts\/acc0123456789abcdef0123456789ab\/ai\/run\/@cf\/black-forest-labs\/flux-1-schnell$/);
    assert.strictEqual(seen[0].auth, 'Bearer cftok0123456789abcdef0123456789');
    assert.match(seen[0].body.prompt, /no text/i);

    // A rejected Gemini key falls through to the free service; an AI design becomes the exact-text design with free art.
    process.env.GEMINI_API_KEY = 'AIza-invalid-0123456789abcdefghijklmnop';
    const q = store.addToQueue({ text: 'Post con diseño', publish_at: new Date(Date.now() + 3 * 86400000).toISOString(), render: { kind: 'ai', spec: { title: 'Errores de Git', items: [{ title: 'Uno', body: 'git reflog' }, { title: 'Dos', body: 'git revert' }], scene: 'a git tree of light' }, output: 'media/cf-design' } });
    const rr = await ig.renderPending();
    const res = rr.results.find((x) => x.id === q.id);
    assert.ok(res.ok, JSON.stringify(rr));
    assert.ok(res.art.length === 1, 'free art generated for the fallback design');
  } finally {
    for (const k of ['CLOUDFLARE_API_BASE', 'GEMINI_API_BASE', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'GEMINI_API_KEY']) delete process.env[k];
    cf.close(); gem.close();
  }
});

test('HTML design: Claude\'s HTML is drawn to a 1080×1620 PNG with the kit, checked, and rendered from the queue', { skip: !require('../lib/htmldesign').findChrome() && 'no Chrome on this machine' }, async () => {
  const hd = require('../lib/htmldesign');
  const store = require('../lib/store');
  const ig = require('../lib/imagegen');
  const good = '<div class="bg"></div><div class="wrap"><h1><span class="a">Los errores de</span><span class="b">Git</span></h1><div class="cards"><div class="card"><div><div class="t">Uno</div><span class="cmd">git reflog</span></div></div></div></div>';
  const r = hd.renderHtml({ html: good, output: path.join(home, 'media', 'html-a.png') });
  assert.strictEqual(r.width, 1080);
  assert.strictEqual(r.height, 1620);
  assert.strictEqual(r.checks.fonts, 'loaded');
  assert.ok(r.warnings.some((w) => /empty space/.test(w)), 'a half-empty design is flagged');
  const bad = hd.renderHtml({ html: '<div style="position:absolute;top:1600px;left:20px;font-size:60px">Se sale del lienzo 🚀</div>', output: path.join(home, 'media', 'html-b.png') });
  assert.ok(bad.warnings.some((w) => /outside the canvas/.test(w)), JSON.stringify(bad.warnings));
  assert.ok(bad.warnings.some((w) => /Emoji/.test(w)));

  // Queue item with render kind html: drawn by render-pending, file relative to the data folder.
  fs.mkdirSync(path.join(store.dataDir(), 'designs'), { recursive: true });
  fs.writeFileSync(path.join(store.dataDir(), 'designs', 'q.html'), good);
  const q = store.addToQueue({ text: 'Post con diseño HTML', publish_at: new Date(Date.now() + 3 * 86400000).toISOString(), render: { kind: 'html', file: 'designs/q.html', output: 'media/q-design' } });
  const rr = await ig.renderPending();
  const res = rr.results.find((x) => x.id === q.id);
  assert.ok(res && res.ok, JSON.stringify(rr));
  assert.strictEqual(res.media, 'media/q-design.png');
  assert.ok(fs.existsSync(path.join(store.dataDir(), 'media', 'q-design.png')));

  // Styles chosen from the profile, also from the queue.
  const light = hd.renderHtml({ html: good, style: 'clean-pro', output: path.join(home, 'media', 'html-clean.png') });
  assert.strictEqual(light.style, 'clean-pro');
  assert.strictEqual(light.width, 1080);
  const q2 = store.addToQueue({ text: 'Post con diseño cálido', publish_at: new Date(Date.now() + 4 * 86400000).toISOString(), render: { kind: 'html', file: 'designs/q.html', style: 'warm', output: 'media/q-warm' } });
  const rr2 = await ig.renderPending();
  assert.ok(rr2.results.find((x) => x.id === q2.id).ok, JSON.stringify(rr2));
});

test('design styles: one per kind of trade, chosen by name, comment or <html data-style>', () => {
  const hd = require('../lib/htmldesign');
  assert.deepStrictEqual(Object.keys(hd.STYLES).sort(), ['clean-pro', 'elegant', 'neon-tech', 'photo', 'warm']);
  for (const st of Object.keys(hd.STYLES)) assert.ok(fs.existsSync(path.join(hd.STYLES_DIR, `${st}.css`)), st);
  assert.match(hd.buildPage('<h1>x</h1>', { style: 'warm' }), /styles\/warm\.css/);
  assert.match(hd.buildPage('<!-- style: elegant --><h1>x</h1>'), /styles\/elegant\.css/);
  assert.match(hd.buildPage('<html data-style="photo"><body>x</body></html>'), /styles\/photo\.css/);
  assert.doesNotMatch(hd.buildPage('<h1>x</h1>'), /styles\//, 'no style = the base kit, as before');
  assert.throws(() => hd.buildPage('<h1>x</h1>', { style: 'comic' }), /Unknown design style/);
  const kit = hd.kitInfo();
  assert.match(kit.css, /--hl1/);
  assert.match(kit.styles.photo.css, /photo-bg/);
  // Every profession family points at a real style.
  const prof = require('../lib/profession');
  for (const f of [...prof.FAMILIES, prof.GENERAL]) for (const st of [f.style, ...f.alt_styles]) assert.ok(hd.STYLES[st], `${f.id} → ${st}`);
});

test('first comment: a just-created post that LinkedIn cannot comment on yet is retried, then on the next run', async () => {
  const { publishDue } = require('../lib/scheduler');
  const store = require('../lib/store');
  const planner = require('../lib/planner');
  const past = () => new Date(Date.now() - 60000).toISOString();
  // Default: no comments by the author on their own posts.
  planner.saveSettings({ self_comments: false });
  calls.length = 0;
  const n = store.addToQueue({ text: 'Post sin comentarios propios\n\n¿Lo harías así?', publish_at: past(), first_comment: 'No debe salir', follow_up_comment: 'Tampoco', follow_up_after_minutes: 0, allow_duplicate: true });
  const r0 = await publishDue();
  assert.ok(r0.results.find((x) => x.id === n.id).ok);
  assert.ok(!calls.some((c) => c.url.includes('/socialActions/')), 'no own comment posted');
  assert.ok(!store.loadHistory().find((x) => x.local_id === n.id).follow_up, 'no follow-up planned');
  planner.saveSettings({ self_comments: true });
  mode.comment404 = 2; // refused twice right after publishing, then accepted
  const a = store.addToQueue({ text: 'Post A con primer comentario que llega tarde\n\n¿Te pasó?', publish_at: past(), first_comment: 'Recurso: la documentación oficial.', allow_duplicate: true });
  const r1 = await publishDue();
  const ra = r1.results.find((x) => x.id === a.id);
  assert.ok(ra.ok && ra.first_comment && !ra.first_comment_error, JSON.stringify(ra));

  mode.comment404 = 3; // still refused after every in-run retry: kept for the next run
  const b = store.addToQueue({ text: 'Post B cuyo comentario se publica en la siguiente pasada\n\n¿Y a ti?', publish_at: past(), first_comment: 'Bonus: otro recurso útil.', allow_duplicate: true });
  await publishDue();
  const hb = () => store.loadHistory().find((x) => x.local_id === b.id);
  assert.strictEqual(hb().first_comment_retry.status, 'pending');
  const r3 = await publishDue({ now: new Date(Date.now() + 1000) });
  assert.ok(r3.follow_up_comments.some((x) => x.kind === 'first_comment_retry' && x.ok), JSON.stringify(r3));
  assert.strictEqual(hb().first_comment_retry.status, 'done');
});

test('job applications: checked, sent by SMTP with the CV attached, one at a time, never twice to a company', async () => {
  const net = require('node:net');
  const store = require('../lib/store');
  const planner = require('../lib/planner');
  const jobs = require('../lib/jobs');
  const got = [];
  const smtp = net.createServer((s) => {
    let mode = 'cmd'; let data = '';
    s.write('220 fake ESMTP\r\n');
    s.on('data', (d) => {
      const txt = d.toString('utf8');
      if (mode === 'data') {
        data += txt;
        if (data.endsWith('\r\n.\r\n')) { got.push(data); mode = 'cmd'; s.write('250 2.0.0 OK queued\r\n'); }
        return;
      }
      for (const line of txt.split('\r\n').filter(Boolean)) {
        if (/^EHLO/.test(line)) s.write('250-fake\r\n250 AUTH PLAIN\r\n');
        else if (/^AUTH PLAIN/.test(line)) s.write(Buffer.from(line.slice(11), 'base64').toString() === '\0ana@example.com\0abcdefghijklmnop' ? '235 ok\r\n' : '535 5.7.8 bad credentials\r\n');
        else if (/^(MAIL|RCPT)/.test(line)) s.write('250 ok\r\n');
        else if (line === 'DATA') { mode = 'data'; data = ''; s.write('354 go\r\n'); }
        else if (line === 'QUIT') { s.write('221 bye\r\n'); s.end(); }
      }
    });
  });
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  const env = { SMTP_USER: 'ana@example.com', SMTP_PASSWORD: 'abcd efgh ijkl mnop', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_SECURE: 'false', SMTP_STARTTLS: '0' };
  try {
    planner.saveSettings({ timezone: 'America/Bogota' });
    fs.mkdirSync(path.join(store.dataDir(), 'jobs'), { recursive: true });
    fs.writeFileSync(path.join(store.dataDir(), 'jobs', 'Hoja de vida - Ana Pérez.pdf'), '%PDF-1.4 fake cv');
    jobs.saveConfig({ cv: 'jobs/Hoja de vida - Ana Pérez.pdf', name: 'Ana Pérez' });
    const letter = (c) => `Hola equipo de ${c},\n\nVi la vacante de QA Tester Junior remoto y quiero postularme. En mi experiencia ejecuté pruebas funcionales, de regresión y re-test sobre aplicaciones web, reporté defectos con pasos para reproducir y evidencia, y automaticé casos con Selenium WebDriver. También manejo SQL para validar datos y trabajo con Git y Scrum, que son parte de lo que piden.\n\nMe interesa ${c} por sus proyectos de software a la medida. Tengo disponibilidad inmediata.\n\nAdjunto mi hoja de vida.\n\nAna Pérez\n+57 300 000 0000`;
    const lj = require('../lib/linkedinjobs');
    const li = (id) => `https://www.linkedin.com/jobs/view/${id}/`;
    const offer = (id, company, emails = [], extra = {}) => lj.saveOffer({ id, company, title: 'QA', url: li(id), description: `Oferta de ${company}. ${emails.map((e) => `Envía tu hoja de vida a ${e}`).join('. ')}`, emails, closed: false, ...extra });
    offer('4000000001', 'Acme', ['talento@acme.example']);
    offer('4000000002', 'Gamma');
    offer('4000000003', 'Delta', ['empleo@delta.example']);
    offer('4000000004', 'Epsilon');
    offer('4000000005', 'ACME SAS', ['rrhh@acme.example']);
    offer('4000000006', 'Beta', ['jobs@beta.example']);
    offer('4000000007', 'Zeta', [], { closed: true });
    const a = jobs.addApplication({ company: 'Acme S.A.S.', role: 'QA Tester Junior', channel: 'email', to: 'talento@acme.example', subject: 'Postulación QA Tester Junior — Ana Pérez', body: letter('Acme'), url: 'https://co.linkedin.com/jobs/view/qa-tester-junior-at-acme-4000000001?position=1&refId=x' });
    assert.strictEqual(a.status, 'queued');
    assert.strictEqual(a.url, li('4000000001'), 'LinkedIn url normalised');
    assert.strictEqual(a.job_id, '4000000001');
    assert.throws(() => jobs.addApplication({ company: 'ACME SAS', role: 'Dev', to: 'rrhh@acme.example', url: li('4000000005'), subject: 'x', body: letter('Acme') }), /already applied/);
    assert.throws(() => jobs.addApplication({ company: 'Beta', role: 'QA', to: 'jobs@beta.example', url: li('4000000006'), subject: 'Postulación', body: letter('[Empresa]') }), /placeholder/);
    assert.throws(() => jobs.addApplication({ company: 'Epsilon', role: 'QA', to: 'rrhh@epsilon.example', url: li('4000000004'), subject: 'Postulación QA — Ana Pérez', body: letter('Epsilon') }), /does not appear in the offer.*never guess/);
    assert.throws(() => jobs.addApplication({ company: 'Eta', role: 'QA', url: li('4000000099'), subject: 'Postulación QA — Ana Pérez', body: letter('Eta') }), /read the offer first/);
    assert.throws(() => jobs.addApplication({ company: 'Theta', role: 'QA', url: 'https://www.elempleo.com/co/ofertas-trabajo/qa-123', subject: 'Postulación QA — Ana Pérez', body: letter('Theta') }), /LinkedIn Jobs offer/);
    assert.throws(() => jobs.addApplication({ company: 'Zeta', role: 'QA', url: li('4000000007'), subject: 'Postulación QA — Ana Pérez', body: letter('Zeta') }), /no longer accepts/);
    const p = jobs.addApplication({ company: 'Gamma', role: 'QA Automation', channel: 'portal', url: li('4000000002'), subject: 'Postulación QA Automation — Ana Pérez', body: letter('Gamma') });
    assert.strictEqual(p.status, 'manual');
    assert.strictEqual(p.channel, 'linkedin', 'the old "portal" channel means LinkedIn now');
    assert.throws(() => jobs.addApplication({ company: 'Gamma Dos', role: 'QA', url: li('4000000002'), subject: 'Postulación QA — Ana Pérez', body: letter('Gamma') }), /already applied/, 'same LinkedIn offer twice');
    jobs.addApplication({ company: 'Delta', role: 'QA Tester', to: 'empleo@delta.example', url: li('4000000003'), subject: 'Postulación QA Tester — Ana Pérez', body: letter('Delta') });

    // Without credentials: nothing sent, everything listed to do by hand.
    const none = await jobs.sendDue({ now: new Date('2026-12-16T15:00:00Z') });
    assert.ok(none.no_smtp);
    const pend = fs.readFileSync(path.join(store.dataDir(), 'jobs', 'PENDIENTES.md'), 'utf8');
    assert.match(pend, /Gamma/); assert.match(pend, /talento@acme\.example/);
    assert.match(pend, /Postular en LinkedIn/);
    assert.ok(pend.includes('https://www.linkedin.com/jobs/view/4000000002/'), 'link to the offer');

    Object.assign(process.env, env);
    // Outside working hours (Bogotá 23:00 on a Wednesday): waits.
    assert.match((await jobs.sendDue({ now: new Date('2026-12-17T04:00:00Z') })).waiting, /outside/);
    const wed10 = new Date('2026-12-16T15:00:00Z'); // 10:00 in Bogotá
    const r1 = await jobs.sendDue({ now: wed10 });
    assert.strictEqual(r1.sent, 1, JSON.stringify(r1));
    assert.strictEqual(got.length, 1);
    assert.match(got[0], /Subject: =\?UTF-8\?B\?/);
    assert.match(got[0], /To: <talento@acme\.example>/);
    assert.match(got[0], /Content-Type: application\/pdf/);
    assert.ok(got[0].includes(Buffer.from('%PDF-1.4 fake cv').toString('base64')), 'CV attached');
    // Right after: spacing between emails.
    assert.match((await jobs.sendDue({ now: new Date(wed10.getTime() + 60000) })).waiting || '', /spacing/);
    // A wrong password stops everything and keeps the application queued.
    process.env.SMTP_PASSWORD = 'wrong-password-123';
    const bad = await jobs.sendDue({ now: new Date(wed10.getTime() + 3600000), force: true });
    assert.ok(bad.auth_failed, JSON.stringify(bad));
    assert.strictEqual(jobs.load().find((x) => x.company === 'Delta').status, 'queued');
  } finally {
    for (const k of Object.keys(env)) delete process.env[k];
    smtp.close();
  }
});

// ---------- professional profile: any trade, not only tech ----------
test('professional profile: trade family → pillars, tone, design style and LinkedIn Jobs search', () => {
  const prof = require('../lib/profession');
  const cases = {
    'Arquitecta, 8 años en vivienda': ['architecture', 'elegant'],
    'auxiliar de aseo en hoteles': ['cleaning', 'warm'],
    'Housekeeper': ['cleaning', 'warm'],
    'Enfermera jefe UCI': ['health', 'clean-pro'],
    'Vendedor de seguros': ['sales', 'warm'],
    'Contador público': ['finance', 'clean-pro'],
    'desarrollador full stack, 3 años con React y Node': ['tech', 'neon-tech'],
    'Electricista industrial': ['trades', 'photo'],
    'Maestro de obra': ['architecture', 'elegant'],
    'Profesora de primaria': ['education', 'warm'],
    'Chef de cocina': ['hospitality', 'photo'],
    'Conductor de camión': ['logistics', 'clean-pro'],
    'Jardinero': ['general', 'clean-pro'],
  };
  for (const [role, [family, style]] of Object.entries(cases)) {
    const d = prof.deriveProfile({ role });
    assert.strictEqual(d.family, family, role);
    assert.strictEqual(d.style, style, role);
    assert.ok(d.pillars.length >= 3 && d.content_ideas.length >= 3, role);
  }
  const clean = prof.deriveProfile({ role: 'Auxiliar de aseo', city: 'Cali', country: 'Colombia', work_mode: 'presencial', goal: 'conseguir empleo' });
  assert.deepStrictEqual(clean.jobs.keywords, ['Auxiliar de aseo']);
  assert.strictEqual(clean.jobs.f_WT, '1');
  assert.strictEqual(clean.jobs.location, 'Cali, Colombia');
  assert.ok(!clean.tech);
  assert.ok(!/comando|terminal|command/i.test(clean.content_ideas.join(' ') + clean.pillars.join(' ')), 'no tech ideas for a cleaner');
  assert.ok(clean.pillars.some((x) => /oportunidades/.test(x)), 'goal "job" adds a pillar');
  const remote = prof.deriveProfile({ role: 'Contador', city: 'Cali', country: 'Colombia', work_mode: 'remoto', language: 'en' });
  assert.strictEqual(remote.jobs.f_WT, '2');
  assert.strictEqual(remote.jobs.location, 'Colombia', 'remote: search the whole country');
  assert.strictEqual(remote.language, 'en');
  assert.strictEqual(prof.deriveProfile({ role: 'Contador', work_mode: 'híbrido', style: 'cálido' }).jobs.f_WT, '3');
  assert.strictEqual(prof.deriveProfile({ role: 'Contador', style: 'cálido' }).style, 'warm', 'explicit style wins');
  assert.deepStrictEqual(prof.deriveProfile({ role: 'Contador', job_keywords: 'auxiliar contable, analista de costos' }).jobs.keywords, ['auxiliar contable', 'analista de costos']);
});

test('professional profile: old profile.md keeps working, save keeps the user\'s notes', () => {
  const prof = require('../lib/profession');
  const f = path.join(home, 'profile.md');
  fs.writeFileSync(f, '# Mi perfil de LinkedIn\n\n- Quién soy: desarrollador full stack\n- Temas (pilares): IA, Git\n- Para quién escribo: juniors\n- Objetivo: más alcance e impresiones\n- Idioma: español\n- Tono: cercano\n- Posts por semana: 2\n- Zona horaria: America/Bogota\n- approval: autopilot\n- Mascota: Lola\n');
  const old = prof.loadProfile();
  assert.strictEqual(old.fields.role, 'desarrollador full stack');
  assert.strictEqual(old.derived.family, 'tech');
  assert.deepStrictEqual(old.derived.pillars, ['IA', 'Git']);
  assert.strictEqual(old.derived.goal, 'brand');
  assert.strictEqual(old.derived.tone, 'cercano');
  const saved = prof.saveProfile({ city: 'Bogotá', country: 'Colombia', work_mode: 'remote' });
  const md = fs.readFileSync(f, 'utf8');
  assert.match(md, /Profesión u oficio: desarrollador full stack/);
  assert.match(md, /Temas \(pilares\): IA, Git/);
  assert.match(md, /approval: autopilot/, 'approval mode kept');
  assert.match(md, /Mascota: Lola/, 'unknown lines kept');
  assert.strictEqual(saved.derived.jobs.location, 'Colombia');
  prof.saveProfile({ tone: 'directo' });
  const again = fs.readFileSync(f, 'utf8');
  assert.strictEqual(again.match(/Familia de oficio/g).length, 1, 'derived part rewritten, not duplicated');
  assert.strictEqual(again.match(/Mascota: Lola/g).length, 1);
  const out = JSON.parse(execFileSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), 'profile'], { env: process.env, encoding: 'utf8' }));
  assert.strictEqual(out.derived.tone, 'directo');
  assert.strictEqual(out.derived.jobs.f_WT, '2');
  fs.rmSync(f);
});

// ---------- LinkedIn Jobs: public guest listings, any profession ----------
test('LinkedIn Jobs: searches with the profile (keywords, city, work mode), reads each offer, finds only published emails', async () => {
  const lj = require('../lib/linkedinjobs');
  const prof = require('../lib/profession');
  const card = (id, title, company, loc) => `<li><div class="base-card relative w-full hover:no-underline focus:no-underline base-card--link base-search-card base-search-card--link job-search-card" data-entity-urn="urn:li:jobPosting:${id}" data-impression-id="x" data-reference-id="y" data-tracking-id="z" data-column="1" data-row="1">
    <a class="base-card__full-link absolute top-0 right-0 bottom-0 left-0 p-0 z-[2]" href="https://co.linkedin.com/jobs/view/${title.toLowerCase().replace(/ /g, '-')}-at-${company.toLowerCase()}-${id}?position=1&amp;pageNum=0&amp;refId=abc&amp;trackingId=def" data-tracking-control-name="public_jobs_jserp-result_search-card"><span class="sr-only">${title}</span></a>
    <div class="search-entity-media"><img class="artdeco-entity-image" alt="${company}"></div>
    <div class="base-search-card__info"><h3 class="base-search-card__title">
            ${title}
          </h3><h4 class="base-search-card__subtitle"><a class="hidden-nested-link" href="https://co.linkedin.com/company/${company.toLowerCase()}">${company}</a></h4>
      <div class="base-search-card__metadata"><span class="job-search-card__location">${loc}</span>
        <div class="job-posting-benefits text-sm"><icon class="job-posting-benefits__icon"></icon><span class="job-posting-benefits__text">Postulación sencilla</span></div>
        <time class="job-search-card__listdate" datetime="2026-12-12">hace 4 días</time></div></div></div></li>`;
  const detail = (id, title, company, body, closed = false) => `<section class="top-card-layout container-lined overflow-hidden babybear:rounded-[0px]"><div class="top-card-layout__card"><div class="top-card-layout__entity-info-container"><div class="top-card-layout__entity-info"><a href="https://co.linkedin.com/jobs/view/${id}"><h2 class="top-card-layout__title font-sans text-lg">${title}</h2></a>
    <h4 class="top-card-layout__second-subline"><div class="topcard__flavor-row"><span class="topcard__flavor"><a class="topcard__org-name-link topcard__flavor--black-link" href="https://co.linkedin.com/company/x">
            ${company}
          </a></span><span class="topcard__flavor topcard__flavor--bullet">Cali, Valle del Cauca, Colombia</span></div>
    <div class="topcard__flavor-row"><span class="posted-time-ago__text topcard__flavor--metadata">hace 4 días</span><span class="num-applicants__caption topcard__flavor--metadata topcard__flavor--bullet">Más de 25 solicitudes</span></div></h4>
    ${closed ? '<figure class="closed-job"><figcaption class="closed-job__flavor--closed">Ya no se aceptan solicitudes</figcaption></figure>' : '<code id="applyUrl" style="display: none"><!--"https://empleos.example/apply?id=1\\u0026src=li"--></code>'}
    </div></div></div></section>
    <section class="description"><div class="decorated-job-posting__details"><section class="core-section-container my-3 description">
    <div class="description__text description__text--rich"><section class="show-more-less-html" data-max-lines="5"><div class="show-more-less-html__markup show-more-less-html__markup--clamp-after-5 relative overflow-hidden">
        ${body}
      </div><button class="show-more-less-html__button">Mostrar más</button></section></div>
    <ul class="description__job-criteria-list"><li class="description__job-criteria-item"><h3 class="description__job-criteria-subheader">Nivel de antigüedad</h3><span class="description__job-criteria-text description__job-criteria-text--criteria">
            Sin experiencia
          </span></li><li class="description__job-criteria-item"><h3 class="description__job-criteria-subheader">Tipo de empleo</h3><span class="description__job-criteria-text description__job-criteria-text--criteria">
            Jornada completa
          </span></li></ul></section></div></section>`;
  const hits = [];
  let first429 = true;
  const srv = http.createServer((req, res) => {
    hits.push(req.url);
    const u = new URL(req.url, 'http://x');
    if (u.pathname.endsWith('/seeMoreJobPostings/search')) {
      if (first429) { first429 = false; res.writeHead(429); return res.end(); }
      const kw = u.searchParams.get('keywords');
      res.writeHead(200, { 'content-type': 'text/html' });
      if (kw === 'Auxiliar de aseo') return res.end(card('4100000001', 'Auxiliar de aseo', 'Limpiar', 'Cali, Valle del Cauca, Colombia') + card('4100000002', 'Operaria de aseo', 'Brillo', 'Cali, Colombia') + card('4100000001', 'Auxiliar de aseo', 'Limpiar', 'Cali'));
      return res.end(card('4100000002', 'Operaria de aseo', 'Brillo', 'Cali, Colombia') + card('4100000003', 'Camarera de piso', 'Hotel Sol', 'Cali, Colombia'));
    }
    const m = u.pathname.match(/\/jobPosting\/(\d+)$/);
    if (m && m[1] === '4100000001') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(detail(m[1], 'Auxiliar de aseo', 'Limpiar S.A.S.', '<p><strong>Funciones:</strong></p><ul><li>Limpieza de oficinas</li><li>Manejo seguro de productos</li></ul><p>Interesados enviar hoja de vida a <a href="mailto:talento@limpiar.example">talento@limpiar.example</a>. Datos personales: privacidad@limpiar.example &amp; más.</p>')); }
    if (m && m[1] === '4100000002') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(detail(m[1], 'Operaria de aseo', 'Brillo', '<p>Modalidad: 100% remoto (supervisión de equipos por videollamada).</p>')); }
    if (m && m[1] === '4100000003') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(detail(m[1], 'Camarera de piso', 'Hotel Sol', '<p>Turnos rotativos.</p>', true)); }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.LINKEDIN_JOBS_BASE = `http://127.0.0.1:${srv.address().port}`;
  process.env.LINKEDIN_JOBS_BACKOFF_MS = '1';
  process.env.LINKEDIN_JOBS_PAUSE_MS = '1';
  try {
    // URL building: the documented guest endpoint and filters.
    delete process.env.LINKEDIN_JOBS_BASE;
    const u = new URL(lj.searchUrl({ keywords: 'Enfermera', location: 'Medellín, Colombia', workMode: 'hybrid', days: 7 }));
    assert.strictEqual(u.origin + u.pathname, 'https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search');
    assert.strictEqual(u.searchParams.get('f_WT'), '3');
    assert.strictEqual(u.searchParams.get('f_TPR'), 'r604800');
    assert.strictEqual(u.searchParams.get('location'), 'Medellín, Colombia');
    assert.strictEqual(new URL(lj.searchUrl({ keywords: 'x', workMode: 'any' })).searchParams.get('f_WT'), null, 'any = no filter');
    assert.strictEqual(lj.detailUrl('123456789'), 'https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/123456789');
    assert.strictEqual(lj.jobIdOf('https://co.linkedin.com/jobs/view/auxiliar-de-aseo-at-limpiar-4100000001?position=1'), '4100000001');
    assert.strictEqual(lj.jobIdOf('https://www.linkedin.com/jobs/search/?currentJobId=4100000009&keywords=x'), '4100000009');
    process.env.LINKEDIN_JOBS_BASE = `http://127.0.0.1:${srv.address().port}`;

    fs.writeFileSync(path.join(home, 'profile.md'), prof.profileMarkdown({ role: 'Auxiliar de aseo', city: 'Cali', country: 'Colombia', work_mode: 'presencial', goal: 'job', job_keywords: 'Auxiliar de aseo, Camarera de piso', language: 'es' }));
    const r = await lj.searchJobs();
    assert.deepStrictEqual(r.keywords, ['Auxiliar de aseo', 'Camarera de piso']);
    assert.strictEqual(r.location, 'Cali, Colombia');
    const first = new URL(r.searches[0]);
    assert.strictEqual(first.searchParams.get('f_WT'), '1', 'on-site in their city');
    assert.strictEqual(first.searchParams.get('location'), 'Cali, Colombia');
    assert.deepStrictEqual(r.offers.map((o) => o.id), ['4100000001', '4100000002', '4100000003'], 'de-duplicated across cards and keywords');
    assert.strictEqual(r.offers[0].title, 'Auxiliar de aseo');
    assert.strictEqual(r.offers[0].company, 'Limpiar');
    assert.strictEqual(r.offers[0].posted_at, '2026-12-12');
    assert.strictEqual(r.offers[0].url, 'https://www.linkedin.com/jobs/view/4100000001/');
    assert.ok(hits.filter((h) => /search/.test(h)).length >= 3, 'a 429 is retried');

    const o = await lj.readOffer(r.offers[0].url);
    assert.strictEqual(o.title, 'Auxiliar de aseo');
    assert.strictEqual(o.company, 'Limpiar S.A.S.');
    assert.strictEqual(o.location, 'Cali, Valle del Cauca, Colombia');
    assert.match(o.description, /• Limpieza de oficinas/);
    assert.deepStrictEqual(o.emails, ['talento@limpiar.example'], 'only the application email, not privacy inboxes');
    assert.strictEqual(o.criteria['Tipo de empleo'], 'Jornada completa');
    assert.strictEqual(o.closed, false);
    assert.strictEqual(o.apply_url, 'https://empleos.example/apply?id=1&src=li');
    assert.strictEqual(lj.cachedOffer('4100000001').company, 'Limpiar S.A.S.', 'remembered for the application check');
    assert.strictEqual((await lj.readOffer('4100000003')).closed, true);
    assert.strictEqual(o.mode_mismatch, false);
    const remote = await lj.readOffer('4100000002');
    assert.strictEqual(remote.work_mode_in_text, 'remote');
    assert.strictEqual(remote.mode_mismatch, true, 'the user wants on-site: LinkedIn\'s filter is not trusted, the text is');
    assert.strictEqual(lj.workModeInText('Modalidad: 100% presencial en Bogotá'), 'onsite');
    assert.strictEqual(lj.modeMismatch('onsite', 'remote'), true);
    assert.strictEqual(lj.modeMismatch(null, 'remote'), false, 'unknown → read it yourself, not refused');
    await assert.rejects(lj.readOffer('4100000009'), /no longer exists/);
    await assert.rejects(lj.readOffer('https://www.elempleo.com/x'), /Not a LinkedIn job/);

    // MCP tool + CLI use the same code.
    // async: the fake LinkedIn lives in this process, a sync child would block it.
    const { stdout } = await require('node:util').promisify(require('node:child_process').execFile)(process.execPath, [path.join(__dirname, '..', 'cli.js'), 'jobs-search', '--keywords', 'Camarera de piso', '--mode', 'remote', '--location', 'Colombia'], { env: { ...process.env, LINKEDIN_AUTOPILOT_NO_REEXEC: '1' }, encoding: 'utf8' });
    const out = JSON.parse(stdout);
    assert.strictEqual(new URL(out.searches[0]).searchParams.get('f_WT'), '2');
    assert.deepStrictEqual(out.offers.map((x) => x.id), ['4100000002', '4100000003']);
  } finally {
    delete process.env.LINKEDIN_JOBS_BASE;
    srv.close();
    fs.rmSync(path.join(home, 'profile.md'), { force: true });
  }
});

// ---------- fewer setup steps: PDF profile, voice, start, export, doctor --fix, cloud check, renew ----------
test('profile from a CV or LinkedIn PDF: text extracted with no dependencies, fields deduced, only the rest asked', () => {
  const { pdfText } = require('../lib/pdftext');
  const prof = require('../lib/profession');
  const pdf = path.join(home, 'media', 'cv-test.pdf');
  require('../lib/carousel').makeCarousel([{ title: 'Ana María Pérez', body: 'Auxiliar de aseo · Cali, Valle del Cauca, Colombia' }, { title: 'Experiencia', body: 'Operaria de limpieza — Brillo (2016 - 2019)' }], { output: pdf });
  const t = pdfText(pdf);
  assert.match(t.text, /Auxiliar de aseo/);
  assert.match(t.text, /María Pérez/, 'accents and WinAnsi text decoded');
  assert.match(t.text, /Cali, Valle del Cauca,\s+Colombia/);
  // Flate-compressed stream with a ToUnicode map (how Chrome, Word and LinkedIn write PDFs).
  const zlib = require('node:zlib');
  const cmap = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 3 beginbfchar <0001> <0041> <0002> <00F1> <0003> <0061> endbfchar endcmap end end';
  const content = zlib.deflateSync(Buffer.from('BT /F1 12 Tf 1 0 0 1 10 700 Tm <000100020003> Tj ET BT /F1 12 Tf 1 0 0 1 10 680 Tm <0003> Tj ET'));
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type0 /BaseFont /X /ToUnicode 6 0 R >>',
  ];
  let body = '%PDF-1.7\n';
  objs.forEach((o, i) => { body += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const buf = Buffer.concat([Buffer.from(body + `5 0 obj\n<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'), content, Buffer.from(`\nendstream\nendobj\n6 0 obj\n<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream\nendobj\n%%EOF`, 'latin1')]);
  assert.strictEqual(pdfText(buf).text, 'Aña\na');
  assert.throws(() => pdfText(Buffer.from('hola')), /Not a PDF/);

  const li = 'Contactar\nana@example.com\nwww.linkedin.com/in/carlos\nCarlos Andrés Gómez\nArquitecto | Diseño de vivienda sostenible\nMedellín, Antioquia, Colombia\nExperiencia\nEstudio Verde\nArquitecto líder de proyectos\nenero de 2018 - Present (6 años 11 meses)\nConstructora Sur\nArquitecto residente de obra\njunio de 2012 - diciembre de 2017 (5 años 7 meses)';
  const r = prof.profileFromText(li, { now: new Date('2026-12-16') });
  assert.strictEqual(r.fields.name, 'Carlos Andrés Gómez');
  assert.strictEqual(r.fields.role, 'Arquitecto');
  assert.strictEqual(r.fields.city, 'Medellín');
  assert.strictEqual(r.fields.country, 'Colombia');
  assert.strictEqual(r.fields.level, 'senior');
  assert.strictEqual(r.family, 'architecture');
  assert.match(r.fields.job_keywords, /Arquitecto residente de obra/);
  assert.deepStrictEqual(r.missing, ['goal', 'work_mode'], 'only what a CV cannot say');
  const file = prof.profileFromFile(pdf);
  assert.strictEqual(file.fields.role, 'Auxiliar de aseo');
  assert.strictEqual(file.family, 'cleaning');
});

test('voice: auto by default, learns from published posts and edits; pasted samples; export and next step without connecting', async () => {
  reset();
  const voice = require('../lib/voice');
  const onb = require('../lib/onboarding');
  fs.rmSync(path.join(home, 'profile.md'), { force: true });
  fs.rmSync(path.join(home, 'voice-samples.md'), { force: true });
  assert.strictEqual(voice.mode(), 'auto');
  assert.strictEqual(onb.nextStep().next.id, 'profile');
  require('../lib/profession').saveProfile({ role: 'Enfermera jefe', city: 'Lima', country: 'Perú', goal: 'job', language: 'es' });
  assert.strictEqual(onb.nextStep().next.id, 'first_post');
  assert.strictEqual(onb.nextStep().defaults.posts_per_week, 2);
  // No connection: the post is saved to paste by hand.
  const prevTok = process.env.LINKEDIN_ACCESS_TOKEN;
  delete process.env.LINKEDIN_ACCESS_TOKEN;
  try {
    const img = path.join(home, 'media', 'x.png');
    fs.writeFileSync(img, 'png');
    const ex = onb.exportPost({ text: 'Lo que nadie ve de un turno de noche en urgencias.\n\nTres cosas que aprendí.\n\n¿Cuál fue tu turno más difícil?', images: [img] });
    assert.ok(fs.existsSync(path.join(ex.folder, 'post.txt')));
    assert.ok(fs.existsSync(path.join(ex.folder, 'imagen-1.png')));
    assert.ok(ex.how_to_post.length >= 3);
    const ns = onb.nextStep();
    assert.ok(ns.state.first_post);
    assert.ok(!ns.next || ns.next.optional, 'after the first post everything left is optional (connecting included)');
  } finally { process.env.LINKEDIN_ACCESS_TOKEN = prevTok; }
  // Auto voice: publishing rebuilds voice-samples.md.
  store.recordPublished({ text: 'Mi primer post real sobre prevención de caídas en pacientes mayores, con tres pasos simples.', format: 'text', tags: [] });
  assert.match(fs.readFileSync(path.join(home, 'voice-samples.md'), 'utf8'), /prevención de caídas/);
  assert.ok(voice.recordEdit('Texto viejo del borrador', 'Texto nuevo y más corto', 'abc'));
  assert.strictEqual(voice.status().recent_edits.at(-1).ref, 'abc');
  const added = voice.addSamples(['Un post pegado por la usuaria que habla de su vocación y de cómo empezó en enfermería hace diez años.']);
  assert.strictEqual(added.added, 1);
  assert.strictEqual(voice.mode(), 'samples');
  assert.match(fs.readFileSync(path.join(home, 'voice-samples.md'), 'utf8'), /Pasted sample 1/);
  fs.rmSync(path.join(home, 'profile.md'), { force: true });
});

test('doctor --fix repairs what it can; cloud check is all green or says exactly what is missing; renew page', async () => {
  reset();
  const onb = require('../lib/onboarding');
  fs.rmSync(path.join(home, 'ready'), { recursive: true, force: true });
  const settings = store.readJson('settings.json', {});
  store.writeJson('settings.json', { ...settings, timezone: undefined });
  fs.writeFileSync(path.join(home, 'profile.md'), '# Mi perfil de LinkedIn\n\n- Quién soy: Vendedor de seguros\n- Idioma: español\n');
  const q = store.addToQueue({ text: 'Post que falló por la red', publish_at: new Date(Date.now() + 86400000).toISOString() });
  store.updateQueueItem(q.id, { status: 'failed', last_error: 'fetch failed (ECONNRESET)' });
  const f = await onb.doctorFix();
  assert.ok(f.fixed.some((x) => /ready/.test(x)));
  assert.ok(f.fixed.some((x) => /timezone/.test(x)));
  assert.ok(f.fixed.some((x) => /profile\.md/.test(x)));
  assert.ok(f.fixed.some((x) => /back in the queue/.test(x)));
  assert.strictEqual(store.loadQueue().find((x) => x.id === q.id).status, 'scheduled');
  assert.match(fs.readFileSync(path.join(home, 'profile.md'), 'utf8'), /Familia de oficio: Ventas/);
  store.writeJson('settings.json', { ...store.readJson('settings.json', {}), timezone: 'America/Bogota' });

  const srv = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<li></li>'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.LINKEDIN_JOBS_BASE = `http://127.0.0.1:${srv.address().port}`;
  try {
    const c = await require('../lib/cloud').cloudCheck();
    const by = Object.fromEntries(c.checks.map((x) => [x.check, x]));
    assert.ok(by['LinkedIn token'].ok, JSON.stringify(by['LinkedIn token']));
    assert.ok(by['LinkedIn Jobs reachable (www.linkedin.com)'].ok);
    assert.ok(by['Queue ready to publish (dry run)'].ok);
    assert.strictEqual(c.all_green, true, JSON.stringify(c.checks));
    srv.close();
    process.env.LINKEDIN_JOBS_BASE = 'http://127.0.0.1:9';
    const bad = await require('../lib/cloud').cloudCheck();
    assert.strictEqual(bad.all_green, false);
    assert.match(bad.checks.find((x) => /Jobs/.test(x.check)).detail, /www\.linkedin\.com/);
  } finally { delete process.env.LINKEDIN_JOBS_BASE; srv.close(); }
  store.removeFromQueue(q.id);

  const w = require('../lib/wizard');
  const { url } = await w.startWizard({ port: 0, open: false, renew: true });
  try {
    const html = await (await fetch(url)).text();
    assert.match(html, /RENEW=true/);
    assert.doesNotThrow(() => new Function(html.match(/<script>([\s\S]*)<\/script>/)[1]));
    const base = url.split('?')[0]; const k = url.split('k=')[1];
    assert.strictEqual((await fetch(`${base}shot/1?k=${k}`)).status, 404, 'no screenshot yet: nothing shown');
    const pdf = path.join(home, 'media', 'cv-test.pdf');
    const cv = await (await fetch(`${base}api/cv?k=${k}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Hoja de vida.pdf', data: fs.readFileSync(pdf).toString('base64') }) })).json();
    assert.strictEqual(cv.fields.role, 'Auxiliar de aseo');
    assert.ok(fs.existsSync(path.join(home, 'uploads', 'Hoja de vida.pdf')));
  } finally { w.stopWizard(); }
  fs.rmSync(path.join(home, 'profile.md'), { force: true });
});

// ---------- zero maintenance: self-healing queue, notify only when needed, weekly email, defaults ----------
test('self-healing: a failing post does not block the queue; temporary errors retry with backoff; only "action" alerts reach the outbox', async () => {
  reset();
  store.writeJson('outbox.json', []);
  store.writeJson('notified.json', {});
  const li = require('../lib/linkedin');
  const orig = li.createPost;
  const now = new Date();
  const a = store.addToQueue({ text: 'Post A que falla por la red y se reintenta solo', publish_at: new Date(now - 60000).toISOString() });
  const b = store.addToQueue({ text: 'Post B que sale aunque A falle', publish_at: new Date(now - 30000).toISOString() });
  let calls = 0;
  li.createPost = async (item) => { calls++; if (item.text.startsWith('Post A')) { const e = new Error('LinkedIn 503'); e.status = 503; throw e; } return orig(item); };
  try {
    const r = await publishDue({ now });
    assert.strictEqual(r.published, 1, JSON.stringify(r));
    const qa = store.loadQueue().find((x) => x.id === a.id);
    assert.strictEqual(qa.status, 'scheduled', 'temporary error: still queued');
    assert.ok(new Date(qa.publish_at) > now, 'retried later (backoff)');
    assert.strictEqual(store.loadQueue().find((x) => x.id === b.id).status, 'published', 'the rest of the queue goes on');
    assert.strictEqual(store.readJson('outbox.json', []).length, 0, 'nothing to bother the user with yet');
    // A permanent error: marked failed, an "action" alert, and nothing else stops.
    store.updateQueueItem(a.id, { publish_at: new Date(now - 1000).toISOString() });
    li.createPost = async () => { const e = new Error('LinkedIn 422 bad request'); e.status = 422; throw e; };
    await publishDue({ now });
    assert.strictEqual(store.loadQueue().find((x) => x.id === a.id).status, 'failed');
    const box = store.readJson('outbox.json', []);
    assert.strictEqual(box.length, 1);
    assert.match(box[0].message, /FAILED/);
    // A late post moved to the next slot is information, not a reason to email.
    require('../lib/system').addAlert('Post x was 9 h late and was moved', { level: 'info' });
    assert.strictEqual(store.readJson('outbox.json', []).length, 1);
    assert.ok(calls >= 1);
  } finally { li.createPost = orig; reset(); }
});

test('notify: alerts by the user\'s own SMTP once per kind, weekly informative email, profile suggested once; defaults for the cloud', async () => {
  reset();
  const net = require('node:net');
  const notify = require('../lib/notify');
  const prof = require('../lib/profession');
  const got = [];
  const smtp = net.createServer((s) => {
    let data = ''; let inData = false;
    s.write('220 fake\r\n');
    s.on('data', (d) => {
      const txt = d.toString('utf8');
      if (inData) { data += txt; if (data.endsWith('\r\n.\r\n')) { got.push(data); inData = false; s.write('250 ok\r\n'); } return; }
      for (const line of txt.split('\r\n').filter(Boolean)) {
        if (/^EHLO/.test(line)) s.write('250-fake\r\n250 AUTH PLAIN\r\n');
        else if (/^AUTH/.test(line)) s.write('235 ok\r\n');
        else if (/^(MAIL|RCPT)/.test(line)) s.write('250 ok\r\n');
        else if (line === 'DATA') { inData = true; data = ''; s.write('354 go\r\n'); }
        else if (line === 'QUIT') { s.write('221 bye\r\n'); s.end(); }
      }
    });
  });
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  const env = { SMTP_USER: 'ana@example.com', SMTP_PASSWORD: 'abcdefghijklmnop', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_SECURE: 'false', SMTP_STARTTLS: '0' };
  const decode = (m) => { const b = m.split('\r\n\r\n').slice(1).join('').replace(/\r\n\.\r\n$/, '').replace(/\s/g, ''); try { return Buffer.from(b, 'base64').toString('utf8'); } catch { return m; } };
  try {
    store.writeJson('outbox.json', []); store.writeJson('notified.json', {}); store.writeJson('digest.json', {});
    fs.rmSync(path.join(home, 'PERFIL-SUGERIDO.md'), { force: true });
    planner.saveSettings({ timezone: 'America/Bogota', weekly_email: true });
    prof.saveProfile({ role: 'Auxiliar de aseo', city: 'Cali', country: 'Colombia', goal: 'job', language: 'es' });
    assert.ok(prof.ensureProfileSuggestion().created);
    assert.strictEqual(prof.ensureProfileSuggestion().created, false, 'only once');
    const sug = fs.readFileSync(path.join(home, 'PERFIL-SUGERIDO.md'), 'utf8');
    assert.match(sug, /Titular/); assert.match(sug, /Auxiliar de aseo/); assert.match(sug, /Abierta\/o a nuevas oportunidades/);

    // Without SMTP nothing is sent, nothing breaks.
    require('../lib/system').addAlert('Token expires in 5 days.', { level: 'action', key: 'token-expiring' });
    const quiet = await notify.notify({ now: new Date('2026-12-14T15:00:00Z') });
    assert.strictEqual(quiet.alerts_waiting, 1);
    Object.assign(process.env, env);
    store.recordPublished({ text: 'Cinco trucos de limpieza que uso cada día en hoteles, con tiempos reales.', format: 'image', tags: [], url: 'https://www.linkedin.com/feed/update/urn:li:share:1', published_at: new Date('2026-12-12T15:00:00Z').toISOString() });
    store.addToQueue({ text: 'Qué productos nunca mezclar: la lista que tengo pegada en el carro', publish_at: '2026-12-16T13:00:00Z' });
    // Monday 10:00 in Bogotá: the alert and the weekly email go out.
    const mon = new Date('2026-12-14T15:00:00Z');
    const r = await notify.notify({ now: mon });
    assert.strictEqual(r.alerts, 1);
    assert.strictEqual(r.weekly, true, JSON.stringify(r));
    assert.strictEqual(got.length, 2);
    const alertMail = decode(got[0]);
    assert.match(alertMail, /necesita algo de ti/);
    const weekly = decode(got[1]);
    assert.match(weekly, /No tienes que hacer nada/);
    assert.match(weekly, /PUBLICADO ESTA SEMANA \(1\)/);
    assert.match(weekly, /productos nunca mezclar/);
    assert.match(weekly, /TU PERFIL/, 'profile suggestion travels in the first weekly email');
    // Same alert again the same day: not emailed twice. Weekly email: not twice in a week, profile not again.
    require('../lib/system').addAlert('Token expires in 5 days.', { level: 'action', key: 'token-expiring' });
    assert.strictEqual(store.readJson('outbox.json', []).length, 0);
    const again = await notify.notify({ now: new Date('2026-12-14T20:00:00Z') });
    assert.strictEqual(again.weekly, false);
    assert.doesNotMatch(notify.buildDigest({ now: new Date('2026-12-21T15:00:00Z') }).text, /TU PERFIL/);
    planner.saveSettings({ weekly_email: false });
    assert.strictEqual(notify.digestDue(new Date('2026-12-21T15:00:00Z')).due, false, 'can be turned off');
    planner.saveSettings({ weekly_email: true });
  } finally {
    for (const k of Object.keys(env)) delete process.env[k];
    smtp.close();
    reset();
  }

  // Cloud defaults: autopilot unless the user chose; the ideas inbox; jobs mode.
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'lap-repo-'));
  fs.writeFileSync(path.join(home, 'profile.md'), prof.profileMarkdown({ role: 'Contador', language: 'es' }));
  require('../lib/cloud').initCloud({ dir: repo, dataRepo: 'ana/datos' });
  assert.match(fs.readFileSync(path.join(repo, 'data', 'profile.md'), 'utf8'), /approval: autopilot/);
  assert.ok(fs.existsSync(path.join(repo, 'data', 'inbox', 'ideas', 'README.md')));
  const repo2 = fs.mkdtempSync(path.join(os.tmpdir(), 'lap-repo-'));
  fs.writeFileSync(path.join(home, 'profile.md'), prof.profileMarkdown({ role: 'Contador', language: 'es', approval: 'review' }));
  require('../lib/cloud').initCloud({ dir: repo2, dataRepo: 'ana/datos' });
  const p2 = fs.readFileSync(path.join(repo2, 'data', 'profile.md'), 'utf8');
  assert.match(p2, /approval: review/); assert.doesNotMatch(p2, /autopilot/, 'an existing choice is kept');
  fs.mkdirSync(path.join(home, 'inbox', 'ideas'), { recursive: true });
  fs.writeFileSync(path.join(home, 'inbox', 'ideas', 'idea.txt'), 'La declaración de renta vence en agosto: post con las fechas por último dígito.');
  assert.match(require('../lib/brief').buildBrief(), /declaración de renta/);
  fs.rmSync(path.join(home, 'inbox', 'ideas'), { recursive: true, force: true });
  fs.rmSync(path.join(home, 'profile.md'), { force: true });
  const jobs = require('../lib/jobs');
  const prevMode = jobs.config().mode;
  assert.strictEqual(prevMode, 'email_and_list');
  jobs.saveConfig({ mode: 'email_only' });
  const lj = require('../lib/linkedinjobs');
  lj.saveOffer({ id: '4200000001', company: 'Omega', url: lj.jobUrl('4200000001'), description: 'x', emails: [] });
  assert.throws(() => jobs.addApplication({ company: 'Omega', role: 'Contador', url: lj.jobUrl('4200000001'), subject: 'Postulación Contador — Ana Pérez', body: 'x'.repeat(400) }), /email_only/);
  jobs.saveConfig({ mode: 'email_and_list' });
});

// ---------- renamed to Kairo: old data folder, old variable, old CLI name and old workflow keep working ----------
test('Kairo rename: ~/.linkedin-autopilot and LINKEDIN_AUTOPILOT_HOME still work, KAIRO_HOME wins, old workflow replaced', () => {
  const cli = path.join(__dirname, '..', 'cli.js');
  const dirOf = (env) => JSON.parse(execFileSync(process.execPath, ['-e', 'console.log(JSON.stringify(require(process.argv[1]).dataDir()))', path.join(__dirname, '..', 'lib', 'store.js')], { env, encoding: 'utf8' }));
  const base = { PATH: process.env.PATH };
  const h1 = fs.mkdtempSync(path.join(os.tmpdir(), 'kairo-home-'));
  assert.strictEqual(dirOf({ ...base, HOME: h1, USERPROFILE: h1 }), path.join(h1, '.kairo'), 'new users: ~/.kairo');
  const h2 = fs.mkdtempSync(path.join(os.tmpdir(), 'kairo-home-'));
  fs.mkdirSync(path.join(h2, '.linkedin-autopilot'));
  assert.strictEqual(dirOf({ ...base, HOME: h2, USERPROFILE: h2 }), path.join(h2, '.linkedin-autopilot'), 'existing users keep their folder');
  assert.strictEqual(dirOf({ ...base, HOME: h2, USERPROFILE: h2, LINKEDIN_AUTOPILOT_HOME: '/tmp/old-var' }), '/tmp/old-var');
  assert.strictEqual(dirOf({ ...base, HOME: h2, USERPROFILE: h2, LINKEDIN_AUTOPILOT_HOME: '/tmp/old-var', KAIRO_HOME: '/tmp/new-var' }), '/tmp/new-var');
  assert.match(execFileSync(process.execPath, [cli, 'help'], { env: process.env, encoding: 'utf8' }), /kairo \(alias: linkedin-autopilot\)/);
  const pkg = require('../package.json');
  assert.deepStrictEqual(Object.keys(pkg.bin).sort(), ['kairo', 'linkedin-autopilot']);
  assert.strictEqual(require('../.claude-plugin/plugin.json').name, 'kairo');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'bin', 'kairo')));
  // The old plugin folder name still resolves (old workflows clone the repo and run plugins/linkedin-autopilot/cli.js).
  assert.ok(fs.existsSync(path.join(__dirname, '..', '..', 'linkedin-autopilot', 'cli.js')));
  // Cloud: the new workflow replaces the old one, never both.
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kairo-repo-'));
  fs.mkdirSync(path.join(repo, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.github', 'workflows', 'linkedin-autopilot.yml'), 'old');
  const r = require('../lib/cloud').initCloud({ dir: repo, dataRepo: 'ana/kairo-data' });
  assert.ok(fs.existsSync(path.join(repo, '.github', 'workflows', 'kairo.yml')));
  assert.ok(!fs.existsSync(path.join(repo, '.github', 'workflows', 'linkedin-autopilot.yml')));
  assert.ok(r.written.some((x) => /removed .*linkedin-autopilot\.yml/.test(x)));
  const wf = fs.readFileSync(path.join(repo, '.github', 'workflows', 'kairo.yml'), 'utf8');
  assert.match(wf, /plugins\/kairo\/cli\.js/);
  assert.match(wf, /KAIRO_HOME/);
  assert.match(fs.readFileSync(path.join(repo, 'WEEKLY_WRITER.md'), 'utf8'), /samuelmora01\/kairo/);
});

test('profile.md with bold labels ("- **Quién:** …") is read correctly', () => {
  const prof = require('../lib/profession');
  const f = prof.parseProfile('# Perfil\n\n- **Quién:** QA tester junior, 1 año en pruebas manuales\n- **Temas**: testing, calidad\n- **Ciudad:** Medellín\n- **Modalidad de trabajo:** remoto\n');
  assert.strictEqual(f.role, 'QA tester junior, 1 año en pruebas manuales');
  assert.strictEqual(f.topics, 'testing, calidad');
  assert.strictEqual(f.city, 'Medellín');
  const d = prof.deriveProfile(f);
  assert.strictEqual(d.family, 'tech');
  assert.deepStrictEqual(d.jobs.keywords, ['QA tester junior']);
  assert.strictEqual(d.jobs.f_WT, '2');
  assert.deepStrictEqual(d.pillars, ['testing', 'calidad']);
});
