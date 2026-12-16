---
name: linkedin
description: The one command for LinkedIn. First time it connects LinkedIn, learns the user's style and turns on the autopilot (posts written, designed and published on their own). After that it writes a post about an idea, plans the week, shows what is working or learns from new results. Use for anything about the user's LinkedIn posts.
argument-hint: "[an idea for a post | semana | reporte | an analytics .xlsx | nothing]"
---

# LinkedIn autopilot — one command

Work in the user's language. Keep questions to the minimum: decide sensible defaults yourself and say what you chose. Call `linkedin_status` first, then follow the first case that applies.

## A. Not connected yet (or the token expired / expires in ≤ 7 days)
Run the internal skill `linkedin-autopilot:setup` (the `linkedin_setup` page: LinkedIn app + token + a short profile form). Then, without waiting to be asked:
1. **Learn from their account (optional, 2 min of their time):** if they have posted before, ask for LinkedIn's two exports — they are what lets the analysis work from day one:
   - **Analytics** (impressions per post): profile → Analytics → Content → past 365 days → Export → `.xlsx` → `linkedin_import_analytics`.
   - **Their posts with text and time** (topics and best hour): Settings → Data privacy → Get a copy of your data → Posts → the unzipped folder → `linkedin_import_archive`. LinkedIn emails it within minutes to a day; don't wait for it, carry on and import it when it arrives.
   The two are joined by publication day automatically. Then show the 3 top lines of `linkedin_insights` ("what to do now") and follow `linkedin-autopilot:train` for the lessons. Pasted posts or a chat where they planned posts also work. If they have never posted, skip it: INSIGHTS.md fills itself as the autopilot publishes.
2. **Turn on the autopilot:** follow `linkedin-autopilot:cloud` (private GitHub repo + Actions + the weekly writer scheduled task). This is what makes it run with the computer off. If they say no or have no GitHub, explain the local alternative (`linkedin-autopilot install-scheduler`) and move on.
3. **First post:** offer to write and schedule the first one right away (case B).
End with a 3-line summary: connected as…, when posts go out, what they still do by hand (reply to comments; renew the token every 60 days — the plugin warns).

## B. Connected, and the argument is an idea, a topic or a draft
Follow `linkedin-autopilot:post`: one post with its HTML infographic, scored ≥ 85, shown to the user; publish or schedule it as profile.md says (review → ask; autopilot → schedule at the next good slot).

## C. Connected, and the argument is "semana" / "week" / "plan", or empty
- If the cloud autopilot is not set up (no data repo in profile/settings), offer to turn it on (`linkedin-autopilot:cloud`) — that is the "everything automatic" mode.
- Otherwise follow `linkedin-autopilot:plan-week` for the coming week (skip what is already queued).
- Empty argument: start with a 5-line status (connected as, next posts and their dates, last post's numbers if known, alerts) plus the top 3 lines of "Qué hacer ahora" / "What to do now" from `linkedin_insights`, before planning.

## D. "reporte" / "report" / "cómo voy", or an analytics .xlsx
An .xlsx → `linkedin_import_analytics` (in cloud mode it is enough to drop it in the private repo's `data/inbox/`: GitHub imports it and rewrites `data/INSIGHTS.md` by itself).
Then call `linkedin_insights` and show the user, briefly and in their words: what works, what does not, best days and hours (or that the hour test is still running), and "what to do now". Update the lessons with what the numbers prove (`linkedin-autopilot:train` rules: never invent evidence) and, if the evidence is solid (≥3 posts per group), the settings' day/slot order. If the last import is over a month old, remind them to export a new Excel (profile → Analytics → Content → Export) — it is the only manual step, LinkedIn does not give personal analytics to apps.

Always obey `linkedin_lessons` and the playbook `linkedin-autopilot:linkedin-growth`. The user does not comment on their own posts unless the setting `self_comments` is on.
