'use strict';

const fs = require('fs');
const path = require('path');
const store = require('./store');
const { formatCommentary, validateCommentary } = require('./text');

const API = () => (process.env.LINKEDIN_API_BASE || 'https://api.linkedin.com').replace(/\/$/, '');

class LinkedInError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

// ---- API version --------------------------------------------------------
// The /rest endpoints need "LinkedIn-Version: YYYYMM". LinkedIn ships a version
// most months and retires each one about a year later, so a hard-coded value
// breaks sooner or later. We start at last month and walk back on version errors.
function candidateVersions(now = new Date()) {
  const out = [];
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  for (let i = 0; i < 12; i++) {
    out.push(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    d.setUTCMonth(d.getUTCMonth() - 1);
  }
  return out;
}

function isVersionError(status, text) {
  return status === 426 || ((status === 400 || status === 404) && /version/i.test(text || ''));
}

function currentVersion() {
  const forced = store.envValue('LINKEDIN_API_VERSION');
  if (forced) return { version: forced, forced: true };
  const cached = store.readJson('api-version.json', null);
  if (cached && Date.now() - new Date(cached.checked_at).getTime() < 7 * 86400000) return { version: cached.version };
  return { version: candidateVersions()[0], fresh: true };
}

// ---- HTTP ---------------------------------------------------------------
function token() {
  const creds = store.loadCredentials();
  if (!creds || !creds.access_token) throw new LinkedInError('LinkedIn is not connected. Run the setup: /linkedin-autopilot:setup', 401);
  const st = store.tokenStatus(creds);
  if (!st.ok) throw new LinkedInError(st.message, 401);
  return creds.access_token;
}

async function raw(method, url, { headers = {}, body, rest = true } = {}) {
  const h = { Authorization: `Bearer ${token()}`, ...headers };
  if (rest) h['X-Restli-Protocol-Version'] = '2.0.0';
  if (body !== undefined && !(body instanceof Uint8Array)) h['Content-Type'] = 'application/json';
  const res = await fetch(url, { method, headers: h, body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body) });
  const text = await res.text();
  return { res, text };
}

function explain(status, text) {
  let msg = text;
  try { const j = JSON.parse(text); msg = j.message || j.error_description || text; } catch {}
  const hints = {
    401: 'The token is invalid or expired: run `linkedin-autopilot auth` again.',
    403: 'Permission denied: the LinkedIn app needs the "Share on LinkedIn" and "Sign In with LinkedIn using OpenID Connect" products, and the token needs the w_member_social scope.',
    422: 'LinkedIn rejected the content (often a duplicate post or an invalid field).',
    429: 'LinkedIn rate limit reached: wait and try later (members can post ~150 times per day).',
  };
  return `LinkedIn API error ${status}: ${msg}${hints[status] ? ` — ${hints[status]}` : ''}`;
}

// Versioned call to /rest/... with automatic version fallback.
async function rest(method, pathname, body, extraHeaders = {}) {
  let { version, forced } = currentVersion();
  const tried = [];
  const candidates = forced ? [version] : [version, ...candidateVersions().filter((v) => v !== version)];
  for (const v of candidates) {
    tried.push(v);
    const { res, text } = await raw(method, `${API()}/rest${pathname}`, { headers: { 'LinkedIn-Version': v, ...extraHeaders }, body });
    if (res.ok) {
      if (!forced) store.writeJson('api-version.json', { version: v, checked_at: new Date().toISOString() });
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch {}
      return { status: res.status, headers: res.headers, json, version: v };
    }
    if (!isVersionError(res.status, text) || forced) throw new LinkedInError(explain(res.status, text), res.status, text);
  }
  throw new LinkedInError(`No LinkedIn API version accepted (tried ${tried.join(', ')}). Set LINKEDIN_API_VERSION=YYYYMM to a supported version.`, 426);
}

// ---- identity -----------------------------------------------------------
async function whoami() {
  const { res, text } = await raw('GET', `${API()}/v2/userinfo`, { rest: false });
  if (!res.ok) throw new LinkedInError(explain(res.status, text), res.status, text);
  const u = JSON.parse(text);
  const person_urn = `urn:li:person:${u.sub}`;
  const creds = store.loadCredentials();
  if (creds && creds.source === 'file' && creds.person_urn !== person_urn) store.saveCredentials({ ...creds, source: undefined, person_urn, name: u.name });
  return { person_urn, name: u.name, email: u.email, picture: u.picture };
}

async function personUrn() {
  const creds = store.loadCredentials();
  if (creds && creds.person_urn) return creds.person_urn;
  return (await whoami()).person_urn;
}

// ---- media --------------------------------------------------------------
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif']);
const DOC_EXT = new Set(['.pdf', '.ppt', '.pptx', '.doc', '.docx']);

