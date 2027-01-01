# Job kit

Finds jobs every day, scores them with AI and emails the best ones, from one Google Sheet in your own account.

**Set it up:** send this to an AI chat that is connected to your Gmail and Google Drive, such as Grok:

> Help me set up Job kit. Follow https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/AI-SETUP.md

Or follow [INSTALL.md](INSTALL.md).

## What is in this repo

- `src/` shared TypeScript core, Apps Script adapter (`gas.ts`, `page.ts`) and CLI
- `dist/` prebuilt Apps Script bundle and CLI
- `template/Job kit.xlsx` the tabs a new user starts from, built from `src/template.ts`
- `AI-SETUP.md` instructions for an AI chat that sets the kit up, built from `src/guide.ts`. The Job kit page can copy the same text
- `skills/`, `AGENTS.md` instructions for a connected agent

Develop: `npm install && npm test && npm run typecheck`. Live checks: `npm run smoke` and `npm run eval`. `test/google.ts` is a small in-memory stand-in for Google Sheets and Apps Script.

## Releasing
Bump `version` in `package.json`, run `npm test`, then merge. New users get the files from `main`, and existing ones paste the new `dist/Code.gs` (see `INSTALL.md`). Adding an OAuth scope to `src/appsscript.json` pauses every existing schedule until its owner approves it, so avoid that.

## Privacy
This repo holds code only. The CLI keeps personal files outside the checkout: `/cursor/stores/self/job-kit-data` in Grok Build, `~/.job-kit` elsewhere, or `JOBKIT_DATA`. `node dist/jobkit.mjs data` prints the path. `.gitignore` is only a backup, so never commit personal data or put it in PRs or issues.

The Google Sheet is the source of truth for rules. `pull-prefs`, `diff-prefs` and `push-prefs --confirmed` sync an editable `preferences.md` in that directory.

