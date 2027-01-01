import { appliedQuery, asJob, parseApplied, plan, rowTitle, sameApplied, type Applied, type Row } from './applied';
import { DEFAULT_RULES, DEFAULT_SETTINGS, DIRECTORY, parseRules, parseSettings, type Board, type Job, type Rules, type Settings } from './config';
import { applySwitches, clearRescore, nameOf, parsePaste, putCells, showInfo, syncTab, SWITCH_ROWS, wantsRescore, yes, type SettingsTab, type Switch, type TabState } from './sheetcfg';
import { BUILTIN, refresh, type Cache } from './defaults';
import { tune, evaluate, inTracker, keysOf, leadMatch, prerank, sameJob, select, tierOf, titleMatches, type Tier } from './match';
import { applyFindings, blurb, buildPrompt, CAPS_EARLY, CAPS_LATER, autoChoice, choiceOf, choicesFor, MODEL_CHOICES, withLevel, type Choice, grokModel, maxCost, otherModel, otherStrong, STRONG, parseCustom, parseScore, per100, providerFor, PROMPT_VERSION, PROVIDERS, record, reserve, rollLedger, settle, type Caps, type Custom, type Ledger, type Provider, type Usage } from './model';
import { nearMiss, readPosting } from './find';
import { renderBriefing, renderMail, type Mail } from './render';
import { applyDetail, boardKey, boardOf, detailUrl, feedUrl, guessBoards, gmailQuery, isAlert, parseFeed, parseLinkedIn, type Email, type Http, type Res } from './sources';
import { clean, clip, has, norm, payLabel, setRates, yearlyUsd } from './text';
import { readColumns, readStatuses, showColumns, showStatuses, STATUSES, Tracker, type Grid } from './tracker';
import { agreement, change, examples, learnRows, lesson, type Idea, type LearnTab, type Signal } from './learn';
import { maskKey, SAMPLE_JOB, SAMPLE_LEAD, SAMPLE_RULES, TRIAL } from './start';
import { type Catalog, entry, listRequest, parseList, parsePrices, planModels, PRICES, type Role, type Swap, useCatalog } from './catalog';
import type { TrackerMap } from './config';
import { NEXT } from './todo';

export interface Env {
  now(): number;
  local(ms: number, tz: string): { day: string; hour: number; min?: number };
  get<T>(k: string): T | null;
  set(k: string, v: unknown): void;
  loadJobs(): Rec[];
  saveJobs(changed: Rec[]): void;
  http: Http;
  mail(query: string, includeTrash: boolean, skip?: string[]): Email[];
  backup?(sheetId: string, tab: string): void;
  send(m: Mail): void; // always to the owner
  grid(sheetId: string, tab: string): Grid;
  mutex<T>(fn: () => T): T;
  sleep(ms: number): void;
  provider: Provider;
  settingsTab?: () => SettingsTab;
  runLog?(rows: string[][]): void; // replaces the Run log tab
  /** What only the host can do: timers, tracker files, and where the user finds the kit's page. */
  control?: {
    daily(on: boolean): void; writes(on: boolean): void; page: string; owner: string; jobsUrl?: string;
    trackerLink(link: string): void;       // '' goes back to the built-in tracker
    trackerMap(given: Partial<TrackerMap>): void;
    trackerCheck(): string;                // '' when the tracker can be edited, else what is wrong
    trackerCopy(link: string): string;     // copies another tracker's rows into the built-in one
    builtin(create: boolean): TrackerMap | null;
  };
  learnTab?: () => LearnTab;
  testTab?: (rows: string[][]) => void; // writes the Scoring test tab
  reviewTab?: () => ReviewTab;     // where the user answers for jobs without a posting
}

export interface Rec {
  ref: string; job: Job; seen: number; state: 'queued' | 'scored' | 'review' | 'rejected' | 'expired'; // review = no posting found, the user decides
  rank: number;
  miss?: string; score?: number; tier?: Tier | null; reason?: string; gaps?: string; about?: string; chance?: string;
  tries?: number; factors?: string; shown?: string; change?: string; ver?: string; parked?: string; dirty?: boolean;
  shadowShown?: boolean; redo?: number; looked?: boolean;
  doneAt?: number;   // when it was scored or sent to manual review
  pasted?: boolean;  // the user supplied the description, so it is kept
  points?: string;   // how the score was built
  finds?: number; findDay?: string; asked?: string[]; // days its posting was searched for, and the AIs that searched since the last of them
  near?: string;     // what that search left us with when nothing matched
  fetches?: number;  // failed attempts to open its page
  pre?: number;      // rules version that filtered it out before scoring
  by?: string; model?: string; backup?: boolean; // the AI that scored it
  recheck?: boolean; first?: { by: string; model: string; score: number }; checked?: 'yes' | 'none' | 'limit'; // the double-check of a close call
  close?: string;    // day it was shown as a close call
}
/** The To do tab. Rows are 0-based and include the heading. */
export interface ReviewTab { read(): string[][]; add(rows: string[][]): void; result(row: number, text: string): void; remove(row: number): void; url(): string }
interface Decision { action: 'applied' | 'skip' | 'later' | 'interested'; at: number; until?: number; reason?: string }
interface RulesLog { v: number; at: number; rules: Rules }
export interface Briefing {
  day: string; at: number; shadow: boolean; preview?: boolean; picked: Item[]; more: Item[]; unscored: Item[]; rejected?: Item[]; review?: Item[]; reviewMore?: number; waiting?: number; reviewUrl?: string; dropped?: Item[]; droppedMore?: number; close?: Item[]; lost?: Record<string, number>; jobsUrl?: string; notes?: string[]; filtered?: Record<string, number>;
  stats: { sources: number; found: number; fresh: number; scored: number; queued: number; usd: number; alerts: number; searched?: number; located?: number; checked?: number };
  errors: string[]; cap?: string; modelError?: string; weekly?: unknown; applications?: AppNote[]; next?: string;
}
/** One line about an application found in email. */
export interface AppNote { result: 'added' | 'updated' | 'would add' | 'would update' | 'check'; company: string; title: string; day: string; via: string; why?: string; subject?: string }
interface AppState { since: number; cursor: number; seen: string[]; done: Applied[]; notes: AppNote[]; backup?: string }
export interface Item { ref: string; tier?: string; score?: number; chance?: string; title: string; company: string; location: string; url: string; pay?: string; unverified?: boolean; reason?: string; points?: string; gaps?: string; about?: string; miss?: string; change?: string }
interface Run {
  day: string; started: number; phase: 'alerts' | 'scan' | 'lookup' | 'score' | 'done'; boards: Board[]; cursor: number; calls: number; v: number;
  stats: Briefing['stats']; errors: string[]; cap?: string; modelError?: string; preview?: boolean; notified?: boolean; doneAt?: number; crashes?: number;
  filtered?: Record<string, number>; lookups?: number; rescore?: boolean;
  again?: boolean;     // reopened to score a pasted description
  daily?: boolean;     // today's scheduled run has started, this one or an earlier one
  manual?: boolean;
  noFind?: string[];   // keys whose web search failed in this run
  retry?: number; probe?: boolean; nextTry?: number;
  shown?: number; crash?: string;
  drops?: string[];    // refs dropped in this run
  switched?: string;   // which backup key took over, and why
  base?: { scored: number; picked: number; usd: number }; // earlier runs on the same day
}
/** One row of the run log. */
export interface LogRow { id: number; day: string; kind: string; start: string; end: string; result: string; found: number; fresh: number; scored: number; shown: number; waiting: number; usd: number; problem: string }
/** An AI key. Keys are used in order, and a later one only when the ones before it fail. */
/** `model` scores every job, `strong` double-checks. Each is empty when the kit picks, 'off', or the model the user picked, whose details are in `fix` and `strongFix`. */
export interface KeyRec { id: string; p: string; key: string; at: number; model?: string; custom?: Custom; ok?: number; web?: 'yes' | 'no'; strong?: string; fix?: Choice; strongFix?: Choice; strongOk?: 'yes' | 'no'; bad?: string; badAt?: number; cmp?: [number, number] }
interface Call { r: Rec; q: ReturnType<typeof buildPrompt>; cost: number; job: Job }
export interface KeyView { id: string; p: string; label: string; mask: string; model: string; choice: string; modelName: string; per100: number; ok?: number; bad?: string; problem: string; estimated?: boolean; cmp?: [number, number]; custom?: Custom; search: boolean; web?: 'yes' | 'no'; auto?: AutoView; strong?: { choice: string; name: string; per100: number; ok?: 'yes' | 'no'; off?: boolean; auto?: AutoView } }
interface AutoView { name: string; per100: number }
/** How the models share the work. cheap: cheap ones score every job. balanced: strong ones also double-check close calls. strong: strong ones score every job. */
export const MODES = ['cheap', 'balanced', 'strong'] as const;
export type Mode = typeof MODES[number];
/** A reply, with what the model said when it could be read. */
type Answer = Res & { u?: Usage };
/** note: for each way, why there is no score, or how the score came about. */
export interface TestRow { ref: string; job: string; url: string; before: number | null; after: number | null; strong: number | null; ok: [boolean, boolean, boolean]; note?: string[] }
export interface ScoreTest { at: number; refs: string[]; rows: TestRow[]; skipped: number; done?: boolean; text?: string; usd: number }
/** The six tests of every part, run once before the first full run and whenever the user asks. */
export const CHECKS = ['key', 'alerts', 'pages', 'tracker', 'email', 'timer'] as const;
export type CheckId = typeof CHECKS[number];
export interface Check { at: number; rows: Partial<Record<CheckId, { ok: boolean; text: string; at: number }>>; done?: number; sample?: string }
const CHECK_NAMES: Record<CheckId, string> = { key: 'AI key', alerts: 'LinkedIn alerts', pages: 'Company job pages', tracker: 'Tracker', email: 'Email to you', timer: 'Scheduler' };
export interface Report { state: 'Live' | 'Stopped' | 'Not live'; now: string; next: string; last: string; problem: string; soon: string; running: boolean; log: LogRow[] }

const MIN = 60e3, DAY = 864e5;
const MAX_APPS = 25;
const MAX_TEST = 15, BATCH = 8, SLICE = 4 * MIN, MAX_QUEUE = 400, MAX_LOOKUPS = 25, PREVIEW_LOOKUPS = 3;
/** Web searches for postings: a daily count, and at most half of each spending cap so scoring always has budget. */
const MAX_FINDS = 40, PREVIEW_FINDS = 3, FIND_BATCH = 4;
const withDefaults = (l: RulesLog): RulesLog => ({ ...l, rules: { ...DEFAULT_RULES, ...l.rules } });
const count = (run: Run, why = 'other') => { const f = (run.filtered = run.filtered || {}); f[why] = (f[why] || 0) + 1; };
const drop = (run: Run, r: Rec) => { const d = (run.drops = run.drops || []); if (d.indexOf(r.ref) < 0) d.push(r.ref); };
/** Results in the To do tab. Rows that start with CHECK or NOTED are looked at again. */
const CHECK = 'Please check: ', NOTED = 'Noted: ', WAITING = 'Waiting to be scored', MIN_TEXT = 300;
const MAX_REVIEW = 25, MAX_DROPPED = 25, MAX_CLOSE = 3, CLOSE_BY = 10;
/** Jobs a backup AI scores next to the main one, to show how often they agree. */
const MAX_COMPARE = 10;
const CLOSE = 'Close call: ', SHORT = 'Shortlisted: ', BACK = 'Back on ';
/** A match without an answer leaves the To do tab after this long. */
const TODO_DAYS = 21;
/** Why a job was dropped before scoring, in the words of the email. */
const PLAIN: Record<string, string> = { location: 'in the wrong place', seniority: 'at the wrong level', pay: 'paying too little', 'excluded company': 'at a company you exclude', 'excluded keyword': 'about a topic you exclude',
  'no visa sponsorship': 'without visa sponsorship', 'language in the title': 'needing another language', 'several flexible misses': 'missing several of your preferences', closed: 'already closed' };
const age = (r: Rec, now: number) => now - (r.redo || r.seen);
const FIX: Record<string, string> = {
  auth: 'The model API rejected the key. Create a new key and save it on the Job kit page.',
  credit: 'The model API account is out of credit or hit its spending limit. Add credit or raise the limit in the provider console. You do not need a new key.',
  fatal: 'The model API refused the request. The pinned model may have changed; check for a kit update.',
  outage: 'The model API failed on three attempts in a row.',
};
/** What each place in the order is called. */
export const ROLES = ['Primary', 'Secondary', 'Third', 'Fourth'];
const LABEL = (p: string) => PROVIDERS[p]?.label || p;
const KEY_FIX: Record<string, string> = {
  auth: 'This key was rejected. Create a new key and add it here.', credit: 'The key is right, but the account has no credit or reached its own limit. Add credit, then check again. You do not need a new key.',
  fatal: 'The AI company refused the request. Check for a kit update.', outage: 'It is not answering. The kit checks again by itself.', unchecked: 'Saved, but not checked yet, because it did not answer. The kit checks again by itself.', cap: 'Saved, but not checked yet, because your spending limit is reached.',
};

const PAUSED: Record<string, string> = { auth: 'API key rejected', credit: 'out of API credit', fatal: 'model request refused', outage: 'model API not responding' };
/** Hourly same-day retries after a failure that can clear up. Other failures wait for the next run. */
const RETRIES: Record<string, number> = { credit: 16, auth: 16, outage: 3 };
const isDaily = (r: Run) => r.daily ?? !(r.rescore || r.manual);
const active = (r: Run | null, day: string) => !!r && r.day === day && r.phase !== 'done';

export const item = (r: Rec): Item => ({ ref: r.ref, tier: r.tier || undefined, score: r.score, chance: r.chance, title: r.job.title, company: r.job.company,
  location: r.job.location, url: r.job.url, pay: r.job.payText || undefined, unverified: r.job.verified ? undefined : true,
  reason: r.reason, points: r.points, gaps: r.gaps || undefined, about: r.about || undefined, miss: r.miss, change: r.change });

/** Compares both ways of asking with the strong model, which stands in for the right answer. */
export function testText(t: ScoreTest, cap = ''): string {
  const side = (way: 'before' | 'after', at: number) => {
    const l = t.rows.filter((r) => r[way] !== null && r.strong !== null), near = l.filter((r) => ![r.note?.[at], r.note?.[2]].some((x) => /^excluded/.test(x || '')));
    return { n: l.length, same: l.filter((r) => r.ok[at] === r.ok[2]).length, gap: near.length ? Math.round(near.reduce((a, r) => a + Math.abs(r[way]! - r.strong!), 0) / near.length) : 0 };
  };
  const none = t.rows.reduce((x, r) => x + [r.before, r.after, r.strong].filter((v, i) => v === null && !!r.note?.[i]).length, 0);
  const b = side('before', 0), a = side('after', 1), end = (none ? ` ${none} answer(s) are missing, with the cause in the table.` : '') + (cap ? ' Stopped early: a spending or call limit was reached.' : '') + (t.skipped ? ` ${t.skipped} job(s) were left out, mostly because their page could not be read.` : '');
  if (!t.rows.length) return 'No job could be tested.' + end;
  if (!a.n || !b.n) return `${t.rows.length} jobs scored, but without a strong model there is nothing to compare them with.` + end;
  return `Same decision as the strong model: ${b.same} of ${b.n} jobs with the old questions, ${a.same} of ${a.n} with the new ones. Average difference in points: ${b.gap} before, ${a.gap} now.` + end;
}
export class Kit {
  private dir = DIRECTORY;
  constructor(public env: Env) {}
  private prepare(rules: Rules) {
    const on = this.settings().sharedDefaults !== false, old = this.env.get<Cache>('defaults');
    const c = refresh(old, this.env.http, this.env.now(), on);
    if (c !== old) this.env.set('defaults', c);
    const d = (on && c.shared) || BUILTIN;
    setRates(c.rates); this.dir = d.boards;
    tune(d.locationAliases.concat(rules.locationAliases), d.seniorityWords.concat(rules.seniorityWords), d.visaRefusals);
  }
  settings(): Settings { return { ...DEFAULT_SETTINGS, ...(this.env.get<Settings>('settings') || {}) }; }
  rulesLog(): RulesLog[] { return (this.env.get<RulesLog[]>('rules') || []).map(withDefaults); }
  rules(): RulesLog { const l = this.rulesLog(); return l[l.length - 1] || { v: 0, at: 0, rules: DEFAULT_RULES }; }
  setRules(patch: unknown, replace = false) {
    return this.env.mutex(() => {
      const cur = this.rules();
      const next = { v: cur.v + 1, at: this.env.now(), rules: parseRules(patch, replace ? DEFAULT_RULES : cur.rules) };
      this.env.set('rules', this.rulesLog().concat(next).slice(-10));
      if (!this.syncing) this.syncSettings();
      return next;
    });
  }
  private syncing = false;
  /** Two-way sync with the Settings tab. Returns the error for invalid edits, or ''. */
  syncSettings(): string {
    const tab = this.env.settingsTab;
    if (!tab || this.syncing) return '';
    return this.env.mutex(() => {
      const st = this.env.get<TabState>('tabState');
      this.syncing = true;
      try {
        const list = this.switches(), sw: Record<string, string> = {};
        for (const x of list) sw[x.key] = x.value();
        const t = tab(), next = syncTab(t, st, this.rules(), (p) => this.setRules(p), { settings: this.settings() }, (p) => {
          const s = parseSettings(p, this.settings()); this.env.set('settings', s); return s;
        }, sw);
        const done = applySwitches(t, next, list), out: TabState = { ...next, sw: done.sw, swError: done.error || undefined };
        if (!next.error && done.error) showInfo(t, { _status: `Not applied. ${done.error}.` });
        else if (!next.error && st?.swError) showInfo(t, { _status: this.rules().v ? `Up to date (version ${next.v})` : 'Waiting for your answers. Fill in Job titles to start' });
        if (JSON.stringify(out) !== JSON.stringify(st)) this.env.set('tabState', out);
        return next.error || done.error;
      } catch (e) { return 'Settings tab unavailable: ' + clean((e as Error).message, 150); }
      finally { this.syncing = false; }
    });
  }
  private switches(): Switch[] {
    const onOff = (b: boolean) => (b ? 'yes' : 'no'), host = this.env.control, s = () => this.settings();
    const need = () => { if (!host) throw new Error('only the Job kit page can change this'); return host; };
    const built = () => { const t = s().tracker, h = host?.builtin(false); return !t || (!!h && h.sheetId === t.sheetId && h.tab === t.tab); };
    const remap = (given: Partial<TrackerMap>) => { need().trackerMap(given); this.checkTracker(); };
    const all: Record<string, Omit<Switch, 'key'>> = {
      // A key typed into the sheet is wiped, not used, and the user is told to replace it.
      _key: { value: () => this.keyLine(), set: (v) => { if (/^\S{20,}$/.test(v)) this.env.set('leak', this.env.now()); } },
      _trackerLink: { value: () => (built() ? '' : `https://docs.google.com/spreadsheets/d/${s().tracker!.sheetId}/edit`), set: (v) => { need().trackerLink(v); this.checkTracker(); } },
      _trackerCols: { value: () => (s().tracker ? showColumns(s().tracker!) : ''), set: (v) => { if (v && s().tracker) remap({ columns: readColumns(v) }); } },
      _trackerStatus: { value: () => (s().tracker ? showStatuses(s().tracker!) : ''), set: (v) => {
        if (!s().tracker) return;
        const given = readStatuses(v), all: Record<string, string> = {};
        for (const k of STATUSES) all[k] = given[k] || k;
        remap({ statuses: all });
      } },
      _trackerCopy: { value: () => this.env.get<string>('copied') || '', set: (v) => { if (v) this.env.set('copied', need().trackerCopy(v)); } },
      _tracker: { value: () => onOff(s().shadow === false), set: (v) => { const on = yes(v); if (on !== (s().shadow === false)) { need().writes(on); if (on) this.checkTracker(); } } },
      _track: { value: () => onOff(this.tracking()), set: (v) => { const on = yes(v); if (on !== this.tracking()) this.setTracking(on); } },
    };
    return SWITCH_ROWS.map(([key]) => ({ key, ...all[key] }));
  }
  /** What the user still has to do, in one line. An AI chat reads this from the Settings tab. */
  nextStep(): string {
    const page = this.env.control?.page || 'Open the Job kit page', st = this.env.get<TabState>('tabState'), keys = this.keys(), leak = this.env.get<number>('leak'), c = this.env.get<Check>('check');
    if (leak && !keys.some((k) => k.at > leak)) return `An AI key was typed into this sheet and removed. It can still be read in the version history, so delete that key and create a new one. Then: ${page} and paste the new key`;
    if (!this.rules().v) return 'Fill in Job titles' + (keys.length ? '' : `. Then: ${page} and paste your AI key`);
    if (!keys.length) return `${page} and paste your AI key. Never put the key in this sheet or in a chat`;
    if (st?.error || st?.swError) return 'Fix the setting named in Status';
    if (this.stopped()) return `Nothing runs, because daily runs are off. To turn them on: ${page}`;
    if (!this.env.get('live')) return this.keyProblem() || (c && !c.done ? 'Nothing. The first check is running' : c ? 'See First check for what to fix' : `${page} to start the first check`);
    const r = this.report();
    return r.problem || (r.soon ? `Nothing. ${r.soon}` : 'Nothing. Daily runs are on');
  }

