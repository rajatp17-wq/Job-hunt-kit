# Job kit

Daily job discovery and scoring in your own Google account. See `INSTALL.md`.

- `src/` shared TypeScript core, Apps Script adapter (`gas.ts`, `page.ts`) and CLI
- `dist/` prebuilt Apps Script bundle and CLI
- `skills/`, `AGENTS.md` agent instructions

Develop: `npm install && npm test && npm run typecheck`. Live check: `npm run smoke`.
Add a model provider by implementing `Provider` in `src/model.ts`.

## Privacy
This repo holds code only. The CLI keeps personal files outside the checkout: `/cursor/stores/self/job-kit-data` in Grok Build, `~/.job-kit` elsewhere, or `JOBKIT_DATA`. `node dist/jobkit.mjs data` prints the path. `.gitignore` is only a backup, so never commit personal data or put it in PRs or issues.

The Google Sheet is the source of truth for rules. `pull-prefs`, `diff-prefs` and `push-prefs --confirmed` sync an editable `preferences.md` in that directory.

## Tuning without code changes
- Users edit preferences in the `Settings` tab of the private spreadsheet. Layout: `skills/job-decisions/SKILL.md`.
- Users: `strongScore`, `okayScore`, `scoringNotes`, `maxStrong`, `minBriefing`, `maxWorthALook`, `maxPerCompany`, `languages`, `locationAliases` (`alias=place`) and `seniorityWords` (`word=level`) in their rules.
- Maintainers: edit `defaults.json` on `main`. Installs read it once a day as data. `boards` replaces the built-in directory; the other lists add to built-in ones. Invalid files are ignored. Users opt out with `"sharedDefaults": false` in settings.
- Exchange rates are fetched daily, with the last good or built-in rates as fallback. [Rates By Exchange Rate API](https://www.exchangerate-api.com).

## Scoring
The model scores against an anchored rubric and separately reports level fit, a missing required language and missing must-have skills. Code excludes roles that are clearly off level, require a missing language, or lack two or more must-haves. One missing must-have or a slight level mismatch caps a role at Okay.
