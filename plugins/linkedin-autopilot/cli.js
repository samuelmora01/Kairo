#!/usr/bin/env node
'use strict';

if (require.main === module) require('./lib/bootstrap').ensureProxy();

const path = require('path');
const fs = require('fs');
const store = require('./lib/store');
const li = require('./lib/linkedin');
const auth = require('./lib/auth');
const { publishDue } = require('./lib/scheduler');
const { performanceReport } = require('./lib/report');
const { lintPost } = require('./lib/text');

const HELP = `linkedin-autopilot — publish to your LinkedIn profile from Claude or the terminal

Usage:
  linkedin-autopilot auth [--client-id ID --client-secret SECRET] [--port 8765]
        Connect your LinkedIn account (OAuth in the browser). Values can also come
        from LINKEDIN_CLIENT_ID / LINKEDIN_CLIENT_SECRET.
  linkedin-autopilot auth --token          Paste a token from LinkedIn's Token Generator (read from stdin)
  linkedin-autopilot status                Connection, token expiry, queue
  linkedin-autopilot post "text" [--image a.png] [--document deck.pdf] [--first-comment "..."] [--dry-run]
  linkedin-autopilot check "text"          Lint a draft
  linkedin-autopilot queue                 Show queued posts
  linkedin-autopilot slots [n]             Best free publishing times
  linkedin-autopilot publish-due           Publish queued posts that are due
  linkedin-autopilot install-scheduler     Publish the queue automatically (cron / Task Scheduler)
  linkedin-autopilot uninstall-scheduler
  linkedin-autopilot carousel slides.json [--out deck.pdf] [--theme dark]   Render a carousel PDF
  linkedin-autopilot import <Shares.csv|export folder>   Import past posts (voice + baseline)
  linkedin-autopilot train <pack.json>     Load a training pack (lessons + past posts + profile)
  linkedin-autopilot lessons               What the plugin has learned about your posts
  linkedin-autopilot schedule <post.json>  Queue a post (JSON with text, publish_at, document, first_comment, follow_up_comment…); checks score and duplicates
  linkedin-autopilot token-check [--warn-days 7]   Exit 1 if the token expires soon (for CI alerts)
  linkedin-autopilot init-cloud <repo folder> --repo owner/name [--timezone America/Bogota]   Set up the cloud autopilot (GitHub Actions + weekly writer)
  linkedin-autopilot infographic spec.json [--out img] [--theme dark]   One-page cheat-sheet image; "image_prompt" adds AI art on top
  linkedin-autopilot design spec.json [--out img]   Full AI infographic in your style, proofread (falls back to the exact-text design)
  linkedin-autopilot poster spec.json [--out img]   AI picture + exact headline on it ({ image_prompt, title, subtitle, kicker, footer })
  linkedin-autopilot render-html design.html [--out x.png] [--scale 2] [--style clean-pro|warm|elegant|photo|neon-tech]   Draw an HTML design (design kit + style + fonts) to a 1080×1620 PNG with Chrome. Free, no key
  linkedin-autopilot profile [set --role "…" --city … --country … --work-mode remote|onsite|hybrid --goal brand|job|clients]   Professional profile + what is derived from it
  linkedin-autopilot jobs | jobs-config --cv <file> --name "Ana Pérez" [--daily-limit 5] [--hours 08:00-18:00] [--mode email_and_list|email_only]
  linkedin-autopilot jobs-search [--keywords "a,b"] [--location "Cali, Colombia"] [--mode remote|onsite|hybrid|any] [--days 7]   LinkedIn Jobs (public listings, from the profile)
  linkedin-autopilot jobs-read <id|url>    Read one LinkedIn offer (description, criteria, published emails) — required before applying
  linkedin-autopilot jobs-add <applications.json> | jobs-send [--dry] | jobs-done <id> [--status applied|interview|rejected]
  linkedin-autopilot smtp-test [--to me@x.com]   Only for LinkedIn offers that publish an application email (SMTP_USER / SMTP_PASSWORD, Gmail: app password)
  linkedin-autopilot generate-image "prompt" [--out art.png] [--aspect 4:5] [--use background|hero|full] [--allow-text]   Needs GEMINI_API_KEY
  linkedin-autopilot render-pending [--dry]   Generate the pictures of queued posts that carry "render" (cloud step)
  linkedin-autopilot import-analytics <export.xlsx>   Load LinkedIn's Analytics → Content export (real impressions per post)
  linkedin-autopilot fetch-metrics [--dry]   Read post impressions from LinkedIn's API (needs r_member_postAnalytics; LINKEDIN_ANALYTICS_TOKEN)
  linkedin-autopilot brief [--slots n]   Compact context for the weekly writer (profile, lessons, numbers, recent topics, voice, free slots)
  linkedin-autopilot insights [--inbox]   Write INSIGHTS.md: what works, best days/hours, recommendations (--inbox: import data/inbox/*.xlsx first)
  linkedin-autopilot learn add --kind works|avoid|style|audience|fact --text "…" [--evidence "…"] | learn remove <id>
  linkedin-autopilot setup   The easy way: a local page connects LinkedIn and saves your profile in ~3 minutes
  linkedin-autopilot start                 Where you are and the one next step (no connection needed to start)
  linkedin-autopilot export post.txt [--image img.png] [--document deck.pdf]   Save a post ready to paste into LinkedIn by hand
  linkedin-autopilot profile from-file cv.pdf   Deduce your professional profile from your CV or LinkedIn profile PDF
  linkedin-autopilot voice [refresh]       Voice mode (auto/samples/archive) and what it learns from
  linkedin-autopilot renew                 One-step page to paste a new LinkedIn token (updates the GitHub secret too)
  linkedin-autopilot check [--email]       All-green check: token, queue (dry run), pictures, LinkedIn Jobs reachable, email
  linkedin-autopilot notify [--force] [--dry]   Only-when-needed alerts and the optional weekly email (your SMTP)
  linkedin-autopilot profile-suggest       Headline, About and banner text for your trade (data/PERFIL-SUGERIDO.md, once)
  linkedin-autopilot cloud-secrets --repo owner/name   Store your token (and SMTP keys) as GitHub secrets with gh
  linkedin-autopilot doctor [--fix]        Health check; --fix repairs what it can
  linkedin-autopilot report                Performance report from logged metrics
`;

