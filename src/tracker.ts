import type { Job, TrackerMap } from './config';
import { clean, clip, escCell, norm, safeUrl } from './text';

export const COLUMNS: Record<string, string> = {
  company: 'Company', role: 'Role', location: 'Location', link: 'Posting link', source: 'Source', pay: 'Pay range seen',
  fit: 'Fit', fitNotes: 'Fit notes', status: 'Status', applied: 'Date applied', cv: 'CV version used', followUp: 'Follow-up date', notes: 'Notes',
};
export const STATUSES = ['Shortlisted', 'Applied', 'Interviewing', 'Offer', 'Rejected', 'Skipped', 'Closed'];
const GUESS: Record<string, string[]> = {
  company: ['company', 'employer', 'organization', 'organisation'], role: ['role', 'title', 'job title', 'position', 'job'],
  location: ['location', 'city'], link: ['posting link', 'link', 'url', 'job link', 'job url', 'posting'], source: ['source'],
  pay: ['pay range seen', 'salary', 'pay', 'compensation'], fit: ['fit', 'tier', 'match'], fitNotes: ['fit notes', 'why'],
  status: ['status', 'stage'], applied: ['date applied', 'applied', 'applied on', 'application date'], notes: ['notes', 'comments'],
};

/** Words people use for the same status. */
const SAME: Record<string, string[]> = {
  Shortlisted: ['shortlisted', 'shortlist', 'to apply', 'saved', 'wishlist', 'interested', 'todo', 'to do', 'not applied', 'not applied yet', 'planned', 'bookmarked', 'open', 'new'],
  Applied: ['applied', 'sent', 'submitted', 'application sent', 'application submitted'], Interviewing: ['interviewing', 'interview', 'interviews', 'in process', 'in progress', 'screening'],
  Offer: ['offer', 'offered', 'offer received'], Rejected: ['rejected', 'declined', 'turned down', 'unsuccessful'], Skipped: ['skipped', 'skip', 'not interested', 'pass', 'passed', 'withdrawn', 'dropped'], Closed: ['closed', 'expired', 'no longer open'],
};
const NEED = ['company', 'role', 'status'], TOP = 15;
const columnFor = (headers: string[], k: string) => headers.find((x) => norm(x) === norm(COLUMNS[k])) || headers.find((x) => (GUESS[k] || []).indexOf(norm(x)) >= 0);
/** The row that holds the headings. A tracker may start with a title or notes. */
export function headerRow(rows: string[][]): number {
  let best = 0, top = -1;
  rows.slice(0, TOP).forEach((r, i) => { const n = Object.keys(COLUMNS).filter((k) => columnFor(r, k)).length + NEED.filter((k) => columnFor(r, k)).length * 10; if (n > top) { top = n; best = i; } });
  return best;
}
/** Matches the kit's columns and statuses to the user's own names. `values` are the statuses in use. */
export function guessMap(sheetId: string, tab: string, headers: string[], given: Partial<TrackerMap> = {}, values: string[] = []): TrackerMap {
  const columns: Record<string, string> = {};
  for (const k in COLUMNS) {
    const g = given.columns?.[k];
    if (g) { if (headers.indexOf(g) < 0) throw new Error(`No column "${g}" in tracker`); columns[k] = g; continue; }
    const h = columnFor(headers, k);
    if (h) columns[k] = h;
  }
  for (const k of NEED) if (!columns[k]) throw new Error(`no column for ${NAMES[k]} found. Add one to your tracker, or name yours under Matched columns. Its columns: ${clip(headers.filter(Boolean).join(', '), 200)}`);
  const statuses: Record<string, string> = {};
  for (const s of STATUSES) statuses[s] = clean(given.statuses?.[s] || values.find((v) => norm(v) === norm(s)) || values.find((v) => SAME[s].indexOf(norm(v)) >= 0) || s, 60);
  return { sheetId, tab, columns, statuses };
}
const NAMES: Record<string, string> = { ...COLUMNS, role: 'Job title' };
const pairs = (o: Record<string, string>) => Object.keys(o).map((k) => `${k} = ${o[k]}`).join('; ');
/** "Company = Employer; Job title = Position", for the Settings tab. */
export const showColumns = (m: TrackerMap) => pairs(Object.keys(COLUMNS).reduce((o: Record<string, string>, k) => { if (m.columns[k]) o[NAMES[k]] = m.columns[k]; return o; }, {}));
export const showStatuses = (m: TrackerMap) => pairs(STATUSES.reduce((o: Record<string, string>, k) => { if (norm(m.statuses[k] || k) !== norm(k)) o[k] = m.statuses[k]; return o; }, {}));
function readPairs(text: string, find: (n: string) => string | undefined, all: string[]) {
  const out: Record<string, string> = {};
  for (const x of text.split(/[;\n]/.test(text) ? /[;\n]/ : ',').map((t) => t.trim()).filter(Boolean)) {
    const i = x.indexOf('='), k = i > 0 ? find(norm(x.slice(0, i))) : undefined;
    if (!k || !x.slice(i + 1).trim()) throw new Error(`"${clean(x, 60)}" should look like "${all[0]} = the name in your tracker". The kit knows: ${all.join(', ')}`);
    out[k] = x.slice(i + 1).trim();
  }
  return out;
}
export const readColumns = (t: string) => readPairs(t, (n) => Object.keys(COLUMNS).find((k) => norm(NAMES[k]) === n || norm(COLUMNS[k]) === n), Object.keys(COLUMNS).map((k) => NAMES[k]));
export const readStatuses = (t: string) => readPairs(t, (n) => STATUSES.find((k) => norm(k) === n), STATUSES);

