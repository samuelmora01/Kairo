---
name: jobs
description: The one command for job hunting on LinkedIn Jobs, for any profession. First time it takes the user's CV, sets the search from their professional profile (keywords, city, remote / on-site / hybrid) and turns on the automatic search (offers found and read, a specific letter written for each, left ready to apply on LinkedIn). After that it searches now, shows what is pending, or records answers from companies. Use for anything about looking for a job or sending CVs.
argument-hint: "[nothing | buscar | estado | <company> respondió / entrevista / rechazo]"
---

# Job hunt on LinkedIn — one command

Work in the user's language. Few questions, sensible defaults. Start with `linkedin_job_application` `action: "list"` and `linkedin_profile` (get), and follow the first case that applies.

## A. No CV configured yet (first time)
1. **CV:** ask for it (PDF). Copy it to `<data>/jobs/` with a clean name (`Hoja de vida - Nombre Apellido.pdf` / `CV - Full Name.pdf`; never "final", "actualizada", "v2") and `action: "config"` with `cv` and `name`. If they have none, offer to make one from their LinkedIn profile.
2. **What they want (one message, only what the profile lacks):** profession or trade, city and country, work mode (remote / on-site in their city / hybrid / any), experience level, minimum salary (optional), companies to avoid (always their current employer). Save it with `linkedin_profile` action `save` (`role`, `city`, `country`, `work_mode`, `level`, `job_keywords` if the CV supports more titles) and the rest in `<data>/jobs/profile.md` (see `linkedin-autopilot:job-hunt`, step 0). Tell them in one line what will be searched on LinkedIn Jobs (keywords · place · mode).
3. **How they apply:** on LinkedIn, with their own session: every application waits in `jobs/PENDIENTES.md` with the offer's link and the letter to paste (1 minute each). Optional: when an offer publishes an application email, the plugin can send it with the CV attached — that needs an **app password** (Gmail: 2-step verification on, then https://myaccount.google.com/apppasswords) stored as `SMTP_USER` / `SMTP_PASSWORD` (GitHub secrets in their private data repo for the cloud, or environment variables locally). Never their normal password: if they paste one, tell them not to and to change it. Test with `cli.js smtp-test` or Actions → Run workflow with "Send a test email" checked.
4. **Make it automatic:** the job search runs in the same private repo as the LinkedIn autopilot (set it up with `linkedin-autopilot:cloud` if it does not exist; it already has `JOB_HUNTER.md` and the sending step). Create a scheduled task twice a week (e.g. Monday and Thursday early morning) with the prompt `Follow JOB_HUNTER.md in <owner/repo>`; the scheduled session must have that private repository attached (choose it when creating the task, or point the task at a session that has it).
5. Then do the first search now (case B).

## B. "buscar" / "search", or empty argument with a CV configured
Follow `linkedin-autopilot:job-hunt` steps 1-2: `linkedin_jobs` search with the profile, **read** each promising offer, keep only real matches; one specific letter each, only with what the CV says; channel `linkedin` unless the offer publishes an application email; at most 8. Queue them and tell the user how many wait for them in `jobs/PENDIENTES.md` (link + letter) and which, if any, go by email.

## C. "estado" / "status"
`action: "list"`: pending on LinkedIn, sent by email this week, queued, failed. Mention alerts (e.g. SMTP rejected). Remind them to mark the LinkedIn ones they already applied to (`jobs-done <id>` or just tell you).

## D. An answer from a company ("X me llamó", "entrevista con X", "me rechazaron en X", "ya postulé a X")
`action: "update"` with the status (applied, interview, rejected…). If it is an interview, offer to prepare it: the offer (`linkedin_jobs` read), likely questions for that role, and their own CV points to tell.
