---
name: report
user-invocable: false
description: Log the numbers of recent LinkedIn posts and explain what is working and what to change next week.
---

# LinkedIn performance review

1. If the user has LinkedIn's analytics export (profile → Analytics → Content → Export, `.xlsx`), import it with `linkedin_import_analytics` first: it fills real impressions for every post at once, so skip the manual step below.
   Otherwise `linkedin_history` (limit 15). For posts published 2+ days ago without metrics, ask the user to read, under each post on LinkedIn (or in "View analytics"), the **impressions, reactions, comments, reposts** (and saves/profile views if visible). Give them the list of post URLs so it takes one minute. Save each with `linkedin_log_metrics`.
2. `linkedin_insights` (it also writes INSIGHTS.md, the user's always-up-to-date summary); `linkedin_performance_report` for the raw numbers.
3. Explain in plain language, in the user's language, in at most 8 bullets: best format, best day/time, best pillar, the 2 best hooks and why they worked, the worst and why, and **3 concrete changes** for next week. Say when the sample is too small to conclude anything.
4. Save what the numbers show with `linkedin_learn` (add): at most 3 new `works`/`avoid` lessons, each citing the posts and impressions, and remove lessons the new data contradicts (ask first).
5. If it helps, update the cadence/times in `~/.linkedin-autopilot/profile.md` and offer `/linkedin-autopilot:linkedin`.