/** Lays rows of another tracker out under the kit's columns. Every column comes along: ones the kit has no name for keep their own, on the right. */
export function copyRows(head: string[], rows: string[][], m: TrackerMap, kitHead: string[]): { head: string[]; rows: string[][]; from: number[] } {
  const out = kitHead.slice(), to: number[] = [];
  head.forEach((h, c) => {
    const k = Object.keys(m.columns).find((x) => m.columns[x] === h && head.indexOf(h) === c);
    let name = k ? COLUMNS[k] : String(h || '').trim() || `Column ${c + 1}`;
    if (!k) while (out.indexOf(name) >= 0) name += ' (old)';
    let i = k ? out.indexOf(name) : -1;
    if (i < 0) { out.push(name); i = out.length - 1; }
    to[c] = i;
  });
  const sc = head.indexOf(m.columns.status), back = (v: string) => STATUSES.find((s) => norm(m.statuses[s] || s) === norm(v)) || v;
  const full = rows.filter((r) => r.some((v) => String(v).trim()));
  const from: number[] = [];
  to.forEach((i, c) => { from[i] = c; });
  return { head: out, from, rows: full.map((r) => { const o = out.map(() => ''); r.forEach((v, c) => { if (to[c] !== undefined) o[to[c]] = c === sc ? back(String(v)) : String(v); }); return o; }) };
}

/** Minimal grid over one sheet tab. Rows and columns are 0-based. */
export interface Grid { read(): string[][]; append(row: string[]): void; set(row: number, col: number, value: string): void }

export class Tracker {
  constructor(private g: Grid, private m: TrackerMap, private readOnly: boolean) {}
  private idx(h: string[], k: string) { return this.m.columns[k] ? h.indexOf(this.m.columns[k]) : -1; }
  /** Rows from the heading down. The heading row is found again each time, because people add rows above it. */
  private load() {
    const all = this.g.read(), has = (r: string[]) => NEED.filter((k) => this.idx(r, k) >= 0).length;
    let at = 0;
    all.slice(0, TOP).forEach((r, i) => { if (has(r) > has(all[at])) at = i; });
    const rows = all.slice(at), h = rows[0] || [];
    for (const k of NEED) if (this.idx(h, k) < 0) throw new Error(`Tracker column "${this.m.columns[k]}" is missing`);
    return { rows, h, at };
  }
  private ident(h: string[], r: string[], i: number) {
    const v = (k: string) => { const c = this.idx(h, k); return c < 0 ? '' : String(r[c] || ''); };
    return { id: 'tracker:' + i, company: v('company'), title: v('role'), location: v('location'), url: safeUrl(v('link')) };
  }
  jobs() { const { rows, h } = this.load(); return rows.slice(1).map((r, i) => this.ident(h, r, i)).filter((j) => j.company || j.url); }

