import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODELS, parseRules, type Job, type Rules } from './config';
import { checkLevel, languagePref } from './level';
import { tierOf, tune } from './match';
import { applyFindings, buildPrompt, grokModel, maxCost, parseScore, promptTokens, PROMPT_VERSION, REASONING_TOKENS } from './model';
import { dataDir, fromMarkdown, privateFile } from './prefs';
import { parsePay } from './text';

interface Labeled { number: number; company: string; title: string; location: string; pay?: string; url?: string; description?: string; label?: string | null; label_between?: string[] | null; label_reason?: string }

const labeled = (p: Labeled) => !!(p.label || (p.label_between && p.label_between.length));
const band = (p: Labeled) => p.label || (p.label_between || []).join('/');

function jobOf(p: Labeled): Job {
  const pay = p.pay ? parsePay(p.pay) : undefined;
  return { id: 'label:' + p.number, source: 'calibration', title: p.title, company: p.company, location: p.location || '', url: p.url || '', description: p.description, pay, payText: p.pay, verified: true };
}

function loadRules(path: string): Rules {
  const f = privateFile(path), text = readFileSync(f, 'utf8');
  if (/\.md$/i.test(f)) return fromMarkdown(text);
  const c = JSON.parse(text);
  return parseRules(c.rules || c);
}

function arg(a: string[], name: string) { const i = a.indexOf(name); return i >= 0 ? a[i + 1] || '' : ''; }

/** Scores labeled postings. Default is a dry run: prompts and a cost ceiling, no API calls. */
export async function compare(a: string[]) {
  const cases = arg(a, '--cases'), config = arg(a, '--config');
  const models = (arg(a, '--models') || 'grok-4.6,grok-4.7').split(',').map((s) => s.trim()).filter(Boolean);
  const effort = arg(a, '--effort') || 'high';
  const live = a.includes('--run'), dry = !live || a.includes('--dry-run');
  if (!cases || !config) throw new Error('Usage: compare --cases <private postings.json> --config <private config> [--models grok-4.6,grok-4.7] [--effort high] [--dry-run|--run]');
  for (const m of models) if (MODELS.indexOf(m) < 0) throw new Error('Unknown model ' + m);
  if (['low', 'medium', 'high', 'xhigh'].indexOf(effort) < 0) throw new Error('effort must be low, medium, high or xhigh');
  const raw = JSON.parse(readFileSync(privateFile(cases), 'utf8'));
  const posts: Labeled[] = (raw.postings || raw.cases || raw).filter(labeled);
  if (!posts.length) throw new Error('No labeled postings');
  const rules = loadRules(config);
  tune(rules.locationAliases, rules.seniorityWords);
  const providers = models.map((m) => grokModel(m, effort));
  const lines: string[] = [];
  let calls = 0, ceiling = 0, planned = 0;
  const jobs = posts.map((p) => {
    const job = jobOf(p);
    // Labeled roles are scored even when a daily search filter would hide them. Code scoring rules can still exclude.
    const level = checkLevel(job, rules), lang = rules.languagePreference === 'strong' ? languagePref(job, rules) : null;
    const blocked = level.out || (lang?.strength === 'strong' ? `Strong preference for ${lang.language}` : '');
    const q = blocked ? null : buildPrompt(job, rules);
    if (q) calls++;
    const per = providers.map((pr) => {
      if (!q) return { model: pr.model, usd: 0, tokens: 0 };
      const tokens = promptTokens(q), reason = REASONING_TOKENS[pr.effort] || 0;
      const usd = maxCost(pr, q);
      planned += (tokens * pr.inPrice + (400 + reason / 2) * pr.outPrice) / 1e6;
      ceiling += usd;
      return { model: pr.model, usd, tokens };
    });
    lines.push(`${p.number} ${p.company}: ${blocked ? 'code ' + blocked : 'score'} · label ${band(p)}${q ? ' · ' + per.map((x) => x.model + ' ~$' + x.usd.toFixed(4)).join(', ') : ''}`);
    return { p, job, blocked, q };
  });
  const header = [
    `${posts.length} labeled postings, ${calls} would be sent to each model, ${posts.length - calls} stopped by code rules.`,
    `Models: ${providers.map((p) => p.model + (p.effort ? ' effort ' + p.effort : '')).join('; ')}. Prompt ${PROMPT_VERSION}.`,
    `Dry-run ceiling $${ceiling.toFixed(2)}. Each call is priced at its estimated input, ${providers.some((p) => p.effort) ? (REASONING_TOKENS[effort] || 0) + ' reasoning tokens' : 'no reasoning tokens'}, and ${800} visible output tokens.`,
    `Planning estimate about $${planned.toFixed(2)}, using half that reasoning allowance. These token counts are assumptions, not measurements. The live run records the billed cost.`,
  ];
  if (dry) return header.concat(lines, 'No paid calls. Pass --run to score.').join('\n');
  const key = (process.env.XAI_API_KEY || '').trim();
  if (!key) throw new Error('Set XAI_API_KEY to run the comparison, or omit --run for a dry run');
  const outDir = join(dataDir(), 'calibration', 'compare-' + new Date().toISOString().replace(/[:.]/g, '').slice(0, 15));
  mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const results: object[] = [];
  let spent = 0;
  for (const pr of providers) {
    for (const row of jobs) {
      const base = { number: row.p.number, company: row.p.company, title: row.p.title, label: band(row.p), model: pr.model, effort: pr.effort };
      if (row.blocked || !row.q) { results.push({ ...base, outcome: 'excluded:' + row.blocked, score: null }); continue; }
      const req = pr.request(key, row.q.system, row.q.user);
      const res = await fetch(req.url, { method: 'POST', headers: { ...req.headers, 'content-type': 'application/json' }, body: req.body, signal: AbortSignal.timeout(300000) });
      const body = await res.text();
      if (res.status !== 200) throw new Error(`model API HTTP ${res.status} for ${pr.model} posting ${row.p.number}`);
      const u = pr.parse(body);
      if (isFinite(u.cost)) spent += u.cost;
      const sc = parseScore(u.text), f = applyFindings(sc, rules, row.job);
      const tier = f.out ? null : tierOf(f.score, undefined, rules);
      results.push({ ...base, outcome: f.out ? 'excluded' : tier || 'reject', score: f.score, chance: f.chance, factors: f.factors, reason: f.reason, gaps: f.gaps, cost: u.cost });
    }
  }
  writeFileSync(join(outDir, 'results.json'), JSON.stringify({ prompt: PROMPT_VERSION, effort, models, spent, results }, null, 1), { mode: 0o600 });
  return header.concat(`Wrote ${results.length} results to ${outDir}`, `Billed about $${spent.toFixed(3)}`).join('\n');
}

function MAX_NOTE(providers: { effort: string }[]) {
  return providers.some((p) => p.effort) ? 'the reasoning allowance' : 'no reasoning allowance';
}
