import { DIRECTORY, LEVELS, pair, parseBoard, type Board } from './config';
import type { Http } from './sources';
import { FX } from './text';

export const RATES_URL = 'https://open.er-api.com/v6/latest/USD';
export const DEFAULTS_URL = 'https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/defaults.json';
const DAY = 864e5;

/** Data only. Lists add to the built-in ones; `boards` replaces the built-in directory. */
export interface Shared { boards: Board[]; locationAliases: string[]; seniorityWords: string[]; visaRefusals: string[] }
export const BUILTIN: Shared = { boards: DIRECTORY, locationAliases: [], seniorityWords: [], visaRefusals: [] };
export interface Cache { at: number; rates?: Record<string, number>; shared?: Shared }

const strings = (v: unknown, max: number, ok: (s: string) => boolean): string[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max || !v.every((s) => typeof s === 'string' && s.length <= 100 && ok(s))) throw new Error('bad list');
  return v;
};
export function parseShared(body: string): Shared {
  if (body.length > 200000) throw new Error('too large');
  const d = JSON.parse(body);
  if (!d || d.schema !== 1) throw new Error('bad defaults');
  let boards = DIRECTORY;
  if (d.boards !== undefined) {
    if (!Array.isArray(d.boards) || !d.boards.length || d.boards.length > 500) throw new Error('bad boards');
    boards = d.boards.map((b: any) => ({ ...parseBoard(b), tags: strings(b.tags, 10, () => true) }));
  }
  return { boards,
    locationAliases: strings(d.locationAliases, 300, (s) => !!pair(s)),
    seniorityWords: strings(d.seniorityWords, 100, (s) => LEVELS.indexOf(pair(s)?.[1] || '') >= 0),
    // Literal phrases only, and they must be about sponsorship.
    visaRefusals: strings(d.visaRefusals, 50, (s) => s.length >= 12 && /sponsor|visa/i.test(s)) };
}

/** Converts units-per-USD to USD-per-unit. Known currencies must stay within 2x of built-in rates. */
export function parseRates(body: string): Record<string, number> {
  const d = JSON.parse(body);
  if (d.result !== 'success' || d.base_code !== 'USD' || d.rates?.USD !== 1) throw new Error('bad rates');
  const out: Record<string, number> = {};
  let bad = 0;
  for (const c of Object.keys(d.rates)) {
    const v = d.rates[c];
    if (!/^[A-Z]{3}$/.test(c) || typeof v !== 'number' || !(v > 0) || !isFinite(v)) continue;
    const usd = Number((1 / v).toPrecision(5));
    if (FX[c] && (usd > FX[c] * 2 || usd < FX[c] / 2)) { bad++; continue; }
    out[c] = usd;
  }
  if (bad > 3 || Object.keys(FX).filter((c) => out[c]).length < 15) throw new Error('implausible rates');
  return out;
}

/** Refreshes at most daily and keeps the last good values on failure. */
export function refresh(cache: Cache | null, http: Http, now: number, shared: boolean): Cache {
  if (cache && now - cache.at < DAY) return cache;
  const next: Cache = { ...cache, at: now };
  const urls = shared ? [RATES_URL, DEFAULTS_URL] : [RATES_URL];
  try {
    const [r, s] = http(urls.map((url) => ({ url })));
    try { if (r.status === 200) next.rates = parseRates(r.body); } catch { /* keep last good */ }
    try { if (s && s.status === 200) next.shared = parseShared(s.body); } catch { /* keep last good */ }
  } catch { /* keep last good */ }
  return next;
}
