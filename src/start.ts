import { parseRules, type Job } from './config';

/** A made-up job for testing a key. A key counts as working only once it has scored this. */
export const SAMPLE_RULES = parseRules({ profile: 'Product manager with 8 years in payments and lending.', titles: ['product manager'], seniority: ['senior'], locations: ['Singapore'] });
export const SAMPLE_JOB: Job = { id: 'sample:1', source: 'sample', title: 'Senior Product Manager, Payments', company: 'Northwind Pay', location: 'Singapore', url: '', verified: true,
  description: 'Northwind Pay builds payment tools for shops. You will own the checkout roadmap and work with engineers and partners. Requirements: 6+ years of product management experience, including payments.' };

const made = (id: string, title: string, company: string, description: string): Job => ({ ...SAMPLE_JOB, id: 'sample:' + id, title, company, description });
/** Made-up jobs with an obvious verdict. A new model takes over only when it gets all of them right. */
export const TRIAL: { job: Job; fits: boolean }[] = [{ job: SAMPLE_JOB, fits: true },
  { job: made('3', 'Ward Nurse Manager', 'Contoso Hospital', 'Contoso Hospital runs three clinics. You will manage nurses on a surgical ward, plan shifts and care for patients. Requirements: nursing licence and 5+ years of ward experience.'), fits: false },
  { job: made('4', 'Product Manager, Chip Verification Tools', 'Fabrikam Silicon', 'Fabrikam Silicon designs processors. You will write hardware verification plans and testbenches with chip engineers. Requirements: degree in electrical engineering, 8+ years of chip design and hands-on SystemVerilog.'), fits: false }];

/** A search any working web search can answer, to test a key with. */
export const SAMPLE_LEAD: Job = { id: 'sample:2', source: 'sample', title: 'Product Manager', company: 'Stripe', location: 'United States', url: '', verified: false };

/** First two and last two characters, enough to tell keys apart. */
export const maskKey = (k: string) => `${k.slice(0, 2)}••••••••${k.slice(-2)}`;
