export type BoardKind = 'greenhouse' | 'lever' | 'ashby';
export interface Board { kind: BoardKind; slug: string; company: string; tags?: string[]; eu?: boolean }
export interface Pay { min: number; max: number; currency: string; period: 'year' | 'month' | 'hour' }

export interface Job {
  id: string; source: string; title: string; company: string; location: string; url: string;
  description?: string; remote?: boolean; pay?: Pay; payText?: string; verified: boolean;
  aliases?: string[]; detailUrl?: string; tags?: string[]; board?: string;
}

export const LEVELS = ['intern', 'junior', 'mid', 'senior', 'lead', 'director', 'executive'];

/** Rules the agent may change after the user confirms. */
export interface Rules {
  profile: string;
  guidance: string;            // soft preferences passed to the model
  titles: string[];            // a job must match one
  excludeTitles: string[];
  keywords: string[];          // ranking boost only
  seniority: string[];         // empty = any
  seniorityFlexible: boolean;  // one level off can be "Worth a look"
  locations: string[];         // cities, countries or regions; empty = any
  flexibleLocations: string[]; // outside `locations` but eligible for "Worth a look"
  remote: 'any' | 'from' | 'none';
  remoteFrom: string[];
  excludeCompanies: string[];
  excludeKeywords: string[];
  minPay: { amount: number; currency: string; period: 'year' | 'month'; flexible: boolean; margin: number } | null;
  workAuth: string[] | null;   // countries needing no sponsorship; null = rule off
  boards: Board[];             // watch list, read daily
  useDirectory: boolean;
  boardsPerDay: number;
  strongScore: number; okayScore: number; scoringNotes: string;
  maxStrong: number; minBriefing: number; maxWorthALook: number;
  locationAliases: string[];   // "alias=place"
  seniorityWords: string[];    // "word=level"
  languages: string[];         // working languages; empty = infer from profile
  maxPerCompany: number;       // per briefing; 0 = no limit
  juniorYearsMax: number;      // exclude closed ranges topping out at this; 0 = off
  flexibleLeveling: boolean;   // ignore years when the posting will relevel
  openYearsNeedSenior: boolean; // keep an open minimum below juniorYearsMax only if the role looks senior
  levelRules: string[];        // "place=India|title=senior product manager|action=below"
  specialistGap: 'exclude' | 'keep'; // one gap in an otherwise close match
  languagePreference: 'required' | 'strong'; // strong also excludes a strong preference the candidate lacks
  homePlaces: string[];        // inside these, the location match bars are not applied; empty with relaxedMatchPlaces empty = off
  relaxedMatchPlaces: string[]; // close domain is enough even if day-to-day work is only a partial overlap
  adjust: string[];            // score changes learned from the user's answers, like "title:lending=+5"
}

/** Settings only the owner changes, on the settings page or the Settings tab. */
export interface Settings {
  hour: number; timeZone: string; shadow: boolean; notify: 'email' | 'none'; workspaceUrl: string;
  forwarders: string[]; includeTrash: boolean; agentSync: boolean; sharedDefaults: boolean;
  tracker: TrackerMap | null;
  model: string;               // scoring model id
  reasoningEffort: '' | 'low' | 'medium' | 'high' | 'xhigh'; // empty = the model's own default, sent explicitly
}
export interface TrackerMap { sheetId: string; tab: string; columns: Record<string, string>; statuses: Record<string, string> }

export const DEFAULT_RULES: Rules = {
  profile: '', guidance: '', titles: [], excludeTitles: [], keywords: [], seniority: [], seniorityFlexible: true,
  locations: [], flexibleLocations: [], remote: 'any', remoteFrom: [], excludeCompanies: [], excludeKeywords: [],
  minPay: null, workAuth: null, boards: [], useDirectory: true, boardsPerDay: 20,
  strongScore: 80, okayScore: 60, scoringNotes: '', maxStrong: 10, minBriefing: 5, maxWorthALook: 2, locationAliases: [], seniorityWords: [], languages: [], maxPerCompany: 2,
  juniorYearsMax: 0, flexibleLeveling: true, openYearsNeedSenior: false, levelRules: [], specialistGap: 'exclude', languagePreference: 'required', homePlaces: [], relaxedMatchPlaces: [], adjust: [],
};
export const DEFAULT_SETTINGS: Settings = {
  hour: 8, timeZone: 'UTC', shadow: true, notify: 'email', workspaceUrl: '', forwarders: [], includeTrash: false,
  agentSync: false, sharedDefaults: true, tracker: null,
  model: 'grok-4.20-0309-non-reasoning', reasoningEffort: '',
};