  // ---- AI keys ----
  keys(): KeyRec[] {
    useCatalog(this.catalog());
    const old = this.env.get<string>('apiKey');
    return this.env.get<KeyRec[]>('keys') || (old ? [{ id: 'k1', p: 'grok', key: old, at: this.env.get<number>('keyAt') || 0 }] : []);
  }
  private cat?: Catalog;
  private catalog(): Catalog { return this.cat || (this.cat = this.env.get<Catalog>('models') || {}); }
  private saveCatalog(c: Catalog) { this.cat = c; this.env.set('models', c); useCatalog(c); }
  private saveKeys(l: KeyRec[]) { this.env.set('keys', l); if (this.env.get('apiKey')) this.env.set('apiKey', null); }
  private mark(id: string, patch: Partial<KeyRec>) { this.env.mutex(() => this.saveKeys(this.keys().map((k) => (k.id === id ? { ...k, ...patch } : k)))); }
  /** The AI behind a key. */
  private ai(k: KeyRec): Provider {
    if (k.custom) return otherModel(k.custom);
    const own = this.picked(k, 'cheap'), s = this.settings();
    if (own) return providerFor(k.p, own);
    if (k.p === 'grok' && !k.model && s.model && s.model !== this.env.provider.model) return grokModel(s.model, s.reasoningEffort); // the setting of an older kit
    return k.p === 'grok' && !entry('grok')?.swap.cheap ? this.env.provider : providerFor(k.p, autoChoice(k.p, 'cheap')!);
  }
  /** The model the user picked for a role, or undefined when the kit picks. An older kit saved its default as a pick, which counts as the kit's. */
  private picked(k: KeyRec, role: Role): Choice | undefined {
    const v = role === 'cheap' ? k.model : k.strong, f = role === 'cheap' ? k.fix : k.strongFix;
    if (!v || v === 'off') return undefined;
    return f?.id === v ? f : v === (role === 'cheap' ? MODEL_CHOICES[k.p]?.[0].id : STRONG[k.p]) ? undefined : choiceOf(k.p, v);
  }
  mode(): Mode { return this.env.get<Mode>('mode') || 'balanced'; }
  setMode(m: string) { if (MODES.indexOf(m as Mode) < 0) throw new Error('Choose one of the three modes'); this.env.set('mode', m); }
  /** The strong model of a key, or null when its company has none or the user switched it off. */
  private strongOf(k: KeyRec): Provider | null {
    if (k.strong === 'off') return null;
    if (k.custom) return k.custom.strong ? otherStrong(k.custom) : null;
    const c = this.picked(k, 'strong') || autoChoice(k.p, 'strong');
    return c ? providerFor(k.p, c) : null;
  }
  /** Keys whose strong model can be used, in the user's order, else the most capable (dearest) first. A key that was refused the model is left out. */
  private strongKeys(): KeyRec[] {
    const own = this.env.get<string[]>('strongOrder') || [], at = (k: KeyRec) => (own.indexOf(k.id) < 0 ? 99 : own.indexOf(k.id));
    const worth = (k: KeyRec) => per100(this.strongOf(k)!) * (k.p === 'openrouter' ? 0.3 : 1); // its price is a limit, not what it charges
    return this.keys().filter((k) => k.strongOk !== 'no' && this.strongOf(k)).sort((a, b) => at(a) - at(b) || worth(b) - worth(a));
  }
  strongIds() { return this.strongKeys().map((k) => k.id); }
  moveStrong(id: string, to = 0) { const l = this.strongIds(), rest = l.filter((x) => x !== id); if (l.indexOf(id) < 0) return; rest.splice(Math.max(0, to), 0, id); this.env.set('strongOrder', rest); }
  /** Keys in the order they score jobs. In strong mode the strong models go first and cheap ones are the last resort. */
  private order(): KeyRec[] { const all = this.keys(), on = all.filter((k) => k.model !== 'off'), l = on.length ? on : all; if (this.mode() !== 'strong') return l; const s = this.strongKeys(); return s.concat(l.filter((k) => !s.some((x) => x.id === k.id))); }
  /** The model that scores every job with this key. */
  private scorer(k: KeyRec): Provider { return (this.mode() === 'strong' && k.strongOk !== 'no' && this.strongOf(k)) || this.ai(k); }
  /** Records a refusal. In strong mode a refused strong model says nothing about the key, whose cheap model may still work. */
  private refused(k: KeyRec, bad: string) { this.mark(k.id, bad === 'fatal' && this.mode() === 'strong' && k.strongOk !== 'no' && !!this.strongOf(k) ? { strongOk: 'no' } : { bad, badAt: this.env.now() }); }
  checkUsed() { return this.ledger().monthCheckUsd || 0; }
  checkCap() { return this.env.get<number>('checkCap') ?? 10; }
  /** Once, when the two roles arrive: a key already set to its company's strong model keeps it for double-checks and scores with the cheap one. */
  migrateModels() {
    if (!this.env.get('noThink')) this.env.mutex(() => { // the kit's own DeepSeek choice used to think first
      const l = this.keys(), old = (k: KeyRec) => k.p === 'deepseek' && k.model === 'deepseek-flash:low' && !k.fix; if (l.some(old)) this.saveKeys(l.map((k) => (old(k) ? { ...k, model: undefined } : k))); this.env.set('noThink', 1); });
    if (this.env.get('roles')) return;
    this.env.mutex(() => { const l = this.keys(); if (l.length) this.saveKeys(l.map((k) => (!k.custom && k.p !== 'openrouter' && this.ai(k).model === autoChoice(k.p, 'strong')!.model ? { ...k, model: MODEL_CHOICES[k.p][0].id, strong: undefined } : k))); this.env.set('roles', 1); });
  }
  /** The first key that works. When none does, the first one, so a retry starts there. */
  private current(): KeyRec | undefined { const l = this.order(); return l.find((k) => !k.bad || k.bad === 'unchecked') || l[0]; }
  keyViews(): KeyView[] { return this.keys().map((k) => this.keyView(k)); }
  private keyView(k: KeyRec): KeyView {
    const p = this.ai(k), c = this.choiceFor(k, p);
    return { id: k.id, p: k.p, label: k.custom ? `${LABEL(k.p)} (${k.custom.url.split('/')[2]})` : LABEL(k.p), mask: maskKey(k.key), custom: k.custom, model: p.model, choice: k.custom ? '' : k.model === 'off' ? 'off' : this.picked(k, 'cheap')?.id || 'auto', modelName: withLevel({ name: c?.name || p.model, effort: p.effort }), per100: per100(p), ok: k.ok, bad: k.bad, problem: k.bad ? KEY_FIX[k.bad] || KEY_FIX.fatal : '', estimated: p.estimated, auto: k.custom ? undefined : this.autoView(k.p, 'cheap'), cmp: k.cmp, search: !!p.find, web: k.web, strong: this.strongView(k) };
  }
  private autoView(p: string, role: Role) { const c = autoChoice(p, role)!; return { name: withLevel(c), per100: per100(c) }; }
  private choiceFor(k: KeyRec, p: Provider) { return [k.fix, k.strongFix, autoChoice(k.p, 'cheap'), autoChoice(k.p, 'strong'), ...choicesFor(k.p)].find((x) => !!x && x.model === p.model); }
  private strongView(k: KeyRec): KeyView['strong'] {
    const p = this.strongOf({ ...k, strong: k.strong === 'off' ? undefined : k.strong });
    if (!p) return undefined;
    const c = this.choiceFor(k, p);
    return { choice: k.custom ? '' : k.strong === 'off' ? 'off' : this.picked(k, 'strong')?.id || 'auto', name: withLevel({ name: c?.name || p.model, effort: p.effort }), per100: per100(p), ok: k.strongOk, off: k.strong === 'off', auto: k.custom ? undefined : this.autoView(k.p, 'strong') };
  }
  keyProblem(): string { const l = this.keys(), k = l[0]; return k?.bad && k.bad !== 'unchecked' && !l.some((x) => !x.bad) ? `${LABEL(k.p)}: ${KEY_FIX[k.bad] || KEY_FIX.fatal}` : ''; }
  private keyLine() { return this.keyViews().map((k, i, l) => `${l.length > 1 ? ROLES[i] + ': ' : ''}${k.label} ${k.mask}, ${k.modelName} ${k.problem ? '- ' + k.problem : k.ok ? `- works. Last used or checked ${this.clock(k.ok)}` : '- saved'}`).join('. ') || 'Missing'; }
  /** Scores one made-up job with a key. Returns '' when it works, else a short code. */
  /** Sends the questions. An answer that is cut off or blank gets one more try with less thinking. The cost covers both. */
  private ask(l: { p: Provider; key: string; q: { system: string; user: string } }[]): Answer[] {
    const send = (x: typeof l, ps: Provider[]) => { const out = this.env.http(x.map((c, i) => ps[i].request(c.key, c.q.system, c.q.user)));
      return x.map((_, i): Answer => { const res = out[i] || { status: 0, body: '' }; if (res.status === 200) try { return { ...res, u: ps[i].parse(res.body) }; } catch { /* not the company's format */ } return { ...res }; }); };
    const fine = (a: Answer) => { try { parseScore(a.u!.text); return true; } catch { return false; } };
    const all = send(l, l.map((c) => c.p)), again = l.map((_, i) => i).filter((i) => all[i].u && l[i].p.brief && !fine(all[i]));
    if (again.length) send(again.map((i) => l[i]), again.map((i) => l[i].p.brief!)).forEach((b, n) => {
      const i = again[n], a = all[i], p = l[i].p, ok = !!b.u && fine(b), cost = a.u!.cost + (b.u ? b.u.cost : b.status >= 400 && b.status < 500 ? 0 : maxCost(p.brief!, l[i].q));
      all[i] = { ...a, u: ok ? { ...b.u!, cost, model: `${b.u!.model || p.model}, ${/^(none|)$/.test(p.brief!.effort) ? 'no' : 'less'} thinking` } : { ...a.u!, cost } };
    });
    return all;
  }
  private tryKey(k: KeyRec, p = this.ai(k)): string {
    const q = buildPrompt(SAMPLE_JOB, SAMPLE_RULES), cost = maxCost(p, q);
    const cap = this.env.mutex(() => { const l = this.ledger(), was = l.tripped; l.tripped = ''; const c = reserve(l, this.caps(), cost, 0, false); l.tripped = was; if (!c) this.env.set('ledger', l); return c; });
    if (cap) return 'cap';
    const res = this.ask([{ p, key: k.key, q }])[0];
    let bad = res.status === 200 ? '' : p.classify(res), actual = res.status >= 400 && res.status < 500 ? 0 : cost;
    if (!bad) try { const u = res.u!; if (isFinite(u.cost)) actual = u.cost; parseScore(u.text); } catch { bad = 'retry'; }
    this.env.mutex(() => { const l = this.ledger(); settle(l, cost, actual); this.env.set('ledger', l); });
    return bad === 'retry' ? 'unchecked' : bad;
  }
  /** Checks a saved key and records the result. */
  checkKey(id: string): KeyView {
    const k = this.keys().find((x) => x.id === id);
    if (!k) throw new Error('That key is no longer saved. Reload the page');
    const bad = this.tryKey(k), now = this.env.now();
    if (bad === 'cap') throw new Error('Your spending limit is reached, so the key cannot be checked now');
    this.mark(id, bad ? { bad, badAt: now } : { bad: undefined, badAt: undefined, ok: now });
    if (!bad) this.works(id);
    return this.keyViews().find((x) => x.id === id)!;
  }
  /** Runs one real web search with a key and remembers whether it works. The fallback then skips a key whose search was refused. */
  testSearch(id: string): KeyView {
    const k = this.keys().find((x) => x.id === id), f = k && this.ai(k).find;
    if (!k) throw new Error('That key is no longer saved. Reload the page');
    if (f) {
      const cap = this.env.mutex(() => { const l = this.ledger(), was = l.tripped; l.tripped = ''; const c = reserve(l, this.caps(), f.ceiling, 0, false); l.tripped = was; if (!c) this.env.set('ledger', l); return c; });
      if (cap) throw new Error('Your spending limit is reached, so the web search cannot be tested now');
      const res = this.env.http([f.request(k.key, SAMPLE_LEAD)])[0] || { status: 0, body: '' };
      let web: KeyRec['web'], actual = res.status >= 400 && res.status < 500 ? 0 : f.ceiling;
      if (res.status === 200) try { const u = f.links(res.body, SAMPLE_LEAD); if (isFinite(u.cost)) actual = u.cost; if (u.urls.length) web = 'yes'; } catch { /* unreadable, so nothing is proven */ }
      else if (this.ai(k).classify(res) === 'fatal') web = 'no';
      this.env.mutex(() => { const l = this.ledger(); settle(l, f.ceiling, actual); this.env.set('ledger', l); });
      this.mark(id, { web });
    }
    return this.keyViews().find((x) => x.id === id)!;
  }
  /** Finds out whether a key can use its company's strong model. Free and small accounts often cannot. */
  testStrong(id: string): KeyView {
    const k = this.keys().find((x) => x.id === id), p = k && this.strongOf(k);
    if (!k) throw new Error('That key is no longer saved. Reload the page');
    if (p) {
      const bad = this.tryKey(k, p);
      if (bad === 'cap') throw new Error('Your spending limit is reached, so the strong model cannot be tested now');
      this.mark(id, { strongOk: !bad ? 'yes' : bad === 'fatal' || bad === 'auth' || (k.custom && bad === 'unchecked') ? 'no' : undefined });
    }
    return this.keyViews().find((x) => x.id === id)!;
  }
  /** Changes the model a key uses for double-checks, or switches it off. */
  setStrong(id: string, choice: string): KeyView {
    const k = this.keys().find((x) => x.id === id), c = k && choiceOf(k.p, choice);
    if (!k || (!c && choice !== 'off' && choice !== 'auto')) throw new Error('That key or model is no longer available. Reload the page');
    if (!c) this.mark(id, { strong: choice === 'off' ? 'off' : undefined, strongFix: undefined, strongOk: undefined });
    else {
      const bad = this.tryKey(k, providerFor(k.p, c));
      if (bad === 'cap') throw new Error('Your spending limit is reached, so the model cannot be tested now. Nothing was changed');
      if (bad && bad !== 'credit') throw new Error(`${c.name} did not work with this key, so nothing was changed. Your account may not include it`);
      this.mark(id, { strong: c.id, strongFix: c, strongOk: bad ? undefined : 'yes' });
    }
    return this.keyViews().find((x) => x.id === id)!;
  }
  /** After a key passed its test: paused scoring starts again soon, and the last check no longer shows a key problem. */
  private works(id: string) {
    this.clearTrip(); this.retrySoon();
    const c = this.env.get<Check>('check'), k = this.keys().find((x) => x.id === id)!;
    if (c?.rows.key && !c.rows.key.ok) { c.rows.key = { ok: true, text: `${LABEL(k.p)} scored a sample job`, at: this.env.now() }; this.env.set('check', c); }
  }
  private clearTrip() { this.env.mutex(() => { const l = this.ledger(); if (l.tripped || l.fails) { l.tripped = ''; l.fails = 0; this.env.set('ledger', l); } }); }
  /** Saves a key only after it has scored a sample job. A right key without credit is kept, because it needs no replacing. */
  addKey(p: string, key: string, replace = '', model = '', extra?: unknown): KeyView {
    if (!PROVIDERS[p]) throw new Error('Choose the company the key is from');
    const before = this.keys().find((x) => x.id === replace && x.p === p), custom = p === 'other' ? parseCustom(extra) : undefined;
    // The model and address of an unlisted AI can change while its key stays. A new address needs the key again.
    if (custom && before?.custom && !key.trim() && custom.url.split('/')[2] !== before.custom.url.split('/')[2]) throw new Error('This is a different company, so paste its key too');
    const k = key.trim() || (custom && before?.key) || '', looks = Object.keys(PROVIDERS).find((x) => PROVIDERS[x].keyLike.test(k));
    if (!/^[\x21-\x7e]{20,300}$/.test(k)) throw new Error('That does not look like an AI key. Copy the whole key and paste it again');
    if (looks && looks !== p && p !== 'other') throw new Error(`This looks like a key from ${LABEL(looks)}, not ${LABEL(p)}. Choose ${LABEL(looks)} and paste it again`);
    const list = this.keys();
    if (list.some((x) => x.key === k && x.id !== replace)) throw new Error('This key is already saved');
    if (!replace && list.length >= 4) throw new Error('You can save up to 4 keys. Remove one first');
    const rec: KeyRec = { model: choiceOf(p, model)?.id || before?.model, fix: choiceOf(p, model) || before?.fix, strong: before?.strong, strongFix: before?.strongFix, custom, id: replace || 'k' + (Math.max(0, ...list.map((x) => +x.id.slice(1) || 0)) + 1), p, key: k, at: this.env.now() };
    const bad = this.tryKey(rec);
    if (custom && (bad === 'fatal' || bad === 'unchecked')) throw new Error('No usable answer came back, so nothing was saved. Check the address and the model name. The kit can only use AIs that accept the OpenAI chat format');
    if (bad === 'auth' || bad === 'fatal') throw new Error(bad === 'auth' ? `${LABEL(p)} rejected this key, so it was not saved. Copy the whole key again, or create a new one` : `${LABEL(p)} refused the test, so the key was not saved. Check that it can use ${this.ai(rec).model}`);
    if (bad) { rec.bad = bad; rec.badAt = rec.at; } else rec.ok = rec.at;
    this.env.mutex(() => { const l = this.keys(); this.saveKeys(l.some((x) => x.id === rec.id) ? l.map((x) => (x.id === rec.id ? rec : x)) : l.concat(rec)); });
    if (!bad) this.works(rec.id);
    return this.keyViews().find((x) => x.id === rec.id)!;
  }
  /** Changes the model behind a key, after the key has scored a sample job with it. On a refusal nothing changes. */
  setModel(id: string, choice: string): KeyView {
    const k = this.keys().find((x) => x.id === id), c = k && choiceOf(k.p, choice);
    if (k && !k.custom && choice === 'off') {
      if (!this.keys().some((x) => x.id !== id && x.model !== 'off')) throw new Error('One AI has to score every job, so this key stays in use. Add another key first');
      this.mark(id, { model: 'off', fix: undefined, cmp: undefined }); return this.keyViews().find((x) => x.id === id)!;
    }
    if (!k || k.custom || (!c && choice !== 'auto')) throw new Error('That key or model is no longer available. Reload the page');
    const set = { model: c?.id || MODEL_CHOICES[k.p][0].id, fix: c }, name = c ? withLevel(c) : 'The model the kit picks';
    const bad = this.tryKey({ ...k, ...set }), now = this.env.now();
    if (bad === 'cap') throw new Error('Your spending limit is reached, so the model cannot be tested now. Nothing was changed');
    if (bad === 'fatal' || (bad && bad !== 'credit' && !k.bad)) throw new Error(`${name} did not work with this key, so nothing was changed. Try again, or choose another model`);
    this.env.mutex(() => { const l = this.keys(), main = l[0]?.id === id; this.saveKeys(l.map((x) => (x.id === id ? { ...x, ...set, cmp: undefined, ...(bad ? { bad, badAt: now } : { bad: undefined, badAt: undefined, ok: now }) } : main ? { ...x, cmp: undefined } : x))); });
    if (!bad) this.works(id);
    return this.keyViews().find((x) => x.id === id)!;
  }
  removeKey(id: string) { this.env.mutex(() => { const l = this.keys(); this.saveKeys(this.ranked(l, l.filter((k) => k.id !== id))); }); }
  /** How often a backup agreed with the main AI says nothing once another key is the main one. */
  private ranked(was: KeyRec[], l: KeyRec[]) { return was[0]?.id === l[0]?.id ? l : l.map((k) => ({ ...k, cmp: undefined })); }
  /** Moves a key to a place in the order: 0 is the primary, 1 the secondary. */
  moveKey(id: string, to = 0) {
    this.env.mutex(() => { const l = this.keys(), k = l.find((x) => x.id === id); if (!k) return; const rest = l.filter((x) => x !== k); rest.splice(Math.max(0, Math.min(to, rest.length)), 0, k); this.saveKeys(this.ranked(l, rest)); });
    return this.keyViews();
  }
  // ---- keeping models current ----
  autoModels() { return this.env.get<boolean>('autoModels') ?? true; }
  /** Asks the company which models it has now, once a week. A newer model of the same family takes over after it passes a small scoring test. */
  findModels(id: string, force = false): string {
    const k = this.keys().find((x) => x.id === id), now = this.env.now(), req = k && listRequest(k.p, k.key);
    if (!k || !req || !this.autoModels()) return '';
    const old = this.catalog()[k.p] || { at: 0, swap: {}, extra: [], no: {}, offers: [], gone: [], levels: {} };
    if (!force && now - old.at < 6.5 * DAY) return '';
    const [res, cost] = this.env.http([req, PRICES]), listed = res?.status === 200 ? parseList(k.p, res.body) : [];
    if (!listed.length) return ''; // tried again the next day
    let prices = {}; if (cost?.status === 200) try { prices = parsePrices(k.p, cost.body); } catch { /* only the company's own prices count */ }
    const roles: Role[] = ['cheap', 'strong'], places = roles.map((role) => ({ ...autoChoice(k.p, role)!, id: role, was: this.seed(k.p, role).model }));
    const plan = planModels(places, listed, prices, old.no, now, MODEL_CHOICES[k.p].map((c) => c.model)), e = { ...old, at: now, swap: { ...old.swap }, no: { ...old.no }, extra: plan.extra, offers: plan.offers, gone: plan.gone, levels: plan.levels }, news: string[] = [];
    for (const s of plan.swaps) {
      const from = places.find((c) => c.id === s.slot)!, busy = this.inUse(k.p, s.slot);
      // A missing name can be an old alias that still works, so the old model is asked before it is replaced.
      if (s.gone && !s.sure && this.tryKey(k, providerFor(k.p, from)) !== 'fatal') continue;
      if (busy) { const r = this.trial(k, { ...from, ...s.to, id: '', hint: '' }); if (r === 'cap') { e.at = old.at; break; } if (r) { if (r === 'no') e.no[s.to.model] = now + 30 * DAY; continue; } news.push(`${LABEL(k.p)}: ${s.to.name} replaced ${from.name}${s.gone ? ', which is being retired' : ''}. It passed a scoring test. You can undo this on the Job kit page.`); }
      e.swap[s.slot] = { ...s.to, was: from.was, prev: old.swap[s.slot] && { ...old.swap[s.slot], prev: undefined }, at: now };
    }
    // A model the user picked is left alone until the company ends it. Then the kit picks.
    for (const x of this.keys().filter((y) => y.p === k.p)) for (const role of roles) {
      const own = this.picked(x, role), there = own && listed.find((m) => m.id === own.model || m.aliases?.indexOf(own.model)! >= 0);
      if (!own || (there && !(there.retires && there.retires < now)) || this.tryKey(x, providerFor(k.p, own)) !== 'fatal') continue;
      this.mark(x.id, role === 'cheap' ? { model: undefined, fix: undefined } : { strong: undefined, strongFix: undefined, strongOk: undefined });
      news.push(`${LABEL(k.p)}: ${own.name}, which you had picked, is no longer offered. The kit picks the model now.`);
    }
    this.env.mutex(() => { this.saveCatalog({ ...this.catalog(), [k.p]: e }); if (news.length) this.env.set('modelNews', (this.env.get<string[]>('modelNews') || []).concat(news).slice(-6)); });
    return news.join(' ');
  }
  /** Three made-up jobs with a known verdict. '' when all are right, 'no' when the model fails, 'later' when it gave no answer. */
  private trial(k: KeyRec, c: Choice): '' | 'no' | 'later' | 'cap' {
    const p = providerFor(k.p, c), qs = TRIAL.map((t) => buildPrompt(t.job, SAMPLE_RULES)), costs = qs.map((q) => maxCost(p, q)), all = costs.reduce((a, b) => a + b, 0);
    const cap = this.env.mutex(() => { const l = this.ledger(), was = l.tripped; l.tripped = ''; const x = reserve(l, this.caps(), all, 0, false); l.tripped = was; if (!x) this.env.set('ledger', l); return x; });
    if (cap) return 'cap';
    let back = 0, out: '' | 'no' | 'later' = '';
    this.ask(qs.map((q) => ({ p, key: k.key, q }))).forEach((res, i) => {
      let actual = res.status >= 400 && res.status < 500 ? 0 : costs[i];
      if (res.status === 200) try {
        const u = res.u!; if (isFinite(u.cost)) actual = u.cost;
        const f = applyFindings(parseScore(u.text), SAMPLE_RULES, TRIAL[i].job);
        if ((!f.out && f.score >= SAMPLE_RULES.okayScore) !== TRIAL[i].fits) out = 'no';
      } catch { out = 'no'; }
      else out = p.classify(res) === 'fatal' ? 'no' : out || 'later';
      back += actual - costs[i];
    });
    this.env.mutex(() => { const l = this.ledger(); settle(l, all, all + back); this.env.set('ledger', l); });
    return out;
  }
  /** What changed by itself, and what waits for a yes, for the page. */
  modelView() {
    const c = this.catalog(), out: { p: string; slot: Role; text: string; kind: 'swap' | 'offer' }[] = [];
    for (const p in c) {
      for (const s of Object.keys(c[p].swap) as Role[]) { const x: Swap = c[p].swap[s]; if (this.inUse(p, s) && this.env.now() - x.at < 30 * DAY) out.push({ p, slot: s, kind: 'swap', text: `${LABEL(p)} now uses ${x.name} instead of ${x.prev?.name || this.seed(p, s).name}.` }); }
      for (const o of c[p].offers) if (this.inUse(p, o.slot)) out.push({ p, slot: o.slot, kind: 'offer', text: `${LABEL(p)} has a newer model, ${o.name}. It costs about ${o.times} times as much as ${o.from}.` });
    }
    return out;
  }
  private inUse(p: string, role: Role) { return this.keys().some((k) => k.p === p && (role === 'cheap' ? k.model : k.strong) !== 'off' && !this.picked(k, role)); }
  private seed(p: string, role: Role) { return MODEL_CHOICES[p].find((c) => c.id === (role === 'cheap' ? MODEL_CHOICES[p][0].id : STRONG[p]))!; }
  /** Goes back to the model before the last change, and does not offer the newer one again. */
  undoModel(p: string, slot: Role) {
    const c = this.catalog(), e = c[p], x = e?.swap[slot];
    if (!x) throw new Error('That change is no longer there. Reload the page');
    const swap = { ...e.swap }; if (x.prev) swap[slot] = x.prev; else delete swap[slot];
    this.env.mutex(() => this.saveCatalog({ ...c, [p]: { ...e, swap, no: { ...e.no, [x.model]: 9e15 } } }));
  }
  /** Uses a dearer model the user said yes to, once it passes the test. */
  takeOffer(p: string, slot: Role) {
    const c = this.catalog(), e = c[p], o = e?.offers.find((x) => x.slot === slot), k = this.keys().find((x) => x.p === p && !x.bad), from = autoChoice(p, slot);
    if (!o || !k || !from) throw new Error('That model is no longer offered. Reload the page');
    const { model, name, effort, inPrice, outPrice } = o, r = this.trial(k, { ...from, model, name, effort, inPrice, outPrice });
    if (r) throw new Error(r === 'cap' ? 'Your spending limit is reached, so the model cannot be tested now. Nothing was changed' : `${name} did not pass the scoring test, so nothing was changed`);
    this.env.mutex(() => this.saveCatalog({ ...c, [p]: { ...e, offers: e.offers.filter((x) => x !== o), swap: { ...e.swap, [slot]: { model, name, effort, inPrice, outPrice, was: this.seed(p, slot).model, prev: e.swap[slot] && { ...e.swap[slot], prev: undefined }, at: this.env.now() } } } }));
  }
  /** With several keys, checks failed ones and idle backups once a day, so the main key takes over again when it works. */
  private dailyKeys() {
    const l = this.keys();
    for (const k of l) if (k.strongOk === 'no' && !k.bad) try { this.testStrong(k.id); } catch { /* spending limit */ } // the account may have been upgraded
    for (const k of l) if (k.web === 'no' && !k.bad) try { this.testSearch(k.id); } catch { /* spending limit */ }
    for (const k of l) if ((!k.bad || k.bad === 'fatal') && l.findIndex((x) => x.p === k.p) === l.indexOf(k)) try { this.findModels(k.id, k.bad === 'fatal'); if (k.bad) this.checkKey(k.id); } catch { /* the models in use stay */ }
    if (l.length > 1) for (const [i, k] of l.entries()) if (k.bad || (i && this.env.now() - (k.ok || 0) > 20 * 60 * MIN)) try { this.checkKey(k.id); } catch { /* spending limit */ }
  }
  /** A key that never answered is tried again every hour. */
  private recheckKeys() { for (const k of this.keys()) if (k.bad === 'unchecked' && this.env.now() - (k.badAt || 0) >= 60 * MIN) try { this.checkKey(k.id); } catch { /* spending limit */ } }
  /** Records a failure and returns the key that takes over, or null when none is left. */
  private switchKey(run: Run, l: Ledger, k: KeyRec, jobs: Rec[]): KeyRec | null {
    const same = (p: Provider) => p.model + p.effort, model = same(this.scorer(k));
    if (!k.bad) this.refused(k, l.tripped);
    const next = this.order().find((x) => !x.bad && (x.id !== k.id || same(this.scorer(x)) !== model));
    if (!next) return null;
    const why = PAUSED[l.tripped] || 'not working';
    l.tripped = ''; l.fails = 0; this.env.set('ledger', l);
    for (const r of jobs) if (r.parked === run.day && r.state === 'queued') { delete r.parked; r.dirty = true; }
    run.switched = `${LABEL(k.p)}: ${why}. ${LABEL(next.p)} took over at ${this.clock(this.env.now()).slice(11)}.`;
    return next;
  }

