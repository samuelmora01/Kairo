---
name: cloud
description: Turn on the 24/7 cloud autopilot in one go — creates the user's private GitHub repository, stores the secrets with the GitHub CLI, installs the workflow (GitHub Actions publishes the queue every 20 minutes, no computer needed), creates the scheduled Claude tasks (weekly writer, job hunter), makes sure their network allows www.linkedin.com, and ends with an "all green" check. Use for "make it run by itself", "without my computer", "autopilot in the cloud".
---

# Cloud autopilot — one command, ends all green

Work in the user's language. Do every step yourself when you have the tools; ask the user only for what only they can do (log in to GitHub, approve a prompt). Never put the token or any secret in the chat or in a file of the repo.

1. **Check what exists.** `linkedin_status`: connected? (Not connected is fine: the queue simply waits until they connect.) `gh auth status` (if `gh` is missing or logged out: ask them to install https://cli.github.com and run `gh auth login` in their terminal, or fall back to the manual steps at the end).
2. **Private repository.** Default name `<their GitHub user>/linkedin-autopilot-data`. If it does not exist: `gh repo create <owner>/linkedin-autopilot-data --private --clone` (in a Claude cloud session without `gh`: create it with `gh api user/repos -f name=linkedin-autopilot-data -F private=true` and attach it with `add_repo`). It must be **private**: it holds their history.
3. **Fill it.** `linkedin_init_cloud` with the clone's path, `owner/name` and their timezone (workflow, `WEEKLY_WRITER.md`, `JOB_HUNTER.md`, README, a copy of profile/lessons/history/voice — never the token; it also remembers the repo locally so renewals update its secret). Commit as the repository owner and push.
4. **Secrets, without the chat.** `linkedin_doctor` with `push_secrets: "<owner/name>"` (runs `gh secret set` with the local token, its expiry date as a variable, and SMTP / image keys if they are in the environment). If `gh` is not available, tell them exactly: repo → Settings → Secrets and variables → Actions → `LINKEDIN_ACCESS_TOKEN` (and the variable `LINKEDIN_TOKEN_EXPIRES_AT`).
   Approval mode: in the cloud the default is `autopilot` (posts go out on their own; `linkedin_init_cloud` adds it to the repo's profile.md only if no mode was chosen). A mode the user already set (`review`, `veto`) is kept. Don't ask.
   Weekly email (optional, informative only) and alerts that need them (token, unrecoverable failures) use their SMTP if they have it; never ask for SMTP here — it comes up only if a job offer publishes an email. Off with `weekly_email: false` in settings.json.
5. **Scheduled tasks.** Create them with your scheduling tool (or ask the user to, at claude.ai/code → Scheduled / `/schedule`), each with the private repository attached:
   - weekly writer, e.g. Sunday evening: prompt `Follow WEEKLY_WRITER.md in <owner/name>`;
   - job hunter, only if they want a job and have a CV: Monday and Thursday early: `Follow JOB_HUNTER.md in <owner/name>`.
   Their network must allow **www.linkedin.com** (job search and token checks) and github.com: in a Claude cloud environment check it (`get_environment`) and, if it is missing, propose adding `www.linkedin.com` to the allowed hosts (the user approves it); otherwise tell them where: the environment's settings → Network. This is what blocked job searches before.
6. **All green.** `gh workflow run linkedin-autopilot.yml -R <owner/name> -f check=true` and `gh run watch` (it runs `cli.js check`: token valid, queue publishable in a dry run, pictures, LinkedIn Jobs reachable, email test if configured). Locally also `linkedin_doctor` with `cloud: true`. Fix any ✘ and repeat until everything is green, then run each scheduled task once ("run now") and check it could pull and push.
7. Finish in 4 lines: repo, when posts go out, what runs by itself (publishing, statistics, weekly posts, job search), and the only things left for them: replying to comments, and renewing LinkedIn access every 60 days in 1 minute (the plugin warns 7 days before; `/linkedin-autopilot:start` opens the one-step page and updates the secret; queued posts wait, none is lost).

Manual fallback (no `gh`): the steps returned by `linkedin_init_cloud` (`next_steps`).
