'use strict';

const fs = require('fs');
const path = require('path');
const store = require('./store');
const { formatCommentary, validateCommentary } = require('./text');

const API = () => (process.env.LINKEDIN_API_BASE || 'https://api.linkedin.com').replace(/\/$/, '');
const TOKEN_URL = () => process.env.LINKEDIN_TOKEN_URL || 'https://www.linkedin.com/oauth/v2/accessToken';

class LinkedInError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- API version --------------------------------------------------------
// /rest endpoints need "LinkedIn-Version: YYYYMM". LinkedIn ships one per month
// and supports each for at least a year, so we start at last month and walk
// back on version errors, caching the first one that works.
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
  return { version: candidateVersions()[0] };
}

// ---- token --------------------------------------------------------------
async function refreshIfPossible(creds) {
  const id = store.envValue('LINKEDIN_CLIENT_ID') || creds.client_id;
  const secret = store.envValue('LINKEDIN_CLIENT_SECRET');
  if (!creds.refresh_token || !id || !secret) return null;
  if (creds.refresh_expires_at && new Date(creds.refresh_expires_at) <= new Date()) return null;
  const res = await fetch(TOKEN_URL(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: creds.refresh_token, client_id: id, client_secret: secret }),
  });
  if (!res.ok) return null;
  const tok = await res.json();
  const next = {
    ...creds,
    access_token: tok.access_token,
    expires_at: new Date(Date.now() + (Number(tok.expires_in) || 5184000) * 1000).toISOString(),
    refresh_token: tok.refresh_token || creds.refresh_token,
    ...(tok.refresh_token_expires_in ? { refresh_expires_at: new Date(Date.now() + tok.refresh_token_expires_in * 1000).toISOString() } : {}),
  };
  delete next.source;
  store.saveCredentials(next);
  return next;
}

async function token() {
  let creds = store.loadCredentials();
  if (!creds || !creds.access_token) throw new LinkedInError('LinkedIn is not connected. Run the setup: /linkedin-autopilot:linkedin', 401);
  const st = store.tokenStatus(creds);
  // Apps that LinkedIn gave refresh tokens renew silently 3 days before expiry.
  if (creds.source === 'file' && creds.refresh_token && (!st.ok || st.days_left <= 3)) {
    const fresh = await refreshIfPossible(creds).catch(() => null);
    if (fresh) return fresh.access_token;
  }
  if (!st.ok) throw new LinkedInError(st.message, 401);
  return creds.access_token;
}

// ---- HTTP ---------------------------------------------------------------
// Retries 429 and 5xx with backoff (honours Retry-After).
async function raw(method, url, { headers = {}, body, rest = true, auth = true, bearer } = {}) {
  const h = { ...headers };
  if (auth) h.Authorization = `Bearer ${bearer || await token()}`;
  if (rest) h['X-Restli-Protocol-Version'] = '2.0.0';
  const isBinary = body instanceof Uint8Array;
  if (body !== undefined && !isBinary && !h['Content-Type']) h['Content-Type'] = 'application/json';
  const payload = body === undefined ? undefined : isBinary ? body : JSON.stringify(body);
  const attempts = Number(process.env.LINKEDIN_RETRIES || 3);
  for (let i = 0; ; i++) {
    let res;
    try {
      res = await fetch(url, { method, headers: h, body: payload });
    } catch (e) {
      if (i >= attempts) throw new LinkedInError(`Network error calling LinkedIn: ${e.message}`, 0);
      await sleep(1000 * 2 ** i);
      continue;
    }
    if ((res.status === 429 || res.status >= 500) && i < attempts) {
      const ra = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 60) * 1000 : Number(process.env.LINKEDIN_BACKOFF_MS || 1000) * 2 ** i);
      continue;
    }
    return { res, text: await res.text() };
  }
}

function explain(status, text) {
  let msg = text;
  try { const j = JSON.parse(text); msg = j.message || j.error_description || text; } catch {}
  const hints = {
    401: 'The token is invalid or expired: reconnect with /linkedin-autopilot:linkedin (or `linkedin-autopilot auth`).',
    403: 'Permission denied: the LinkedIn app needs the "Share on LinkedIn" and "Sign In with LinkedIn using OpenID Connect" products, and the token the w_member_social scope.',
    422: 'LinkedIn rejected the content (often: identical text already posted, or an invalid field).',
    429: 'LinkedIn rate limit: wait and try again later.',
  };
  return `LinkedIn API error ${status}: ${msg}${hints[status] ? ` — ${hints[status]}` : ''}`;
}

