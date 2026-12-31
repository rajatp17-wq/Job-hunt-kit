import type { Board, Job } from './config';
import { clean, decode, htmlToText, makePay, norm, parsePay, payLabel, safeUrl } from './text';

export interface Req { url: string; method?: 'post'; headers?: Record<string, string>; body?: string }
export interface Res { status: number; body: string } // status 0 = network error or timeout
export type Http = (reqs: Req[]) => Res[];
export interface Email { id: string; from: string; subject: string; text: string; html: string; at?: number; auth?: string }

const MAX_DESC = 9000;
const desc = (s: string) => s.replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, MAX_DESC);

export function feedUrl(b: Board): string {
  if (b.kind === 'greenhouse') return `https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs`;
  if (b.kind === 'lever') return `https://api${b.eu ? '.eu' : ''}.lever.co/v0/postings/${b.slug}?mode=json`;
  return `https://api.ashbyhq.com/posting-api/job-board/${b.slug}?includeCompensation=true`;
}

export const boardKey = (b: Board) => `${b.kind}:${b.slug}${b.eu ? ':eu' : ''}`;
export const detailUrl = (slug: string, id: string) => `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs/${encodeURIComponent(id)}?pay_transparency=true`;

function job(b: Board, id: any, title: any, loc: any, url: any, extra: Partial<Job> = {}): Job {
  const location = clean(loc, 200);
  return { id: `${b.kind}:${clean(id, 60)}`, source: b.kind, title: clean(title), company: clean(b.company), location, url: safeUrl(url),
    verified: true, tags: b.tags, board: boardKey(b), ...extra, remote: extra.remote ?? /\bremote\b/i.test(location) };
}
const uniq = (a: any[]) => a.filter((x, i) => x && a.indexOf(x) === i).join(' / ');

/** `want` lets callers skip building descriptions for irrelevant titles. */
export function parseFeed(b: Board, body: string, want: (title: string) => boolean = () => true): Job[] {
  const d = JSON.parse(body);
  const rows: any[] = b.kind === 'lever' ? d : d.jobs;
  if (!Array.isArray(rows)) throw new Error('unexpected feed format');
  const out: Job[] = [];
  for (const r of rows) {
    const title = String((b.kind === 'lever' ? r.text : r.title) || '');
    if (!r.id || !want(title)) continue;
    let j: Job;
    if (b.kind === 'greenhouse') {
      j = job(b, r.id, title, r.location?.name, r.absolute_url, { detailUrl: detailUrl(b.slug, String(r.id)) });
    } else if (b.kind === 'lever') {
      const c = r.categories || {}, s = r.salaryRange;
      const text = [r.descriptionPlain, ...(r.lists || []).map((l: any) => `${l.text}\n${htmlToText(l.content || '')}`), r.additionalPlain].join('\n');
      const pay = (s && makePay(s.min, s.max, s.currency, s.interval)) || parsePay(text);
      j = job(b, r.id, title, uniq([c.location, ...(c.allLocations || [])]), r.hostedUrl,
        { description: desc(text), pay, payText: payLabel(pay), remote: r.workplaceType ? r.workplaceType === 'remote' : undefined });
    } else {
      if (r.isListed === false) continue;
      const text = r.descriptionPlain || htmlToText(r.descriptionHtml || '');
      const s = (r.compensation?.summaryComponents || []).find((x: any) => x.compensationType === 'Salary');
      const pay = (s && makePay(s.minValue, s.maxValue, s.currencyCode, s.interval)) || parsePay(text);
      const loc = uniq([r.location, r.address?.postalAddress?.addressCountry, ...(r.secondaryLocations || []).map((l: any) => l.location)]);
      j = job(b, r.id, title, loc, r.jobUrl, { description: desc(text), pay,
        payText: clean(r.compensation?.compensationTierSummary, 100) || payLabel(pay),
        remote: r.workplaceType ? r.workplaceType === 'Remote' : undefined });
    }
    if (j.url) out.push(j);
  }
  return out;
}

