---
name: linkedin-growth
user-invocable: false
description: Playbook for writing LinkedIn posts that earn impressions and reach on a personal profile — hooks, formats, length, hashtags, links, timing, first-hour engagement and what the feed ranking rewards or punishes. Use whenever you write, review, rewrite or plan LinkedIn posts, or the user asks how to get more views, reach or followers on LinkedIn.
---

# LinkedIn growth playbook

Before anything else, call `linkedin_learn` (list): those are lessons from THIS user's real results and feedback, and they win over anything in this playbook. Write in the user's language and voice: read `~/.linkedin-autopilot/profile.md` and, if it exists, `~/.linkedin-autopilot/voice-samples.md` (their real past posts — copy their vocabulary, sentence length, humour and formatting, never their topics). A post that sounds like a template or like AI loses trust and reach. The goal is **impressions that come from genuine attention**: LinkedIn's feed ranks posts by predicted *dwell time*, *meaningful comments* and *relevance to the author's expertise*. Tricks that fake engagement get demoted.

## What the ranking rewards (2025-2026 consensus)
1. **Dwell time.** People stop and read for a while → wider distribution. Readable, skimmable, substantive posts and document carousels do best.
2. **Real comments, early.** Several multi-sentence comments in the first 60-90 minutes matter more than many one-word ones. Replies from the author keep the thread alive.
3. **Topical authority.** The feed matches the post to what the author is known for (headline, past posts, profile). Stay on 2-3 content pillars. Off-topic viral bait reaches fewer of the right people.
4. **Saves and reposts with commentary.** Frameworks, checklists, templates and numbers get saved.

## What hurts reach
- **External links in the post body**: leave them out unless the link is the point of the post. The author does not comment on their own posts (setting `self_comments`, off by default) except to reply to people: replying fast in the first hour is what keeps the post alive.
- **Engagement bait**: "comment YES if…", "like if you agree", tag-chains, reaction polls. These get demoted.
- **Tagging people who will not engage**: tag at most 1-3 people who actually appear in the story.
- **Too many hashtags**: use 0-3 specific ones. They barely matter for reach.
- **Posting twice within ~18-24 h**: the new post cannibalises the previous one.
- **Walls of text, corporate tone, AI-sounding filler** ("In today's fast-paced world", "Let's dive in", "game-changer", em-dash overload, emoji bullet lists on every line).

## Anatomy of a high-reach text post
1. **Hook — lines 1-2, under ~140 characters** (that is what shows before "…more" on mobile). It must create a gap the reader wants closed. Patterns:
   - Specific result + timeframe: "I got 47 interviews in 30 days without applying to a single job."
   - Contrarian: "Stop posting every day on LinkedIn. Here's why."
   - Confession/mistake: "I lost my biggest client last year. It was my fault."
   - Number list promise: "7 things I wish I knew before managing a team:"
   - Tension: "My manager said no. Six months later she asked me to lead it."
2. **Re-hook (line 3):** one short line that rewards the click ("Here's what actually happened:").
3. **Body:** short lines (1-2 sentences), blank line between blocks, concrete details (names of tools, numbers, dates, dialogue). One idea per post. A personal story plus a lesson beats generic advice.
4. **Takeaway:** the one thing to remember, ideally reusable (a rule, a framework, a checklist).
5. **Close:** a *specific* question that is easy to answer with an opinion or experience ("Which of these would you cut first?"). Not "Thoughts?".
6. **Length:** ~900-1,600 characters for text posts. Max 3,000.

## Formats, by typical reach
| Format | When | Notes |
|---|---|---|
| **Document carousel (PDF)** | Frameworks, step-by-step, lists, before/after | Highest dwell. 6-12 slides, 1 idea per slide, big text, slide 1 = hook, last slide = CTA. Use `document`. |
| **Text only** | Stories, opinions, lessons | Cheapest to produce, reliable. |
| **Single image / photo of you** | Behind the scenes, events, milestones | Real photos beat stock. Always give `alt_texts`. |
| **Poll** | Occasionally, to start a debate | High impressions, shallow engagement. Max 1 per 2 weeks; explain your take in the text. |
| **Link post** | Avoid | Only when the link is the point; otherwise make the post self-contained. |

