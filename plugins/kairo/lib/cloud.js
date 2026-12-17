'use strict';

// Builds a private "data repository" that runs the autopilot in the cloud:
// GitHub Actions publishes the queue (no computer needed) and a weekly
// scheduled Claude task writes the next posts into it.

const fs = require('fs');
const path = require('path');
const store = require('./store');

const SHAREABLE = ['PERFIL-SUGERIDO.md', 'voice.json', 'lessons.json', 'history.json', 'analytics.json', 'experiment.json', 'queue.json', 'profile.md', 'voice-samples.md', 'settings.json', 'api-version.json'];

// Carousel vs single infographic image: the weekly writer alternates them until each has min_posts_each.
const FORMAT_EXPERIMENT = {
  name: 'carousel-vs-image',
  status: 'running',
  question: 'For cheat-sheets, does a PDF carousel or a single infographic image get more impressions?',
  variants: { 'formato-carrusel': 'document (PDF carousel)', 'formato-imagen': 'image (one-page infographic)' },
  metric: 'median impressions, posts older than 7 days',
  min_posts_each: 4,
  winner: null,
};

function initCloud({ dir, dataRepo = '<owner>/<private-repo>', pluginRepo = 'samuelmora01/kairo', withData = true, timezone } = {}) {
  if (!dir) throw new Error('Give the folder of your (empty) private repository clone.');
  const root = path.resolve(dir);
  const data = path.join(root, 'data');
  fs.mkdirSync(path.join(root, '.github', 'workflows'), { recursive: true });
  fs.mkdirSync(path.join(data, 'media'), { recursive: true });
  fs.mkdirSync(path.join(data, 'inbox', 'done'), { recursive: true });
  fs.mkdirSync(path.join(data, 'inbox', 'ideas', 'done'), { recursive: true });
  fs.mkdirSync(path.join(data, 'brand'), { recursive: true });
  fs.mkdirSync(path.join(data, 'designs'), { recursive: true });
  const tpl = (f) => fs.readFileSync(path.join(__dirname, '..', 'cloud', f), 'utf8');
  const written = [];
  const put = (rel, content, overwrite = true) => {
    const p = path.join(root, rel);
    if (!overwrite && fs.existsSync(p)) return;
    fs.writeFileSync(p, content);
    written.push(rel);
  };

  put('.github/workflows/kairo.yml', tpl('workflow.yml'));
  // Before the rename to Kairo the workflow was linkedin-autopilot.yml: remove it, or both would run.
  const old = path.join(root, '.github', 'workflows', 'linkedin-autopilot.yml');
  if (fs.existsSync(old)) { fs.rmSync(old); written.push('removed .github/workflows/linkedin-autopilot.yml (replaced by kairo.yml)'); }
  put('WEEKLY_WRITER.md', tpl('weekly-writer.md').replaceAll('__DATA_REPO__', dataRepo).replaceAll('__PLUGIN_REPO__', pluginRepo));
  put('JOB_HUNTER.md', tpl('job-hunter.md').replaceAll('__DATA_REPO__', dataRepo).replaceAll('__PLUGIN_REPO__', pluginRepo));
  put('.gitignore', 'credentials.json\ndata/credentials.json\n*.tmp\nnode_modules/\n', false);
  put('data/media/.gitkeep', '', false);
  put('data/inbox/done/.gitkeep', '', false);
  put('data/inbox/ideas/README.md', 'Optional. Drop here a photo of your work or a note with an idea (.txt/.md) whenever you want:\nthe weekly writer uses them in the next posts and moves them to done/. Nobody will ask you for them.\n', false);
  put('data/inbox/ideas/done/.gitkeep', '', false);
  put('data/brand/README.md', 'Put here 1-3 of your best past designs as style-1.png, style-2.png… (examples of the quality you want, not templates)\nand, if you use one, your mascot as mascot.png. The AI designs use them as references.\n', false);
  put('data/experiment.json', JSON.stringify(FORMAT_EXPERIMENT, null, 2) + '\n', false);
  put('README.md', readme(dataRepo, pluginRepo), false);

  try { require('./profession').ensureProfileSuggestion(); } catch { /* no profile yet */ }
  const copied = [];
  if (withData) {
    for (const f of SHAREABLE) {
      const src = store.file(f);
      if (fs.existsSync(src) && path.resolve(src) !== path.join(data, f)) { fs.copyFileSync(src, path.join(data, f)); copied.push(f); }
    }
  }
  // Remember the repository locally: the renewal page updates its secret, start/doctor know the cloud is on.
  try { if (dataRepo && !dataRepo.includes('<')) require('./planner').saveSettings({ cloud_repo: dataRepo }); } catch { /* read-only data dir */ }
  // Cloud mode publishes on its own by default; a mode the user already chose is kept.
  const prof = path.join(data, 'profile.md');
  if (fs.existsSync(prof) && !/^\s*-\s*(approval|aprobaci[oó]n)\s*:/im.test(fs.readFileSync(prof, 'utf8'))) {
    fs.appendFileSync(prof, '- approval: autopilot\n');
    written.push('data/profile.md (approval: autopilot — change it to review or veto if you prefer)');
  }
  const settingsFile = path.join(data, 'settings.json');
  if (timezone || !fs.existsSync(settingsFile)) {
    const s = fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')) : {};
    s.timezone = timezone || s.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    fs.writeFileSync(settingsFile, JSON.stringify(s, null, 2) + '\n');
    written.push('data/settings.json');
  }
  return { repo_folder: root, written, copied_from_local_data: copied, never_copied: 'credentials.json (the token goes in a GitHub secret)', next_steps: steps(dataRepo) };
}

