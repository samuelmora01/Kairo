'use strict';
/**
 * LinkedIn Jobs, read-only and without a session: LinkedIn serves its public job listings to
 * logged-out visitors through two "guest" endpoints, which return small HTML fragments:
 *   search: https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search
 *           ?keywords=…&location=…&f_WT=1|2|3 (on-site|remote|hybrid)&f_TPR=r604800 (last 7 days)&start=0
 *   detail: https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/<id>
 * We search with the profile's keywords, location and work mode, read every offer before writing
 * a letter, and keep what we read in <data>/jobs/offers.json. The user applies on LinkedIn with
 * their own session; an email is only used when the offer's own text publishes one.
 */
const store = require('./store');

const BASE = () => (process.env.LINKEDIN_JOBS_BASE || 'https://www.linkedin.com').replace(/\/+$/, '');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const OFFERS = 'jobs/offers.json';
const WT = { onsite: '1', remote: '2', hybrid: '3' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- HTML helpers (the guest pages are small and stable; no DOM library needed) ----
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bull: '•', middot: '·' };
function decode(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENT[e.toLowerCase()] !== undefined ? ENT[e.toLowerCase()] : m;
  });
}
function text(html) {
  return decode(String(html || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/(p|div|li|ul|ol|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
/** Inner HTML of the first element whose class list contains `cls` (handles nesting of the same tag). */
function byClass(html, cls, from = 0) {
  const re = new RegExp(`<([a-z0-9]+)[^>]*class="[^"]*\\b${cls.replace(/[-]/g, '\\-')}\\b[^"]*"[^>]*>`, 'i');
  const src = String(html).slice(from);
  const m = re.exec(src);
  if (!m) return null;
  const tag = m[1].toLowerCase();
  let depth = 1;
  const tagRe = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  tagRe.lastIndex = m.index + m[0].length;
  let t;
  while ((t = tagRe.exec(src))) {
    if (/\/>$/.test(t[0])) continue;
    depth += t[1] ? -1 : 1;
    if (depth === 0) return src.slice(m.index + m[0].length, t.index);
  }
  return src.slice(m.index + m[0].length);
}
const textOf = (html, cls) => { const h = byClass(html, cls); return h == null ? null : text(h) || null; };

// ---- URLs ----
function jobIdOf(x) {
  const s = String(x || '').trim();
  if (/^\d{6,}$/.test(s)) return s;
  const m = s.match(/jobPosting:(\d{6,})/) || s.match(/\/jobs\/view\/(?:[^/?#]*?-)?(\d{6,})(?:[/?#]|$)/) || s.match(/[?&](?:currentJobId|jobId)=(\d{6,})/);
  return m ? m[1] : null;
}
const jobUrl = (id) => `https://www.linkedin.com/jobs/view/${id}/`;
const isLinkedInJobUrl = (u) => /^https?:\/\/([a-z]{2,3}\.|www\.)?linkedin\.com\/jobs\/view\//i.test(String(u || '')) && !!jobIdOf(u);

/** The guest search URL. workMode: remote | onsite | hybrid | any (or f_WT 1/2/3 directly). */
function searchUrl({ keywords, location, workMode, f_WT, days = 7, start = 0, geoId } = {}) {
  const q = new URLSearchParams();
  if (keywords) q.set('keywords', String(keywords).trim());
  if (location) q.set('location', String(location).trim());
  if (geoId) q.set('geoId', String(geoId));
  const wt = f_WT || WT[workMode];
  if (wt) q.set('f_WT', String(wt));
  if (days) q.set('f_TPR', `r${Math.round(Number(days) * 86400)}`);
  q.set('start', String(Number(start) || 0));
  return `${BASE()}/jobs-guest/jobs/api/seeMoreJobPostings/search?${q}`;
}
const detailUrl = (id) => `${BASE()}/jobs-guest/jobs/api/jobPosting/${id}`;

// ---- parsing ----
/** Job cards of a search page → [{ id, title, company, location, posted_at, url }]. */
function parseSearch(html) {
  const out = [];
  const seen = new Set();
  const parts = String(html || '').split(/<li\b[^>]*>/i).slice(1);
  for (const li of parts) {
    const id = jobIdOf((li.match(/data-entity-urn="([^"]+)"/) || [])[1]) || jobIdOf((li.match(/href="([^"]*\/jobs\/view\/[^"]+)"/) || [])[1]) || jobIdOf((li.match(/data-id="(\d+)"/) || [])[1]);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const title = textOf(li, 'base-search-card__title') || textOf(li, 'sr-only');
    const company = textOf(li, 'base-search-card__subtitle');
    const location = textOf(li, 'job-search-card__location');
    const posted = (li.match(/<time[^>]*datetime="([^"]+)"/i) || [])[1] || null;
    const benefits = textOf(li, 'job-posting-benefits__text');
    out.push({ id, title, company, location, posted_at: posted, url: jobUrl(id), ...(benefits ? { note: benefits } : {}) });
  }
  return out;
}

const BAD_EMAIL = /^(no-?reply|noreply|do-?not-?reply|privacy|privacidad|datos|dataprotection|gdpr|abuse|unsubscribe|soporte|support|ventas|sales)@|@(example|linkedin|sentry|wixpress)\./i;
/** Emails that the offer's own text publishes (for applications). Never guessed. */
function emailsIn(t) {
  const found = String(t || '').match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || [];
  return [...new Set(found.map((e) => e.replace(/\.+$/, '').toLowerCase()))].filter((e) => !BAD_EMAIL.test(e));
}

/** A job posting page → { id, title, company, location, description, criteria, emails, closed, apply_url }. */
function parseDetail(html, id) {
  const h = String(html || '');
  const description = textOf(h, 'show-more-less-html__markup') || textOf(h, 'description__text') || '';
  const criteria = {};
  for (const item of h.split(/<li[^>]*description__job-criteria-item[^>]*>/i).slice(1)) {
    const k = textOf(item, 'description__job-criteria-subheader');
    const v = textOf(item, 'description__job-criteria-text');
    if (k && v) criteria[k] = v;
  }
  const apply = (h.match(/<code[^>]*id="applyUrl"[^>]*>\s*<!--\s*"?([^"<]+?)"?\s*-->/i) || [])[1];
  const closed = /closed-job|no longer accepting applications|ya no se aceptan solicitudes|ya no acepta solicitudes/i.test(h);
  const posted = textOf(h, 'posted-time-ago__text');
  const applicants = textOf(h, 'num-applicants__caption');
  return {
    id: id || jobIdOf((h.match(/jobPosting:(\d+)/) || [])[0]) || null,
    title: textOf(h, 'top-card-layout__title') || textOf(h, 'topcard__title'),
    company: textOf(h, 'topcard__org-name-link') || textOf(h, 'topcard__flavor'),
    location: textOf(h, 'topcard__flavor--bullet'),
    posted, applicants,
    criteria,
    description,
    emails: emailsIn(description),
    closed,
    apply_url: apply ? decode(apply).replace(/\\u0026/g, '&') : null,
  };
}

/**
 * The work mode the offer's own text states (LinkedIn's f_WT filter is not reliable: offers that
 * say "100% presencial" show up under remote). null when the text does not say.
 */
function workModeInText(t) {
  const x = String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const explicit = x.match(/(modalidad|modality|tipo de trabajo|workplace|lugar de trabajo|work mode|esquema)\s*(de trabajo)?\s*[:\-–]?\s*(100\s*%\s*)?(presencial|remot[oa]|teletrabajo|hibrid[oa]|on-?site|remote|hybrid|in[- ]office)/);
  const word = explicit ? explicit[4] : null;
  const norm = (w) => (/hibrid|hybrid/.test(w) ? 'hybrid' : /remot|teletrabajo/.test(w) ? 'remote' : 'onsite');
  if (word) return norm(word);
  if (/100\s*%\s*(presencial|on-?site|in[- ]office)/.test(x)) return 'onsite';
  if (/100\s*%\s*(remot|teletrabajo)|fully remote|trabajo (100\s*%\s*)?remoto|work from home|home office/.test(x)) return 'remote';
  if (/\b(hibrid[oa]|hybrid)\b/.test(x)) return 'hybrid';
  if (/\b(presencial|on-?site)\b/.test(x) && !/\bremot/.test(x)) return 'onsite';
  return null;
}

/** true when the offer's text contradicts the work mode the user wants (any = never). */
function modeMismatch(textMode, wanted) {
  if (!textMode || !wanted || wanted === 'any') return false;
  if (wanted === 'hybrid') return textMode === 'remote' ? false : textMode !== 'hybrid';
  return textMode !== wanted;
}

// ---- network ----
async function get(url, { tries = 3, wait = Number(process.env.LINKEDIN_JOBS_BACKOFF_MS) || 4000 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    let res;
    try {
      res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,*/*', 'accept-language': 'es-ES,es;q=0.9,en;q=0.8' }, signal: AbortSignal.timeout(30000) });
    } catch (e) { last = new Error(`LinkedIn Jobs could not be reached: ${e.cause ? e.cause.message || e.cause.code : e.message}`); await sleep(wait * (i + 1)); continue; }
    if (res.ok) return res.text();
    if (res.status === 404 || res.status === 410) { const e = new Error('This job posting no longer exists (404).'); e.status = res.status; throw e; }
    last = new Error(`LinkedIn Jobs answered ${res.status}${res.status === 429 ? ' (too many requests: wait a few minutes and search less at once)' : ''}.`);
    last.status = res.status;
    if (res.status !== 429 && res.status < 500) throw last;
    await sleep(wait * (i + 1));
  }
  throw last;
}

function loadOffers() { return store.readJson(OFFERS, {}); }
function saveOffer(o) {
  require('fs').mkdirSync(require('path').join(store.dataDir(), 'jobs'), { recursive: true });
  const all = loadOffers();
  all[o.id] = { ...all[o.id], ...o, read_at: new Date().toISOString() };
  // Keep the cache small: the 300 most recent offers.
  const keep = Object.values(all).sort((a, b) => String(b.read_at).localeCompare(String(a.read_at))).slice(0, 300);
  store.writeJson(OFFERS, Object.fromEntries(keep.map((x) => [x.id, x])));
  return all[o.id];
}
function cachedOffer(idOrUrl) { const id = jobIdOf(idOrUrl); return id ? loadOffers()[id] || null : null; }

/** Read one offer (id or LinkedIn job URL) and remember it. */
async function readOffer(idOrUrl) {
  const id = jobIdOf(idOrUrl);
  if (!id) throw new Error(`Not a LinkedIn job id or URL: ${idOrUrl}`);
  const o = parseDetail(await get(detailUrl(id)), id);
  if (!o.description) throw new Error(`Could not read the text of offer ${id} (LinkedIn may have changed the page or asked for a login). Open ${jobUrl(id)} instead.`);
  let wanted = null;
  try { wanted = require('./profession').loadProfile().derived.jobs.work_mode; } catch { /* no profile */ }
  const work_mode_in_text = workModeInText(`${o.description}\n${Object.values(o.criteria || {}).join('\n')}`);
  const mode_mismatch = modeMismatch(work_mode_in_text, wanted);
  return saveOffer({ ...o, url: jobUrl(id), work_mode_in_text, wanted_work_mode: wanted, mode_mismatch, ...(mode_mismatch ? { mode_note: `The offer says ${work_mode_in_text}, the user wants ${wanted}: skip it.` } : {}) });
}

/**
 * Search with the profile (keywords, location, work mode) unless given. Several keywords are
 * searched one after another; results are de-duplicated and the offers already applied to are
 * marked. Returns { searches: [url…], offers: […] }.
 */
async function searchJobs({ keywords, location, workMode, days = 7, limit = 25, pages = 1, pause = Number(process.env.LINKEDIN_JOBS_PAUSE_MS) || 1500 } = {}) {
  const prof = require('./profession').loadProfile();
  const j = prof.derived.jobs;
  const kws = [].concat(keywords || j.keywords || []).flatMap((k) => String(k).split(/[,;]/)).map((k) => k.trim()).filter(Boolean);
  if (!kws.length) throw new Error('No keywords: set your profession in the profile (linkedin_profile save role=…) or pass keywords.');
  const loc = location !== undefined ? location : j.location;
  const mode = require('./profession').normWorkMode(workMode) || workMode || j.work_mode;
  const applied = new Set(require('./jobs').load().map((a) => a.job_id || jobIdOf(a.url)).filter(Boolean));
  const offers = [];
  const searches = [];
  const seen = new Set();
  const errors = [];
  for (const kw of kws.slice(0, 5)) {
    for (let p = 0; p < Math.max(1, Math.min(4, pages)); p++) {
      const url = searchUrl({ keywords: kw, location: loc, workMode: mode, days, start: p * 10 });
      searches.push(url);
      let cards = [];
      try { cards = parseSearch(await get(url)); } catch (e) { errors.push(`${kw}: ${e.message}`); break; }
      for (const c of cards) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        offers.push({ ...c, keyword: kw, already_applied: applied.has(c.id) || undefined });
      }
      if (cards.length < 10 || offers.length >= limit) break;
      if (pause) await sleep(pause);
    }
    if (offers.length >= limit) break;
    if (pause) await sleep(pause);
  }
  return { keywords: kws, location: loc || null, work_mode: mode, days, searches, count: Math.min(offers.length, limit), offers: offers.slice(0, limit), ...(errors.length ? { errors } : {}) };
}

module.exports = { workModeInText, modeMismatch, searchUrl, detailUrl, jobUrl, jobIdOf, isLinkedInJobUrl, parseSearch, parseDetail, emailsIn, htmlText: text, searchJobs, readOffer, loadOffers, cachedOffer, saveOffer };
