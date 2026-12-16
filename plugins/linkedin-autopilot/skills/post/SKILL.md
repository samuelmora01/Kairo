---
name: post
user-invocable: false
description: Write one high-reach LinkedIn post (text, carousel, image or poll) about a topic or idea, score it, and publish it now or schedule it at the best slot after the user approves.
argument-hint: "[topic, idea or rough draft]"
---

# Write and publish one LinkedIn post

Topic / draft: $ARGUMENTS

1. `linkedin_status` (tell the user about any alerts), then `linkedin_brief` (`slots: 1`): profile, lessons, what works, recent topics, voice and the next free slot in one short text — obey it and don't open the data files in full. Load the `linkedin-growth` skill only while there are fewer than 8 lessons. The lessons override the generic playbook: follow every `style` and `avoid` lesson and lean on the `works` ones. No topic → propose 3 angles from their pillars and let them pick.
2. Choose the format: cheat-sheet / tips / comparison / list → a tall single-image **infographic** that you design as HTML (`linkedin_render_design`, the default visual); step-by-step framework → **carousel**; story / opinion → a bold HTML poster-style design or plain **text**; event / behind the scenes → the user's **photo**. If the lessons name a winning format, use it.
   Visuals: write the design as a `<body>` fragment on the design kit (call `linkedin_render_design` with `kit: true` once to see the classes): an original composition with a visual hero (inline SVG diagram, terminal, chart…), a huge headline word, short items with the exact commands, a hand-written note, the closing question and a "guárdalo" sticker, the author line. No emoji in the picture (inline SVG icons). Render it, open the PNG, fix every warning and anything that looks off, and save the HTML in `<data>/designs/`. Show the user the PNG before publishing. (Optional, only with an image-AI key: the CLI `generate-image` / `image_prompt`.)
3. Write **2 hook options** and the full post for the best one, in the user's voice. For a carousel also write the slides and render them with `linkedin_make_carousel`; show the slide titles.
4. `linkedin_check_post` (pass `format`: image/carousel posts are judged as short captions) → rewrite until score ≥ 85 and no near-duplicate. Links go in `first_comment`. Add a `follow_up_comment` (a genuinely useful bonus tip, posted ~2.5 h later by the scheduler).
5. Show: final text, format (+ image path), score, and the next good slot from `linkedin_settings` with `next: 1`. Ask: publish now, schedule, or change something.
6. Only after explicit approval (or autopilot in profile.md): now → `linkedin_publish_post`; later → `linkedin_schedule_post` with the slot's `publish_at`. Pass `tags` = pillar. If scheduling and `scheduler_installed` is false, offer `linkedin_install_scheduler`.
7. If the user corrects the draft in a way that is a lasting preference ("never use emojis", "shorter"), save it with `linkedin_learn` (kind style/avoid).
8. Give the post URL and the first-60-minutes routine (be online, reply to every comment with substance, leave 5-10 thoughtful comments on bigger creators' posts in the niche).