  /** Tells who decided about a job, with which model and when. For the Jobs tab. */
  reviewer(): (r: Rec) => [string, string, string, string] {
    const dec = this.decisions(), zone = this.settings().timeZone, two = (n: number) => (n < 10 ? '0' : '') + n;
    const at = (ms?: number) => { if (!ms) return ''; const t = this.env.local(ms, zone); return `${t.day} ${two(t.hour)}:${two(t.min || 0)}`; };
    return (r) => {
      const d = dec[r.ref];
      if (d && d.action !== 'later') return ['You', '', at(d.at), ''];
      if (r.score !== undefined) { const model = r.model || (r.ver || '').split('/')[2] || ''; return [(r.by ? LABEL(r.by) : /^grok/.test(model) ? 'Grok' : /^claude/.test(model) ? 'Claude' : 'AI') + (r.backup ? ' (backup)' : ''), model, at(r.doneAt), r.first ? `${LABEL(r.first.by)} ${r.first.model} gave ${r.first.score}` : r.checked ? 'Not double-checked' : '']; }
      return r.state === 'queued' ? ['', '', '', ''] : r.state === 'review' ? ['Waiting for you', '', '', ''] : ['Kit rule, no AI', '', at(r.seen), ''];
    };
  }
  reviewCount(): number { const dec = this.decisions(); return this.env.loadJobs().filter((r) => (r.state === 'review' && !dec[r.ref]) || this.toApply(r, dec)).length; }
  /** A match the user has seen and not settled. Interested is not settled: they still have to apply. */
  private toApply(r: Rec, dec: Record<string, Decision>, just: string[] = []): boolean {
    const d = dec[r.ref], now = this.env.now();
    return r.state === 'scored' && !!r.tier && (!!r.shown || just.indexOf(r.ref) >= 0) && now - (r.doneAt || r.seen) < TODO_DAYS * DAY && (d ? d.action === 'interested' || (d.action === 'later' && (d.until || 0) <= now) : !this.signals().some((s) => s.ref === r.ref));
  }
  /** Saves the block of settings an AI chat printed, through the Settings tab so every route takes the same path. */
  paste(text: string): string {
    const v = parsePaste(text), keys = Object.keys(v), tab = this.env.settingsTab;
    if (!keys.length) throw new Error('No settings found. Paste the whole block, with lines like "Job titles: product manager"');
    if (!tab) throw new Error('No Settings tab');
    this.env.mutex(() => {
      this.syncSettings();
      const undo = putCells(tab(), v), bad = this.syncSettings();
      if (bad) { undo(); this.syncSettings(); throw new Error(bad); }
      this.checkIn();
    });
    return `Saved ${keys.length} setting(s): ${keys.map(nameOf).join(', ')}`;
  }

  // ---- tracker health ----
  /** Checks that the tracker can be edited, and keeps the result for the sheet, the page and the email. */
  checkTracker(): string {
    const c = this.env.control, s = this.settings();
    if (!c || !s.tracker) return '';
    let bad = '';
    try { bad = c.trackerCheck(); } catch (e) { bad = clean((e as Error).message, 200); }
    this.env.set('trackerState', { at: this.env.now(), bad });
    return bad;
  }
  trackerLine(): string {
    const st = this.env.get<{ at: number; bad: string }>('trackerState'), s = this.settings();
    if (!s.tracker || s.shadow !== false) return 'Off. Set Add matches to my tracker to yes';
    return !st ? 'Not checked yet' : st.bad ? `Cannot edit: ${st.bad}. New matches go to the Applications tab in this file until it works` : `Can edit. Checked ${this.clock(st.at)}`;
  }
  /** Writes to the user's tracker, or to the built-in one when theirs cannot be written. */
  private write<T>(fn: (t: Tracker) => T, failed?: (why: string) => void): T {
    const s = this.settings();
    try { return fn(this.tracker(s)!); } catch (e) {
      const b = this.env.control?.builtin(true), why = clean((e as Error).message, 150);
      if (!b || (b.sheetId === s.tracker!.sheetId && b.tab === s.tracker!.tab)) throw e;
      this.env.set('trackerState', { at: this.env.now(), bad: why }); this.env.set('fallback', true);
      failed?.(why);
      return fn(new Tracker(this.env.grid(b.sheetId, b.tab), b, false));
    }
  }

