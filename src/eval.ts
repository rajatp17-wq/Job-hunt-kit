import { parseRules, type Job, type Rules } from './config';
import { evaluate, tierOf } from './match';
import { applyFindings, parseScore } from './model';

export interface EvalCase { name: string; why: string; expect: string[]; below?: string; job: Job; sample: object }
export interface EvalSet { rules: Partial<Rules>; cases: EvalCase[] }

/** Outcome labels: strong, okay, open (no description, left to the user), reject, capped (a missing requirement weighed the score down), or "excluded:<reason>". */
export function outcome(c: EvalCase, r: Rules, reply: string) {
  const v = evaluate(c.job, r);
  if (!v.ok) return { got: 'excluded:' + v.why, score: null as number | null, reason: 'Filtered before scoring: ' + v.why, gaps: '', factors: '' };
  const f = applyFindings(parseScore(reply), r, c.job, v.miss);
  const tier = tierOf(f.score, v.miss, r);
  const got = f.out ? 'excluded:' + f.out : !tier ? (f.open ? 'open' : 'reject') : f.capped ? 'capped' : tier.toLowerCase();
  return { got, score: f.score, reason: f.reason, gaps: f.gaps, factors: f.factors };
}
/** `above` is the score of the case this one should rank below. */
export const passes = (c: EvalCase, got: string, score?: number | null, above?: number | null) => !(score != null && above != null && score >= above) && c.expect.some((e) => (e.indexOf('excluded:') === 0 ? got.indexOf('excluded:') === 0 && got.toLowerCase().indexOf(e.slice(9).toLowerCase()) >= 0 : e === got));
export const filtered = (c: EvalCase, r: Rules) => !evaluate(c.job, r).ok;
export const evalRules = (s: EvalSet) => parseRules(s.rules);
