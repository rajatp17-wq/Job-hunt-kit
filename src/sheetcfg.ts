import { DEFAULT_RULES, DEFAULT_SETTINGS, MODELS, parseSettings, type Rules, type Settings } from './config';
import { clean, escCell } from './text';

/** The Settings tab: columns A Setting, B Value, C Help, D Key. */
export interface SettingsTab { read(): string[][]; write(rows: string[][]): void; set(row: number, value: string): void; add(row: number, cells: string[]): void }
export interface TabState { v: number; vals: Record<string, string>; base?: Record<string, string>; error?: string }

type K = keyof Rules;
const L = 'Separate with commas.';
export const FIELDS: [K, string, string][] = [
  ['titles', 'Job titles', `A job must contain one of these phrases. ${L}`],
  ['seniority', 'Levels', 'Any of: intern, junior, mid, senior, lead, director, executive. Blank means any.'],
  ['locations', 'Locations', `Cities, countries or regions. ${L} Blank means anywhere.`],
  ['remote', 'Remote jobs', 'any, from (only from the places below) or none.'],
  ['remoteFrom', 'Remote from', `Where you can work remotely. ${L}`],
  ['excludeCompanies', 'Excluded companies', L],
  ['excludeKeywords', 'Excluded keywords', `Skips jobs about these topics. ${L}`],
  ['excludeTitles', 'Excluded title words', L],
  ['workAuth', 'Countries needing no visa', `${L} "none" if you need sponsorship everywhere, "off" to ignore visas.`],
  ['languages', 'Working languages', `${L} Blank lets the AI infer them.`],
  ['guidance', 'Preferences', 'Plain sentences on what you want and what to avoid.'],
  ['scoringNotes', 'Extra scoring notes', 'Optional instructions for how the AI scores.'],
  ['keywords', 'Boost keywords', `These rank jobs higher. ${L}`],
  ['minPay', 'Minimum pay', 'Like "90000 EUR per year" or "6000 USD per month". Add ", firm" to never go below, or ", 10% below ok". Blank for none.'],
  ['maxPerCompany', 'Max roles per company', 'Per briefing. 0 means no limit.'],
  ['strongScore', 'Strong score', 'Minimum score for Strong (50-100).'],
  ['okayScore', 'Okay score', 'Minimum score for Okay (30-95). Lower it for more results.'],
  ['profile', 'Profile summary', 'A few sentences about your experience.'],
  ['seniorityFlexible', 'Allow one level off', 'yes or no.'],
  ['flexibleLocations', 'Backup locations', `Places you would consider for a great role. ${L}`],
  ['maxStrong', 'Max Strong roles', 'Per briefing (1-20).'],
  ['minBriefing', 'Fill briefing up to', 'Add Okay roles until this many (0-15).'],
  ['maxWorthALook', 'Max Worth a look roles', 'Per briefing (0-5).'],
  ['boards', 'Watched company boards', 'Like "lever/acme Acme". Separate with semicolons.'],
  ['useDirectory', 'Scan built-in boards', 'yes or no.'],
  ['boardsPerDay', 'Boards per day', '0-300.'],
  ['locationAliases', 'Location aliases', 'Like "nyc=new york". Separate with commas.'],
  ['seniorityWords', 'Level words', 'Like "guru=lead". Separate with commas.'],
  ['juniorYearsMax', 'Junior year limit', 'Exclude only when the posting body states a closed range that tops out at this many years. Open minimums such as 6+ and years in the title alone do not count. 0 turns the rule off.'],
  ['flexibleLeveling', 'Flexible leveling', 'yes or no. When yes, ignore years if the posting will set the title or grade from experience. Pay set from experience does not count.'],
  ['openYearsNeedSenior', 'Open minimums need a senior role', 'yes or no. When yes, an open minimum below the year limit stays only if the title, pay or scope looks senior.'],
  ['levelRules', 'Level rules', 'Like "place=India|title=senior product manager|not=lead, group|action=below". Separate rules with semicolons. Actions: note (slightly below: 4 points off, never dropped for that alone), below, above, far below, far above, exclude, accept.'],
  ['specialistGap', 'One specialist gap', 'exclude, or keep to rank a single gap lower when the rest of the match is close.'],
  ['languagePreference', 'Language preference', 'required excludes only a required language. strong also excludes a strong preference you lack. A mild preference does not exclude.'],
  ['homePlaces', 'Home places', 'Places where the location match bars are not applied. Separate with commas. Blank, together with a blank relaxed-match list, turns the location bars off.'],
  ['relaxedMatchPlaces', 'Relaxed match places', 'Places where a close domain match is enough even if day-to-day work is only a partial overlap. Separate with commas. Elsewhere, outside home places, a close match on both domain and day-to-day work is required.'],
];
type SK = 'model' | 'reasoningEffort';
export const SETTING_FIELDS: [SK, string, string][] = [
  ['model', 'Scoring model', `One of: ${MODELS.join(', ')}. Changing this does not rescore until you tick Rescore now.`],
  ['reasoningEffort', 'Reasoning effort', 'low, medium, high or xhigh. Blank uses the model default, which is high on grok-4.6 and grok-4.7.'],
];
export const HEAD = ['Setting', 'Value', 'Help', 'Key'];
const TEXT: K[] = ['guidance', 'scoringNotes', 'profile'];
const join = (a: string[]) => a.join(a.some((x) => x.indexOf(',') >= 0) ? '; ' : ', ');
const split = (s: string) => s.split(/[;\n]/.test(s) ? /[;\n]/ : ',').map((x) => x.trim()).filter(Boolean);
const tidy = (s: unknown) => String(s ?? '').replace(/\r\n/g, '\n').trim().replace(/^'(?=\s*[=+\-@＝＋－＠])/, '');

export function show(k: K, r: Rules): string {
  const v: any = r[k];
  if (k === 'workAuth') return v === null ? 'off' : v.length ? join(v) : 'none';
  if (k === 'minPay') return v ? `${v.amount} ${v.currency} per ${v.period}${!v.flexible ? ', firm' : v.margin !== 0.15 ? `, ${+(v.margin * 100).toFixed(2)}% below ok` : ''}` : '';
  if (k === 'boards') return v.map((b: any) => `${b.kind}/${b.slug}${b.eu ? '@eu' : ''} ${b.company}`).join('; ');
  if (k === 'levelRules') return v.join('; ');
  if (Array.isArray(v)) return join(v);
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return String(v);
}

export function readField(k: K, s: string): unknown {
  const d = DEFAULT_RULES[k], low = s.toLowerCase();
  if (TEXT.indexOf(k) >= 0) return s;
  if (k === 'remote' || k === 'specialistGap' || k === 'languagePreference') return low;
  if (k === 'levelRules') return s.split(/[;\n]/).map((x) => x.trim()).filter(Boolean);
  if (k === 'workAuth') return !s || low === 'off' ? null : low === 'none' ? [] : split(s);
  if (k === 'minPay') {
    if (!s || low === 'none') return null;
    const m = s.replace(/(\d),(?=\d{3})/g, '$1').match(/^(\d+(?:\.\d+)?)\s*([a-z]{3})\s*(?:per|a|\/)\s*(year|month)\s*(?:,\s*(?:(firm)|(\d+(?:\.\d+)?)\s*%\s*below(?:\s*ok)?))?$/i);
    if (!m) throw new Error('use a format like "90000 EUR per year"');
    return { amount: +m[1], currency: m[2], period: m[3].toLowerCase(), flexible: !m[4], margin: m[5] ? +m[5] / 100 : 0.15 };
  }
  if (k === 'boards') return s.split(/[;\n]/).map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = x.match(/^(\w+)\/([^\s@]+)(@eu)?(?:\s+(.+))?$/);
    if (!m) throw new Error(`"${x}" should look like "lever/acme Acme"`);
    return { kind: m[1].toLowerCase(), slug: m[2], company: m[4] || m[2], eu: !!m[3] };
  });
  if (Array.isArray(d)) return split(s);
  if (typeof d === 'boolean') {
    if (/^(yes|true|on)$/.test(low)) return true;
    if (/^(no|false|off)$/.test(low)) return false;
    throw new Error('use yes or no');
  }
  if (!/^\d+$/.test(s)) throw new Error('use a whole number');
  return +s;
}