  // ---- first check ----
  startCheck(): Check { const c: Check = { at: this.env.now(), rows: {} }; this.env.set('check', c); return c; }
  /** Runs one test. The scheduler test can only pass when the timer itself calls. */
  checkStep(id: CheckId): Check {
    const c = this.env.get<Check>('check') || this.startCheck(), now = this.env.now();
    if (c.rows[id]) return c; // the page and the timer can both be working on it
    let ok = true, text = '';
    try { [ok, text] = this.test(id, c); } catch (e) {
      const m = clean((e as Error).message, 250);
      if (/in progress/.test(m)) throw e; // tried again at the next timer call
      ok = false; text = m;
    }
    const cur = this.env.get<Check>('check') || c;
    cur.rows[id] = { ok, text, at: now }; if (c.sample) cur.sample = c.sample;
    this.env.set('check', cur);
    return cur;
  }
  private test(id: CheckId, c: Check): [boolean, string] {
    const s = this.settings(), now = this.env.now();
    if (id === 'key') {
      const l = this.keys();
      if (!l.length) return [false, 'No AI key yet. Add one on the Job kit page'];
      const seen = l.map((k) => (k.ok && !k.bad && now - k.ok < 10 * MIN ? this.keyViews().find((x) => x.id === k.id)! : this.checkKey(k.id))), good = seen.filter((k) => !k.problem), bad = seen.filter((k) => k.problem);
      return [good.length > 0, [good.length ? `${good.map((k) => k.label).join(' and ')} scored a sample job` : '', ...bad.map((k) => `${k.label}: ${k.problem}`)].filter(Boolean).join('. ')];
    }
    if (id === 'alerts') {
      const all = this.env.mail(gmailQuery(s.forwarders, now - 14 * DAY), s.includeTrash).filter((e) => isAlert(e, s.forwarders)).sort((a, b) => (b.at || 0) - (a.at || 0)), e = all[0];
      if (!e) return [false, `No LinkedIn job alert in this Gmail in the last 14 days. Turn on daily email alerts at https://www.linkedin.com/jobs/jam/, or forward them here. The kit still checks company job pages`];
      if (e.at) this.env.set('lastAlert', e.at);
      const n = parseLinkedIn(e, s.forwarders).length;
      return [n > 0, n ? `Read the latest alert${e.at ? ` (${this.clock(e.at)})` : ''} and found ${n} job${n === 1 ? '' : 's'} in it` : 'The latest alert could not be read'];
    }
    if (id === 'pages') {
      const boards = this.newRun().boards.slice(0, 20), bad: string[] = [];
      this.env.http(boards.map((b) => ({ url: feedUrl(b) }))).forEach((r, i) => { if (r.status !== 200) bad.push(boards[i].company); });
      return [!boards.length || bad.length * 2 <= boards.length, boards.length ? `${boards.length - bad.length} of ${boards.length} pages answered${bad.length ? `. Not answering: ${bad.slice(0, 5).join(', ')}` : ''}` : 'No company pages are on your list'];
    }
    if (id === 'tracker') {
      if (!s.tracker || s.shadow !== false) return [true, 'Off, by your settings. Matches are only emailed'];
      const bad = this.checkTracker();
      return [!bad, bad ? `${bad}. New matches go to the Applications tab in this file until it works` : 'Can edit, and the needed columns are there'];
    }
    if (id === 'email') {
      let b: Briefing | undefined, why = '';
      try { b = this.preview(); } catch (e) { why = clean((e as Error).message, 150); if (/in progress/.test(why)) throw e; }
      const n = b ? [b.picked.length && `${b.picked.length} match${b.picked.length === 1 ? '' : 'es'}`, b.review?.length && `${b.review.length} for manual review`, b.rejected?.length && `${b.rejected.length} dropped`].filter(Boolean).join(', ') : '';
      this.env.send(renderMail('Job kit test: your email works', [n ? `This is a test with a few real jobs: ${n}. They are not saved, and can appear again in your daily email.` : 'This is a test. ' + (why || 'No new jobs were found for it, which is fine.')], b && { ...b, notes: undefined }));
      c.sample = n || why || 'No new jobs found for the sample';
      return [true, `Sent a test to ${this.env.control?.owner || 'you'}`];
    }
    return [true, 'The timer started a run by itself'];
  }
  /** Finishes a check from the timer, then starts daily runs the first time. Returns true when it did slow work. */
  private finishCheck(): boolean {
    const c = this.env.get<Check>('check');
    if (!c || c.done || !this.rules().v || !this.keys().length) return false;
    const left = CHECKS.filter((id) => id !== 'timer' && !c.rows[id]);
    for (const id of left) try { this.checkStep(id); } catch { return true; }
    const now = this.checkStep('timer');
    now.done = this.env.now(); this.env.set('check', now);
    // Only the key and the email must work. Anything else is reported, and the kit runs without it.
    if (!this.env.get('live') && !this.env.get('liveAt') && !this.stopped() && now.rows.key?.ok && now.rows.email?.ok) { this.env.control?.daily(true); this.env.set('askRun', true); }
    return left.length > 0;
  }
  /** A new key after a failed first check starts the check again. */
  recheck() { const c = this.env.get<Check>('check'); if (!this.env.get('liveAt') && this.rules().v && this.keys().length && (!c || c.done)) this.startCheck(); }
  checkLine(): string {
    const c = this.env.get<Check>('check');
    if (!c) return 'Not run yet';
    const r = CHECKS.map((id) => ({ id, row: c.rows[id] })), bad = r.filter((x) => x.row && !x.row.ok), wait = r.filter((x) => !x.row);
    return `${r.filter((x) => x.row?.ok).length} of ${CHECKS.length} passed (${this.clock(c.at)})${bad.length ? `. To fix: ${bad.map((x) => `${CHECK_NAMES[x.id]}: ${x.row!.text}`).join('; ')}` : ''}${wait.length ? `. Still to run: ${wait.map((x) => CHECK_NAMES[x.id]).join(', ')}` : ''}${c.sample ? `. Sample: ${c.sample}` : ''}`;
  }
  checkView() { const c = this.env.get<Check>('check'); return c && { at: c.at, done: c.done, sample: c.sample, rows: CHECKS.map((id) => ({ id, name: CHECK_NAMES[id], ...(c.rows[id] || {}) })) }; }
  gmailLine(): string { const at = this.env.get<number>('lastAlert'); return `${this.env.control?.owner || 'This account'}. Last LinkedIn alert: ${at ? this.clock(at) : this.env.get('alertLook') ? 'none in the last 3 days' : 'not looked yet'}`; }
  /** A kit that was live before it kept these facts looks once, so the page does not report a problem that is not there. */
  private catchUp() {
    if (!this.env.get('lastAlert') && !this.env.get('alertLook')) try {
      const s = this.settings(), at = this.env.mail(gmailQuery(s.forwarders, this.env.now() - 3 * DAY), s.includeTrash).filter((e) => isAlert(e, s.forwarders)).reduce((a, e) => Math.max(a, e.at || 0), 0);
      if (at) this.env.set('lastAlert', at);
      this.env.set('alertLook', this.env.now());
    } catch { /* the next run reads Gmail anyway */ }
    if (this.env.control && this.settings().tracker && !this.env.get('trackerState')) this.checkTracker();
  }

  // ---- learning ----
  private signals(): Signal[] { return this.env.get<Signal[]>('signals') || []; }
  /** Remembers what the user said about a job, and what the kit had thought of it. */
  private signal(r: Rec, want: boolean, why = '') {
    const old = this.signals(), was = old.find((s) => s.ref === r.ref);
    if (was && was.want === want && (!why || was.why === why)) return;
    const s: Signal = { ref: r.ref, at: this.env.now(), want, why: clip(why, 200), title: r.job.title, company: r.job.company, place: r.job.location, kit: was ? was.kit : r.score === undefined ? null : !!r.tier, score: r.score };
    this.env.mutex(() => this.env.set('signals', old.filter((x) => x.ref !== r.ref).concat(s).slice(-300)));
  }
  /** Reads what the user did with matches in the tracker: moved forward, or marked Skipped. */
  private trackerSignals(jobs: Rec[]): Record<string, string> {
    const s = this.settings(), settled: Record<string, string> = {};
    if (!s.tracker || s.shadow !== false) return settled;
    let rows: Row[];
    try { rows = this.tracker(s, true)!.rows(); } catch { return settled; }
    const is = (v: string, ...keys: string[]) => keys.some((k) => norm(v) === norm(s.tracker!.statuses[k] || k)), known = this.signals();
    const moved = rows.filter((r) => is(r.status, 'Applied', 'Interviewing', 'Offer', 'Skipped'));
    if (moved.length) for (const r of jobs) {
      if (!r.shown || known.some((x) => x.ref === r.ref)) continue;
      const row = moved.find((x) => inTracker(r.job, x));
      if (row) this.signal(r, !is(row.status, 'Skipped'));
    }
    const left = rows.filter((r) => r.status && !is(r.status, 'Shortlisted'));
    for (const r of jobs) { const row = r.shown && (r.state === 'review' || r.state === 'scored') ? left.find((x) => inTracker(r.job, x)) : undefined; if (row) settled[r.ref] = row.status; }
    return settled;
  }
  ideas(): Idea[] { return this.env.get<Idea[]>('ideas') || []; }
  /** The weekly lesson: small score changes apply by themselves, anything that hides jobs waits for a yes. */
  private learn() {
    const now = this.env.now(), last = this.env.get<number>('lessonAt') || 0, all = this.signals();
    if (now - last < 7 * DAY - 60 * MIN || !all.some((s) => s.at > last)) return;
    this.env.set('lessonAt', now);
    const ideas = this.ideas(), fresh = lesson(all, this.rules().rules, ideas, now);
    for (const i of fresh) if (i.state === 'on') try { this.setRules(change(i, this.rules().rules, true)); } catch { i.state = 'ask'; delete i.self; }
    if (fresh.length) this.env.set('ideas', ideas.concat(fresh).slice(-60));
  }
  /** Applies answers in the Learning tab and refreshes it. */
  private lessons() {
    if (!this.env.learnTab) return;
    try {
      const t = this.env.learnTab(), rows = t.read(), ideas = this.ideas();
      let moved = false;
      for (const c of rows.slice(2)) {
        const i = ideas.find((x) => x.id === c[5]), a = String(c[3] || '').trim();
        if (!i || !a) continue;
        const on = /^yes/i.test(a) ? true : /^(no|undo)/i.test(a) ? false : null;
        moved = true; delete i.note;
        if (on === null) { i.note = 'Please choose Yes, do it, No or Undo'; continue; }
        try {
          if (on !== (i.state === 'on')) this.setRules(change(i, this.rules().rules, on));
          i.state = on ? 'on' : i.state === 'on' ? 'undone' : i.state === 'undone' ? 'undone' : 'no';
        } catch (e) { i.note = clean((e as Error).message, 150); }
      }
      if (moved) this.env.set('ideas', ideas);
      const next = learnRows(ideas, agreement(this.signals(), (at) => this.env.local(at, this.settings().timeZone).day, this.env.now()));
      if (moved || JSON.stringify(next.map((r) => r.map(String))) !== JSON.stringify(rows.map((r) => r.map(String)))) t.write(next);
    } catch { /* the tab catches up at the next check */ }
  }

  /** Records run state, the next step and the last scheduled check-in on the Settings tab. */
  checkIn(tick = false) {
    const tab = this.env.settingsTab;
    if (!tab) return;
    try {
      if (tick) this.env.set('checkIn', this.env.now());
      const at = this.env.get<number>('checkIn'), r = this.report();
      showInfo(tab(), { _run: `${r.state}. Last check-in: ${at ? `${this.clock(at)} ${this.settings().timeZone}` : 'never'}. Next run: ${r.next}${r.problem ? ` Needs attention: ${r.problem}` : ''}`, _next: this.nextStep(), _gmail: this.gmailLine(), _check: this.checkLine(), _trackerCheck: this.trackerLine() });
      if (!this.rules().v) return;
      this.env.runLog?.([['Now', r.now], ['Next run', r.next], ['Last run', r.last], ['Needs attention', r.problem || 'Nothing'], [],
        ['Started', 'Type', 'Result', 'Matching titles', 'New jobs', 'Scored', 'Shown to you', 'Waiting', 'Cost (USD)', 'Finished', 'Problem'],
        ...r.log.map((l) => [l.start, l.kind, l.result, String(l.found), String(l.fresh), String(l.scored), String(l.shown), String(l.waiting), l.usd.toFixed(3), l.end, l.problem])]);
    } catch { /* status is best effort */ }
  }

  // ---- visibility ----
  private clock(ms: number) {
    const t = this.env.local(ms, this.settings().timeZone), two = (n: number) => (n < 10 ? '0' : '') + n;
    return `${t.day} ${two(t.hour)}:${two(t.min || 0)}`;
  }
  /** When the next scheduled run starts, in words. */
  nextRun(): string {
    if (this.stopped()) return 'none while daily runs are off.';
    if (!this.env.get('live')) return 'none until daily runs are on.';
    const run = this.env.get<Run>('run'), { day, hour } = this.today(), s = this.settings();
    const at = (d: string) => `${d} ${s.hour < 10 ? '0' : ''}${s.hour}:00 ${s.timeZone}`;
    if (run && run.day === day && isDaily(run)) return `tomorrow, ${at(this.env.local(this.env.now() + DAY, s.timeZone).day)}.`;
    return hour < s.hour ? `today, ${at(day)}.` : 'within 15 minutes.';
  }
  private problem(run: Run | null): string {
    if (!run) return '';
    if (run.crash) return `The last run hit an error: ${run.crash}`;
    if (run.phase !== 'done') return '';
    if (run.modelError) {
      if (this.soon(run)) return '';
      const again = run.nextTry && run.day === this.today().day && this.env.get('live') && !this.stopped();
      return `${FIX[run.modelError] || 'Scoring failed.'} ${this.waiting()} job(s) are waiting to be scored.${again ? ` The kit tries again by itself at about ${this.clock(run.nextTry!).slice(11)}, then hourly.` : ''}`;
    }
    if (run.cap) return `Spending or volume cap reached (${run.cap}). ${run.stats.queued} job(s) wait for the next run.`;
    return run.errors.length ? run.errors.slice(0, 3).join('; ') : '';
  }
  private waiting() { return this.env.loadJobs().filter((r) => r.state === 'queued').length; }
  /** After a run whose AI failed: what happens next, once a key has worked since. Empty when nothing changed. */
  private soon(run: Run | null): string {
    if (!run || !run.modelError || run.phase !== 'done') return '';
    const k = this.keys().find((x) => !x.bad && (x.ok || 0) > (run.doneAt || run.started)), n = k && this.waiting();
    if (!k) return '';
    const when = run.day === this.today().day && run.nextTry && this.env.get('live') && !this.stopped() ? 'within 15 minutes' : 'in the next run';
    return n ? `${LABEL(k.p)} works. It scores the ${n} waiting job${n === 1 ? '' : 's'} ${when}.` : `${LABEL(k.p)} works. No jobs are waiting.`;
  }
  report(): Report {
    const run = this.env.get<Run>('run'), state = this.stopped() ? 'Stopped' : this.env.get('live') ? 'Live' : 'Not live';
    const log = this.env.get<LogRow[]>('log') || [], l = log[0], running = active(run, this.today().day);
    const step = run && { alerts: 'reading LinkedIn alert emails', scan: `checking company boards (${run.cursor} of ${run.boards.length})`, lookup: 'finding full postings', score: `scoring jobs (${run.stats.scored} done)`, done: '' }[run.phase];
    const soon = this.soon(run);
    return { state, running, next: this.nextRun(), problem: this.problem(run), soon,
      now: soon && state === 'Live' ? soon : running ? `Running: ${step}. Long runs continue at each 15-minute check.` : state === 'Live' ? 'Live and waiting for the next run.' : state === 'Stopped' ? 'Stopped.' : 'Not live yet.',
      last: l ? `${l.start}, ${l.kind}: ${l.result}. ${l.fresh} new, ${l.scored} scored, ${l.shown} shown, $${l.usd.toFixed(2)}.` : run ? `${this.clock(run.started)}: ${run.phase === 'done' ? 'finished' : 'started'}, ${run.stats.scored} scored.` : 'none yet.', log };
  }
  /** Adds or updates the log row for a run. */
  private log(run: Run) {
    const s = run.stats, done = run.phase === 'done', problem = this.problem(run);
    const result = run.crash ? (done ? 'Failed' : 'Error, will retry') : !done ? 'Running' : run.modelError ? `Scoring paused: ${PAUSED[run.modelError] || 'model error'}` : run.cap ? 'Stopped at cap' : run.errors.length ? 'Finished with problems' : 'Finished';
    const row: LogRow = { id: run.started, day: run.day, kind: run.rescore ? 'Rescore' : run.manual ? 'Run now' : 'Daily run', start: this.clock(run.started), end: done ? this.clock(run.doneAt || this.env.now()) : '', result,
      found: s.found, fresh: s.fresh, scored: s.scored, shown: run.shown || 0, waiting: s.queued, usd: s.usd, problem: clean([problem, run.switched].filter(Boolean).join(' '), 400) };
    const rest = (this.env.get<LogRow[]>('log') || []).filter((l) => l.id !== run.started);
    this.env.set('log', [row, ...rest].sort((a, b) => b.id - a.id).slice(0, 30));
  }
  /** Makes a paused run try again at the next check, for example after a new key is saved. */
  retrySoon() {
    this.env.mutex(() => { const run = this.env.get<Run>('run'); if (run && (run.nextTry || (run.phase === 'done' && run.modelError && run.day === this.today().day))) { run.nextTry = this.env.now(); this.env.set('run', run); } });
  }
  private sheetRescore(): string | null {
    const tab = this.env.settingsTab;
    if (!tab) return null;
    this.syncSettings();
    let t: SettingsTab;
    try { t = tab(); if (!wantsRescore(t.read())) return null; clearRescore(t); } catch { return null; }
    try { return this.rescore(); } catch (e) { clearRescore(t, 'Rescore failed: ' + (e as Error).message); return 'idle'; }
  }
  revertRules() {
    const l = this.rulesLog();
    if (l.length < 2) throw new Error('No earlier rules to restore');
    return this.setRules(l[l.length - 2].rules, true);
  }
  today() { return this.env.local(this.env.now(), this.settings().timeZone); }
  caps(): Caps {
    const first = this.env.get<number>('liveAt');
    const c = this.env.get<Caps>('caps') || (first && this.env.now() - first > 14 * DAY ? CAPS_LATER : CAPS_EARLY), limit = this.env.get<number>('limit');
    return limit === null ? c : { ...c, usdPerMonth: limit, usdPerDay: Math.min(c.usdPerDay, limit) };
  }
  ledger(): Ledger { return rollLedger(this.env.get<Ledger>('ledger'), this.today().day); }
  stopped() { return !!this.env.get('killed'); }
  private tracker(s = this.settings(), readOnly = false) {
    return s.tracker ? new Tracker(this.env.grid(s.tracker.sheetId, s.tracker.tab), s.tracker, readOnly || s.shadow !== false) : null;
  }

  // ---- applications from email ----
  tracking() { return !!this.env.get<number>('trackSince'); }
  /** Only mail that arrives after switching on is read. */
  setTracking(on: boolean) { this.env.set('trackSince', on ? this.env.now() : null); }
  private apps(): Applied[] { return (this.env.get<AppState>('apps')?.done || []).filter((a) => this.env.now() - a.at < 180 * DAY); }