const b = (kind: BoardKind, slug: string, company: string, tags: string): Board => ({ kind, slug, company, tags: tags.split(' ') });
/** Public boards checked live on 2026-12-30. */
export const DIRECTORY: Board[] = [
  b('greenhouse', 'stripe', 'Stripe', 'payments fintech'),
  b('greenhouse', 'airbnb', 'Airbnb', 'travel marketplace'),
  b('greenhouse', 'figma', 'Figma', 'design saas'),
  b('greenhouse', 'gitlab', 'GitLab', 'devtools saas remote'),
  b('greenhouse', 'monzo', 'Monzo', 'fintech banking'),
  b('greenhouse', 'n26', 'N26', 'fintech banking'),
  b('greenhouse', 'ebanx', 'EBANX', 'payments fintech'),
  b('greenhouse', 'xendit', 'Xendit', 'payments fintech'),
  b('greenhouse', 'thunes', 'Thunes', 'payments fintech'),
  b('greenhouse', 'ebury', 'Ebury', 'payments fintech'),
  b('greenhouse', 'careem', 'Careem', 'marketplace fintech'),
  b('greenhouse', 'razorpaysoftwareprivatelimited', 'Razorpay', 'payments fintech'),
  b('greenhouse', 'groww', 'Groww', 'fintech'),
  b('lever', 'nium', 'Nium', 'payments fintech'),
  b('lever', 'meesho', 'Meesho', 'ecommerce marketplace'),
  b('lever', 'zeta', 'Zeta', 'fintech banking'),
  b('lever', 'swile', 'Swile', 'fintech'),
  b('lever', 'palantir', 'Palantir', 'data ai'),
  b('ashby', 'airwallex', 'Airwallex', 'payments fintech'),
  b('ashby', 'checkout.com', 'Checkout.com', 'payments fintech'),
  b('ashby', 'ramp', 'Ramp', 'fintech ai'),
  b('ashby', 'plaid', 'Plaid', 'fintech payments'),
  b('ashby', 'qonto', 'Qonto', 'fintech banking'),
  b('ashby', 'notion', 'Notion', 'saas ai'),
  b('ashby', 'linear', 'Linear', 'devtools saas'),
];

export const LIMITS: Record<string, [number, number]> = { boardsPerDay: [0, 300], strongScore: [50, 100], okayScore: [30, 95], maxStrong: [1, 20], minBriefing: [0, 15], maxWorthALook: [0, 5], maxPerCompany: [0, 20], juniorYearsMax: [0, 30] };
export const MODELS = ['grok-4.20-0309-non-reasoning', 'grok-4.6', 'grok-4.7'];
const LEVEL_ACTIONS = ['note', 'below', 'above', 'far below', 'far above', 'exclude', 'accept'];
/** "place=India|title=senior product manager|action=below". Kept here so config does not import the matcher. */
function checkLevelRules(v: unknown): string[] {
  if (!Array.isArray(v) || v.length > 30) fail('levelRules must be a list');
  return (v as unknown[]).map((x) => {
    const s = str(x, 'levelRules', 300);
    let place = false, keyed = false;
    for (const part of s.split('|').map((p) => p.trim()).filter(Boolean)) {
      const i = part.indexOf('='), k = i > 0 ? part.slice(0, i).trim().toLowerCase() : '', val = i > 0 ? part.slice(i + 1).trim() : '';
      if (k === 'place' || k === 'company' || k === 'title' || k === 'not') { if (!val) fail('levelRules ' + k); if (k !== 'not') place = true; }
      else if (k === 'level') { const n = +val; if (!Number.isInteger(n) || n < -2 || n > 2) fail('levelRules level is -2 to 2'); keyed = true; }
      else if (k === 'years') { const n = +val; if (!(n >= 0 && n <= 30)) fail('levelRules years must be 0-30'); keyed = true; }
      else if (k === 'action' && LEVEL_ACTIONS.indexOf(val.toLowerCase()) >= 0) keyed = true;
      else fail(`levelRules: "${part.slice(0, 40)}" should look like place=India or action=below`);
    }
    if (!place || !keyed) fail('levelRules: each rule needs place, company or title, and level, years or action');
    return s;
  });
}
/** "title:lending=+5". Kinds are title, company and place, and one entry moves a score by at most 5. */
export const readAdjust = (s: string) => { const m = s.match(/^(title|company|place)\s*:\s*(.+?)\s*=\s*([+-]?[1-5])$/i); return m ? { kind: m[1].toLowerCase() as 'title' | 'company' | 'place', text: m[2], by: +m[3] } : null; };
export const pair = (s: string) => { const [a, b, c] = s.split('=').map((x) => x.trim().toLowerCase()); return a && b && c === undefined ? [a, b] : null; };

