---
name: job-setup
description: Set up the job kit with a user, from profile and preferences to a live daily run.
---
# Setup

Keep personal data in the private data directory (`node dist/jobkit.mjs data`). Never commit it, put it in a PR, or put it in a GitHub issue.
Save progress to `$DATA/setup.json` so the user can resume.
The kit can run in the user's existing agent workspace or a new one. Use the one they opened unless they ask to move.

1. **Profile.** Read the CV or pasted LinkedIn text. Draft a short summary (up to about 1,500 characters) covering experience, main skills and education, without contact details or confidential figures. State a gap as "No experience with X" only when it should rule roles out. Get approval.
2. **Preferences.** Confirm titles, seniority (`intern junior mid senior lead director executive`) and locations. Titles with no level, such as "Product Manager", pass the filter and the model judges their scope, so don't add `mid` just to include them.
   Ask: "Which countries can you work in without visa sponsorship?" Put them in `workAuth` (`[]` if none, `null` if they skip the question or never need sponsorship). Keep visa rules out of `guidance`.
   Ask which languages they can work in and put them in `languages`. Roles that strictly require another language are excluded.
   Optionally ask about remote work, minimum pay, exclusions and target companies. Put soft preferences and nuanced exclusions in `guidance`, starting hard exclusions with "Exclude".
3. **Config.** Write `$DATA/config.json` using `config.example.json`. Titles match as phrases. Add watch-list `boards` as `{kind, slug, company}` for greenhouse, lever or ashby (slug from the board URL). For an existing tracker add `"tracker": {"sheetId", "tab", "columns"?, "statuses"?}`. Validate with `node dist/jobkit.mjs check config.json`.
4. **Install.** Walk the user through `INSTALL.md` one step at a time. With a copied spreadsheet, the form in **Job kit > Open Job kit** covers steps 1 to 3, so offer it first. Run `update-script` or `make-template` only when the user asks, and show the `update-script` plan before adding `--confirmed`. Afterwards, point them to the `Settings` tab of the `Job kit (private settings)` spreadsheet for later edits.
5. **Alerts.** Ask the user to open https://www.linkedin.com/jobs/jam/ and paste what it shows. Suggest up to five additions or fixes. To create one: search LinkedIn Jobs for a title and location, apply filters, turn on the **Set alert** toggle, then on that alerts page set frequency to Daily and delivery to Email.
6. **Connect.** After the user stores the secrets, run `status`, then `pull-prefs` to create `$DATA/preferences.md`. With approval, create one daily timer 90 minutes after the scheduled hour.
7. Leave shadow mode on until the user has reviewed a few briefings.
