---
name: job-decisions
description: Record that the user applied to, skipped or postponed a job, or change search rules.
---
# Decisions

Keep personal data in the private data directory (`node dist/jobkit.mjs data`). Never commit it, put it in a PR, or put it in a GitHub issue.

Act only on what the user said. Pass free text as a single-quoted argument.

- Applied: `node dist/jobkit.mjs applied J12`
- Skip: ask why once, then `node dist/jobkit.mjs skip J12 'reason'`
- Later: `node dist/jobkit.mjs later J12 3`

Close or snooze the matching task and tell the user the `tracker` result. In shadow mode the decision is kept privately.

## Rule changes
If a reason implies a lasting preference, offer it. The Google Sheet is the source of truth.
1. Run `pull-prefs`. If it reports unpushed edits, ask whether to keep them or discard with `--force`.
2. Edit `$DATA/preferences.md`, keeping every heading.
3. Run `diff-prefs` and show the user the exact change.
4. Only after a clear yes, run `push-prefs --confirmed`.
5. On a conflict, show the difference, `pull-prefs --force` with approval, and redo the edit.

Tunable fields include `strongScore`, `okayScore`, `scoringNotes` (extra scoring instructions), `maxStrong`, `minBriefing`, `maxWorthALook`, `maxPerCompany` (default 2, 0 for no limit), `languages`, `locationAliases` (`alias=place`) and `seniorityWords` (`word=level`).
Scoring is strict: a plausible but unremarkable role lands below `okayScore`. Put exceptions, such as openness to other industries, in `guidance` or `scoringNotes`. Lower `okayScore` for more results.

Changes apply from the next run. To see the effect today, the user can click **Rescore recent jobs** on the settings page.

`revert-rules --confirmed` undoes the last change; run `pull-prefs` afterwards.