  private trackApps(run: Run, s: Settings, jobs: Rec[]) {
    const since = this.env.get<number>('trackSince');
    if (!since) return;
    const now = this.env.now(), old = this.env.get<AppState>('apps');
    const st: AppState = { done: [], notes: [], ...old, since, cursor: old && old.since === since ? old.cursor : since, seen: old && old.since === since ? old.seen : [] };
    try {
      const from = Math.max(since, st.cursor - 60 * MIN, now - 14 * DAY);
      const mail = this.env.mail(appliedQuery(from), s.includeTrash, st.seen).filter((e) => st.seen.indexOf(e.id) < 0);
      const found: Applied[] = [];
      for (const e of mail) {
        if (!e.at || e.at < since) continue;
        const a = parseApplied(e, this.env.local(e.at, s.timeZone).day);
        if (a) found.push(a);
      }
      // Mail with a title goes first, so a titleless twin can attach to it.
      found.sort((a, b) => Number(!a.title) - Number(!b.title) || a.at - b.at);
      const handled = new Set<string>();
      let full = mail.length >= 40;
      this.env.mutex(() => {
        const cur = this.settings(), live = cur.shadow === false && !!cur.tracker, t = this.tracker(cur);
        const rows: Row[] = t ? t.rows() : [];
        // Applications seen in shadow mode still count, so twins are not reported twice.
        for (const d of st.done) if (now - d.at < 7 * DAY && !rows.some((r) => sameApplied(d, r))) rows.push(this.appRow(d));
        let writes = 0;
        for (const a of found) {
          const p = plan(a, rows), note = { company: a.company, title: a.title, day: a.day, via: a.via };
          if (p.act === 'flag') st.notes.push({ ...note, result: 'check', why: p.why, subject: a.subject });
          else if (p.act === 'keep') { if (a.title && !st.done.some((d) => sameApplied(d, asJob(a)))) st.done.push(a); }
          else {
            if (writes >= MAX_APPS) { full = true; continue; }
            const rec = { company: a.company, title: rowTitle(a), location: a.location, url: a.url, source: `${a.via} (from email)`, day: a.day,
              note: `Recorded from a confirmation email received ${a.day}.` };
            if (live) {
              const key = `${cur.tracker!.sheetId}/${cur.tracker!.tab}`;
              if (st.backup !== key) {
                if (!this.env.backup) throw new Error('no way to back up the tracker');
                this.env.backup(cur.tracker!.sheetId, cur.tracker!.tab);
                st.backup = key; this.env.set('apps', st);
              }
              t!.record(rec, p.act === 'update' ? p.row : undefined);
            }
            writes++;
            if (p.act === 'update') Object.assign(p.row, { status: 'Applied', open: false, applied: p.row.applied || a.day });
            else rows.push(this.appRow(a));
            st.done.push(p.act === 'update' ? { ...a, url: a.url || p.row.url, title: a.title || p.row.title } : a);
            st.notes.push({ ...note, title: a.title || (p.act === 'update' ? p.row.title : ''), result: live ? (p.act === 'add' ? 'added' : 'updated') : p.act === 'add' ? 'would add' : 'would update' });
          }
          handled.add(a.id);
          this.env.set('apps', st);
        }
      });
      const left = found.filter((a) => !handled.has(a.id)).map((a) => a.id);
      st.seen = st.seen.concat(mail.map((e) => e.id).filter((id) => left.indexOf(id) < 0)).slice(-300);
      if (!full) st.cursor = now;
      if (left.length) run.errors.push(`${left.length} application email(s) wait for the next run`);
    } catch (e) { run.errors.push('Application emails: ' + clean((e as Error).message, 150)); }
    st.done = st.done.filter((a) => now - a.at < 180 * DAY).slice(-300);
    st.notes = st.notes.slice(-40);
    this.env.set('apps', st);
    this.dropApplied(run, jobs);
  }
  private appRow(a: Applied): Row {
    return { id: 'email:' + a.id, company: a.company, title: rowTitle(a), location: a.location, url: a.url, status: 'Applied', applied: a.day, source: `${a.via} (from email)`, open: false };
  }
  /** Removes every stored suggestion for a role the user has applied to, snoozed ones included. */
  private dropApplied(run: Run, jobs: Rec[]) {
    const apps = this.apps();
    if (!apps.length) return;
    for (const r of jobs) {
      if (r.state === 'rejected' || r.reason === 'applied' || !apps.some((a) => sameApplied(a, r.job))) continue;
      if (r.state === 'queued' || (r.tier && !r.shown)) count(run, 'applied');
      Object.assign(r, { state: 'rejected', reason: 'applied', tier: null, dirty: true });
      r.job.description = undefined;
    }
  }

  alert(issue: string, subject: string, lines: string[], b?: Briefing) {
    const day = this.today().day;
    const sent = this.env.mutex(() => {
      const a = this.env.get<{ day: string; sent: string[] }>('alertsSent');
      const cur = a && a.day === day ? a : { day, sent: [] };
      if (cur.sent.indexOf(issue) >= 0) return true;
      cur.sent.push(issue); this.env.set('alertsSent', cur); return false;
    });
    if (!sent) this.env.send(renderMail('Job kit: ' + subject, lines, b));
  }

  /** Run lease so two runs never overlap, without blocking decisions or the kill switch. */
  private leased<T>(fn: () => T): T | 'busy' {
    const id = this.env.now() + ':' + Math.random();
    const got = this.env.mutex(() => {
      const l = this.env.get<{ id: string; until: number }>('lease');
      if (l && l.until > this.env.now()) return false;
      this.env.set('lease', { id, until: this.env.now() + 7 * MIN }); return true;
    });
    if (!got) return 'busy';
    try { return fn(); } finally { this.env.mutex(() => { if (this.env.get<any>('lease')?.id === id) this.env.set('lease', null); }); }
  }

  /** Called by the 15-minute trigger. */
  tick(): string {
    this.migrateModels();
    const off = () => this.stopped() || !this.env.get('live');
    // While runs are off, the timer only reads the Settings tab, so an edit there can turn them on.
    if (off()) { this.syncSettings(); this.recheck(); const ran = this.stopped() ? false : this.finishCheck(); this.checkIn(true); if (off()) return 'off'; if (ran) return 'checked'; }
    else if (this.finishCheck()) { this.checkIn(true); return 'checked'; }
    this.catchUp(); this.checkIn(true);
    try { return this.step(); } finally { this.checkIn(); }
  }
  private step(): string {
    const run = this.env.get<Run>('run'), { day, hour } = this.today();
    if (active(run, day)) return this.guarded(day);
    this.recheckKeys();
    const asked = this.sheetRescore();
    if (asked) return asked;
    if (this.env.get('askRun')) {
      this.env.set('askRun', null);
      return this.guarded(day, run && run.day === day && run.modelError && run.stats.queued ? 'retry' : 'manual');
    }
    const pasted = this.leased(() => this.answers());
    this.lessons();
    if (pasted === true && run && run.day === day && !run.modelError && !run.cap) return this.guarded(day, 'answer');
    // A rescore or manual run earlier in the day must not use up the scheduled run.
    if (hour >= this.settings().hour && !(run && run.day === day && isDaily(run))) return this.guarded(day, 'daily');
    if (!run || run.day !== day) return 'idle';
    if (run.nextTry && this.env.now() >= run.nextTry) return this.guarded(day, 'retry');
    return this.watchdog(run);
  }
  private guarded(day: string, how?: 'daily' | 'retry' | 'answer' | 'manual') {
    return String(this.leased(() => {
      try { return this.advance(how); } catch (e) {
        const r = this.env.get<Run>('run');
        if (r && r.day === day) { r.crashes = (r.crashes || 0) + 1; r.crash = clean((e as Error).message, 200); if (r.crashes >= 3) { r.phase = 'done'; r.notified = true; r.nextTry = undefined; } this.env.set('run', r); this.log(r); }
        this.alert('crash', 'daily run failed', ['The run hit an error: ' + clean((e as Error).message, 300), 'It retries on the next 15-minute check, up to three times.']);
        throw e;
      }
    }));
  }

  private watchdog(run: Run) {
    if (run.notified || this.env.now() < Math.max(run.started + 150 * MIN, (run.doneAt || 0) + 60 * MIN)) return 'idle';
    const b = this.env.get<Briefing>('briefing');
    run.notified = true; this.env.set('run', run);
    if (b && b.day === run.day && b.picked.length) this.alert('agent', 'your agent did not pick up today’s briefing', ['Check the daily timer in your agent workspace. Here is the briefing:'], b);
    return 'fallback';
  }

  private newRun(preview = false): Run {
    const bad = this.syncSettings();
    const { v, rules } = this.rules();
    if (!v) throw new Error('No rules saved yet');
    this.prepare(rules);
    const key = (b: Board) => b.kind + ':' + b.slug;
    const watch = this.env.get<string[]>('watch') || [];
    const dir = rules.useDirectory ? this.dir.filter((b) => !rules.boards.some((x) => key(x) === key(b))) : [];
    const hot = dir.filter((b) => watch.indexOf(key(b)) >= 0);
    const rest = dir.filter((b) => hot.indexOf(b) < 0);
    const fit = (b: Board) => (b.tags || []).filter((t) => rules.keywords.some((k) => has(k, t) || has(t, k))).length;
    const off = rest.length ? (Math.floor(this.env.now() / DAY) * Math.max(1, rules.boardsPerDay)) % rest.length : 0;
    const rot = rest.slice(off).concat(rest.slice(0, off)).sort((a, b) => fit(b) - fit(a)).slice(0, rules.boardsPerDay);
    const boards = rules.boards.concat(hot, rot).filter((b) => !rules.excludeCompanies.some((c) => has(b.company, c)));
    const day = this.today().day, prev = this.env.get<Run>('run'), h = (this.env.get<any[]>('history') || []).find((x) => x.day === day);
    return { daily: !!prev && prev.day === day && isDaily(prev), base: h && { scored: h.scored, picked: h.picked, usd: h.usd },
      day, started: this.env.now(), phase: 'alerts', boards: preview ? boards.slice(0, 6) : boards, cursor: 0, calls: 0, v,
      stats: { sources: 0, found: 0, fresh: 0, scored: 0, queued: 0, usd: 0, alerts: 0 }, errors: bad ? ['Settings tab edits not applied: ' + bad] : [], preview, filtered: {} };
  }

  private advance(how?: 'daily' | 'retry' | 'manual' | 'answer'): string {
    const t0 = this.env.now(), s = this.settings(), day = this.today().day;
    let run = this.env.get<Run>('run');
    const fresh = !run || run.day !== day || how === 'manual' || (how === 'daily' && !isDaily(run));
    if (fresh) {
      this.answers(); this.dailyKeys();
      run = this.newRun();
      if (how === 'manual') run.manual = true;
      // A manual run counts as the scheduled one only once the scheduled hour has come.
      if (how !== 'manual' || this.today().hour >= s.hour) run.daily = true;
      this.env.set('run', run);
    } else if (how === 'retry') {
      this.clearTrip();
      if (this.keys().some((k) => k.bad)) this.saveKeys(this.keys().map((k) => ({ ...k, bad: undefined, badAt: undefined })));
      Object.assign(run!, { phase: 'score', retry: (run!.retry || 0) + 1, probe: true, modelError: undefined, cap: undefined, nextTry: undefined, doneAt: undefined });
      this.env.set('run', run);
    } else if (how === 'answer') {
      Object.assign(run!, { phase: 'score', again: true, drops: [], doneAt: undefined });
      this.env.set('run', run);
    } else if (run!.phase === 'done') return 'idle';
    if (!run) return 'idle';
    this.log(run); this.checkIn();
    const rules = (this.rulesLog().find((r) => r.v === run!.v) || this.rules()).rules;
    this.prepare(rules);
    const jobs = this.env.loadJobs();
    if (how === 'retry') for (const r of jobs) if (r.parked === day) { delete r.parked; r.dirty = true; }
    delete run.crash;
    const save = () => { this.env.saveJobs(jobs.filter((j) => j.dirty).map((j) => { delete j.dirty; return j; })); this.env.set('run', run); };
    const timeLeft = () => this.env.now() - t0 < SLICE && !this.stopped();
    this.work(run, rules, s, jobs, save, timeLeft);
    if (this.stopped()) { save(); return 'stopped'; }
    if (run.phase !== 'done') { save(); this.log(run); return 'checkpoint'; }
    this.finish(run, s, jobs, save, rules);
    return 'done';
  }

  private work(run: Run, rules: Rules, s: Settings, jobs: Rec[], save: () => void, timeLeft: () => boolean) {
    const now = this.env.now();
    const known = rules.boards.concat(this.dir);
    if (run.phase === 'alerts' && !run.preview && !run.rescore) this.trackApps(run, s, jobs);
    const apps = this.apps();
    if (run.phase === 'alerts' && !run.preview && !run.rescore) this.carryOver(run, rules, known, jobs);
    if (run.phase === 'alerts' || run.phase === 'scan') {
      const tracked = this.tracked(run, s), dec = this.decisions();
      const index = new Map<string, Rec>();
      for (const r of jobs) for (const k of keysOf(r.job)) index.set(k, r);
      const recent = jobs.filter((r) => now - r.seen < 90 * DAY);
      let seq = jobs.reduce((m, r) => Math.max(m, parseInt(r.ref.slice(1), 10) || 0), 0);
      const ingest = (list: Job[]) => {
        for (const j of list) {
          run.stats.found++;
          const dup = keysOf(j).map((k) => index.get(k)).find(Boolean) || recent.find((r) => sameJob(r.job, j));
          if (dup && dup.redo && dup.state === 'queued' && j.verified && (!dup.job.verified || dup.job.id === j.id)) {
            dup.job = { ...j, aliases: dup.job.aliases }; dup.dirty = true; dup.looked = true; continue;
          }
          if (dup && dup.pre !== undefined && dup.state === 'rejected' && (dup.pre !== run.v || (j.verified && !dup.job.verified))) {
            // Filtered out under older rules, or from an alert that now has its full posting: judge it again.
            const v = evaluate(j, rules);
            Object.assign(dup, { job: { ...j, aliases: (dup.job.aliases || []).concat(keysOf(dup.job)).slice(-6) }, dirty: true });
            for (const k of keysOf(dup.job)) index.set(k, dup);
            if (v.ok) { Object.assign(dup, { state: 'queued', pre: undefined, reason: undefined, seen: now, miss: v.miss, rank: prerank(j, rules, v.miss) }); run.stats.fresh++; }
            else { Object.assign(dup, { pre: run.v, reason: v.detail }); dup.job.description = undefined; dup.job.detailUrl = undefined; }
            continue;
          }
          if (dup && dup.state === 'review' && j.verified && !dec[dup.ref]) Object.assign(dup, { state: 'queued', shown: undefined, reason: undefined });
          if (dup) { this.merge(dup, j, rules); for (const k of keysOf(dup.job)) index.set(k, dup); continue; }
          if (apps.some((a) => sameApplied(a, j))) { count(run, 'applied'); continue; }
          if (tracked.some((t) => inTracker(j, t))) { count(run, 'in tracker'); continue; }
          const v = evaluate(j, rules);
          if (!v.ok) {
            count(run, v.why);
            // Kept with its reason, so the Jobs tab explains it and the email lists it once.
            const r: Rec = { ref: 'J' + ++seq, job: { ...j, description: undefined, detailUrl: undefined }, seen: now, state: 'rejected', rank: 0, reason: v.detail, pre: run.v, dirty: true };
            jobs.push(r); recent.push(r); for (const k of keysOf(j)) index.set(k, r);
            drop(run, r); continue;
          }
          const r: Rec = { ref: 'J' + ++seq, job: j, seen: now, state: 'queued', rank: prerank(j, rules, v.miss), miss: v.miss, dirty: true };
          jobs.push(r); recent.push(r); for (const k of keysOf(j)) index.set(k, r);
          run.stats.fresh++;
        }
      };
      if (run.phase === 'alerts' && run.rescore) run.phase = 'scan';
      if (run.phase === 'alerts') {
        const since = run.preview ? now - 3 * DAY : Math.max(now - 14 * DAY, (this.env.get<number>('mailSince') || now - 2 * DAY) - 60 * MIN);
        try {
          let bad = 0;
          for (const e of this.env.mail(gmailQuery(s.forwarders, since), s.includeTrash)) {
            if (!isAlert(e, s.forwarders)) continue;
            const found = parseLinkedIn(e, s.forwarders);
            run.stats.alerts++;
            if (!run.preview && e.at && e.at > (this.env.get<number>('lastAlert') || 0)) this.env.set('lastAlert', e.at);
            if (!found.length && /jobs\/view/i.test(e.text + e.html)) bad++;
            ingest(found.filter((j) => titleMatches(j.title, rules) || (count(run, 'title'), false)));
          }
          if (bad) run.errors.push(`${bad} LinkedIn alert email(s) could not be read`);
          run.stats.sources++;
          if (!run.preview) this.env.set('mailSince', now);
        } catch (e) { run.errors.push('Gmail alerts: ' + clean((e as Error).message, 150)); }
        run.phase = 'scan'; save();
      }
      while (run.cursor < run.boards.length && timeLeft()) {
        const batch = run.boards.slice(run.cursor, run.cursor + 5);
        this.env.http(batch.map((b) => ({ url: feedUrl(b) }))).forEach((res, i) => {
          try {
            if (res.status !== 200) throw new Error(res.status ? 'HTTP ' + res.status : 'no response');
            const redo = jobs.filter((r) => r.redo && r.state === 'queued' && r.job.verified && !r.looked);
            const list = parseFeed(batch[i], res.body, (t) => titleMatches(t, rules) || redo.some((r) => r.job.title === clean(t)) || (count(run, 'title'), false));
            for (const r of redo) {
              const b = boardOf(r.job, known);
              if (b && boardKey(b) === boardKey(batch[i]) && !list.some((j) => j.id === r.job.id)) Object.assign(r, { state: 'rejected', reason: 'closed', dirty: true });
            }
            ingest(list);
            run.stats.sources++;
          } catch (e) { run.errors.push(`${batch[i].company}: ${clean((e as Error).message, 100)}`); }
        });
        run.cursor += batch.length; save();
      }
      if (run.cursor < run.boards.length) return;
      const q = jobs.filter((r) => r.state === 'queued').sort((a, b) => b.rank - a.rank);
      // Unscored jobs never expire with age. Only an overfull queue sheds its lowest-ranked jobs, and says so.
      q.slice(MAX_QUEUE).forEach((r) => { Object.assign(r, { state: 'expired', reason: `Not scored: more than ${MAX_QUEUE} jobs were waiting, and this ranked lowest`, dirty: true, job: { ...r.job, description: undefined } }); drop(run, r); });
      run.phase = 'lookup'; save();
    }
    if (run.phase === 'lookup') { this.lookup(run, rules, known, jobs, save, timeLeft); if (run.phase === 'lookup') return; }
    // Recheck the tracker now that leads carry their full postings, and again before briefing.
    if (run.phase === 'score') {
      if (!this.find(run, rules, jobs, save, timeLeft)) return;
      this.toReview(run, jobs);
      this.dropApplied(run, jobs);
      this.dropTracked(run, s, jobs.filter((r) => r.state === 'queued'));
      this.score(run, rules, jobs, save, timeLeft);
      if ((run.phase as string) === 'done') this.dropTracked(run, s, jobs.filter((r) => ((r.state === 'scored' && r.tier) || r.state === 'review') && !r.shown));
    }
  }

  private tracked(run: Run, s: Settings) {
    const spare = () => { try { const b = this.env.get('fallback') ? this.env.control?.builtin(false) : null; return b ? new Tracker(this.env.grid(b.sheetId, b.tab), b, true).jobs() : []; } catch { return []; } };
    try { return (this.tracker(s, true)?.jobs() || []).concat(spare()); } catch (e) {
      const m = 'Tracker unreadable: ' + clean((e as Error).message, 150);
      if (run.errors.indexOf(m) < 0) run.errors.push(m);
      return spare();
    }
  }
  private dropTracked(run: Run, s: Settings, list: Rec[]) {
    if (!list.length) return;
    const tracked = this.tracked(run, s);
    if (!tracked.length) return;
    const dec = this.decisions();
    for (const r of list) {
      // Jobs the kit itself put in the tracker may come back after a snooze or pay rise.
      if (r.change || dec[r.ref] || !tracked.some((t) => inTracker(r.job, t))) continue;
      Object.assign(r, { state: 'rejected', reason: 'in tracker', tier: null, dirty: true });
      r.job.description = undefined; count(run, 'in tracker');
    }
  }

