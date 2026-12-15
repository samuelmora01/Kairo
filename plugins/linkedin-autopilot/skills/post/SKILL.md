---
name: post
description: Write one high-reach LinkedIn post about a topic or idea, check it, and publish it now or schedule it after the user approves.
argument-hint: "[topic, idea or rough draft]"
---

# Write and publish one LinkedIn post

Topic / draft: $ARGUMENTS

1. Load the `linkedin-growth` skill and read `~/.linkedin-autopilot/profile.md` if it exists (voice, pillars, language, approval mode). If there is no topic, propose 3 angles from the pillars and let the user pick.
2. Write **2 hook options** and one full post for the best one, following the playbook (hook <140 chars, short lines, one idea, concrete details, specific closing question, 0-3 hashtags, links → `first_comment`).
3. Run `linkedin_check_post` and fix every warning that applies.
4. Show the user: the final text, the format (text / carousel / image / poll), the first comment if any, and the suggested time. Ask: publish now, schedule, or change something.
5. Only after explicit approval (or if profile.md says autopilot):
   - now → `linkedin_publish_post`
   - later → `linkedin_schedule_post` with `publish_at` in the user's timezone offset.
   Pass `tags` with the pillar name.
6. Give the post URL and remind them of the first-60-minutes routine (reply to every comment, leave 5-10 thoughtful comments on others' posts).

If a carousel fits better, build the PDF (e.g. HTML → PDF with a headless browser, 1080×1350 px slides, big text, slide 1 = hook) and pass it as `document`.
