---
name: linkedin-growth
user-invocable: false
description: Playbook for writing LinkedIn posts that earn impressions and reach on a personal profile — hooks, formats, length, hashtags, links, timing, first-hour engagement and what the feed ranking rewards or punishes. Use whenever you write, review, rewrite or plan LinkedIn posts, or the user asks how to get more views, reach or followers on LinkedIn.
---

# LinkedIn growth playbook

Before anything else, call `linkedin_learn` (list): those are lessons from THIS user's real results and feedback, and they win over anything in this playbook. Then `linkedin_profile` (get): the user's profession or trade, sector, level, city, goal and what the plugin derived from them (pillars, tone, design style, content ideas, what counts as proof). **Never assume the user works in tech**: a cleaner, an architect, a nurse, a salesperson and a developer each need their own topics, words, proof and look. Write in the user's language and voice: read `~/.linkedin-autopilot/profile.md` and, if it exists, `~/.linkedin-autopilot/voice-samples.md` (their real past posts — copy their vocabulary, sentence length, humour and formatting, never their topics). A post that sounds like a template or like AI loses trust and reach. The goal is **impressions that come from genuine attention**: LinkedIn's feed ranks posts by predicted *dwell time*, *meaningful comments* and *relevance to the author's expertise*. Tricks that fake engagement get demoted.

## What the ranking rewards (2025-2026 consensus)
1. **Dwell time.** People stop and read for a while → wider distribution. Readable, skimmable, substantive posts and document carousels do best.
2. **Real comments, early.** Several multi-sentence comments in the first 60-90 minutes matter more than many one-word ones. Replies from the author keep the thread alive.
3. **Topical authority.** The feed matches the post to what the author is known for (headline, past posts, profile). Stay on 2-3 content pillars of their own trade. Off-topic viral bait reaches fewer of the right people.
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
3. **Body:** short lines (1-2 sentences), blank line between blocks, concrete details from their work (the place, the tool, the material, the number, the date, what the client said). One idea per post. A personal story plus a lesson beats generic advice.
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

## Content by trade (adapt everything to the profile)
Use the profile's pillars and `content_ideas`; these are the patterns that work per kind of job:
| Trade | What people save and comment | Proof that builds trust |
|---|---|---|
| **Architecture, interiors, construction** | Before/after of a project, the process from sketch to site, materials compared (cost, lifespan, upkeep), a renovation mistake to avoid | m², deadlines, budgets, codes cited by name, real photos of the work |
| **Cleaning, housekeeping, general services** | Practical cleaning and organisation tricks, products you must not mix (safety), how they plan the day to always finish on time, a space before/after, achievements (recognitions, clients who stayed) | Real times, number of spaces or clients, product safety sheets, certificates |
| **Health and care** | The real shift, myths vs facts, prevention checklists, a lesson from a patient (never identifiable) | Official guidelines (WHO, health ministry), certifications — never patient data |
| **Skilled trades, maintenance** | A real fault: symptom → cause → fix, warning signs, the tool they use most, safety rules | Jobs done, technical codes by name, certificates (e.g. working at heights) |
| **Sales, customer service** | The most common objection and the answer, a sale almost lost, the follow-up routine, what clients value more than price | Real results they are allowed to share (targets met, clients) |
| **Accounting, finance, admin, legal, HR** | Rules and deadlines explained simply, mistakes that cost fines, checklists and templates | Official rules and dates with their source, time saved |
| **Education, hospitality, logistics, creative** | Behind the scenes, a technique explained, what worked and what failed, a day in the job | Results, methods by name, real photos, reviews |
| **Tech** (only when the profile is tech) | Cheat-sheets of commands or shortcuts, tools compared, a real bug and its fix | Tested commands, versions, exact tool names |

- **Real, verifiable facts, never invented ones.** Numbers, rules, dates and names must be true and checkable (the user's own experience, an official source, the product's label). If you do not know a number, leave it out or ask the user. Commands and code only for tech profiles, and only tested ones.
- Goal **job** → show concrete achievements and what they are good at (recruiters read posts). Goal **clients** → cases and how they work, a soft invitation, never a hard sell. Goal **brand** → useful, opinionated content in their pillars.
- Speak the trade's language, not office or tech jargon. A cleaner's post sounds like a proud professional explaining their craft; an architect's like someone who sees details others miss.

