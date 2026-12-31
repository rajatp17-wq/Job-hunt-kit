---
name: job-briefing
description: Read the daily job briefing and keep the task list current.
---
# Daily briefing

Keep personal data in the private data directory (`node dist/jobkit.mjs data`). Never commit it, put it in a PR, or put it in a GitHub issue.

1. Run `node dist/jobkit.mjs briefing`. Report any `warning`, `modelError`, `cap` or `errors` in one line each.
2. Merge `picked` into the task list (`$DATA/tasks.json` or the workspace task board), keyed by `ref`. Never add the same `ref` twice unless it carries `change`.
3. For items marked `unverified`, check once that the role is open on the employer's site. Say so if you cannot confirm it.
4. Present roles grouped Strong, Okay, Worth a look: ref, title, company, location, pay, link, reason, gaps, and any `miss`. Mention `moreCount`; fetch the rest with `--more` only on request.
5. If `weekly` is present, summarise spend and cap days, show the sampled rejects, and suggest at most one change.
6. On an empty day with no problems, stay quiet. Extra roles beyond the per-company cap are in `more`.

## On request
The scheduled morning briefing is the default. The user can also ask for it at any time. Run the same steps, which reread the latest results without starting a new scan. Say how old the results are (`ageHours`), include open tasks from earlier days, and reply even when there is nothing new.
