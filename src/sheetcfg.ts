import { DEFAULT_RULES, DEFAULT_SETTINGS, MODELS, parseSettings, type Rules, type Settings } from './config';
import { clean, escCell } from './text';

/** The Settings tab: columns A Setting, B Value, C Help, D Key. */
export interface SettingsTab { read(): string[][]; write(rows: string[][]): void; set(row: number, value: string): void }
export interface TabState { v: number; vals: Record<string, string>; base?: Record<string, string>; error?: string; sw?: Record<string, string>; swError?: string }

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
  ['juniorYearsMax', 'Junior year limit', 'Exclude when the posting or its title states a closed range that tops out at this many years, such as 5-7. Open minimums such as 6+ do not count. 0 turns the rule off.'],
  ['flexibleLeveling', 'Flexible leveling', 'yes or no. When yes, ignore years if the posting will set the title or grade from experience. Pay set from experience does not count.'],
  ['openYearsNeedSenior', 'Open minimums need a senior role', 'yes or no. When yes, an open minimum below the year limit stays only if the title, pay or scope looks senior.'],
  ['levelRules', 'Level rules', 'Like "place=India|title=senior product manager|not=lead, group|action=below". Separate rules with semicolons. Actions: note (slightly below: 4 points off, never dropped for that alone), below, above, far below, far above, exclude, accept.'],
  ['specialistGap', 'One specialist gap', 'exclude, or keep to rank a single gap lower when the rest of the match is close.'],
  ['languagePreference', 'Language preference', 'required excludes only a required language. strong also excludes a strong preference you lack. A mild preference does not exclude.'],
  ['homePlaces', 'Home places', 'Places where the location match bars are not applied. Separate with commas. Blank, together with a blank relaxed-match list, turns the location bars off.'],
  ['relaxedMatchPlaces', 'Relaxed match places', 'Places where a close domain match is enough even if day-to-day work is only a partial overlap. Separate with commas. Elsewhere, outside home places, a close match on both domain and day-to-day work is required.'],
  ['adjust', 'Learned score changes', 'Set by the kit from your answers, see the Learning tab. Like "title:lending=+5". Kinds are title, company and place, with at most 5 points. Separate with semicolons.'],
];
export type SK = 'hour' | 'timeZone' | 'notify' | 'model' | 'reasoningEffort' | 'forwarders';
export const SETTING_FIELDS: [SK, string, string][] = [
  ['hour', 'Daily run time', 'A whole hour, like "8:00" or "6 pm".'],
  ['timeZone', 'Time zone', 'Like "Asia/Singapore" or "America/New_York".'],
  ['notify', 'Daily email', 'yes or no.'],
  ['model', 'Scoring model', `One of: ${MODELS.join(', ')}. Changing this does not rescore until you tick Rescore now.`],
  ['reasoningEffort', 'Reasoning effort', 'low, medium, high or xhigh. Blank uses the model default, which is high on grok-4.6 and grok-4.7.'],
  ['forwarders', 'Forwarding addresses', `Email addresses that forward job alerts to this inbox. ${L}`],
];
/** Rows that act on the kit. The kit applies them, see `switches` in engine.ts. Value is what a new sheet shows. */
export const SWITCH_ROWS: [string, string, string, string][] = [
  ['_key', 'AI key', 'Missing', 'Set by the kit. Only you can add a key, on the Job kit page. Never paste one here or in a chat.'],
  ['_trackerLink', 'Tracker link', '', 'Link to your own Google Sheet of applications, opened on the right tab. Blank uses the Applications tab in this file.'],
  ['_trackerCols', 'Matched columns', '', 'How your headings match the kit. To correct one, write pairs like "Company = Employer; Status = Stage". Your other columns are never touched.'],
  ['_trackerStatus', 'Matched statuses', '', 'Status names that differ from the kit, like "Shortlisted = To apply; Applied = Sent". Blank means they are the same.'],
  ['_trackerCopy', 'Copy an old tracker', '', 'Link to a Google Sheet whose rows should be copied into the Applications tab. The old sheet is only read, never changed.'],
  ['_tracker', 'Add matches to my tracker', 'yes', 'yes or no. Your own tracker is backed up first.'],
  ['_track', 'Track applications from email', 'no', 'yes or no. Reads new application confirmation emails in this Gmail and marks those roles Applied in your tracker. Unclear ones are listed in your daily email. While Add matches to my tracker is no, it only reports.'],
];
/** Rows only the kit writes. */
const INFO_ROWS: [string, string, string, string][] = [
  ['_status', 'Status', '', 'Edits apply within 15 minutes, or at once while the Job kit page is open.'],
  ['_next', 'Next step', '', 'What is left for you to do.'],
  ['_run', 'Kit status', 'Not live', 'Set by the kit.'],
  ['_gmail', 'Gmail being read', 'Not connected yet', 'Set by the kit. Shows when the last LinkedIn alert arrived.'],
  ['_check', 'First check', 'Not run yet', 'Set by the kit. Six tests of every part. Repeat them with Run a check on the Job kit page.'],
  ['_trackerCheck', 'Tracker check', 'Not checked yet', 'Set by the kit. Shows whether it can edit your tracker.'],
];
const LAYOUT = ['_status', '_next', '_run', '_key', '_gmail', '_check', '#WHAT I AM LOOKING FOR', 'titles', 'seniority', 'locations', 'remote', 'remoteFrom', 'workAuth', 'languages', 'minPay', 'excludeKeywords', 'excludeCompanies',
  '#ABOUT ME', 'profile', 'guidance', '#DAILY RUN', 'hour', 'timeZone', 'notify',
  '#TRACKER', '_trackerLink', '_trackerCols', '_trackerStatus', '_trackerCheck', '_trackerCopy', '_tracker', '_track', '#ADVANCED (you can leave these alone)', '_rescore'];
