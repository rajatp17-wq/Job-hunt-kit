import type { Job, Rules } from './config';
import { countriesIn, inPlaces, levelOf } from './match';
import { norm, yearlyUsd } from './text';

export interface LevelRule {
  place?: string[]; company?: string[]; title?: string[]; not?: string[];
  level?: number; years?: number; action?: string; raw?: string;
}
const ACTIONS = ['note', 'below', 'above', 'far below', 'far above', 'exclude', 'accept'];
const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
const words = (s: string) => ' ' + norm(s.replace(/\bsr\.?(?=\s)/gi, 'senior')) + ' ';
const hasPhrase = (hay: string, p: string) => words(hay).indexOf(words(p)) >= 0;

/** "place=India|title=senior product manager|not=lead, group|action=below". The first matching rule wins. */
export function parseLevelRules(v: unknown): string[] {
  if (!Array.isArray(v) || v.length > 30) throw new Error('levelRules must be a list');
  return v.map((x) => {
    const s = String(x).trim();
    readRule(s);
    return s;
  });
}

function readRule(s: string): LevelRule {
  const r: LevelRule = {};
  for (const part of s.split('|').map((x) => x.trim()).filter(Boolean)) {
    const i = part.indexOf('=');
    const k = i > 0 ? part.slice(0, i).trim().toLowerCase() : '';
    const val = i > 0 ? part.slice(i + 1).trim() : '';
    if (k === 'place' || k === 'company' || k === 'title' || k === 'not') r[k] = list(val);
    else if (k === 'level') { const n = +val; if (!Number.isInteger(n) || n < -2 || n > 2) throw new Error('levelRules level is -2 to 2'); r.level = n; }
    else if (k === 'years') { const n = +val; if (!(n >= 0 && n <= 30)) throw new Error('levelRules years must be 0-30'); r.years = n; }
    else if (k === 'action' && ACTIONS.indexOf(val.toLowerCase()) >= 0) r.action = val.toLowerCase();
    else throw new Error(`levelRules: "${part.slice(0, 40)}" should look like place=India or action=below`);
  }
  if (!r.place && !r.company && !r.title) throw new Error('levelRules: each rule needs place, company or title');
  if (r.level === undefined && r.years === undefined && !r.action) throw new Error('levelRules: each rule needs level, years or action');
  return r;
}

export function levelRule(j: Job, r: Rules): LevelRule | undefined {
  const cs = countriesIn(j.location), loc = ' ' + norm(j.location) + ' ';
  for (const raw of r.levelRules) {
    const x = readRule(raw);
    const place = !x.place || x.place.some((p) => cs.indexOf(p.toLowerCase()) >= 0 || loc.indexOf(' ' + norm(p) + ' ') >= 0);
    const company = !x.company || x.company.some((c) => hasPhrase(j.company, c));
    const title = !x.title || x.title.some((t) => hasPhrase(j.title, t));
    const blocked = (x.not || []).some((t) => hasPhrase(j.title, t));
    if (place && company && title && !blocked) return { ...x, raw };
  }
  return undefined;
}

const SENIOR = /\b(senior|sr|lead|staff|principal|head|director|chief|vp|group)\b/i;
/** Posting says the title or grade will be set from the candidate's experience. Pay alone varies in most postings, so it does not count. */
export const flexibleLevel = (text: string) =>
  /\b(open to|consider(?:s|ing)?|welcom(?:e|es|ing)) (?:candidates |applicants |people )?(?:with |at |across )?(?:a range of |varying |various |different )?(?:levels of experience|experience levels|seniority levels)\b/i.test(text)
  || /\b(?:re-?level(?:ed|led|ing)?|calibrated) (?:and re-?level(?:ed|led)? )?accordingly based on\b/i.test(text)
  || /\b(?:title|grade|(?<!\b(?:salary|pay|compensation) )level)\b.{0,40}\b(?:calibrated|determined|based on).{0,40}\b(?:experience|qualifications|expertise)\b/i.test(text);

const seniorPay = (j: Job, r: Rules) => {
  const want = r.minPay && yearlyUsd(r.minPay.amount, r.minPay.currency, r.minPay.period);
  const got = j.pay && yearlyUsd(j.pay.max, j.pay.currency, j.pay.period);
  return !!(want && got && got >= want * 1.5);
};

