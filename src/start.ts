import { parseRules, type Job } from './config';

/** A made-up job for testing a key. A key counts as working only once it has scored this. */
export const SAMPLE_RULES = parseRules({ profile: 'Product manager with 8 years in payments and lending.', titles: ['product manager'], seniority: ['senior'], locations: ['Singapore'] });
export const SAMPLE_JOB: Job = { id: 'sample:1', source: 'sample', title: 'Senior Product Manager, Payments', company: 'Northwind Pay', location: 'Singapore', url: '', verified: true,
  description: 'Northwind Pay builds payment tools for shops. You will own the checkout roadmap and work with engineers and partners. Requirements: 6+ years of product management experience, including payments.' };

/** A search any working web search can answer, to test a key with. */
export const SAMPLE_LEAD: Job = { id: 'sample:2', source: 'sample', title: 'Product Manager', company: 'Stripe', location: 'United States', url: '', verified: false };

/** First two and last two characters, enough to tell keys apart. */
export const maskKey = (k: string) => `${k.slice(0, 2)}••••••••${k.slice(-2)}`;
