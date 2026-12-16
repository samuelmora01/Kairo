---
name: train
user-invocable: false
description: Teach the plugin what works for this user on LinkedIn from their past posts, results and feedback — pasted posts, screenshots of analytics, an exported chat with another assistant (ChatGPT, etc.) or a LinkedIn data export. Saves real posts with their numbers, their voice, and concrete lessons that every future post must follow. Use for "learn from my posts", "train it", "this is how I've been posting", or when the user shares a past conversation about their LinkedIn content.
argument-hint: "[pasted posts / chat, a file path, or nothing to start an interview]"
---

# Train the plugin on the user's real history

Voice, three options (the user picks; default **auto**, nothing to do): **auto** — start with a neutral tone for their trade; every published post, its results and every edit they make to a draft teach the plugin by itself (`voice-samples.md` and `voice-edits.json` are rebuilt automatically); **samples** — they paste 2-3 of their posts (`linkedin_profile` `action: "voice"`, `voice_action: "add_samples"`); **archive** — LinkedIn's full data export (`linkedin_import_archive`). Turn repeated edits in `voice-edits.json` into `style` lessons.

Material: $ARGUMENTS

Goal: after this, `linkedin_learn list` + `voice-samples.md` + the history are enough for any future session to write posts that sound like the user and repeat what got them reach, without asking again.

1. `linkedin_status` and `linkedin_learn` (list) to see what is already known. Don't save anything twice.
2. Get the material:
   - Pasted text or a file (a chat export, notes, posts) → read it all.
   - A link to a shared chat (ChatGPT, Gemini…) → those pages usually load only in a browser. If you can't read it, ask the user to open it, select all, copy and paste it here (or save it as a .txt/.md file and give you the path). Never guess its content.
   - LinkedIn's analytics export (`.xlsx` from profile → Analytics → Content → Export, Spanish or English) → `linkedin_import_analytics`: real impressions for every post plus totals and audience. Then read `linkedin_insights` and turn what it proves into lessons.
   - Screenshots of LinkedIn analytics → read the numbers off them.
   - A training pack (.json with `lessons` / `past_posts` / `profile_md`) → `linkedin_import_training`, then show the summary and the lessons and skip to step 6.
   - Lots of old posts → also offer the LinkedIn data export (`linkedin_import_archive`, see the setup skill): it has each post's text and exact time, and is joined to the analytics numbers by day, so topics and best hours show up in INSIGHTS.md.
   - Nothing → interview: their 3-5 best and 2-3 worst posts (text + impressions/reactions/comments + date if known), and what they think made the difference.
3. Separate carefully, and ask when unsure:
   - **Published posts** (the final text that went live) → one `linkedin_add_past_post` each, with date, format, pillar tag, the numbers if known and the user's comments in `notes`. Drafts, rejected versions and the other assistant's suggestions are NOT published posts: don't add them.
   - **Feedback and outcomes** ("this one flopped", "people loved the story about X", "too salesy", "I hate emojis") → lessons.
4. Derive lessons and save each with `linkedin_learn` (add). One rule per lesson, concrete and testable, with the evidence:
   - `works` — hooks, formats, topics, lengths, times that beat the user's median (cite the numbers).
   - `avoid` — what flopped or the user dislikes (cite why).
   - `style` — voice rules: person, tone, emojis, line length, words they use or never use, how they close.
   - `audience` — who reacts and comments, what they care about.
   - `fact` — stable facts about the user to reuse (role, company, projects, results) that are fine to mention publicly.
   With fewer than ~5 posts with numbers, mark numeric lessons as tentative in the text ("tentative: …"). Don't turn the other assistant's generic advice into lessons unless the user's results or words confirm it.
   Never store secrets, private client data or anything the user asks to keep out.
5. If `~/.linkedin-autopilot/profile.md` is missing or thin, fill in pillars, audience, goal and tone from what you learned (show the user the changes).
6. Run `linkedin_insights` if there are ≥3 posts with numbers.
7. Report in the user's language, in ≤10 bullets: posts saved (with/without numbers), the lessons saved by kind, what is still unknown and what would teach it more (e.g. "send me the impressions of these 4 posts"). Offer `/linkedin-autopilot:linkedin` to try a post that applies the lessons.

Keep training continuous: whenever the user later says something like "that worked" / "never do that again", save it with `linkedin_learn` right away.