  /** Looks for the full posting behind alert leads on public company boards. */
  private lookup(run: Run, rules: Rules, known: Board[], jobs: Rec[], save: () => void, timeLeft: () => boolean) {
    const now = this.env.now(), max = run.preview ? PREVIEW_LOOKUPS : MAX_LOOKUPS;
    const missed = this.env.get<Record<string, number>>('noBoard') || {};
    const leads = jobs.filter((r) => r.state === 'queued' && !r.job.verified && !r.job.description && !r.looked).sort((a, b) => b.rank - a.rank);
    while (leads.length && (run.lookups || 0) < max) {
      if (!timeLeft()) return;
      const name = norm(leads[0].job.company);
      const group = leads.filter((r) => norm(r.job.company) === name);
      for (const r of group) { leads.splice(leads.indexOf(r), 1); r.looked = true; r.dirty = true; }
      if (missed[name] && now - missed[name] < 30 * DAY) continue;
      const { boards, guessed } = guessBoards(group[0].job.company, known);
      if (!boards.length) continue;
      run.lookups = (run.lookups || 0) + 1;
      let found = false;
      this.env.http(boards.map((b) => ({ url: feedUrl(b) }))).forEach((res, i) => {
        if (res.status !== 200) return;
        let list: Job[];
        try { list = parseFeed(boards[i], res.body, (t) => group.some((r) => leadMatch(r.job, { title: t }, false))); } catch { return; }
        found = true;
        for (const r of group) {
          if (r.job.verified) continue;
          const hits = list.filter((j) => leadMatch(r.job, j, guessed));
          if (!hits.length || (guessed && hits.length > 1)) continue;
          if (jobs.some((o) => o !== r && keysOf(o.job).indexOf(hits[0].id) >= 0)) { Object.assign(r, { state: 'rejected', reason: 'duplicate' }); count(run, 'duplicate'); continue; }
          const j = { ...hits[0], company: r.job.company, pay: hits[0].pay || r.job.pay, payText: hits[0].payText || r.job.payText };
          this.merge(r, j, rules);
          if ((r.state as string) === 'rejected') { count(run, evaluate(r.job, rules).why); drop(run, r); }
        }
      });
      if (!found && guessed) missed[name] = now;
      save();
    }
    const keep: Record<string, number> = {};
    Object.keys(missed).filter((k) => now - missed[k] < 30 * DAY).slice(-300).forEach((k) => { keep[k] = missed[k]; });
    this.env.set('noBoard', keep);
    run.phase = 'score'; save();
  }

  /** Searches the web for postings that company boards did not have. A page counts only when company, title and place match. */
  private find(run: Run, rules: Rules, jobs: Rec[], save: () => void, timeLeft: () => boolean): boolean {
    const caps = this.caps(), now = this.env.now(), dec = this.decisions();
    const today = (r: Rec) => r.findDay === run.day, asked = (r: Rec) => (today(r) || (r.state === 'review' && (r.finds || 0) > 1) ? r.asked || [] : []);
    // A job that one AI could not find goes to the next one on the same day. A job waiting for a manual answer is searched again on a
    // second day, and once more by every AI added later.
    const key = (r: Rec) => this.finders(run).find((x) => asked(r).indexOf(x.p) < 0);
    const mark = (r: Rec, p: string) => { if (!today(r)) { r.asked = asked(r); r.finds = (r.finds || 0) + 1; r.findDay = run.day; run.stats.searched = (run.stats.searched || 0) + 1; } r.asked = (r.asked || []).concat(p); };
    const open = (r: Rec) => !r.job.verified && !r.job.description && r.parked !== run.day && (r.state === 'queued' || (r.state === 'review' && !run.preview && !dec[r.ref] && age(r, now) < 30 * DAY)) && (!run.preview || today(r) || (run.stats.searched || 0) < PREVIEW_FINDS);
    for (;;) {
      // Jobs never searched go first, oldest first.
      const leads = jobs.filter((r) => open(r) && key(r)).sort((a, b) => Number(today(a)) - Number(today(b)) || (a.finds || 0) - (b.finds || 0) || Number(b.seen < run.started) - Number(a.seen < run.started) || b.rank - a.rank);
      if (!leads.length) return true;
      if (!timeLeft()) return false;
      const k = key(leads[0])!;
      const l = this.ledger(), batch: Rec[] = [], f = this.ai(k).find!, p = this.ai(k), FIND_COST = f.ceiling;
      if (l.tripped) return true;
      const max = Math.min(run.probe ? 1 : run.preview ? PREVIEW_FINDS : FIND_BATCH, MAX_FINDS - (l.finds || 0));
      for (const r of leads.filter((x) => key(x)!.id === k.id).slice(0, Math.max(0, max))) {
        if ((l.findUsd || 0) + FIND_COST > caps.usdPerDay / 2 || (l.monthFindUsd || 0) + FIND_COST > caps.usdPerMonth / 2 || reserve(l, caps, FIND_COST, run.calls, false)) break;
        run.calls++; l.finds = (l.finds || 0) + 1; l.findUsd = (l.findUsd || 0) + FIND_COST; l.monthFindUsd = (l.monthFindUsd || 0) + FIND_COST; batch.push(r);
      }
      if (!batch.length) return true;
      this.env.set('ledger', l); // persisted before any call
      const got: { r: Rec; url: string }[] = []; let ok = 0, trip = '';
      const results = this.env.http(batch.map((r) => f.request(k.key, r.job))), failed: Rec[] = [];
      batch.forEach((r, i) => {
        const res = results[i] || { status: 0, body: '' };
        let actual = FIND_COST, urls: string[] = [];
        const kind = res.status === 200 ? '' : p.classify(res);
        if (kind === 'auth' || kind === 'credit') trip = kind;
        if (kind) failed.push(r);
        if (res.status === 200) {
          ok++; mark(r, k.p);
          try { const u = f.links(res.body, r.job); if (isFinite(u.cost)) actual = u.cost; urls = u.urls; } catch { /* no usable links */ }
          if (urls.length || !/^ Possible/.test(r.near || '')) r.near = nearMiss(urls);
        } else if (res.status >= 400 && res.status < 500) { actual = 0; l.finds = Math.max(0, l.finds! - 1); }
        r.dirty = true;
        settle(l, FIND_COST, actual); l.findUsd = Math.max(0, l.findUsd! + actual - FIND_COST); l.monthFindUsd = Math.max(0, l.monthFindUsd! + actual - FIND_COST);
        run.stats.usd += actual;
        for (const url of urls) got.push({ r, url });
      });
      if (ok) run.probe = false;
      if (trip) {
        const main = this.current()?.id === k.id;
        this.mark(k.id, { bad: trip, badAt: now });
        // Scoring goes on with another key when there is one. Only without one does the day stop.
        if (this.keys().some((x) => !x.bad)) { if (main) this.switchKey(run, { ...l, tripped: trip }, { ...k, bad: trip }, jobs); } else record(l, false, trip);
      } else if (failed.length && !ok) run.noFind = (run.noFind || []).concat(k.id); // this key scores, but its search does not work now
      const next = this.finders(run)[0];
      if (!trip && !ok && next) run.switched = [run.switched, `The web search of ${LABEL(k.p)} did not answer, so ${LABEL(next.p)} searched.`].filter(Boolean).join(' ');
      if (!trip) for (const r of failed) { mark(r, k.p); r.near = r.near || ' The web search failed.'; }
      this.env.set('ledger', l);
      if (got.length) this.env.http(got.map((g) => ({ url: g.url }))).forEach((res, i) => {
        const { r, url } = got[i];
        if (r.job.verified || res.status !== 200) return;
        let j: Job | null = null;
        try { j = readPosting(r.job, url, res.body, now); } catch { /* unreadable page */ }
        if (!j) return;
        run.stats.located = (run.stats.located || 0) + 1; delete r.near;
        Object.assign(r, { state: 'queued', shown: undefined, reason: undefined });
        const keys = keysOf(j);
        if (jobs.some((o) => o !== r && keysOf(o.job).some((k) => keys.indexOf(k) >= 0))) { Object.assign(r, { state: 'rejected', reason: 'duplicate' }); r.job.description = undefined; count(run, 'duplicate'); return; }
        const v = evaluate(j, rules);
        this.merge(r, j, rules);
        if (!v.ok) { count(run, v.why); drop(run, r); }
      });
      save();
    }
  }
  /** Keys that can search the web for a posting, in the user's order. */
  private finders(run?: Run) { return this.keys().filter((x) => (!x.bad || x.bad === 'unchecked') && x.web !== 'no' && this.ai(x).find && (run?.noFind || []).indexOf(x.id) < 0); }

  /** Brings every job that was never scored into this run, whatever stopped it earlier. */
  private carryOver(run: Run, rules: Rules, known: Board[], jobs: Rec[]) {
    const now = this.env.now();
    for (const r of jobs) {
      // Earlier versions dropped waiting jobs after three days without giving a reason.
      const lost = r.state === 'expired' && !r.reason && r.score === undefined && now - r.seen < 30 * DAY;
      if (lost || (r.state === 'queued' && r.job.verified && !r.job.description && !r.job.detailUrl)) this.requeue(r, run, rules, known, r.redo || now);
    }
  }
  private requeue(r: Rec, run: Run, rules: Rules, known: Board[], at: number) {
    Object.assign(r, { state: 'queued', redo: at, looked: false, dirty: true, rank: prerank(r.job, rules) });
    if (r.job.description) return;
    if (r.job.source === 'web') { r.job.detailUrl = r.job.url; r.looked = true; return; }
    const b = r.job.verified ? boardOf(r.job, known) : null;
    if (!b) return;
    if (b.kind === 'greenhouse') { r.job.detailUrl = detailUrl(b.slug, r.job.id.split(':')[1]); r.looked = true; }
    else if (!run.boards.some((x) => boardKey(x) === boardKey(b))) run.boards.push(b);
  }

  // ---- manual review ----
  private review(r: Rec, why: string) {
    r.job.description = undefined; delete r.job.detailUrl;
    Object.assign(r, { state: 'review', reason: `No full posting found, so not scored.${why}`, doneAt: this.env.now(), shown: undefined, score: undefined, by: undefined, model: undefined, tier: null, dirty: true });
  }
  /** Queued jobs that still have no posting go to the user, once the kit has really looked. */
  private toReview(run: Run, jobs: Rec[]) {
    const now = this.env.now(), blind = !run.noFind && !this.finders().length && !!this.current() && !this.current()!.bad;
    for (const r of jobs) {
      if (r.state !== 'queued' || r.job.description || r.job.detailUrl) continue;
      if (blind && !r.job.verified && !r.finds) { this.review(r, ' Searching the web for it needs a working key from Grok, Claude, OpenAI, Gemini or DeepSeek.'); continue; }
      if (r.job.verified ? age(r, now) > 3 * DAY : r.finds) this.review(r, r.job.verified ? ' Its page could not be read.' : (r.near || '') + ((r.asked || []).length > 1 ? ` Searched with ${r.asked!.map(LABEL).join(' and ')}.` : ''));
      else if (!r.job.verified && (run.preview || age(r, now) > 2 * DAY)) this.review(r, ' The kit could not search the web for it yet, and will when it can.');
    }
  }
  /** Applies what the user entered in the To do tab, by hand or through an AI chat. True when a pasted description waits for scoring. */
  private answers(): boolean {
    let t: ReviewTab, rows: string[][];
    try { if (!this.env.reviewTab) return false; t = this.env.reviewTab(); rows = t.read(); } catch { return false; }
    const s = this.settings(), live = s.shadow === false && !!s.tracker;
    const dec = this.decisions();
    const todo = rows.map((c, i) => ({ i, ref: c[0], answer: clean(c[6], 40), why: clean(c[7], 300), text: String(c[8] || '').trim(), was: String(c[9] || '') }))
      .filter((x) => x.i && x.ref && (x.answer || x.text) && (!x.was || x.was.indexOf(CHECK) === 0 || (x.was.indexOf(NOTED) === 0 && (live || !/^(interested|yes)\b/i.test(x.answer))) || (x.was.indexOf(NEXT) === 0 && dec[x.ref]?.action === 'interested' && !!x.answer && !/^(interested|yes)\b/i.test(x.answer))));
    if (!todo.length) return false;
    const jobs = this.env.loadJobs();
    // Pasting into a selected cell, not an open one, spreads the lines over the rows below.
    const split = todo.some((x) => x.text && !x.answer && x.text.length < MIN_TEXT);
    let score = false;
    for (const x of todo) {
      const r = jobs.find((j) => j.ref === x.ref);
      let out: string;
      try {
        if (!r) out = 'This job is no longer stored';
        else if (/^(interested|yes)\b/i.test(x.answer)) out = this.answer(r, 'interested', x.why);
        else if (/^(not|no)\b/i.test(x.answer)) out = this.answer(r, 'not_for_me', x.why);
        else if (/^applied\b/i.test(x.answer)) out = this.answer(r, 'applied', x.why);
        else if (/^later\b/i.test(x.answer)) out = this.answer(r, 'later', x.why);
        else if (x.answer) out = CHECK + 'pick Interested, Applied, Not for me or Later';
        else if (split) out = CHECK + 'the pasted text is too short, or was spread over several rows. Clear it, double-click one cell, then paste';
        else { out = this.answer(r, 'description', x.text); score = score || out === WAITING; }
      } catch (e) { out = CHECK + clean((e as Error).message, 150); }
      this.env.saveJobs(jobs.filter((j) => j.dirty).map((j) => { delete j.dirty; return j; }));
      if (out !== x.was) t.result(x.i, out);
    }
    return score;
  }
  private answer(r: Rec, kind: 'interested' | 'not_for_me' | 'description' | 'applied' | 'later', text: string): string {
    if (kind === 'applied') { const { tracker } = this.decide({ action: 'applied', ref: r.ref, reason: text }); return 'Done. You applied' + (tracker === 'added' || tracker === 'updated' ? ', and your tracker says so' : ''); }
    if (kind === 'later') { const d = this.decide({ action: 'later', ref: r.ref, days: (text.match(/\d+/) || [])[0] }); return BACK + this.clock(this.env.now() + d.returnsInDays! * DAY).slice(0, 10); }
    if (kind !== 'description') { this.signal(r, kind === 'interested', text); r.dirty = true; }
    if (kind === 'not_for_me') {
      const { tracker } = this.decide({ action: 'skip', ref: r.ref, reason: text || 'Not for me' });
      if (r.state === 'review' || r.state === 'queued') Object.assign(r, { state: 'rejected', reason: 'You said no' + (text ? ': ' + text : ''), dirty: true });
      return 'Closed' + (tracker === 'added' || tracker === 'updated' ? ', and marked Skipped in your tracker' : '');
    }
    if (kind === 'interested') return this.env.mutex(() => {
      const s = this.settings(), d = this.decisions();
      d[r.ref] = { action: 'interested', at: this.env.now(), reason: text || undefined };
      this.env.set('decisions', d);
      if (!s.tracker || s.shadow !== false) return NOTED + 'it goes to your tracker once Add matches to my tracker is on in Settings';
      const n = this.write((t) => t.add([{ job: r.job, fit: r.tier || '', status: 'Shortlisted', notes: 'You marked it Interested in the To do tab.', note: text }], inTracker));
      return `${NEXT}apply, then pick Applied here. ${n ? 'Added to your tracker as Shortlisted' : 'It is in your tracker'}`;
    });
    if (text.trim().length < MIN_TEXT) throw new Error('the job description is too short');
    const rules = this.rules().rules;
    this.prepare(rules);
    this.env.mutex(() => { const d = this.decisions(); if (d[r.ref]) { delete d[r.ref]; this.env.set('decisions', d); } });
    r.job.description = text.trim().slice(0, 9000); delete r.job.detailUrl;
    Object.assign(r, { pasted: true, dirty: true, shown: undefined, parked: undefined, tries: 0 });
    const v = evaluate(r.job, rules);
    if (!v.ok) { Object.assign(r, { state: 'rejected', reason: v.detail }); return 'Dropped: ' + v.detail; }
    Object.assign(r, { state: 'queued', reason: undefined, miss: v.miss, rank: prerank(r.job, rules, v.miss) });
    return WAITING;
  }
  /** Adds new jobs to the To do tab, fills in results, and clears rows settled a week ago. `just` are the matches of this run. */
  private syncReview(jobs: Rec[], just: string[] = [], settled: Record<string, string> = {}) {
    if (!this.env.reviewTab) return;
    const day = this.today().day, t = this.env.reviewTab(), rows = t.read(), dec = this.decisions(), now = this.env.now(), old: number[] = [], match = (r: Rec) => !settled[r.ref] && this.toApply(r, dec, just);
    const need = jobs.filter((r) => r.state === 'review' || (r.close === day && r.state === 'scored' && !r.tier) || match(r));
    rows.forEach((c, i) => {
      const r = i ? jobs.find((j) => j.ref === c[0]) : undefined, was = String(c[9] || '');
      if (!r) return;
      const mine = String(c[5]).indexOf(SHORT) === 0;
      if (settled[r.ref] && (mine || was.indexOf(NEXT) === 0) && (!was || was.indexOf(NEXT) === 0)) { t.result(i, `Done. Your tracker says ${settled[r.ref]}`); return; }
      if (was.indexOf(BACK) === 0) { const d = dec[r.ref]; if (!d || d.action !== 'later' || (d.until || 0) <= now) old.push(i); return; }
      if (mine && !was && !c[6] && !c[8]) { if (!match(r)) old.push(i); return; }
      if (was.indexOf(NEXT) === 0) { if (now - (dec[r.ref]?.at || r.seen) > TODO_DAYS * DAY) old.push(i); return; }
      if (r.state === 'scored' && match(r) && (was === WAITING || (!was && !c[6] && !c[8]))) { old.push(i); return; } // scored after a pasted description, so it comes back as a match
      if (r.close && r.state === 'scored' && !was && !c[6] && !c[8]) { if (now - (r.doneAt || r.seen) > 7 * DAY) old.push(i); return; }
      if (was === WAITING || (!was && !c[6] && !c[8])) {
        if (r.state === 'scored') t.result(i, r.tier ? `Scored ${r.score}: ${r.tier}` : clip(`Dropped: ${r.reason || 'below your bar'}`, 400));
        else if (r.state === 'rejected') t.result(i, clip(`Dropped: ${r.reason}`, 400));
      } else if (was && was.indexOf(CHECK) && was.indexOf(NOTED) && now - (dec[r.ref]?.at || r.doneAt || r.seen) > 7 * DAY) old.push(i);
    });
    const add = need.filter((r) => (!dec[r.ref] || (dec[r.ref].action === 'later' && (dec[r.ref].until || 0) <= now)) && !rows.some((c, i) => c[0] === r.ref && old.indexOf(i) < 0));
    if (add.length) t.add(add.map((r) => [r.ref, r.job.title, r.job.company, r.job.location, r.job.url, (r.state !== 'scored' ? '' : r.tier ? `${SHORT}${r.tier}, ${r.score}. ` : CLOSE) + (r.reason || ''), '', '', '', '', this.clock(r.doneAt || r.seen).slice(0, 10)]));
    old.reverse().forEach((i) => t.remove(i));
  }

  private merge(r: Rec, j: Job, rules: Rules) {
    const known = keysOf(r.job), add = keysOf(j).filter((k) => known.indexOf(k) < 0);
    const old = r.job.pay, nw = j.pay;
    const rise = old && nw && (yearlyUsd(nw.max, nw.currency, nw.period) || 0) > (yearlyUsd(old.max, old.currency, old.period) || Infinity) * 1.1;
    if (add.length) { r.job.aliases = (r.job.aliases || []).concat(add).slice(-6); r.dirty = true; }
    if (!r.job.verified && j.verified) {
      r.job = { ...j, aliases: (r.job.aliases || []).concat(known).slice(-6), description: r.state === 'queued' ? j.description : undefined };
      r.dirty = true;
      if (r.state === 'queued') { const v = evaluate(r.job, rules); r.miss = v.miss; if (!v.ok) { Object.assign(r, { state: 'rejected', reason: v.detail, pre: this.rules().v }); r.job.description = undefined; r.job.detailUrl = undefined; } }
    }
    if (rise && r.shown && r.state === 'scored') {
      Object.assign(r, { state: 'queued', change: 'Pay raised to ' + payLabel(nw), shown: undefined, seen: this.env.now(), tries: 0, dirty: true });
      r.job = { ...r.job, pay: nw, payText: j.payText, description: j.description, detailUrl: j.detailUrl };
    }
  }