## Pictures that stop the scroll
- A post with a strong visual gets far more dwell time than plain text. The best-performing format for tech creators is a **tall single-image infographic** (1080×1620): huge headline, a visual hero, 4-8 short items, a closing question and a "guárdalo" sticker.
- Make it with `linkedin_render_design`: you write the infographic as HTML/CSS on top of the bundled design kit (neon-dark look, Anton / Permanent Marker / Inter / JetBrains Mono) and Chrome draws it to a PNG. Free, no account, and every word is exact — image AIs still misspell commands.
- Design like a designer, not a template: an original composition each post (inline SVG diagram, terminal window, chart, before/after, flow, big numbers…), a strong contrast between one huge word and small text, hand-written notes for personality, generous but even spacing, everything readable on a phone. Inline SVG icons, never emoji.
- Always render, open the PNG and fix what looks off (overflow, crowding, empty areas) before scheduling it.
- Keep a recognisable look (same palette family and fonts every week) so people know it is you before reading. Save every design in `designs/` so the next ones can build on it.
- Optional: with an image-AI key (Gemini or the free Cloudflare Workers AI) you can also add AI art (`linkedin_generate_image`, `image_prompt`) or full AI designs (`linkedin_make_ai_design`). Never required.

## Carousels that get swiped (use `linkedin_make_carousel`)
- 6-12 slides. Slide 1 = the hook as a promise ("7 errores que…", "El sistema que uso para…") + a short subtitle. Slides 2..n-1 = one idea each: short title (≤ 8 words) + ≤ 25 words or 2-4 bullets. Last slide (kind `cta`) = the takeaway + a question, or "Guárdalo".
- The post text above a carousel is short (300-600 chars): hook + why it matters + "Desliza 👉" + question.
- Pick a theme that matches the user (blue/dark/light/warm/green or their brand colours) and keep it consistent week to week: recognisable = more stops. Put `author_name` and their headline as `author_handle`.

## Cadence & timing
- **3-5 posts per week**, at most 1 per day, consistently. Consistency beats bursts.
- Always take times from `linkedin_suggest_slots`: it uses the user's timezone, keeps posts ≥18 h apart and learns from their own results. Defaults: Tue-Thu 08:00 / 12:15 / 17:30, Mon/Fri second. Change them with `linkedin_settings`.
- Weekly mix (4 posts): 1 story/lesson, 1 how-to/framework (carousel if possible), 1 opinion/contrarian, 1 proof (result, case, behind the scenes).

## The first 60 minutes (tell the user, every time)
- Be online when it publishes. Reply to every comment with more than "thanks" (a question back keeps the thread going).
- Before and after posting, leave 5-10 thoughtful comments (2+ sentences, adds something) on posts by bigger creators in the same niche: this is the fastest way to get profile visits from new people.
- Don't edit the post in the first hour except for typos.

## Profile (one-time, multiplies everything)
Headline = who you help + how + proof. Banner with the same promise. Featured section with the best post or carousel. "Creator mode"-style topics aligned with the pillars.

## Before publishing — checklist
Run `linkedin_check_post` and rewrite until **score ≥ 85** and no near-duplicate. Then verify: hook < 140 chars and specific · one idea · short lines · concrete details/numbers · no link in body · ≤3 hashtags · specific closing question · sounds like a human (the user), not a brochure.

## Learning loop
After 48-72 h ask the user for impressions, reactions, comments, reposts (and saves if visible) and store them with `linkedin_log_metrics`. Every week, run `linkedin_performance_report` and double down on the formats, hooks, days and pillars with the highest *median* impressions. With fewer than ~10 posts, treat differences as noise. Turn every clear result or user feedback into a lesson with `linkedin_learn`, so the next session knows it.