async function upload(kind, filePath, owner) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) throw new Error(`File not found: ${abs}`);
  const ext = path.extname(abs).toLowerCase();
  if (kind === 'images' && !IMAGE_EXT.has(ext)) throw new Error(`Images must be JPG, PNG or GIF (got ${ext}).`);
  if (kind === 'documents' && !DOC_EXT.has(ext)) throw new Error(`Documents must be PDF, PPT(X) or DOC(X) (got ${ext}).`);
  const bytes = fs.readFileSync(abs);
  if (kind === 'documents' && bytes.length > 100 * 1024 * 1024) throw new Error('Documents can be at most 100 MB.');

  const init = await rest('POST', `/${kind}?action=initializeUpload`, { initializeUploadRequest: { owner } });
  const v = init.json && init.json.value;
  const urn = v && (v.image || v.document);
  if (!v || !v.uploadUrl || !urn) throw new LinkedInError(`Unexpected initializeUpload answer: ${JSON.stringify(init.json)}`, 500);

  const put = await fetch(v.uploadUrl, { method: 'PUT', headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(bytes) });
  if (!put.ok) throw new LinkedInError(`Upload failed (${put.status}): ${await put.text()}`, put.status);

  await waitAvailable(kind, urn);
  return urn;
}

async function waitAvailable(kind, urn, timeoutMs = Number(process.env.LINKEDIN_MEDIA_WAIT_MS || 60000)) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const r = await rest('GET', `/${kind}/${encodeURIComponent(urn)}`);
      const status = r.json && r.json.status;
      if (!status || status === 'AVAILABLE') return;
      if (status === 'PROCESSING_FAILED') throw new LinkedInError(`LinkedIn could not process ${urn}.`, 500);
    } catch (e) {
      if (e.status === 500) throw e;
      return; // status lookup is best effort
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

// ---- posts --------------------------------------------------------------
/**
 * Create a post on the member's own profile.
 * opts: { text, images[], document, document_title, article_url, article_title,
 *         article_description, poll_question, poll_options[], poll_duration,
 *         alt_texts[], visibility, first_comment, dry_run }
 */
async function createPost(opts) {
  validateCommentary(opts.text);
  const author = await personUrn();
  const body = {
    author,
    commentary: formatCommentary(opts.text),
    visibility: opts.visibility === 'CONNECTIONS' ? 'CONNECTIONS' : 'PUBLIC',
    distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: 'PUBLISHED',
    isReshareDisabledByAuthor: false,
  };

  const kinds = [opts.images && opts.images.length, opts.document, opts.article_url, opts.poll_question].filter(Boolean).length;
  if (kinds > 1) throw new Error('A post can carry only one of: images, document, article_url, poll.');

  if (opts.dry_run) return { dry_run: true, request: body, attachments: { images: opts.images || [], document: opts.document || null, article_url: opts.article_url || null, poll: opts.poll_question || null } };

  const alt = opts.alt_texts || [];
  if (opts.images && opts.images.length) {
    if (opts.images.length > 20) throw new Error('At most 20 images per post.');
    const urns = [];
    for (const img of opts.images) urns.push(await upload('images', img, author));
    body.content = urns.length === 1
      ? { media: { id: urns[0], altText: alt[0] || '' } }
      : { multiImage: { images: urns.map((id, i) => ({ id, altText: alt[i] || '' })) } };
  } else if (opts.document) {
    const urn = await upload('documents', opts.document, author);
    body.content = { media: { id: urn, title: opts.document_title || path.basename(opts.document, path.extname(opts.document)) } };
  } else if (opts.article_url) {
    body.content = { article: { source: opts.article_url, title: opts.article_title || opts.article_url, ...(opts.article_description ? { description: opts.article_description } : {}) } };
  } else if (opts.poll_question) {
    const options = (opts.poll_options || []).map((t) => ({ text: String(t) }));
    if (options.length < 2 || options.length > 4) throw new Error('A poll needs 2 to 4 options.');
    if (opts.poll_question.length > 140) throw new Error('The poll question can be at most 140 characters.');
    if (options.some((o) => o.text.length > 30)) throw new Error('Each poll option can be at most 30 characters.');
    body.content = { poll: { question: opts.poll_question, options, settings: { duration: opts.poll_duration || 'THREE_DAYS' } } };
  }

  const r = await rest('POST', '/posts', body);
  const post_urn = r.headers.get('x-restli-id') || r.headers.get('x-linkedin-id') || (r.json && r.json.id);
  const result = { post_urn, url: post_urn ? `https://www.linkedin.com/feed/update/${post_urn}/` : null, api_version: r.version };

  if (opts.first_comment && post_urn) {
    try {
      result.first_comment = await comment(post_urn, opts.first_comment, author);
    } catch (e) {
      result.first_comment_error = e.message;
    }
  }
  return result;
}

async function comment(postUrn, text, actor) {
  actor = actor || (await personUrn());
  const r = await rest('POST', `/socialActions/${encodeURIComponent(postUrn)}/comments`, { actor, object: postUrn, message: { text: String(text) } });
  return { ok: true, comment_urn: r.headers.get('x-restli-id') || (r.json && (r.json.id || r.json['$URN'])) || null };
}

async function deletePost(postUrn) {
  await rest('DELETE', `/posts/${encodeURIComponent(postUrn)}`, undefined, { 'X-RestLi-Method': 'DELETE' });
  return { deleted: postUrn };
}

module.exports = { createPost, deletePost, comment, whoami, personUrn, candidateVersions, isVersionError, LinkedInError };
