import { DEFAULT_RULES, LEVELS, pair, type Job, type Rules } from './config';
import { checkLevel, titleLanguage } from './level';
import { has, linkKey, norm, yearlyUsd } from './text';

const ALIAS: Record<string, string> = { bangalore: 'bengaluru', gurgaon: 'gurugram', bombay: 'mumbai', 'new delhi': 'delhi', uk: 'united kingdom', england: 'united kingdom', 'united states of america': 'united states', usa: 'united states', us: 'united states', uae: 'united arab emirates', holland: 'netherlands', nyc: 'new york', 'czech republic': 'czechia' };
let extra = { alias: {} as Record<string, string>, levels: [] as [string, number][], refusals: [] as string[] };
/** Applies shared and user additions for the current run. Later entries win. */
export function tune(aliases: string[] = [], levels: string[] = [], refusals: string[] = []) {
  extra = { alias: {}, levels: [], refusals: refusals.map((s) => s.toLowerCase()) };
  for (const s of aliases) { const p = pair(s); if (p && norm(p[0]) && norm(p[1])) extra.alias[norm(p[0])] = norm(p[1]); }
  for (const s of levels) { const p = pair(s); if (p && norm(p[0])) extra.levels.unshift([norm(p[0]), LEVELS.indexOf(p[1])]); }
}
const canon = (s: string) => {
  let t = ' ' + norm(s) + ' ';
  for (const k in extra.alias) t = t.split(` ${k} `).join(` ${extra.alias[k]} `);
  for (const k in ALIAS) t = t.split(` ${k} `).join(` ${ALIAS[k]} `);
  return t.trim();
};
const REGIONS: Record<string, string> = {
  india: 'bengaluru,mumbai,delhi,gurugram,noida,hyderabad,pune,chennai,kolkata,ahmedabad,jaipur,kochi,karnataka,haryana,maharashtra,telangana,tamil nadu',
  'united kingdom': 'london,manchester,edinburgh,cambridge,bristol',
  'united arab emirates': 'dubai,abu dhabi',
  thailand: 'bangkok', netherlands: 'amsterdam,rotterdam,utrecht,eindhoven', germany: 'berlin,munich,hamburg,frankfurt',
  france: 'paris', spain: 'madrid,barcelona', ireland: 'dublin', portugal: 'lisbon,porto', italy: 'milan,rome',
  poland: 'warsaw,krakow', sweden: 'stockholm', switzerland: 'zurich,geneva', estonia: 'tallinn', denmark: 'copenhagen',
  belgium: 'brussels', austria: 'vienna', czechia: 'prague', finland: 'helsinki', lithuania: 'vilnius',
  singapore: '', 'hong kong': '', 'south korea': 'seoul', 'saudi arabia': 'riyadh', brazil: 'sao paulo', mexico: 'mexico city',
  serbia: 'belgrade', norway: 'oslo', romania: 'bucharest', greece: 'athens', hungary: 'budapest', bulgaria: 'sofia', latvia: 'riga', cyprus: 'limassol', luxembourg: '',
  indonesia: 'jakarta,bali', malaysia: 'kuala lumpur', vietnam: 'ho chi minh,hanoi', philippines: 'manila,taguig,makati',
  japan: 'tokyo', australia: 'sydney,melbourne', canada: 'toronto,vancouver,montreal',
  'united states': 'new york,san francisco,bay area,seattle,austin,boston,chicago,los angeles,denver,atlanta,miami,bellevue,redmond,palo alto,mountain view,sunnyvale,menlo park,san jose,san diego,dallas,portland,washington',
};
const EU = 'united kingdom,netherlands,germany,france,spain,ireland,portugal,italy,poland,sweden,switzerland,estonia,denmark,belgium,austria,czechia,finland,lithuania,norway,luxembourg,greece,romania,hungary,cyprus,malta,latvia,bulgaria,croatia,serbia';
const SEA = 'singapore,thailand,indonesia,malaysia,vietnam,philippines,cambodia';
const GROUPS: Record<string, string> = { europe: EU + ',emea,eu', emea: EU + ',europe,united arab emirates', 'southeast asia': SEA + ',sea,apac,asia', apac: SEA + ',india,japan,australia,hong kong,south korea,asia', asia: SEA + ',india,japan,hong kong,apac' };
const cities = (c: string) => (REGIONS[c] ? REGIONS[c].split(',') : []);
const word = (hay: string, w: string) => !!w && (' ' + hay + ' ').indexOf(` ${w} `) >= 0;

