'use strict';

// Zero-dependency PDF carousel generator for LinkedIn document posts.
// 1080×1350 (4:5, what the mobile feed shows biggest), standard PDF fonts
// (Helvetica / Helvetica-Bold, WinAnsi: covers Spanish, French, German,
// Portuguese…). Emoji and other symbols outside WinAnsi are dropped.

const fs = require('fs');
const path = require('path');

const W = 1080;
const H = 1350;
const M = 96; // margin

// Advance widths (1/1000 em) for ASCII 32..126 from the Adobe AFM files.
const REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

// Unicode → WinAnsi bytes for the 0x80-0x9F block.
const CP1252 = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };
const SUBST = { '→': '»', '⇒': '»', '←': '«', '✓': '', '✔': '', '✅': '', '❌': '×', '★': '*', '≈': '~', '≠': '!=', '≥': '>=', '≤': '<=', ' ': ' ' };

function clean(s) {
  return [...String(s ?? '')]
    .map((c) => SUBST[c] ?? c)
    .join('')
    .split('')
    .filter((c) => { const cp = c.codePointAt(0); return c === '\n' || (cp >= 32 && cp <= 126) || (cp >= 0xa0 && cp <= 0xff) || CP1252[cp]; })
    .join('')
    .replace(/[ \t]+/g, ' ');
}

function charWidth(c, bold) {
  const t = bold ? BOLD : REG;
  const cp = c.charCodeAt(0);
  if (cp >= 32 && cp <= 126) return t[cp - 32];
  const base = c.normalize('NFD')[0];
  const bcp = base.charCodeAt(0);
  if (bcp >= 32 && bcp <= 126) return t[bcp - 32];
  if (c === '•') return 350;
  if (c === '—') return 1000;
  if (c === '–') return 556;
  if (c === '…') return 1000;
  return 556;
}

function textWidth(s, size, bold) {
  let w = 0;
  for (const c of s) w += charWidth(c, bold);
  return (w * size) / 1000;
}

