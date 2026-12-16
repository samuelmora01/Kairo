'use strict';
// AI image generation (Google Gemini image models) + rendering of queued posts that
// still need their picture. The key comes from GEMINI_API_KEY (a GitHub secret in
// cloud mode) or `gemini_api_key` in credentials.json — it is never written elsewhere.
const fs = require('fs');
const path = require('path');
const store = require('./store');

const DEFAULT_MODEL = 'gemini-2.5-flash-image';
const ASPECTS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];

// What the plugin adds to every prompt, by how the picture will be used.
const USES = {
  // full page under text (poster, carousel cover): text goes on the lower part
  background: 'Vertical 4:5 composition. The main subject sits in the upper half; the lower 45% is calm, dark and uncluttered because a headline will be placed there.',
  // wide band on top of an infographic
  hero: 'Wide banner composition, subject centered, generous dark margins on the bottom edge.',
  // the picture is the whole post (no overlay)
  full: 'Vertical 4:5 composition for a LinkedIn feed post, bold and readable on a phone.',
};
const NO_TEXT = 'Absolutely no text, letters, words, numbers, code, logos, UI screenshots or watermarks anywhere in the image.';
const STYLE = 'Eye-catching, high contrast, vivid but professional, modern 3D/editorial illustration style, cinematic lighting, sharp focus, one clear focal point, works as a thumbnail.';

function apiKey() {
  const k = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || (store.readJson('credentials.json', {}) || {}).gemini_api_key || '').trim().replace(/^["']|["']$/g, '');
  if (k && (k.length < 30 || /^[A-Z_]+$/.test(k))) throw Object.assign(new Error('The GEMINI_API_KEY is a placeholder, not a real key: create one at aistudio.google.com → Get API key.'), { code: 'NO_KEY' });
  if (!k) throw Object.assign(new Error('No image key: set GEMINI_API_KEY (Google AI Studio → Get API key; image models need billing enabled, about US$0.04 per image). In cloud mode add it as a GitHub secret.'), { code: 'NO_KEY' });
  return k;
}

/** POST generateContent with retries on 429/5xx; throws with a helpful message. */
async function callGemini(model, body) {
  const base = (process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
  let res, json;
  for (let attempt = 1; ; attempt++) {
    res = await fetch(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey() },
      body: JSON.stringify(body),
    });
    json = await res.json().catch(() => ({}));
    if (res.ok || attempt >= 3 || !(res.status === 429 || res.status >= 500)) break;
    await new Promise((r) => setTimeout(r, (process.env.LINKEDIN_AUTOPILOT_FAST_RETRY ? 10 : 4000) * attempt));
  }
  if (!res.ok) {
    const msg = (json.error && json.error.message) || `HTTP ${res.status}`;
    const hint = res.status === 429 ? ' (quota: image models usually need billing enabled in Google AI Studio)' : res.status === 404 ? ` (model "${model}" not found: set GEMINI_IMAGE_MODEL / GEMINI_AI_DESIGN_MODEL or settings)` : '';
    // A key that does not work (invalid, no billing, no quota) is treated like a missing key:
    // posts wait for it until 2 h before they are due instead of going out without pictures.
    const unusable = res.status === 401 || res.status === 403 || res.status === 429 || (res.status === 400 && /api key|API_KEY/i.test(msg));
    throw Object.assign(new Error(`Gemini ${model} failed: ${msg}${hint}`), { status: res.status, ...(unusable ? { code: 'NO_KEY' } : {}) });
  }
  return json;
}

function buildPrompt(prompt, { use = 'background', text = false, style } = {}) {
  return [prompt.trim(), style || STYLE, USES[use] || '', text ? '' : NO_TEXT].filter(Boolean).join('\n');
}

/**
 * generateImage({ prompt, output, aspect_ratio, use, text, model }) → { path, mime, model, bytes }
 * `use`: background | hero | full. `text: true` lets the model draw text (short words only).
 */
function cloudflareCreds() {
  const account = String(process.env.CLOUDFLARE_ACCOUNT_ID || (store.readJson('credentials.json', {}) || {}).cloudflare_account_id || '').trim();
  const token = String(process.env.CLOUDFLARE_API_TOKEN || (store.readJson('credentials.json', {}) || {}).cloudflare_api_token || '').trim();
  return account.length >= 20 && token.length >= 20 && !/^[A-Z_]+$/.test(token) ? { account, token } : null;
}
function geminiConfigured() { try { apiKey(); return true; } catch { return false; } }

