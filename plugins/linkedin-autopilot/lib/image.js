'use strict';
// Read a PNG or JPEG (no dependencies) into something a PDF can draw: an image XObject.
const fs = require('fs');
const zlib = require('zlib');

function readImage(file) {
  const buf = Buffer.isBuffer(file) ? file : fs.readFileSync(file);
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return readPng(buf);
  if (buf[0] === 0xff && buf[1] === 0xd8) return readJpeg(buf);
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') throw new Error('WEBP images are not supported here: use PNG or JPEG.');
  throw new Error('Not a PNG or JPEG image.');
}

function readJpeg(buf) {
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    // SOF0..SOF15 except DHT(C4), JPG(C8), DAC(CC)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const height = buf.readUInt16BE(i + 5);
      const width = buf.readUInt16BE(i + 7);
      const comps = buf[i + 9];
      const colorSpace = comps === 1 ? '/DeviceGray' : comps === 4 ? '/DeviceCMYK' : '/DeviceRGB';
      return { width, height, dict: `/Width ${width} /Height ${height} /ColorSpace ${colorSpace} /BitsPerComponent 8 /Filter /DCTDecode${comps === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : ''}`, data: buf };
    }
    i += 2 + len;
  }
  throw new Error('JPEG without a frame header.');
}

function readPng(buf) {
  let i = 8;
  let ihdr = null;
  const idat = [];
  let palette = null;
  while (i < buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.slice(i + 4, i + 8).toString('latin1');
    const data = buf.slice(i + 8, i + 8 + len);
    if (type === 'IHDR') ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], color: data[9], interlace: data[12] };
    else if (type === 'PLTE') palette = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    i += 12 + len;
  }
  if (!ihdr) throw new Error('PNG without a header.');
  const { width, height, depth, color, interlace } = ihdr;
  if (depth !== 8 || interlace) throw new Error('Only 8-bit, non-interlaced PNG is supported.');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color];
  if (!channels) throw new Error(`Unsupported PNG color type ${color}.`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = unfilter(raw, width, height, channels);
  // Flatten to RGB (alpha composited on black: generated images are opaque anyway).
  const rgb = Buffer.alloc(width * height * 3);
  for (let p = 0, o = 0; p < width * height; p++, o += 3) {
    const s = p * channels;
    let r, g, b, a = 255;
    if (color === 0) r = g = b = px[s];
    else if (color === 4) { r = g = b = px[s]; a = px[s + 1]; }
    else if (color === 3) { const k = px[s] * 3; r = palette[k]; g = palette[k + 1]; b = palette[k + 2]; }
    else { r = px[s]; g = px[s + 1]; b = px[s + 2]; if (color === 6) a = px[s + 3]; }
    rgb[o] = (r * a) / 255; rgb[o + 1] = (g * a) / 255; rgb[o + 2] = (b * a) / 255;
  }
  return { width, height, dict: `/Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`, data: zlib.deflateSync(rgb) };
}

function unfilter(raw, width, height, bpp) {
  const stride = width * bpp;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[dst + x - bpp] : 0;
      const b = y > 0 ? out[dst - stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[dst - stride + x - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[dst + x] = v & 255;
    }
  }
  return out;
}

module.exports = { readImage };