## Tuning without code changes
- Users edit preferences in the `Settings` tab. Rows can move, so find them by the key in column D. What each accepts is listed in `AI-SETUP.md`.
- Users: `strongScore`, `okayScore`, `scoringNotes`, `maxStrong`, `minBriefing`, `maxWorthALook`, `maxPerCompany`, `languages`, `locationAliases` (`alias=place`) and `seniorityWords` (`word=level`) in their rules.
- Maintainers: edit `defaults.json` on `main`. Installs read it once a day as data. `boards` replaces the built-in directory; the other lists add to built-in ones. Invalid files are ignored. Users opt out with `"sharedDefaults": false` in settings.
- Exchange rates are fetched daily, with the last good or built-in rates as fallback. [Rates By Exchange Rate API](https://www.exchangerate-api.com).

## Run status
- The top of the Job kit page, the **Run log** tab and the `_run` and `_next` rows show what is happening now, the next run, the last run and anything that needs attention. The log keeps the last 30 runs.
- The daily run starts within 15 minutes of the scheduled hour. A rescore or **Run now** before that hour does not replace it. **Run now** after that hour counts as the day's run.
- Each run sends an email, even when it finds nothing, with the time of the next run.
- If scoring pauses because of missing credit, a rejected key or an API outage, the kit tries one job an hour later and carries on if that works. Credit and key problems are retried up to 16 times a day, outages up to 3. Jobs keep waiting for the next daily run after that.

## AI keys
`PROVIDERS` in `src/model.ts` holds Grok, Claude, OpenAI, Gemini, DeepSeek and OpenRouter, plus `other` for any address in the OpenAI chat format. Add another by implementing `Provider`. All get the same prompt and the same answer format, and code turns the answer into the score.
- Saving a key scores one made-up job with it. A rejected key is not saved. One without credit is, because it needs no replacing.
- Keys are tried in order. A failed key is marked, the next one takes over in the same run, and jobs that were parked come back. A single job that one AI cannot score after three tries goes to the next one, and the order stays. Failed keys and idle backups are checked once a day.
- Grok reports its charge. The others report tokens, so their cost is worked out from the list prices in the code. Update those when prices change. Every call reserves its highest possible cost before it is made, and one set of limits covers all keys.
- `mode` is `cheap`, `balanced` (default) or `strong`. A key has a first-pass model (`model`) and a strong one (`strong`, default from `STRONG` in `src/model.ts`). `doubleCheck` in `src/engine.ts` scores close calls again with the first strong model that did not score them, using the same full prompt and without showing the first answer, so the second opinion is independent. Its score replaces the first, which stays in `first` and in the `double-check` column of the Jobs tab.
- A strong model that a key may not use is marked and left out, the key itself stays in use, and it is tested again each day. To add a company, give it choices, a `STRONG` entry and a `Provider`.
- `src/catalog.ts` keeps the two models the kit picks per company current: `findModels` runs weekly and when a key is added, reads the company's model list and OpenRouter's public prices, and `planModels` decides by fixed rules (same family, newer, at most 1.5 times the price). `MODEL_CHOICES` is the starting list and the fallback when a lookup fails.
- `openrouter` keys get `openrouter/auto` with a cost tier and a maximum price, so the kit does no model work for them.
- Except in `strong` mode, while the primary works, each other key from another company also scores 10 jobs that the primary just scored. The page shows how often the verdicts matched. This never changes a result.
- Each job keeps the AI, the model and the time (`reviewed by`, `model` and `reviewed at` in the Jobs tab).
- Web searches follow the same order. Grok, Claude, OpenAI, Gemini and DeepSeek keys can search, `other` keys cannot. Each key's search is tested when it is added, and a key whose search was refused is skipped and tested again each day. Without any key that can search, alert jobs that are not on a public board go to manual review.
- The timer can keep running the version that created it, so the page makes a new timer the first time it opens after an update.

## First check
`startCheck` in `src/engine.ts` tests the key, LinkedIn alerts, company pages, the tracker, a test email and the timer, and scores a few real jobs. Only the key, the email and the timer must pass before daily runs start. The rest are warnings, because someone may have no alerts yet.

## Learning
`src/learn.ts` turns answers in the To do tab, CLI decisions and tracker statuses into examples for the prompt. Once a week it looks for patterns. Score changes of up to 5 points apply by themselves and can be undone. Anything that hides jobs is only suggested, and never suggested when it would have hidden a job the user liked. It needs no extra AI calls.

## Scoring
In one call the model answers narrow questions and points at the posting. It does not give an overall score. `src/model.ts` turns those answers into a fit score, a separate chance of success, and a tier.
- Domain fit (`core`, `close`, `adjacent`, `weak`, `unrelated`) and overlap with the core work (`same`, `most`, `some`, `general`, `different`) set the base score. At default thresholds, core matches reach Strong, adjacent roles with real overlap reach Okay, and roles that share only general skills of the profession fall below Okay.
- Each AI key has its own model, picked on the Job kit page from `MODEL_CHOICES` in `src/model.ts`. The first choice of a company is the default. Prices there are list prices checked on 2027-01-01, so update them when a company changes its own. A Grok key saved before this keeps the older `model` and `reasoningEffort` settings until another model is picked.
- Optional rules, all off or neutral by default: `juniorYearsMax` (closed ranges in the posting or its title), `flexibleLeveling`, `openYearsNeedSenior`, `levelRules` (`action=note` marks a role as slightly below you and takes off 4 points, but never drops it for that alone; a closed range under `juniorYearsMax` still rejects it), `specialistGap` (`exclude` or `keep`), `languagePreference` (`required` or `strong`), `homePlaces` and `relaxedMatchPlaces`. When the location lists are set, home places skip the match bars, relaxed places need a close domain even if day-to-day work is only partial, and every other place needs a close match on both.
- Stated requirements (0-3). A notable gap costs 14 points and a clearly missing required background costs 24, and both cap the role at Okay. Such a gap needs a quoted minimum requirement for specialist experience that the profile does not cover. Otherwise it costs at most 3.
- Level fit. A slight mismatch costs 8 and caps at Okay.
- The model lists each specific minimum requirement with a quote from the posting and proof from the profile. Code counts one only when the posting states it as a must. One without any proof costs 14 points, and a partial one 3.
- An explicit preference in `guidance` or `scoringNotes` moves the score by 5, only when the model quotes the words that state it. Preferences also override the default ratings, for example to welcome other industries.

Jobs without a description top out at 76 when the title or company signals fit, and at 55 otherwise. The model is told not to guess what an unfamiliar company does. The ratings are kept on each job record and printed by the eval.

The model also reports exclusions, a missing required language and missing must-haves.

Each of those findings needs a short quote from the posting. `src/ground.ts` checks that the quote appears there and drops findings that fail:
- Visa: only an explicit refusal or an existing-work-rights requirement excludes. Silence is neutral.
- Excluded keywords, or close synonyms such as stablecoin for crypto, must appear in the posting and describe the role or company. Passing mentions and boilerplate are ignored. Other exclusions must trace back to `guidance` or `scoringNotes` and relate to their quote.
- A closed experience range far below the candidate's, such as 1-3 years for someone with 8, is excluded as too junior.
- Must-haves come only from stated requirements, and count only when the profile contradicts them or they belong to a short list of distinct professions and credentials. Duties, preferred items, years alone, level and general degrees never count. Gap notes that cite only preferred skills or echo an unsupported profile gap are removed.

Code excludes roles that break an exclusion, are clearly off level, require a missing language, lack two or more must-haves, or lack a credential or an explicitly mandatory profession. The model's own reason is kept after the exclusion. One missing must-have counts as a requirements gap.

Jobs already in the tracker are skipped. Matching ignores bracketed notes and requisition ids and accepts company aliases such as "Acme (Oldname)". A plain title such as "Senior Product Manager" stays distinct from a more specific one. The tracker is checked again after alert leads are matched to full postings, before the briefing and on rescore.

### Finding the full posting
Most LinkedIn alert jobs carry only a title, company and place. The kit looks for the full posting in two steps, before scoring:
1. Public Greenhouse, Lever and Ashby boards, for up to 25 companies a run. This is free.
2. A web search with the first key that can do it (`src/find.ts`, one fixed cheap model per company, or DeepSeek's plain search API). It returns links only. Only the title, company and place are sent. The kit opens each link itself and uses the page only when company, title and place all match and the job still looks open. The job then links to that page.

If the first AI finds no matching page, the next key that can search tries on the same day, and only then does the job go to manual review. Searches stop at 40 a day, or at half of the daily or monthly spending cap, so scoring always has budget. The kit reserves a ceiling for each search and records the actual cost. Each job is searched on at most two days, plus once by any AI added later.

### The To do tab and the daily follow-up
`src/todo.ts` names the tab, `syncReview` in `src/engine.ts` fills it, and `src/follow.ts` holds the AI tools and the message a user pastes into one of them. The tool only reads the sheet and writes **Your answer** and **Your reason**. The kit does the rest, so no tool needs special access.

A job that passes the code rules but has no posting is never scored or dropped on its title. It gets the state `review` and goes to the **To do** tab and the daily email. The one exception is a title that states a dealbreaker itself, such as "5-7 years" (with `juniorYearsMax`) or "Mandarin required". Code rejects those and quotes the words.

The user answers in the tab, and the kit applies it within 15 minutes while it is live:
- **Interested** adds the job to the tracker as Shortlisted. With **Add matches to my tracker** off it is noted, and added once that is on.
- **Not for me** closes it with the reason, and marks it Skipped in the tracker.
- **A pasted description** is checked against the rules and scored like any posting. If today's run has not finished or scoring is paused, that waits for the next run.

Until it is answered, a job gets one more web search on a later day. If a posting turns up, the job is scored and the tab shows the result. Settled rows are removed after a week.

### Jobs not scored yet
Every daily run starts with jobs left unscored by earlier runs, for example after a skipped run, a spending cap or a rejected key. They do not expire with age. Only when more than 400 wait does the kit drop the lowest ranked, with that reason. LinkedIn jobs the kit could not search for within two days go to manual review meanwhile.

### Reasons
Every dropped job whose title matched keeps its `reason` in the Jobs tab: the rule that decided it, or the score, the score it needed and the biggest cost. `points` shows the full sum. The email lists up to three close calls (within 10 points of the bar, with no dealbreaker) and only counts the rest. Jobs filtered before scoring are judged again when the rules change.

### Tracker matching
Jobs already in the tracker are skipped. Matching ignores bracketed notes and requisition ids and accepts company aliases such as "Acme (Oldname)". A plain title such as "Senior Product Manager" stays distinct from a more specific one. The tracker is checked again after alert leads are matched to full postings, before the briefing and on rescore.

### Eval
`eval/cases.json` holds real public postings, two synthetic leads without descriptions, a fictional candidate and expected outcomes. `below` names a case that must score higher. `npm test` replays canned replies offline.
- `XAI_API_KEY=... npm run eval` scores them live (about $0.05).
- `npm run eval -- --config ~/private/config.json` scores the same postings for a private candidate (`config.json` or `preferences.md` outside the repo) and prints outcomes without grading.
- `--cases <file>` uses another set in the same format. With `--config`, its `expect` values are graded.

### Model comparison
`compare` reads labeled postings and a candidate config from outside the repo. The default is a dry run: it builds the prompts, applies the code rules, and prints a cost ceiling. It makes no API call.
```
JOBKIT_DATA=/path/to/private node dist/jobkit.mjs compare --cases calibration/postings.json --config calibration/compare-config.json --models grok-4.6,grok-4.7 --effort high --dry-run
```
`--run` needs `XAI_API_KEY`. It scores each model and writes `results.json` under the private data directory. Labels stay in that directory.

## Application tracking from email
Off by default. Set **Track applications from email** (`_track`) on the Settings tab to `yes`. Only mail received after that moment is read, once per daily run, from the Gmail account the kit runs in. Switching it off and on starts again from the new moment.

- `src/applied.ts` recognises confirmations from LinkedIn, Greenhouse, Ashby, Lever, Workday, SmartRecruiters, Rippling, other common hiring systems and employer domains. It extracts company, role, date, and a posting link or requisition id when present. Parsing is code only, in English, with no model calls.
- Rejections, interview invites, replies, unfinished applications, account mail and non-job applications are ignored. LinkedIn mail about your own applications is kept out of job alerts.
- A new role is appended as Applied with the date, source and a note. One matching Shortlisted row moves to Applied and gets a date if empty. Rows in any other status are left alone. Nothing is deleted.
- These are listed in the briefing and not written: no role title, several matching rows, a likely duplicate under another title, an unverified sender, a sender domain that does not fit the company, or a thank-you with no sign the application is pending.
- Recorded applications are excluded from suggestions, including queued, scored and snoozed jobs.
- While tracker writes are off, nothing is written and the briefing shows what would be. Those applications are still excluded from suggestions and are not written later.
- The tracker tab is copied to a backup tab before the first write. At most 25 rows are written per run.

**Tradeoff.** Anyone who can edit the sheet can switch this on, and can turn on tracker writes or link another tracker. The sync endpoint cannot. Automatic parsing can misread an unusual email, so check the briefing.
