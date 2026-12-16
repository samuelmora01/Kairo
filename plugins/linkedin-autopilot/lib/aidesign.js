'use strict';
// Full AI designs: the image model draws the whole infographic (art, icons and text) in the
// user's own style, using their past designs and mascot as references. A vision model then
// proofreads the picture against the exact texts; typos are sent back for correction, and if
// they survive, the caller falls back to the exact-text designs.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const { generateImage, callGemini, apiKey } = require('./imagegen');

const DEFAULT_AI_MODEL = 'gemini-3-pro-image-preview'; // best at text in pictures; falls back to the flash model
const CHECK_MODEL = 'gemini-2.5-flash';

const LAYOUTS = {
  steps: 'A numbered vertical list of steps on the right or centre: each step is a rounded dark card with a numbered circle, a colourful 3D-style icon, a bold title and one short line. A big headline block on top.',
  grid: 'A grid of rounded dark cards (2 columns), each with a colourful 3D-style icon, a bold title and one short line (commands, if any, in a monospace pill). A big headline block on top.',
  versus: 'A split comparison: left panel (red cross badge, the "before"/wrong side, a messy illustrated scene) VS right panel (green check badge, the "after"/right side, a clean organised scene), a glowing lightning "VS" between them. Headline on top.',
  poster: 'One big striking illustrated scene with the headline huge on top and the subtitle under it; few words, maximum impact.',
};

const DEFAULT_BRAND = {
  style: 'Premium tech infographic for LinkedIn, rich and polished: dark background with subtle glow, neon accents, glassy rounded cards with thin glowing borders, colourful 3D-style icons and illustrations, a huge bold headline where one key word is highlighted, a few hand-lettered accent phrases with small arrows, a clear call-to-action sticker. Strong hierarchy, generous contrast, very readable on a phone. Spanish typography with correct accents.',
  mascot: 'a friendly cartoon 3D mascot that fits the topic',
  palette: 'dark navy base with neon accents (vary the accent colours per post: purple/orange, cyan/green, magenta/yellow…)',
};

// The AI look follows the profile's design style (lib/profession.js) when brand.json does not set one.
const AI_STYLES = {
  'clean-pro': { style: 'Premium professional infographic for LinkedIn, clean and trustworthy: light background, navy text, one calm blue accent, white rounded cards with soft shadows, simple flat icons, a huge bold headline where one key word is highlighted, a clear call-to-action sticker. Lots of white space, very readable on a phone. Spanish typography with correct accents.', palette: 'white and light grey base, navy text, blue accent (vary a second accent per post: teal, orange, green…)' },
  warm: { style: 'Warm and friendly infographic for LinkedIn: cream paper background, terracotta, olive and mustard accents, rounded cards, friendly hand-drawn style icons and illustrations, a huge bold headline where one key word is highlighted, a few hand-lettered notes, a clear call-to-action sticker. Close and human, very readable on a phone. Spanish typography with correct accents.', palette: 'cream base with terracotta, olive and mustard accents' },
  elegant: { style: 'Elegant premium infographic for LinkedIn: black background, ivory text and gold accents, refined serif headlines, thin gold lines and a frame, minimal line icons, generous spacing, a discreet call-to-action. Sophisticated, very readable on a phone. Spanish typography with correct accents.', palette: 'black and ivory with gold accents' },
  photo: { style: 'Infographic for LinkedIn built around a realistic photographic scene of the professional at work (no real person\'s face), dark gradient over the lower part with the text on top, bold headline, translucent cards, a clear call-to-action sticker. Very readable on a phone. Spanish typography with correct accents.', palette: 'natural photo colours with a yellow accent' },
};

function profileStyle() {
  try {
    const p = require('./profession').loadProfile();
    return p.exists && p.derived.family !== 'general' ? p.derived.style : null;
  } catch { return null; }
}

function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; }

function brandDir() { return path.join(store.dataDir(), 'brand'); }

