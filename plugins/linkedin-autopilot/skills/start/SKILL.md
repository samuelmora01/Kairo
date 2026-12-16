---
name: start
description: The single entry point. Works out where the user is (profile, first post, LinkedIn connection, renewal, automatic publishing, job search) and offers only the next step — nothing is required up front: posts can be written and downloaded to paste by hand without connecting anything. Use for "start", "empezar", "configurar", "what now", or when the user is new or unsure.
argument-hint: "[nothing | a CV / LinkedIn PDF path | an idea for a post]"
---

# Start — one step at a time

Work in the user's language. Never list every option: offer the ONE next step, with sensible defaults (review mode, detected timezone, 2 posts a week, automatic slots, voice learned automatically). Ask something only when it is needed now.

1. `linkedin_status` → read `next_step` (and alerts). If `$ARGUMENTS` is a file (PDF/CV) or an idea, jump to the matching step below.
   **"activar" / "activate" / "todo" / "everything"** = the one-step activation: profile (from their PDF) → connect LinkedIn → `linkedin-autopilot:cloud` (repo, secrets, workflow, scheduled tasks, www.linkedin.com allowed) → all-green check, in one go, asking only for what only they can do (the PDF, pasting the token on the page, `gh auth login`). In the cloud it publishes on its own by default (approval `autopilot`, unless profile.md already says otherwise), writes the week without asking for ideas, emails a weekly summary only if they set SMTP, and contacts them only when something needs them (token renewal every 60 days, a failure it could not fix).
2. Follow the step whose id is `next_step.id`:
   - **profile** — ask for their CV or their LinkedIn profile as PDF (LinkedIn → their profile → More → Save to PDF). With a file: `linkedin_profile` `action: "from_file"` → show in 2 lines what was found (profession, city, level, job keywords) and ask ONLY the missing fields (usually goal — brand / job / clients — and work mode) in one message; then `action: "save"`. No file → the setup page (`linkedin_setup`; the profile comes first there and connecting is optional) or 4 quick questions (profession, city and country, goal, work mode). Then tell them in 3 lines what was derived (pillars, tone, design style).
   - **first_post** — "Give me an idea or I propose 3 from your trade." Follow `linkedin-autopilot:post`; when it is approved and they are not connected, `linkedin_publish_post` saves it with `export_only` (folder with post.txt + the picture) and tells them how to paste it. Voice: default **auto** (it learns from what they publish and from their edits). Offer once, without insisting: "if you want, paste 2-3 of your posts so I copy your style" (`linkedin_profile` `action: "voice"`, `voice_action: "add_samples"`) or the full LinkedIn export (`linkedin-autopilot:train`).
   - **renew** — `linkedin_setup` with `renew: true` (one step; with the cloud set up it also updates the GitHub secret). Queued posts wait; none is lost.
   - **connect** (optional) — explain in one line that it is only to publish on its own, then `linkedin-autopilot:setup`.
   - **auto_publishing** (optional) — `linkedin-autopilot:cloud` (recommended: works with the computer off) or `linkedin_install_scheduler`.
   - **jobs** (optional) — `/linkedin-autopilot:jobs`.
   - none left → a 4-line status (connected as, next posts, last results, alerts) and `linkedin_doctor` `fix: true` if anything is wrong.
3. After finishing a step, mention the next one in one sentence ("Next, when you want: …") and stop. Image-AI keys and email (SMTP) are never asked here: email only when a job offer publishes an address.
