import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_RULES, parseRules, type Board, type Rules } from './config';

// ---- private data directory ----
/** Real path, also for paths that do not exist yet. */
const real = (p: string): string => (existsSync(p) || dirname(p) === p ? realpathSync(p) : join(real(dirname(p)), basename(p)));
const inside = (root: string, p: string) => { const r = relative(root, p); return r === '' || (r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r)); };

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const expand = (p: string) => p.replace(/^~(?=$|[\\/])/, homedir());
function repoRoot(repo: string) {
  const root = real(repo);
  for (let p = root; ; p = dirname(p)) {
    if (existsSync(join(p, '.git'))) return p;
    if (dirname(p) === p) return root;
  }
}
/** Resolves a private file. Relative paths are tried from the working directory, then the data directory. */
export function privateFile(p: string, repo = REPO) {
  let f = real(resolve(expand(p)));
  if (!existsSync(f) && !isAbsolute(expand(p))) f = real(resolve(dataDir(), p));
  if (inside(repoRoot(repo), f)) throw new Error('Keep private candidate configs outside the repo checkout.');
  if (!existsSync(f)) throw new Error('File not found: ' + f);
  return f;
}

export function dataDir(env = process.env, repo = REPO, store = '/cursor/stores/self') {
  const dir = real(resolve(expand(env.JOBKIT_DATA || (existsSync(store) ? join(store, 'job-kit-data') : join(homedir(), '.job-kit')))));
  const root = repoRoot(repo);
  if (inside(root, dir)) throw new Error(`Refusing data directory inside the repo checkout (${root}). Set JOBKIT_DATA to a private folder outside it.`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

// ---- markdown codec ----
const KEYS = Object.keys(DEFAULT_RULES) as (keyof Rules)[];
const TEXT: string[] = ['profile', 'guidance', 'scoringNotes'];
const ADDED = KEYS.slice(KEYS.indexOf('strongScore')); // older files may omit these
const PAY = ['amount', 'currency', 'period', 'flexible', 'margin'];
const HINTS: Partial<Record<keyof Rules, string>> = {
  remote: 'any, from or none', locationAliases: '- alias=place', seniorityWords: '- word=level', languages: 'languages you can work in', maxPerCompany: '0 for no limit', workAuth: 'countries where you need no visa sponsorship; off disables the rule', minPay: 'none, or one "- field: value" per line', boards: '- kind/slug Company, add [eu] for EU Lever boards', juniorYearsMax: '0 turns the rule off', levelRules: '- place=India|title=senior product manager|action=below', specialistGap: 'exclude or keep', languagePreference: 'required or strong', homePlaces: 'places where the location match bars are not applied', relaxedMatchPlaces: 'places where a close domain match is enough', adjust: '- title:lending=+5, learned from your answers, at most 5 points',
};
const same = (a: unknown, b: unknown): boolean => a === b || (!!a && !!b && typeof a === 'object' && typeof b === 'object' &&
  Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => same((a as any)[k], (b as any)[k])));
const plain = (s: string) => s !== '' && s === s.trim() && !/[\r\n]/.test(s) && !s.startsWith('"');
const enc = (s: string) => (plain(s) ? s : JSON.stringify(s));
const dec = (s: string) => (s.startsWith('"') ? JSON.parse(s) : s);
const val = (s: string) => (s === 'true' ? true : s === 'false' ? false : s !== '' && isFinite(Number(s)) ? Number(s) : s);
const fail = (m: string): never => { throw new Error('preferences.md: ' + m); };

const encText = (s: string) => (s !== s.trim() || s.includes('\r') || s.startsWith('json:') ? 'json: ' + JSON.stringify(s)
  : s.split('\n').map((l) => (/^(\\+|## )/.test(l) ? '\\' + l : l)).join('\n'));
const decText = (s: string) => (s.startsWith('json:') ? JSON.parse(s.slice(5)) : s.split('\n').map((l) => (/^\\(\\+|## )/.test(l) ? l.slice(1) : l)).join('\n'));

function decBoard(s: string): Board {
  if (s.startsWith('{')) return JSON.parse(s);
  const m = /^(\w+)\/(\S+) (.+?)( \[eu\])?$/.exec(s) || fail('board must look like "lever/slug Company": ' + s);
  return { kind: m[1] as Board['kind'], slug: m[2], company: m[3], eu: !!m[4] };
}
function encBoard(b: Board) {
  const s = `${b.kind}/${b.slug} ${b.company}${b.eu ? ' [eu]' : ''}`;
  try { if (plain(s) && same(decBoard(s), b)) return s; } catch { /* fall through */ }
  return JSON.stringify(b);
}
function encField(k: keyof Rules, v: any): string {
  if (TEXT.includes(k)) return encText(v);
  if (k === 'minPay') return v ? Object.keys(v).map((f) => `- ${f}: ${v[f]}`).join('\n') : 'none';
  if (k === 'workAuth' && v === null) return 'off';
  if (Array.isArray(v)) return v.map((x) => '- ' + (k === 'boards' ? encBoard(x) : enc(x))).join('\n');
  return String(v);
}
function decField(k: keyof Rules, s: string): any {
  const d = DEFAULT_RULES[k];
  if (TEXT.includes(k)) return decText(s);
  if (k === 'remote') return s;
  if (k === 'minPay' && (s === 'none' || s === '')) return null;
  if (k === 'workAuth' && s === 'off') return null;
  if (k !== 'minPay' && k !== 'workAuth' && !Array.isArray(d)) return val(s);
  const items = s.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => (/^[-*] /.test(l) ? l.slice(2).trim() : fail(`${k}: expected "- item", got "${l}"`)));
  if (k === 'boards') return items.map(decBoard);
  if (k !== 'minPay') return items.map(dec);
  const pay: any = {};
  for (const i of items) {
    const m = /^(\w+):\s*(.*)$/.exec(i);
    if (!m || !PAY.includes(m[1])) fail(`minPay: expected one of ${PAY.join(', ')}, got "${i}"`);
    pay[m![1]] = m![1] === 'currency' || m![1] === 'period' ? m![2] : val(m![2]);
  }
  return pay;
}

export function toMarkdown(r: Rules) {
  return '# Job preferences\n\nLocal copy of the rules in your Google Sheet. Edit the values and keep every heading. Run `diff-prefs` to review, `push-prefs --confirmed` to apply.\n' +
    KEYS.map((k) => `\n## ${k}${HINTS[k] ? ` (${HINTS[k]})` : ''}\n\n${encField(k, r[k])}\n`.replace(/\n\n\n$/, '\n')).join('');
}
export function fromMarkdown(md: string): Rules {
  const out: any = {};
  let key: keyof Rules | undefined, buf: string[] = [];
  const flush = () => { if (key) out[key] = decField(key, buf.join('\n').trim()); buf = []; };
  for (const line of md.replace(/\r\n/g, '\n').split('\n')) {
    if (!line.startsWith('## ')) { if (key) buf.push(line); continue; }
    flush();
    key = line.slice(3).trim().split(/\s/)[0] as keyof Rules;
    if (!KEYS.includes(key)) fail('unknown section ' + key);
    if (key in out) fail('duplicate section ' + key);
  }
  flush();
  if (!('workAuth' in out) && 'titles' in out) out.workAuth = null; // files written before this rule existed
  if ('titles' in out) for (const k of ADDED) if (!(k in out)) out[k] = DEFAULT_RULES[k];
  const missing = KEYS.filter((k) => !(k in out));
  if (missing.length) fail('missing sections ' + missing.join(', '));
  return out;
}

// ---- diff and sync ----
export const changed = (a: Rules, b: Rules) => KEYS.filter((k) => !same(a[k], b[k]));
const show = (k: keyof Rules, v: any) => (k === 'minPay' && v ? PAY.map((f) => `${f}=${v[f]}`).join(' ') : encField(k, v));

/** Lines removed (-) from `from` and added (+) in `to`. */
export function diffRules(from: Rules, to: Rules) {
  return changed(from, to).map((k) => {
    const a: any = from[k], b: any = to[k];
    let lines: string[];
    if (Array.isArray(a)) {
      const x = a.map((i: any) => encField(k, [i]).slice(2)), y = (b as any[]).map((i) => encField(k, [i]).slice(2));
      lines = [...x.filter((i) => !y.includes(i)).map((i) => '- ' + i), ...y.filter((i) => !x.includes(i)).map((i) => '+ ' + i)];
      if (!lines.length) lines = ['- ' + x.join(', '), '+ ' + y.join(', ')];
    } else lines = [['- ', a], ['+ ', b]].flatMap(([p, v]) => show(k, v).split('\n').map((l) => p + l));
    return `${k}:\n${lines.join('\n')}`;
  }).join('\n\n');
}

type Sync = (body: object) => Promise<any>;
interface Base { v: number; rules: Rules }

export function prefs(dir: string, sync: Sync) {
  const file = join(dir, 'preferences.md'), baseFile = join(dir, '.preferences-base.json');
  const base = (): Base | null => (existsSync(baseFile) ? JSON.parse(readFileSync(baseFile, 'utf8')) : null);
  const need = () => (existsSync(file) && base()) || (() => { throw new Error('No local preferences. Run pull-prefs first.'); })();
  const local = () => fromMarkdown(readFileSync(file, 'utf8'));
  const remote = async (): Promise<Base> => { const r = await sync({ action: 'get_rules' }); return { v: r.v, rules: { ...DEFAULT_RULES, ...r.rules } }; };
  const save = (b: Base) => { writeFileSync(file, toMarkdown(b.rules), { mode: 0o600 }); writeFileSync(baseFile, JSON.stringify(b), { mode: 0o600 }); };
  const stale = (b: Base, r: Base) => b.v !== r.v || changed(b.rules, r.rules).length > 0;
  const view = (b: Base, r: Base, l: Rules) => `Remote v${r.v} (-), local based on v${b.v} (+)\n\n${diffRules(r.rules, l) || 'No differences.'}`;
  const conflict = (b: Base, r: Base, l: Rules): never => { throw new Error(`Remote rules changed since your pull. Nothing was pushed.\n${view(b, r, l)}`); };

  return {
    async pull(force = false) {
      const b = base();
      if (!force && existsSync(file)) {
        let dirty = true;
        try { dirty = !b || changed(b.rules, local()).length > 0; } catch { /* unreadable counts as edited */ }
        if (dirty) throw new Error(`${file} has unpushed edits. Review with diff-prefs, or discard them with pull-prefs --force.`);
      }
      const r = await remote(); save(r);
      return { file, version: r.v };
    },
    async diff() {
      const b = need(), l = local(), r = await remote();
      return (stale(b, r) ? 'Remote changed since your pull.\n' : '') + view(b, r, l);
    },
    async push(confirmed: boolean) {
      if (!confirmed) throw new Error('Rule changes need user confirmation (--confirmed)');
      const b = need(), l = parseRules(local());
      const r = await remote();
      if (stale(b, r)) conflict(b, r, l);
      const keys = changed(b.rules, l);
      if (!keys.length) { save(r); return { file, version: r.v, pushed: [] }; }
      const patch = Object.fromEntries(keys.map((k) => [k, l[k]]));
      let res: any;
      try { res = await sync({ action: 'set_rules', version: b.v, patch, confirmed: true }); } catch (e) {
        if (/Rules changed/.test((e as Error).message)) conflict(b, await remote(), l);
        throw e;
      }
      save(await remote());
      return { file, ...res, pushed: keys };
    },
  };
}