export function applyDetail(j: Job, body: string) {
  const d = JSON.parse(body);
  j.description = desc(htmlToText(decode(d.content || '')));
  const p = (d.pay_input_ranges || [])[0];
  const guess = p && makePay(p.min_cents / 100, p.max_cents / 100, p.currency_code, /hour/i.test(p.title || '') ? 'hour' : /month/i.test(p.title || '') ? 'month' : 'year');
  j.pay = guess || parsePay(j.description);
  j.payText = payLabel(j.pay);
  delete j.detailUrl;
}

/** Recovers the board a stored job came from. */
export function boardOf(j: Job, known: Board[]): Board | null {
  const hit = known.find((b) => (j.board ? boardKey(b) === j.board : b.kind === j.source && norm(b.company) === norm(j.company)));
  if (hit) return hit;
  const k = j.board && j.board.split(':');
  if (k) return { kind: k[0] as Board['kind'], slug: k[1], company: j.company, eu: k[2] === 'eu' };
  const m = j.url.match(/^https:\/\/(?:job-boards|boards|jobs)(\.eu)?\.(greenhouse\.io|lever\.co|ashbyhq\.com)\/([A-Za-z0-9][A-Za-z0-9._-]*)\//);
  if (!m || m[3] === 'embed') return null;
  return { kind: m[2] === 'lever.co' ? 'lever' : m[2] === 'ashbyhq.com' ? 'ashby' : 'greenhouse', slug: m[3], company: j.company, eu: !!m[1] && m[2] === 'lever.co' };
}

/** Candidate public boards for a company named in an alert: at most 6. */
export function guessBoards(company: string, known: Board[]): { boards: Board[]; guessed: boolean } {
  const base = norm(company).replace(/\b(inc|ltd|llc|limited|gmbh|pvt|private|corp|corporation|plc|co)\b/g, ' ').trim();
  const short = base.replace(/\b(technologies|technology|tech|group|labs|software|solutions|global|international|asia|india|singapore|hq|com|io|ai)\b/g, ' ').trim();
  const hit = known.filter((b) => { const n = norm(b.company); return n === norm(company) || n === base || (!!short && n === short); });
  if (hit.length) return { boards: hit.slice(0, 2), guessed: false };
  const slugs = [base, short].map((s) => s.replace(/[^a-z0-9]/g, '')).filter((s, i, a) => s.length >= 3 && a.indexOf(s) === i);
  const boards: Board[] = [];
  for (const slug of slugs) for (const kind of ['greenhouse', 'lever', 'ashby'] as const) boards.push({ kind, slug, company });
  return { boards, guessed: true };
}

// ---- LinkedIn alerts ----
const SENDERS = ['jobalerts-noreply', 'jobs-noreply', 'jobs-listings'];
const LI_FROM = new RegExp(`(${SENDERS.join('|')})@linkedin\\.com`, 'i');
export const addr = (s: string) => ((s.match(/<([^<>]+)>\s*$/) || [0, s])[1] as string).trim().toLowerCase();
/** LinkedIn mail about the user's own applications comes from the same sender as some alerts. */
export const LI_APPLIED = /your application (?:was|has been) (?:sent|submitted|viewed)|your application to |application (?:was )?(?:sent|submitted|viewed)|you applied (?:for|to)|update (?:on|from) your application|regarding your application|your application (?:for|was)/i;

export function gmailQuery(forwarders: string[], sinceMs: number) {
  const from = SENDERS.map((s) => `from:${s}@linkedin.com`).concat(forwarders.map((f) => `from:${f}`));
  return `{${from.join(" ")}} -in:spam after:${Math.floor(sinceMs / 1000)}`;
}

export function isAlert(e: Email, forwarders: string[]) {
  const from = addr(e.from);
  if (LI_APPLIED.test(e.subject)) return false;
  if (SENDERS.some((s) => from === `${s}@linkedin.com`)) return !/^jobs-noreply/.test(from) || !/your application (?:was|has been) (?:sent|submitted|viewed)/i.test((e.text || htmlToText(e.html)).slice(0, 600));
  if (forwarders.indexOf(from) < 0) return false;
  const body = (e.text || htmlToText(e.html)).slice(0, 5000);
  if (LI_APPLIED.test((body.match(/subject:.*/i) || [''])[0])) return false;
  return /forwarded message|begin forwarded|original message/i.test(body) || /^(fwd?|fw):/i.test(e.subject)
    ? LI_FROM.test(body) || /linkedin/i.test(body) && /linkedin\.com\/(comm\/)?jobs\/view/i.test(e.text + e.html) : false;
}

const NOISE = /^(view job|apply|easy apply|actively (recruiting|hiring)|this company is|promoted|be an early|\d+ (company |school )?(alum|connection|applicant)|your job alert|new jobs? |jobs? (that )?match|see all|top applicant|fast growing|posted |reposted|\d+ (day|hour|week)s? ago|-{3,}|={3,}|_{3,}|https?:|from:|to:|date:|sent:|subject:|.*forwarded message|.*jobs? in )/i;
const isPay = (l: string) => /[$£€₹]|\b(USD|EUR|GBP|INR|SGD|AED)\b/.test(l) && /\d/.test(l) && /(yr|year|month|mo\b|hr|hour|\/)/i.test(l);

function liJob(id: string, title: string, company: string, location: string, pay = ''): Job | null {
  title = clean(title); company = clean(company);
  if (!title || !company || title.length > 150 || company.length > 100) return null;
  location = clean(location);
  return { id: 'linkedin:' + id, source: 'linkedin', title, company, location, url: `https://www.linkedin.com/jobs/view/${id}/`,
    verified: false, remote: /\bremote\b/i.test(location), pay: parsePay(pay), payText: clean(pay, 80) };
}
const split = (lines: string[]) => lines.map((l) => l.replace(/^[>\s]+/, '').trim()).filter(Boolean)
  .reduce<string[]>((a, l) => a.concat(l.split(/\s+[·•]\s+/)), []);

function fromText(text: string): Job[] {
  const out: Job[] = [];
  let block: string[] = [];
  for (const line of split(text.split('\n'))) {
    const m = line.match(/linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^/?\s]*-)?(\d{6,})/i);
    if (!m) { if (NOISE.test(line)) { if (/^(-{3,}|={3,}|your job alert|new jobs?|jobs? (that )?match|subject:)/i.test(line)) block = []; } else block.push(line); continue; }
    const pay = block.filter(isPay).pop() || '';
    const f = block.filter((l) => !isPay(l));
    block = [];
    if (out.some((j) => j.id === 'linkedin:' + m[1])) continue;
    const [t, c, l] = f.length >= 3 ? f.slice(-3) : [f[0], f[1], ''];
    const j = f.length >= 2 ? liJob(m[1], t, c, l, pay) : null;
    if (j) out.push(j);
  }
  return out;
}