const fail = (m: string): never => { throw new Error('Invalid config: ' + m); };
const str = (v: unknown, k: string, max = 200) => (typeof v === 'string' && v.length <= max ? v.trim() : fail(k));
const list = (v: unknown, k: string, max = 150) =>
  Array.isArray(v) && v.length <= max ? v.map((x) => str(x, k)).filter(Boolean) : fail(k);
const bool = (v: unknown, k: string) => (typeof v === 'boolean' ? v : fail(k));
export const num = (v: unknown, k: string, lo: number, hi: number) =>
  typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : fail(`${k} must be ${lo}-${hi}`);
const oneOf = <T extends string>(v: unknown, k: string, opts: readonly T[]) =>
  opts.indexOf(v as T) >= 0 ? (v as T) : fail(`${k} must be one of ${opts.join(', ')}`);

export function parseBoard(x: any): Board {
  const slug = str(x?.slug, 'board slug', 80);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug)) fail('board slug ' + slug);
  return { kind: oneOf(x.kind, 'board kind', ['greenhouse', 'lever', 'ashby']), slug, company: str(x.company || slug, 'company'), eu: x.eu === true };
}

export function parseRules(input: any, base: Rules = DEFAULT_RULES): Rules {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('rules must be an object');
  const r: any = { ...base };
  for (const k of Object.keys(input)) {
    const v = input[k];
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_RULES, k)) fail('unknown rule ' + k);
    const d = (DEFAULT_RULES as any)[k];
    if (k === 'boards') {
      if (!Array.isArray(v) || v.length > 100) fail('boards');
      r.boards = v.map(parseBoard);
    } else if (k === 'minPay') {
      r.minPay = v === null ? null : {
        amount: num(v?.amount, 'minPay.amount', 1, 1e9), currency: str(v.currency, 'currency', 3).toUpperCase(),
        period: oneOf(v.period, 'period', ['year', 'month']), flexible: v.flexible !== false,
        margin: num(v.margin ?? 0.15, 'margin', 0, 0.5),
      };
    } else if (k === 'workAuth') r.workAuth = v === null ? null : list(v, k);
    else if (k === 'remote') r.remote = oneOf(v, k, ['any', 'from', 'none']);
    else if (LIMITS[k]) r[k] = Math.round(num(v, k, LIMITS[k][0], LIMITS[k][1]));
    else if (k === 'scoringNotes') r[k] = str(v, k, 1000);
    else if (k === 'levelRules') r.levelRules = checkLevelRules(v);
    else if (k === 'specialistGap') r.specialistGap = oneOf(v, k, ['exclude', 'keep']);
    else if (k === 'languagePreference') r.languagePreference = oneOf(v, k, ['required', 'strong']);
    else if (Array.isArray(d)) r[k] = list(v, k);
    else if (typeof d === 'boolean') r[k] = bool(v, k);
    else r[k] = str(v, k, 2500);
  }
  r.seniority = r.seniority.map((s: string) => oneOf(s.toLowerCase(), 'seniority', LEVELS));
  if (!r.titles.length) fail('add at least one title');
  if (r.okayScore >= r.strongScore) fail('okayScore must be below strongScore');
  for (const a of r.locationAliases) if (!pair(a)) fail('locationAliases entries look like "alias=place"');
  for (const a of r.adjust) if (!readAdjust(a)) fail('adjust entries look like "title:lending=+5", with at most 5 points');
  for (const a of r.seniorityWords) if (!pair(a) || LEVELS.indexOf(pair(a)![1]) < 0) fail('seniorityWords entries look like "word=level"');
  return r;
}

export function parseSettings(input: any, base: Settings): Settings {
  const s: any = { ...base };
  for (const k of Object.keys(input || {})) {
    const v = input[k];
    if (k === 'hour') s.hour = Math.floor(num(v, k, 0, 23));
    else if (k === 'timeZone') { s.timeZone = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(str(v, k, 60)) ? v : fail(k); }
    else if (k === 'notify') s.notify = oneOf(v, k, ['email', 'none']);
    else if (k === 'workspaceUrl') s.workspaceUrl = v && !/^https:\/\/[^\s"'<>]+$/.test(v) ? fail(k) : str(v, k, 500);
    else if (k === 'forwarders') s.forwarders = list(v, k, 5).map((e) => (/^[\w.+-]+@[\w.-]+\.\w+$/.test(e) ? e.toLowerCase() : fail('forwarder email')));
    else if (k === 'includeTrash' || k === 'agentSync' || k === 'sharedDefaults') s[k] = bool(v, k);
    else if (k === 'model') s.model = oneOf(v, k, MODELS);
    else if (k === 'reasoningEffort') s.reasoningEffort = v === '' ? '' : oneOf(v, k, ['low', 'medium', 'high', 'xhigh']);
    else fail('unknown setting ' + k);
  }
  return s;
}