/** Which free/paid image services are usable, in order of preference. */
function imageProviders(o = {}) {
  const want = o.provider || process.env.IMAGE_PROVIDER;
  const all = [];
  if (geminiConfigured()) all.push('gemini');
  if (cloudflareCreds() && !(o.references && o.references.length) && !o.raw) all.push('cloudflare');
  return want ? all.filter((p) => p === want) : all;
}

/**
 * generateImage({ prompt, output, aspect_ratio, use, text, model, provider }) → { path, mime, model, provider, bytes }
 * Providers: Gemini (paid; also does full designs with text) and Cloudflare Workers AI (FLUX, free daily
 * allowance; art only). The first one that works wins; a key that does not work falls through to the next.
 */
async function generateImage(o) {
  if (!o || !o.prompt) throw new Error('Give a prompt describing the picture.');
  const providers = imageProviders(o);
  if (!providers.length) {
    throw Object.assign(new Error('No image service: add the free CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN (Workers AI) or a GEMINI_API_KEY.'), { code: 'NO_KEY' });
  }
  let last;
  for (const p of providers) {
    try { return p === 'cloudflare' ? await generateCloudflare(o) : await generateGemini(o); } catch (e) {
      last = e;
      if (e.code !== 'NO_KEY') throw e;
    }
  }
  throw last;
}

function saveImage(o, buf, mime) {
  const ext = /jpe?g/.test(mime) ? '.jpg' : /webp/.test(mime) ? '.webp' : '.png';
  let out = path.resolve(o.output || path.join(store.dataDir(), 'images', `art-${Date.now()}${ext}`));
  if (path.extname(out).toLowerCase() !== ext) out = out.replace(/\.[a-z]+$/i, '') + ext;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, buf);
  return out;
}

async function generateCloudflare(o) {
  const c = cloudflareCreds();
  const model = o.cf_model || process.env.CLOUDFLARE_IMAGE_MODEL || '@cf/black-forest-labs/flux-1-schnell';
  const base = (process.env.CLOUDFLARE_API_BASE || 'https://api.cloudflare.com').replace(/\/$/, '');
  // FLUX makes square pictures; the designs crop them to the layout. Composition hints go in the prompt.
  const prompt = (o.raw ? o.prompt : buildPrompt(o.prompt, o)).slice(0, 2000);
  let res, json;
  for (let attempt = 1; ; attempt++) {
    res = await fetch(`${base}/client/v4/accounts/${c.account}/ai/run/${model}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${c.token}` },
      body: JSON.stringify({ prompt, steps: 8 }),
    });
    json = await res.json().catch(() => ({}));
    if (res.ok || attempt >= 3 || !(res.status === 429 || res.status >= 500)) break;
    await new Promise((r) => setTimeout(r, (process.env.LINKEDIN_AUTOPILOT_FAST_RETRY ? 10 : 4000) * attempt));
  }
  const b64 = json && json.result && json.result.image;
  if (!res.ok || !b64) {
    const msg = (json.errors && json.errors.map((e) => e.message).join('; ')) || `HTTP ${res.status}`;
    const unusable = res.status === 401 || res.status === 403 || res.status === 429 || /auth|token|limit|neurons/i.test(msg);
    throw Object.assign(new Error(`Cloudflare Workers AI failed: ${msg}${res.status === 429 ? ' (free daily allowance used up; it resets at 00:00 UTC)' : ''}`), { status: res.status, ...(unusable ? { code: 'NO_KEY' } : {}) });
  }
  const buf = Buffer.from(b64, 'base64');
  const mime = buf[0] === 0x89 ? 'image/png' : 'image/jpeg';
  return { path: saveImage(o, buf, mime), mime, model, provider: 'cloudflare', bytes: buf.length, aspect_ratio: '1:1' };
}

