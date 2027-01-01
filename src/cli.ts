import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { DIRECTORY, parseRules, parseSettings, DEFAULT_SETTINGS } from './config';
import { compare } from './compare';
import { evalRules, filtered, outcome, passes, type EvalCase, type EvalSet } from './eval';
import { buildPrompt, grok, PROMPT_VERSION } from './model';
import { evaluate, tune } from './match';
import { dataDir, fromMarkdown, prefs, privateFile } from './prefs';
import { template, updateScript } from './push';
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
  update-script [link] [--confirmed]
                             put this version's code into your Apps Script (shows the plan first)
  make-template              maintainers: create or refresh the spreadsheet people copy
  eval [--config <path>] [--cases <file>] [--offline]
                             score the eval set live (needs XAI_API_KEY); --config uses a private candidate
  compare --cases <file> --config <file> [--models grok-4.6,grok-4.7] [--effort high] [--dry-run|--run]
                             dry-run estimates cost; --run scores labeled postings and writes results beside the private data
Agent commands need JOBKIT_URL and JOBKIT_TOKEN in the environment.`;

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

async function runEval(a: string[]) {
  let offline = false, cfg = '', file = '';
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--offline') offline = true;
    else if (a[i] === '--config' && a[i + 1]) cfg = a[++i];
    else if (a[i] === '--cases' && a[i + 1]) file = resolve(a[++i]);
    else throw new Error('Usage: eval [--config <private config.json>] [--cases <file>] [--offline]');
  }
  const custom = !!file;
  file = file || fileURLToPath(new URL('../eval/cases.json', import.meta.url));
  if (!existsSync(file)) throw new Error('Eval file not found: ' + file);
  const key = (process.env.XAI_API_KEY || '').trim();
  if (!offline && !key) throw new Error('Set XAI_API_KEY to run the eval live, or pass --offline to use the canned replies');
  const set: EvalSet = JSON.parse(readFileSync(file, 'utf8'));
  let r;
  if (cfg) {
    const f = privateFile(cfg), text = readFileSync(f, 'utf8');
    if (/\.md$/i.test(f)) r = fromMarkdown(text);
    else { let c; try { c = JSON.parse(text); } catch { throw new Error('Config is not valid JSON'); } r = parseRules(c.rules || c); }
  } else r = evalRules(set);
  tune(r.locationAliases, r.seniorityWords);
  const graded = (c: EvalCase) => !!c.expect?.length && (!cfg || custom);
  let usd = 0, ok = 0, total = 0, errors = 0;
  const lines: string[] = [], scores: Record<string, number | null> = {};
  for (const c of set.cases) {
    let o;
    try {
      let reply = JSON.stringify(c.sample || {});
      if (!offline && !filtered(c, r)) {
        const q = buildPrompt(c.job, r, evaluate(c.job, r).miss), req = grok.request(key, q.system, q.user);
        const res = await fetch(req.url, { method: 'POST', headers: { ...req.headers, 'content-type': 'application/json' }, body: req.body, signal: AbortSignal.timeout(90000) });
        const body = await res.text();
        if (res.status !== 200) { const kind = grok.classify({ status: res.status, body }); if (kind !== 'retry') throw new Error(`fatal: model API ${kind} (HTTP ${res.status})`); throw new Error('HTTP ' + res.status); }
        const u = grok.parse(body); reply = u.text; if (isFinite(u.cost)) usd += u.cost;
      }
      o = outcome(c, r, reply);
    } catch (e) {
      if (/^fatal:/.test((e as Error).message)) throw e;
      errors++; o = { got: 'error', score: null, reason: (e as Error).message, gaps: '', factors: '' };
    }
    const got = `${o.got.split(' (')[0]}${o.score === null ? '' : ` (${o.score})`}`, tail = `${o.factors ? `\n     ${o.factors}` : ''}\n     ${o.reason}${o.gaps ? `\n     Gaps: ${o.gaps}` : ''}`;
    scores[c.name] = o.score;
    if (graded(c)) { const pass = passes(c, o.got, o.score, c.below ? scores[c.below] : null); total++; if (pass) ok++; lines.push(`${pass ? 'PASS' : 'FAIL'} ${c.name}: ${got}, expected ${c.expect.join(' or ')}${c.below ? `, below ${c.below}` : ''}${tail}`); }
    else lines.push(`${c.name} [${c.job.title}, ${c.job.company}]: ${got}${tail}`);
  }
  if (ok < total || errors) process.exitCode = 1;
  const sum = total ? `${ok}/${total} passed` : `${set.cases.length} scored with your config${errors ? `, ${errors} failed` : ''}`;
  return lines.join('\n') + `\n${sum} (${PROMPT_VERSION}, ${offline ? 'offline' : `${grok.model}, $${usd.toFixed(3)}`})`;
}

const DIST = fileURLToPath(new URL('.', import.meta.url));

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
    case 'update-script': return updateScript(a.find((x) => !x.startsWith('--')), { confirmed, data: dataDir(), dist: DIST });
    case 'make-template': return template({ data: dataDir(), dist: DIST });
    case 'eval': return runEval(a);
    case 'compare': return compare(a);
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
