import { LEVELS, readAdjust, type Job, type Rules } from './config';
import { countriesIn } from './match';
import { levelRule } from './level';
import { clean, clip, has, norm } from './text';

/** One thing the user told the kit about a job, by answering, applying or skipping. */
export interface Signal { ref: string; at: number; want: boolean; why: string; title: string; company: string; place: string; kit: boolean | null; score?: number }
/** A change the kit worked out from repeated signals. */
export interface Idea {
  id: string; at: number; state: 'ask' | 'on' | 'undone' | 'no';
  seen: string; plan: string; tested: string; note?: string;
  rule: 'adjust' | 'levelRules' | 'excludeCompanies'; value: string;
  self?: boolean; // applied without asking, because it only moves a score a little
}
/** The Learning tab. Rows are 0-based and include the two top rows. */
export interface LearnTab { read(): string[][]; write(rows: string[][]): void }

export const REASONS = ['Too junior', 'Too senior', 'Wrong field', 'Wrong place', 'Pay too low', 'Not this company'];
const MIN = 3, MAX_BY = 5;

// ---- next run: answers as examples ----
const YES = 6, NO = 8;
/** The latest answers, short enough to send with every job. Ones with a reason go first. */
export function examples(all: Signal[]): object[] {
  const pick = (want: boolean, n: number) => all.filter((s) => s.want === want).sort((a, b) => Number(!!b.why) - Number(!!a.why) || b.at - a.at).slice(0, n)
    .map((s) => ({ job: clip(`${s.title}, ${s.company}, ${s.place}`, 110), wanted: want ? 'yes' : 'no', ...(s.why ? { why: clip(s.why, 80) } : {}) }));
  return pick(true, YES).concat(pick(false, NO));
}

// ---- learned score changes ----
const inPlace = (place: string, p: string) => countriesIn(place).indexOf(p.toLowerCase()) >= 0 || has(place, p);
const touches = (a: { kind: string; text: string }, j: Pick<Job, 'title' | 'company' | 'location'>) => (a.kind === 'title' ? has(j.title, a.text) : a.kind === 'company' ? has(j.company, a.text) : inPlace(j.location, a.text));
/** Points the user's own answers add to or take off this job, never more than 5 either way. */
export function learned(j: Job, r: Rules): { by: number; why: string } {
  const hit = r.adjust.map(readAdjust).filter((a) => a && touches(a, j)) as NonNullable<ReturnType<typeof readAdjust>>[];
  const by = Math.max(-MAX_BY, Math.min(MAX_BY, hit.reduce((n, a) => n + a.by, 0)));
  return { by, why: by ? `learned from your answers about ${hit.map((a) => `"${a.text}"`).join(' and ')}` : '' };
}

// ---- weekly lesson ----
const COMMON = /^(product|manager|management|managers|lead|head|senior|principal|staff|group|director|associate|junior|chief|vice|president|owner|with|and|for|the|team|new|global|regional|remote|hybrid|india|europe|emea|apac|full|time|contract)$/;
const asJob = (s: Signal): Job => ({ id: s.ref, source: '', title: s.title, company: s.company, location: s.place, url: '', verified: true });
const is = (s: Signal, why: string) => norm(s.why).indexOf(norm(why)) >= 0;
const nice = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
const words = (s: Signal) => norm(s.title).split(' ').filter((w, i, a) => w.length > 3 && !COMMON.test(w) && !/\d/.test(w) && a.indexOf(w) === i);
const SENIOR = 'senior, sr, lead, principal, staff, group, head, director';