async function generateGemini(o) {
  const model = o.model || process.env.GEMINI_IMAGE_MODEL || require('./planner').settings().image_model || DEFAULT_MODEL;
  const aspect = o.aspect_ratio || (o.use === 'hero' ? '16:9' : '4:5');
  if (!ASPECTS.includes(aspect)) throw new Error(`aspect_ratio must be one of ${ASPECTS.join(', ')}`);
  const parts0 = (o.references || []).map((f) => ({ inlineData: { mimeType: /\.jpe?g$/i.test(f) ? 'image/jpeg' : /\.webp$/i.test(f) ? 'image/webp' : 'image/png', data: fs.readFileSync(f).toString('base64') } }));
  const json = await callGemini(model, {
    contents: [{ parts: [...parts0, { text: o.raw ? o.prompt : buildPrompt(o.prompt, o) }] }],
    generationConfig: { responseModalities: ['IMAGE', 'TEXT'], imageConfig: { aspectRatio: aspect } },
  });
  const parts = ((json.candidates || [])[0] || {}).content?.parts || [];
  const img = parts.find((p) => p.inlineData || p.inline_data);
  if (!img) {
    const why = parts.map((p) => p.text).filter(Boolean).join(' ') || (json.candidates && json.candidates[0] && json.candidates[0].finishReason) || 'no image returned';
    throw new Error(`Image generation returned no picture: ${why}. Rephrase the prompt.`);
  }
  const data = img.inlineData || img.inline_data;
  const mime = data.mimeType || data.mime_type || 'image/png';
  const buf = Buffer.from(data.data, 'base64');
  return { path: saveImage(o, buf, mime), mime, model, provider: 'gemini', bytes: buf.length, aspect_ratio: aspect };
}

/**
 * Render one design spec, generating its AI art first when it has `image_prompt`.
 * kind: html (Claude's HTML design, spec {file|html}) | ai | poster | infographic | carousel. spec paths are relative to baseDir.
 * Returns the carousel/poster/infographic result plus `art` (generated files) and warnings.
 */
async function renderDesign(kind, spec, { output, baseDir = process.cwd(), opts = {} } = {}) {
  const c = require('./carousel');
  const warnings = [];
  const art = [];
  const outBase = path.resolve(baseDir, output || `design-${Date.now()}`).replace(/\.[a-z]+$/i, '');
  const gen = async (prompt, use, suffix) => {
    try {
      const r = await generateImage({ prompt, use, output: `${outBase}-${suffix}.png`, aspect_ratio: use === 'hero' ? '16:9' : '4:5' });
      art.push(r.path);
      return r.path;
    } catch (e) {
      if (kind === 'poster' || (e.code === 'NO_KEY' && opts.require_art)) throw e;
      warnings.push(`${e.message} — rendered without AI art.`);
      return null;
    }
  };
  if (kind === 'html') {
    // Claude's own HTML/CSS design, drawn by headless Chrome: free, exact text, no key.
    const sp = typeof spec === 'string' ? { file: spec } : spec || {};
    const r = require('./htmldesign').renderHtml({ html: sp.html, file: sp.file && path.resolve(baseDir, sp.file), baseDir, output: `${outBase}.png`, scale: sp.scale || opts.scale || 1, style: sp.style || opts.style });
    return { kind, image: r.image, art: [], checks: r.checks, warnings: r.warnings };
  }
  if (kind === 'ai') {
    // Whole design drawn by the AI in the user's style, proofread; typos that survive → exact-text design.
    try {
      const r = await require('./aidesign').makeAiDesign(spec, { output: outBase });
      if (r.ok) return { kind, image: r.image, art: [], attempts: r.attempts, model: r.model, warnings };
      warnings.push(`AI design kept typos after ${r.attempts} tries (${r.errors.map((e) => `"${e.seen}"→"${e.expected}"`).join(', ')}): used the exact-text design instead.`);
      fs.rmSync(r.image, { force: true });
    } catch (e) {
      if (e.code === 'NO_KEY' && opts.require_art && !cloudflareCreds()) throw e;
      if (e.code !== 'NO_KEY' || geminiConfigured()) warnings.push(`AI design failed (${e.message}): used the exact-text design instead.`);
    }
    const fb = { ...spec, image_prompt: spec.image_prompt || spec.scene };
    const fbKind = fb.items && fb.items.length >= 2 ? 'infographic' : fb.image_prompt ? 'poster' : 'infographic';
    const r = await renderDesign(fbKind, fb, { output: `${outBase}-exact`, baseDir, opts });
    return { ...r, kind: `ai→${fbKind}`, warnings: [...warnings, ...r.warnings] };
  }
  const o = { ...spec, ...opts, base_dir: baseDir };
  delete o.require_art;
  if (kind === 'carousel') {
    const slides = (Array.isArray(spec) ? spec : spec.slides).map((s) => ({ ...s }));
    for (let i = 0; i < slides.length; i++) {
      if (slides[i].image_prompt && !slides[i].image) slides[i].image = await gen(slides[i].image_prompt, i === 0 || slides[i].kind === 'cover' ? 'background' : 'hero', `art${i + 1}`) || undefined;
    }
    const r = c.makeCarousel(slides, { ...(Array.isArray(spec) ? {} : spec), ...opts, base_dir: baseDir, output: `${outBase}.pdf` });
    return { kind, document: r.path, pages: r.pages, art, warnings: [...warnings, ...r.warnings] };
  }
  const s = { ...spec };
  if (s.image_prompt && !s.image) s.image = await gen(s.image_prompt, kind === 'infographic' ? 'hero' : 'background', 'art') || undefined;
  const r = kind === 'poster' ? c.makePoster(s, { ...o, output: `${outBase}.pdf` }) : c.makeInfographic(s, { ...o, output: `${outBase}.pdf` });
  if (!r.image) warnings.push('No PNG/JPEG could be made (install poppler-utils).');
  return { kind, image: r.image, pdf: r.pdf, art, warnings: [...warnings, ...r.warnings] };
}

