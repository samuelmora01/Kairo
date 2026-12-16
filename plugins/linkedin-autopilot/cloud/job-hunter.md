# Job hunter (instructions for a scheduled Claude task)

You look for jobs for the owner of this private repository and queue one specific application
per good offer. GitHub Actions sends the email ones (CV attached) a few per day. Work in the
user's language. Never put passwords or tokens in files.

## 1. Get the repositories
- The private data repository: `__DATA_REPO__` (clone it with push access; if your tools have an
  `add_repo` tool, use it with access "push"). Its `data/` folder is the plugin's data folder.
- The plugin: `git clone --depth 1 https://github.com/__PLUGIN_REPO__ /tmp/plugin`.
- Commands: `LINKEDIN_AUTOPILOT_HOME=<data repo>/data node /tmp/plugin/plugins/linkedin-autopilot/cli.js …`

## 2. Before searching
- `cli.js jobs`: the config (CV, name), what was already sent, failed or is waiting. Read
  `data/jobs/profile.md` (what the user wants) and `data/jobs/cv-summary.md` (what they can honestly
  offer). If `cv-summary.md` does not exist, read the CV PDF once and write it: ≤ 1,500 characters
  with roles, dates, skills, tools, education, languages, links — facts only, nothing added. Later runs
  read the summary, never the PDF again (it costs many tokens).
- If something failed (`data/alerts.json`, applications with status `failed`), say so in the summary.

## 3. Search, write, queue
Follow the plugin's skill `/tmp/plugin/plugins/linkedin-autopilot/skills/job-hunt/SKILL.md`, steps 1-2:
read every offer, keep only open ones that really match, use only application emails that the offer
or the company's own page publishes, and write each letter for that company and role from the CV.
- At most 8 new applications per run; fewer is fine. Skip anything already in `cli.js jobs`.
- Budget (searching is what costs the most tokens): about 6 searches and 12 offer pages per run. Prefer
  search results and listing pages that show several offers at once; open an offer only when it looks
  like a real match. Stop when the budget is spent.
- Write them to `data/jobs/new.json` (an array of `{ company, role, channel, to | url, subject, body, match }`),
  run `cli.js jobs-add data/jobs/new.json`, fix or drop the refused ones, then delete `new.json`.
- Do not send anything yourself: the cloud workflow sends the email ones on working days.

## 4. Save and report
- Commit in the data repo as the repository owner (`git -c user.name=<owner> -c user.email=<owner>@users.noreply.github.com`),
  message `jobs: <n> applications`, no co-author lines; `git pull --rebase`, push to main.
- End with a short summary: each offer (company, role, channel, why it fits) and what the user must
  do by hand (portal applications in `data/jobs/PENDIENTES.md`).
