'use strict';
/**
 * Plain text out of a PDF, with no dependencies: enough for a CV or LinkedIn's "Save to PDF"
 * profile. Handles uncompressed and FlateDecode content streams, literal and hex strings, the
 * text operators Tj TJ ' " and fonts with a ToUnicode map (what LinkedIn and most CV makers use)
 * or a simple 8-bit encoding. Scanned PDFs (pictures of text) give little or nothing: then
 * Claude reads the file itself or asks the user.
 */
const fs = require('fs');
const zlib = require('zlib');

function inflate(buf) {
  for (const fn of [zlib.inflateSync, zlib.inflateRawSync, (b) => zlib.inflateSync(b, { finishFlush: zlib.constants.Z_SYNC_FLUSH })]) {
    try { return fn(buf); } catch { /* next */ }
  }
  return null;
}

/** Every object: { num, dict, stream (decoded Buffer or null) }. */
function objects(pdf) {
  const s = pdf.toString('latin1');
  const out = new Map();
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    const end = s.indexOf('endobj', start);
    if (end < 0) break;
    const body = s.slice(start, end);
    const si = body.search(/\bstream\r?\n/);
    let dict = body;
    let stream = null;
    if (si >= 0) {
      dict = body.slice(0, si);
      const dataStart = start + si + body.slice(si).match(/^stream\r?\n/)[0].length;
      let dataEnd = s.lastIndexOf('endstream', end);
      const lenM = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
      if (lenM && dataStart + Number(lenM[1]) <= dataEnd) dataEnd = dataStart + Number(lenM[1]);
      let raw = pdf.subarray(dataStart, dataEnd);
      if (/\/FlateDecode/.test(dict)) raw = inflate(raw) || Buffer.alloc(0);
      else if (/\/Filter/.test(dict)) raw = null; // images and other filters: not text
      stream = raw;
    }
    out.set(Number(m[1]), { num: Number(m[1]), dict, stream });
    re.lastIndex = end;
  }
  // Object streams (PDF 1.5+): objects packed inside a compressed stream.
  for (const o of [...out.values()]) {
    if (!/\/Type\s*\/ObjStm/.test(o.dict) || !o.stream) continue;
    const txt = o.stream.toString('latin1');
    const first = Number((o.dict.match(/\/First\s+(\d+)/) || [])[1] || 0);
    const nums = txt.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < nums.length; i += 2) {
      const from = first + nums[i + 1];
      const to = i + 3 < nums.length ? first + nums[i + 3] : txt.length;
      if (!out.has(nums[i])) out.set(nums[i], { num: nums[i], dict: txt.slice(from, to), stream: null });
    }
  }
  return out;
}

const hexBytes = (h) => { const c = h.replace(/[^0-9a-f]/gi, ''); return Buffer.from(c.length % 2 ? c + '0' : c, 'hex'); };

/** ToUnicode CMap → { map: Map<code, string>, bytes: 1|2 } */
function parseCMap(txt) {
  const map = new Map();
  let bytes = 1;
  const cs = txt.match(/begincodespacerange([\s\S]*?)endcodespacerange/);
  if (cs) { const h = cs[1].match(/<([0-9a-f]+)>/i); if (h) bytes = Math.max(1, h[1].length / 2); }
  const u16 = (h) => { const b = hexBytes(h); let r = ''; for (let i = 0; i + 1 < b.length; i += 2) r += String.fromCharCode(b.readUInt16BE(i)); return r; };
  for (const blk of txt.match(/beginbfchar([\s\S]*?)endbfchar/g) || []) {
    for (const p of blk.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]*)>/gi)) map.set(parseInt(p[1], 16), u16(p[2]));
  }
  for (const blk of txt.match(/beginbfrange([\s\S]*?)endbfrange/g) || []) {
    for (const p of blk.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(<([0-9a-f]*)>|\[([^\]]*)\])/gi)) {
      const a = parseInt(p[1], 16); const b = parseInt(p[2], 16);
      if (b - a > 65535) continue;
      if (p[4] !== undefined) {
        const base = u16(p[4]);
        for (let c = a; c <= b; c++) map.set(c, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + (c - a)));
      } else {
        const list = [...p[5].matchAll(/<([0-9a-f]*)>/gi)].map((x) => u16(x[1]));
        for (let c = a; c <= b && c - a < list.length; c++) map.set(c, list[c - a]);
      }
    }
  }
  return { map, bytes };
}

// WinAnsi bytes 0x80-0x9F (the rest of Latin-1 maps to itself).
const WIN = { 0x80: '€', 0x82: '‚', 0x84: '„', 0x85: '…', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x99: '™' };
function decodeBytes(buf, font) {
  if (font && font.map.size) {
    let r = '';
    for (let i = 0; i + font.bytes - 1 < buf.length; i += font.bytes) {
      const code = font.bytes === 2 ? buf.readUInt16BE(i) : buf[i];
      r += font.map.has(code) ? font.map.get(code) : '';
    }
    return r;
  }
  let r = '';
  for (const b of buf) r += WIN[b] || String.fromCharCode(b);
  return r;
}

function literal(s, i) { // s[i] === '(' → [Buffer, next index]
  const out = [];
  let depth = 1;
  i++;
  while (i < s.length && depth) {
    const c = s[i];
    if (c === '\\') {
      const n = s[i + 1];
      const esc = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 };
      if (esc[n] !== undefined) { out.push(esc[n]); i += 2; continue; }
      if (/[0-7]/.test(n)) { const o = s.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)[0]; out.push(parseInt(o, 8) & 255); i += 1 + o.length; continue; }
      if (n === '\r' || n === '\n') { i += n === '\r' && s[i + 2] === '\n' ? 3 : 2; continue; }
      i += 2; continue;
    }
    if (c === '(') depth++;
    if (c === ')') { depth--; if (!depth) { i++; break; } }
    out.push(c.charCodeAt(0) & 255);
    i++;
  }
  return [Buffer.from(out), i];
}