function parse(text) {
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

// Versioned call to /rest/... with automatic version fallback.
async function rest(method, pathname, body, extraHeaders = {}, { bearer } = {}) {
  const { version, forced } = currentVersion();
  const candidates = forced ? [version] : [version, ...candidateVersions().filter((v) => v !== version)];
  for (const v of candidates) {
    const { res, text } = await raw(method, `${API()}/rest${pathname}`, { headers: { 'LinkedIn-Version': v, ...extraHeaders }, body, bearer });
    if (res.ok) {
      if (!forced) store.writeJson('api-version.json', { version: v, checked_at: new Date().toISOString() });
      return { status: res.status, headers: res.headers, json: parse(text), version: v };
    }
    if (!isVersionError(res.status, text) || forced) throw new LinkedInError(explain(res.status, text), res.status, text);
  }
  throw new LinkedInError(`No LinkedIn API version accepted (tried ${candidates.join(', ')}). Set LINKEDIN_API_VERSION=YYYYMM.`, 426);
}

// Unversioned legacy /v2 call (Share on LinkedIn's documented endpoints).
async function v2(method, pathname, body) {
  const { res, text } = await raw(method, `${API()}/v2${pathname}`, { body });
  if (!res.ok) throw new LinkedInError(explain(res.status, text), res.status, text);
  return { status: res.status, headers: res.headers, json: parse(text) };
}

// ---- identity -----------------------------------------------------------
async function whoami() {
  const { res, text } = await raw('GET', `${API()}/v2/userinfo`, { rest: false });
  if (res.status === 403) {
    throw new LinkedInError('The token works but cannot tell LinkedIn who you are (it lacks the openid/profile scopes). In your app\'s Products tab add "Sign In with LinkedIn using OpenID Connect", then generate the token again with openid, profile, email AND w_member_social ticked.', 403, text);
  }
  if (!res.ok) throw new LinkedInError(explain(res.status, text), res.status, text);
  const u = JSON.parse(text);
  const person_urn = `urn:li:person:${u.sub}`;
  const creds = store.loadCredentials();
  if (creds && creds.source === 'file' && creds.person_urn !== person_urn) {
    const next = { ...creds, person_urn, name: u.name };
    delete next.source;
    store.saveCredentials(next);
  }
  return { person_urn, name: u.name, email: u.email, picture: u.picture };
}

async function personUrn() {
  const creds = store.loadCredentials();
  if (creds && creds.person_urn) return creds.person_urn;
  return (await whoami()).person_urn;
}

// ---- media --------------------------------------------------------------
const EXT = {
  images: new Set(['.jpg', '.jpeg', '.png', '.gif']),
  documents: new Set(['.pdf', '.ppt', '.pptx', '.doc', '.docx']),
  videos: new Set(['.mp4']),
};
const MAX = { images: 36e6, documents: 100 * 1024 * 1024, videos: 5 * 1024 ** 3 };

function readMedia(kind, filePath) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) throw new Error(`File not found: ${abs}`);
  const ext = path.extname(abs).toLowerCase();
  if (!EXT[kind].has(ext)) throw new Error(`${kind} must be ${[...EXT[kind]].join(', ')} (got ${ext || 'no extension'}).`);
  const size = fs.statSync(abs).size;
  if (size > MAX[kind]) throw new Error(`${path.basename(abs)} is too big for LinkedIn ${kind}.`);
  return { abs, size };
}

async function putBytes(url, bytes, extra = {}) {
  // LinkedIn's upload URLs are pre-signed; documented calls still send the token.
  const { res, text } = await raw('PUT', url, { rest: false, headers: { 'Content-Type': 'application/octet-stream', ...extra }, body: new Uint8Array(bytes) });
  if (!res.ok) throw new LinkedInError(`Upload failed (${res.status}): ${text}`, res.status);
  return res;
}

async function upload(kind, filePath, owner) {
  const { abs, size } = readMedia(kind, filePath);
  if (kind === 'videos') return uploadVideo(abs, size, owner);
  const init = await rest('POST', `/${kind}?action=initializeUpload`, { initializeUploadRequest: { owner } });
  const v = init.json && init.json.value;
  const urn = v && (v.image || v.document);
  if (!v || !v.uploadUrl || !urn) throw new LinkedInError(`Unexpected initializeUpload answer: ${JSON.stringify(init.json)}`, 500);
  await putBytes(v.uploadUrl, fs.readFileSync(abs));
  // Note: a w_member_social token cannot GET /rest/images (documented 403),
  // so images are not polled. Documents are, best effort.
  if (kind === 'documents') await waitAvailable('documents', urn);
  return urn;
}

