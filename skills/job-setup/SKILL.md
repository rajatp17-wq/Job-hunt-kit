---
name: job-setup
description: Set up the job kit with a user, from profile and preferences to a live daily run.
---
# Setup

Keep personal data in the private data directory (`node dist/jobkit.mjs data`). Never commit it, put it in a PR, or put it in a GitHub issue.
Save progress to `$DATA/setup.json` so the user can resume.
The kit can run in the user's existing agent workspace or a new one. Use the one they opened unless they ask to move.

1. **Profile.** Read the CV or pasted LinkedIn text. Draft a 2–4 sentence summary without contact details or confidential figures. Get approval.
2. **Preferences.** Confirm titles, seniority (`intern junior mid senior lead director executive`) and locations. Optionally ask about remote work, work authorisation, minimum pay, exclusions and target companies. Put soft preferences and nuanced exclusions in `guidance`.
3. **Config.** Write `$DATA/config.json` using `config.example.json`. Titles match as phrases. Add watch-list `boards` as `{kind, slug, company}` for greenhouse, lever or ashby (slug from the board URL). For an existing tracker add `"tracker": {"sheetId", "tab", "columns"?, "statuses"?}`. Validate with `node dist/jobkit.mjs check config.json`.
4. **Install.** Walk the user through `INSTALL.md` one step at a time.
5. **Alerts.** If they have no LinkedIn alerts, suggest up to five searches and explain how to save each as an alert.
6. **Connect.** After the user stores the secrets, run `status`, then `pull-prefs` to create `$DATA/preferences.md`. With approval, create one daily timer 90 minutes after the scheduled hour.
7. Leave shadow mode on until the user has reviewed a few briefings.