const YRS = /(?<![\d.,$€£₹])(\d{1,2})\s*(\+)?\s*(?:(?:-|–|—|to)\s*(\d{1,2})\s*(\+)?)?\s*(?:years?|yrs?)\b/gi;
export interface Years { lo: number; hi: number; open: boolean; text: string }

/** Overall experience asks. A smaller ask beside a larger one is treated as a subset. */
export function yearsAsked(title: string, text: string): Years[] {
  const all: Years[] = [];
  const scan = (s: string, titled: boolean) => {
    s.replace(YRS, (m, a, plus, b, bplus, at: number) => {
      const before = s.slice(Math.max(0, at - 50), at), after = s.slice(at + m.length, at + m.length + 40);
      if (/^\W*(ago|old|of (history|age|growth)|in business|running|warranty|anniversary)/i.test(after) || /(last|past|next|up to|founded|history|every)\W*$/i.test(before)) return m;
      if (!titled && !/experience|exp\b|worked|working|background|career|required|requirement|must|need/i.test(before + ' ' + m + ' ' + after)) return m;
      const lo = +a, hi = b && !bplus ? +b : 0;
      if (lo > 0 && lo <= 30 && (!hi || (hi > lo && hi <= 40))) all.push({ lo, hi, open: !hi, text: m.trim() });
      return m;
    });
  };
  scan(title, true);
  scan(text, false);
  const top = Math.max(0, ...all.map((y) => y.hi || y.lo));
  return all.filter((y) => (y.hi || y.lo) * 2 > top);
}

export const LEVEL_NOTE = 'Likely slightly below your experience';
/** `noted` means the user accepts a slightly lower level here, so it is mentioned and costs a few points, but never drops a job alone. */
export interface LevelCheck { out: string; off: number; note: string; rule?: string; noted?: boolean }

/** Code checks for years and configured title levels. `off` below 0 means the role looks junior. */
export function checkLevel(j: Job, r: Rules): LevelCheck {
  const rule = levelRule(j, r);
  const text = `${j.title}\n${j.description || ''}`;
  const max = rule?.years ?? r.juniorYearsMax;
  const senior = SENIOR.test(j.title) || seniorPay(j, r);
  const years = yearsAsked(j.title, j.description || '');
  const closed = max > 0 ? years.find((y) => !y.open && y.hi <= max) : undefined;
  const open = max > 0 && r.openYearsNeedSenior ? years.find((y) => y.open && y.lo < max) : undefined;
  const flex = r.flexibleLeveling && flexibleLevel(text);
  const noted = rule?.action === 'note';
  // A range that tops out below the limit is a clear no where the user already expects a lower level.
  if ((closed || (open && !senior)) && (!flex || (noted && closed))) {
    const y = closed || open!;
    return { out: `Asks for ${y.text}, at or below the ${max}-year limit`, off: -2, note: '', rule: rule?.years !== undefined ? rule.raw : undefined };
  }
  if (noted) return { out: '', off: 0, note: LEVEL_NOTE, noted, rule: rule!.raw };
  if (rule?.action === 'accept') return { out: '', off: 0, note: flex && (closed || open) ? 'Level is flexible' : '' };
  if (rule?.action === 'exclude') return { out: 'Excluded by a level rule', off: -2, note: '', rule: rule.raw };

  const forced = rule?.action === 'below' || rule?.level === -1 ? -1
    : rule?.action === 'far below' || (rule?.level !== undefined && rule.level <= -2) ? -2
    : rule?.action === 'above' || rule?.level === 1 ? 1
    : rule?.action === 'far above' || rule?.level === 2 ? 2 : 0;
  let off = forced;
  if (!off) {
    const lv = levelOf(j.title), shift = rule?.level || 0;
    const adj = lv < 0 ? -1 : Math.max(0, Math.min(6, lv + shift));
    const ts = r.seniority.map((s) => ['intern', 'junior', 'mid', 'senior', 'lead', 'director', 'executive'].indexOf(s)).filter((n) => n >= 0);
    if (lv >= 0 && ts.length) {
      const lo = Math.min(...ts), hi = Math.max(...ts);
      off = adj < lo ? Math.max(-2, adj - lo) : adj > hi ? Math.min(2, adj - hi) : 0;
    }
  }
  // A configured rule can exclude. Ordinary title distance stays with the existing seniority filter.
  if (forced <= -2) return { out: 'Looks well below the target level', off: forced, note: '', rule: rule?.raw };
  if (forced >= 2) return { out: 'Looks well above the target level', off: forced, note: '', rule: rule?.raw };
  const note = flex && (closed || open) ? 'Level is flexible' : off ? `Level looks ${off < 0 ? 'below' : 'above'} the target` : '';
  return { out: '', off, note, rule: forced || rule?.level ? rule?.raw : undefined };
}

