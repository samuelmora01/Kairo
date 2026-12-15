'use strict';

// LinkedIn "little text" format: the Posts API `commentary` field treats these
// characters as markup. Every reserved character must be backslash-escaped,
// otherwise posts get truncated (classic bug: text after "(" disappears) or the
// API answers 422.
const RESERVED = /[\\|{}@[\]()<>#*_~]/g;

const MAX_COMMENTARY = 3000;

function escapeLittleText(text) {
  return String(text).replace(RESERVED, (ch) => '\\' + ch);
}

// Hashtag: "#word" -> {hashtag|\#|word}. Unicode letters, digits and "_".
const HASHTAG = /(^|[^\p{L}\p{N}_&\\/])#([\p{L}\p{N}_]+)/gu;
// Mention: @[Display Name](urn:li:person:xxx | urn:li:organization:123)
const MENTION = /@\[([^\]\n]{1,100})\]\((urn:li:(?:person|organization):[A-Za-z0-9_-]+)\)/g;

/**
 * Turn plain text written by a human (or Claude) into valid little text.
 * - "#tag" becomes a real, clickable hashtag
 * - "@[Name](urn:li:person:abc)" becomes a real mention
 * - everything else is escaped so it is published exactly as written
 */
function formatCommentary(text) {
  const src = String(text ?? '');
  const tokens = [];
  const stash = (s) => `\u0000${tokens.push(s) - 1}\u0000`;

  let out = src.replace(MENTION, (_, name, urn) => stash(`@[${escapeLittleText(name)}](${urn})`));
  out = out.replace(HASHTAG, (_, pre, tag) => pre + stash(`{hashtag|\\#|${escapeLittleText(tag)}}`));
  out = escapeLittleText(out);
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => tokens[Number(i)]);
}

/** Length LinkedIn counts: the visible text, not the escaped markup. */
function visibleLength(text) {
  return [...String(text ?? '')].length;
}

function validateCommentary(text) {
  const len = visibleLength(text);
  if (!String(text ?? '').trim()) throw new Error('The post text is empty.');
  if (len > MAX_COMMENTARY) {
    throw new Error(`The post has ${len} characters; LinkedIn allows ${MAX_COMMENTARY}. Shorten it by ${len - MAX_COMMENTARY}.`);
  }
  return len;
}

/** Quick heuristics so Claude gets feedback before publishing. */
function lintPost(text) {
  const t = String(text ?? '');
  const lines = t.split('\n');
  const first = lines.find((l) => l.trim()) || '';
  const warnings = [];
  const hashtags = t.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || [];
  if (/https?:\/\/\S+/i.test(t)) warnings.push('Contains an external link: link posts usually get much less reach. Put the link in the first comment instead (first_comment).');
  if (hashtags.length > 3) warnings.push(`Uses ${hashtags.length} hashtags: keep it to 0-3.`);
  if ([...first].length > 140) warnings.push('The first line (hook) is long: on mobile only ~140 characters show before "...more". Make the hook shorter.');
  if (visibleLength(t) < 300) warnings.push('Very short post: text posts of ~900-1,600 characters usually hold attention (dwell time) better.');
  if (lines.some((l) => [...l].length > 400)) warnings.push('Has a wall-of-text paragraph: break it into short lines with blank lines between them.');
  if (!/\?\s*$/.test(t.trim()) && !/\?/.test(lines.slice(-3).join(' '))) warnings.push('No question near the end: a concrete question invites real comments, the strongest early signal.');
  if (/\b(comment|like|share|comenta|dale like|comparte)\b.{0,30}\b(if|si)\b/i.test(t)) warnings.push('Looks like engagement bait ("comment if..."): LinkedIn demotes it.');
  return { characters: visibleLength(t), hashtags: hashtags.length, warnings };
}

module.exports = { escapeLittleText, formatCommentary, validateCommentary, visibleLength, lintPost, MAX_COMMENTARY };
