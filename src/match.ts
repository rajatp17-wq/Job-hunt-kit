import { LEVELS, type Job, type Rules } from './config';
import { has, linkKey, norm, yearlyUsd } from './text';

const ALIAS: Record<string, string> = { bangalore: 'bengaluru', gurgaon: 'gurugram', bombay: 'mumbai', 'new delhi': 'delhi', uk: 'united kingdom', england: 'united kingdom', usa: 'united states', us: 'united states', uae: 'united arab emirates', holland: 'netherlands', nyc: 'new york' };
const canon = (s: string) => {
  let t = ' ' + norm(s) + ' ';
  for (const k in ALIAS) t = t.split(` ${k} `).join(` ${ALIAS[k]} `);
  return t.trim();
};
const REGIONS: Record<string, string> = {
  india: 'bengaluru,mumbai,delhi,gurugram,noida,hyderabad,pune,chennai,kolkata',
  'united kingdom': 'london,manchester,edinburgh,cambridge,bristol',
  'united arab emirates': 'dubai,abu dhabi',
  thailand: 'bangkok', netherlands: 'amsterdam,rotterdam,utrecht,eindhoven', germany: 'berlin,munich,hamburg,frankfurt',
  france: 'paris', spain: 'madrid,barcelona', ireland: 'dublin', portugal: 'lisbon,porto', italy: 'milan,rome',
  poland: 'warsaw,krakow', sweden: 'stockholm', switzerland: 'zurich,geneva', estonia: 'tallinn', denmark: 'copenhagen',
  belgium: 'brussels', austria: 'vienna', czechia: 'prague', finland: 'helsinki', lithuania: 'vilnius',
  indonesia: 'jakarta,bali', malaysia: 'kuala lumpur', vietnam: 'ho chi minh,hanoi', philippines: 'manila,taguig,makati',
  japan: 'tokyo', australia: 'sydney,melbourne', canada: 'toronto,vancouver,montreal',
  'united states': 'new york,san francisco,seattle,austin,boston,chicago,los angeles',
};
const EU = 'united kingdom,netherlands,germany,france,spain,ireland,portugal,italy,poland,sweden,switzerland,estonia,denmark,belgium,austria,czechia,finland,lithuania,norway,luxembourg,greece,romania,hungary,cyprus,malta,latvia,bulgaria,croatia,serbia';
const SEA = 'singapore,thailand,indonesia,malaysia,vietnam,philippines,cambodia';
const GROUPS: Record<string, string> = { europe: EU + ',emea,eu', emea: EU + ',europe,united arab emirates', 'southeast asia': SEA + ',sea,apac,asia', apac: SEA + ',india,japan,australia,hong kong,south korea,asia', asia: SEA + ',india,japan,hong kong,apac' };

function expand(place: string): string[] {
  const p = canon(place);
  const base = [p, ...(GROUPS[p] ? GROUPS[p].split(',') : [])];
  return base.reduce<string[]>((a, x) => a.concat([x], REGIONS[x] ? REGIONS[x].split(',') : []), []);
}
const inAny = (loc: string, places: string[]) => { const l = ' ' + canon(loc) + ' '; return places.some((p) => expand(p).some((x) => l.indexOf(` ${x} `) >= 0)); };

const titleNorm = (s: string) => norm(s).replace(/\bsr\b/g, 'senior').replace(/\bjr\b/g, 'junior').replace(/\bmgr\b/g, 'manager').replace(/\bpm\b/g, 'product manager');
export function titleMatches(title: string, r: Rules) {
  const t = ' ' + titleNorm(title) + ' ';
  return r.titles.some((x) => t.indexOf(` ${titleNorm(x)} `) >= 0) && !r.excludeTitles.some((x) => has(title, x));
}

export function levelOf(title: string): number {
  const t = titleNorm(title);
  const tests: [number, RegExp][] = [[0, /\bintern(ship)?\b/], [6, /\b(vp|vice president|chief|cpo|cto|svp|evp)\b/], [5, /\b(director|head of)\b/],
    [4, /\b(lead|principal|staff|group)\b/], [3, /\b(senior|iii)\b/], [1, /\b(junior|associate|entry|graduate|apm)\b/]];
  for (const [n, re] of tests) if (re.test(t)) return n;
  return 2;
}

export interface Verdict { ok: boolean; miss?: string; why?: string }

