import { appliedQuery, asJob, parseApplied, plan, rowTitle, sameApplied, type Applied, type Row } from './applied';
import { DEFAULT_RULES, DEFAULT_SETTINGS, DIRECTORY, parseRules, parseSettings, type Board, type Job, type Rules, type Settings } from './config';
import { clearRescore, showRun, syncTab, trackSwitch, wantsRescore, type SettingsTab, type TabState } from './sheetcfg';
import { BUILTIN, refresh, type Cache } from './defaults';
import { tune, evaluate, inTracker, keysOf, leadMatch, prerank, sameJob, select, tierOf, titleMatches, type Tier } from './match';
import { applyFindings, blurb, buildPrompt, CAPS_EARLY, CAPS_LATER, grokModel, maxCost, parseScore, PROMPT_VERSION, record, reserve, rollLedger, settle, type Caps, type Ledger, type Provider } from './model';
import { FIND_COST, nearMiss, parseLinks, readPosting } from './find';
import { renderBriefing, renderMail, type Mail } from './render';
import { applyDetail, boardKey, boardOf, detailUrl, feedUrl, guessBoards, gmailQuery, isAlert, parseFeed, parseLinkedIn, type Email, type Http } from './sources';
import { clean, clip, has, norm, payLabel, setRates, yearlyUsd } from './text';
import { Tracker, type Grid } from './tracker';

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
  finds?: number; findDay?: string; // web searches for its posting
  near?: string;     // what that search left us with when nothing matched
  fetches?: number;  // failed attempts to open its page
  pre?: number;      // rules version that filtered it out before scoring
}
/** The Manual review tab. Rows are 0-based and include the heading. */
export interface ReviewTab { read(): string[][]; add(rows: string[][]): void; result(row: number, text: string): void; remove(row: number): void; url(): string }
interface Decision { action: 'applied' | 'skip' | 'later' | 'interested'; at: number; until?: number; reason?: string }
interface RulesLog { v: number; at: number; rules: Rules }
export interface Briefing {
  day: string; at: number; shadow: boolean; preview?: boolean; picked: Item[]; more: Item[]; unscored: Item[]; rejected?: Item[]; review?: Item[]; reviewMore?: number; waiting?: number; reviewUrl?: string; dropped?: Item[]; droppedMore?: number; filtered?: Record<string, number>;
  stats: { sources: number; found: number; fresh: number; scored: number; queued: number; usd: number; alerts: number; searched?: number; located?: number };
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
  retry?: number; probe?: boolean; nextTry?: number;
  shown?: number; crash?: string;
  drops?: string[];    // refs dropped in this run
  base?: { scored: number; picked: number; usd: number }; // earlier runs on the same day
}
/** One row of the run log. */
export interface LogRow { id: number; day: string; kind: string; start: string; end: string; result: string; found: number; fresh: number; scored: number; shown: number; waiting: number; usd: number; problem: string }
export interface Report { state: 'Live' | 'Stopped' | 'Not live'; now: string; next: string; last: string; problem: string; running: boolean; log: LogRow[] }

const MIN = 60e3, DAY = 864e5;
const MAX_APPS = 25;
const BATCH = 8, SLICE = 4 * MIN, MAX_QUEUE = 400, MAX_LOOKUPS = 25, PREVIEW_LOOKUPS = 3;
/** Web searches for postings: a daily count, and at most half of each spending cap so scoring always has budget. */
const MAX_FINDS = 20, PREVIEW_FINDS = 3, FIND_BATCH = 4;
const withDefaults = (l: RulesLog): RulesLog => ({ ...l, rules: { ...DEFAULT_RULES, ...l.rules } });
const count = (run: Run, why = 'other') => { const f = (run.filtered = run.filtered || {}); f[why] = (f[why] || 0) + 1; };
const drop = (run: Run, r: Rec) => { const d = (run.drops = run.drops || []); if (d.indexOf(r.ref) < 0) d.push(r.ref); };
/** Results in the Manual review tab. Rows that start with CHECK or NOTED are looked at again. */
const CHECK = 'Please check: ', NOTED = 'Noted: ', WAITING = 'Waiting to be scored', MIN_TEXT = 300;
const MAX_REVIEW = 25, MAX_DROPPED = 25;
const age = (r: Rec, now: number) => now - (r.redo || r.seen);
const FIX: Record<string, string> = {
  auth: 'The model API rejected the key. Create a new key and save it on the settings page.',
  credit: 'The model API account is out of credit or hit its spending limit. Add credit or raise the limit in the provider console. You do not need a new key.',
  fatal: 'The model API refused the request. The pinned model may have changed; check for a kit update.',
  outage: 'The model API failed on three attempts in a row.',
};