## Pictures that stop the scroll
- A post with a strong visual gets far more dwell time than plain text. A **tall single image** (1080×1620) works for every trade: a huge headline, a visual hero, 4-8 short items, a closing question and a "guárdalo"-style sticker.
- Make it with `linkedin_render_design`: you write it as HTML/CSS on the bundled design kit and Chrome draws it to a PNG. Free, no account, every word exact. Pass **`style` = the profile's derived style**:
  - `neon-tech` — dark neon, code pills: **only for tech profiles**.
  - `clean-pro` — light, sober, navy and blue: health, finance, admin, legal, logistics.
  - `warm` — cream and terracotta, rounded, friendly: cleaning and services, education, sales.
  - `elegant` — black, ivory and gold, serif: architecture, interiors, creative studios, premium services.
  - `photo` — a **real photo of their work** filling the picture (or the top half, or before/after side by side) with the text on top: trades, hospitality, construction, cleaning before/after. Ask the user for the photo (with permission of anyone in it); never use stock photos as if they were theirs.
  A photo of their real work beats any illustration: whenever they have one, use `photo` or put it inside the design.
- Design like a designer, not a template: an original composition each post (before/after, a process flow, a checklist, a comparison, big numbers, a timeline, an inline SVG diagram — a terminal window only for tech), a strong contrast between one huge word and small text, a hand-written note for personality, generous but even spacing, everything readable on a phone. Inline SVG icons, never emoji.
- Always render, open the PNG and fix what looks off (overflow, crowding, empty areas) before scheduling it.
- Keep a recognisable look (the same style and palette family every week) so people know it is them before reading. Save every design in `designs/` so the next ones can build on it.
- Optional: with an image-AI key (Gemini or the free Cloudflare Workers AI) you can also add AI art (CLI `generate-image`, `image_prompt`) or full AI designs (CLI `design`). Never required, and never to fake a photo of their work.

## Carousels that get swiped (use `linkedin_make_carousel`)
- 6-12 slides. Slide 1 = the hook as a promise ("7 errores que…", "El sistema que uso para…") + a short subtitle. Slides 2..n-1 = one idea each: short title (≤ 8 words) + ≤ 25 words or 2-4 bullets. Last slide (kind `cta`) = the takeaway + a question, or "Guárdalo".
- The post text above a carousel is short (300-600 chars): hook + why it matters + "Desliza 👉" + question.
- Pick a theme that matches the user (blue/dark/light/warm/green or their brand colours) and keep it consistent week to week: recognisable = more stops. Put `author_name` and their headline as `author_handle`.

## Cadence & timing
- **3-5 posts per week**, at most 1 per day, consistently. Consistency beats bursts.
- Always take times from `linkedin_settings` with `next`: it uses the user's timezone, keeps posts ≥18 h apart and learns from their own results. Defaults: Tue-Thu 08:00 / 12:15 / 17:30, Mon/Fri second. Change them with `linkedin_settings`.
- Weekly mix (4 posts): 1 story/lesson, 1 how-to/framework (carousel if possible), 1 opinion/contrarian, 1 proof (result, case, behind the scenes).

## The first 60 minutes (tell the user, every time)
- Be online when it publishes. Reply to every comment with more than "thanks" (a question back keeps the thread going).
- Before and after posting, leave 5-10 thoughtful comments (2+ sentences, adds something) on posts by bigger creators, companies or recruiters in the same trade or sector: this is the fastest way to get profile visits from new people.
- Don't edit the post in the first hour except for typos.

## Profile (one-time, multiplies everything)
Headline = who you help + how + proof. Banner with the same promise. Featured section with the best post or carousel. "Creator mode"-style topics aligned with the pillars.

## Before publishing — checklist
Run `linkedin_check_post` and rewrite until **score ≥ 85** and no near-duplicate. Then verify: hook < 140 chars and specific · one idea · short lines · concrete, real and verifiable details from their trade · no link in body · ≤3 hashtags · specific closing question · sounds like a human (the user, in their trade's words), not a brochure.

## Learning loop
Numbers arrive by themselves (API or the monthly Excel); only if neither exists, ask the user after 48-72 h and store them with `linkedin_log_metrics`. Every week read `linkedin_insights` and double down on the formats, hooks, days and pillars with the highest *median* impressions. With fewer than ~10 posts, treat differences as noise. Turn every clear result or user feedback into a lesson with `linkedin_learn`, so the next session knows it.
