---
name: plan-week
user-invocable: false
description: Plan and write a full week of LinkedIn posts (mix of stories, carousels and opinions) from the user's pillars, voice and past performance, then queue them at the best slots. Use for "plan my week on LinkedIn", content calendars, or the weekly autopilot run.
argument-hint: "[number of posts] [autopilot]"
---

# Plan the week

Arguments: $ARGUMENTS (number of posts, default from profile.md or 4; `autopilot` = queue without asking).

1. `linkedin_status` → stop if not connected or expired; relay alerts. If `scheduler_installed` is false, say posts will not go out by themselves and offer `linkedin_install_scheduler`.
2. `linkedin_brief` with `slots` = number of posts: profile, settings, lessons, what the numbers say, topics of the last 90 days, the queue, voice samples and the next free slots, in one short text. Obey it: plan around the `works` lessons, never break a `style` or `avoid` one, never repeat a recent topic or hook. Don't open the history, voice or lessons files in full. (No profile yet → ask the content-profile questions from `setup` first.)
3. Load `linkedin-growth` only while there are fewer than 8 lessons.
4. Times: the brief's free slots.
5. Plan the mix across pillars: 1 story/lesson · 1 framework as **carousel** · 1 opinion/contrarian · 1 proof (result, case, behind the scenes). More posts → more stories and carousels.
6. Write every post completely and give each one its visual: by default a tall infographic you design as HTML and draw with `linkedin_render_design` (save the HTML in `<data>/designs/`, clear the text warnings first, then look at each PNG once (twice at most) and fix it; original composition each time); carousels with `linkedin_make_carousel` for step-by-step frameworks. `linkedin_check_post` each until score ≥ 85.
7. Review mode (default): show a compact calendar (local day/time · format · hook · score) and then the full texts; apply edits; queue only what is approved. Autopilot: queue directly, then show the calendar.
   Queue with `linkedin_schedule_post` (`tags` = pillar; no own comments: no `first_comment` / `follow_up_comment` unless the setting `self_comments` is on).
8. Close with what to do in the first hour after each post (reply to every comment).

Weekly autopilot without opening Claude (user's computer, e.g. Mondays 07:05):
```
5 7 * * 1 claude -p "/linkedin-autopilot:linkedin semana" --allowedTools "mcp__plugin_linkedin-autopilot_linkedin__*,Read,Write"
```