function fromHtml(html: string): Job[] {
  // Mark each job link, then read the text that follows it.
  const marked = html.replace(/<a\b[^>]*href=["'][^"']*linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^/?#"']*-)?(\d{6,})[^"']*["'][^>]*>/gi, '\n@@JOB$1@@\n');
  const parts = htmlToText(marked).split(/@@JOB(\d+)@@/);
  const groups: { id: string; lines: string[] }[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const lines = split(parts[i + 1].split('\n'));
    const g = groups[groups.length - 1];
    if (g && g.id === parts[i]) g.lines.push(...lines); else groups.push({ id: parts[i], lines });
  }
  const out: Job[] = [];
  for (const g of groups) {
    const f = g.lines.filter((l) => !NOISE.test(l) && !isPay(l)).slice(0, 3);
    const j = liJob(g.id, f[0] || '', f[1] || '', f[2] || '', g.lines.slice(0, 6).find(isPay));
    if (j && !out.some((o) => o.id === j.id)) out.push(j);
  }
  return out;
}

export function parseLinkedIn(e: Email, forwarders: string[] = []): Job[] {
  return isAlert(e, forwarders) ? liJobs(e) : [];
}
/** Job cards in a LinkedIn email, in order. */
export function liJobs(e: Email): Job[] {
  const t = e.text ? fromText(e.text) : [];
  const h = e.html ? fromHtml(e.html) : [];
  return h.length > t.length ? h : t;
}