/** Looks for patterns with at least three matching answers and tests each one on everything the user said so far. Returns only new ideas. */
export function lesson(all: Signal[], r: Rules, old: Idea[], now: number): Idea[] {
  const out: Idea[] = [], known = (rule: Idea['rule'], value: string) => old.concat(out).some((i) => i.rule === rule && i.value.replace(/=[+-]\d$/, '') === value.replace(/=[+-]\d$/, ''));
  const yes = all.filter((s) => s.want), no = all.filter((s) => !s.want);
  const add = (i: Pick<Idea, 'seen' | 'plan' | 'tested' | 'rule' | 'value'>, self = false) => {
    if (!known(i.rule, i.value)) out.push({ id: `L${old.length + out.length + 1}`, at: now, state: self ? 'on' : 'ask', ...(self ? { self } : {}), ...i });
  };

  // Hiding jobs always asks first, and is offered only when it would not have hidden anything the user liked.
  const hide = (value: string, group: Signal[], seen: string, plan: string) => {
    const t = { ...r, levelRules: [value] }, hits = (l: Signal[]) => l.filter((s) => levelRule(asJob(s), t)).length;
    if (group.length >= MIN && !hits(yes)) add({ rule: 'levelRules', value, seen, plan, tested: `Would have hidden ${hits(no)} of ${no.length} you turned down, and none of the ${yes.length} you liked` });
  };
  const byPlace = (l: Signal[]) => { const g: Record<string, Signal[]> = {}; for (const s of l) for (const c of countriesIn(s.place).slice(0, 1)) (g[c] = g[c] || []).push(s); return g; };
  const junior = byPlace(no.filter((s) => is(s, 'Too junior')));
  for (const c in junior) for (const t of r.titles) {
    const plain = junior[c].filter((s) => has(s.title, t) && !SENIOR.split(', ').some((w) => has(s.title, w)));
    hide(`place=${nice(c)}|title=${t}|not=${SENIOR}|action=exclude`, plain, `You said "too junior" to ${plain.length} "${t}" jobs in ${nice(c)} with no senior word in the title`, `Hide "${t}" jobs in ${nice(c)} unless the title says senior, lead or similar`);
  }
  for (const w of LEVELS.concat('head', 'principal', 'vp')) {
    const g = no.filter((s) => is(s, 'Too senior') && has(s.title, w));
    hide(`title=${w}|action=exclude`, g, `You said "too senior" to ${g.length} jobs with "${w}" in the title`, `Hide jobs with "${w}" in the title`);
  }
  const wrong = byPlace(no.filter((s) => is(s, 'Wrong place')));
  for (const c in wrong) hide(`place=${nice(c)}|action=exclude`, wrong[c], `You said "wrong place" to ${wrong[c].length} jobs in ${nice(c)}`, `Hide jobs in ${nice(c)}`);
  // One clear "not this company" is enough to ask.
  for (const s of no.filter((x) => is(x, 'Not this company'))) if (s.company && !r.excludeCompanies.some((c) => has(s.company, c)) && !yes.some((y) => norm(y.company) === norm(s.company)))
    add({ rule: 'excludeCompanies', value: clean(s.company, 80), seen: `You said "not this company" about ${clean(s.company, 80)}`, plan: `Hide all jobs at ${clean(s.company, 80)}`, tested: `Would have hidden ${no.filter((x) => norm(x.company) === norm(s.company)).length} you turned down, and none you liked` });

  // Small score changes apply by themselves. The subject must stand out from the rest of the answers.
  const subjects: Record<string, Signal[]> = {};
  for (const s of all) {
    if (!s.want && ['Too junior', 'Too senior', 'Wrong place', 'Pay too low', 'Not this company'].some((w) => is(s, w))) continue; // says nothing about the field
    for (const w of words(s)) (subjects[w] = subjects[w] || []).push(s);
  }
  for (const w of Object.keys(subjects).sort((a, b) => subjects[b].length - subjects[a].length)) {
    const g = subjects[w], up = g.filter((s) => s.want).length, down = g.length - up, n = Math.max(up, down), rest = all.filter((s) => g.indexOf(s) < 0);
    const rate = up / g.length, other = rest.length ? rest.filter((s) => s.want).length / rest.length : 0;
    if (n < MIN || n / g.length < 0.75 || rest.length < MIN || Math.abs(rate - other) < 0.25) continue;
    // Nothing to fix when the kit already ranks these the way the user does.
    if (!g.some((s) => s.want === up > down && s.kit !== null && (up > down ? !s.kit || (s.score ?? 100) < r.strongScore : s.kit))) continue;
    const by = (up > down ? 1 : -1) * (n >= 5 ? 5 : 3);
    if (r.adjust.some((a) => { const x = readAdjust(a); return x && x.kind === 'title' && norm(x.text) === w; })) continue;
    if (out.filter((i) => i.self).length >= 2) break; // a few small steps a week
    add({ rule: 'adjust', value: `title:${w}=${by > 0 ? '+' : ''}${by}`, seen: up > down ? `You wanted ${up} of ${g.length} jobs about "${w}"` : `You turned down ${down} of ${g.length} jobs about "${w}"`,
      plan: `Score "${w}" jobs ${Math.abs(by)} points ${by > 0 ? 'higher' : 'lower'}`, tested: `Moves ${n} of your answers the right way, and ${g.length - n} the wrong way` }, true);
  }
  return out;
}

/** The rule patch that turns an idea on or off. */
export function change(i: Idea, r: Rules, on: boolean): Partial<Rules> {
  const list = (r[i.rule] as string[]).filter((x) => x !== i.value);
  // The first matching level rule wins, so a learned one goes first.
  return { [i.rule]: on ? (i.rule === 'levelRules' ? [i.value].concat(list) : list.concat(i.value)) : list };
}

// ---- the tab ----
export const LEARN_HEAD = ['What I noticed', 'What I suggest', 'Tested on your past answers', 'Your answer', 'Result', 'Ref'];
const SHOW = { ask: '', on: 'On. Choose Undo to reverse it', undone: 'Undone', no: 'Left as it is' };
export const NOTHING_YET = 'The kit learns from your answers in the Manual review tab and your tracker. Nothing to show yet.';
/** How often the kit and the user agreed this month and last. */
export function agreement(all: Signal[], month: (at: number) => string, now: number): string {
  const day = month(now), [y, m] = day.split('-').map(Number), last = m === 1 ? `${y - 1}-12` : `${y}-${m < 11 ? '0' : ''}${m - 1}`;
  const count = (k: string) => { const l = all.filter((s) => s.kit !== null && month(s.at).slice(0, 7) === k); return l.length ? `${l.filter((s) => s.kit === s.want).length} of ${l.length}` : ''; };
  const a = count(day.slice(0, 7)), b = count(last);
  return a ? `This month the kit agreed with you on ${a} jobs.${b ? ` Last month: ${b}.` : ''}` : b ? `Last month the kit agreed with you on ${b} jobs. No answers yet this month.` : NOTHING_YET;
}
export const learnRows = (ideas: Idea[], top: string): string[][] => [[top, '', '', '', '', ''], LEARN_HEAD,
  ...ideas.slice().reverse().map((i) => [i.seen, i.plan, i.tested, '', (i.self && i.state === 'on' ? 'Applied by itself. Choose Undo to reverse it' : SHOW[i.state]) + (i.note ? `. ${i.note}` : ''), i.id])];
