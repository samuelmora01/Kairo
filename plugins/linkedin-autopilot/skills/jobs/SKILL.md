---
name: jobs
description: The one command for job hunting. First time it takes the user's CV, asks what job they want, sets up sending by email and turns on the automatic search (offers found, specific letters written and CVs sent a few per day on their own). After that it searches now, shows what was sent, or records answers from companies. Use for anything about looking for a job or sending CVs.
argument-hint: "[nothing | buscar | estado | <company> respondió / entrevista / rechazo]"
---

# Job hunt — one command

Work in the user's language. Few questions, sensible defaults. Start with `linkedin_job_application` `action: "list"` and follow the first case that applies.

## A. No CV configured yet (first time)
1. **CV:** ask for it (PDF). Copy it to `<data>/jobs/` with a clean name (`Hoja de vida - Nombre Apellido.pdf` / `CV - Full Name.pdf`; never "final", "actualizada", "v2") and `action: "config"` with `cv` and `name`. If they have none, offer to make one from their LinkedIn profile.
2. **What they want (one message):** roles, remote / hybrid / on-site + city, language, seniority, countries, minimum salary (optional), companies to avoid (always their current employer). Read the CV and propose the roles yourself; write `<data>/jobs/profile.md` (see `linkedin-autopilot:job-hunt`, step 0).
3. **Sending by email:** they need an **app password** (Gmail: 2-step verification on, then https://myaccount.google.com/apppasswords), stored as `SMTP_USER` / `SMTP_PASSWORD` — as GitHub secrets in their private data repo for the cloud, or as environment variables locally. Never their normal password: if they paste one, tell them not to and to change it. Then run a test (`cli.js smtp-test`, or Actions → Run workflow with "Send a test email" checked).
   Without it everything still works: applications wait in `jobs/PENDIENTES.md` ready to send by hand.
4. **Make it automatic:** the job search runs in the same private repo as the LinkedIn autopilot (set it up with `linkedin-autopilot:cloud` if it does not exist; it already has `JOB_HUNTER.md` and the sending step). Create a scheduled task twice a week (e.g. Monday and Thursday early morning) with the prompt `Follow JOB_HUNTER.md in <owner/repo>`; the scheduled session must have that private repository attached (choose it when creating the task, or point the task at a session that has it).
5. Then do the first search now (case B).

## B. "buscar" / "search", or empty argument with a CV configured
Follow `linkedin-autopilot:job-hunt` steps 1-2: real, open offers that match profile.md; only application emails the offer or company publishes; one specific letter each, only with what the CV says; at most 8. Queue them and tell the user what was queued and what is waiting for them in `jobs/PENDIENTES.md`.

## C. "estado" / "status"
`action: "list"`: sent this week, queued, failed, portal applications pending. Mention alerts (e.g. SMTP rejected).

## D. An answer from a company ("X me llamó", "entrevista con X", "me rechazaron en X")
`action: "update"` with the status (interview, rejected, applied…). If it is an interview, offer to prepare it: the offer, likely questions for that role, and their own CV points to tell.