function loadBrand() {
  const own = store.readJson('brand/brand.json', {}) || {};
  const st = own.style ? null : AI_STYLES[profileStyle()];
  const b = { ...DEFAULT_BRAND, ...(st || {}), ...own };
  const dir = brandDir();
  const refs = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort() : [];
  b.mascot_image = refs.find((f) => /^mascot/i.test(f)) ? path.join(dir, refs.find((f) => /^mascot/i.test(f))) : null;
  b.style_images = refs.filter((f) => /^style/i.test(f)).slice(0, 3).map((f) => path.join(dir, f));
  return b;
}

/** Every string the picture must show, exactly (what the proofreader checks). */
function expectedTexts(spec) {
  const out = [spec.title, spec.highlight, spec.subtitle, spec.callout, spec.cta, spec.footer];
  for (const it of spec.items || []) out.push(it.title, it.body);
  for (const b of spec.benefits || []) out.push(b);
  if (spec.left) out.push(spec.left.title, spec.left.body);
  if (spec.right) out.push(spec.right.title, spec.right.body);
  return out.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim());
}

function buildDesignPrompt(spec, brand) {
  const layout = LAYOUTS[spec.layout || (spec.left ? 'versus' : spec.items && spec.items.length ? 'steps' : 'poster')] || LAYOUTS.steps;
  const q = (s) => `"${s}"`;
  const lines = [
    `Design a tall vertical ${spec.aspect_ratio || '2:3'} LinkedIn infographic in Spanish: dense, rich and polished, many small visual elements, readable on a phone.`,
    `Style: ${brand.style}`,
    spec.palette ? '' : `Colours: ${brand.palette}.`,
    brand.style_images && brand.style_images.length ? 'The attached designs are only examples of the quality level and richness wanted. Create an ORIGINAL composition for this topic: do not copy their layout, characters, text, logos or colours literally.' : '',
    spec.palette ? `Palette for this post: ${spec.palette}.` : '',
    spec.mascot ? `Include ${typeof spec.mascot === 'string' ? spec.mascot : brand.mascot}${brand.mascot_image && spec.mascot === true ? ' (the character in the attached mascot reference, same look)' : ''}, ${spec.mascot_pose || 'reacting to the content'}.` : 'No mascot unless it really helps the illustration.',
    `Layout: ${layout}`,
    spec.scene ? `Illustration: ${spec.scene}` : '',
    '',
    'TEXT — write exactly these texts, letter by letter, with these accents, and no other words (except tiny icon labels):',
    `- Headline: ${q(spec.title)}${spec.highlight ? ` (highlight the words ${q(spec.highlight)})` : ''}`,
    spec.subtitle ? `- Subtitle: ${q(spec.subtitle)}` : '',
    ...(spec.items || []).map((it, i) => `- ${spec.layout === 'grid' ? 'Card' : 'Step'} ${i + 1}: title ${q(it.title)}${it.body ? `, line ${q(it.body)}` : ''}`),
    spec.left ? `- Left panel: title ${q(spec.left.title)}${spec.left.body ? `, text ${q(spec.left.body)}` : ''}` : '',
    spec.right ? `- Right panel: title ${q(spec.right.title)}${spec.right.body ? `, text ${q(spec.right.body)}` : ''}` : '',
    spec.callout ? `- Brush-script callout: ${q(spec.callout)}` : '',
    ...(spec.benefits || []).map((b) => `- Bottom benefits bar item: ${q(b)}`),
    spec.cta ? `- Question box at the bottom: ${q(spec.cta)}` : '',
    spec.footer ? `- Corner sticker: ${q(spec.footer)}` : '',
    '',
    'Commands and code must be in a monospace font, exactly as written. Double-check spelling and accents (á é í ó ú ñ ¿ ¡). No watermark, no fake UI text, no lorem ipsum.',
  ];
  return lines.filter((l) => l !== '').join('\n');
}

