'use strict';
/**
 * HTML designs: Claude writes the infographic as HTML/CSS (with the bundled design kit and
 * fonts) and headless Chrome turns it into a PNG. Free, no account, no API key, and every
 * word is spelled exactly. Chrome/Chromium/Edge is found on the machine (GitHub's
 * ubuntu-latest runners have it).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const KIT_DIR = path.join(__dirname, '..', 'assets', 'design');
const KIT_CSS = path.join(KIT_DIR, 'base.css');
const STYLES_DIR = path.join(KIT_DIR, 'styles');
// Visual styles on top of the kit, picked from the user's profile (lib/profession.js).
const STYLES = {
  'neon-tech': 'Dark neon tech: dark background, glow, gradient headline, code pills. For tech profiles.',
  'clean-pro': 'Clean and professional: light paper, navy text, one calm blue accent, white cards, lots of air. Health, finance, admin, logistics.',
  warm: 'Warm and friendly: cream paper, terracotta and olive, rounded cards, hand notes. Services, cleaning, education, sales.',
  elegant: 'Elegant: black, ivory and gold, serif headlines, thin lines, a frame. Architecture, interior design, law, creative studios.',
  photo: 'Built around a real photo of the work: <img class="photo-bg" src="…"> (or .photo-half / .photo-split for before/after) + <div class="shade"></div>, text on top. Trades, hospitality, before/after.',
};

/** The style named in the call, in <html data-style="…"> or in a <!-- style: … --> comment; null = base kit. */
function styleOf(html, style) {
  const s = style || (String(html || '').match(/<html[^>]*data-style\s*=\s*["']?([a-z-]+)/i) || [])[1] || (String(html || '').match(/<!--\s*(?:lap-)?style\s*:\s*([a-z-]+)\s*-->/i) || [])[1];
  if (!s) return null;
  const name = String(s).trim().toLowerCase();
  if (!STYLES[name]) throw new Error(`Unknown design style "${name}". Use one of: ${Object.keys(STYLES).join(', ')}.`);
  return name;
}
const W = 1080;
const H = 1620;

function onPath(name) {
  const dirs = (process.env.PATH || '').split(path.delimiter);
  const exts = process.platform === 'win32' ? ['.exe', ''] : [''];
  for (const d of dirs) for (const e of exts) {
    const p = path.join(d, name + e);
    try { if (fs.statSync(p).isFile()) return p; } catch { /* next */ }
  }
  return null;
}

function playwrightChrome() {
  try { const p = require('playwright').chromium.executablePath(); if (p && fs.existsSync(p)) return p; } catch { /* not installed */ }
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers';
  try {
    for (const d of fs.readdirSync(root).filter((x) => /^chromium-\d+/.test(x)).sort().reverse()) {
      for (const sub of ['chrome-linux/chrome', 'chrome-linux64/chrome']) { const p = path.join(root, d, sub); if (fs.existsSync(p)) return p; }
    }
  } catch { /* none */ }
  return null;
}

/** The kit's CSS plus every style, for Claude to read before designing. */
function kitInfo() {
  return { css: fs.readFileSync(KIT_CSS, 'utf8'), styles: Object.fromEntries(Object.entries(STYLES).map(([k, d]) => [k, { description: d, css: fs.readFileSync(path.join(STYLES_DIR, `${k}.css`), 'utf8') }])) };
}

/** Path of a Chrome-like browser, or null. CHROME_PATH wins. */
function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome', 'microsoft-edge', 'msedge']) {
    const p = onPath(n);
    if (p) return p;
  }
  const fixed = process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
    : process.platform === 'win32'
      ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((b) => [path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(b, 'Microsoft', 'Edge', 'Application', 'msedge.exe')])
      : [];
  for (const p of fixed) if (fs.existsSync(p)) return p;
  return playwrightChrome();
}

// Runs in the page: what sticks out of the canvas or of its box, emoji, empty space.
const PROBE = `<script>(function(){function go(){try{var W=window.__W||${W},H=window.__H||${H},bad=[],bottom=0,emoji=[];
var re=/\\p{Emoji_Presentation}|[\\u{1F300}-\\u{1FAFF}]/u;
var all=document.body.querySelectorAll('*');
for(var i=0;i<all.length;i++){var el=all[i];if(el.closest('svg')&&el.tagName.toLowerCase()!=='svg')continue;
var own='';for(var c=el.firstChild;c;c=c.nextSibling)if(c.nodeType===3)own+=c.textContent;own=own.trim();
var r=el.getBoundingClientRect();if(!r.width||!r.height)continue;
var name=el.tagName.toLowerCase()+(el.className&&typeof el.className==='string'?'.'+el.className.trim().split(/\\s+/).join('.'):'');
var label=(own||el.textContent||'').trim().replace(/\\s+/g,' ').slice(0,40);
if(own){bottom=Math.max(bottom,r.bottom);if(re.test(own))emoji.push(label);
if(r.bottom>H+1||r.right>W+1||r.left<-1||r.top<-1)bad.push({el:name,text:label,why:'outside the canvas',box:[Math.round(r.left),Math.round(r.top),Math.round(r.right),Math.round(r.bottom)]});}
var cs=getComputedStyle(el);
if((own||el.children.length)&&cs.overflow!=='hidden'&&el!==document.body&&el.tagName!=='HTML'&&(el.scrollWidth>el.clientWidth+6&&el.clientWidth>0))bad.push({el:name,text:label,why:'content wider than its box ('+el.scrollWidth+'>'+el.clientWidth+'px)'});
}
var out={bottom:Math.round(bottom),overflow:bad.slice(0,12),emoji:emoji.slice(0,6),fonts:document.fonts.status};
document.title='LAPM:'+btoa(unescape(encodeURIComponent(JSON.stringify(out))));}catch(e){document.title='LAPM:'+btoa(JSON.stringify({error:String(e)}));}}
window.addEventListener('load',function(){(document.fonts&&document.fonts.ready||Promise.resolve()).then(function(){setTimeout(go,50);});});})();</script>`;

/**
 * Full page from what Claude wrote. A body fragment gets the kit (fonts, background,
 * classes). A whole document keeps its own markup and gets the kit first in <head>
 * unless it has data-kit="none" on <html>. Relative paths resolve against baseDir.
 */
function buildPage(html, { baseDir = process.cwd(), probe = false, style, width = W, height = H } = {}) {
  const base = `<base href="${pathToFileURL(path.resolve(baseDir)).href}/">`;
  const st = styleOf(html, style);
  const kit = `<link rel="stylesheet" href="${pathToFileURL(KIT_CSS).href}">${st ? `<link rel="stylesheet" href="${pathToFileURL(path.join(STYLES_DIR, `${st}.css`)).href}">` : ''}`;
  const full = /<html[\s>]/i.test(html);
  let page;
  if (full) {
    const noKit = /<html[^>]*data-kit\s*=\s*["']?none/i.test(html);
    const inject = `<meta charset="utf-8">${base}${noKit ? '' : kit}`;
    page = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + inject) : html.replace(/<html[^>]*>/i, (m) => `${m}<head>${inject}</head>`);
  } else {
    page = `<!DOCTYPE html><html><head><meta charset="utf-8">${base}${kit}</head><body>${html}</body></html>`;
  }
  if (probe) { const pr = `<script>window.__W=${Number(width)};window.__H=${Number(height)};</script>${PROBE}`; page = /<\/body>/i.test(page) ? page.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${pr}</body>`) : page + pr; }
  return page;
}

function chromeArgs(extra, { width, height, scale, profile }) {
  return ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps', '--metrics-recording-only', '--no-pings',
    '--disable-features=OptimizationGuideModelDownloading,OptimizationHintsFetching,OptimizationTargetPrediction,MediaRouter,Translate,AutofillServerCommunication,CertificateTransparencyComponentUpdater',
    '--allow-file-access-from-files', '--run-all-compositor-stages-before-draw', `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`, `--force-device-scale-factor=${scale}`, '--virtual-time-budget=8000', ...extra];
}

function pngSize(file) {
  const b = fs.readFileSync(file);
  return b.length > 24 && b.toString('ascii', 1, 4) === 'PNG' ? { width: b.readUInt32BE(16), height: b.readUInt32BE(20) } : null;
}

/**
 * Render HTML (inline `html` or a `file`) to a PNG. Returns
 * { image, width, height, checks: { bottom, overflow, emoji }, warnings }.
 */
function renderHtml({ html, file, output, baseDir, width = W, height = H, scale = 1, check = true, style } = {}) {
  if (!html && !file) throw new Error('Give html or file.');
  if (file) { html = fs.readFileSync(file, 'utf8'); baseDir = baseDir || path.dirname(path.resolve(file)); }
  baseDir = baseDir || process.cwd();
  style = styleOf(html, style); // fails early on an unknown style name
  const chrome = findChrome();
  if (!chrome) {
    const e = new Error('No Chrome, Chromium or Edge found to draw the design. Install Google Chrome (or set CHROME_PATH to its executable).');
    e.code = 'NO_BROWSER';
    throw e;
  }
  const out = path.resolve(output || path.join(baseDir, `design-${Date.now()}.png`)).replace(/\.[a-z]+$/i, '') + '.png';
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lap-html-'));
  const run = (args) => execFileSync(chrome, chromeArgs(args, { width, height, scale, profile: path.join(tmp, 'profile') }), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 90000, maxBuffer: 64 * 1024 * 1024 });
  const warnings = [];
  let checks = null;
  try {
    const page = path.join(tmp, 'page.html');
    fs.writeFileSync(page, buildPage(html, { baseDir, style }));
    fs.rmSync(out, { force: true });
    try { run([`--screenshot=${out}`, pathToFileURL(page).href]); } catch (e) { if (!fs.existsSync(out)) throw new Error(`Chrome could not draw the design: ${(e.stderr || e.message).toString().split('\n').slice(-3).join(' ')}`); }
    if (!fs.existsSync(out)) throw new Error('Chrome did not write the picture.');
    if (check) {
      const probe = path.join(tmp, 'probe.html');
      fs.writeFileSync(probe, buildPage(html, { baseDir, probe: true, style, width, height }));
      try {
        const dom = run(['--dump-dom', pathToFileURL(probe).href]);
        const m = dom.match(/LAPM:([A-Za-z0-9+/=]+)/);
        if (m) checks = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
      } catch (e) { warnings.push(`Layout check skipped: ${e.message.split('\n')[0]}`); }
      if (checks) {
        if (checks.error) warnings.push(`Layout check failed: ${checks.error}`);
        for (const o of checks.overflow || []) warnings.push(`Overflow: ${o.el} "${o.text}" — ${o.why}${o.box ? ` [${o.box.join(',')}]` : ''}`);
        if (checks.emoji && checks.emoji.length) warnings.push(`Emoji do not render on every machine (they may show as boxes): ${checks.emoji.join(' | ')}. Use inline SVG icons.`);
        if (checks.bottom && checks.bottom < height * 0.78) warnings.push(`The content ends at ${checks.bottom}px of ${height}px: a lot of empty space — make it bigger or add a section.`);
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const size = pngSize(out) || {};
  return { kind: 'html', image: out, width: size.width, height: size.height, style: style || 'neon-tech', browser: path.basename(chrome), checks, warnings };
}

module.exports = { renderHtml, buildPage, findChrome, kitInfo, styleOf, STYLES, STYLES_DIR, KIT_CSS, KIT_DIR, WIDTH: W, HEIGHT: H };
