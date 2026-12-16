---
name: linkedin
description: The one command for LinkedIn. First time it connects LinkedIn, learns the user's style and turns on the autopilot (posts written, designed and published on their own). After that it writes a post about an idea, plans the week, shows what is working or learns from new results. Use for anything about the user's LinkedIn posts.
argument-hint: "[an idea for a post | semana | reporte | estadísticas automáticas | an analytics .xlsx | nothing]"
---

# LinkedIn autopilot — one command

Work in the user's language. Keep questions to the minimum: decide sensible defaults yourself and say what you chose. Call `linkedin_status` first, then follow the first case that applies.

## A. New user, or the token expired / expires in ≤ 7 days
Follow `linkedin-autopilot:start` (one step at a time: profile → first post, which works WITHOUT connecting LinkedIn — the post is exported to paste by hand → connecting only for automatic publishing; expired token → the one-step renewal page). Then, when they are connected, without waiting to be asked:
1. **Learn from their account (optional, 2 min of their time):** if they have posted before, ask for LinkedIn's two exports — they are what lets the analysis work from day one:
   - **Analytics** (impressions per post): profile → Analytics → Content → past 365 days → Export → `.xlsx` → `linkedin_import_analytics`.
   - **Their posts with text and time** (topics and best hour): Settings → Data privacy → Get a copy of your data → Posts → the unzipped folder → `linkedin_import_archive`. LinkedIn emails it within minutes to a day; don't wait for it, carry on and import it when it arrives.
   The two are joined by publication day automatically. Then show the 3 top lines of `linkedin_insights` ("what to do now") and follow `linkedin-autopilot:train` for the lessons. Pasted posts or a chat where they planned posts also work. If they have never posted, skip it: INSIGHTS.md fills itself as the autopilot publishes.
2. **Turn on the autopilot:** follow `linkedin-autopilot:cloud` (private GitHub repo + Actions + the weekly writer scheduled task). This is what makes it run with the computer off. If they say no or have no GitHub, explain the local alternative (`linkedin-autopilot install-scheduler`) and move on.
3. **First post:** offer to write and schedule the first one right away (case B).
End with a 3-line summary: connected as…, when posts go out, what they still do by hand (reply to comments; renew the token every 60 days — the plugin warns).

## B. The argument is an idea, a topic or a draft (connected or not)
Follow `linkedin-autopilot:post` (not connected → the approved post is exported with `export_only` to paste by hand): one post with its HTML infographic, scored ≥ 85, shown to the user; publish or schedule it as profile.md says (review → ask; autopilot → schedule at the next good slot).

## C. Connected, and the argument is "semana" / "week" / "plan", or empty
- If the cloud autopilot is not set up (no data repo in profile/settings), offer to turn it on (`linkedin-autopilot:cloud`) — that is the "everything automatic" mode.
- Otherwise follow `linkedin-autopilot:plan-week` for the coming week (skip what is already queued).
- Empty argument: start with a 5-line status (connected as, next posts and their dates, last post's numbers if known, alerts) plus the top 3 lines of "Qué hacer ahora" / "What to do now" from `linkedin_insights`, before planning.

## D. "reporte" / "report" / "cómo voy", or an analytics .xlsx
An .xlsx → `linkedin_import_analytics` (in cloud mode it is enough to drop it in the private repo's `data/inbox/`: GitHub imports it and rewrites `data/INSIGHTS.md` by itself).
Then call `linkedin_insights` (if statistics come from the API, `linkedin_fetch_metrics` first) and show the user, briefly and in their words: what works, what does not, best days and hours (or that the hour test is still running), and "what to do now". Update the lessons with what the numbers prove (`linkedin-autopilot:train` rules: never invent evidence) and, if the evidence is solid (≥3 posts per group), the settings' day/slot order. If the last import is over a month old, remind them to export a new Excel (profile → Analytics → Content → Export) — it is the only manual step, LinkedIn does not give personal analytics to apps.

## E. "estadísticas automáticas" / "permisos" / "sin Excel", or the user wants it to do everything by itself
The plugin already uses every permission LinkedIn gives free apps without review (publish, comment, delete). The one that removes the last manual step — reading post statistics — is `r_member_postAnalytics` (Community Management API, free, LinkedIn reviews the request). Check `linkedin_fetch_metrics` (dry): if it is enabled, say so and stop. Otherwise guide the user, one step at a time, waiting for each "listo":
1. developer.linkedin.com → My apps → **Create app** (a new one: LinkedIn wants the Community Management API alone in its app). It asks for a LinkedIn Page: their own page, or create a free one (e.g. their name as a personal brand); verify the app from that page (Settings tab → Verify).
2. **Products** → Community Management API → Request access → fill the form honestly: use case "analytics of my own posts for my personal posting tool", their name, their website or GitHub. Development tier is enough (100 calls/day per member; the plugin uses ≤ 80).
3. When LinkedIn approves it (it emails them; it can take days, and LinkedIn may refuse), **Auth → OAuth 2.0 tools → Create token** with `r_member_postAnalytics` (and `w_member_social` if they want to post with this app too) → copy it.
4. Cloud mode: private repo → Settings → Secrets and variables → Actions → New secret `LINKEDIN_ANALYTICS_TOKEN`. Local mode: `LINKEDIN_ANALYTICS_TOKEN` in the environment. Never ask for the token in the chat.
From then on GitHub reads the numbers of every post daily and INSIGHTS.md updates itself; the Excel is no longer needed. Without the permission everything keeps working with the monthly Excel. Never log in as the user, use their password or scrape LinkedIn: it breaks LinkedIn's terms and puts their account at risk.

 and the playbook `linkedin-autopilot:linkedin-growth`. The user does not comment on their own posts unless the setting `self_comments` is on.
