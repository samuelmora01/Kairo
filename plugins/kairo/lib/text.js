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

// Phrases that make a post read like generic AI / corporate filler (EN + ES).
const FILLER = [
  /in today'?s (fast[- ]paced|digital|ever[- ]changing) world/i, /let'?s dive in/i, /game[- ]changer/i, /unlock (the|your) (full )?potential/i,
  /\bdelve\b/i, /in conclusion/i, /it'?s important to note/i, /navigate the (complex|ever)/i, /\btapestry\b/i, /\bleverage\b.*\bsynerg/i,
  /en el (mundo|entorno) (actual|de hoy|digital)/i, /sin m[aá]s pre[aá]mbulos/i, /en conclusi[oó]n/i, /es importante (destacar|se[nñ]alar)/i,
  /cambia(r)? las reglas del juego/i, /desbloque(a|ar) (tu|todo (tu|el)) potencial/i, /sum[eé]rgete/i, /en la era (digital|de la ia)/i,
];

/**
 * Heuristic review with a 0-100 score, so Claude gets concrete feedback
 * before anything is published. Weights follow the growth playbook.
 */
function lintPost(text, opts = {}) {
  // Image/carousel/video posts: the visual carries the content, a short caption is fine.
  const visual = ['image', 'multi_image', 'carousel', 'document', 'video'].includes(opts.format);
  const t = String(text ?? '');
  const lines = t.split('\n');
  const first = (lines.find((l) => l.trim()) || '').trim();
  const firstTwo = lines.filter((l) => l.trim()).slice(0, 2).join(' ');
  const len = visibleLength(t);
  const warnings = [];
  const strengths = [];
  let score = 100;
  const minus = (n, msg) => { score -= n; warnings.push(msg); };
  const hashtags = t.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || [];

  if (/https?:\/\/\S+|www\.\S+\.\w+/i.test(t)) minus(18, 'Contains an external link: link posts usually get much less reach. Remove it unless the link is the point of the post.');
  if (hashtags.length > 3) minus(6, `Uses ${hashtags.length} hashtags: keep it to 0-3 specific ones.`);
  if ([...first].length > 140) minus(12, `Hook is ${[...first].length} characters: on mobile only ~140 show before "…more". Cut it.`);
  else if ([...first].length < 25) minus(4, 'Hook is very short: make it specific (a number, a result, a tension).');
  else strengths.push('Hook fits before "…more".');
  if (/\d/.test(firstTwo)) strengths.push('Hook has a concrete number.');
  else score -= 3;
  if (/^(i |we |our |hoy quiero|quiero compartir|me complace|i'?m (excited|thrilled|happy) to|estoy (feliz|emocionad))/i.test(first)) minus(8, 'Hook starts with a generic opener ("I\'m excited to…", "Hoy quiero compartir…"): open with the result, the tension or the surprise instead.');
  if (visual) {
    if (len < 120) minus(6, 'Caption is very short even for a visual post: add the hook, 2-4 points and a question.');
    else if (len > 1300) minus(4, 'Long caption for a visual post: let the image/carousel carry the detail.');
    else strengths.push('Caption length suits a visual post.');
  } else if (len < 300) minus(12, 'Very short: ~900-1,600 characters usually hold attention (dwell time) better.');
  else if (len < 700) minus(5, 'A bit short: add one concrete detail, example or number.');
  else if (len > 2400) minus(5, 'Very long: make sure every line earns its place.');
  else strengths.push('Good length for dwell time.');
  if (lines.some((l) => [...l].length > 350)) minus(10, 'Wall-of-text paragraph: break it into short lines with blank lines between.');
  const lastLines = lines.filter((l) => l.trim()).slice(-3).join(' ');
  if (!/[?¿]/.test(lastLines)) minus(8, 'No question at the end: close with a specific, easy-to-answer question (not "Thoughts?").');
  else if (/^\s*(thoughts|what do you think|qu[eé] opin[aá]is|opiniones)\s*\??\s*$/i.test(lines.filter((l) => l.trim()).at(-1) || '')) minus(4, 'Closing question is generic: ask something specific to the post.');
  else strengths.push('Ends with a question.');
  if (/\b(comment|like|share|repost|type)\b.{0,25}\b(if|below|yes|me)\b|\b(comenta|dale like|comparte|escribe)\b.{0,25}\b(si|abajo|s[ií]|y te)\b/i.test(t)) minus(15, 'Engagement bait ("comment YES if…"): LinkedIn demotes it.');
  const filler = FILLER.filter((r) => r.test(t)).length;
  if (filler) minus(6 * filler, 'Sounds generic/AI-written (stock phrases like "game-changer", "en el mundo actual"): rewrite in the author\'s own words.');
  const emojiLines = lines.filter((l) => /^\s*\p{Extended_Pictographic}/u.test(l)).length;
  if (emojiLines > 5) minus(4, 'Many lines start with emoji: it reads like a template. Use a few at most.');
  const mentions = (t.match(/@\[/g) || []).length;
  if (mentions > 3) minus(6, 'Tags many people: only tag people who are in the story and will reply.');
  if (/\*\*[^*\n]+\*\*|__[^_\n]+__/.test(t)) minus(5, 'Markdown bold (**text**) is not rendered by LinkedIn: the asterisks show literally. Remove them (or keep the line plain).');
  if (len > MAX_COMMENTARY) minus(40, `Over ${MAX_COMMENTARY} characters: LinkedIn will reject it.`);

  score = Math.max(0, Math.min(100, Math.round(score)));
  return { score, verdict: score >= 85 ? 'ready' : score >= 70 ? 'ok, polish it' : 'rewrite', characters: len, hashtags: hashtags.length, hook: first, warnings, strengths };
}

module.exports = { escapeLittleText, formatCommentary, validateCommentary, visibleLength, lintPost, MAX_COMMENTARY };