const PAUSED: Record<string, string> = { auth: 'API key rejected', credit: 'out of API credit', fatal: 'model request refused', outage: 'model API not responding' };
/** Hourly same-day retries after a failure that can clear up. Other failures wait for the next run. */
const RETRIES: Record<string, number> = { credit: 16, auth: 16, outage: 3 };
const isDaily = (r: Run) => r.daily ?? !(r.rescore || r.manual);
const active = (r: Run | null, day: string) => !!r && r.day === day && r.phase !== 'done';

export const item = (r: Rec): Item => ({ ref: r.ref, tier: r.tier || undefined, score: r.score, chance: r.chance, title: r.job.title, company: r.job.company,
  location: r.job.location, url: r.job.url, pay: r.job.payText || undefined, unverified: r.job.verified ? undefined : true,
  reason: r.reason, points: r.points, gaps: r.gaps || undefined, about: r.about || undefined, miss: r.miss, change: r.change });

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
    if (!tab || !this.rules().v) return '';
    return this.env.mutex(() => {
      const st = this.env.get<TabState>('tabState');
      this.syncing = true;
      try {
        const t = tab(), next = syncTab(t, st, this.rules(), (p) => this.setRules(p), { settings: this.settings() }, (p) => {
          const s = parseSettings(p, this.settings()); this.env.set('settings', s); return s;
        });
        if (next !== st) this.env.set('tabState', next);
        const want = trackSwitch(t, this.tracking());
        if (want === null) return next.error || 'Track applications from email: use yes or no';
        if (want !== this.tracking()) this.setTracking(want);
        return next.error || '';
      } catch (e) { return 'Settings tab unavailable: ' + clean((e as Error).message, 150); }
      finally { this.syncing = false; }
    });
  }
  /** Records run state and the last scheduled check-in on the Settings tab. */
  checkIn(tick = false) {
    const tab = this.env.settingsTab;
    if (!tab || !this.rules().v) return;
    try {
      if (tick) this.env.set('checkIn', this.env.now());
      const at = this.env.get<number>('checkIn'), r = this.report();
      showRun(tab(), `${r.state}. Last check-in: ${at ? `${this.clock(at)} ${this.settings().timeZone}` : 'never'}. Next run: ${r.next}${r.problem ? ` Needs attention: ${r.problem}` : ''}`);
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
    if (this.stopped()) return 'none while the kit is stopped. Press Resume on the settings page.';
    if (!this.env.get('live')) return 'none until you press Go live on the settings page.';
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
      const again = run.nextTry && run.day === this.today().day && this.env.get('live') && !this.stopped();
      return `${FIX[run.modelError] || 'Scoring failed.'} ${run.stats.queued} job(s) are waiting to be scored.${again ? ` The kit tries again by itself at about ${this.clock(run.nextTry!).slice(11)}, then hourly.` : ''}`;
    }
    if (run.cap) return `Spending or volume cap reached (${run.cap}). ${run.stats.queued} job(s) wait for the next run.`;
    return run.errors.length ? run.errors.slice(0, 3).join('; ') : '';
  }
  report(): Report {
    const run = this.env.get<Run>('run'), state = this.stopped() ? 'Stopped' : this.env.get('live') ? 'Live' : 'Not live';
    const log = this.env.get<LogRow[]>('log') || [], l = log[0], running = active(run, this.today().day);
    const step = run && { alerts: 'reading LinkedIn alert emails', scan: `checking company boards (${run.cursor} of ${run.boards.length})`, lookup: 'finding full postings', score: `scoring jobs (${run.stats.scored} done)`, done: '' }[run.phase];
    return { state, running, next: this.nextRun(), problem: this.problem(run),
      now: running ? `Running: ${step}. Long runs continue at each 15-minute check.` : state === 'Live' ? 'Live and waiting for the next run.' : state === 'Stopped' ? 'Stopped.' : 'Not live yet.',
      last: l ? `${l.start}, ${l.kind}: ${l.result}. ${l.fresh} new, ${l.scored} scored, ${l.shown} shown, $${l.usd.toFixed(2)}.` : run ? `${this.clock(run.started)}: ${run.phase === 'done' ? 'finished' : 'started'}, ${run.stats.scored} scored.` : 'none yet.', log };
  }
  /** Adds or updates the log row for a run. */
  private log(run: Run) {
    const s = run.stats, done = run.phase === 'done', problem = this.problem(run);
    const result = run.crash ? (done ? 'Failed' : 'Error, will retry') : !done ? 'Running' : run.modelError ? `Scoring paused: ${PAUSED[run.modelError] || 'model error'}` : run.cap ? 'Stopped at cap' : run.errors.length ? 'Finished with problems' : 'Finished';
    const row: LogRow = { id: run.started, day: run.day, kind: run.rescore ? 'Rescore' : run.manual ? 'Run now' : 'Daily run', start: this.clock(run.started), end: done ? this.clock(run.doneAt || this.env.now()) : '', result,
      found: s.found, fresh: s.fresh, scored: s.scored, shown: run.shown || 0, waiting: s.queued, usd: s.usd, problem: clean(problem, 400) };
    const rest = (this.env.get<LogRow[]>('log') || []).filter((l) => l.id !== run.started);
    this.env.set('log', [row, ...rest].sort((a, b) => b.id - a.id).slice(0, 30));
  }
  /** Makes a paused run try again at the next check, for example after a new key is saved. */
  retrySoon() {
    this.env.mutex(() => { const run = this.env.get<Run>('run'); if (run && run.nextTry) { run.nextTry = this.env.now(); this.env.set('run', run); } });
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
    return this.env.get<Caps>('caps') || (first && this.env.now() - first > 14 * DAY ? CAPS_LATER : CAPS_EARLY);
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
    if (this.stopped() || !this.env.get('live')) return 'off';
    this.checkIn(true);
    try { return this.step(); } finally { this.checkIn(); }
  }
  private step(): string {
    const run = this.env.get<Run>('run'), { day, hour } = this.today();
    if (active(run, day)) return this.guarded(day);
    const asked = this.sheetRescore();
    if (asked) return asked;
    const pasted = this.leased(() => this.answers());
    if (pasted === true && run && run.day === day && !run.modelError && !run.cap) return this.guarded(day, 'answer');
    // A rescore or manual run earlier in the day must not use up the scheduled run.
    if (hour >= this.settings().hour && !(run && run.day === day && isDaily(run))) return this.guarded(day, 'daily');
    if (!run || run.day !== day) return 'idle';
    if (run.nextTry && this.env.now() >= run.nextTry) return this.guarded(day, 'retry');
    return this.watchdog(run);
  }
  private guarded(day: string, how?: 'daily' | 'retry' | 'answer') {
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
      this.answers();
      run = this.newRun();
      if (how === 'manual') run.manual = true;
      // A manual run counts as the scheduled one only once the scheduled hour has come.
      if (how !== 'manual' || this.today().hour >= s.hour) run.daily = true;
      this.env.set('run', run);
    } else if (how === 'retry') {
      const l = this.ledger(); l.tripped = ''; l.fails = 0; this.env.set('ledger', l);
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
    try { return this.tracker(s, true)?.jobs() || []; } catch (e) {
      const m = 'Tracker unreadable: ' + clean((e as Error).message, 150);
      if (run.errors.indexOf(m) < 0) run.errors.push(m);
      return [];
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
    const p = this.env.provider, key = this.env.get<string>('apiKey'), caps = this.caps(), now = this.env.now(), dec = this.decisions();
    if (!p.find || !key) return true;
    // Jobs never searched go first, oldest first. Jobs still waiting for a manual answer get one more try on a later day.
    const leads = jobs.filter((r) => !r.job.verified && !r.job.description && r.findDay !== run.day && r.parked !== run.day && (r.state === 'queued' || (r.state === 'review' && !run.preview && !dec[r.ref] && (r.finds || 0) < 2)))
      .sort((a, b) => (a.finds || 0) - (b.finds || 0) || Number(b.seen < run.started) - Number(a.seen < run.started) || b.rank - a.rank);
    while (leads.length) {
      if (!timeLeft()) return false;
      const l = this.ledger(), batch: Rec[] = [];
      if (l.tripped) return true;
      const max = run.preview ? PREVIEW_FINDS - (run.stats.searched || 0) : MAX_FINDS - (l.finds || 0);
      for (const r of leads.slice(0, Math.min(run.probe ? 1 : FIND_BATCH, max))) {
        if ((l.findUsd || 0) + FIND_COST > caps.usdPerDay / 2 || (l.monthFindUsd || 0) + FIND_COST > caps.usdPerMonth / 2 || reserve(l, caps, FIND_COST, run.calls, false)) break;
        run.calls++; l.finds = (l.finds || 0) + 1; l.findUsd = (l.findUsd || 0) + FIND_COST; l.monthFindUsd = (l.monthFindUsd || 0) + FIND_COST; batch.push(r);
      }
      if (!batch.length) return true;
      leads.splice(0, batch.length);
      this.env.set('ledger', l); // persisted before any call
      const got: { r: Rec; url: string }[] = []; let ok = 0, trip = '';
      const results = this.env.http(batch.map((r) => p.find!(key, r.job)));
      batch.forEach((r, i) => {
        const res = results[i] || { status: 0, body: '' };
        let actual = FIND_COST, urls: string[] = [];
        const kind = res.status === 200 ? '' : p.classify(res);
        if (kind === 'auth' || kind === 'credit') trip = kind;
        else { r.finds = (r.finds || 0) + 1; r.findDay = run.day; r.near = ' The web search failed.'; run.stats.searched = (run.stats.searched || 0) + 1; }
        if (res.status === 200) {
          ok++;
          try { const u = p.parse(res.body); if (isFinite(u.cost)) actual = u.cost; urls = parseLinks(u.text); } catch { /* no usable links */ }
          r.near = nearMiss(urls);
        } else if (res.status >= 400 && res.status < 500) actual = 0;
        r.dirty = true;
        settle(l, FIND_COST, actual); l.findUsd = Math.max(0, l.findUsd! + actual - FIND_COST); l.monthFindUsd = Math.max(0, l.monthFindUsd! + actual - FIND_COST);
        run.stats.usd += actual;
        for (const url of urls) got.push({ r, url });
      });
      if (ok) run.probe = false;
      if (trip) record(l, false, trip);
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
    return true;
  }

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
    Object.assign(r, { state: 'review', reason: `No full posting found, so not scored.${why}`, doneAt: this.env.now(), shown: undefined, score: undefined, tier: null, dirty: true });
  }
  /** Queued jobs that still have no posting go to the user, once the kit has really looked. */
  private toReview(run: Run, jobs: Rec[]) {
    const now = this.env.now();
    for (const r of jobs) {
      if (r.state !== 'queued' || r.job.description || r.job.detailUrl) continue;
      if (r.job.verified ? age(r, now) > 3 * DAY : r.finds) this.review(r, r.job.verified ? ' Its page could not be read.' : r.near || '');
      else if (!r.job.verified && (run.preview || age(r, now) > 2 * DAY)) this.review(r, ' The kit could not search the web for it yet, and will when it can.');
    }
  }
  /** Applies what the user entered in the Manual review tab. True when a pasted description waits for scoring. */
  private answers(): boolean {
    let t: ReviewTab, rows: string[][];
    try { if (!this.env.reviewTab) return false; t = this.env.reviewTab(); rows = t.read(); } catch { return false; }
    const s = this.settings(), live = s.shadow === false && !!s.tracker;
    const todo = rows.map((c, i) => ({ i, ref: c[0], answer: clean(c[6], 40), why: clean(c[7], 300), text: String(c[8] || '').trim(), was: String(c[9] || '') }))
      .filter((x) => x.i && x.ref && (x.answer || x.text) && (!x.was || x.was.indexOf(CHECK) === 0 || (live && x.was.indexOf(NOTED) === 0)));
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
        else if (x.answer) out = CHECK + 'pick Interested or Not for me';
        else if (split) out = CHECK + 'the pasted text is too short, or was spread over several rows. Clear it, double-click one cell, then paste';
        else { out = this.answer(r, 'description', x.text); score = score || out === WAITING; }
      } catch (e) { out = CHECK + clean((e as Error).message, 150); }
      this.env.saveJobs(jobs.filter((j) => j.dirty).map((j) => { delete j.dirty; return j; }));
      if (out !== x.was) t.result(x.i, out);
    }
    return score;
  }
  private answer(r: Rec, kind: 'interested' | 'not_for_me' | 'description', text: string): string {
    if (kind === 'not_for_me') {
      const { tracker } = this.decide({ action: 'skip', ref: r.ref, reason: text || 'Not for me' });
      if (r.state === 'review' || r.state === 'queued') Object.assign(r, { state: 'rejected', reason: 'You said no' + (text ? ': ' + text : ''), dirty: true });
      return 'Closed' + (tracker === 'added' || tracker === 'updated' ? ', and marked Skipped in your tracker' : '');
    }
    if (kind === 'interested') return this.env.mutex(() => {
      const s = this.settings(), d = this.decisions();
      d[r.ref] = { action: 'interested', at: this.env.now(), reason: text || undefined };
      this.env.set('decisions', d);
      if (!s.tracker || s.shadow !== false) return NOTED + 'it goes to your tracker once tracker writes are on (shadow mode off)';
      const n = this.tracker(s)!.add([{ job: r.job, fit: r.tier || '', status: 'Shortlisted', notes: 'You marked it Interested in manual review.', note: text }], inTracker);
      return n ? 'Added to your tracker as Shortlisted' : 'Already in your tracker';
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
  /** Adds new jobs to the Manual review tab, fills in results, and clears rows settled a week ago. */
  private syncReview(jobs: Rec[]) {
    if (!this.env.reviewTab) return;
    const need = jobs.filter((r) => r.state === 'review'), t = this.env.reviewTab(), rows = t.read(), dec = this.decisions(), now = this.env.now(), old: number[] = [];
    rows.forEach((c, i) => {
      const r = i ? jobs.find((j) => j.ref === c[0]) : undefined, was = String(c[9] || '');
      if (!r) return;
      if (was === WAITING || (!was && !c[6] && !c[8])) {
        if (r.state === 'scored') t.result(i, r.tier ? `Scored ${r.score}: ${r.tier}` : clip(`Dropped: ${r.reason || 'below your bar'}`, 400));
        else if (r.state === 'rejected') t.result(i, clip(`Dropped: ${r.reason}`, 400));
      } else if (was && was.indexOf(CHECK) && was.indexOf(NOTED) && now - (dec[r.ref]?.at || r.doneAt || r.seen) > 7 * DAY) old.push(i);
    });
    const add = need.filter((r) => !dec[r.ref] && !rows.some((c) => c[0] === r.ref));
    if (add.length) t.add(add.map((r) => [r.ref, r.job.title, r.job.company, r.job.location, r.job.url, r.reason || '', '', '', '', '']));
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
    const chosen = this.settings().model, p = chosen && chosen !== this.env.provider.model ? grokModel(chosen, this.settings().reasoningEffort) : this.env.provider, caps = this.caps(), key = this.env.get<string>('apiKey');
    const limit = run.preview ? 5 : Infinity;
    // Jobs left from earlier runs go first.
    const queue = () => jobs.filter((r) => r.state === 'queued' && (r.job.description || r.job.detailUrl) && r.parked !== run.day).sort((a, b) => Number(b.seen < run.started) - Number(a.seen < run.started) || b.rank - a.rank);
    if (!key && jobs.some((r) => r.state === 'queued')) { run.modelError = 'auth'; run.phase = 'done'; return; }
    while (timeLeft()) {
      const l = this.ledger();
      if (run.stats.scored >= limit) break;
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
      const calls: { r: Rec; q: ReturnType<typeof buildPrompt>; cost: number }[] = [];
      for (const r of batch) {
        const q = buildPrompt(r.job, rules, r.miss), cost = maxCost(p, q);
        const cap = reserve(l, caps, cost, run.calls, !r.tries);
        if (cap) { run.cap = cap; break; }
        run.calls++; calls.push({ r, q, cost });
      }
      if (!calls.length) { if (run.cap) break; continue; }
      this.env.set('ledger', l); // persisted before any call
      const results = this.env.http(calls.map((c) => p.request(key!, c.q.system, c.q.user)));
      let okCount = 0, retry = false, trip = '';
      calls.forEach((c, i) => {
        const res = results[i] || { status: 0, body: '' }, r = c.r;
        r.dirty = true;
        let actual = c.cost;
        if (res.status === 200) {
          try {
            const u = p.parse(res.body);
            if (isFinite(u.cost)) actual = u.cost;
            const sc = parseScore(u.text);
            const full = !!r.job.description;
            const { out, points, score, gaps, reason, factors, chance } = applyFindings(sc, rules, r.job, r.miss);
            Object.assign(r, { state: 'scored', score, reason, gaps, factors, chance, points, doneAt: this.env.now(),
              about: full ? blurb(sc.about, r.job.company) : '', tier: out ? null : tierOf(score, r.miss, rules), tries: 0, ver: `${PROMPT_VERSION}/r${run.v}/${p.model}` });
            if (!r.tier) drop(run, r);
            if (!r.pasted) r.job.description = undefined;
            run.stats.scored++; okCount++;
          } catch { r.tries = (r.tries || 0) + 1; retry = true; }
        } else {
          const kind = p.classify(res);
          if (res.status >= 400 && res.status < 500) actual = 0;
          if (kind === 'retry') { r.tries = (r.tries || 0) + 1; retry = true; } else trip = kind;
        }
        if (r.state === 'queued' && (r.tries || 0) > 2) { r.tries = 0; r.parked = run.day; } // 1 try + 2 retries
        settle(l, c.cost, actual); run.stats.usd += actual;
      });
      if (okCount) run.probe = false;
      record(l, okCount > 0, trip); // one strike per parallel batch
      this.env.set('ledger', l); save();
      if (l.tripped) { run.modelError = l.tripped; break; }
      if (run.cap) break;
      if (retry && !okCount) this.env.sleep(2000 * l.fails);
    }
    if (run.cap || run.modelError || !queue().length || run.stats.scored >= limit) run.phase = 'done';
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
    const { picked, more } = select(open, rules, (r) => r.job.company);
    const queued = jobs.filter((r) => r.state === 'queued').sort((a, b) => b.rank - a.rank);
    run.stats.queued = queued.length;
    run.stats.usd = Math.round(run.stats.usd * 10000) / 10000;
    return { day: run.day, at: now, shadow: s.shadow !== false, preview: run.preview || undefined, picked: picked.map(item), more: more.slice(0, 30).map(item),
      review: look.slice(0, MAX_REVIEW).map(item), reviewMore: Math.max(0, look.length - MAX_REVIEW), waiting: run.preview ? undefined : jobs.filter((r) => r.state === 'review' && r.shown && !dec[r.ref]).length,
      ...(run.preview ? {} : { dropped: lost.slice(0, MAX_DROPPED).map(item), droppedMore: Math.max(0, lost.length - MAX_DROPPED) }),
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
      this.env.mutex(() => this.tracker(this.settings())?.add(picked.map((r) => ({ job: r.job, fit: r.tier!, status: 'Shortlisted',
        notes: [r.reason, r.gaps && 'Gaps: ' + r.gaps, r.miss && 'Miss: ' + r.miss].filter(Boolean).map((x) => (/[.!?…]$/.test(x!) ? x : x + '.')).join(' ') })), inTracker));
    } catch (e) { b.errors.push('Tracker write failed: ' + clean((e as Error).message, 150)); }
    const shadow = this.settings().shadow !== false;
    try { this.syncReview(jobs); if (b.review?.length || b.waiting) b.reviewUrl = this.env.reviewTab?.().url(); } catch (e) { b.errors.push('Manual review tab: ' + clean((e as Error).message, 150)); }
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

  /** Scores up to 5 jobs without marking anything seen or touching the tracker. */
  preview(): Briefing {
    if (this.stopped()) throw new Error('The kit is stopped. Press Resume first.');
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
  /** Starts a full run now, continues one in progress, or retries one whose scoring paused. */
  runNow(): string {
    if (this.stopped()) throw new Error('The kit is stopped. Press Resume first.');
    if (!this.rules().v) throw new Error('Save your preferences first');
    if (!this.env.get('apiKey')) throw new Error('Save an API key first');
    const day = this.today().day, run = this.env.get<Run>('run');
    const paused = !!run && run.day === day && run.phase === 'done' && !!run.modelError && run.stats.queued > 0;
    const out = this.leased(() => this.advance(active(run, day) ? undefined : paused ? 'retry' : 'manual'));
    if (out === 'busy') throw new Error('A run is in progress. Watch its progress under Status.');
    this.checkIn();
    return out;
  }
  /** Requeues recent jobs that were never shown, or shown only in shadow mode, and runs again within caps. */
  rescore(): string {
    if (this.stopped()) throw new Error('The kit is stopped. Press Resume first.');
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
        for (const k of ['score', 'factors', 'chance', 'tier', 'reason', 'gaps', 'about', 'miss', 'shown', 'shadowShown', 'parked', 'tries', 'ver', 'points', 'pre', 'doneAt', 'fetches'] as const) delete r[k];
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
    this.env.send(renderMail('Job kit: test briefing', [`Next: if this looks right, press Go live. Runs start at ${this.settings().hour}:00 ${this.settings().timeZone}.`], b));
  }

  // ---- sync endpoint ----
  sync(req: any): unknown {
    switch (req?.action) {
      case 'status': {
        const run = this.env.get<Run>('run'), l = this.ledger(), s = this.settings();
        const seen = this.env.get<number>('checkIn');
        return { live: !!this.env.get('live'), stopped: this.stopped(), lastCheckInMinutesAgo: seen ? Math.round((this.env.now() - seen) / MIN) : null, shadow: s.shadow !== false, trackApplications: this.tracking(), hasKey: !!this.env.get('apiKey'), rulesVersion: this.rules().v, settingsError: this.env.get<TabState>('tabState')?.error || undefined,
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
        if (['interested', 'not_for_me', 'description'].indexOf(kind) < 0) throw new Error('answer is interested, not_for_me or description');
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
    return this.env.mutex(() => {
      const d = this.decisions(), now = this.env.now();
      if (d[ref]?.action === req.action && req.action !== 'later') return { ref, action: req.action, tracker: 'unchanged' };
      const s = this.settings();
      let tracker = s.shadow !== false ? 'shadow (not written)' : 'none';
      if (req.action !== 'later' && s.shadow === false && s.tracker) {
        tracker = this.tracker(s)!.decide(r.job, req.action === 'applied' ? 'Applied' : 'Skipped', this.today().day, reason ? (req.action === 'skip' ? 'Skipped: ' : '') + reason : '', inTracker);
      } else if (req.action === 'later') tracker = 'unchanged';
      d[ref] = { action: req.action, at: now, until: days ? now + days * DAY - 3 * 36e5 : undefined, reason: reason || undefined };
      this.env.set('decisions', d);
      return { ref, action: req.action, tracker, returnsInDays: days || undefined };
    });
  }
}