/**
 * Queue items may carry `render: { kind, spec, output }` instead of ready media: the
 * picture is generated in the cloud (where the key lives) before the post is due.
 * Paths are relative to the data folder. A rendered item gets `images` / `document`.
 */
async function renderPending({ dry = false, now = new Date() } = {}) {
  const dataDir = store.dataDir();
  const pending = store.loadQueue().filter((x) => x.render && !x.render.done && ['scheduled', 'draft'].includes(x.status));
  if (dry) return { pending: pending.length, ids: pending.map((x) => x.id) };
  const results = [];
  for (const item of pending) {
    const r = item.render;
    try {
      const output = r.output || `media/${String(item.publish_at || '').slice(0, 10) || 'post'}-${item.id}`;
      // Without a key, wait (the user may still add it) until 2 h before the post, then go without AI art.
      const wait = item.publish_at && new Date(item.publish_at) - now > 2 * 3600000;
      const spec = r.kind === 'html' ? { file: r.file, html: r.html, style: r.style, ...(r.spec || {}) } : r.spec || r.slides;
      const out = await renderDesign(r.kind || 'poster', spec, { output, baseDir: dataDir, opts: { ...(r.opts || {}), require_art: wait } });
      const rel = (p) => path.relative(dataDir, p).split(path.sep).join('/');
      const patch = { render: { ...r, done: true, rendered_at: new Date().toISOString(), art: out.art.map(rel), warnings: out.warnings } };
      if (out.document) { patch.document = rel(out.document); patch.document_title = item.document_title || r.title || (r.spec && r.spec.title) || 'Carousel'; }
      else if (out.image) patch.images = [rel(out.image)];
      else throw new Error(out.warnings.join(' | ') || 'nothing rendered');
      store.updateQueueItem(item.id, patch);
      results.push({ id: item.id, ok: true, media: patch.document || patch.images[0], art: patch.render.art, warnings: out.warnings });
    } catch (e) {
      store.updateQueueItem(item.id, { render: { ...r, last_error: e.message } });
      if (e.code === 'NO_KEY') { results.push({ id: item.id, ok: false, waiting_for_key: true, error: e.message }); continue; }
      require('./system').addAlert(`Post ${item.id}: image not rendered — ${e.message}`, { level: 'info' });
      results.push({ id: item.id, ok: false, error: e.message });
    }
  }
  return { rendered: results.filter((x) => x.ok).length, results };
}

module.exports = { imageProviders, cloudflareCreds, generateImage, renderDesign, renderPending, buildPrompt, callGemini, apiKey, DEFAULT_MODEL };