const REST = [...FIELDS, ...SETTING_FIELDS].map((f) => f[0] as string).filter((k) => LAYOUT.indexOf(k) < 0);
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
  if (k === 'levelRules' || k === 'adjust') return v.join('; ');
  if (Array.isArray(v)) return join(v);
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return String(v);
}

export function readField(k: K, s: string): unknown {
  const d = DEFAULT_RULES[k], low = s.toLowerCase();
  if (TEXT.indexOf(k) >= 0) return s;
  if (k === 'remote' || k === 'specialistGap' || k === 'languagePreference') return low;
  if (k === 'levelRules' || k === 'adjust') return s.split(/[;\n]/).map((x) => x.trim()).filter(Boolean);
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
  if (typeof d === 'boolean') { if (!s) throw new Error('use yes or no'); return yes(s); }
  if (!/^\d+$/.test(s)) throw new Error('use a whole number');
  return +s;
}

export const yes = (v: string): boolean => {
  if (/^(yes|true|on)$/i.test(v)) return true;
  if (/^(no|false|off|)$/i.test(v)) return false;
  throw new Error('use yes or no');
};
const showSetting = (k: SK, s: Settings) => (k === 'hour' ? s.hour + ':00' : k === 'notify' ? (s.notify === 'email' ? 'yes' : 'no') : k === 'forwarders' ? s.forwarders.join(', ') : String(s[k] ?? ''));
function readSetting(k: SK, v: string): unknown {
  if (k === 'hour') {
    const m = v.match(/^(\d{1,2})(?::00(?::00)?)?\s*(am|pm)?$/i), h = m ? +m[1] : 99;
    if (!m || h > (m[2] ? 12 : 23) || (m[2] && !h)) throw new Error('use a whole hour like 8:00 or 6 pm');
    return m[2] ? (h % 12) + (/pm/i.test(m[2]) ? 12 : 0) : h;
  }
  if (k === 'timeZone') {
    try { new Intl.DateTimeFormat('en', { timeZone: v }); } catch { throw new Error('use a name like Asia/Singapore'); }
    return v;
  }
  if (k === 'notify') return yes(v) ? 'email' : 'none';
  if (k === 'forwarders') return split(v);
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
export const named = (msg: string) => FIELDS.reduce((m, [k, n]) => m.replace(new RegExp(`\\b${k}\\b`, 'g'), n), msg.replace(/^Invalid config: /, ''));
const cells = (rows: string[][]) => { const o: Record<string, { i: number; v: string }> = {}; rows.forEach((r, i) => { if (r[3]) o[r[3]] = { i, v: tidy(r[1]) }; }); return o; };
export const wantsRescore = (rows: string[][]) => /^(true|yes)$/i.test(cells(rows)._rescore?.v || '');
export function clearRescore(tab: SettingsTab, note = '') {
  const c = cells(tab.read());
  if (c._rescore) tab.set(c._rescore.i, 'FALSE');
  if (note && c._status) tab.set(c._status.i, escCell(clean(note, 400)));
}

/** Writes only cells that differ, so pending edits stay untouched. */
export function showInfo(tab: SettingsTab, vals: Record<string, string>) {
  const c = cells(tab.read());
  for (const k in vals) if (c[k] && c[k].v !== tidy(vals[k])) tab.set(c[k].i, escCell(vals[k]));
}

/** A row that acts on the kit. `set` throws when the value cannot be used, and returns 'wait' when it has to wait, for example for the AI key. */
export interface Switch { key: string; value(): string; set(v: string): 'wait' | void }
/** Applies edited switches and shows the current value of the rest. An edit that failed or waits stays in its cell. */
export function applySwitches(tab: SettingsTab, st: TabState, list: Switch[]): { sw: Record<string, string>; error: string } {
  const c = cells(tab.read()), sw: Record<string, string> = {};
  let error = '';
  // Taken before any change, because one switch can alter what another shows.
  const start = list.map((s) => tidy(s.value())), ok: Switch[] = [];
  for (const [i, s] of list.entries()) {
    const cell = c[s.key], cur = tidy(s.value()), was = st.sw?.[s.key] ?? start[i];
    if (!cell) continue;
    sw[s.key] = was;
    if (cell.v !== was && cell.v !== cur) {
      try { if (s.set(cell.v) === 'wait') continue; } catch (e) { error = error || clean(`${nameOf(s.key)}: ${(e as Error).message}`, 300); continue; }
    }
    ok.push(s);
  }
  for (const s of ok) {
    const now = tidy(s.value());
    if (c[s.key].v !== now) tab.set(c[s.key].i, escCell(now));
    sw[s.key] = now;
  }
  return { sw, error };
}

type Cur = { v: number; rules: Rules };
type SetCur = { settings: Settings };
const shown = (rules: Rules, s: Settings) => {
  const o: Record<string, string> = {};
  for (const [k] of FIELDS) o[k] = tidy(show(k, rules));
  for (const [k] of SETTING_FIELDS) o[k] = tidy(showSetting(k, s));
  return o;
};
const META: Record<string, [string, string]> = { _rescore: ['Rescore now', 'Tick to rescore recent jobs within 15 minutes. Uses your daily budget.'] };
for (const [k, n, h] of [...FIELDS, ...SETTING_FIELDS]) META[k] = [n, h];
for (const [k, n, , h] of [...SWITCH_ROWS, ...INFO_ROWS]) META[k] = [n, h];
export const nameOf = (k: string) => META[k]?.[0] || k;
/** The settings an AI chat fills in, with what each accepts. */
export const fieldHelp = () => LAYOUT.filter((k) => META[k] && !READ_ONLY(k)).map((k) => `- ${META[k][0]}: ${META[k][1]}`);
const READ_ONLY = (k: string) => k === '_key' || k === '_rescore' || INFO_ROWS.some((r) => r[0] === k);

const layout = (vals: Record<string, string>): string[][] => [HEAD, ...LAYOUT.concat(REST).map((k) => (k[0] === '#' ? [k.slice(1), '', '', ''] : [META[k][0], vals[k] ?? '', META[k][1], k]))]
  .map((r) => r.map((x, i) => (i === 1 && r[3] === '_rescore' ? x : escCell(x))));
const defaults = (rows: [string, string, string, string][]) => rows.reduce((o: Record<string, string>, r) => { o[r[0]] = r[2]; return o; }, {});
const FIRST = 'Waiting for your answers. Fill in Job titles to start';
/** A new sheet's tab, which can be filled in before the kit has any permission. */
export const blankTab = () => layout({ ...shown(DEFAULT_RULES, DEFAULT_SETTINGS), ...defaults(SWITCH_ROWS), ...defaults(INFO_ROWS), _rescore: 'FALSE', _status: FIRST,
  _next: 'Ask an AI chat to set this up with the Guide for AI tab, or fill in this tab yourself. Then choose Job kit > Open Job kit in the menu above, approve access and paste your AI key' });

/** Applies pending edits field by field, then rewrites the tab from the current rules. Before any rules exist, it waits for job titles. */
export function syncTab(tab: SettingsTab, st: TabState | null, cur: Cur, apply: (patch: Partial<Rules>) => Cur, setCur: SetCur = { settings: DEFAULT_SETTINGS }, applySettings?: (patch: Partial<Settings>) => Settings, sw: Record<string, string> = {}): TabState {
  const rows = tab.read(), c = cells(rows);
  const present = FIELDS.some(([k]) => c[k]), whole = LAYOUT.concat(REST).every((k) => k[0] === '#' || c[k]);
  let next = cur, settings = setCur.settings;
  const old = st || (cur.v ? null : { v: 0, vals: shown(DEFAULT_RULES, DEFAULT_SETTINGS), base: shown(cur.rules, settings) });
  if (old && present) {
    const now = shown(cur.rules, settings);
    try {
      const patch: any = {}, sp: any = {};
      for (const [k, , , setting] of [...FIELDS.map((f) => [...f, false] as const), ...SETTING_FIELDS.map((f) => [...f, true] as const)]) {
        if (!c[k] || old.vals[k] === undefined || c[k].v === old.vals[k] || c[k].v === now[k]) continue;
        if (old.base && old.base[k] !== undefined && old.base[k] !== now[k]) throw new Error(`${nameOf(k)} was also changed elsewhere to "${clean(now[k], 80)}". Enter that value to accept it`);
        try { if (setting) sp[k] = readSetting(k as SK, c[k].v); else patch[k] = readField(k as K, c[k].v); } catch (e) { throw new Error(`${nameOf(k)}: ${(e as Error).message}`); }
      }
      if (!cur.v && !patch.titles?.length) {
        if (whole) { showInfo(tab, { _status: FIRST }); return { ...old, error: undefined }; }
      } else {
        const sNew = Object.keys(sp).length ? parseSettings(sp, settings) : null;
        if (Object.keys(patch).length) next = apply(patch);
        if (sNew && applySettings) settings = applySettings(sp);
        else if (!Object.keys(patch).length && st && next.v === st.v && !st.error && whole) return st;
      }
    } catch (e) {
      const error = clean(named((e as Error).message), 300);
      if (error !== old.error && c._status) tab.set(c._status.i, escCell(`Not applied, still using earlier settings. ${error}.`));
      return { ...old, error };
    }
  }
  const vals = shown(next.rules, settings), first = !next.v;
  // Before rules exist the cells may hold answers that wait for the job titles.
  if (first && old && present) for (const k in vals) if (c[k]) vals[k] = c[k].v;
  for (const [k, , d] of SWITCH_ROWS) vals[k] = c[k] && c[k].v !== (st?.sw?.[k] ?? sw[k] ?? d) ? c[k].v : sw[k] ?? d;
  for (const [k, , d] of INFO_ROWS) vals[k] = c[k] ? c[k].v : d;
  tab.write(layout({ ...vals, _rescore: wantsRescore(rows) ? 'TRUE' : 'FALSE', _status: first ? FIRST : `Up to date (version ${next.v})` }));
  if (first) return old!;
  const back = cells(tab.read()), seen: Record<string, string> = {}, base = shown(next.rules, settings);
  for (const k in base) seen[k] = back[k] ? back[k].v : '';
  return { v: next.v, vals: seen, base, sw: st?.sw };
}

/** Writes values pasted from a chat. Returns an undo for cells the kit did not accept. */
export function putCells(tab: SettingsTab, values: Record<string, string>): () => void {
  const c = cells(tab.read()), keys = Object.keys(values).filter((k) => META[k] && c[k] && !READ_ONLY(k));
  for (const k of keys) tab.set(c[k].i, escCell(tidy(values[k])));
  return () => { const n = cells(tab.read()); for (const k of keys) if (n[k] && n[k].v === tidy(values[k])) tab.set(n[k].i, escCell(c[k].v)); };
}
/** Reads the "Setting: value" lines an AI chat prints when it cannot edit the sheet. Ends at a line that says END. */
export function parsePaste(text: string): Record<string, string> {
  const out: Record<string, string> = {}, find = (n: string) => Object.keys(META).find((k) => !READ_ONLY(k) && (k.toLowerCase() === n || META[k][0].toLowerCase() === n));
  let at = '';
  for (const line of String(text).slice(0, 20000).replace(/\r/g, '').split('\n')) {
    if (/^\W*END\W*$/.test(line)) break;
    const m = line.match(/^[\s>*•-]*([^:]{2,60}?)\**\s*:\**\s*(.*)$/), k = m && find(m[1].replace(/[*`]/g, '').trim().toLowerCase());
    if (k) { at = k; out[k] = m![2].replace(/^\(?blank\)?$/i, '').trim(); }
    else if (at && TEXT.indexOf(at as K) >= 0 && line.trim()) out[at] += '\n' + line.trim();
  }
  return out;
}