const showSetting = (k: SK, s: Settings) => String(s[k] ?? '');
function readSetting(k: SK, v: string): unknown {
  if (k === 'model') {
    if (MODELS.indexOf(v) < 0) throw new Error('use ' + MODELS.join(', '));
    return v;
  }
  const low = v.toLowerCase();
  if (!low) return '';
  if (['low', 'medium', 'high', 'xhigh'].indexOf(low) < 0) throw new Error('use low, medium, high, xhigh or blank');
  return low;
}
export const label = (k: K) => FIELDS.find((f) => f[0] === k)![1];
const settingLabel = (k: SK) => SETTING_FIELDS.find((f) => f[0] === k)![1];
export const named = (msg: string) => FIELDS.reduce((m, [k, n]) => m.replace(new RegExp(`\\b${k}\\b`, 'g'), n), msg.replace(/^Invalid config: /, ''));
const cells = (rows: string[][]) => { const o: Record<string, { i: number; v: string }> = {}; rows.forEach((r, i) => { if (r[3]) o[r[3]] = { i, v: tidy(r[1]) }; }); return o; };
export const wantsRescore = (rows: string[][]) => /^(true|yes)$/i.test(cells(rows)._rescore?.v || '');
export function clearRescore(tab: SettingsTab, note = '') {
  const c = cells(tab.read());
  if (c._rescore) tab.set(c._rescore.i, 'FALSE');
  if (note && c._status) tab.set(c._status.i, escCell(clean(note, 400)));
}

const RUN = ['Kit status', '', 'Set by the kit. Updates every 15 minutes while live. Do not edit.', '_run'];
const runRow = (v: string) => [RUN[0], escCell(v), RUN[2], RUN[3]];
/** Writes only the status cell, so pending edits stay untouched. */
export function showRun(tab: SettingsTab, v: string) {
  const rows = tab.read(), c = cells(rows);
  if (c._run) { if (c._run.v !== v) tab.set(c._run.i, escCell(v)); }
  else if (c._status) tab.add(rows.length, runRow(v));
}

