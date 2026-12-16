---
name: cloud
user-invocable: false
description: Set up the 24/7 cloud autopilot — a private GitHub repository where GitHub Actions publishes the queue every 20 minutes (no computer needed) and a weekly scheduled Claude task writes the next posts from the user's lessons. Use for "make it run by itself", "without my computer", "autopilot in the cloud", or when the user's computer can't stay on.
---

# Cloud autopilot

How it works: the user's **private** repo holds `data/` (queue, lessons, history, profile, media). GitHub Actions (free) runs the plugin's `publish-due` every 20 min with the token stored as a repository **secret**. A weekly scheduled Claude task follows `WEEKLY_WRITER.md`: reads the lessons and results, writes the week (carousels included) and queues it.

1. Ask which approval mode they want and write it in `profile.md`: **autopilot** (publishes without asking), **veto** (the weekly task writes `data/PLAN.md` and the posts go out unless the user deletes them from `data/queue.json`), or **review**.
2. The user creates an empty **private** repository (never public: it holds their history). Clone it.
3. `linkedin_init_cloud` with the clone's path and `owner/name` (and their timezone). It writes the workflow, `WEEKLY_WRITER.md`, a README, and copies lessons/history/profile/voice (never the token). Commit and push it as the user.
4. Tell the user, step by step, to add in GitHub → repo → Settings → Secrets and variables → Actions:
   - secret `LINKEDIN_ACCESS_TOKEN` (their token — they paste it there, never in the chat),
   - variable `LINKEDIN_TOKEN_EXPIRES_AT` (e.g. `2027-02-13`), so the workflow fails and GitHub emails them 7 days before expiry.
   Then Actions → "LinkedIn autopilot" → **Run workflow** once: it must be green.
5. Weekly writer: create a scheduled task (Claude Code on the web: Routines / `/schedule`, or `claude -p` from cron) that runs weekly, e.g. Sunday evening, with the prompt `Follow WEEKLY_WRITER.md in <owner/name>`. The scheduled session MUST have the private repository attached: select it when creating the task. If you create the task with a tool that cannot attach repositories, first start a session with the private repo as its source and point the task at that session (it keeps the access); test it once with "run now" and check it could pull and push.
6. Explain the limits honestly: LinkedIn's API doesn't let self-serve apps read comments, the feed or analytics, so replying to comments stays with the user, and once a month they can export Analytics → Content (Excel) and run `/linkedin-autopilot:linkedin` with it so the lessons keep improving.