/** Text of one content stream, using the page's fonts (name → cmap). */
function streamText(content, fonts) {
  const s = content.toString('latin1');
  let font = null;
  let out = '';
  let lastY = null;
  const ops = [];
  let i = 0;
  const push = (t) => { out += t; };
  while (i < s.length) {
    const c = s[i];
    if (c === '(') { const [b, n] = literal(s, i); ops.push({ str: b }); i = n; continue; }
    if (c === '<' && s[i + 1] !== '<') { const e = s.indexOf('>', i); ops.push({ str: hexBytes(s.slice(i + 1, e)) }); i = e + 1; continue; }
    if (c === '[') { ops.push({ arr: true }); i++; continue; }
    if (c === ']') { ops.push({ endArr: true }); i++; continue; }
    if (c === '%') { const e = s.indexOf('\n', i); i = e < 0 ? s.length : e; continue; }
    const m = /^(\/[^\s/<>[\]()]+|-?\d*\.?\d+|[A-Za-z'"*]+)/.exec(s.slice(i, i + 64));
    if (!m) { i++; continue; }
    const tok = m[1];
    i += tok.length;
    if (tok[0] === '/' || /^-?\d*\.?\d+$/.test(tok)) { ops.push({ v: tok }); continue; }
    // operator
    if (tok === 'Tf') { const name = (ops.filter((o) => o.v && o.v[0] === '/').pop() || {}).v; font = fonts[name && name.slice(1)] || null; }
    else if (tok === 'Tj' || tok === "'" || tok === '"') {
      const st = [...ops].reverse().find((o) => o.str);
      if (tok !== 'Tj') push('\n');
      if (st) push(decodeBytes(st.str, font));
    } else if (tok === 'TJ') {
      const start = ops.map((o) => !!o.arr).lastIndexOf(true);
      for (const o of ops.slice(start + 1)) {
        if (o.str) push(decodeBytes(o.str, font));
        else if (o.v && Number(o.v) < -300) push(' ');
      }
    } else if (tok === 'Td' || tok === 'TD' || tok === 'Tm' || tok === 'T*') {
      // New line when the pen moves vertically; horizontal moves are kerning or the same line.
      const nums = ops.filter((o) => o.v && o.v[0] !== '/').map((o) => Number(o.v));
      const y = nums[nums.length - 1] || 0;
      let nl = tok === 'T*';
      if (tok === 'Tm') { nl = lastY !== null && Math.abs(y - lastY) > 1; lastY = y; }
      else if (tok !== 'T*' && Math.abs(y) > 1) { nl = true; if (lastY !== null) lastY -= y; }
      if (nl && out && !/\n$/.test(out)) push('\n');
    }
    if (!['BT'].includes(tok)) ops.length = 0;
  }
  return out;
}

/** Text of a PDF (Buffer or path). Returns { text, pages, chars }. */
function pdfText(input) {
  const pdf = Buffer.isBuffer(input) ? input : fs.readFileSync(input);
  if (pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('Not a PDF file.');
  if (/\/Encrypt\b/.test(pdf.toString('latin1'))) throw new Error('This PDF is password-protected or encrypted: save it again without protection, or paste its text.');
  const objs = objects(pdf);
  const ref = (v) => { const m = String(v || '').match(/(\d+)\s+\d+\s+R/); return m ? objs.get(Number(m[1])) : null; };
  const cmapCache = new Map();
  const fontsOf = (pageDict) => {
    let res = pageDict.match(/\/Resources\s*(<<[\s\S]*?>>|\d+\s+\d+\s+R)/);
    let resDict = res ? (res[1].startsWith('<<') ? pageDict.slice(pageDict.indexOf(res[1])) : (ref(res[1]) || {}).dict || '') : '';
    const fm = resDict.match(/\/Font\s*(<<([^>]*)>>|\d+\s+\d+\s+R)/);
    const fdict = fm ? (fm[2] !== undefined ? fm[2] : (ref(fm[1]) || {}).dict || '') : '';
    const fonts = {};
    for (const f of fdict.matchAll(/\/([^\s/]+)\s+(\d+\s+\d+\s+R)/g)) {
      const fo = ref(f[2]);
      if (!fo) continue;
      const tu = fo.dict.match(/\/ToUnicode\s+(\d+\s+\d+\s+R)/);
      if (tu) {
        const key = tu[1];
        if (!cmapCache.has(key)) { const cm = ref(key); cmapCache.set(key, cm && cm.stream ? parseCMap(cm.stream.toString('latin1')) : null); }
        fonts[f[1]] = cmapCache.get(key);
      }
    }
    return fonts;
  };
  const pages = [...objs.values()].filter((o) => /\/Type\s*\/Page(?!s)\b/.test(o.dict));
  let text = '';
  for (const p of pages) {
    const fonts = fontsOf(p.dict);
    const cm = p.dict.match(/\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/);
    const refs = cm ? [...cm[1].matchAll(/(\d+\s+\d+\s+R)/g)].map((x) => ref(x[1])).filter(Boolean) : [];
    for (const c of refs) if (c.stream) text += streamText(c.stream, fonts) + '\n';
  }
  text = text.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text, pages: pages.length, chars: text.length };
}

module.exports = { pdfText, parseCMap };