const US = ['united states', 'sf', 'sfo', 'la'].concat(cities('united states'));
/** "SEA" means Seattle only when listed alongside US places. */
const seaIsSeattle = (l: string) => word(l, 'sea') && US.some((u) => word(l, u));
const loc = (s: string) => { const l = canon(s); return seaIsSeattle(l) ? (' ' + l + ' ').split(' sea ').join(' seattle ').trim() : l; };
const places = (p: string[]) => (seaIsSeattle(canon(p.join(' '))) ? p.map((x) => (canon(x) === 'sea' ? 'seattle' : x)) : p);

function expand(place: string): string[] {
  const p = canon(place);
  const base = [p, ...(GROUPS[p] ? GROUPS[p].split(',') : [])];
  return base.reduce<string[]>((a, x) => a.concat([x], cities(x)), []);
}
const inAny = (l: string, ps: string[]) => { const c = loc(l); return places(ps).some((p) => expand(p).some((x) => word(c, x))); };
/** True when the job location is one of these cities, countries or regions. */
export const inPlaces = (location: string, ps: string[]) => !!location && ps.length > 0 && inAny(location, ps);

// ---- work authorisation ----
const countryOf = (p: string) => { const c = canon(p); return Object.keys(REGIONS).find((k) => cities(k).indexOf(c) >= 0) || c; };
export const countriesIn = (l: string) => { const c = loc(l); return Object.keys(REGIONS).filter((k) => word(c, k) || cities(k).some((x) => word(c, x))); };

