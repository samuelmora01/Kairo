#!/usr/bin/env node
'use strict';

if (require.main === module) require('./lib/bootstrap').ensureProxy();

// Zero-dependency MCP server (JSON-RPC 2.0 over stdio, newline-delimited).

const readline = require('readline');
const store = require('./lib/store');
const li = require('./lib/linkedin');
const text = require('./lib/text');
const planner = require('./lib/planner');
const system = require('./lib/system');
const { publishDue, formatOf, firstLine } = require('./lib/scheduler');
const { performanceReport } = require('./lib/report');
const pkg = require('./package.json');

const postProps = {
  text: { type: 'string', description: 'Post text, written plainly (max 3,000 characters). "#tag" becomes a real hashtag and "@[Name](urn:li:person:ID)" a real mention; everything else is escaped automatically.' },
  images: { type: 'array', items: { type: 'string' }, description: 'Paths of 1-20 JPG/PNG/GIF images (absolute, or relative to the data folder).' },
  alt_texts: { type: 'array', items: { type: 'string' }, description: 'Alt text per image, same order (<120 chars).' },
  document: { type: 'string', description: 'Path (absolute, or relative to the data folder) of a PDF/PPTX/DOCX shown as a swipeable carousel — the format with the most dwell time. Make one with linkedin_make_carousel.' },
  document_title: { type: 'string', description: 'Title shown on the carousel.' },
  video: { type: 'string', description: 'Absolute path of an MP4 (native video).' },
  video_title: { type: 'string' },
  article_url: { type: 'string', description: 'Link preview card. Usually cuts reach: use only when the link is the point of the post.' },
  article_title: { type: 'string' },
  article_description: { type: 'string' },
  article_thumbnail: { type: 'string', description: 'Absolute path of a JPG/PNG thumbnail for the link card (LinkedIn does not scrape it).' },
  poll_question: { type: 'string', description: 'Poll question (max 140 chars).' },
  poll_options: { type: 'array', items: { type: 'string' }, description: '2-4 options, max 30 chars each.' },
  poll_duration: { type: 'string', enum: ['ONE_DAY', 'THREE_DAYS', 'SEVEN_DAYS', 'FOURTEEN_DAYS'] },
  first_comment: { type: 'string', description: 'Only when the setting self_comments is on (off by default: the author does not comment on their own posts): comment posted right after publishing.' },
  visibility: { type: 'string', enum: ['PUBLIC', 'CONNECTIONS'], description: 'Default PUBLIC.' },
  tags: { type: 'array', items: { type: 'string' }, description: 'Your labels (content pillar) for the performance report.' },
  allow_duplicate: { type: 'boolean', description: 'Skip the near-duplicate check.' },
  follow_up_comment: { type: 'string', description: 'Only when self_comments is on. A second comment posted automatically ~2.5 h later by the scheduler (an extra tip, the "part 2", a question back to readers). Keeps the post alive while people still react. Never a link-dump or "like if…" bait.' },
  follow_up_after_minutes: { type: 'number', description: 'Delay for follow_up_comment, default 150.' },
  render: { type: 'object', description: 'Instead of ready media (queue only): { kind: "html", file: "designs/<name>.html", output: "media/<name>" } (the default: an HTML design drawn by Chrome before the post is due), or { kind: "poster"|"infographic"|"carousel", spec: {...same fields as the make_* tool, with image_prompt} (or slides for a carousel), output: "media/<name>" }. The picture is generated before the post is due (render-pending), and the post is never published without it.' },
};

function guard(args, excludeId) {
  text.validateCommentary(args.text);
  if (!args.allow_duplicate) {
    const dup = planner.findDuplicate(args.text, excludeId);
    if (dup) throw new Error(`This text is ${Math.round(dup.score * 100)}% similar to a ${dup.where} post (${dup.ref}): "${dup.preview}…". Rewrite it or pass allow_duplicate: true.`);
  }
}

const obj = (properties = {}, required) => ({ type: 'object', properties, ...(required ? { required } : {}) });