async function uploadVideo(abs, size, owner) {
  const init = await rest('POST', '/videos?action=initializeUpload', { initializeUploadRequest: { owner, fileSizeBytes: size, uploadCaptions: false, uploadThumbnail: false } });
  const v = init.json && init.json.value;
  if (!v || !v.video || !Array.isArray(v.uploadInstructions)) throw new LinkedInError(`Unexpected video initializeUpload answer: ${JSON.stringify(init.json)}`, 500);
  const fd = fs.openSync(abs, 'r');
  const etags = [];
  try {
    for (const part of v.uploadInstructions) {
      const len = part.lastByte - part.firstByte + 1;
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, part.firstByte);
      const res = await putBytes(part.uploadUrl, buf);
      etags.push(res.headers.get('etag'));
    }
  } finally {
    fs.closeSync(fd);
  }
  await rest('POST', '/videos?action=finalizeUpload', { finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken || '', uploadedPartIds: etags } });
  await waitAvailable('videos', v.video, Number(process.env.LINKEDIN_VIDEO_WAIT_MS || 300000));
  return v.video;
}

async function waitAvailable(kind, urn, timeoutMs = Number(process.env.LINKEDIN_MEDIA_WAIT_MS || 60000)) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    let status;
    try {
      const r = await rest('GET', `/${kind}/${encodeURIComponent(urn)}`);
      status = r.json && r.json.status;
    } catch {
      return; // status lookup not permitted for this token: proceed
    }
    if (!status || status === 'AVAILABLE') return;
    if (status === 'PROCESSING_FAILED') throw new LinkedInError(`LinkedIn could not process ${urn}.`, 500);
    await sleep(Number(process.env.LINKEDIN_POLL_MS || 2000));
  }
}

// ---- posts --------------------------------------------------------------
function attachmentKinds(o) {
  return [o.images && o.images.length, o.document, o.video, o.article_url, o.poll_question].filter(Boolean).length;
}

/**
 * Create a post on the member's own profile.
 * opts: { text, images[], alt_texts[], document, document_title, video, video_title,
 *         article_url, article_title, article_description, article_thumbnail,
 *         poll_question, poll_options[], poll_duration, visibility, first_comment, dry_run }
 */
async function createPost(opts) {
  validateCommentary(opts.text);
  if (attachmentKinds(opts) > 1) throw new Error('A post can carry only one of: images, document, video, article_url, poll.');
  if (opts.images && opts.images.length > 20) throw new Error('At most 20 images per post.');
  if (opts.poll_question) validatePoll(opts);
  if (opts.images) opts.images.forEach((p) => readMedia('images', p));
  if (opts.document) readMedia('documents', opts.document);
  if (opts.video) readMedia('videos', opts.video);

  const author = await personUrn();
  const body = {
    author,
    commentary: formatCommentary(opts.text),
    visibility: opts.visibility === 'CONNECTIONS' ? 'CONNECTIONS' : 'PUBLIC',
    distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: 'PUBLISHED',
    isReshareDisabledByAuthor: false,
  };
  if (opts.dry_run) return { dry_run: true, request: body, attachments: { images: opts.images || [], document: opts.document || null, video: opts.video || null, article_url: opts.article_url || null, poll: opts.poll_question || null } };

  let r;
  try {
    body.content = await buildContent(opts, author);
    r = await rest('POST', '/posts', body);
  } catch (e) {
    // Some self-serve apps are only allowed Share on LinkedIn's documented
    // legacy endpoints: fall back for the formats those support.
    if (e.status !== 403 || process.env.LINKEDIN_NO_LEGACY) throw e;
    if (opts.document || opts.poll_question || (opts.images && opts.images.length > 1)) {
      throw new LinkedInError(`${e.message} (This app can only use LinkedIn's legacy share endpoint, which does not support carousels, polls or multi-image posts.)`, 403);
    }
    r = await legacyPost(opts, author);
  }

  const post_urn = r.headers.get('x-restli-id') || r.headers.get('x-linkedin-id') || (r.json && r.json.id);
  const result = { post_urn, url: post_urn ? `https://www.linkedin.com/feed/update/${post_urn}/` : null, api: r.version ? `rest ${r.version}` : 'v2 legacy' };

  if (opts.first_comment && post_urn) {
    // A brand-new post is not commentable for a few seconds (404 "Unable to obtain activity"): wait and retry.
    const waits = String(process.env.LINKEDIN_COMMENT_WAITS_MS || '4000,10000,20000').split(',').map(Number);
    for (let i = 0; ; i++) {
      try {
        result.first_comment = await comment(post_urn, opts.first_comment, author);
        delete result.first_comment_error;
        break;
      } catch (e) {
        result.first_comment_error = `${e.message} — post it by hand: ${opts.first_comment}`;
        if (e.status !== 404 || i >= waits.length) break;
        await new Promise((res) => setTimeout(res, waits[i]));
      }
    }
  }
  return result;
}