// ---- one-command cloud: secrets through the GitHub CLI and an "all green" check ----------
function gh(args, input) {
  const { execFileSync } = require('child_process');
  return execFileSync('gh', args, { encoding: 'utf8', input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
}

/**
 * Store the local LinkedIn token (and SMTP / image keys when present in the environment) as
 * secrets of the private repo with `gh secret set` — the values never appear in the chat.
 */
function pushSecrets(repo, { env = process.env } = {}) {
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Give the private repository as owner/name.');
  try { gh(['--version']); } catch { throw new Error('The GitHub CLI (gh) is not installed or not logged in: install it from https://cli.github.com and run `gh auth login`, or add the secrets by hand (Settings → Secrets and variables → Actions).'); }
  const done = [];
  const skipped = [];
  const creds = store.loadCredentials();
  if (creds && creds.access_token && store.tokenStatus(creds).ok) {
    gh(['secret', 'set', 'LINKEDIN_ACCESS_TOKEN', '--repo', repo], creds.access_token);
    done.push('secret LINKEDIN_ACCESS_TOKEN');
    if (creds.expires_at) { gh(['variable', 'set', 'LINKEDIN_TOKEN_EXPIRES_AT', '--repo', repo, '--body', String(creds.expires_at).slice(0, 10)]); done.push('variable LINKEDIN_TOKEN_EXPIRES_AT'); }
  } else skipped.push('LINKEDIN_ACCESS_TOKEN (not connected yet: posts stay in the queue until you connect)');
  for (const k of ['SMTP_USER', 'SMTP_PASSWORD', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'GEMINI_API_KEY']) {
    const v = store.envValue(k);
    if (v) { gh(['secret', 'set', k, '--repo', repo], v); done.push(`secret ${k}`); }
  }
  try { require('./planner').saveSettings({ cloud_repo: repo }); } catch { /* ignore */ }
  return { repo, done, skipped };
}

/**
 * The "all green" check after setting up (locally or in GitHub Actions): token valid, the queue
 * can be published (dry run), pictures can be drawn, LinkedIn Jobs is reachable from this network,
 * and the email, if configured (sends a real test only with email: true).
 */
async function cloudCheck({ email = false } = {}) {
  const checks = [];
  const add = (check, ok, detail, optional = false) => checks.push({ check, ok, detail, ...(optional ? { optional: true } : {}) });
  const tok = store.tokenStatus();
  if (tok.ok) {
    try { add('LinkedIn token', true, `${(await require('./linkedin').whoami()).name} — ${tok.message}`); }
    catch (e) { add('LinkedIn token', false, `LinkedIn rejected it: ${e.message}. Renew it: kairo renew`); }
  } else add('LinkedIn token', false, tok.message, !store.loadCredentials());
  const q = store.loadQueue().filter((x) => x.status === 'scheduled');
  const missing = q.flatMap((x) => [].concat(x.images || [], x.document || []).filter((m) => !fs.existsSync(path.isAbsolute(m) ? m : path.join(store.dataDir(), m))).map((m) => `${x.id}: ${m}`));
  const toRender = q.filter((x) => x.render && !x.render.done).length;
  add('Queue ready to publish (dry run)', missing.length === 0, missing.length ? `missing media: ${missing.join(', ')}` : `${q.length} scheduled, ${toRender} picture(s) to draw before their time, nothing published by this check`);
  const chrome = require('./htmldesign').findChrome();
  add('Pictures (Chrome)', !!chrome || toRender === 0, chrome ? path.basename(chrome) : 'no Chrome here: designs are drawn in GitHub Actions (ubuntu has Chrome)', true);
  try {
    const lj = require('./linkedinjobs');
    const kw = require('./profession').loadProfile().derived.jobs.keywords[0] || 'empleo';
    const res = await fetch(lj.searchUrl({ keywords: kw, days: 7 }), { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20000) });
    add('LinkedIn Jobs reachable (www.linkedin.com)', res.ok || res.status === 429, res.ok ? 'ok' : `answered ${res.status}${res.status === 429 ? ' (rate limit: reachable, try later)' : ''}`);
  } catch (e) {
    add('LinkedIn Jobs reachable (www.linkedin.com)', false, `blocked or offline (${e.cause ? e.cause.code || e.cause.message : e.message}). In a Claude cloud environment allow www.linkedin.com in its network settings.`);
  }
  const smtp = require('./mailer').smtpConfig();
  if (!smtp) add('Email for job applications', true, 'not configured (only needed when an offer publishes an email)', true);
  else if (email) {
    try { await require('./mailer').sendMail({ to: smtp.user, subject: 'Kairo: prueba de correo', text: 'Si lees esto, el envío de postulaciones funciona.' }, smtp); add('Email for job applications', true, `test email sent to ${smtp.user}`); }
    catch (e) { add('Email for job applications', false, e.message); }
  } else add('Email for job applications', true, `configured (${smtp.user}); run with --email to send a test`);
  const required = checks.filter((c) => !c.optional);
  return { all_green: required.every((c) => c.ok), checks };
}

function steps(dataRepo) {
  return [
    `Commit and push this folder to the PRIVATE repository ${dataRepo}.`,
    `Secrets without the chat: \`kairo cloud-secrets --repo ${dataRepo}\` (GitHub CLI). By hand: GitHub → the repository → Settings → Secrets and variables → Actions → secret LINKEDIN_ACCESS_TOKEN = your token, and the variable LINKEDIN_TOKEN_EXPIRES_AT = its expiry date (e.g. 2027-02-13).`,
    'Pictures need nothing: Claude designs each one in HTML and Chrome draws it (free). AI art and email (SMTP) are optional and only asked when needed.',
    `Actions → "Kairo" → Run workflow with "All-green check" ticked (or \`gh workflow run kairo.yml -R ${dataRepo} -f check=true\`): it must be green.`,
    `Weekly scheduled Claude task with the private repo attached: "Follow WEEKLY_WRITER.md in ${dataRepo}" (and, to look for a job, "Follow JOB_HUNTER.md in ${dataRepo}"). Its network must allow www.linkedin.com.`,
  ];
}

function readme(dataRepo, pluginRepo) {
  return `# LinkedIn autopilot — private data

**Keep this repository private.** It holds the queue, history and lessons of
[Kairo](https://github.com/${pluginRepo}).

- \`.github/workflows/kairo.yml\` generates the AI pictures of new posts (Gemini), publishes due posts every 20 min and posts the
  follow-up comments. It always uses the latest version of the plugin.
- \`WEEKLY_WRITER.md\` is what the weekly Claude task follows to write the next posts.
- \`data/\` is the plugin's data folder: \`queue.json\` (edit or delete posts before they go out),
  \`lessons.json\`, \`history.json\`, \`profile.md\`, \`media/\`.

## Setup
${steps(dataRepo).map((s, i) => `${i + 1}. ${s}`).join('\n')}

## Every ~55 days
LinkedIn tokens last 60 days. When the workflow fails with the token warning, create a new token
and update the \`LINKEDIN_ACCESS_TOKEN\` secret and the \`LINKEDIN_TOKEN_EXPIRES_AT\` variable.

## Every month (improves the learning)
LinkedIn → your profile → Analytics → Content → last 365 days → Export, and upload the \`.xlsx\` to
\`data/inbox/\` (GitHub → Add file → Upload files). GitHub imports it within minutes and rewrites
\`data/INSIGHTS.md\`: what works, what does not, best days and hours, what to do now. The weekly
writer follows it and tells you what it learned.

## Optional: statistics with no Excel at all
With LinkedIn's \`r_member_postAnalytics\` permission (Community Management API, free, LinkedIn
reviews the request) GitHub reads the numbers of every post daily. Ask Claude
\`/kairo:linkedin estadísticas automáticas\` for the steps; the token goes in the
\`LINKEDIN_ANALYTICS_TOKEN\` secret.

## Format experiment
\`data/experiment.json\` runs carousel vs single image: the writer alternates both (tags
\`formato-carrusel\` / \`formato-imagen\`) and, with enough posts, records the winner as a lesson.
Set \`"status": "done"\` to stop it.
`;
}

module.exports = { initCloud, pushSecrets, cloudCheck, FORMAT_EXPERIMENT };
