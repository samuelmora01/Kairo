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
  text: { type: 'string', description: 'Plain text, ≤3000 chars. "#tag" = hashtag, "@[Name](urn:li:person:ID)" = mention; the rest is escaped.' },
  images: { type: 'array', items: { type: 'string' }, description: '1-20 image paths (absolute or relative to the data folder)' },
  alt_texts: { type: 'array', items: { type: 'string' } },
  document: { type: 'string', description: 'PDF carousel path' },
  document_title: { type: 'string' },
  video: { type: 'string', description: 'MP4 path' },
  video_title: { type: 'string' },
  article_url: { type: 'string', description: 'Link card (cuts reach; only if the link is the point)' },
  article_title: { type: 'string' },
  article_description: { type: 'string' },
  article_thumbnail: { type: 'string' },
  poll_question: { type: 'string' },
  poll_options: { type: 'array', items: { type: 'string' }, description: '2-4, ≤30 chars' },
  poll_duration: { type: 'string', enum: ['ONE_DAY', 'THREE_DAYS', 'SEVEN_DAYS', 'FOURTEEN_DAYS'] },
  first_comment: { type: 'string', description: 'Only if settings.self_comments is true' },
  visibility: { type: 'string', enum: ['PUBLIC', 'CONNECTIONS'] },
  tags: { type: 'array', items: { type: 'string' }, description: 'Topic labels for the analysis' },
  allow_duplicate: { type: 'boolean' },
  follow_up_comment: { type: 'string', description: 'Only if self_comments: second comment ~2.5 h later' },
  follow_up_after_minutes: { type: 'number' },
  render: { type: 'object', description: 'Queue only: picture drawn before the post is due, e.g. { kind: "html", file: "designs/x.html", style: "warm", output: "media/x" }' },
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
    description: 'Connection (optional: posts can be written and exported without it), token days left, queue, alerts, setup page, and next_step: the ONE thing to offer next (profile → first post → renew → connect → automatic publishing → jobs). Call first in every LinkedIn task.',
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
        setup_page: (() => { try { const w = require('./lib/wizard').wizardStatus(); return w.running || w.finished ? w : undefined; } catch { return undefined; } })(),
        alerts: system.takeAlerts(),
        next_step: (() => { try { const n = require('./lib/onboarding').nextStep(); return { ...n.next, defaults: n.defaults }; } catch { return undefined; } })(),
      };
    },
  },
  {
    name: 'linkedin_setup',
    description: 'Local setup page: profile first (CV / LinkedIn PDF or a short form; no connection needed), then optionally LinkedIn (token pasted there, never in the chat). renew: one-step token page (updates the GitHub secret too). Give the URL; then linkedin_status.',
    inputSchema: obj({ open: { type: 'boolean' }, renew: { type: 'boolean', description: 'Only the token step' } }),
    handler: async ({ open = true, renew = false }) => require('./lib/wizard').startWizard({ open, renew }),
  },


  {
    name: 'linkedin_check_post',
    description: 'Score a draft 0-100 against the growth playbook (hook, length, links, hashtags, closing question, bait, AI-sounding filler), check near-duplicates, and show the exact escaped text LinkedIn will receive. Does not publish. Rewrite until score ≥ 85.',
    inputSchema: obj({ text: postProps.text, format: { type: 'string', enum: ['text', 'image', 'carousel', 'video', 'poll', 'article'], description: 'Post format: visual posts are judged with a short caption in mind' } }, ['text']),
    handler: async ({ text: t, format }) => ({ ...text.lintPost(t, { format }), near_duplicate: planner.findDuplicate(t), commentary_sent_to_api: text.formatCommentary(t) }),
  },
  {
    name: 'linkedin_make_carousel',
    description: 'Render a carousel PDF (1080×1350) from 6-12 slides: cover first, kind "cta" last, ≤25 words per slide. Returns the path for `document`.',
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
    description: 'Publish NOW on the member\'s profile, only after the user approved this exact text (or autopilot in profile.md). export_only: true (or not connected) → no LinkedIn call: saves post.txt + its image/carousel in <data>/ready/<date-slug>/ to paste by hand.',
    inputSchema: obj({ ...postProps, dry_run: { type: 'boolean', description: 'Build the request without sending it.' }, export_only: { type: 'boolean' } }, ['text']),
    handler: async (args) => {
      guard(args);
      if (args.export_only || !store.tokenStatus().ok) return { exported: true, ...require('./lib/onboarding').exportPost({ text: args.text, images: args.images, document: args.document }) };
      const own = planner.settings().self_comments === true;
      const r = await li.createPost({ ...args, ...(own ? {} : { first_comment: undefined }) });
      const follow_up = own && args.follow_up_comment ? { text: args.follow_up_comment, due_at: new Date(Date.now() + (args.follow_up_after_minutes ?? 150) * 60000).toISOString(), status: 'pending' } : undefined;
      if (!args.dry_run && r.post_urn) store.recordPublished({ post_urn: r.post_urn, url: r.url, text: args.text, format: formatOf(args), tags: args.tags || [], hook: firstLine(args.text), ...(follow_up ? { follow_up } : {}) });
      return r;
    },
  },

  {
    name: 'linkedin_settings',
    description: 'Read or change settings (timezone, slots, days best first, min_gap_hours, max_late_hours, duplicate_threshold, self_comments). With next: n, also returns the next n free publishing times.',
    inputSchema: obj({ next: { type: 'number' }, timezone: { type: 'string' }, slots: { type: 'array', items: { type: 'string' } }, days: { type: 'array', items: { type: 'number' } }, min_gap_hours: { type: 'number' }, max_late_hours: { type: 'number' }, duplicate_threshold: { type: 'number' }, self_comments: { type: 'boolean' } }),
    handler: async ({ next, ...patch }) => {
      const settings = Object.keys(patch).length ? planner.saveSettings(patch) : planner.settings();
      return next ? { settings, next_slots: planner.suggestSlots(next) } : settings;
    },
  },
  {
    name: 'linkedin_schedule_post',
    description: 'Queue a post at publish_at (ISO with offset); the cloud workflow or the local scheduler publishes it. Get times from linkedin_settings with next.',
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
    description: 'Edit, reschedule, retry (status "scheduled") or delete a queued post. Text edits are remembered (voice-edits.json) so the plugin learns the user\'s voice.',
    inputSchema: obj({ id: { type: 'string' }, delete: { type: 'boolean' }, text: { type: 'string' }, publish_at: { type: 'string' }, status: { type: 'string', enum: ['scheduled'] }, first_comment: { type: 'string' } }, ['id']),
    handler: async ({ id, delete: del, ...patch }) => {
      if (del) { store.removeFromQueue(id); return { deleted: id }; }
      if (patch.text) {
        guard({ text: patch.text }, id);
        const before = store.loadQueue().find((x) => x.id === id);
        if (before) require('./lib/voice').recordEdit(before.text, patch.text, id); // the user's edits teach the voice
      }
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
    description: 'Health check. fix: repair what it safely can, list what needs the user. cloud: "all green" check (token, queue dry run, Chrome, LinkedIn Jobs reachable, email; email: true sends a test). push_secrets: "owner/repo" → token and keys to GitHub secrets with gh.',
    inputSchema: obj({ fix: { type: 'boolean' }, cloud: { type: 'boolean' }, email: { type: 'boolean' }, push_secrets: { type: 'string' } }),
    handler: async ({ fix, cloud, email, push_secrets } = {}) => {
      if (push_secrets) return require('./lib/cloud').pushSecrets(push_secrets);
      if (cloud) return require('./lib/cloud').cloudCheck({ email });
      return fix ? require('./lib/onboarding').doctorFix() : system.doctor();
    },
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
    description: 'Save the numbers of a published post (when they are not imported or read from the API).',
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
    description: 'Lessons about what works for this user. list: read and obey before writing. add: one concrete rule with its evidence. remove: by id.',
    inputSchema: obj({ action: { type: 'string', enum: ['list', 'add', 'remove'] }, kind: { type: 'string', enum: store.LESSON_KINDS }, text: { type: 'string', description: 'One concrete rule, e.g. "Posts that open with a real number from a client project get 3x impressions"' }, evidence: { type: 'string', description: 'Why: metrics, user feedback, post reference' }, source: { type: 'string', description: 'Where it came from: user, report, chat import…' }, id: { type: 'string' } }, ['action']),
    handler: async ({ action, id, ...l }) => {
      if (action === 'add') return store.addLesson(l);
      if (action === 'remove') { store.removeLesson(id); return { removed: id }; }
      const lessons = store.loadLessons();
      return { count: lessons.length, lessons, hint: lessons.length ? undefined : 'No lessons yet: run /linkedin-autopilot:linkedin with past posts and their results.' };
    },
  },
  {
    name: 'linkedin_profile',
    description: 'Professional profile (any trade). get: fields + derived pillars, tone, style, ideas, proof, jobs search. save: update fields. from_file (CV / LinkedIn PDF) or from_text: found + missing, ask only those. voice: get | add_samples | refresh (voice auto learns from published posts and edits).',
    inputSchema: obj({ action: { type: 'string', enum: ['get', 'save', 'from_file', 'from_text', 'voice'] }, file: { type: 'string' }, text: { type: 'string' }, voice_action: { type: 'string', enum: ['get', 'add_samples', 'refresh'] }, samples: { type: 'array', items: { type: 'string' } }, name: { type: 'string' }, role: { type: 'string' }, sector: { type: 'string' }, level: { type: 'string' }, city: { type: 'string' }, country: { type: 'string' }, goal: { type: 'string', enum: ['brand', 'job', 'clients'] }, language: { type: 'string' }, work_mode: { type: 'string', enum: ['remote', 'onsite', 'hybrid', 'any'] }, topics: { type: 'string' }, audience: { type: 'string' }, tone: { type: 'string' }, style: { type: 'string' }, job_keywords: { type: 'string' }, voice: { type: 'string', enum: ['auto', 'samples', 'archive'] }, per_week: { type: 'number' }, timezone: { type: 'string' }, approval: { type: 'string', enum: ['review', 'veto', 'autopilot'] } }),
    handler: async ({ action = 'get', file, text: cvText, voice_action = 'get', samples, ...fields }) => {
      const prof = require('./lib/profession');
      if (action === 'from_file') return prof.profileFromFile(file);
      if (action === 'from_text') return prof.profileFromText(cvText);
      if (action === 'voice') {
        const v = require('./lib/voice');
        if (voice_action === 'add_samples') return v.addSamples(samples);
        if (voice_action === 'refresh') return v.refresh();
        return v.status();
      }
      if (action === 'save') return prof.saveProfile(fields);
      const r = prof.loadProfile();
      return r.exists ? r : { ...r, hint: 'No profile yet: linkedin_setup, a CV (from_file) or the questions, then save.' };
    },
  },




  {
    name: 'linkedin_render_design',
    description: 'Draw a 1080×1620 HTML design (body fragment on the design kit, or a full document) to PNG with headless Chrome. style = the profile design style (clean-pro, warm, elegant, photo; neon-tech only for tech). kit: true returns the kit CSS and the styles. Look at the PNG and fix warnings before using it.',
    inputSchema: obj({ html: { type: 'string', description: 'Body fragment (gets the kit) or a full HTML document' }, file: { type: 'string', description: 'Or an absolute path to an .html file' }, style: { type: 'string', enum: ['neon-tech', 'clean-pro', 'warm', 'elegant', 'photo'] }, output: { type: 'string', description: 'Absolute path of the PNG' }, scale: { type: 'number', description: '1 (1080×1620, default) or 2 for a sharper 2160×3240' }, kit: { type: 'boolean', description: 'Only return the design kit CSS, to see the classes' } }),
    handler: async (a) => {
      const h = require('./lib/htmldesign');
      if (a.kit) return { ...h.kitInfo(), browser: h.findChrome() };
      return h.renderHtml({ html: a.html, file: a.file, style: a.style, output: a.output || require('path').join(store.dataDir(), 'images', `design-${Date.now()}.png`), scale: a.scale || 1 });
    },
  },
  {
    name: 'linkedin_jobs',
    description: 'LinkedIn Jobs, public listings, any trade. search: recent offers for the profile\'s keywords, place and work mode (overridable). read (id/url): full offer, closed, published emails, mode_mismatch (text contradicts the wanted mode). Read before applying.',
    inputSchema: obj({ action: { type: 'string', enum: ['search', 'read'] }, keywords: { type: 'array', items: { type: 'string' } }, location: { type: 'string' }, work_mode: { type: 'string', enum: ['remote', 'onsite', 'hybrid', 'any'] }, days: { type: 'number', description: 'default 7' }, limit: { type: 'number', description: 'default 25' }, pages: { type: 'number', description: '1-4, 10 offers each' }, id: { type: 'string', description: 'read: job id or URL' } }, ['action']),
    handler: async ({ action, id, work_mode, ...a }) => {
      const lj = require('./lib/linkedinjobs');
      if (action === 'read') return lj.readOffer(id);
      return lj.searchJobs({ ...a, workMode: work_mode });
    },
  },
  {
    name: 'linkedin_job_application',
    description: 'Job applications for LinkedIn Jobs offers you READ first (linkedin_jobs read). add: one letter for one offer — channel "linkedin" (default: url = the offer; link + letter listed in jobs/PENDIENTES.md, the user applies with their session) or "email" (only an address the offer\'s text publishes; sent with the CV by SMTP, a few per day). Letter 120-250 words, offer\'s language, only what the CV says. Refuses unread/closed offers, non-LinkedIn urls, guessed emails, duplicates, placeholders. Also list, config, update, send_due.',
    inputSchema: obj({ action: { type: 'string', enum: ['add', 'list', 'config', 'update', 'send_due'] }, company: { type: 'string' }, role: { type: 'string' }, channel: { type: 'string', enum: ['linkedin', 'email'] }, url: { type: 'string', description: 'https://www.linkedin.com/jobs/view/<id>/' }, to: { type: 'string', description: 'email: address published in the offer' }, subject: { type: 'string' }, body: { type: 'string', description: 'The letter, signed with name and phone from the CV' }, match: { type: 'string', description: 'Why it fits' }, notes: { type: 'string' }, id: { type: 'string', description: 'update: application id' }, status: { type: 'string', description: 'update: applied, interview, rejected…' }, cv: { type: 'string', description: 'config: CV path relative to the data folder' }, name: { type: 'string', description: 'config: sender name' }, daily_limit: { type: 'number' }, dry_run: { type: 'boolean' } }),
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
    name: 'linkedin_import_analytics',
    description: 'Import LinkedIn\'s analytics export (.xlsx): real numbers per post, totals, audience. Rewrites INSIGHTS.md; show its "what to do now" and update the lessons.',
    inputSchema: obj({ path: { type: 'string', description: 'Absolute path of the .xlsx' } }, ['path']),
    handler: async ({ path: p }) => require('./lib/analytics').importAnalytics(p),
  },
  {
    name: 'linkedin_init_cloud',
    description: 'Set up the 24/7 cloud autopilot in a clone of the user\'s PRIVATE repo (GitHub Actions workflow, writer instructions, a copy of the data — never the token). Then relay the next steps it returns.',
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
    description: 'Add one real past post (text, date, numbers if known) for the analysis, duplicate check and voice samples. Never for unpublished drafts.',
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
    name: 'linkedin_fetch_metrics',
    description: 'Read the real numbers (impressions, reach, reactions, comments, reposts) of the user\'s posts straight from LinkedIn\'s Member Post Analytics API and refresh INSIGHTS.md — no Excel needed. Needs the r_member_postAnalytics permission (Community Management API, free on request); without it, it says so and the Excel export keeps working. The cloud workflow runs it by itself.',
    inputSchema: obj({ dry: { type: 'boolean', description: 'Only list what would be fetched' } }),
    handler: async ({ dry } = {}) => require('./lib/postanalytics').fetchMetrics({ dry: !!dry }),
  },
  {
    name: 'linkedin_brief',
    description: 'Everything needed to write posts, in one short text: profile, settings, lessons, what the numbers say, recent topics, queue, voice samples, next free slots. Use it instead of reading the data files.',
    inputSchema: obj({ slots: { type: 'number' } }),
    handler: async ({ slots } = {}) => require('./lib/brief').buildBrief({ slots }),
  },
  {
    name: 'linkedin_insights',
    description: 'The analysis for the user: best/worst posts, topics, days, hours, length, trend, what to do now. Imports data/inbox first, writes INSIGHTS.md. raw: true adds the numeric report.',
    inputSchema: obj({ raw: { type: 'boolean' } }),
    handler: async ({ raw } = {}) => { const ins = require('./lib/insights'); const r = ins.processInbox(); return { ...r, markdown: ins.buildInsights().markdown, ...(raw ? { report: performanceReport() } : {}) }; },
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