  /** Rows with their status. `open` is true only for Shortlisted. */
  rows() {
    const { rows, h } = this.load(), short = norm(this.m.statuses.Shortlisted || 'Shortlisted');
    return rows.slice(1).map((r, i) => {
      const v = (k: string) => { const c = this.idx(h, k); return c < 0 ? '' : String(r[c] || '').trim(); };
      return { ...this.ident(h, r, i + 1), status: v('status'), applied: v('applied'), source: v('source'), open: norm(v('status')) === short };
    }).filter((j) => j.company || j.url);
  }
  /** Records an application found in email: a new row, or a Shortlisted row moved forward. */
  record(a: { company: string; title: string; location: string; url: string; source: string; day: string; note: string }, row?: { id: string; company: string; title: string }) {
    if (this.readOnly) throw new Error('Tracker is read-only');
    const { rows, h, at } = this.load(), status = this.m.statuses.Applied || 'Applied';
    if (!row) {
      const vals: Record<string, string> = { company: a.company, role: a.title, location: a.location, link: safeUrl(a.url), source: a.source, status, applied: a.day, notes: a.note };
      const out = h.map(() => '');
      for (const k in vals) { const c = this.idx(h, k); if (c >= 0) out[c] = escCell(clean(vals[k], 500)); }
      this.g.append(out); return;
    }
    const i = +row.id.split(':')[1], r = rows[i], sc = this.idx(h, 'status');
    const now = r && this.ident(h, r, i);
    if (!now || now.company !== row.company || now.title !== row.title || norm(String(r[sc] || '')) !== norm(this.m.statuses.Shortlisted || 'Shortlisted')) throw new Error('Tracker row changed during the run');
    this.g.set(at + i, sc, escCell(status));
    const ac = this.idx(h, 'applied'), nc = this.idx(h, 'notes');
    if (ac >= 0 && !String(r[ac] || '').trim()) this.g.set(at + i, ac, a.day);
    if (nc >= 0) this.g.set(at + i, nc, escCell(r[nc] ? `${r[nc]} | ${a.note}` : a.note));
  }

  /** Appends rows for jobs not already present. Returns how many were written. */
  add(items: { job: Job; fit: string; notes: string; status: string; applied?: string; note?: string }[], same: (a: any, b: any) => boolean): number {
    if (this.readOnly || !items.length) return 0;
    const { rows, h } = this.load();
    const seen: any[] = rows.slice(1).map((r, i) => this.ident(h, r, i));
    let n = 0;
    for (const { job: j, fit, notes, status, applied, note } of items) {
      if (seen.some((s) => same(j, s))) continue;
      const vals: Record<string, string> = { company: j.company, role: j.title, location: j.location, link: safeUrl(j.url), source: j.source + (j.verified ? '' : ' (unverified)'),
        pay: j.payText || '', fit, fitNotes: notes, status: this.m.statuses[status] || status, applied: applied || '', notes: note || '' };
      const row = h.map(() => '');
      for (const k in vals) { const c = this.idx(h, k); if (c >= 0) row[c] = escCell(clean(vals[k], 1000)); }
      this.g.append(row); seen.push(j); n++;
    }
    return n;
  }

  /** Moves a row forward only from Shortlisted (or blank), so user edits win. */
  decide(j: Job, status: 'Applied' | 'Skipped', day: string, note: string, same: (a: any, b: any) => boolean): string {
    if (this.readOnly) return 'shadow';
    const { rows, h, at } = this.load();
    const i = rows.findIndex((r, n) => n > 0 && same(j, this.ident(h, r, n)));
    if (i < 0) { this.add([{ job: j, fit: '', notes: '', status, applied: status === 'Applied' ? day : '', note }], same); return 'added'; }
    const r = rows[i], sc = this.idx(h, 'status'), cur = String(r[sc] || '').trim();
    const target = this.m.statuses[status] || status;
    if (cur && norm(cur) !== norm(this.m.statuses.Shortlisted || 'Shortlisted')) return norm(cur) === norm(target) ? 'unchanged' : `kept existing status "${clean(cur, 60)}"`;
    this.g.set(at + i, sc, escCell(target));
    const ac = this.idx(h, 'applied'), nc = this.idx(h, 'notes');
    if (status === 'Applied' && ac >= 0 && !r[ac]) this.g.set(at + i, ac, day);
    if (note && nc >= 0) this.g.set(at + i, nc, escCell(r[nc] ? `${r[nc]} | ${note}` : note));
    return 'updated';
  }
}