export type Visa = 'off' | 'none' | 'needed' | 'unknown';
/** Whether visa sponsorship matters for this job. */
export function visaFor(j: Job, r: Rules): Visa {
  if (!r.workAuth) return 'off';
  const auth = r.workAuth.map(countryOf);
  const ok = (c: string) => auth.some((a) => a === c || (!!GROUPS[a] && inAny(c, [a])));
  const l = loc(j.location), found = countriesIn(j.location);
  if (found.some(ok) || auth.some((a) => word(l, a))) return 'none';
  const region = Object.keys(GROUPS).concat(['sea', 'eu', 'emea']).find((g) => word(l, g));
  const covers = (c: string) => !!region && (inAny(c, [region === 'sea' ? 'southeast asia' : region === 'eu' ? 'europe' : region]) || (region === 'apac' && inAny(c, ['asia'])));
  if (j.remote && !found.length) {
    if (r.remote === 'from') {
      const home = r.remoteFrom.filter((p) => !region || inAny(region, [p]) || inAny(p, [region]));
      if (home.some((p) => ok(countryOf(p)) || auth.some((a) => inAny(a, [p]) && (!region || covers(a))))) return 'none';
      return home.length ? 'needed' : 'unknown';
    }
    if (!region) return 'none';
  }
  if (found.length) return 'needed';
  if (region) return auth.some(covers) ? 'none' : 'needed';
  return 'unknown';
}
const SP = '((visa|work|employment|immigration|employer|h-?1b|work permit)\\s+){0,2}sponsorship';
const NOT = "(unable to|not able to|cannot|can't|can not|do not|don't|does not|doesn't|will not|won't|are not|is not|aren't|isn't)";
const REFUSAL = [
  `\\b${NOT}\\s+(currently\\s+|be able to\\s+)?(offer|provide|support|offering|providing)\\s+(any\\s+)?${SP}`,
  `\\b${NOT}\\s+(currently\\s+|be able to\\s+)?sponsor(ing)?\\s+(any\\s+)?(work\\s+|employment\\s+)?(visas?|work permits?|candidates|applicants|for this|this role|h-?1b)`,
  `\\bno\\s+(visa|work|employment|immigration|h-?1b)\\s+(visa\\s+)?sponsorship\\b`,
  `\\b${SP}\\s+(is\\s+|will\\s+)?(not\\s+(be\\s+)?(available|offered|provided|possible)|unavailable|isn't\\s+(available|offered|provided))`,
  `\\bwithout\\s+(the\\s+)?(need\\s+(for|of)\\s+|requiring\\s+|needing\\s+)?(current\\s+or\\s+future\\s+)?(company\\s+)?${SP}`,
  `\\bnot\\s+eligible\\s+for\\s+${SP}`,
  `\\b${NOT}\\s+(currently\\s+|be able to\\s+)?(offer|provide|support)\\s+(any\\s+)?(work\\s+)?visa\\s+(support|assistance|transfers?)`,
].map((s) => new RegExp(s));
const RIGHTS = [
  `\\b(must|need to|required to|should)\\s+(already\\s+)?(have|hold|possess)\\s+(an?\\s+|the\\s+|full\\s+|existing\\s+|current\\s+|valid\\s+|permanent\\s+|unrestricted\\s+)+(existing\\s+|current\\s+|valid\\s+|permanent\\s+|unrestricted\\s+|full\\s+)?(right to work|work rights|work permit|work authori[sz]ation)`,
  `\\b(must|need to)\\s+(already\\s+)?be\\s+(legally\\s+)?(authori[sz]ed|eligible|entitled|permitted)\\s+to\\s+work\\b`,
  `\\b(existing|current|pre-existing)\\s+(right to work|work rights|work authori[sz]ation)\\s+(is\\s+)?(required|essential|mandatory)`,
  `\\bonly\\s+(open to|accepting|considering)\\s+[^.]{0,40}(citizens|permanent residents)`,
  `\\b(citizens|citizenship)\\s+(or|and|/)\\s+(permanent residents?|green card holders?)\\s+only`,
].map((s) => new RegExp(s));
/** The posting's own words refusing sponsorship, or ''. */
export function visaRefusal(text = '') {
  const t = text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/with or without/g, '');
  const offers = /(we|will|can|do|happy to)\s+(offer|provide|support|sponsor)\w*\s+(visa|work|relocation and visa|sponsor)|visa sponsorship (is )?(available|offered|provided)/.test(t);
  for (const re of offers ? REFUSAL : REFUSAL.concat(RIGHTS)) { const m = t.match(re); if (m) return m[0]; }
  return extra.refusals.find((p) => t.indexOf(p) >= 0) || '';
}
export const refusesVisa = (text = '') => !!visaRefusal(text);
export const VISA_WORDS = /(?<!bin |bank |event |executive |senior |stakeholder )sponsorship(?!s)|\b(no|needs?|requires?|without|visa|employer|work|unconfirmed|lacks?)\s+(visa\s+)?sponsor|\bvisas\b|\bimmigration\b|(work|employment|immigration|need\w*|requir\w*)\s+(a\s+)?visa\b|\bvisa\s+(status|support|requirement|needed|required|sponsor|transfer|holder|issues?)|work (permit|authori[sz]ation|rights|eligibility)|right to work|(authori[sz]ed|eligible) to work/i;
export const dropVisa = (s: string) => (VISA_WORDS.test(s) ? s.replace(/([.!?])\s+/g, '$1\n').split(/;\s*|\n/).filter((c) => !VISA_WORDS.test(c)).join('; ').replace(/([.!?]);/g, '$1').trim() : s);

const titleNorm = (s: string) => norm(s).replace(/\bsr\b/g, 'senior').replace(/\bjr\b/g, 'junior').replace(/\bmgr\b/g, 'manager').replace(/\bpm\b/g, 'product manager');
export function titleMatches(title: string, r: Rules) {
  const t = ' ' + titleNorm(title) + ' ';
  return r.titles.some((x) => t.indexOf(` ${titleNorm(x)} `) >= 0) && !r.excludeTitles.some((x) => has(title, x));
}