const TRACK = ['Track applications from email', 'no', 'yes or no. Reads new application confirmation emails in this Gmail and marks those roles Applied in your tracker. Unclear ones are listed in your briefing. While tracker writes are off, it only reports.', '_track'];
/** Reads the email-tracking switch. Returns null for an unreadable value, after putting the current one back. */
export function trackSwitch(tab: SettingsTab, on: boolean): boolean | null {
  const rows = tab.read(), c = cells(rows), cur = on ? 'yes' : 'no';
  if (!c._track) {
    if (c._status) { if (!c._run) tab.add(rows.length, runRow('')); tab.add(rows.length + (c._run ? 0 : 1), [TRACK[0], cur, TRACK[2], TRACK[3]]); }
    return on;
  }
  const v = c._track.v.toLowerCase();
  const want = /^(yes|true|on)$/.test(v) ? true : /^(no|false|off|)$/.test(v) ? false : null;
  const show = (want ?? on) ? 'yes' : 'no';
  if (c._track.v !== show) tab.set(c._track.i, show);
  return want;
}

type Cur = { v: number; rules: Rules };
type SetCur = { settings: Settings };
/** Applies pending edits field by field, then rewrites the tab from the current rules. */
export function syncTab(tab: SettingsTab, st: TabState | null, cur: Cur, apply: (patch: Partial<Rules>) => Cur, setCur: SetCur = { settings: DEFAULT_SETTINGS }, applySettings?: (patch: Partial<Settings>) => Settings): TabState {
  if (!cur.v) return st || { v: 0, vals: {} };
  const rows = tab.read(), c = cells(rows);
  const present = FIELDS.some(([k]) => c[k]);
  let next = cur, settings = setCur.settings;
  if (st && st.v && present) {
    try {
      const patch: any = {};
      for (const [k] of FIELDS) {
        if (!c[k] || st.vals[k] === undefined || c[k].v === st.vals[k]) continue;
        const now = tidy(show(k, cur.rules));
        if (c[k].v === now) continue;
        if (st.base && st.base[k] !== undefined && st.base[k] !== now) throw new Error(`${label(k)} was also changed elsewhere to "${clean(now, 80)}". Enter that value to accept it`);
        try { patch[k] = readField(k, c[k].v); } catch (e) { throw new Error(`${label(k)}: ${(e as Error).message}`); }
      }
      const sp: any = {};
      for (const [k] of SETTING_FIELDS) {
        if (!c[k] || st.vals[k] === undefined || c[k].v === st.vals[k]) continue;
        const now = tidy(showSetting(k, settings));
        if (c[k].v === now) continue;
        if (st.base && st.base[k] !== undefined && st.base[k] !== now) throw new Error(`${settingLabel(k)} was also changed elsewhere to "${clean(now, 80)}". Enter that value to accept it`);
        try { sp[k] = readSetting(k, c[k].v); } catch (e) { throw new Error(`${settingLabel(k)}: ${(e as Error).message}`); }
      }
      if (Object.keys(patch).length) next = apply(patch);
      if (Object.keys(sp).length && applySettings) settings = applySettings(parseSettings(sp, settings));
      else if (!Object.keys(patch).length && next.v === st.v && !st.error && FIELDS.every(([k]) => c[k]) && SETTING_FIELDS.every(([k]) => c[k])) return st;
    } catch (e) {
      const error = clean(named((e as Error).message), 300);
      if (error !== st.error && c._status) tab.set(c._status.i, escCell(`Not applied, still using earlier settings. ${error}.`));
      return { ...st, error };
    }
  }
  const out = [HEAD, ['Status', `Up to date (version ${next.v})`, 'Edits apply within 15 minutes while live, or at the next run.', '_status'],
    ['Rescore now', wantsRescore(rows) ? 'TRUE' : 'FALSE', 'Tick to rescore recent jobs within 15 minutes. Uses your daily budget.', '_rescore'],
    ...FIELDS.map(([k, n, h]) => [n, show(k, next.rules), h, k]),
    ...SETTING_FIELDS.map(([k, n, h]) => [n, showSetting(k, settings), h, k]),
    [RUN[0], c._run ? c._run.v : '', RUN[2], RUN[3]], [TRACK[0], c._track ? c._track.v : TRACK[1], TRACK[2], TRACK[3]]];
  tab.write(out.map((r) => r.map((x, i) => (i === 1 && r[3] === '_rescore' ? x : escCell(x)))));
  const back = cells(tab.read()), vals: Record<string, string> = {}, base: Record<string, string> = {};
  for (const [k] of FIELDS) { vals[k] = back[k] ? back[k].v : ''; base[k] = tidy(show(k, next.rules)); }
  for (const [k] of SETTING_FIELDS) { vals[k] = back[k] ? back[k].v : ''; base[k] = tidy(showSetting(k, settings)); }
  return { v: next.v, vals, base };
}
