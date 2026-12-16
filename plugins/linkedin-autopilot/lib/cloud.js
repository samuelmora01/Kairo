'use strict';

// Builds a private "data repository" that runs the autopilot in the cloud:
// GitHub Actions publishes the queue (no computer needed) and a weekly
// scheduled Claude task writes the next posts into it.

const fs = require('fs');
const path = require('path');
const store = require('./store');

const SHAREABLE = ['lessons.json', 'history.json', 'analytics.json', 'experiment.json', 'queue.json', 'profile.md', 'voice-samples.md', 'settings.json', 'api-version.json'];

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

function initCloud({ dir, dataRepo = '<owner>/<private-repo>', pluginRepo = 'samuelmora01/linkedin-autopilot', withData = true, timezone } = {}) {
  if (!dir) throw new Error('Give the folder of your (empty) private repository clone.');
  const root = path.resolve(dir);
  const data = path.join(root, 'data');
  fs.mkdirSync(path.join(root, '.github', 'workflows'), { recursive: true });
  fs.mkdirSync(path.join(data, 'media'), { recursive: true });
  fs.mkdirSync(path.join(data, 'inbox', 'done'), { recursive: true });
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

  put('.github/workflows/linkedin-autopilot.yml', tpl('workflow.yml'));
  put('WEEKLY_WRITER.md', tpl('weekly-writer.md').replaceAll('__DATA_REPO__', dataRepo).replaceAll('__PLUGIN_REPO__', pluginRepo));
  put('JOB_HUNTER.md', tpl('job-hunter.md').replaceAll('__DATA_REPO__', dataRepo).replaceAll('__PLUGIN_REPO__', pluginRepo));
  put('.gitignore', 'credentials.json\ndata/credentials.json\n*.tmp\nnode_modules/\n', false);
  put('data/media/.gitkeep', '', false);
  put('data/inbox/done/.gitkeep', '', false);
  put('data/brand/README.md', 'Put here 1-3 of your best past designs as style-1.png, style-2.png… (examples of the quality you want, not templates)\nand, if you use one, your mascot as mascot.png. The AI designs use them as references.\n', false);
  put('data/experiment.json', JSON.stringify(FORMAT_EXPERIMENT, null, 2) + '\n', false);
  put('README.md', readme(dataRepo, pluginRepo), false);

  const copied = [];
  if (withData) {
    for (const f of SHAREABLE) {
      const src = store.file(f);
      if (fs.existsSync(src) && path.resolve(src) !== path.join(data, f)) { fs.copyFileSync(src, path.join(data, f)); copied.push(f); }
    }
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

function steps(dataRepo) {
  return [
    `Commit and push this folder to the PRIVATE repository ${dataRepo}.`,
    'GitHub → the repository → Settings → Secrets and variables → Actions → New repository secret: LINKEDIN_ACCESS_TOKEN = your token.',
    'Same page, Variables tab: LINKEDIN_TOKEN_EXPIRES_AT = the expiry date (e.g. 2027-02-13) so the workflow warns you 7 days before.',
    'Pictures need nothing: Claude designs each infographic in HTML and Chrome draws it (free). Optional AI art: the secrets CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN (free Workers AI) or GEMINI_API_KEY.',
    'Actions tab → "LinkedIn autopilot" → Run workflow once to check it is green.',
    'Create a weekly scheduled Claude task (claude.ai/code → Scheduled, or /schedule) whose prompt is: "Follow WEEKLY_WRITER.md in ' + dataRepo + '".',
  ];
}

function readme(dataRepo, pluginRepo) {
  return `# LinkedIn autopilot — private data

**Keep this repository private.** It holds the queue, history and lessons of
[linkedin-autopilot](https://github.com/${pluginRepo}).

- \`.github/workflows/linkedin-autopilot.yml\` generates the AI pictures of new posts (Gemini), publishes due posts every 20 min and posts the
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
\`/linkedin-autopilot:linkedin estadísticas automáticas\` for the steps; the token goes in the
\`LINKEDIN_ANALYTICS_TOKEN\` secret.

## Format experiment
\`data/experiment.json\` runs carousel vs single image: the writer alternates both (tags
\`formato-carrusel\` / \`formato-imagen\`) and, with enough posts, records the winner as a lesson.
Set \`"status": "done"\` to stop it.
`;
}

module.exports = { initCloud, FORMAT_EXPERIMENT };
