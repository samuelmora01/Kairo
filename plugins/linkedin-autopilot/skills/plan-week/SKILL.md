---
name: plan-week
description: Plan and write a full week of LinkedIn posts from the user's pillars and past performance, then queue them at the best times. Use for "plan my week on LinkedIn", content calendars, or the weekly autopilot run.
argument-hint: "[number of posts] [autopilot]"
---

# Plan the week

Arguments: $ARGUMENTS (number of posts, default from profile.md or 4; the word `autopilot` means schedule without asking).

1. `linkedin_status` → stop and tell the user if not connected or the token is expired.
2. Read `~/.linkedin-autopilot/profile.md`. If missing, run the content-profile questions from the `setup` skill first.
3. Load `linkedin-growth`. Run `linkedin_performance_report` and `linkedin_history` (limit 15): reuse what wins (formats, hook styles, days/hours, pillars); avoid repeating recent topics or hooks.
4. `linkedin_queue` → don't double-book days that already have a post; at most 1 post per day, ideally ≥24 h apart.
5. Plan the mix (story · framework/carousel · opinion · proof) across the pillars and pick slots in the user's timezone.
6. Write every post completely. Run `linkedin_check_post` on each and fix warnings.
7. Approval:
   - **review mode** (default): show a compact calendar (day, time, format, hook) plus the full texts; apply the user's edits; queue only what they approve.
   - **autopilot** (argument or profile.md): queue directly, then show the calendar.
   Queue with `linkedin_schedule_post` (with `tags` = pillar).
8. Remind them: publishing needs `publish-due` running (cron) — check with `linkedin_queue` that nothing is `failed`; and ask for each post's numbers 48-72 h later for `linkedin_log_metrics`.

Weekly autopilot without opening Claude (user's machine), e.g. Mondays 07:05:
```
5 7 * * 1 claude -p "/linkedin-autopilot:plan-week autopilot" --allowedTools "mcp__plugin_linkedin-autopilot_linkedin__*,Read,Write"
```
