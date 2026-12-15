#!/usr/bin/env node
'use strict';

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
  linkedin-autopilot publish-due           Publish queued posts that are due (run from cron)
  linkedin-autopilot cron                  Print the crontab line to automate publish-due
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
      const st = store.tokenStatus();
      if (st.days_left !== undefined && st.days_left <= 7) console.error(`WARNING: ${st.message}`);
      return;
    }
    case 'cron': {
      const node = process.execPath;
      const self = path.resolve(__filename);
      const log = path.join(store.dataDir(), 'cron.log');
      return print(`# Add with: crontab -e   (checks the queue every 10 minutes)\n*/10 * * * * "${node}" "${self}" publish-due >> "${log}" 2>&1`);
    }
    case 'report':
      return print(performanceReport());
    default:
      return print(HELP);
  }
}

main().catch((e) => { console.error(`Error: ${e.message}`); process.exit(1); });