function wrap(text, size, bold, maxW) {
  const lines = [];
  for (const para of clean(text).split('\n')) {
    if (!para.trim()) { lines.push(''); continue; }
    let line = '';
    for (const word of para.trim().split(' ')) {
      const test = line ? `${line} ${word}` : word;
      if (textWidth(test, size, bold) <= maxW || !line) line = test;
      else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines;
}

function hex(color) {
  const m = /^#?([0-9a-f]{6})$/i.exec(color || '');
  if (!m) throw new Error(`Bad colour ${color}: use #RRGGBB`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => (x / 255).toFixed(3)).join(' ');
}

function enc(s) {
  let out = '';
  for (const c of s) {
    const cp = c.codePointAt(0);
    const b = CP1252[cp] || (cp <= 0xff ? cp : 0x3f);
    out += b.toString(16).padStart(2, '0');
  }
  return `<${out}>`;
}

const THEMES = {
  blue: { bg: '#0A66C2', fg: '#FFFFFF', accent: '#FFD166', muted: '#CFE3F7', card: '#0B5AAB' },
  dark: { bg: '#111418', fg: '#F5F7FA', accent: '#4CC9F0', muted: '#9AA4B2', card: '#1C2127' },
  light: { bg: '#FAFAF7', fg: '#14171A', accent: '#0A66C2', muted: '#5B6470', card: '#EEF1F4' },
  warm: { bg: '#FFF4E6', fg: '#2B1B0E', accent: '#E8590C', muted: '#7A5C44', card: '#FFE3C2' },
  green: { bg: '#0F3D2E', fg: '#F1F8F4', accent: '#7CE0A3', muted: '#A9CDB9', card: '#14503C' },
};

class Page {
  constructor() { this.ops = []; this.images = []; this.alphas = new Set(); }
  rect(x, y, w, h, color) { this.ops.push(`${hex(color)} rg ${x} ${H - y - h} ${w} ${h} re f`); }
  // Semi-transparent rectangle (alpha 0-1, kept to 0.1%).
  shade(x, y, w, h, color, alpha) {
    const a = Math.round(Math.min(1, Math.max(0, alpha)) * 1000);
    if (!a) return;
    this.alphas.add(a);
    this.ops.push(`q /GA${a} gs ${hex(color)} rg ${x.toFixed(2)} ${(H - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f Q`);
  }
  // Fade from transparent at y to `to` alpha at y+h (and solid below). Layers all run
  // down to the bottom of the box, so there are no seams between bands.
  fade(x, y, w, h, color, to) {
    const steps = 60;
    const A = (k) => to * Math.min(1, Math.pow(k, 0.9) * 1.25);
    for (let i = 1; i <= steps; i++) {
      const prev = A((i - 1) / steps);
      const a = 1 - (1 - A(i / steps)) / (1 - prev);
      const top = y + ((i - 1) * h) / steps;
      this.shade(x, top, w, y + h - top, color, a);
    }
  }
  // Draw an image (from lib/image) filling the box, cropped like CSS object-fit: cover.
  image(img, x, y, w, h) {
    const name = `Im${this.images.length + 1}`;
    this.images.push({ name, img });
    const s = Math.max(w / img.width, h / img.height);
    const iw = img.width * s;
    const ih = img.height * s;
    const ix = x + (w - iw) / 2;
    const iy = y + (h - ih) / 2;
    this.ops.push(`q ${x} ${H - y - h} ${w} ${h} re W n ${iw.toFixed(2)} 0 0 ${ih.toFixed(2)} ${ix.toFixed(2)} ${(H - iy - ih).toFixed(2)} cm /${name} Do Q`);
  }
  text(s, x, y, size, bold, color) { this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${hex(color)} rg ${x.toFixed(1)} ${(H - y - size * 0.8).toFixed(1)} Td ${enc(s)} Tj ET`); }
}

// Fit a block of text in a box by shrinking the font.
function fit(text, { maxW, maxH, start, min, bold, leading = 1.22 }) {
  for (let size = start; size >= min; size -= 2) {
    const lines = wrap(text, size, bold, maxW);
    if (lines.length * size * leading <= maxH) return { size, lines, height: lines.length * size * leading, leading };
  }
  const lines = wrap(text, min, bold, maxW);
  const max = Math.max(1, Math.floor(maxH / (min * leading)));
  return { size: min, lines: lines.slice(0, max), height: Math.min(lines.length, max) * min * leading, leading, truncated: lines.length > max };
}

function drawBlock(page, block, x, y, bold, color) {
  block.lines.forEach((l, i) => { if (l) page.text(l, x, y + i * block.size * block.leading, block.size, bold, color); });
  return y + block.height;
}

function renderSlide(slide, i, n, o, t) {
  const p = new Page();
  const kind = slide.kind || (i === 0 ? 'cover' : i === n - 1 && n > 2 ? 'cta' : 'content');
  const innerW = W - 2 * M;
  p.rect(0, 0, W, H, t.bg);
  const art = slide.image ? loadArt(slide.image) : null;
  const fullArt = art && kind !== 'content';
  const BAND = 470;
  if (fullArt) {
    p.image(art, 0, 0, W, H);
    p.shade(0, 0, W, H, t.bg, 0.1);
    p.fade(0, H * 0.18, W, H * 0.82, t.bg, 0.97);
  } else if (art) {
    p.image(art, 0, 0, W, BAND);
    p.fade(0, BAND * 0.45, W, BAND * 0.55 + 1, t.bg, 1);
  }

  // footer
  const footY = H - M - 44;
  p.rect(M, footY - 28, innerW, 3, t.muted);
  if (o.author_name) p.text(clean(o.author_name), M, footY, 30, true, t.fg);
  if (o.author_handle) p.text(clean(o.author_handle), M, footY + 38, 24, false, t.muted);
  const pageLbl = `${i + 1}/${n}`;
  p.text(pageLbl, W - M - textWidth(pageLbl, 26, true), footY + 4, 26, true, t.muted);
  if (i < n - 1) {
    const swipe = clean(o.swipe_label || 'Swipe »');
    p.text(swipe, W - M - textWidth(swipe, 26, true), footY + 40, 26, true, t.accent);
  }

  const top = art && !fullArt ? BAND + 10 : M + 20;
  const bottom = footY - 70;
  const warnings = [];

  if (fullArt) {
    // Text sits on the dark lower part of the picture.
    const title = fit(slide.title || '', { maxW: innerW, maxH: 430, start: kind === 'cover' ? 96 : 80, min: 48, bold: true, leading: 1.1 });
    const sub = slide.body ? fit(Array.isArray(slide.body) ? slide.body.join('\n') : slide.body, { maxW: innerW, maxH: 220, start: 42, min: 26, bold: false, leading: 1.28 }) : null;
    let y = bottom - title.height - (sub ? sub.height + 34 : 0);
    p.rect(M, y - 44, 120, 12, t.accent);
    y = drawBlock(p, title, M, y, true, t.fg) + 34;
    if (sub) drawBlock(p, sub, M, y, false, kind === 'cover' ? t.muted : t.fg);
    if (title.truncated) warnings.push(`slide ${i + 1}: title cut`);
    if (sub && sub.truncated) warnings.push(`slide ${i + 1}: text cut`);
  } else if (kind === 'cover') {
    p.rect(M, top, 120, 12, t.accent);
    let y = top + 80;
    const title = fit(slide.title || '', { maxW: innerW, maxH: (bottom - y) * 0.68, start: 104, min: 56, bold: true, leading: 1.12 });
    y = drawBlock(p, title, M, y, true, t.fg) + 40;
    if (slide.body) {
      const sub = fit(slide.body, { maxW: innerW, maxH: bottom - y, start: 44, min: 28, bold: false });
      drawBlock(p, sub, M, y, false, t.muted);
      if (sub.truncated) warnings.push(`slide ${i + 1}: subtitle cut`);
    }
    if (title.truncated) warnings.push(`slide ${i + 1}: title cut`);
  } else if (kind === 'cta') {
    const title = fit(slide.title || '', { maxW: innerW, maxH: 420, start: 88, min: 48, bold: true, leading: 1.12 });
    const body = slide.body ? fit(slide.body, { maxW: innerW, maxH: bottom - top - title.height - 108, start: 48, min: 28, bold: false, leading: 1.3 }) : null;
    const total = title.height + 108 + (body ? body.height : 0);
    let y = top + Math.max(0, (bottom - top - total) * 0.4);
    y = drawBlock(p, title, M, y, true, t.fg) + 48;
    p.rect(M, y, 120, 10, t.accent);
    y += 60;
    if (body) drawBlock(p, body, M, y, false, t.fg);
  } else {
    const title = fit(slide.title || '', { maxW: innerW, maxH: 340, start: 72, min: 44, bold: true, leading: 1.14 });
    const bodyText = slide.body ? (Array.isArray(slide.body) ? slide.body.map((b) => `• ${b}`).join('\n') : slide.body) : '';
    const avail = bottom - top;
    const card = bodyText ? fit(bodyText, { maxW: innerW - 80, maxH: avail - 110 - title.height - 44 - 80, start: 48, min: 28, bold: false, leading: 1.34 }) : null;
    const total = 110 + title.height + (card ? 44 + card.height + 80 : 0);
    let y = top + Math.max(0, (avail - total) * 0.42);
    p.text(String(slide.number ?? i).padStart(2, '0'), M, y, 64, true, t.accent);
    y += 110;
    y = drawBlock(p, title, M, y, true, t.fg) + 44;
    if (card) {
      p.rect(M, y, innerW, card.height + 80, t.card);
      drawBlock(p, card, M + 40, y + 40, false, t.fg);
      if (card.truncated) warnings.push(`slide ${i + 1}: body too long, cut — split it into two slides`);
    }
    if (title.truncated) warnings.push(`slide ${i + 1}: title cut`);
  }
  return { page: p, warnings };
}

const artCache = new Map();
function loadArt(file) {
  if (!artCache.has(file)) artCache.set(file, require('./image').readImage(file));
  return artCache.get(file);
}

function buildPdf(pages, meta) {
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  const catalog = add(null);
  const pagesObj = add(null);
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [];
  for (const pg of pages) {
    const ops = typeof pg === 'string' ? pg : pg.ops.join('\n');
    const stream = Buffer.from(ops, 'latin1');
    const content = add(`<< /Length ${stream.length} >>\nstream\n${ops}\nendstream`);
    let extra = '';
    if (pg.images && pg.images.length) {
      const xo = pg.images.map(({ name, img }) => `/${name} ${add(`<< /Type /XObject /Subtype /Image ${img.dict} /Length ${img.data.length} >>\nstream\n${img.data.toString('latin1')}\nendstream`)} 0 R`);
      extra += ` /XObject << ${xo.join(' ')} >>`;
    }
    if (pg.alphas && pg.alphas.size) extra += ` /ExtGState << ${[...pg.alphas].map((a) => `/GA${a} << /ca ${(a / 1000).toFixed(3)} /CA ${(a / 1000).toFixed(3)} >>`).join(' ')} >>`;
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>${extra} >> /Contents ${content} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const info = add(`<< /Title ${enc(clean(meta.title || 'Carousel'))} /Author ${enc(clean(meta.author || ''))} /Producer (linkedin-autopilot) >>`);

  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/**
 * slides: [{ title, body (string or array of bullets), kind?: cover|content|cta }]
 * opts: { output, theme (name or {bg,fg,accent,muted,card}), author_name, author_handle, swipe_label }
 */
function makeCarousel(slides, opts = {}) {
  if (!Array.isArray(slides) || slides.length < 2) throw new Error('A carousel needs at least 2 slides (6-12 works best).');
  if (slides.length > 300) throw new Error('LinkedIn documents allow at most 300 pages.');
  const t = typeof opts.theme === 'object' && opts.theme ? { ...THEMES.blue, ...opts.theme } : THEMES[opts.theme || 'blue'];
  if (!t) throw new Error(`Unknown theme ${opts.theme}. Use one of: ${Object.keys(THEMES).join(', ')} or {bg,fg,accent,muted,card}.`);
  const warnings = [];
  let n = 0;
  const pages = slides.map((s, i) => {
    const slide = { ...s };
    if (!slide.kind && i > 0 && !(i === slides.length - 1 && slides.length > 2)) slide.number = ++n;
    if (slide.image && opts.base_dir) slide.image = path.resolve(opts.base_dir, slide.image);
    const r = renderSlide(slide, i, slides.length, opts, t);
    warnings.push(...r.warnings);
    return r.page;
  });
  const dropped = slides.flatMap((s) => [s.title, ...[].concat(s.body || [])]).join(' ');
  if (clean(dropped).replace(/\s/g, '').length < String(dropped).replace(/[\s‍️]/g, '').length * 0.98) warnings.push('Some characters (emoji or rare symbols) cannot be drawn with the built-in fonts and were removed.');
  const pdf = buildPdf(pages, { title: slides[0].title, author: opts.author_name });
  const output = path.resolve(opts.output || path.join(require('./store').dataDir(), 'carousels', `carousel-${Date.now()}.pdf`));
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, pdf);
  return { path: output, pages: slides.length, bytes: pdf.length, warnings };
}

/**
 * One-page cheat-sheet ("infographic"): a title, an optional subtitle and 3-8
 * items ({ title, body }) on a single 1080×1350 page — the single-image format.
 * Writes a PDF and, when `pdftoppm` (poppler) is installed, a PNG next to it.
 */
function makeInfographic(spec, opts = {}) {
  const items = spec.items || [];
  if (items.length < 2 || items.length > 10) throw new Error('An infographic needs 2-10 items (5-8 reads best).');
  const t = typeof opts.theme === 'object' && opts.theme ? { ...THEMES.blue, ...opts.theme } : THEMES[opts.theme || 'blue'];
  if (!t) throw new Error(`Unknown theme ${opts.theme}.`);
  const p = new Page();
  const warnings = [];
  const MI = 64; // tighter margin: more room for content
  const fullW = W - 2 * MI;
  p.rect(0, 0, W, H, t.bg);
  const art = spec.image ? loadArt(path.resolve(opts.base_dir || '.', spec.image)) : null;
  const title = fit(spec.title || '', { maxW: fullW, maxH: 190, start: 72, min: 44, bold: true, leading: 1.1 });
  let y;
  if (art) {
    // Hero picture on top, title over its faded lower edge.
    const HERO = items.length > 6 ? 430 : 500;
    p.image(art, 0, 0, W, HERO);
    p.fade(0, HERO * 0.35, W, HERO * 0.65 + 1, t.bg, 1);
    y = HERO - title.height - 6;
    p.rect(MI, y - 30, 110, 10, t.accent);
  } else {
    p.rect(MI, 56, 110, 10, t.accent);
    y = 92;
  }
  y = drawBlock(p, title, MI, y, true, t.fg) + 14;
  if (spec.subtitle) {
    const sub = fit(spec.subtitle, { maxW: fullW, maxH: 70, start: 30, min: 22, bold: false });
    y = drawBlock(p, sub, MI, y, false, t.muted) + 10;
  }
  y += 18;
  const footY = H - 64 - 30;
  const bottom = footY - 30;
  const cols = items.length > 5 ? 2 : 1;
  const rows = Math.ceil(items.length / cols);
  const gap = 18;
  const cardW = (fullW - (cols - 1) * gap) / cols;
  const cardH = (bottom - y - (rows - 1) * gap) / rows;
  items.forEach((it, i) => {
    const cx = MI + (i % cols) * (cardW + gap);
    const cy = y + Math.floor(i / cols) * (cardH + gap);
    p.rect(cx, cy, cardW, cardH, t.card);
    p.rect(cx, cy, 8, cardH, t.accent);
    const pad = 26;
    const head = fit(it.title || '', { maxW: cardW - 2 * pad, maxH: cardH * 0.45, start: cols === 1 ? 40 : 34, min: 22, bold: true, leading: 1.1 });
    let yy = drawBlock(p, head, cx + pad, cy + pad, true, t.accent) + 10;
    const bodyText = Array.isArray(it.body) ? it.body.join('\n') : (it.body || '');
    if (bodyText) {
      const body = fit(bodyText, { maxW: cardW - 2 * pad, maxH: cy + cardH - pad - yy, start: cols === 1 ? 30 : 26, min: 18, bold: false, leading: 1.25 });
      drawBlock(p, body, cx + pad, yy, false, t.fg);
      if (body.truncated) warnings.push(`item ${i + 1}: text cut — shorten it`);
    }
    if (head.truncated) warnings.push(`item ${i + 1}: title cut`);
  });
  if (opts.author_name) p.text(clean(opts.author_name), MI, footY, 26, true, t.fg);
  if (opts.author_handle) p.text(clean(opts.author_handle), MI, footY + 32, 22, false, t.muted);
  if (spec.footer) { const f = clean(spec.footer); p.text(f, W - MI - textWidth(f, 24, true), footY + 8, 24, true, t.accent); }
  if (title.truncated) warnings.push('title cut');
  const r = writePage(p, { title: spec.title, author: opts.author_name }, opts.output, 'infographic', warnings);
  return { ...r, items: items.length, ai_art: !!art, warnings };
}

/**
 * Poster: one eye-catching image (AI-generated art) filling the page, with the exact
 * title/subtitle drawn on top. For opinions, stories and announcements.
 * spec: { image, title, subtitle?, kicker?, footer? }
 */
function makePoster(spec, opts = {}) {
  if (!spec.image) throw new Error('A poster needs an image (generate one with generate-image / linkedin_generate_image).');
  if (!spec.title) throw new Error('A poster needs a title.');
  const t = typeof opts.theme === 'object' && opts.theme ? { ...THEMES.dark, ...opts.theme } : THEMES[opts.theme || 'dark'];
  if (!t) throw new Error(`Unknown theme ${opts.theme}.`);
  const art = loadArt(path.resolve(opts.base_dir || '.', spec.image));
  const p = new Page();
  const warnings = [];
  const MI = 80;
  const fullW = W - 2 * MI;
  p.rect(0, 0, W, H, t.bg);
  p.image(art, 0, 0, W, H);
  p.shade(0, 0, W, H, t.bg, 0.1);
  p.fade(0, H * 0.18, W, H * 0.82, t.bg, 0.97);
  const footY = H - 64 - 30;
  const title = fit(spec.title, { maxW: fullW, maxH: 420, start: 100, min: 52, bold: true, leading: 1.08 });
  const sub = spec.subtitle ? fit(spec.subtitle, { maxW: fullW, maxH: 170, start: 40, min: 26, bold: false, leading: 1.28 }) : null;
  let y = footY - 60 - title.height - (sub ? sub.height + 30 : 0);
  if (spec.kicker) { const k = clean(spec.kicker).toUpperCase(); p.text(k, MI, y - 64, 28, true, t.accent); }
  else p.rect(MI, y - 44, 120, 12, t.accent);
  y = drawBlock(p, title, MI, y, true, t.fg) + 30;
  if (sub) drawBlock(p, sub, MI, y, false, t.muted);
  if (opts.author_name) p.text(clean(opts.author_name), MI, footY, 26, true, t.fg);
  if (opts.author_handle) p.text(clean(opts.author_handle), MI, footY + 32, 22, false, t.muted);
  if (spec.footer) { const f = clean(spec.footer); p.text(f, W - MI - textWidth(f, 24, true), footY + 8, 24, true, t.accent); }
  if (title.truncated) warnings.push('title cut — shorten it');
  if (sub && sub.truncated) warnings.push('subtitle cut — shorten it');
  const r = writePage(p, { title: spec.title, author: opts.author_name }, opts.output, 'poster', warnings);
  return { ...r, warnings };
}

// Write a one-page PDF and, with poppler's pdftoppm, a PNG next to it (LinkedIn image posts need PNG/JPG).
function writePage(p, meta, out, kind, warnings) {
  const pdf = buildPdf([p], meta);
  const output = path.resolve(out || path.join(require('./store').dataDir(), 'images', `${kind}-${Date.now()}.pdf`));
  const pdfPath = output.replace(/\.(png|jpe?g)$/i, '.pdf');
  fs.mkdirSync(path.dirname(pdfPath), { recursive: true });
  fs.writeFileSync(pdfPath, pdf);
  // Pages with a picture are exported as JPEG (much smaller than PNG for photo-like art).
  const jpeg = p.images.length > 0 || /\.jpe?g$/i.test(output);
  let image = null;
  try {
    const base = pdfPath.replace(/\.pdf$/i, '');
    require('child_process').execFileSync('pdftoppm', [...(jpeg ? ['-jpeg', '-jpegopt', 'quality=92'] : ['-png']), '-r', '108', '-singlefile', pdfPath, base], { stdio: 'ignore' });
    image = `${base}.${jpeg ? 'jpg' : 'png'}`;
  } catch {
    warnings.push('pdftoppm (poppler-utils) not found: only the PDF was written. Install poppler to get the image, or post the PDF as a one-page document.');
  }
  return { pdf: pdfPath, image, png: image };
}

module.exports = { makeCarousel, makeInfographic, makePoster, wrap, textWidth, clean, THEMES };