function validatePoll(o) {
  const n = (o.poll_options || []).length;
  if (n < 2 || n > 4) throw new Error('A poll needs 2 to 4 options.');
  if ([...o.poll_question].length > 140) throw new Error('The poll question can be at most 140 characters.');
  if (o.poll_options.some((t) => [...String(t)].length > 30)) throw new Error('Each poll option can be at most 30 characters.');
}

async function buildContent(opts, author) {
  const alt = opts.alt_texts || [];
  if (opts.images && opts.images.length) {
    const urns = [];
    for (const img of opts.images) urns.push(await upload('images', img, author));
    return urns.length === 1
      ? { media: { id: urns[0], altText: alt[0] || '' } }
      : { multiImage: { images: urns.map((id, i) => ({ id, altText: alt[i] || '' })) } };
  }
  if (opts.document) {
    const urn = await upload('documents', opts.document, author);
    return { media: { id: urn, title: opts.document_title || path.basename(opts.document, path.extname(opts.document)) } };
  }
  if (opts.video) {
    const urn = await upload('videos', opts.video, author);
    return { media: { id: urn, title: opts.video_title || path.basename(opts.video, path.extname(opts.video)) } };
  }
  if (opts.article_url) {
    // The Posts API does not scrape URLs: title/description/thumbnail are ours.
    const article = { source: opts.article_url, title: opts.article_title || opts.article_url };
    if (opts.article_description) article.description = opts.article_description;
    if (opts.article_thumbnail) article.thumbnail = await upload('images', opts.article_thumbnail, author);
    return { article };
  }
  if (opts.poll_question) {
    return { poll: { question: opts.poll_question, options: opts.poll_options.map((t) => ({ text: String(t) })), settings: { duration: opts.poll_duration || 'THREE_DAYS' } } };
  }
  return undefined;
}

// Share on LinkedIn's documented endpoint (POST /v2/ugcPosts).
async function legacyPost(opts, author) {
  const share = { shareCommentary: { text: opts.text }, shareMediaCategory: 'NONE' };
  if (opts.article_url) {
    share.shareMediaCategory = 'ARTICLE';
    share.media = [{ status: 'READY', originalUrl: opts.article_url, ...(opts.article_title ? { title: { text: opts.article_title } } : {}), ...(opts.article_description ? { description: { text: opts.article_description } } : {}) }];
  } else if ((opts.images && opts.images.length) || opts.video) {
    const isVideo = !!opts.video;
    const file = isVideo ? opts.video : opts.images[0];
    const reg = await v2('POST', '/assets?action=registerUpload', {
      registerUploadRequest: {
        recipes: [isVideo ? 'urn:li:digitalmediaRecipe:feedshare-video' : 'urn:li:digitalmediaRecipe:feedshare-image'],
        owner: author,
        serviceRelationships: [{ relationshipType: 'OWNER', identifier: 'urn:li:userGeneratedContent' }],
      },
    });
    const val = reg.json.value;
    const uploadUrl = val.uploadMechanism['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest'].uploadUrl;
    await putBytes(uploadUrl, fs.readFileSync(path.resolve(file)));
    share.shareMediaCategory = isVideo ? 'VIDEO' : 'IMAGE';
    share.media = [{ status: 'READY', media: val.asset, ...(opts.alt_texts && opts.alt_texts[0] ? { description: { text: opts.alt_texts[0] } } : {}) }];
  }
  // The legacy endpoint takes plain text (no little-text escaping).
  return v2('POST', '/ugcPosts', {
    author,
    lifecycleState: 'PUBLISHED',
    specificContent: { 'com.linkedin.ugc.ShareContent': share },
    visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': opts.visibility === 'CONNECTIONS' ? 'CONNECTIONS' : 'PUBLIC' },
  });
}

async function comment(postUrn, text, actor) {
  actor = actor || (await personUrn());
  const enc = encodeURIComponent(postUrn);
  let r;
  try {
    // Versioned Comments API needs w_member_social_feed (not every app has it)…
    r = await rest('POST', `/socialActions/${enc}/comments`, { actor, object: postUrn, message: { text: String(text) } });
  } catch (e) {
    if (e.status !== 403 && e.status !== 401) throw e;
    // …so fall back to the legacy socialActions endpoint, which w_member_social covers.
    r = await v2('POST', `/socialActions/${enc}/comments`, { actor, message: { text: String(text) } });
  }
  return { ok: true, comment_urn: r.headers.get('x-restli-id') || (r.json && (r.json.id || r.json['$URN'])) || null };
}

async function deletePost(postUrn) {
  await rest('DELETE', `/posts/${encodeURIComponent(postUrn)}`, undefined, { 'X-RestLi-Method': 'DELETE' });
  return { deleted: postUrn };
}

module.exports = { rest, createPost, deletePost, comment, whoami, personUrn, candidateVersions, isVersionError, LinkedInError, refreshIfPossible };
