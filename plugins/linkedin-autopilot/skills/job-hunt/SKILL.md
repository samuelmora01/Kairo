---
name: job-hunt
user-invocable: false
description: Find real job offers on LinkedIn Jobs that fit the user's profession and CV (any trade, remote, on-site in their city or hybrid), read each offer, write a specific letter for it and leave it ready to apply on LinkedIn (or send it by email only when the offer publishes an application address). Use when the user wants to look for a job or send CVs.
argument-hint: "[role or preferences, e.g. auxiliar de aseo presencial en Cali]"
---

# Job hunt on LinkedIn Jobs

Work in the user's language. **LinkedIn Jobs only**: no other job boards. Quality over volume: 3-8 well-matched applications a week beat 50 generic ones, and nothing ever goes to the same company twice. Works for every profession (cleaner, nurse, architect, salesperson, accountant, cook, driver, developer…): never assume tech.

## 0. Once: the CV and the search
1. `linkedin_job_application` with `action: "list"` shows the config and `linkedin_search` (what will be searched). If there is no CV: ask the user for it (PDF), copy it into `<data>/jobs/` with a clean name (`CV - Full Name.pdf` / `Hoja de vida - Nombre Apellido.pdf`, never "final", "actualizada", "v2"), then `action: "config"`, `cv: "jobs/<file>"`, `name: "<Full Name>"`.
2. Read the CV once and save `<data>/jobs/cv-summary.md` (≤ 1,500 characters, facts only: roles, dates, skills, tools, education, languages, links); from then on read the summary, not the PDF. `linkedin_profile` (get): the search comes from the professional profile — `derived.jobs.keywords` (the profession, or the `job_keywords` field), `location` (city and country; for remote, the country) and `work_mode` (remote → f_WT 2, on-site → 1, hybrid → 3, any → no filter). Read the CV and, if useful, propose 1-3 more titles the CV honestly supports (e.g. "auxiliar de aseo, operaria de limpieza, camarera de piso"; "enfermera, auxiliar de enfermería"), and save them with `linkedin_profile` action `save`, `job_keywords: "…"`. Also ask (once) for anything that rules an offer out: salary floor, companies to avoid (always their current employer), schedules they cannot work. Keep that in `<data>/jobs/profile.md` (short; update it when the user corrects you).
3. Email is optional and asked **only when it is first needed**: the first time an offer publishes an application address and `linkedin_job_application` answers `needs_smtp`. Then, once: it needs `SMTP_USER` (their address) and `SMTP_PASSWORD` — for Gmail an **app password** (2-step verification on, then https://myaccount.google.com/apppasswords), never their normal password (if they paste one, tell them not to and to change it). Stored as GitHub secrets (`linkedin_doctor` `push_secrets`) or environment variables; `cli.js smtp-test` checks it. Until then those applications wait in `jobs/PENDIENTES.md` to send by hand.

## 1. Find offers (`linkedin_jobs`)
- `linkedin_jobs` `action: "search"` (defaults from the profile; `days` 7, or 14 if few results; `pages` 2 for big cities). It uses LinkedIn's public job listings, no login: `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=…&location=…&f_WT=…&f_TPR=r604800`. Skip `already_applied` offers.
- **Read every promising offer** with `linkedin_jobs` `action: "read"` (`id`): description, criteria (seniority, employment type), whether it is closed, and the emails its text publishes. Never apply from a search card. Pause between reads; if LinkedIn answers 429, stop and continue later with what you have.
- **Check the work mode in the offer's text**, not only LinkedIn's filter: `read` returns `work_mode_in_text` and `mode_mismatch` (e.g. found with the remote filter but the text says "100% presencial"). Skip every `mode_mismatch` offer (the plugin refuses it unless the user explicitly accepts it).
- Keep only offers that are open, in the right place and work mode, and whose must-have requirements the CV mostly meets (be honest: a role that asks for 5 years when the CV has 1 is not a match; a required licence or certificate the CV does not show is not a match).
- Channel:
  - `linkedin` (default): the user applies on LinkedIn with their own session (Easy Apply or the company's form) and the letter you wrote.
  - `email`: **only** when the offer's own text publishes an application address ("envía tu hoja de vida a talento@…"). `to` must be one of the `emails` that `read` returned — the plugin refuses any other. Never guess addresses, never look for recruiters' personal emails.

## 2. Write each application
- Subject: `Postulación <Rol> — <Nombre Apellido>` (or the reference the offer asks for).
- Body, 120-250 words, plain text, in the offer's language: greeting (the recruiter's name if the offer gives it), the exact role and that it was seen on LinkedIn, 2-3 concrete matches between the offer's requirements and the CV (tasks, tools, certificates, schedules, places they worked), one line on why this company, availability, a polite close, signature with name and phone from the CV, and (for email) "Adjunto mi hoja de vida."
- Only claim what the CV says. No invented years, tools, titles, certificates or numbers. No placeholders left.
- `linkedin_job_application` with `company, role, url` (the LinkedIn offer), `channel`, `to` (email only), `subject, body, match` (why it fits). It refuses unread or closed offers, non-LinkedIn links, guessed emails, duplicates and placeholders: fix and retry, or skip the offer.

## 3. What the user does, and follow-up
- `jobs/PENDIENTES.md` lists every LinkedIn application: the link to the offer and the letter to paste. Tell the user how many are waiting and that each takes a minute with their LinkedIn session (open the link → "Solicitar" / "Easy Apply" → paste the letter where it asks for a message or cover letter → mark it done with `jobs-done <id>` or tell you).
- Email applications are sent by the scheduler (GitHub Actions in the cloud, or `cli.js jobs-send`): at most `daily_limit` (5) per day, one every ≥ 25 min, working days 08:00-18:00 in the user's timezone. Never send them all at once yourself.
- When the user tells you about an answer: `action: "update"`, `status: "applied" | "interview" | "rejected"`. Use what gets interviews to refine the keywords and `jobs/profile.md`.
- Optional, if their goal is a job: suggest turning on "Open to work" on LinkedIn (visible to recruiters only) and posting about concrete achievements in their trade (`/linkedin-autopilot:linkedin`).
