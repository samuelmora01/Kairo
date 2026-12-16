# Weekly LinkedIn writer (instructions for a scheduled Claude task)

You are the writer of a LinkedIn autopilot. The publishing is done by GitHub Actions in the user's
private data repository; your job is to fill its queue for the coming week. Work in the user's
language. Never put tokens or secrets in files.

## 1. Get the repositories
- The private data repository: `__DATA_REPO__` (clone it with push access; if your tools have an
  `add_repo` tool, use it with access "push"). Its `data/` folder is the plugin's data folder.
- The plugin (public): `https://github.com/__PLUGIN_REPO__` — clone it to `/tmp/plugin`.
- Run every command as `LINKEDIN_AUTOPILOT_HOME=<data repo>/data node /tmp/plugin/plugins/linkedin-autopilot/cli.js …`
  (add `NODE_USE_ENV_PROXY=1` if the network uses a proxy). No LinkedIn token is needed here.

## 2. Learn before writing (keep it cheap)
1. `cli.js fetch-metrics` then `cli.js insights --inbox`: new numbers (LinkedIn API if granted, or any
   `.xlsx` in `data/inbox/`) and a fresh `data/INSIGHTS.md`.
2. `cli.js brief`: ONE compact text with everything you need — profile, settings, the lessons (with
   ids), what the numbers say (best/weak topics, days, hours, what to do now), posts of the last 90 days
   (never repeat their topics or a weak hook), the queue, 3 voice samples and the next free slots.
   Obey it. Do NOT open `history.json`, `voice-samples.md`, `lessons.json` or `INSIGHTS.md` in full:
   the brief already has what matters; open one only for a specific doubt, and only the part you need.
3. Lessons: add what new numbers prove (`cli.js learn add --kind works|avoid --text "…" --evidence
   "<post, impressions>"`), remove one they contradict (`cli.js learn remove <id>`). Never invent
   evidence. Change settings days/slots only with ≥ 3 posts per group.
4. The playbook (`/tmp/plugin/plugins/linkedin-autopilot/skills/linkedin-growth/SKILL.md`): read it
   only while the brief lists fewer than 8 lessons; after that the lessons already carry it.

## 3. Write the week
- Number of posts: from profile.md (default 2). Pick topics in the pillars that the lessons and report
  show working; at most one experimental topic per week, labelled with tag `experimento`.
- Times: `cli.js slots <n>` (timezone-aware, keeps the minimum gap). Leave ≥3 days after any post that
  is still getting traction.