  private score(run: Run, rules: Rules, jobs: Rec[], save: () => void, timeLeft: () => boolean) {
    let k = this.current()!, p = k && this.scorer(k);
    const caps = this.caps(), past = examples(this.signals()), main = this.order()[0]?.id;
    const limit = run.preview ? 5 : Infinity;
    // Jobs left from earlier runs go first.
    const queue = () => jobs.filter((r) => r.state === 'queued' && (r.job.description || r.job.detailUrl) && r.parked !== run.day).sort((a, b) => Number(b.seen < run.started) - Number(a.seen < run.started) || b.rank - a.rank);
    if (!k) { if (jobs.some((r) => r.state === 'queued')) run.modelError = 'auth'; run.phase = 'done'; return; }
    const takeOver = (l: Ledger) => { const n = k.bad || !this.keys().some((x) => x.id === k.id && !x.bad) || l.tripped ? this.switchKey(run, l, k, jobs) : null; if (n) { k = n; p = this.scorer(n); } return !!n; };
    while (timeLeft()) {
      const l = this.ledger();
      if (run.stats.scored >= limit) break;
      if (l.tripped && takeOver(l)) continue;
      let batch = queue().slice(0, Math.min(run.probe ? 1 : BATCH, limit - run.stats.scored));
      if (!batch.length) { if (l.tripped && jobs.some((r) => r.state === 'queued')) run.modelError = l.tripped; break; }
      if (l.tripped) { run.modelError = l.tripped; break; }
      // Fetch full descriptions only for jobs about to be scored, then recheck hard rules.
      const need = batch.filter((r) => r.job.detailUrl);
      if (need.length) this.env.http(need.map((r) => ({ url: r.job.detailUrl! }))).forEach((res, i) => {
        const r = need[i]; r.dirty = true;
        if (res.status === 404) { Object.assign(r, { state: 'rejected', reason: 'closed' }); count(run, 'closed'); return; }
        if (res.status !== 200) { r.fetches = (r.fetches || 0) + 1; if (r.fetches < 3 && !run.preview) r.parked = run.day; else this.review(r, ' Its page could not be read.'); return; }
        try { if (r.job.source === 'web') r.job.description = readPosting(r.job, r.job.url, res.body, this.env.now())?.description; else applyDetail(r.job, res.body); } catch { /* unreadable */ }
        if (r.job.description) delete r.job.detailUrl; else this.review(r, ' Its page could not be read.');
      });
      batch = batch.filter((r) => {
        if (r.state !== 'queued' || r.parked === run.day) return false;
        const v = evaluate(r.job, rules);
        if (!v.ok) { count(run, v.why); drop(run, r); Object.assign(r, { state: 'rejected', reason: v.detail, pre: run.v, dirty: true }); r.job.description = undefined; return false; }
        r.miss = v.miss; return true;
      });
      const calls: Call[] = [];
      for (const r of batch) {
        const q = buildPrompt(r.job, rules, r.miss, past), cost = maxCost(p, q);
        const cap = reserve(l, caps, cost, run.calls, !r.tries);
        if (cap) { run.cap = cap; break; }
        run.calls++; calls.push({ r, q, cost, job: { ...r.job } });
      }
      if (!calls.length) { if (run.cap) break; continue; }
      this.env.set('ledger', l); // persisted before any call
      const results = this.ask(calls.map((c) => ({ p, key: k.key, q: c.q })));
      let okCount = 0, retry = false, trip = '';
      calls.forEach((c, i) => {
        const res = results[i], r = c.r;
        r.dirty = true;
        let actual = c.cost;
        if (res.status === 200) {
          try {
            const u = res.u!;
            if (isFinite(u.cost)) actual = u.cost;
            this.apply(run, r, k, p, parseScore(u.text), rules, past.length > 0, false, u.model); okCount++;
          } catch { r.tries = (r.tries || 0) + 1; retry = true; }
        } else {
          const kind = p.classify(res);
          if (res.status >= 400 && res.status < 500) actual = 0;
          if (kind === 'retry') { r.tries = (r.tries || 0) + 1; retry = true; } else trip = kind;
        }
        settle(l, c.cost, actual); run.stats.usd += actual;
      });
      // After 1 try and 2 retries, the next AI scores the job. It waits a day only when none of them can.
      for (const c of calls) if (c.r.state === 'queued' && (c.r.tries || 0) > 2 && !this.rescue(run, c, k, l, rules, past)) { c.r.tries = 0; c.r.parked = run.day; }
      if (okCount) { run.probe = false; if (k.bad || this.env.now() - (k.ok || 0) > 60 * MIN) { k = { ...k, ok: this.env.now(), bad: undefined }; this.mark(k.id, { ok: k.ok, bad: undefined, badAt: undefined }); } }
      record(l, okCount > 0, trip); // one strike per parallel batch
      this.env.set('ledger', l); save();
      if (l.tripped) { if (takeOver(l)) continue; run.modelError = l.tripped; break; }
      if (okCount && k.id === main && !run.preview && !run.cap && timeLeft()) this.compare(run, k, calls.filter((c) => c.r.state === 'scored'), rules, past);
      if (run.cap) break;
      if (retry && !okCount) this.env.sleep(2000 * l.fails);
    }
    if ((run.cap || run.modelError || !queue().length || run.stats.scored >= limit) && this.doubleCheck(run, rules, jobs, past, save, timeLeft)) run.phase = 'done';
  }

  private apply(run: Run, r: Rec, k: KeyRec, p: Provider, sc: ReturnType<typeof parseScore>, rules: Rules, learned: boolean, second = false, real = p.model) {
    const full = !!r.job.description, model = real;
    const { out, near, points, score, gaps, reason, factors, chance } = applyFindings(sc, rules, r.job, r.miss, learned);
    Object.assign(r, { state: 'scored', score, reason, gaps, factors, chance, points, doneAt: this.env.now(), dirty: true,
      about: full ? blurb(sc.about, r.job.company) : '', tier: out ? null : tierOf(score, r.miss, rules), tries: 0, ver: `${PROMPT_VERSION}/r${run.v}/${model}`, by: k.p, model });
    if (second) return;
    Object.assign(r, { backup: k.id !== this.order()[0]?.id || undefined, first: undefined, checked: undefined });
    run.stats.scored++;
    if (near && full && this.mode() === 'balanced') r.recheck = true; else this.settled(run, r);
  }
  /** A score that stands. */
  private settled(run: Run, r: Rec) {
    delete r.recheck; r.dirty = true;
    if (!r.tier) drop(run, r);
    if (!r.pasted) r.job.description = undefined;
  }
  /** Close calls get a second, independent score from a strong model, and that one counts. False when time ran out. */
  private doubleCheck(run: Run, rules: Rules, jobs: Rec[], past: object[], save: () => void, timeLeft: () => boolean): boolean {
    const failed: Record<string, string[]> = {}, nameOf = (k: KeyRec, p: Provider) => this.choiceFor(k, p)?.name || p.model;
    const leave = (r: Rec, how: 'none' | 'limit') => { r.checked = how; r.reason += how === 'limit' ? ' Close call, not double-checked: a spending or call limit was reached.' : ' Close call, not double-checked.'; this.settled(run, r); };
    for (;;) {
      const todo = jobs.filter((r) => r.recheck && r.state === 'scored');
      if (!todo.length) return true;
      if (this.mode() !== 'balanced') { for (const r of todo) this.settled(run, r); return true; } // switched off in the meantime
      if (!timeLeft()) return false;
      const pickFor = (r: Rec) => this.strongKeys().find((k) => !k.bad && (failed[r.ref] || []).indexOf(k.id) < 0 && !(k.p === r.by && this.strongOf(k)!.model === r.model));
      const k = pickFor(todo[0]);
      if (!k) { leave(todo[0], 'none'); save(); continue; }
      const p = this.strongOf(k)!, l = this.ledger(), caps = this.caps(), calls: Call[] = [], was = l.tripped;
      l.tripped = ''; // it belongs to the model of the first pass
      for (const r of todo.filter((x) => pickFor(x)?.id === k.id).slice(0, BATCH)) {
        const q = buildPrompt(r.job, rules, r.miss, past), cost = maxCost(p, q);
        if ((l.monthCheckUsd || 0) + cost > this.checkCap() || reserve(l, caps, cost, run.calls, false)) { leave(r, 'limit'); continue; }
        l.monthCheckUsd = (l.monthCheckUsd || 0) + cost; run.calls++; calls.push({ r, q, cost, job: { ...r.job } });
      }
      l.tripped = was;
      if (!calls.length) { save(); continue; }
      this.env.set('ledger', l); // persisted before any call
      const results = this.ask(calls.map((c) => ({ p, key: k.key, q: c.q })));
      calls.forEach((c, i) => {
        const res = results[i], r = c.r;
        let actual = res.status >= 400 && res.status < 500 ? 0 : c.cost, done = false;
        if (res.status === 200) try {
          const u = res.u!; if (isFinite(u.cost)) actual = u.cost;
          const sc = parseScore(u.text), first = { by: r.by!, model: r.model!, score: r.score! };
          this.apply(run, r, k, p, sc, rules, past.length > 0, true, u.model);
          Object.assign(r, { first, checked: 'yes', reason: `${r.reason} Double-checked with ${u.model || nameOf(k, p)}. The first score was ${first.score}.` });
          run.stats.checked = (run.stats.checked || 0) + 1; this.settled(run, r); done = true;
        } catch { /* the next strong model tries */ }
        else { const bad = p.classify(res); if (bad === 'fatal') this.mark(k.id, { strongOk: 'no' }); else if (bad !== 'retry') this.mark(k.id, { bad, badAt: this.env.now() }); }
        if (!done) (failed[r.ref] = failed[r.ref] || []).push(k.id);
        settle(l, c.cost, actual); l.monthCheckUsd = Math.max(0, l.monthCheckUsd! + actual - c.cost); run.stats.usd += actual;
      });
      this.env.set('ledger', l); save();
    }
  }
  /** Lets the other working keys score one job that `used` could not. The ledger is the caller's, saved before each call. */
  private rescue(run: Run, c: Call, used: KeyRec, l: Ledger, rules: Rules, past: object[]): boolean {
    for (const k of this.order()) {
      if (k.bad || k.id === used.id) continue;
      const p = this.scorer(k), cost = maxCost(p, c.q), was = l.tripped;
      l.tripped = ''; const cap = reserve(l, this.caps(), cost, run.calls, false); l.tripped = was;
      if (cap) return false;
      run.calls++; this.env.set('ledger', l);
      const res = this.ask([{ p, key: k.key, q: c.q }])[0];
      let actual = res.status >= 400 && res.status < 500 ? 0 : cost;
      if (res.status === 200) try { const u = res.u!; if (isFinite(u.cost)) actual = u.cost; this.apply(run, c.r, k, p, parseScore(u.text), rules, past.length > 0, false, u.model); } catch { /* the next key tries */ }
      else { const bad = p.classify(res); if (bad !== 'retry') this.refused(k, bad); }
      settle(l, cost, actual); run.stats.usd += actual;
      if (c.r.state === 'scored') return true;
    }
    return false;
  }

  /** Once per backup: it scores up to 10 jobs the main AI just scored, so the user can see how often the two agree. Never changes a result. */
  private compare(run: Run, main: KeyRec, done: Call[], rules: Rules, past: object[]) {
    const b = this.mode() === 'strong' ? undefined : this.keys().find((x) => x.model !== 'off' && x.id !== main.id && x.p !== main.p && !x.bad && (x.cmp?.[1] || 0) < MAX_COMPARE);
    if (!b) return;
    const p = this.scorer(b), caps = this.caps(), l = this.ledger(), list: { c: Call; cost: number }[] = [];
    for (const c of done.slice(0, MAX_COMPARE - (b.cmp?.[1] || 0))) {
      const cost = maxCost(p, c.q);
      if (reserve(l, caps, cost, run.calls, false)) break;
      run.calls++; list.push({ c, cost });
    }
    if (!list.length) return;
    this.env.set('ledger', l); // persisted before any call
    let [same, total] = b.cmp || [0, 0], bad = '';
    const results = this.ask(list.map(({ c }) => ({ p, key: b.key, q: c.q })));
    list.forEach(({ c, cost }, i) => {
      const res = results[i];
      let actual = res.status >= 400 && res.status < 500 ? 0 : cost;
      if (res.status === 200) try {
        const u = res.u!;
        if (isFinite(u.cost)) actual = u.cost;
        const f = applyFindings(parseScore(u.text), rules, c.job, c.r.miss, past.length > 0);
        total++; if ((!f.out && !!tierOf(f.score, c.r.miss, rules)) === !!c.r.tier) same++;
      } catch { /* an unreadable answer counts for nothing */ }
      else { const kind = p.classify(res); if (kind !== 'retry') bad = kind; }
      settle(l, cost, actual); run.stats.usd += actual;
    });
    this.env.set('ledger', l);
    this.mark(b.id, { cmp: total ? [same, total] : undefined, ...(bad ? { bad, badAt: this.env.now() } : {}) });
  }

  private decisions() { return this.env.get<Record<string, Decision>>('decisions') || {}; }