const tools = [
  {
    name: 'linkedin_status',
    description: 'Connection, token days left, queue summary and any alerts (failed or moved posts). Call this first in every LinkedIn task.',
    inputSchema: obj(),
    handler: async () => {
      const st = store.tokenStatus();
      let profile = null;
      if (st.ok) { try { profile = await li.whoami(); } catch (e) { st.ok = false; st.message = e.message; } }
      const q = store.loadQueue();
      return {
        connection: st, profile, data_dir: store.dataDir(),
        content_profile: require('fs').existsSync(store.file('profile.md')) ? store.file('profile.md') : null,
        voice_samples: require('fs').existsSync(store.file('voice-samples.md')) ? store.file('voice-samples.md') : null,
        lessons: store.loadLessons().length,
        queue: { scheduled: q.filter((x) => x.status === 'scheduled').length, failed: q.filter((x) => x.status === 'failed').length, next: q.find((x) => x.status === 'scheduled')?.publish_at || null },
        scheduler_installed: system.schedulerInstalled(),
        alerts: system.takeAlerts(),
      };
    },
  },
  {
    name: 'linkedin_setup',
    description: 'START HERE for a new user or an expired token. Opens a local setup page in the browser that does everything in ~3 minutes: links to create the free LinkedIn app and add its 2 products, a box to paste the token from LinkedIn\'s token generator (checked at once; it never goes through the chat), a 30-second profile form, automatic publishing and the optional AI-image key. Give the user the URL; when they say they are done, call linkedin_setup_status.',
    inputSchema: obj({ open: { type: 'boolean', description: 'Open the browser (default true)' } }),
    handler: async ({ open = true }) => require('./lib/wizard').startWizard({ open }),
  },
  {
    name: 'linkedin_setup_status',
    description: 'Whether the setup page finished: connected account name, profile saved.',
    inputSchema: obj({}),
    handler: async () => ({ ...require('./lib/wizard').wizardStatus(), token: store.tokenStatus() }),
  },
  {
    name: 'linkedin_connect',
    description: 'Start the LinkedIn login (OAuth). Returns the authorize URL at once (and opens the browser); the token is saved when the user approves. Needs the plugin options client_id and client_secret (/plugin configure). Never ask the user to paste secrets in the chat.',
    inputSchema: obj({ port: { type: 'number', description: 'Local callback port, default 8765 (must match the Redirect URL in the LinkedIn app).' } }),
    handler: async ({ port = 8765 }) => {
      const clientId = store.envValue('LINKEDIN_CLIENT_ID');
      const clientSecret = store.envValue('LINKEDIN_CLIENT_SECRET');
      if (!clientId || !clientSecret) return { ok: false, message: 'Client ID / Client Secret are not configured. The user runs `/plugin configure linkedin-autopilot@linkedin-autopilot` (the secret goes to Claude Code\'s credential store) and `/reload-plugins`, or runs `linkedin-autopilot auth` in their own terminal.' };
      return { ok: true, ...(await require('./lib/auth').startOAuth({ clientId, clientSecret, port })) };
    },
  },
  {
    name: 'linkedin_check_post',
    description: 'Score a draft 0-100 against the growth playbook (hook, length, links, hashtags, closing question, bait, AI-sounding filler), check near-duplicates, and show the exact escaped text LinkedIn will receive. Does not publish. Rewrite until score ≥ 85.',
    inputSchema: obj({ text: postProps.text, format: { type: 'string', enum: ['text', 'image', 'carousel', 'video', 'poll', 'article'], description: 'Post format: visual posts are judged with a short caption in mind' } }, ['text']),
    handler: async ({ text: t, format }) => ({ ...text.lintPost(t, { format }), near_duplicate: planner.findDuplicate(t), commentary_sent_to_api: text.formatCommentary(t) }),
  },
  {
    name: 'linkedin_make_carousel',
    description: 'Render a LinkedIn carousel PDF (1080×1350, built-in fonts, no dependencies) from slides. First slide = hook/cover, last = takeaway + question (kind "cta"). 6-12 slides, one idea per slide, ≤ 25 words of body per slide. Returns the PDF path to pass as `document`. Emoji are not drawn.',
    inputSchema: obj({
      slides: { type: 'array', items: obj({ title: { type: 'string' }, body: { description: 'Text, or an array of bullet strings', anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] }, kind: { type: 'string', enum: ['cover', 'content', 'cta'] }, image: { type: 'string', description: 'Picture for this slide (absolute path): full-bleed on the cover/cta, a top band on content slides' }, image_prompt: { type: 'string', description: 'Or describe the picture and it is generated with AI (needs GEMINI_API_KEY). Use it at least on the cover.' } }, ['title']) },
      theme: { description: 'blue | dark | light | warm | green, or {bg,fg,accent,muted,card} as #RRGGBB', anyOf: [{ type: 'string' }, obj({ bg: { type: 'string' }, fg: { type: 'string' }, accent: { type: 'string' }, muted: { type: 'string' }, card: { type: 'string' } })] },
      author_name: { type: 'string' }, author_handle: { type: 'string', description: 'Short line under the name, e.g. headline' },
      swipe_label: { type: 'string', description: 'e.g. "Desliza »" (default "Swipe »")' },
      output: { type: 'string', description: 'Absolute .pdf path (default: ~/.linkedin-autopilot/carousels/)' },
    }, ['slides']),
    handler: async (a) => (a.slides || []).some((s) => s.image_prompt)
      ? require('./lib/imagegen').renderDesign('carousel', a, { output: a.output || require('path').join(store.dataDir(), 'carousels', `carousel-${Date.now()}`), baseDir: '/' })
      : require('./lib/carousel').makeCarousel(a.slides, a),
  },
  {
    name: 'linkedin_publish_post',
    description: 'Publish a post NOW on the connected member\'s personal profile. Only after the user approved this exact text (unless profile.md says autopilot). Returns the post URL.',
    inputSchema: obj({ ...postProps, dry_run: { type: 'boolean', description: 'Build the request without sending it.' } }, ['text']),
    handler: async (args) => {
      guard(args);
      const own = planner.settings().self_comments === true;
      const r = await li.createPost({ ...args, ...(own ? {} : { first_comment: undefined }) });
      const follow_up = own && args.follow_up_comment ? { text: args.follow_up_comment, due_at: new Date(Date.now() + (args.follow_up_after_minutes ?? 150) * 60000).toISOString(), status: 'pending' } : undefined;
      if (!args.dry_run && r.post_urn) store.recordPublished({ post_urn: r.post_urn, url: r.url, text: args.text, format: formatOf(args), tags: args.tags || [], hook: firstLine(args.text), ...(follow_up ? { follow_up } : {}) });
      return r;
    },
  },
  {
    name: 'linkedin_suggest_slots',
    description: 'Next best free publishing times in the user\'s timezone, respecting the minimum gap between posts and learning from the user\'s own results once there is enough data. Use before scheduling.',
    inputSchema: obj({ count: { type: 'number', description: 'Default 4' } }),
    handler: async ({ count = 4 }) => ({ settings: planner.settings(), slots: planner.suggestSlots(count) }),
  },
  {
    name: 'linkedin_settings',
    description: 'Read or change scheduling settings: timezone (IANA, e.g. Europe/Madrid), slots (["08:00","12:15"]), days (0=Sun…6=Sat, best first), min_gap_hours, max_late_hours, duplicate_threshold, self_comments (true = the plugin may post first/follow-up comments on the user\'s own posts; default false: no own comments, only replies the user writes).',
    inputSchema: obj({ timezone: { type: 'string' }, slots: { type: 'array', items: { type: 'string' } }, days: { type: 'array', items: { type: 'number' } }, min_gap_hours: { type: 'number' }, max_late_hours: { type: 'number' }, duplicate_threshold: { type: 'number' }, self_comments: { type: 'boolean' } }),
    handler: async (patch) => (Object.keys(patch).length ? planner.saveSettings(patch) : planner.settings()),
  },
  {
    name: 'linkedin_schedule_post',
    description: 'Queue a post for a given time (LinkedIn\'s API cannot schedule member posts; the OS scheduler installed with linkedin_install_scheduler publishes the queue). Get times from linkedin_suggest_slots.',
    inputSchema: obj({ ...postProps, publish_at: { type: 'string', description: 'ISO 8601 with offset, e.g. 2026-12-16T08:00:00+01:00' } }, ['text', 'publish_at']),
    handler: async (args) => {
      guard(args);
      const lint = text.lintPost(args.text, { format: formatOf(args) });
      const conflict = planner.gapConflict(new Date(args.publish_at));
      const queued = store.addToQueue(args);
      return { queued: { id: queued.id, publish_at: queued.publish_at }, score: lint.score, lint_warnings: lint.warnings, cadence_warning: conflict, scheduler_installed: system.schedulerInstalled() };
    },
  },
  {
    name: 'linkedin_queue',
    description: 'List queued posts (scheduled, failed, published).',
    inputSchema: obj({ status: { type: 'string', enum: ['scheduled', 'failed', 'published', 'all'], description: 'Default: all but published.' } }),
    handler: async ({ status }) => {
      const q = store.loadQueue();
      const f = status === 'all' ? q : status ? q.filter((x) => x.status === status) : q.filter((x) => x.status !== 'published');
      return f.map((x) => ({ id: x.id, status: x.status, publish_at: x.publish_at, format: formatOf(x), preview: x.text.slice(0, 120), note: x.note, last_error: x.last_error, url: x.url }));
    },
  },
  {
    name: 'linkedin_queue_update',
    description: 'Edit, reschedule, retry (status "scheduled") or delete a queued post.',
    inputSchema: obj({ id: { type: 'string' }, delete: { type: 'boolean' }, text: { type: 'string' }, publish_at: { type: 'string' }, status: { type: 'string', enum: ['scheduled'] }, first_comment: { type: 'string' } }, ['id']),
    handler: async ({ id, delete: del, ...patch }) => {
      if (del) { store.removeFromQueue(id); return { deleted: id }; }
      if (patch.text) guard({ text: patch.text }, id);
      if (patch.publish_at) patch.publish_at = new Date(patch.publish_at).toISOString();
      if (patch.status === 'scheduled') { patch.attempts = 0; patch.last_error = null; }
      return store.updateQueueItem(id, patch);
    },
  },
  {
    name: 'linkedin_publish_due',
    description: 'Publish queued posts whose time has come (what the OS scheduler runs every 10 minutes).',
    inputSchema: obj(),
    handler: async () => publishDue(),
  },
  {
    name: 'linkedin_install_scheduler',
    description: 'Install (or remove) automatic publishing on the user\'s computer: cron on macOS/Linux, Task Scheduler on Windows, every 10 minutes. Survives plugin updates. Ask the user before installing.',
    inputSchema: obj({ remove: { type: 'boolean' } }),
    handler: async ({ remove }) => (remove ? system.uninstallScheduler() : system.installScheduler()),
  },
  {
    name: 'linkedin_doctor',
    description: 'Health check: Node version, token, identity, API version, scheduler, overdue or failed posts, content profile. Run when anything looks wrong.',
    inputSchema: obj(),
    handler: async () => system.doctor(),
  },
  {
    name: 'linkedin_import_archive',
    description: 'Import the user\'s past posts from LinkedIn\'s data export (Settings → Data privacy → Get a copy of your data → Posts; unzip; Shares.csv). Builds voice-samples.md to imitate their style and a duplicate-check baseline.',
    inputSchema: obj({ path: { type: 'string', description: 'Absolute path to Shares.csv or the unzipped export folder' } }, ['path']),
    handler: async ({ path: p }) => require('./lib/archive').importArchive(p),
  },
  {
    name: 'linkedin_comment',
    description: 'Comment on a post as the connected member (e.g. reply on your own post to keep the conversation going).',
    inputSchema: obj({ post_urn: { type: 'string' }, text: { type: 'string' } }, ['post_urn', 'text']),
    handler: async ({ post_urn, text: t }) => li.comment(post_urn, t),
  },
  {
    name: 'linkedin_delete_post',
    description: 'Delete one of the member\'s posts by URN. Ask the user first.',
    inputSchema: obj({ post_urn: { type: 'string' } }, ['post_urn']),
    handler: async ({ post_urn }) => li.deletePost(post_urn),
  },
  {
    name: 'linkedin_log_metrics',
    description: 'Save the numbers shown under a published post (LinkedIn does not give personal-profile analytics to self-serve apps, so the user reads them and you log them). Feeds the performance report and slot suggestions.',
    inputSchema: obj({ post: { type: 'string', description: 'post URN, its numeric tail, or the local queue id' }, impressions: { type: 'number' }, engagements: { type: 'number', description: 'Total interactions, when only the total is known (LinkedIn analytics export)' }, reactions: { type: 'number' }, comments: { type: 'number' }, reposts: { type: 'number' }, saves: { type: 'number' }, profile_views: { type: 'number' }, followers_gained: { type: 'number' } }, ['post', 'impressions']),
    handler: async ({ post, ...m }) => { const it = store.logMetrics(post, m); return { saved: true, post: it.post_urn, metrics: it.metrics.at(-1) }; },
  },
  {
    name: 'linkedin_history',
    description: 'Published posts with their logged metrics (most recent first).',
    inputSchema: obj({ limit: { type: 'number' }, include_imported: { type: 'boolean' } }),
    handler: async ({ limit = 20, include_imported }) => store.loadHistory().filter((h) => include_imported || !h.imported).slice(-limit).reverse().map((h) => ({ post_urn: h.post_urn, url: h.url, published_at: h.published_at, format: h.format, tags: h.tags, hook: h.hook, latest_metrics: (h.metrics || []).at(-1) || null })),
  },
  {
    name: 'linkedin_learn',
    description: 'The plugin\'s memory of what works for THIS user. list → read before writing or planning any post and obey it (lessons beat the generic playbook). add → save one short, concrete lesson the user taught you or the numbers proved (kinds: works, avoid, style, audience, fact), with the evidence. remove → delete one by id when the user says it is wrong or outdated.',
    inputSchema: obj({ action: { type: 'string', enum: ['list', 'add', 'remove'] }, kind: { type: 'string', enum: store.LESSON_KINDS }, text: { type: 'string', description: 'One concrete rule, e.g. "Posts that open with a real number from a client project get 3x impressions"' }, evidence: { type: 'string', description: 'Why: metrics, user feedback, post reference' }, source: { type: 'string', description: 'Where it came from: user, report, chat import…' }, id: { type: 'string' } }, ['action']),
    handler: async ({ action, id, ...l }) => {
      if (action === 'add') return store.addLesson(l);
      if (action === 'remove') { store.removeLesson(id); return { removed: id }; }
      const lessons = store.loadLessons();
      return { count: lessons.length, lessons, hint: lessons.length ? undefined : 'No lessons yet: run /linkedin-autopilot:linkedin with past posts and their results.' };
    },
  },
  {
    name: 'linkedin_render_design',
    description: 'THE default visual for a post, free and with no key: you design a tall 1080×1620 infographic as HTML/CSS and headless Chrome draws it to a PNG with every word exact. Pass `html` (a <body> fragment that uses the design kit, or a whole document) or `file`. The kit (call with kit: true to read it) bundles Anton (headlines), Permanent Marker (hand notes), Inter (text) and JetBrains Mono (code), a dark neon background and classes: .bg .grid .wrap .note .note2 h1>.a/.b/.c .sub .hero .cards(.one) .card(.wide) .ic .num .t .d .cmd .vs .side .tag .callout .bottom .q .sticker .author. Rules: original composition every time (vary hero, layout, colours), inline SVG icons (no emoji), big readable text, fill the canvas. Then LOOK at the PNG (Read it) and fix every warning or anything ugly before posting it with images: [image].',
    inputSchema: obj({ html: { type: 'string', description: 'Body fragment (gets the kit) or a full HTML document' }, file: { type: 'string', description: 'Or an absolute path to an .html file' }, output: { type: 'string', description: 'Absolute path of the PNG' }, scale: { type: 'number', description: '1 (1080×1620, default) or 2 for a sharper 2160×3240' }, kit: { type: 'boolean', description: 'Only return the design kit CSS, to see the classes' } }),
    handler: async (a) => {
      const h = require('./lib/htmldesign');
      if (a.kit) return { css: require('fs').readFileSync(h.KIT_CSS, 'utf8'), browser: h.findChrome() };
      return h.renderHtml({ html: a.html, file: a.file, output: a.output || require('path').join(store.dataDir(), 'images', `design-${Date.now()}.png`), scale: a.scale || 1 });
    },
  },
  {
    name: 'linkedin_job_application',
    description: 'Job hunting: queue one application written for one real offer. channel "email" (to = the recruiter address published in the offer or on the company careers page: sent automatically with the CV attached, a few per day in working hours, when SMTP_USER / SMTP_PASSWORD are set) or "portal" (url of the offer; the user applies there with the letter ready, listed in jobs/PENDIENTES.md). The letter (body, 120-250 words, in the offer\'s language) must be specific to that company and role and only claim what the CV says. Refuses duplicates (same company/email within 90 days, same url), placeholders and missing CV. Configure once with action "config".',
    inputSchema: obj({ action: { type: 'string', enum: ['add', 'list', 'config', 'update', 'send_due'], description: 'add (default), list, config, update (status of one), send_due' }, company: { type: 'string' }, role: { type: 'string' }, channel: { type: 'string', enum: ['email', 'portal'] }, to: { type: 'string', description: 'Recruiter email (channel email)' }, url: { type: 'string', description: 'The offer' }, subject: { type: 'string', description: 'e.g. "Postulación QA Tester Junior — Ana Pérez"' }, body: { type: 'string', description: 'The email / cover letter, plain text, signed with the name and phone from the CV' }, match: { type: 'string', description: 'Why it fits (requirements met), for the log' }, notes: { type: 'string' }, id: { type: 'string', description: 'update: the application id' }, status: { type: 'string', description: 'update: applied, interview, rejected, cancelled…' }, cv: { type: 'string', description: 'config: CV path relative to the data folder' }, name: { type: 'string', description: 'config: sender name' }, daily_limit: { type: 'number', description: 'config: emails per day (default 5)' }, dry_run: { type: 'boolean' } }),
    handler: async ({ action = 'add', id, status, cv, name, daily_limit, dry_run, ...a }) => {
      const j = require('./lib/jobs');
      if (action === 'list') return j.summary();
      if (action === 'config') return j.saveConfig(Object.fromEntries(Object.entries({ cv, name, daily_limit }).filter(([, v]) => v !== undefined)));
      if (action === 'update') return j.updateApplication(id, { status });
      if (action === 'send_due') return j.sendDue({ dry: dry_run });
      return j.addApplication(a);
    },
  },
  {
    name: 'linkedin_generate_image',
    description: 'Generate an eye-catching picture with AI (Google Gemini image model; needs GEMINI_API_KEY, ~US$0.04 per image). By default it asks for NO text in the picture: put headlines and commands on top with linkedin_make_poster / linkedin_make_infographic so they are spelled exactly. Describe subject, setting, mood and colours; one clear focal point.',
    inputSchema: obj({ prompt: { type: 'string' }, use: { type: 'string', enum: ['background', 'hero', 'full'], description: 'background: text will go on its lower part (default); hero: wide banner; full: the picture is the whole post' }, aspect_ratio: { type: 'string', description: '4:5 (default), 1:1, 16:9…' }, allow_text: { type: 'boolean', description: 'Let the model draw short words itself (may misspell)' }, output: { type: 'string', description: 'Absolute path' } }, ['prompt']),
    handler: async (a) => require('./lib/imagegen').generateImage({ ...a, text: a.allow_text }),
  },
  {
    name: 'linkedin_make_ai_design',
    description: 'A full AI-drawn infographic (Gemini image model, ~US$0.15-0.40 with corrections): rich, polished, in the user\'s style (reference designs in <data>/brand/style-*.png, optional mascot in brand/mascot.png). A vision model proofreads every text against what you asked and sends typos back for correction (3 tries); if typos survive it falls back to the exact-text design. Layouts: steps, grid, versus, poster. Keep texts short.',
    inputSchema: obj({ layout: { type: 'string', enum: ['steps', 'grid', 'versus', 'poster'] }, title: { type: 'string' }, highlight: { type: 'string', description: 'Word(s) of the title to highlight' }, subtitle: { type: 'string' }, items: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' } } } }, left: { type: 'object', description: 'versus: {title, body}' }, right: { type: 'object' }, callout: { type: 'string' }, benefits: { type: 'array', items: { type: 'string' } }, cta: { type: 'string', description: 'Closing question' }, footer: { type: 'string', description: 'Sticker, e.g. "Guárdalo"' }, scene: { type: 'string', description: 'The illustration idea (original, fits the topic)' }, palette: { type: 'string' }, mascot: { description: 'true = the brand mascot, a string = describe one, omit = none', anyOf: [{ type: 'boolean' }, { type: 'string' }] }, image_prompt: { type: 'string', description: 'Art for the fallback design' }, output: { type: 'string' } }, ['title']),
    handler: async (a) => require('./lib/imagegen').renderDesign('ai', a, { output: a.output || require('path').join(store.dataDir(), 'images', `design-${Date.now()}`), baseDir: '/' }),
  },
  {
    name: 'linkedin_make_poster',
    description: 'One striking single-image post: an AI picture filling the page with the exact headline drawn on it (JPEG + PDF). For opinions, stories, comparisons and announcements. Give image_prompt (generated, needs GEMINI_API_KEY) or image (a file).',
    inputSchema: obj({ title: { type: 'string', description: 'Headline, ≤ 10 words' }, subtitle: { type: 'string' }, kicker: { type: 'string', description: 'Tiny label above the title, e.g. "GIT"' }, footer: { type: 'string' }, image_prompt: { type: 'string' }, image: { type: 'string' }, theme: { type: 'string' }, author_name: { type: 'string' }, author_handle: { type: 'string' }, output: { type: 'string', description: 'Absolute path (extension ignored)' } }, ['title']),
    handler: async (a) => require('./lib/imagegen').renderDesign('poster', a, { output: a.output || require('path').join(store.dataDir(), 'images', `poster-${Date.now()}`), baseDir: '/', opts: a }),
  },
  {
    name: 'linkedin_make_infographic',
    description: 'Render a one-page cheat-sheet image (1080×1350, image + PDF): a title, optional subtitle/footer and 2-10 items {title, body}. Add image_prompt for an AI-generated hero picture on top (the text stays exact). The single-image format for tools, commands and comparisons. Post the image with images: [image].',
    inputSchema: obj({ title: { type: 'string' }, subtitle: { type: 'string' }, footer: { type: 'string', description: 'Short label bottom-right, e.g. "Guárdalo"' }, items: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' } } } }, image_prompt: { type: 'string', description: 'AI hero picture (needs GEMINI_API_KEY)' }, image: { type: 'string', description: 'Or an existing picture (absolute path)' }, theme: { type: 'string' }, author_name: { type: 'string' }, author_handle: { type: 'string' }, output: { type: 'string', description: 'Absolute path (extension ignored)' } }, ['title', 'items']),
    handler: async (a) => require('./lib/imagegen').renderDesign('infographic', a, { output: a.output || require('path').join(store.dataDir(), 'images', `infographic-${Date.now()}`), baseDir: '/', opts: a }),
  },
  {
    name: 'linkedin_import_analytics',
    description: 'Import LinkedIn\'s own analytics export (profile → Analytics → Content → Export, .xlsx, Spanish or English): real impressions and interactions for every post, account totals and audience. Matches posts to the history by URL; safe to run every month. It also rewrites INSIGHTS.md (what works, best days/hours, recommendations): show the user its "Qué hacer ahora"/"What to do now" section, then update the lessons.',
    inputSchema: obj({ path: { type: 'string', description: 'Absolute path of the .xlsx' } }, ['path']),
    handler: async ({ path: p }) => require('./lib/analytics').importAnalytics(p),
  },
  {
    name: 'linkedin_init_cloud',
    description: 'Set up the 24/7 cloud autopilot in a clone of the user\'s PRIVATE GitHub repository: a GitHub Actions workflow that publishes the queue and follow-up comments every 20 min (no computer needed), the weekly-writer instructions for a scheduled Claude task, and a copy of the local lessons/history/profile (never the token). Then tell the user the next steps it returns.',
    inputSchema: obj({ dir: { type: 'string', description: 'Absolute path of the private repo clone' }, repo: { type: 'string', description: 'owner/name of that private repository' }, timezone: { type: 'string' }, with_data: { type: 'boolean', description: 'Copy local lessons, history, profile… (default true)' } }, ['dir', 'repo']),
    handler: async ({ dir, repo, timezone, with_data = true }) => require('./lib/cloud').initCloud({ dir, dataRepo: repo, timezone, withData: with_data }),
  },
  {
    name: 'linkedin_import_training',
    description: 'Load a training pack (JSON with lessons, past posts with results and an optional content profile), e.g. one built from the user\'s history in another chat. Safe to run twice: known lessons and posts are skipped. Show the user the summary and the lessons afterwards.',
    inputSchema: obj({ path: { type: 'string', description: 'Absolute path to the .json training pack' } }, ['path']),
    handler: async ({ path: p }) => require('./lib/training').importTraining(p),
  },
  {
    name: 'linkedin_add_past_post',
    description: 'Add one of the user\'s past LinkedIn posts by hand (pasted text, from a screenshot or another chat), with its numbers if known. It feeds the performance report, slot learning, duplicate check and, with voice_sample, the voice file. Use for each real published post when training the plugin; never for drafts that were not published.',
    inputSchema: obj({ text: { type: 'string', description: 'The full published text' }, published_at: { type: 'string', description: 'ISO date/time if known' }, url: { type: 'string' }, format: { type: 'string', enum: ['text', 'image', 'carousel', 'video', 'poll', 'article'] }, tags: { type: 'array', items: { type: 'string' }, description: 'pillar/topic' }, impressions: { type: 'number' }, reactions: { type: 'number' }, comments: { type: 'number' }, reposts: { type: 'number' }, saves: { type: 'number' }, notes: { type: 'string', description: 'What the user said about how it went' }, voice_sample: { type: 'boolean', description: 'Also append it to voice-samples.md (default true)' } }, ['text']),
    handler: async ({ text: t, published_at, url, format, tags, notes, voice_sample = true, ...m }) => {
      const metrics = Object.fromEntries(Object.entries(m).filter(([, v]) => typeof v === 'number'));
      const e = store.addPastPost({ text: t, published_at, url, format, tags, notes, metrics });
      if (voice_sample) {
        const fs = require('fs');
        const f = store.file('voice-samples.md');
        if (!fs.existsSync(f)) fs.writeFileSync(f, '# Voice samples\n\nReal posts by the user. Match their vocabulary, sentence length, tone and formatting — not their topics.\n');
        fs.appendFileSync(f, `\n## ${e.local_id} (${(e.published_at || 'undated').slice(0, 10)}${metrics.impressions != null ? `, ${metrics.impressions} impressions` : ''})\n\n${e.text}\n`);
      }
      return { saved: true, id: e.local_id, has_metrics: e.metrics.length > 0, total_past_posts: store.loadHistory().filter((h) => h.imported).length };
    },
  },
  {
    name: 'linkedin_performance_report',
    description: 'What is working: median impressions by format, weekday, hour, length and tag, plus best and worst hooks. Use it to plan the next week.',
    inputSchema: obj(),
    handler: async () => performanceReport(),
  },
  {
    name: 'linkedin_fetch_metrics',
    description: 'Read the real numbers (impressions, reach, reactions, comments, reposts) of the user\'s posts straight from LinkedIn\'s Member Post Analytics API and refresh INSIGHTS.md — no Excel needed. Needs the r_member_postAnalytics permission (Community Management API, free on request); without it, it says so and the Excel export keeps working. The cloud workflow runs it by itself.',
    inputSchema: obj({ dry: { type: 'boolean', description: 'Only list what would be fetched' } }),
    handler: async ({ dry } = {}) => require('./lib/postanalytics').fetchMetrics({ dry: !!dry }),
  },
  {
    name: 'linkedin_insights',
    description: 'The user-facing analysis, in their language: best and worst posts, topics that work and that flop, best weekdays and hours, text length, impressions per month and concrete recommendations. Imports any LinkedIn export left in data/inbox first, writes INSIGHTS.md and returns its markdown. Show the recommendations to the user whenever they ask how it is going, after any import, and when planning the week.',
    inputSchema: obj(),
    handler: async () => { const ins = require('./lib/insights'); const r = ins.processInbox(); return { ...r, markdown: ins.buildInsights().markdown }; },
  },
];

// ---- JSON-RPC plumbing ----------------------------------------------------
const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

async function handle(msg) {
  const { id, method, params = {} } = msg;
  if (method === 'initialize') {
    return reply(id, {
      protocolVersion: params.protocolVersion || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'linkedin-autopilot', version: pkg.version },
      instructions: 'Publishes to the user\'s own LinkedIn profile. Call linkedin_status first. Never publish text the user has not approved unless their profile.md says autopilot. Load the linkedin-growth skill before writing posts.',
    });
  }
  if (method === 'ping') return reply(id, {});
  if (method === 'tools/list') return reply(id, { tools: tools.map(({ handler, ...t }) => t) });
  if (method === 'tools/call') {
    const tool = tools.find((t) => t.name === params.name);
    if (!tool) return fail(id, -32602, `Unknown tool ${params.name}`);
    try {
      const out = await tool.handler(params.arguments || {});
      return reply(id, { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] });
    } catch (e) {
      return reply(id, { content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true });
    }
  }
  if (id !== undefined && id !== null) return fail(id, -32601, `Method not found: ${method}`);
}

if (require.main === module) {
  // A token given as a plugin option only reaches this process: persist it so
  // the OS scheduler (which runs outside Claude Code) can publish too.
  const envTok = store.envValue('LINKEDIN_ACCESS_TOKEN');
  const saved = store.readJson('credentials.json', null);
  if (envTok && (!saved || saved.access_token !== envTok)) store.saveCredentials({ access_token: envTok, expires_at: null, obtained_at: new Date().toISOString(), from: 'plugin option' });

  // Requests run one at a time: two publish calls can never race past the
  // duplicate check or the queue file.
  let chain = Promise.resolve();
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return fail(null, -32700, 'Parse error'); }
    chain = chain.then(() => handle(msg)).catch((e) => fail(msg.id ?? null, -32603, e.message));
  });
}

module.exports = { tools, handle };
