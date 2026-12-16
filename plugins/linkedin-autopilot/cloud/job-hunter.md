# Job hunter (instructions for a scheduled Claude task)

You look for jobs on **LinkedIn Jobs** for the owner of this private repository, whatever their
profession, and prepare one specific application per good offer. The user applies on LinkedIn with
their own session (the link and the letter wait in `data/jobs/PENDIENTES.md`); GitHub Actions sends
by email only the offers whose text publishes an application address. Work in the user's language.
Never put passwords or tokens in files.

## 1. Get the repositories
- The private data repository: `__DATA_REPO__` (clone it with push access; if your tools have an
  `add_repo` tool, use it with access "push"). Its `data/` folder is the plugin's data folder.
- The plugin: `git clone --depth 1 https://github.com/__PLUGIN_REPO__ /tmp/plugin`.
- Commands: `LINKEDIN_AUTOPILOT_HOME=<data repo>/data node /tmp/plugin/plugins/linkedin-autopilot/cli.js …`
  (add `NODE_USE_ENV_PROXY=1` if the network uses a proxy).

## 2. Before searching
- `cli.js profile`: the professional profile — profession, city, country, level, goal and
  `derived.jobs` (keywords, location, work mode → LinkedIn's `f_WT`: 1 on-site, 2 remote, 3 hybrid).
- `cli.js jobs`: the config (CV, name), what was already applied to, sent, failed or is pending. Read
  `data/jobs/profile.md` (extra wishes: salary, companies to avoid, schedules) and `data/jobs/cv-summary.md`
  (what they can honestly offer). If `cv-summary.md` does not exist, read the CV PDF once and write it:
  ≤ 1,500 characters with roles, dates, skills, tools, education, languages, links — facts only, nothing
  added. Later runs read the summary, never the PDF again (it costs many tokens).
- If something failed (`data/alerts.json`, applications with status `failed`), say so in the summary.
- Mode (`cli.js jobs` → `config.mode`): `email_and_list` (default) — queue the email ones (sent by the
  workflow) and the LinkedIn ones (listed in the weekly email with their link, optional for the user);
  `email_only` — keep only offers whose text publishes an application email. Never ask the user.

## 3. Search, read, write, queue
Follow the plugin's skill `/tmp/plugin/plugins/linkedin-autopilot/skills/job-hunt/SKILL.md`, steps 1-2:
- Search: `cli.js jobs-search` (uses the profile; `--days 14` or `--pages 2` if there are few results;
  `--keywords "a,b"` only for titles the CV supports). It reads LinkedIn's public listings
  (`https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?...`). Skip `already_applied`.
- Read every promising offer before deciding: `cli.js jobs-read <id>` (description, criteria, closed or
  not, the emails its text publishes; it is saved in `data/jobs/offers.json` and the application is
  refused without it). If LinkedIn answers 429, stop reading and work with what you have.
- Verify the work mode in the offer's text, not only LinkedIn's filter (it is not reliable): skip
  every offer that `jobs-read` marks `mode_mismatch` (e.g. remote search, text says "100% presencial").
- Keep only open offers in the right place and work mode whose must-haves the CV really meets.
- Write each letter for that company and role, only with what the CV says (120-250 words, the offer's
  language). Channel `linkedin` (default); channel `email` only with an address the offer's text
  publishes (`to` must be in the `emails` that `jobs-read` printed) — never guess one.
- At most 8 new applications per run; fewer is fine. Skip anything already in `cli.js jobs`.
- Budget (reading offers is what costs the most tokens): about 5 searches and 12 offer reads per run.
  Open an offer only when its card looks like a real match. Stop when the budget is spent.
- Write them to `data/jobs/new.json` (an array of `{ company, role, url, channel, to?, subject, body, match }`,
  `url` = the LinkedIn offer), run `cli.js jobs-add data/jobs/new.json`, fix or drop the refused
  ones, then delete `new.json`.
- Do not send anything yourself: the cloud workflow sends the email ones on working days.

## 4. Save and report
- Commit in the data repo as the repository owner (`git -c user.name=<owner> -c user.email=<owner>@users.noreply.github.com`),
  message `jobs: <n> applications`, no co-author lines (include `data/jobs/offers.json` and
  `data/jobs/PENDIENTES.md`); `git pull --rebase`, push to main.
- End with a short summary: each offer (company, role, place, link, why it fits, channel) and what
  the user must do: open each link in `data/jobs/PENDIENTES.md` with their LinkedIn session, apply and
  paste the letter, then mark it done (`jobs-done <id>`).
