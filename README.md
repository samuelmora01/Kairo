# LinkedIn Autopilot for Claude Code

**Write, schedule and publish high-reach posts on your personal LinkedIn profile — from Claude Code, with LinkedIn's official API. Free, no third-party scheduler, zero dependencies.**

🇪🇸 [Leer en español](README.es.md)

> Unofficial project. Not affiliated with or endorsed by LinkedIn Corporation.

## What it does

- ✍️ **Writes posts that get read.** A built-in growth playbook (hooks under 140 characters, dwell time, carousels, no links in the body, 0-3 hashtags, a specific closing question) plus a linter that checks every draft before it goes out.
- 🚀 **Publishes to your own profile**: text, images (1-20), PDF carousels, polls and link cards, with an optional **first comment** where links go.
- 🗓️ **Schedules posts.** LinkedIn's API can't schedule member posts, so the plugin keeps a local queue and a cron job publishes it.
- 📈 **Learns from your numbers.** You log the impressions, reactions and comments shown under each post, and `report` tells you which formats, hooks, days, hours and topics work for *you*.
- 🤖 **Autopilot (optional).** A weekly cron runs `claude -p "/linkedin-autopilot:plan-week autopilot"` and the week is written and queued without you.
- 🔒 **Your data stays on your machine** (`~/.linkedin-autopilot/`, token stored with mode 600). No server, no account with anyone but LinkedIn.

## Install

```bash
claude plugin marketplace add GITHUB_USER/linkedin-autopilot
```

```bash
claude plugin install linkedin-autopilot@linkedin-autopilot
```

Requires Node.js 18+.

## Connect LinkedIn (once, ~5 minutes)

In Claude Code run `/linkedin-autopilot:setup` and it walks you through it. In short:

1. Create a free app at <https://www.linkedin.com/developers/apps>. LinkedIn asks you to link a Company Page; any page you admin works.
2. In **Products**, add **Share on LinkedIn** and **Sign In with LinkedIn using OpenID Connect**. Both are approved instantly.
3. In **Auth**, add the redirect URL `http://localhost:8765/callback`.
4. Run `/plugin configure linkedin-autopilot@linkedin-autopilot` and paste the Client ID and Client Secret. The secret goes to Claude Code's credential store, never into the chat. Then ask Claude to connect LinkedIn, or run `linkedin-autopilot auth` in a terminal.

The token lasts **60 days**. LinkedIn gives self-serve apps no refresh tokens, so you log in again every two months (1 minute). The plugin warns you 7 days before.

## Use

| Command | What it does |
|---|---|
| `/linkedin-autopilot:post <idea>` | Writes one post (2 hook options), checks it, publishes it or queues it after you approve |
| `/linkedin-autopilot:plan-week [n] [autopilot]` | Writes and schedules a week of posts from your pillars and past results |
| `/linkedin-autopilot:report` | Logs your numbers and tells you what to change |
| `/linkedin-autopilot:setup` | Connect, renew the token, define your content profile |

You can also just talk: *"write a post about what I learned leading my first team and schedule it for Tuesday at 8:30"*.

### Automatic publishing

```bash
linkedin-autopilot cron
```

Add the printed line with `crontab -e`. It runs `publish-due` every 10 minutes, and your computer must be on at publish time. Run it again after updating the plugin, because the path includes the version.

### CLI

```text
linkedin-autopilot status | auth | post "text" [--image f.png] [--document deck.pdf] [--first-comment "..."] [--dry-run]
                   check "text" | queue | publish-due | cron | report
```

## MCP tools

`linkedin_connect`, `linkedin_status`, `linkedin_check_post`, `linkedin_publish_post`, `linkedin_schedule_post`, `linkedin_queue`, `linkedin_queue_update`, `linkedin_publish_due`, `linkedin_comment`, `linkedin_delete_post`, `linkedin_log_metrics`, `linkedin_history`, `linkedin_performance_report`.

## How it works

- **Posts API** (`POST /rest/posts`), **Images API** and **Documents API** with `X-Restli-Protocol-Version: 2.0.0`.
- **Self-healing API version.** The required `LinkedIn-Version: YYYYMM` header is picked automatically: the plugin starts at last month and steps back if LinkedIn rejects it, then caches the result. Force one with `LINKEDIN_API_VERSION`.
- **Little-text escaping.** LinkedIn's `commentary` field treats `( ) [ ] { } < > @ # * _ ~ | \` as markup. If they aren't escaped, posts get cut off. The plugin escapes everything except real `#hashtags` and `@[Name](urn:li:person:…)` mentions.
- **Identity** from the OpenID `userinfo` endpoint (`sub` → `urn:li:person:…`).

### Known limits (from LinkedIn, not the plugin)

- Personal-profile analytics aren't available to self-serve apps, so you type the numbers in (`report` guides you, it takes about a minute).
- The API has no native scheduling, which is why the local queue and cron exist.
- Native video upload isn't implemented yet. PRs welcome.

## Development

```bash
cd plugins/linkedin-autopilot && npm test
```

```bash
claude plugin validate ./plugins/linkedin-autopilot
```

```bash
claude --plugin-dir ./plugins/linkedin-autopilot
```

The tests run the full flow against a fake LinkedIn API: version fallback, escaping, images, carousels, polls, first comment, queue and MCP handshake.

## License

MIT © AUTHOR_NAME
