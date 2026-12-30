import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DIRECTORY, parseRules, parseSettings, DEFAULT_SETTINGS } from './config';
import { dataDir, prefs } from './prefs';
import { feedUrl, parseFeed } from './sources';

const HELP = `jobkit <command>
  data                       private data directory (override with JOBKIT_DATA)
  check [config.json]        validate a config file in that directory
  status                     run state and spend
  briefing [--more]          latest briefing
  applied <ref> [note]       mark applied
  skip <ref> <reason>        skip with a reason
  later <ref> [days]         snooze (default 2 days)
  rules                      show rules
  pull-prefs [--force]       copy rules to preferences.md
  diff-prefs                 compare preferences.md with remote rules
  push-prefs --confirmed     apply preferences.md edits
  set-rules <version> <patch.json> --confirmed
  revert-rules --confirmed
  smoke [slug]               fetch one public board
Needs JOBKIT_URL and JOBKIT_TOKEN in the environment.`;

async function sync(body: object) {
  const url = process.env.JOBKIT_URL || '', token = process.env.JOBKIT_TOKEN || '';
  if (!/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(url)) throw new Error('Set JOBKIT_URL to the Apps Script /exec URL');
  if (!token) throw new Error('Set JOBKIT_TOKEN as a secret in your agent settings');
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, token }), redirect: 'follow', signal: AbortSignal.timeout(90000) });
  let d: any;
  try { d = JSON.parse(await res.text()); } catch { throw new Error(`No JSON from the script (HTTP ${res.status}). Check that JOBKIT_URL is the deployment with access "Anyone".`); }
  if (d.error) throw new Error(d.error);
  return d.ok;
}
const json = (f?: string) => { if (!f) throw new Error('Missing file'); return JSON.parse(readFileSync(resolve(dataDir(), f), 'utf8')); };

async function main([cmd, ...a]: string[]) {
  const confirmed = a.includes('--confirmed');
  switch (cmd) {
    case 'data': return dataDir();
    case 'check': { const c = json(a[0] || 'config.json'); parseRules(c.rules || c); parseSettings(c.settings || {}, DEFAULT_SETTINGS); return { valid: true }; }
    case 'status': return sync({ action: 'status' });
    case 'briefing': {
      const st: any = await sync({ action: 'status' });
      const stale = st.live && st.lastRun && (st.lastRun.hoursAgo > 26 || (st.lastRun.phase !== 'done' && st.lastRun.hoursAgo > 2));
      const b: any = await sync({ action: 'briefing', more: a.includes('--more') });
      return { warning: st.stopped ? 'The kit is stopped.' : !st.live ? 'The kit is not live.' : stale ? 'No fresh run. Open the settings page and press Go live, or check Executions at script.google.com.' : undefined, ...b };
    }
    case 'applied': return sync({ action: 'applied', ref: a[0], reason: a.slice(1).join(' ') });
    case 'skip': return sync({ action: 'skip', ref: a[0], reason: a.slice(1).join(' ') });
    case 'later': return sync({ action: 'later', ref: a[0], days: Number(a[1]) || 2 });
    case 'rules': return sync({ action: 'get_rules' });
    case 'pull-prefs': return prefs(dataDir(), sync).pull(a.includes('--force'));
    case 'diff-prefs': return prefs(dataDir(), sync).diff();
    case 'push-prefs': return prefs(dataDir(), sync).push(confirmed);
    case 'set-rules': return sync({ action: 'set_rules', version: Number(a[0]), patch: json(a[1]), confirmed });
    case 'revert-rules': return sync({ action: 'revert_rules', confirmed });
    case 'smoke': {
      const b = DIRECTORY.find((x) => x.slug === (a[0] || 'xendit'));
      if (!b) throw new Error('Unknown board');
      const jobs = parseFeed(b, execFileSync('curl', ['-fsSL', '-m', '30', feedUrl(b)], { encoding: 'utf8', maxBuffer: 64e6 }));
      if (!jobs.length) throw new Error('Board returned no jobs');
      return { board: b.company, jobs: jobs.length, sample: { title: jobs[0].title, location: jobs[0].location, url: jobs[0].url } };
    }
    default: console.log(HELP); process.exitCode = cmd ? 1 : 0;
  }
}
main(process.argv.slice(2)).then((o) => { if (o !== undefined) console.log(typeof o === 'string' ? o : JSON.stringify(o, null, 1)); })
  .catch((e) => { console.error('Error: ' + e.message); process.exitCode = 1; });