function parse(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { (out[key] = out[key] === undefined ? next : [].concat(out[key], next)); i++; }
    } else out._.push(a);
  }
  return out;
}

const print = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2));

async function readStdin() {
  if (process.stdin.isTTY) {
    process.stderr.write('Paste the access token and press Enter: ');
    return new Promise((r) => process.stdin.once('data', (d) => { process.stdin.pause(); r(String(d)); }));
  }
  let s = '';
  for await (const c of process.stdin) s += c;
  return s;
}

async function main() {
  const args = parse(process.argv.slice(2));
  const cmd = args._[0];
  switch (cmd) {
    case 'auth': {
      if (args.token) {
        const t = (await readStdin()).trim();
        if (!t) throw new Error('No token received.');
        auth.saveManualToken(t, Number(args.days || 60));
      } else {
        await auth.runOAuth({
          clientId: args['client-id'] || store.envValue('LINKEDIN_CLIENT_ID'),
          clientSecret: args['client-secret'] || store.envValue('LINKEDIN_CLIENT_SECRET'),
          port: Number(args.port || 8765),
          open: !args['no-browser'],
        });
      }
      const me = await li.whoami();
      return print({ connected: true, ...me, token: store.tokenStatus() });
    }
    case 'status': {
      const st = store.tokenStatus();
      let profile = null;
      if (st.ok) { try { profile = await li.whoami(); } catch (e) { st.ok = false; st.message = e.message; } }
      return print({ connection: st, profile, data_dir: store.dataDir(), queued: store.loadQueue().filter((x) => x.status === 'scheduled').length });
    }
    case 'post': {
      const text = args._.slice(1).join(' ') || (args.file && fs.readFileSync(args.file, 'utf8'));
      if (!text) throw new Error('Give the text: linkedin-autopilot post "..." (or --file post.txt)');
      const images = args.image ? [].concat(args.image).map((p) => path.resolve(p)) : undefined;
      return print(await li.createPost({ text, images, document: args.document && path.resolve(args.document), first_comment: args['first-comment'], dry_run: !!args['dry-run'] }));
    }
    case 'check':
      return print(lintPost(args._.slice(1).join(' ')));
    case 'queue':
      return print(store.loadQueue().map((x) => ({ id: x.id, status: x.status, publish_at: x.publish_at, preview: x.text.slice(0, 80), last_error: x.last_error })));
    case 'publish-due': {
      const r = await publishDue();
      print(r);
      if (r.results.some((x) => !x.ok && !x.will_retry)) process.exitCode = 1;
      return;
    }
    case 'cron':
    case 'install-scheduler':
      return print(require('./lib/system').installScheduler());
    case 'uninstall-scheduler':
      return print(require('./lib/system').uninstallScheduler());
    case 'start':
    case 'next':
      return print(require('./lib/onboarding').nextStep());
    case 'export': {
      const t = args._[1] && fs.existsSync(args._[1]) ? fs.readFileSync(args._[1], 'utf8') : args._.slice(1).join(' ');
      return print(require('./lib/onboarding').exportPost({ text: t, images: args.image ? [].concat(args.image) : [], document: args.document, title: args.title }));
    }
    case 'check': {
      const r = await require('./lib/cloud').cloudCheck({ email: !!args.email });
      for (const c of r.checks) console.log(`${c.ok ? '✔' : c.optional ? '·' : '✘'} ${c.check}: ${c.detail}`);
      console.log(r.all_green ? '\nTodo verde / all green' : '\nNot all green: fix the ✘ lines above.');
      if (!r.all_green) process.exitCode = 1;
      return;
    }
    case 'notify':
      return print(await require('./lib/notify').notify({ force: !!args.force, dry: !!args.dry }));
    case 'profile-suggest':
      return print({ ...require('./lib/profession').ensureProfileSuggestion(), suggestion: require('./lib/profession').suggestLinkedInProfile() });
    case 'cloud-secrets':
      return print(require('./lib/cloud').pushSecrets(args.repo || args._[1]));
    case 'voice': {
      const v = require('./lib/voice');
      if (args._[1] === 'refresh') return print(v.refresh());
      return print(v.status());
    }
    case 'renew': {
      const w = require('./lib/wizard');
      const r = await w.startWizard({ open: !args['no-open'], renew: true });
      console.log(`\nRenew LinkedIn access (1 step): ${r.url}\n\nWaiting… (Ctrl+C to stop)`);
      await new Promise((resolve) => { const t = setInterval(() => { if (!w.wizardStatus().running) { clearInterval(t); resolve(); } }, 500); });
      return print({ connected_as: w.wizardStatus().connected_as, token: store.tokenStatus() });
    }
    case 'doctor': {
      if (args.fix) {
        const f = await require('./lib/onboarding').doctorFix();
        for (const x of f.fixed) console.log(`🔧 ${x}`);
        for (const x of f.could_not_fix) console.log(`✘ ${x}`);
        for (const x of f.still_needs_you) console.log(`→ ${x.check}: ${x.what_to_do}`);
        if (!f.healthy) process.exitCode = 1;
        return;
      }
      const r = await require('./lib/system').doctor();
      for (const c of r.checks) console.log(`${c.ok ? '✔' : '✘'} ${c.check}: ${c.detail}`);
      if (!r.healthy) process.exitCode = 1;
      return;
    }
    case 'slots':
      return print(require('./lib/planner').suggestSlots(Number(args._[1] || 4)));
    case 'carousel': {
      const spec = JSON.parse(fs.readFileSync(args._[1], 'utf8'));
      const slides = Array.isArray(spec) ? spec : spec.slides;
      return print(require('./lib/carousel').makeCarousel(slides, { ...(Array.isArray(spec) ? {} : spec), output: args.out, ...(args.theme ? { theme: args.theme } : {}) }));
    }
    case 'import':
      return print(require('./lib/archive').importArchive(args._[1]));
    case 'schedule': {
      const spec = JSON.parse(fs.readFileSync(args._[1], 'utf8'));
      const items = Array.isArray(spec) ? spec : [spec];
      const planner = require('./lib/planner');
      const out = [];
      for (const it of items) {
        if (!it.text || !it.publish_at) throw new Error('Each post needs text and publish_at.');
        const { formatOf, withMediaPaths } = require('./lib/scheduler');
        const lint = lintPost(it.text, { format: formatOf(it) });
        const minScore = Number(args['min-score'] || 0);
        if (lint.score < minScore) throw new Error(`Score ${lint.score} < ${minScore} for "${lint.hook}": ${lint.warnings.join(' | ')}`);
        const dup = it.allow_duplicate ? null : planner.findDuplicate(it.text);
        if (dup) throw new Error(`Near-duplicate (${Math.round(dup.score * 100)}%) of ${dup.where} post ${dup.ref}: rewrite it.`);
        if (it.render) {
          if (!['html', 'ai', 'poster', 'infographic', 'carousel'].includes(it.render.kind)) throw new Error('render.kind must be html, ai, poster, infographic or carousel.');
          if (it.render.kind === 'html' ? !(it.render.file || it.render.html) : !it.render.spec && !it.render.slides) throw new Error(it.render.kind === 'html' ? 'render html needs file (designs/x.html) or html.' : 'render needs a spec (or slides for a carousel).');
          if (it.render.kind === 'poster' && !(it.render.spec.image || it.render.spec.image_prompt)) throw new Error('A poster needs spec.image_prompt.');
        }
        const m = withMediaPaths(it);
        for (const p of [].concat(m.images || [], m.document || [], m.video || [])) if (!fs.existsSync(p)) throw new Error(`Media not found: ${p}`);
        const q = store.addToQueue(it);
        out.push({ id: q.id, publish_at: q.publish_at, score: lint.score, cadence_warning: planner.gapConflict(new Date(q.publish_at), q.id) });
      }
      return print(out);
    }
    case 'token-check': {
      const st = store.tokenStatus();
      const warn = Number(args['warn-days'] || 7);
      if (st.ok && args.verify) {
        try { st.account = (await li.whoami()).name; } catch (e) { st.ok = false; st.message = `LinkedIn rejected the token: ${e.message}`; }
      }
      print(st);
      if (!st.ok || (st.days_left !== undefined && st.days_left <= warn)) process.exitCode = 1;
      return;
    }
    case 'init-cloud':
      return print(require('./lib/cloud').initCloud({ dir: args._[1], dataRepo: args.repo, timezone: args.timezone, withData: !args['no-data'] }));
    case 'design':
    case 'infographic':
    case 'poster': {
      const spec = JSON.parse(fs.readFileSync(args._[1], 'utf8'));
      const out = args.out || args._[1].replace(/\.json$/i, '');
      return print(await require('./lib/imagegen').renderDesign(cmd === 'design' ? 'ai' : cmd, spec, { output: path.resolve(out), baseDir: path.dirname(path.resolve(args._[1])), opts: args.theme ? { theme: args.theme } : {} }));
    }
    case 'render-html': {
      const file = path.resolve(args._[1]);
      return print(require('./lib/htmldesign').renderHtml({ file, style: args.style, output: args.out ? path.resolve(args.out) : file.replace(/\.html?$/i, '.png'), scale: Number(args.scale) || 1 }));
    }
    case 'profile': {
      const prof = require('./lib/profession');
      if (args._[1] === 'from-file') return print(prof.profileFromFile(path.resolve(args._[2])));
      if (args._[1] === 'set') {
        const patch = {};
        for (const k of ['name', 'role', 'sector', 'level', 'city', 'country', 'goal', 'language', 'work-mode', 'topics', 'audience', 'tone', 'style', 'job-keywords']) if (args[k] !== undefined) patch[k.replace('-', '_')] = String(args[k]);
        return print(prof.saveProfile(patch));
      }
      return print(prof.loadProfile());
    }
    case 'jobs':
      return print(require('./lib/jobs').summary());
    case 'jobs-config': {
      const patch = {};
      if (args.cv) patch.cv = args.cv;
      if (args.name) patch.name = args.name;
      if (args['daily-limit']) patch.daily_limit = Number(args['daily-limit']);
      if (args.hours) patch.hours = String(args.hours).split('-');
      if (args.mode) patch.mode = args.mode === 'email_only' ? 'email_only' : 'email_and_list';
      return print(require('./lib/jobs').saveConfig(patch));
    }
    case 'jobs-search': {
      const kw = args.keywords ? String([].concat(args.keywords).join(',')).split(',') : undefined;
      return print(await require('./lib/linkedinjobs').searchJobs({ keywords: kw, location: args.location, workMode: args.mode, days: args.days ? Number(args.days) : undefined, limit: args.limit ? Number(args.limit) : undefined, pages: args.pages ? Number(args.pages) : undefined }));
    }
    case 'jobs-read':
      return print(await require('./lib/linkedinjobs').readOffer(args._[1]));
    case 'jobs-add': {
      const j = require('./lib/jobs');
      const raw = JSON.parse(fs.readFileSync(args._[1], 'utf8'));
      const out = [];
      for (const a of Array.isArray(raw) ? raw : [raw]) { try { out.push({ ok: true, ...j.addApplication(a) }); } catch (e) { out.push({ ok: false, company: a.company, error: e.message }); } }
      print(out.map(({ body, ...x }) => x));
      if (out.some((x) => !x.ok)) process.exitCode = 1;
      return;
    }
    case 'jobs-send':
      return print(await require('./lib/jobs').sendDue({ dry: !!args.dry, force: !!args.force }));
    case 'jobs-done':
      return print(require('./lib/jobs').updateApplication(args._[1], { status: args.status || 'applied' }));
    case 'smtp-test': {
      const m = require('./lib/mailer');
      const cfg = m.smtpConfig();
      if (!cfg) throw new Error('Set SMTP_USER and SMTP_PASSWORD first.');
      return print(await m.sendMail({ to: args.to || cfg.user, subject: 'linkedin-autopilot: prueba de correo', text: 'Si lees esto, el envío de postulaciones funciona.' }, cfg));
    }
    case 'generate-image':
      return print(await require('./lib/imagegen').generateImage({ prompt: args._.slice(1).join(' '), output: args.out, aspect_ratio: args.aspect, use: args.use, text: !!args['allow-text'], model: args.model }));
    case 'render-pending':
      return print(await require('./lib/imagegen').renderPending({ dry: !!args.dry }));
    case 'setup': {
      const w = require('./lib/wizard');
      const r = await w.startWizard({ open: !args['no-open'] });
      console.log(`\nOpen this page to connect LinkedIn (it opened in your browser):\n  ${r.url}\n\nWaiting… (Ctrl+C to stop)`);
      await new Promise((resolve) => { const t = setInterval(() => { if (!w.wizardStatus().running) { clearInterval(t); resolve(); } }, 500); });
      return print({ connected_as: w.wizardStatus().connected_as, finished: w.wizardStatus().finished });
    }
    case 'import-analytics':
      return print(require('./lib/analytics').importAnalytics(args._[1]));
    case 'learn': {
      if (args._[1] === 'add') return print(store.addLesson({ kind: args.kind, text: args.text, evidence: args.evidence, source: args.source || 'weekly writer' }));
      if (args._[1] === 'remove') { store.removeLesson(args._[2]); return print({ removed: args._[2] }); }
      return print(store.loadLessons());
    }
    case 'train':
      return print(require('./lib/training').importTraining(args._[1]));
    case 'lessons':
      return print(store.loadLessons().map((l) => `[${l.kind}] ${l.text}`));
    case 'report':
      return print(performanceReport());
    case 'brief':
      return process.stdout.write(require('./lib/brief').buildBrief({ slots: args.slots ? Number(args.slots) : undefined }) + '\n');
    case 'fetch-metrics':
      return print(await require('./lib/postanalytics').fetchMetrics({ dry: !!args.dry }));
    case 'insights': {
      const ins = require('./lib/insights');
      if (args.inbox) return print(ins.processInbox());
      if (args.print) return process.stdout.write(ins.buildInsights().markdown);
      return print(ins.writeInsights());
    }
    default:
      return print(HELP);
  }
}

main().catch((e) => { console.error(`Error: ${e.message}`); process.exit(1); });
