---
name: post
description: Write one high-reach LinkedIn post (text, carousel, image or poll) about a topic or idea, score it, and publish it now or schedule it at the best slot after the user approves.
argument-hint: "[topic, idea or rough draft]"
---

# Write and publish one LinkedIn post

Topic / draft: $ARGUMENTS

1. `linkedin_status` (tell the user about any alerts). Load the `linkedin-growth` skill. Read `~/.linkedin-autopilot/profile.md` and `voice-samples.md` if they exist, and `linkedin_learn` (list): the user's lessons override the generic playbook — follow every `style` and `avoid` lesson and lean on the `works` ones. If there are no lessons and no voice samples, suggest `/linkedin-autopilot:train` once. No topic → propose 3 angles from their pillars and let them pick.
2. Choose the format: framework / steps / list → **carousel** (or a one-page **infographic** image with `linkedin_make_infographic` for a cheat-sheet of commands/tools); story / opinion / comparison → a **poster** (`linkedin_make_poster`: an AI picture with the exact headline on it) or plain **text**; event / behind the scenes → **image**. If the lessons name a winning format, use it.
   Visuals: when `GEMINI_API_KEY` is set, prefer a full AI design for single-image posts (`linkedin_make_ai_design`: original composition at the quality of the user's examples in `brand/`, proofread automatically; short texts); otherwise, give carousels (cover slide), infographics and posters an `image_prompt` — one concrete, striking scene with a single focal point and colours matching the theme; never ask for text in it (the plugin draws the words exactly). Show the user the image path to look at before publishing.
3. Write **2 hook options** and the full post for the best one, in the user's voice. For a carousel also write the slides and render them with `linkedin_make_carousel`; show the slide titles.
4. `linkedin_check_post` (pass `format`: image/carousel posts are judged as short captions) → rewrite until score ≥ 85 and no near-duplicate. Links go in `first_comment`. Add a `follow_up_comment` (a genuinely useful bonus tip, posted ~2.5 h later by the scheduler).
5. Show: final text, format (+ PDF path), first comment, score, and the next good slot from `linkedin_suggest_slots`. Ask: publish now, schedule, or change something.
6. Only after explicit approval (or autopilot in profile.md): now → `linkedin_publish_post`; later → `linkedin_schedule_post` with the slot's `publish_at`. Pass `tags` = pillar. If scheduling and `scheduler_installed` is false, offer `linkedin_install_scheduler`.
7. If the user corrects the draft in a way that is a lasting preference ("never use emojis", "shorter"), save it with `linkedin_learn` (kind style/avoid).
8. Give the post URL and the first-60-minutes routine (be online, reply to every comment with substance, leave 5-10 thoughtful comments on bigger creators' posts in the niche).