  private brief(run: Run, s: Settings, jobs: Rec[], rules: Rules): Briefing {
    const dec = this.decisions(), now = this.env.now();
    const fresh = (r: Rec) => {
      const d = dec[r.ref];
      if (d) return d.action === 'later' && (d.until || 0) <= now;
      return !r.shown && now - Math.max(r.doneAt || 0, r.redo || r.seen) < 7 * DAY;
    };
    const open = jobs.filter((r) => r.state === 'scored' && r.tier && fresh(r));
    const look = jobs.filter((r) => r.state === 'review' && fresh(r)).sort((a, b) => b.rank - a.rank);
    const refs = run.drops || [], lost = jobs.filter((r) => refs.indexOf(r.ref) >= 0 && !r.tier && r.state !== 'queued' && r.state !== 'review').sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    // Near misses the user may want to rescue. Jobs ruled out by a stated dealbreaker are not near misses.
    const close = run.preview ? [] : lost.filter((r) => r.state === 'scored' && !r.close && !dec[r.ref] && /^Scored /.test(r.reason || '') && (r.score || 0) >= rules.okayScore - CLOSE_BY).slice(0, MAX_CLOSE);
    const why: Record<string, number> = {}, f = run.filtered || {};
    for (const k in f) if (['title', 'applied', 'in tracker', 'duplicate'].indexOf(k) < 0) why[PLAIN[k] || k] = (why[PLAIN[k] || k] || 0) + f[k];
    for (const r of lost) if (r.state === 'scored' && close.indexOf(r) < 0) { const k = /^Excluded/.test(r.reason || '') ? 'ruled out by something in the posting' : 'scored too low'; why[k] = (why[k] || 0) + 1; }
    const { picked, more } = select(open, rules, (r) => r.job.company);
    const queued = jobs.filter((r) => r.state === 'queued').sort((a, b) => b.rank - a.rank);
    run.stats.queued = queued.length;
    run.stats.usd = Math.round(run.stats.usd * 10000) / 10000;
    return { day: run.day, at: now, shadow: s.shadow !== false, preview: run.preview || undefined, picked: picked.map(item), more: more.slice(0, 30).map(item),
      review: look.slice(0, MAX_REVIEW).map(item), reviewMore: Math.max(0, look.length - MAX_REVIEW), waiting: run.preview ? undefined : jobs.filter((r) => r.state === 'review' && r.shown && !dec[r.ref]).length,
      ...(run.preview ? {} : { dropped: lost.slice(0, MAX_DROPPED).map(item), droppedMore: Math.max(0, lost.length - MAX_DROPPED), close: close.map(item), lost: why, jobsUrl: this.env.control?.jobsUrl }),
      unscored: run.cap || run.modelError || queued.some((r) => r.parked) ? queued.slice(0, 5).map(item) : [],
      stats: run.stats, errors: run.errors.slice(0, 20), filtered: run.filtered,
      rejected: run.preview ? jobs.filter((r) => r.state === 'scored' && !r.tier).sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 5).map(item) : undefined, cap: run.cap, modelError: run.modelError ? FIX[run.modelError] : undefined };
  }

  private finish(run: Run, s: Settings, jobs: Rec[], save: () => void, rules: Rules) {
    const b = this.brief(run, s, jobs, rules);
    const st = this.env.get<AppState>('apps'), prev = run.rescore ? this.env.get<Briefing>('briefing') : null;
    const news = st?.notes || [];
    const notes = (prev && prev.day === run.day ? prev.applications || [] : []).concat(st?.notes || []);
    if (notes.length) b.applications = notes;
    const refs = b.picked.map((i) => i.ref), picked = jobs.filter((r) => refs.indexOf(r.ref) >= 0);
    try {
      if (this.settings().tracker && this.settings().shadow === false) this.env.mutex(() => this.write((t) => t.add(picked.map((r) => ({ job: r.job, fit: r.tier!, status: 'Shortlisted',
        notes: [r.reason, r.gaps && 'Gaps: ' + r.gaps, r.miss && 'Miss: ' + r.miss].filter(Boolean).map((x) => (/[.!?…]$/.test(x!) ? x : x + '.')).join(' ') })), inTracker), (why) => b.errors.push(`Your tracker could not be edited (${why}). Matches went to the Applications tab in your Job kit file instead`)));
      if (!run.preview && this.settings().shadow === false) this.checkTracker();
    } catch (e) { b.errors.push('Tracker write failed: ' + clean((e as Error).message, 150)); }
    const shadow = this.settings().shadow !== false;
    for (const i of b.close || []) { const r = jobs.find((x) => x.ref === i.ref)!; r.close = run.day; r.dirty = true; }
    const settled = this.trackerSignals(jobs); this.learn(); this.lessons();
    b.notes = this.notes(run); this.env.set('modelNews', null);
    try { this.syncReview(jobs, run.preview ? [] : refs, settled); if (b.review?.length || b.waiting || b.close?.length) b.reviewUrl = this.env.reviewTab?.().url(); } catch (e) { b.errors.push('To do tab: ' + clean((e as Error).message, 150)); }
    const dec = this.decisions(), seen = refs.concat(jobs.filter((r) => r.state === 'review' && !r.shown && !dec[r.ref]).map((r) => r.ref), (b.review || []).map((i) => i.ref));
    for (const r of jobs) if (seen.indexOf(r.ref) >= 0) { r.shown = run.day; r.shadowShown = shadow; r.dirty = true; }
    this.env.mutex(() => { const d = this.decisions(); let ch = false; for (const k of seen) if (d[k]?.action === 'later') { delete d[k]; ch = true; } if (ch) this.env.set('decisions', d); });

    const watch = this.env.get<string[]>('watch') || [];
    for (const r of picked) { const bd = this.dir.find((x) => x.company === r.job.company && x.kind === r.job.source); if (bd && watch.indexOf(bd.kind + ':' + bd.slug) < 0) watch.push(bd.kind + ':' + bd.slug); }
    this.env.set('watch', watch);

    run.shown = (run.shown || 0) + b.picked.length;
    const hist = (this.env.get<any[]>('history') || []).filter((h) => h.day !== run.day).concat({ day: run.day, scored: (run.base?.scored || 0) + b.stats.scored, picked: (run.base?.picked || 0) + run.shown, usd: +((run.base?.usd || 0) + b.stats.usd).toFixed(4), cap: b.cap, queued: b.stats.queued }).slice(-30);
    this.env.set('history', hist);
    if (hist.length % 7 === 0) {
      const wk = hist.slice(-7), sample = jobs.filter((r) => this.env.now() - r.seen < 7 * DAY && (r.state === 'expired' || (r.state === 'scored' && !r.tier)));
      b.weekly = { days: wk.length, scored: wk.reduce((a, h) => a + h.scored, 0), usd: +wk.reduce((a, h) => a + h.usd, 0).toFixed(2),
        capDays: wk.filter((h) => h.cap).length, unscoredOnCapDays: wk.reduce((a, h) => a + (h.cap ? h.queued : 0), 0),
        sample: sample.filter((_, i) => i % Math.max(1, Math.floor(sample.length / 5)) === 0).slice(0, 5).map(item) };
    }
    run.nextTry = run.modelError && b.stats.queued && (run.retry || 0) < (RETRIES[run.modelError] || 0) ? this.env.now() + 60 * MIN : undefined;
    run.doneAt = this.env.now();
    this.env.set('run', run);
    b.next = this.nextRun();
    if (run.modelError) b.modelError = this.problem(run);
    // A later run on the same day adds to the briefing an agent may not have read yet.
    const before = run.rescore && !run.retry ? null : this.env.get<Briefing>('briefing');
    this.env.set('briefing', before && before.day === run.day ? { ...b, picked: before.picked.filter((i) => refs.indexOf(i.ref) < 0).concat(b.picked), review: (before.review || []).filter((i) => seen.indexOf(i.ref) < 0).concat(b.review || []), dropped: (before.dropped || []).concat(b.dropped || []).slice(-60), applications: (before.applications || []).concat(news) } : b);
    if (st && st.notes.length) this.env.set('apps', { ...st, notes: [] });
    const wait = s.agentSync && s.notify === 'email' && b.picked.length > 0;
    run.notified = !wait;
    save(); this.log(run);
    if (b.modelError) this.alert('model', `scoring paused, ${PAUSED[run.modelError!] || 'model error'}`, [b.modelError, 'Top unscored jobs are below.'], { ...b, picked: [], more: [], review: [], dropped: [] });
    if (b.errors.length) this.alert('source', 'some sources failed', b.errors.concat('Results below are partial.'), wait || s.notify === 'none' ? b : undefined);
    // Every run reports back, even when it finds nothing. Repeated retries stay quiet.
    const quiet = run.retry || run.again ? !b.picked.length && !b.review?.length : !!(b.modelError || b.errors.length) && !b.picked.length && !b.review?.length && !b.applications && !(b.cap && b.unscored.length);
    if (!wait && s.notify === 'email' && !quiet) this.env.send(renderBriefing(b));
  }

  /** Things worth a line in the email that are not problems with this run. */
  private notes(run: Run): string[] {
    const last = this.env.get<number>('lastAlert'), quiet = last ? Math.floor((this.env.now() - last) / DAY) : 0, ask = this.ideas().filter((i) => i.state === 'ask').length;
    const main = this.order()[0], cur = this.current(), back = main && ` ${LABEL(main.p)} takes over again by itself once it works.`;
    return [...(this.env.get<string[]>('modelNews') || []), run.switched ? `Another AI key stepped in. ${run.switched}${back}`
      : main && cur && cur.id !== main.id ? `The ${ROLES[this.order().findIndex((x) => x.id === cur.id)]?.toLowerCase() || 'next'} AI key is in use. ${LABEL(main.p)}: still ${PAUSED[main.bad!] || 'not working'}, so ${LABEL(cur.p)} does the scoring.${back}` : '',
      quiet >= 7 ? `No LinkedIn job alert has arrived for ${quiet} days. Check your alerts at https://www.linkedin.com/jobs/jam/. Company job pages are still checked.` : '',
      ask ? `The kit learned something from your answers. ${ask} suggestion${ask === 1 ? ' waits' : 's wait'} for your yes or no in the Learning tab.` : ''].filter(Boolean);
  }

  /** Scores up to 5 jobs without marking anything seen or touching the tracker. */
  preview(): Briefing {
    if (this.stopped()) throw new Error('The kit is stopped. Turn on daily runs first.');
    const out = this.leased(() => {
      const t0 = this.env.now(), run = this.newRun(true), s = { ...this.settings(), shadow: true };
      const old = this.env.loadJobs().map((r) => ({ ...r, state: r.state === 'queued' ? 'expired' as const : r.state, shown: r.shown || 'x' }));
      const jobs = old.slice();
      this.work(run, this.rules().rules, s, jobs, () => {}, () => this.env.now() - t0 < 3 * MIN && !this.stopped());
      const b = this.brief(run, s, jobs.slice(old.length), this.rules().rules);
      this.env.set('preview', b);
      return b;
    });
    if (out === 'busy') throw new Error('A run is in progress. Try again in a few minutes.');
    return out;
  }
  /** What a scoring test would cost at most. */
  testPrice(): number { const k = this.current(), s = k && this.judge(k); return k ? Math.ceil((2 * per100(this.ai(k)) + (s ? per100(this.strongOf(s)!) : 0)) * MAX_TEST) / 100 : 0; }
  /** The strong model that checks another model's work: never that same model. */
  private judge(k: KeyRec) { const own = this.ai(k).model + this.ai(k).effort; return this.strongKeys().find((x) => !x.bad && !(x.p === k.p && this.strongOf(x)!.model + this.strongOf(x)!.effort === own)); }
  /** Scores recent jobs three ways, a few per call: the first-pass model with the old and the new questions, and the strong model. Changes no result. */
  scoringTest(start = false): ScoreTest {
    const { rules, v } = this.rules(), old = this.env.get<ScoreTest>('scoreTest'), k = this.current(), now = this.env.now();
    if (!v || !k || k.bad) throw new Error('Add a working AI key first');
    const jobs = this.env.loadJobs(), strong = this.judge(k), first = this.ai(k);
    if (start || !old) {
      const refs = jobs.filter((r) => r.score !== undefined && /^https:/.test(r.job.url)).sort((a, b) => Number(/^Excluded/.test(a.reason || '')) - Number(/^Excluded/.test(b.reason || '')) || (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 60).map((r) => r.ref);
      if (!refs.length) throw new Error('No scored jobs yet. Run the kit once, then test');
      const t: ScoreTest = { at: now, refs, rows: [], skipped: 0, usd: 0 };
      this.env.set('scoreTest', t); return t;
    }
    if (old.done) return old;
    const t = old, next4 = t.refs.splice(0, 4).map((ref) => jobs.find((r) => r.ref === ref)).filter((r): r is Rec => !!r);
    const pages = this.env.http(next4.map((r) => ({ url: r.job.url }))), past = examples(this.signals()), caps = this.caps();
    const calls: { row: TestRow; way: 'before' | 'after' | 'strong'; at: number; key: string; p: Provider; q: ReturnType<typeof buildPrompt>; cost: number; job: Job; miss: Rec['miss'] }[] = [];
    let cap = '';
    this.env.mutex(() => {
      const l = this.ledger();
      next4.forEach((r, i) => {
        let job: Job | null = r.job.description ? r.job : null;
        if (!job && pages[i]?.status === 200) try { const x = readPosting(r.job, r.job.url, pages[i].body, now); if (x) job = { ...r.job, description: x.description }; } catch { /* unreadable */ }
        if (!job || t.rows.length >= MAX_TEST || cap) { t.skipped++; return; }
        const row: TestRow = { ref: r.ref, job: `${job.company}: ${job.title}`, url: job.url, before: null, after: null, strong: null, ok: [false, false, false], note: [] };
        const ways = [{ way: 'before' as const, at: 0, key: k.key, p: first, q: buildPrompt(job, rules, r.miss, past, true) }, { way: 'after' as const, at: 1, key: k.key, p: first, q: buildPrompt(job, rules, r.miss, past) },
          ...(strong ? [{ way: 'strong' as const, at: 2, key: strong.key, p: this.strongOf(strong)!, q: buildPrompt(job, rules, r.miss, past) }] : [])];
        t.rows.push(row);
        for (const w of ways) { const cost = maxCost(w.p, w.q); cap = cap || reserve(l, caps, cost, 0, false); if (!cap) calls.push({ ...w, row, cost, job: job!, miss: r.miss }); }
      });
      this.env.set('ledger', l); // persisted before any call
    });
    const out = this.ask(calls);
    let back = 0;
    calls.forEach((c, i) => {
      const res = out[i] || { status: 0, body: '' }; let actual = res.status >= 400 && res.status < 500 ? 0 : c.cost;
      if (res.status === 200) try {
        const u = res.u!; if (isFinite(u.cost)) actual = u.cost;
        const f = applyFindings(parseScore(u.text), rules, c.job, c.miss, past.length > 0);
        c.row[c.way] = f.out ? 0 : f.score; c.row.ok[c.at] = !f.out && !!tierOf(f.score, c.miss, rules);
        c.row.note![c.at] = (f.out ? `excluded: ${clip(f.out, 60)}` : '') + (/ thinking$/.test(u.model || '') ? ' (second try, with less thinking)' : '');
      } catch { const e = res.u?.end || ''; c.row.note![c.at] = /length|max/i.test(e) ? 'no answer: it ran out of room' : `no answer: unreadable reply${e ? ` (${clip(e, 30)})` : ''}`; }
      else c.row.note![c.at] = res.status ? `no answer: error ${res.status}` : 'no answer: it took too long';
      t.usd += actual; back += actual - c.cost;
    });
    this.env.mutex(() => { const l = this.ledger(); l.usd = Math.max(0, l.usd + back); l.monthUsd = Math.max(0, l.monthUsd + back); this.env.set('ledger', l); });
    if (!t.refs.length || t.rows.length >= MAX_TEST || cap) { t.done = true; t.refs = []; t.text = testText(t, cap); this.testTable(t, first.model, strong ? this.strongOf(strong)!.model : ''); }
    this.env.set('scoreTest', t);
    return t;
  }
  private testTable(t: ScoreTest, first: string, strong: string) {
    const n = (x: number | null, note = '') => (x === null ? note || 'no answer' : /^excluded/.test(note) ? note : x + note), y = (x: boolean, v: number | null) => (v === null ? '' : x ? 'yes' : 'no');
    this.env.testTab?.([[`Scoring test, ${this.clock(t.at)}`], [t.text || ''], [`Cost $${t.usd.toFixed(3)}. Your results were not changed.`], [],
      ['Job', `${first}, old questions`, `${first}, new questions`, strong || 'No strong model', 'Match, old', 'Match, new', 'Match, strong', 'Link'],
      ...t.rows.map((r) => [r.job, n(r.before, r.note?.[0]), n(r.after, r.note?.[1]), strong ? n(r.strong, r.note?.[2]) : '', y(r.ok[0], r.before), y(r.ok[1], r.after), strong ? y(r.ok[2], r.strong) : '', r.url])]);
  }
  /** Starts a full run now, continues one in progress, or retries one whose scoring paused. */
  runNow(): string {
    if (this.stopped()) throw new Error('The kit is stopped. Turn on daily runs first.');
    if (!this.rules().v) throw new Error('Fill in your job titles first');
    if (!this.keys().length) throw new Error('Add your AI key first');
    const day = this.today().day, run = this.env.get<Run>('run');
    const paused = !!run && run.day === day && run.phase === 'done' && !!run.modelError && run.stats.queued > 0;
    const out = this.leased(() => this.advance(active(run, day) ? undefined : paused ? 'retry' : 'manual'));
    if (out === 'busy') throw new Error('A run is in progress. Watch its progress under Status.');
    this.checkIn();
    return out;
  }
  /** Requeues recent jobs that were never shown, or shown only in shadow mode, and runs again within caps. */
  rescore(): string {
    if (this.stopped()) throw new Error('The kit is stopped. Turn on daily runs first.');
    const out = this.leased(() => {
      const cur = this.env.get<Run>('run'), now = this.env.now();
      if (cur && cur.day === this.today().day && cur.phase !== 'done') { if (!cur.rescore) return 'busy'; this.unask(); return this.advance(); }
      const run = this.newRun(), rules = this.rules().rules, dec = this.decisions(), shadow = this.settings().shadow !== false;
      const known = rules.boards.concat(this.dir), jobs = this.env.loadJobs();
      const pick = jobs.filter((r) => r.state !== 'queued' && !dec[r.ref] && r.reason !== 'closed' && r.reason !== 'duplicate' && r.reason !== 'applied' && now - r.seen < 7 * DAY && (!r.shown || (r.shadowShown ?? shadow)));
      if (!pick.length) throw new Error('No recent jobs to rescore');
      const kept: Rec[] = [];
      for (const r of pick.slice().sort((a, b) => Number(b.job.verified) - Number(a.job.verified))) {
        const twin = kept.find((k) => sameJob(k.job, r.job));
        if (twin) {
          twin.job.aliases = (twin.job.aliases || []).concat(keysOf(r.job)).slice(-8);
          Object.assign(r, { state: 'rejected', reason: 'duplicate', score: undefined, tier: null, shown: undefined, dirty: true });
          continue;
        }
        kept.push(r);
        for (const k of ['score', 'factors', 'chance', 'tier', 'reason', 'gaps', 'about', 'miss', 'shown', 'shadowShown', 'parked', 'tries', 'ver', 'points', 'pre', 'doneAt', 'fetches', 'recheck', 'first', 'checked'] as const) delete r[k];
        this.requeue(r, run, rules, known, now);
      }
      run.rescore = true;
      this.dropTracked(run, this.settings(), kept);
      this.env.saveJobs(pick); this.env.set('run', run);
      this.unask();
      return this.advance();
    });
    if (out === 'busy') throw new Error('A run is in progress. Try again in a few minutes.');
    return out;
  }

  private unask() {
    try { const t = this.env.settingsTab?.(); if (t && wantsRescore(t.read())) clearRescore(t); } catch { /* best effort */ }
  }

  testEmail() {
    const b = this.env.get<Briefing>('preview');
    if (!b) throw new Error('Run a preview first');
    this.env.send(renderMail('Job kit: test briefing', [`Next: if this looks right, turn on daily runs. Runs start at ${this.settings().hour}:00 ${this.settings().timeZone}.`], b));
  }

  // ---- sync endpoint ----
  sync(req: any): unknown {
    switch (req?.action) {
      case 'status': {
        const run = this.env.get<Run>('run'), l = this.ledger(), s = this.settings();
        const seen = this.env.get<number>('checkIn');
        return { live: !!this.env.get('live'), stopped: this.stopped(), lastCheckInMinutesAgo: seen ? Math.round((this.env.now() - seen) / MIN) : null, shadow: s.shadow !== false, trackApplications: this.tracking(), hasKey: this.keys().length > 0, rulesVersion: this.rules().v, settingsError: this.env.get<TabState>('tabState')?.error || undefined,
          lastRun: run ? { day: run.day, phase: run.phase, hoursAgo: Math.round((this.env.now() - run.started) / 36e5) } : null,
          spend: { today: +l.usd.toFixed(3), month: +l.monthUsd.toFixed(2), calls: l.calls, paused: l.tripped || undefined }, caps: this.caps(), next: this.nextRun(), problem: this.problem(run) || undefined };
      }
      case 'briefing': {
        const b = this.env.get<Briefing>('briefing');
        if (!b) return { briefing: null };
        const dec = this.decisions(), keep = (i: Item) => !dec[i.ref];
        this.pickedUp(b);
        return { ...b, ageHours: Math.round((this.env.now() - b.at) / 36e5), picked: b.picked.filter(keep), review: (b.review || []).filter(keep), moreCount: b.more.length, more: req.more === true ? b.more.filter(keep) : undefined };
      }
      case 'applied': case 'skip': case 'later': return this.decide(req);
      case 'review': {
        const kind = req.answer;
        if (['interested', 'not_for_me', 'description', 'applied', 'later'].indexOf(kind) < 0) throw new Error('answer is interested, applied, not_for_me, later or description');
        const out = this.leased(() => {
          const r = this.env.loadJobs().find((j) => j.ref === String(req.ref || ''));
          if (!r) throw new Error('Unknown job ' + clean(req.ref, 20));
          const result = this.answer(r, kind, kind === 'description' ? String(req.text || '') : clean(req.text, 300));
          if (r.dirty) { delete r.dirty; this.env.saveJobs([r]); }
          try { const t = this.env.reviewTab?.(), i = t ? t.read().findIndex((c) => c[0] === r.ref) : -1; if (i > 0) t!.result(i, result); } catch { /* the tab catches up in the next run */ }
          return { ref: r.ref, result };
        });
        if (out === 'busy') throw new Error('A run is in progress. Try again in a few minutes.');
        return out;
      }
      case 'get_rules': this.syncSettings(); return this.rules();
      case 'set_rules': case 'revert_rules': {
        if (req.confirmed !== true) throw new Error('Rule changes need user confirmation');
        this.syncSettings();
        if (req.action === 'set_rules' && req.version !== this.rules().v) throw new Error('Rules changed; fetch them again');
        const r = req.action === 'set_rules' ? this.setRules(req.patch) : this.revertRules();
        return { version: r.v, appliesFrom: 'next run' };
      }
      default: throw new Error('Unknown action');
    }
  }

  private pickedUp(b: Briefing) {
    const send = this.env.mutex(() => {
      const run = this.env.get<Run>('run');
      if (!run || run.day !== b.day || run.phase !== 'done' || run.notified) return false;
      run.notified = true; this.env.set('run', run); return true;
    });
    const s = this.settings();
    if (send && s.notify === 'email') this.env.send(renderMail(`Job kit: ${b.picked.length} new role(s)`, [`${b.picked.length} new role(s) are waiting in your agent workspace.`, s.workspaceUrl].filter(Boolean)));
  }

  private decide(req: any) {
    const ref = String(req.ref || ''), reason = clean(req.reason, 300);
    if (req.action === 'skip' && !reason) throw new Error('A skip needs a reason');
    const days = req.action === 'later' ? Math.min(30, Math.max(1, Math.floor(Number(req.days) || 2))) : 0;
    const r = this.env.loadJobs().find((j) => j.ref === ref);
    if (!r) throw new Error('Unknown job ' + clean(ref, 20));
    if (req.action !== 'later') this.signal(r, req.action === 'applied', req.action === 'skip' ? reason : '');
    return this.env.mutex(() => {
      const d = this.decisions(), now = this.env.now();
      if (d[ref]?.action === req.action && req.action !== 'later') return { ref, action: req.action, tracker: 'unchanged' };
      const s = this.settings();
      let tracker = s.shadow !== false ? 'shadow (not written)' : 'none';
      if (req.action !== 'later' && s.shadow === false && s.tracker) {
        tracker = this.write((t) => t.decide(r.job, req.action === 'applied' ? 'Applied' : 'Skipped', this.today().day, reason ? (req.action === 'skip' ? 'Skipped: ' : '') + reason : '', inTracker));
      } else if (req.action === 'later') tracker = 'unchanged';
      d[ref] = { action: req.action, at: now, until: days ? now + days * DAY - 3 * 36e5 : undefined, reason: reason || undefined };
      this.env.set('decisions', d);
      return { ref, action: req.action, tracker, returnsInDays: days || undefined };
    });
  }
}