/** Ask a vision model to compare the picture's text with what it must say. */
async function proofread(imagePath, expected) {
  const model = process.env.GEMINI_TEXT_MODEL || CHECK_MODEL;
  const buf = fs.readFileSync(imagePath);
  const mime = /\.jpe?g$/i.test(imagePath) ? 'image/jpeg' : 'image/png';
  const prompt = [
    'You are a strict Spanish proofreader. Read every word visible in this image.',
    'These are the texts it must contain, exactly:',
    ...expected.map((s) => `- ${s}`),
    'Report each expected text that is missing, misspelled, has wrong/missing accents, changed letters, or garbled characters, and any other visible word that is misspelled or gibberish.',
    'Ignore line breaks, letter case and tiny decorative icon labels. Reply only JSON: {"ok": boolean, "errors": [{"expected": "...", "seen": "..."}]}',
  ].join('\n');
  const json = await callGemini(model, {
    contents: [{ parts: [{ inlineData: { mimeType: mime, data: buf.toString('base64') } }, { text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0 },
  });
  const text = ((json.candidates || [])[0] || {}).content?.parts?.map((p) => p.text || '').join('') || '{}';
  let r;
  try { r = JSON.parse(text.replace(/^```json\s*|```$/g, '')); } catch { r = { ok: false, errors: [{ expected: '(proofreader)', seen: 'unreadable answer' }] }; }
  const errors = Array.isArray(r.errors) ? r.errors : [];
  return { ok: !!r.ok && errors.length === 0, errors };
}

/**
 * Generate a full AI design, proofread it and fix typos (up to `attempts`).
 * Returns { image, ok, errors, attempts, model } — `ok: false` means typos survived.
 */
async function makeAiDesign(spec, { output, attempts = 3, model } = {}) {
  apiKey();
  if (!spec.title) throw new Error('An AI design needs at least a title.');
  const brand = loadBrand();
  // One style example per post (rotating), so the look varies instead of cloning a template.
  const pick = brand.style_images.length ? [brand.style_images[Math.abs(hash(spec.title)) % brand.style_images.length]] : [];
  const refs = [...pick, ...(brand.mascot_image && spec.mascot === true ? [brand.mascot_image] : [])];
  const expected = expectedTexts(spec);
  const base = path.resolve(output || path.join(store.dataDir(), 'images', `design-${Date.now()}`)).replace(/\.[a-z]+$/i, '');
  let useModel = model || process.env.GEMINI_AI_DESIGN_MODEL || require('./planner').settings().ai_design_model || DEFAULT_AI_MODEL;
  const tries = [];
  let prompt = buildDesignPrompt(spec, brand);
  let editFrom = null;
  for (let i = 1; i <= attempts; i++) {
    let img;
    try {
      img = await generateImage({ prompt, raw: true, references: editFrom ? [editFrom] : refs, output: `${base}-v${i}.png`, aspect_ratio: spec.aspect_ratio || require('./planner').settings().ai_aspect_ratio || '2:3', model: useModel });
    } catch (e) {
      if (e.status === 404 && useModel !== require('./imagegen').DEFAULT_MODEL) { useModel = require('./imagegen').DEFAULT_MODEL; i--; continue; }
      throw e;
    }
    const check = await proofread(img.path, expected);
    tries.push({ path: img.path, ...check });
    if (check.ok) break;
    // Correct the same picture: keep the design, fix only the words.
    editFrom = img.path;
    prompt = [
      'Edit this infographic: keep the exact same design, layout, colours, mascot and illustrations. Only fix the text.',
      'Correct these mistakes (write the expected text exactly, with its accents):',
      ...check.errors.map((e) => `- "${e.seen}" must read "${e.expected}"`),
      'All the texts the image must show:',
      ...expected.map((s) => `- "${s}"`),
    ].join('\n');
  }
  const best = tries.reduce((a, b) => (b.errors.length < a.errors.length ? b : a));
  const final = `${base}.png`;
  fs.copyFileSync(best.path, final);
  for (const t of tries) if (t.path !== final) fs.rmSync(t.path, { force: true });
  return { image: final, ok: best.ok, errors: best.errors, attempts: tries.length, model: useModel };
}

module.exports = { makeAiDesign, proofread, buildDesignPrompt, expectedTexts, loadBrand, LAYOUTS, DEFAULT_AI_MODEL };
