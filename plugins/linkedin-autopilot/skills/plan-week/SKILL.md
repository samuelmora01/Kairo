---
name: plan-week
user-invocable: false
description: Plan and write a full week of LinkedIn posts (mix of stories, carousels and opinions) from the user's pillars, voice and past performance, then queue them at the best slots. Use for "plan my week on LinkedIn", content calendars, or the weekly autopilot run.
argument-hint: "[number of posts] [autopilot]"
---

# Plan the week

Arguments: $ARGUMENTS (number of posts, default from profile.md or 4; `autopilot` = queue without asking).

1. `linkedin_status` → stop if not connected or expired; relay alerts. If `scheduler_installed` is false, say posts will not go out by themselves and offer `linkedin_install_scheduler`.
2. Read `~/.linkedin-autopilot/profile.md` (if missing, ask the content-profile questions from `setup` first) and `voice-samples.md`, and `linkedin_learn` (list). Plan around the `works` lessons and never break a `style` or `avoid` one.
3. Load `linkedin-growth`. Run `linkedin_performance_report` and `linkedin_history` (limit 15): reuse what wins; never repeat a recent topic or hook.
4. `linkedin_suggest_slots` with count = number of posts.
5. Plan the mix across pillars: 1 story/lesson · 1 framework as **carousel** · 1 opinion/contrarian · 1 proof (result, case, behind the scenes). More posts → more stories and carousels.
6. Write every post completely and give each one its visual: by default a tall infographic you design as HTML and draw with `linkedin_render_design` (save the HTML in `<data>/designs/`, look at every PNG and fix it before scheduling; original composition each time); carousels with `linkedin_make_carousel` for step-by-step frameworks. `linkedin_check_post` each until score ≥ 85.
7. Review mode (default): show a compact calendar (local day/time · format · hook · score) and then the full texts; apply edits; queue only what is approved. Autopilot: queue directly, then show the calendar.
   Queue with `linkedin_schedule_post` (`tags` = pillar; no own comments: no `first_comment` / `follow_up_comment` unless the setting `self_comments` is on).
8. Close with: what to do in the first hour after each post, and "send me the numbers of last week's posts" for `linkedin_log_metrics` (or run `/linkedin-autopilot:linkedin`).

Weekly autopilot without opening Claude (user's computer, e.g. Mondays 07:05):
```
5 7 * * 1 claude -p "/linkedin-autopilot:linkedin semana" --allowedTools "mcp__plugin_linkedin-autopilot_linkedin__*,Read,Write"
```
