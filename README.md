# Job kit

Daily job discovery and scoring in your own Google account. See `INSTALL.md`.

- `src/` shared TypeScript core, Apps Script adapter (`gas.ts`, `page.ts`) and CLI
- `dist/` prebuilt Apps Script bundle and CLI
- `skills/`, `AGENTS.md` agent instructions

Develop: `npm install && npm test && npm run typecheck`. Live checks: `npm run smoke` and `npm run eval`.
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
The model scores against an anchored rubric: clear targets reach Strong and solid, relevant roles reach Okay. It separately reports exclusions, level fit, a missing required language and missing must-haves.

Each of those findings needs a short quote from the posting. `src/ground.ts` checks that the quote appears there and drops findings that fail:
- Visa: only an explicit refusal or an existing-work-rights requirement excludes. Silence is neutral.
- Excluded keywords must appear in the posting and describe the role or company. Passing mentions and boilerplate are ignored. Other exclusions must trace back to `guidance` or `scoringNotes`.
- Must-haves come only from stated requirements, and count only when the profile contradicts them or they are a distinct profession or credential. Duties, preferred items, years, level and general degrees never count.

Code excludes roles that break an exclusion, are clearly off level, require a missing language, or lack two or more must-haves. The model's own reason is kept after the exclusion. One missing must-have or a slight level mismatch caps a role at Okay.

### Eval
`eval/cases.json` holds real public postings, a fictional candidate and expected outcomes. `npm test` replays canned replies offline.
- `XAI_API_KEY=... npm run eval` scores them live (about $0.05).
- `npm run eval -- --config ~/private/config.json` scores the same postings for a private candidate (`config.json` or `preferences.md` outside the repo) and prints outcomes without grading.
- `--cases <file>` uses another set in the same format. With `--config`, its `expect` values are graded.