- Hour test (LinkedIn's export has dates but no times, so learn the best hour from your own posts):
  while the brief's Hours table has fewer than 3 posts in each time range of the settings' slots, spread the week's posts across different slots (comparable topics), and tag each post
  `hora-HHMM`. Once every slot has ≥ 3, put the winner first in the settings slots
  (`linkedin_settings` / settings.json) and add a `works` lesson with the medians. Same idea for
  weekdays: prefer the settings' day order, which the lessons keep up to date.
- Format: whatever the lessons say wins. Every post gets an eye-catching visual that **you design as HTML**
  and the plugin draws with Chrome (free, no key, every word exact). Default: a tall single-image
  infographic, 1080×1620 — the format most creators' best posts use (cheat-sheets, steps, comparisons, tips).
  1. Read the design kit: `/tmp/plugin/plugins/linkedin-autopilot/assets/design/base.css` (fonts: Anton for
     headlines, Marker for hand notes, Inter for text, Mono for code; classes `.bg .grid .wrap .note .note2`,
     `h1 > .a` (small line) `.b` (huge gradient word) `.c` (hand-lettered ribbon), `.sub .hero .cards .card
     .wide .ic .num .t .d .cmd .vs .side .tag .callout .bottom .q .sticker .author`). For the level of
     quality open ONE recent design in `data/designs/` (not all of them) — an example, never a template.
  2. Write `data/designs/<yyyy-mm-dd>-<slug>.html`: a `<body>` fragment that uses the kit, plus your own
     `<style>` for this post. Make it an ORIGINAL composition every week: change the hero (an inline SVG
     diagram, a terminal window, a chart, a before/after, a flow, big numbers…), the layout (grid, list,
     steps, versus, timeline) and the accent colours (override `--hl1/--hl2/--hl3`, `--glow*`). Must have:
     a strong 2-3 line headline, a short subtitle, 4-8 items with real commands/facts, a hand-written
     note or two, a callout, the closing question and a "guárdalo"-style sticker, and the author line
     (`.author`, name and role from profile.md). Icons are inline SVG (24×24 stroke paths): never emoji.
     Big, readable text (≥ 20 px) and fill the canvas.
  3. Render it and LOOK at it: `cli.js render-html data/designs/<name>.html --out data/media/<name>.png`.
     Fix every warning it prints (overflow, emoji, empty space) — the warnings are text and cheap, so
     clear them all before looking. Then open the PNG once and check it like a designer: nothing
     overlapping or cut, spacing even, the headline readable at thumbnail size. Fix and look again at
     most once more (each look at a picture costs tokens).
  4. In the post: `"images": ["media/<name>.png"]`, `"alt_texts": ["Infografía: …all its text…"]`,
     tag `formato-imagen`.
  If you cannot render here (no Chrome), give the post `"render": { "kind": "html", "file":
  "designs/<name>.html", "output": "media/<name>" }` instead and the cloud draws it (GitHub's runners
  have Chrome) — but always try to render and look first.
  For a step-by-step framework you may make a `carousel` instead (6-9 slides): `{ "kind": "carousel",
  "slides": [{ "title", "body" }, …], "output": … }` as `render` and set `document_title`.
  Optional, only if the user set an image-AI key (`GEMINI_API_KEY` or `CLOUDFLARE_*` secrets): kinds `ai`,
  `poster` and `infographic` with `image_prompt` (see the plugin's linkedin-growth skill). Never required.
- Check facts: real commands, real tool names, no invented numbers.
- Format experiment (while `data/experiment.json` exists and says `"status": "running"`): each week
  publish one cheat-sheet as a `carousel` (tag `formato-carrusel`) and one as a single image — HTML design — (tag
  `formato-imagen`), on comparable topics and on the same weekday/time across weeks. When both tags
  have at least `min_posts_each` posts older than 7 days, compare median impressions in `cli.js report`
  (by_tag only), write the winner and the numbers to `data/experiment.json` (`"status": "done"`) and add a
  `works` lesson with that evidence; from then on use the winner for cheat-sheets.
- Each post: hook < 140 chars, short lines, plain text (no markdown `**`), ≤3 hashtags, a specific
  closing question. The post must stand on its own: no `first_comment` and no `follow_up_comment` —
  the user does not comment on their own posts, only replies to people (unless `cli.js` settings show
  `"self_comments": true`). No links unless the link is the point of the post.
- Write all posts to `data/next-week.json` as an array of objects:
  `{ "text", "publish_at", "images": ["media/…png"] (or "render": { … }), "document_title" (carousels), "alt_texts": ["…"] (images),
     "tags": ["pillar"] }` — paths relative to `data/`.
- Queue them: `cli.js schedule data/next-week.json --min-score 85`. If a post is refused (score,
  duplicate, missing file), rewrite it and try again. Then delete `data/next-week.json`.

## 4. Save and report
- Commit inside the data repo as the repository owner (`git -c user.name=<owner>
  -c user.email=<owner>@users.noreply.github.com commit`), message `autopilot: plan week of <date>` (include `data/designs/` and `data/media/`),
  and push (pull --rebase first). No co-author lines.
- If profile.md says `review` or `veto`, write the plan to `data/PLAN.md` (each post, its time and
  first lines) so the user can edit or delete entries in `data/queue.json` before they go out.
- End with a short summary: the posts, their times, and why each topic was chosen (cite the lesson or
  number). Then a "What I learned" part of 3 lines max from INSIGHTS.md (best topic, best day/hour or
  the state of the hour test, one thing to avoid), plus any lesson or setting you changed. If
  `data/analytics.json` → `imported_at` is over 30 days old, add one line asking the user to upload a
  new LinkedIn export to `data/inbox/` (it is the only manual step).
