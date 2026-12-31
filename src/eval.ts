import { parseRules, type Job, type Rules } from './config';
import { evaluate, tierOf } from './match';
import { applyFindings, parseScore } from './model';

export interface EvalCase { name: string; why: string; expect: string[]; job: Job; sample: object }
export interface EvalSet { rules: Partial<Rules>; cases: EvalCase[] }

/** Outcome labels: strong, okay, reject, capped (a must-have was counted), or "excluded:<reason>". */
export function outcome(c: EvalCase, r: Rules, reply: string) {
  const v = evaluate(c.job, r);
  if (!v.ok) return { got: 'excluded:' + v.why, score: null as number | null, reason: 'Filtered before scoring: ' + v.why, gaps: '' };
  const f = applyFindings(parseScore(reply), r, c.job);
  const tier = tierOf(f.score, v.miss, r);
  const got = f.out ? 'excluded:' + f.out : !tier ? 'reject' : f.capped ? 'capped' : tier.toLowerCase();
  return { got, score: f.score, reason: f.reason, gaps: f.gaps };
}
export const passes = (c: EvalCase, got: string) => c.expect.some((e) => (e.indexOf('excluded:') === 0 ? got.indexOf('excluded:') === 0 && got.toLowerCase().indexOf(e.slice(9).toLowerCase()) >= 0 : e === got));
export const filtered = (c: EvalCase, r: Rules) => !evaluate(c.job, r).ok;
export const evalRules = (s: EvalSet) => parseRules(s.rules);
