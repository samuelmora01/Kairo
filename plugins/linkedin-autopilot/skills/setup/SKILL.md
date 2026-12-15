---
name: setup
description: Guide the user step by step to connect their personal LinkedIn profile (create the free LinkedIn developer app, configure the plugin, log in) and create their content profile. Use when the user wants to connect LinkedIn, renew an expired token, or start using LinkedIn Autopilot.
---

# Connect LinkedIn

Speak in the user's language. Go one step at a time and wait for confirmation. **Never ask the user to paste the Client Secret or an access token in the chat** — secrets go through `/plugin configure` or the user's own terminal.

First call `linkedin_status`. If it is already connected with >7 days left, skip to step 5.

## 1. Create the LinkedIn app (free, ~5 min)
1. Open https://www.linkedin.com/developers/apps → **Create app**.
2. App name: anything (e.g. "My LinkedIn Autopilot"). **LinkedIn Page**: LinkedIn requires linking a Company Page; any page the user administers works. If they have none, they can create a simple one at https://www.linkedin.com/company/setup/new/ (it is only used for the app, posts go to the personal profile). Upload any logo, accept terms, **Create app**.
3. If asked, verify the app with the Page (Settings → Verify).

## 2. Add the products
Tab **Products** → request access to:
- **Share on LinkedIn** (gives `w_member_social`, needed to post)
- **Sign In with LinkedIn using OpenID Connect** (gives `openid profile email`, needed to know who is posting)
Both are approved instantly for self-serve apps.

## 3. Redirect URL and keys
Tab **Auth** → *OAuth 2.0 settings* → **Authorized redirect URLs** → add exactly `http://localhost:8765/callback` and save. Keep this tab open: it shows the **Client ID** and **Client Secret**.

## 4. Log in
Option A (inside Claude Code, recommended): the user runs `/plugin configure linkedin-autopilot@linkedin-autopilot` — in the **VS Code extension**: type `/plugins`, find linkedin-autopilot and click its **Configure options** gear (or More actions → Configure options) — pastes Client ID and Client Secret there, then runs `/reload-plugins` (or reopens the chat). Then call `linkedin_connect`, show the URL, wait for them to approve in the browser, and call `linkedin_status` to confirm.

Option B (terminal; the VS Code extension does not put a `linkedin-autopilot`/`claude` command in the terminal, so use `node <plugin folder>/cli.js` there): the user runs in their own terminal
```
linkedin-autopilot auth --client-id THEIR_ID --client-secret THEIR_SECRET
```
(or `node <plugin>/cli.js auth ...` if `bin/` is not on their PATH outside Claude Code).

Option C (no redirect URL): LinkedIn's **OAuth Token Generator** (https://www.linkedin.com/developers/tools/oauth/token-generator) with scopes `openid profile email w_member_social`, then in their terminal `linkedin-autopilot auth --token` and paste it there.

The token lasts **60 days**. LinkedIn does not give self-serve apps refresh tokens, so they will repeat step 4 (1 minute) every two months; `linkedin_status` and `publish-due` warn 7 days before.

## 5. Content profile
Ask (one message, short list) and save the answers to `~/.linkedin-autopilot/profile.md` with the Write tool:
- Who they are / role / what they know a lot about
- Audience: who should read them
- Goal (clients, job, personal brand, selling X)
- 2-3 content pillars
- Language and tone; words or styles to avoid
- Posts per week and preferred times + timezone
- Approval mode: **review** (default — Claude shows each post and publishes only after "OK") or **autopilot** (Claude schedules without asking)
- 2-3 of their past posts they liked (optional, to copy their voice)

Also ask their timezone and save it with `linkedin_settings` (e.g. `Europe/Madrid`, `America/Bogota`).

## 6. Their voice (optional, big quality boost)
If they have posted before: LinkedIn → Settings → Data privacy → **Get a copy of your data** → tick **Posts** → request. LinkedIn emails a zip (minutes to a day). They unzip it and give you the folder path → `linkedin_import_archive`. This creates `voice-samples.md` and lets the duplicate check know their old posts.

## 7. Automatic publishing
With their OK, call `linkedin_install_scheduler` (cron on macOS/Linux, Task Scheduler on Windows, every 10 min; survives plugin updates). The computer must be on (asleep is fine on most systems once it wakes) — if it was off, late posts are moved to the next good slot instead of going out at odd hours.

Finish with `linkedin_doctor` (everything ✔) and offer `/linkedin-autopilot:plan-week`.
