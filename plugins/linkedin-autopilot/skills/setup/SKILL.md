---
name: setup
user-invocable: false
description: Guide the user step by step to connect their personal LinkedIn profile (create the free LinkedIn developer app, configure the plugin, log in) and create their content profile. Use when the user wants to connect LinkedIn, renew an expired token, or start using LinkedIn Autopilot.
---

# Connect LinkedIn

Speak in the user's language. Keep it short: the user wants to be posting in minutes. Defaults, never asked: review mode, detected timezone, 2 posts a week, automatic slots, voice learned automatically. Image-AI keys are never asked at setup. **Never ask the user to paste the token or any secret in the chat.**

First call `linkedin_status`. If it is already connected with >7 days left, skip to "Their voice".

## The easy way (default): the setup page
1. Call `linkedin_setup`. It opens a page in their browser (give them the URL too, in case it did not open). The **profile comes first** (they can upload their CV or LinkedIn profile PDF and it is filled in) and is enough to start writing posts and exporting them by hand; connecting LinkedIn is the optional second part, only for automatic publishing:
   create the free app → add 2 products → generate a token with LinkedIn's token generator and paste it there (it is checked at once and shows "Connected as …") → a 1-minute **professional profile** (profession or trade — any: developer, cleaner, architect, nurse, salesperson, accountant… —, sector, experience level, city, country, goal: personal brand / get a job / get clients, work mode wanted: remote / on-site / hybrid, language, optional topics and audience, posts per week, approval mode, timezone detected) → automatic publishing.
2. Tell them in one short message: "Follow the page; tell me when it says ¡Listo!/Done". If they get stuck, help with the step they are on (LinkedIn requires a Company Page to create the app: any page they admin works, or they create one in a minute — posts still go to their personal profile).
3. When they say done: `linkedin_status` (its `setup_page` says whether the page finished) → confirm their name. Then `linkedin_profile` (get) and tell them in 3 short lines what the plugin derived from their trade: the content pillars, the tone and the design style (and, if their goal is a job, the LinkedIn Jobs search: keywords, location, work mode). They can correct any of it with one sentence → `linkedin_profile` action `save`.
4. Offer to write their first post right away (`/linkedin-autopilot:linkedin`).

## If the page cannot be used (remote machine, no browser)
- Token: LinkedIn's OAuth Token Generator (https://www.linkedin.com/developers/tools/oauth/token-generator), scopes `openid profile email w_member_social`, then in their own terminal `node <plugin>/cli.js auth --token` and paste it there.
- Or the classic OAuth: redirect URL `http://localhost:8765/callback` in the app's Auth tab, Client ID/Secret in the plugin options (`/plugin configure linkedin-autopilot@linkedin-autopilot`; in VS Code `/plugins` → Configure options), then the user runs `linkedin-autopilot auth` in a terminal.
- Then ask the profile questions in one short message (profession or trade, sector, experience level, city and country, goal — brand / job / clients —, work mode, language) and save them with `linkedin_profile` action `save` (it writes `profile.md` with the derived pillars, tone, style and job keywords), and the timezone with `linkedin_settings`.

## The professional profile is the centre
Everything adapts to the user's trade: a nurse, a cleaner, an architect, a salesperson or a developer get different pillars, content ideas, proof, design style and job searches. Never assume tech. Examples by trade (use them, in the user's language, when you need to illustrate): *arquitecta* → before/after of projects, process, materials and costs; *auxiliar de aseo* → practical cleaning and organisation tips, reliability, safety with products, achievements; *enfermera* → verified prevention tips, the real shift, human care; *vendedor* → objections, client stories, results; *contador* → taxes explained with the official source; *desarrollador* → tested commands and cheat-sheets.

The token lasts **60 days** (LinkedIn gives self-serve apps no refresh token): renewing = run the setup page again and paste a new token (1 minute). The plugin warns 7 days before.

## Their voice (optional, big quality boost)
If they have posted before: LinkedIn → Settings → Data privacy → **Get a copy of your data** → tick **Posts** → request. LinkedIn emails a zip (minutes to a day). They unzip it and give you the folder path → `linkedin_import_archive`. This creates `voice-samples.md` and lets the duplicate check know their old posts.

## Automatic publishing (if they unticked it on the page)
With their OK, call `linkedin_install_scheduler` (cron on macOS/Linux, Task Scheduler on Windows, every 10 min; survives plugin updates). The computer must be on (asleep is fine on most systems once it wakes) — if it was off, late posts are moved to the next good slot instead of going out at odd hours.

Finish with `linkedin_doctor` (everything ✔) and offer `/linkedin-autopilot:linkedin`.