export function levelOf(title: string): number {
  const t = titleNorm(title);
  for (const [w, n] of extra.levels) if (word(t, titleNorm(w))) return n;
  const tests: [number, RegExp][] = [[0, /\bintern(ship)?\b/], [6, /\b(vp|vice president|chief|cpo|cto|svp|evp)\b/], [5, /\b(director|head of)\b/],
    [4, /\b(lead|principal|staff|group)\b/], [3, /\b(senior|iii)\b/], [1, /\b(junior|associate|entry|graduate|apm)\b|\b(manager|engineer|analyst|designer|developer|scientist|owner) i$/]];
  for (const [n, re] of tests) if (re.test(t)) return n;
  return /\b(mid|intermediate|ii)\b/.test(t) ? 2 : -1; // -1: no level in the title; the model judges
}

/** `why` is a short code for counts. `detail` is the same in plain words. */
export interface Verdict { ok: boolean; miss?: string; why?: string; detail?: string }

export function evaluate(j: Job, r: Rules): Verdict {
  const no = (why: string, detail = why): Verdict => ({ ok: false, why, detail });
  const misses: string[] = [];
  if (!titleMatches(j.title, r)) return no('title', 'Title does not contain any of your job titles');
  const bad = r.excludeCompanies.find((c) => has(j.company, c));
  if (bad) return no('excluded company', `${bad} is on your excluded companies list`);
  const kw = r.excludeKeywords.find((k) => has(`${j.title} ${j.company} ${(j.tags || []).join(' ')}`, k));
  if (kw) return no('excluded keyword', `Your excluded keyword "${kw}" is in the title, company or company tags`);

  if (r.seniority.length) {
    const lv = levelOf(j.title);
    const dist = lv < 0 ? 0 : Math.min(...r.seniority.map((s) => Math.abs(LEVELS.indexOf(s) - lv)));
    if (dist > 1 || (dist === 1 && !r.seniorityFlexible)) return no('seniority', `Title reads as ${LEVELS[lv]} level, and you want ${r.seniority.join(' or ')}`);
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
    if (!ok) { if (inAny(loc, r.flexibleLocations)) misses.push(`location ${loc}`); else return no('location', j.remote && !listed ? `Remote from "${loc.slice(0, 80)}", outside your places` : `"${loc.slice(0, 80)}" is outside your places`); }
  }
  if (r.minPay && j.pay) {
    const want = yearlyUsd(r.minPay.amount, r.minPay.currency, r.minPay.period), got = yearlyUsd(j.pay.max, j.pay.currency, j.pay.period);
    if (want && got && got < want) {
      if (!r.minPay.flexible || got < want * (1 - r.minPay.margin)) return no('pay', `Pays up to ${j.pay.currency} ${j.pay.max} a ${j.pay.period}, about ${Math.round((1 - got / want) * 100)}% below your minimum`);
      misses.push(`pay about ${Math.round((1 - got / want) * 100)}% below target`);
    }
  }
  if (j.description && r.workAuth && refusesVisa(j.description) && visaFor(j, r) === 'needed') return no('no visa sponsorship', 'Posting refuses visa sponsorship, and you need it there');
  const lv = checkLevel(j, r), lang = titleLanguage(j.title, r);
  if (lv.out) return no(lv.out, lv.out + (lv.rule ? ` (level rule: ${lv.rule})` : ''));
  if (lang) return no('language in the title', `The title says "${lang}", which is not one of your languages`);
  if (misses.length > 1) return no('several flexible misses', `Misses more than one preference: ${misses.join('; ')}`);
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
const co = (s: string) => norm(s).replace(/\b(inc|ltd|llc|limited|gmbh|pvt|private|corp|corporation|plc|technologies|technology|group|holdings)\b/g, '').replace(/\s+/g, '');
const toks = (s: string) => titleNorm(s).split(' ').filter(Boolean);
const sim = (a: string[], b: string[]) => { const i = a.filter((x) => b.indexOf(x) >= 0).length; return i / Math.max(1, a.length + b.length - i); };
export const keysOf = (j: Pick<Job, 'id' | 'url' | 'aliases'>) => [j.id, linkKey(j.url), ...(j.aliases || [])].filter(Boolean);
const NOISE = /^(remote|hybrid|city|area|office|onsite|site|on|in|greater|metropolitan|metro|region|the|and|or|based|district|province|state|central|bay)$/;
const placeWords = (l: string) => loc(l).split(' ').filter((w) => w.length > 1 && !NOISE.test(w));
/** Title without gender tags, work mode or a trailing location. */
const coreTitle = (t: string, l: string) => {
  const pw = placeWords(l);
  return toks(t.replace(/\((m\/w\/d|m\/f\/d|f\/m\/[dx]|w\/m\/d|all genders|remote|hybrid|on-?site)\)/gi, ' ')).filter((w) => pw.indexOf(canon(w)) < 0 && !/^(remote|hybrid|and)$/.test(w));
};
function samePlace(a: string, b: string, loose: boolean) {
  const la = placeWords(a), lb = placeWords(b);
  if (!la.length || !lb.length) return true;
  if (la.some((w) => lb.indexOf(w) >= 0)) return true;
  if (!loose) return false;
  // "Greater X Area" matches a posting that lists only X's country.
  const ca = countriesIn(a), cb = countriesIn(b);
  const bare = (l: string, c: string) => word(loc(l), c) && !cities(c).some((x) => word(loc(l), x));
  return ca.some((c) => cb.indexOf(c) >= 0 && (bare(a, c) || bare(b, c)));
}

type Ident = Pick<Job, 'id' | 'url' | 'title' | 'company' | 'location' | 'aliases'>;
export function sameJob(a: Ident, b: Ident): boolean {
  const kb = keysOf(b);
  if (keysOf(a).some((k) => kb.indexOf(k) >= 0)) return true;
  if (!a.company || co(a.company) !== co(b.company)) return false;
  // Two live postings on the same board system with different IDs are distinct unless titles are identical.
  const sameSrc = a.id.split(':')[0] === b.id.split(':')[0];
  if (sameSrc) return toks(a.title).join(' ') === toks(b.title).join(' ') && samePlace(a.location, b.location, false);
  const ta = coreTitle(a.title, a.location + ' ' + b.location), tb = coreTitle(b.title, a.location + ' ' + b.location);
  if (levelOf(a.title) !== levelOf(b.title)) return false;
  const exact = ta.join(' ') === tb.join(' ');
  return (exact || sim(ta, tb) >= 0.8) && samePlace(a.location, b.location, exact);
}

// ---- tracker matching ----
const PAREN = /[([{]([^)\]}]*)[)\]}]/g;
const REQ_ID = /(?:\b(?:job|req(?:uisition)?|vacancy|posting|position|ref(?:erence)?|jid|gh|linkedin|greenhouse)[\s_-]*(?:id|no\.?|number|code)?|\bid|\bref)\s*[:#._-]?\s*[a-z]{0,4}-?\d{3,}[a-z]?\b|#\s*\d{3,}|\b(?:r|jr|req|ref|jid)-?\d{4,}[a-z]?\b/gi;
const NOTE = /^(m\/w\/d|m\/f\/d|f\/m\/[dx]|w\/m\/d|[mfwdx]\/[mfwdx](\/[mfwdx])?|all genders|remote|hybrid|on-?site|in[- ]office|full[- ]time|contract|fixed[- ]term)$/i;
const GENERIC = /^(senior|junior|lead|staff|principal|group|associate|head|of|director|chief|vp|vice|president|intern|product|manager|management|owner|engineer|engineering|software|designer|design|analyst|specialist|consultant|marketing|program|project|data|scientist|the|for|in|i|ii|iii|iv)$/;
const singular = (w: string) => (w.length > 4 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);

function aliases(c: string) {
  const inner: string[] = [];
  const outer = c.replace(PAREN, (_, x) => { inner.push(x); return ' '; });
  return [outer, ...inner].reduce<string[]>((a, x) => a.concat(x.split(/\s+\/\s+|\s*\|\s*|\s+(?:aka|fka|formerly|now)\s+/i)), []).map(co).filter((x) => x.length > 1);
}
function titleParts(t: string, l: string) {
  const notes: string[] = [];
  const pw = placeWords(l);
  const words = (s: string) => coreTitle(s, l).filter((w) => !/^(of|the|for|in|at|to)$/.test(w)).map(singular);
  let base = t.replace(PAREN, (_, x: string) => {
    const s = x.trim();
    if (levelOf(s) >= 0 && words(s).length <= 2) return ` ${s} `;
    const rest = s.replace(REQ_ID, ' ').trim();
    if (rest && !NOTE.test(rest) && !/^\W*\d+\W*$/.test(rest) && words(rest).length && !words(rest).every((w) => pw.indexOf(w) >= 0)) notes.push(rest);
    return ' ';
  });
  base = base.replace(REQ_ID, ' ');
  let core = words(base);
  // "Product Manager (Payments)": the bracket is the only thing that tells the role apart.
  if (notes.length && core.every((w) => GENERIC.test(w))) return { core: core.concat(words(notes.join(' '))), notes: [] as string[] };
  return { core, notes: words(notes.join(' ')) };
}
const sameSet = (a: string[], b: string[]) => a.length > 0 && a.every((w) => b.indexOf(w) >= 0) && b.every((w) => a.indexOf(w) >= 0);
const longIds = (s: string): string[] => s.match(/\d{7,}/g) || [];

/** Looser match between a job and a hand-kept tracker row. */
export function inTracker(j: Ident, t: Ident): boolean {
  if (sameJob(j, t)) return true;
  const ids = longIds((t.title.match(REQ_ID) || []).join(' '));
  if (ids.length && keysOf(j).some((k) => longIds(k).some((x) => ids.indexOf(x) >= 0))) return true;
  const ca = aliases(j.company), cb = aliases(t.company);
  if (!ca.some((c) => cb.indexOf(c) >= 0)) return false;
  const kj = linkKey(j.url), kt = linkKey(t.url), src = kj.split(':')[0];
  // Different postings on the same board stay distinct.
  if (kt && kj !== kt && /^(greenhouse|lever|ashby)$/.test(src) && kt.split(':')[0] === src) return false;
  const tl = /^(not (checked|confirmed|known)|unknown|n\/?a|tbd|-)$/i.test(t.location.trim()) ? '' : t.location;
  const l = j.location + ' ' + tl;
  const a = titleParts(j.title, l), b = titleParts(t.title, l);
  const lv = (x: string) => levelOf(x.replace(/[()[\]]/g, ' '));
  if (lv(j.title) !== lv(t.title)) return false;
  const full = sameSet(a.core.concat(a.notes), b.core.concat(b.notes));
  const near = sameSet(a.core, b.core) && (!a.notes.length || !b.notes.length || sim(a.notes, b.notes) >= 0.5);
  return (full || near) && samePlace(j.location, tl, true);
}

// ---- tiers and selection ----
export type Tier = 'Strong' | 'Okay' | 'Worth a look';
export function tierOf(score: number, miss?: string, r: Rules = DEFAULT_RULES): Tier | null {
  if (miss) return score >= r.strongScore ? 'Worth a look' : null;
  return score >= r.strongScore ? 'Strong' : score >= r.okayScore ? 'Okay' : null;
}
export function select<T extends { tier?: Tier | null; score?: number }>(all: T[], r: Rules = DEFAULT_RULES, company?: (x: T) => string) {
  const by = (t: Tier) => all.filter((x) => x.tier === t).sort((a, b) => (b.score || 0) - (a.score || 0));
  const strong = by('Strong'), okay = by('Okay'), look = by('Worth a look');
  const picked: T[] = [], per: Record<string, number> = {};
  const take = (list: T[], n: number) => {
    for (const x of list) {
      if (n <= 0) break;
      const k = company ? co(company(x)) : '';
      if (k && r.maxPerCompany && (per[k] || 0) >= r.maxPerCompany) continue;
      per[k] = (per[k] || 0) + 1; picked.push(x); n--;
    }
  };
  take(strong, r.maxStrong);
  take(okay, r.minBriefing - picked.length);
  take(look, r.maxWorthALook);
  return { picked, more: strong.concat(okay, look).filter((x) => picked.indexOf(x) < 0) };
}

/** Stricter match for attaching a board posting to an alert lead. */
export function leadMatch(lead: Pick<Job, 'title' | 'location'>, j: Pick<Job, 'title'> & { location?: string }, strict: boolean) {
  const a = titleNorm(lead.title), b = titleNorm(j.title);
  if (a !== b && (strict || levelOf(a) !== levelOf(b) || sim(toks(a), toks(b)) < 0.75)) return false;
  if (j.location === undefined) return true;
  const la = loc(lead.location), lb = loc(j.location);
  if (!la || !lb) return !strict;
  const skip = /^(remote|hybrid|city|area|office|onsite|site|greater|metropolitan|region|the|and|based)$/;
  const ta = la.split(' ').filter((w) => w.length > 2 && !skip.test(w)), tb = lb.split(' ');
  if (ta[0] && tb.indexOf(ta[0]) >= 0) return true;
  if (strict) return false;
  const ca = countriesIn(lead.location);
  return ta.some((w) => tb.indexOf(w) >= 0) || countriesIn(j.location).some((c) => ca.indexOf(c) >= 0);
}

// ---- matching applications found in email ----
export const sameCompany = (a: string, b: string) => { const cb = aliases(b); return aliases(a).some((c) => cb.indexOf(c) >= 0); };
/** True when one name extends the other, such as "Acme" and "Acme India". */
export const nearCompany = (a: string, b: string) => {
  const cb = aliases(b);
  return aliases(a).some((x) => cb.some((y) => x !== y && Math.min(x.length, y.length) >= 4 && (x.indexOf(y) === 0 || y.indexOf(x) === 0)));
};
const reqKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Requisition ids written in a tracker title or posting link. */
export function reqIds(t: { title: string; url: string }): string[] {
  const ids = (t.title.match(REQ_ID) || []).map((m) => (m.match(/[a-z]{0,4}-?\d{3,}[a-z]?$/i) || [''])[0]);
  const u = t.url.match(/(?:_|\/jobs?\/|\/)((?:r|jr|req|ref)-?\d{4,}[a-z]?)(?:-\d+)?(?:[/?#]|$)/i) || t.url.match(/\/jobs?\/(?:job\/)?(\d{5,})(?:[/?#]|$)/i);
  if (u) ids.push(u[1]);
  return ids.map(reqKey).filter(Boolean);
}
export const hasReq = (t: { title: string; url: string }, req: string) => {
  const k = reqKey(req);
  return !!k && (reqIds(t).indexOf(k) >= 0 || (k.length >= 5 && reqKey(t.title + ' ' + t.url).indexOf(k) >= 0));
};
/** Loose overlap used to hold back a possible duplicate. */
export function nearTitle(a: string, b: string) {
  if (!b.trim() || /\b(unknown|not (confirmed|known|specified|stated)|tbd|unspecified)\b/i.test(b)) return true;
  const x = titleParts(a, '').core, y = titleParts(b, '').core;
  if (!x.length || !y.length) return false;
  const within = (p: string[], q: string[]) => p.every((w) => q.indexOf(w) >= 0);
  if (within(x, y) || within(y, x)) return true;
  const sx = x.filter((w) => !GENERIC.test(w)), sy = y.filter((w) => !GENERIC.test(w));
  return sim(x, y) >= 0.6 || (sx.length > 0 && sy.length > 0 && sim(sx, sy) >= 0.5);
}