export function evaluate(j: Job, r: Rules): Verdict {
  const no = (why: string): Verdict => ({ ok: false, why });
  const misses: string[] = [];
  if (!titleMatches(j.title, r)) return no('title');
  if (r.excludeCompanies.some((c) => has(j.company, c))) return no('excluded company');
  const kw = r.excludeKeywords.find((k) => has(`${j.title} ${j.company} ${(j.tags || []).join(' ')}`, k));
  if (kw) return no('excluded keyword ' + kw);

  if (r.seniority.length) {
    const lv = levelOf(j.title);
    const dist = Math.min(...r.seniority.map((s) => Math.abs(LEVELS.indexOf(s) - lv)));
    if (dist > 1 || (dist === 1 && !r.seniorityFlexible)) return no('seniority');
    if (dist === 1) misses.push(`seniority looks ${LEVELS[lv]}`);
  }
  const loc = j.location.trim();
  if (loc && !/^(multiple|various|n\/a|anywhere in)/i.test(loc)) {
    const listed = !r.locations.length || inAny(loc, r.locations);
    let ok = listed;
    if (j.remote) {
      if (r.remote === 'none') ok = false;
      else if (r.remote === 'any') ok = true;
      else {
        const rest = canon(loc).replace(/\b(remote|fully|first|friendly|hybrid|or|work from home|wfh|only)\b/g, '').trim();
        ok = !rest || inAny(loc, r.remoteFrom) || /^(global|worldwide|anywhere|international)$/.test(rest);
      }
    }
    if (!ok) { if (inAny(loc, r.flexibleLocations)) misses.push(`location ${loc}`); else return no('location'); }
  }
  if (r.minPay && j.pay) {
    const want = yearlyUsd(r.minPay.amount, r.minPay.currency, r.minPay.period), got = yearlyUsd(j.pay.max, j.pay.currency, j.pay.period);
    if (want && got && got < want) {
      if (!r.minPay.flexible || got < want * (1 - r.minPay.margin)) return no('pay');
      misses.push(`pay about ${Math.round((1 - got / want) * 100)}% below target`);
    }
  }
  if (misses.length > 1) return no(misses.join('; '));
  return { ok: true, miss: misses[0] };
}

export function prerank(j: Job, r: Rules, miss?: string) {
  let s = miss ? -10 : 0;
  const head = `${j.title} ${j.company} ${(j.tags || []).join(' ')}`;
  for (const k of r.keywords) s += has(head, k) ? 5 : j.description && has(j.description, k) ? 2 : 0;
  if (r.boards.some((b) => norm(b.company) === norm(j.company))) s += 4;
  if (j.source === 'linkedin') s += 2;
  if (j.pay) s += 1;
  return s;
}

// ---- dedupe ----
const co = (s: string) => norm(s).replace(/\b(inc|ltd|llc|limited|gmbh|pvt|private|corp|plc|technologies|technology|group)\b/g, '').replace(/\s+/g, '');
const toks = (s: string) => titleNorm(s).split(' ').filter(Boolean);
const sim = (a: string[], b: string[]) => { const i = a.filter((x) => b.indexOf(x) >= 0).length; return i / Math.max(1, a.length + b.length - i); };
export const keysOf = (j: Pick<Job, 'id' | 'url' | 'aliases'>) => [j.id, linkKey(j.url), ...(j.aliases || [])].filter(Boolean);

type Ident = Pick<Job, 'id' | 'url' | 'title' | 'company' | 'location' | 'aliases'>;
export function sameJob(a: Ident, b: Ident): boolean {
  const kb = keysOf(b);
  if (keysOf(a).some((k) => kb.indexOf(k) >= 0)) return true;
  if (!a.company || co(a.company) !== co(b.company)) return false;
  // Two live postings on the same board system with different IDs are distinct unless titles are identical.
  const ta = toks(a.title), tb = toks(b.title);
  const sameSrc = a.id.split(':')[0] === b.id.split(':')[0];
  if (sameSrc ? ta.join(' ') !== tb.join(' ') : sim(ta, tb) < 0.8) return false;
  if (levelOf(a.title) !== levelOf(b.title)) return false;
  const la = canon(a.location).split(' ').filter((w) => w.length > 2), lb = canon(b.location).split(' ').filter((w) => w.length > 2);
  return !la.length || !lb.length || la.some((w) => w !== 'remote' && lb.indexOf(w) >= 0) || (la[0] === 'remote' && lb[0] === 'remote');
}

// ---- tiers and selection ----
export type Tier = 'Strong' | 'Okay' | 'Worth a look';
export function tierOf(score: number, miss?: string): Tier | null {
  if (miss) return score >= 80 ? 'Worth a look' : null;
  return score >= 80 ? 'Strong' : score >= 60 ? 'Okay' : null;
}
export function select<T extends { tier?: Tier | null; score?: number }>(all: T[]) {
  const by = (t: Tier) => all.filter((x) => x.tier === t).sort((a, b) => (b.score || 0) - (a.score || 0));
  const strong = by('Strong'), okay = by('Okay'), look = by('Worth a look');
  const main = strong.slice(0, 10);
  if (main.length < 5) main.push(...okay.slice(0, 5 - main.length));
  const picked = main.concat(look.slice(0, 2));
  return { picked, more: strong.concat(okay, look).filter((x) => picked.indexOf(x) < 0) };
}