const LANGS = ['german', 'french', 'spanish', 'dutch', 'italian', 'portuguese', 'polish', 'swedish', 'danish', 'norwegian', 'finnish', 'mandarin', 'chinese', 'cantonese', 'japanese', 'korean', 'arabic', 'russian', 'hindi', 'tamil', 'thai', 'vietnamese', 'indonesian', 'malay', 'turkish', 'hebrew'];
const STRONG = /\b(highly (?:valued|recommended|preferred)|strongly preferred|strong preference|must|required|mandatory|essential|fluent|native)\b/i;
const MILD = /\b(plus|nice to have|preferred|preferably|bonus|advantage|desirable|a plus)\b/i;

/** A language the candidate lacks. strength is strong or mild. */
export function languagePref(j: Job, r: Rules): { language: string; strength: 'strong' | 'mild'; quote: string } | null {
  const text = `${j.title}\n${j.description || ''}`;
  const known = (r.languages.length ? r.languages : ['English']).map((x) => x.toLowerCase());
  for (const lang of LANGS) {
    if (known.some((k) => k.indexOf(lang) >= 0 || lang.indexOf(k) >= 0)) continue;
    const re = new RegExp(`[^.\\n]{0,80}\\b${lang}\\b[^.\\n]{0,80}`, 'i');
    const m = text.match(re);
    if (!m) continue;
    const quote = m[0].trim();
    const bit = quote.split(/[;,]|\bbut\b/).find((b) => new RegExp('\\b' + lang + '\\b', 'i').test(b)) || quote;
    if (STRONG.test(bit) && !/\b(not required|not mandatory)\b/i.test(bit)) return { language: lang, strength: 'strong', quote: bit.trim() };
    if (MILD.test(bit) || /\badvantage\b/i.test(bit)) return { language: lang, strength: 'mild', quote: bit.trim() };
  }
  return null;
}

/** A language the title itself demands and the candidate lacks, quoted. "Mandarin required" or "German-speaking" count; a bare "Mandarin" or "preferred" does not. */
export function titleLanguage(title: string, r: Rules): string {
  if (/\b(preferred|a plus|nice to have|not (?:required|mandatory|needed)|optional)\b/i.test(title)) return '';
  const known = (r.languages.length ? r.languages : ['English']).map((x) => x.toLowerCase());
  for (const lang of LANGS) {
    if (known.some((k) => k.indexOf(lang) >= 0 || lang.indexOf(k) >= 0)) continue;
    const m = title.match(new RegExp(`\\b(?:(?:fluent|native|fluency|proficient|proficiency|must speak)(?: in)? ${lang}\\b|${lang}\\b[^|()\\[\\]]{0,20}?\\b(?:required|mandatory|must|speaking|speakers?|native|fluent|fluency)\\b)`, 'i'));
    if (m) return m[0].trim();
  }
  return '';
}

export type MatchBar = 'off' | 'home' | 'relaxed' | 'strict';
/** Which location match bar applies. Blank home and relaxed lists turn the bars off. */
export function matchBar(j: Job, r: Rules): MatchBar {
  if (!r.homePlaces.length && !r.relaxedMatchPlaces.length) return 'off';
  if (inPlaces(j.location, r.homePlaces)) return 'home';
  if (inPlaces(j.location, r.relaxedMatchPlaces)) return 'relaxed';
  return 'strict';
}
export function outsideHome(j: Job, r: Rules) {
  return matchBar(j, r) === 'strict';
}
