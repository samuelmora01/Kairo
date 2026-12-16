---
name: job-hunt
user-invocable: false
description: Find real job offers that fit the user's CV, write a specific application for each one and send it by email with the CV attached (or leave it ready for the user to apply in the portal). Use when the user wants to look for a job or send CVs.
argument-hint: "[role or preferences, e.g. QA tester remoto en español]"
---

# Job hunt: find offers and send applications

Work in the user's language. Quality over volume: 3-8 well-matched applications a week beat 50 generic ones, and nothing ever goes to the same company twice.

## 0. Once: the CV and the search profile
1. `linkedin_job_application` with `action: "list"` shows the config. If there is no CV: ask the user for it (PDF), copy it into `<data>/jobs/` with a clean name (`CV - Full Name.pdf` / `Hoja de vida - Nombre Apellido.pdf`, never "final", "actualizada", "v2"), then `action: "config"`, `cv: "jobs/<file>"`, `name: "<Full Name>"`.
2. Read the CV once and save `<data>/jobs/cv-summary.md` (≤ 1,500 characters, facts only: roles, dates, skills, tools, education, languages, links); from then on read the summary, not the PDF. If `<data>/jobs/profile.md` does not exist, write it with the user: target roles (from the CV, e.g. QA tester, QA automation, junior developer), seniority, modality (remote / hybrid / on-site + city), languages, countries, salary floor if they gave one, companies or sectors to avoid. Keep it short; update it when the user corrects you.
3. Sending by email needs the secrets/env `SMTP_USER` (their address) and `SMTP_PASSWORD`. For Gmail this is an **app password** (2-step verification on, then https://myaccount.google.com/apppasswords) — never their normal password; if they paste a normal password, tell them not to and to change it. Without it the applications wait in `jobs/PENDIENTES.md` to send by hand. `cli.js smtp-test` checks it.

## 1. Find offers (WebSearch / WebFetch)
- Search job boards and company career pages for the profile's roles, modality and language, posted in the last ~3 weeks (elempleo, Computrabajo, Indeed, LinkedIn Jobs, Get on Board, Torre, Lever, Workable, Greenhouse boards, company "trabaja con nosotros" pages…). Open each offer and read it: never apply from a search snippet.
- Keep only offers that are still open, match the modality/language, and whose must-have requirements the CV mostly meets (be honest: a role that asks for 5 years when the CV has 1 is not a match).
- The email channel: use an address that the offer or the company's own careers page publishes for applications (e.g. "envía tu hoja de vida a talento@…"). Never guess addresses, never scrape personal emails, never use generic sales/support inboxes.
- Otherwise the channel is `portal` with the offer url: the user applies there in a minute with the letter you wrote.

## 2. Write each application
- Subject: `Postulación <Rol> — <Nombre Apellido>` (or the reference the offer asks for).
- Body, 120-250 words, plain text, in the offer's language: greeting (the recruiter's name if the offer gives it), the exact role and where it was seen, 2-3 concrete matches between the offer's requirements and the CV (tools, tasks, projects), one line on why this company, availability, a polite close, signature with name, phone and GitHub/LinkedIn from the CV, and "Adjunto mi hoja de vida."
- Only claim what the CV says. No invented years, tools, titles or numbers. No placeholders left.
- `linkedin_job_application` with `company, role, channel, to | url, subject, body, match` (why it fits). It refuses duplicates and placeholders: fix and retry, or skip the offer.

## 3. Sending and follow-up
- Email applications are sent by the scheduler (GitHub Actions in the cloud, or `cli.js jobs-send`): at most `daily_limit` (5) per day, one every ≥ 25 min, working days 08:00-18:00 in the user's timezone. Never send them all at once yourself.
- Show the user what was queued (company, role, channel) and where `jobs/PENDIENTES.md` lists the portal ones.
- When the user tells you about an answer: `action: "update"`, `status: "interview" | "rejected" | "applied"`. Use what gets interviews to refine `jobs/profile.md`.
