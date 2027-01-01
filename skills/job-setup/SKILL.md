---
name: job-setup
description: Set up the job kit with a user, from profile and preferences to a live daily run.
---
# Setup

Follow `AI-SETUP.md` in this repo. It covers the right Gmail, the copy of the sheet, the draft from the CV, the tracker and the checks. Do what you can with your own Gmail, Drive and Sheets access, and ask only for what you cannot find.

Never commit personal data, put it in a PR, or put it in a GitHub issue.

## Settings through the CLI
Without Sheets access, keep drafts in the private data directory (`node dist/jobkit.mjs data`):
- Write `config.json` there from `config.example.json` and validate it with `node dist/jobkit.mjs check config.json`. Titles match as phrases. A title without a level, such as "Product Manager", passes the filter and the model judges its scope, so do not add `mid` only for that.
- `workAuth` lists the countries where the user needs no visa: `[]` for none, `null` when the question does not apply.
- State a gap in the profile as "No experience with X" only when it should rule roles out.

## Connect this agent (optional)
See "Connect an agent" in `INSTALL.md`. After the user stores the secrets, run `status`, then `pull-prefs`. With approval, create one daily timer 90 minutes after the run time.
