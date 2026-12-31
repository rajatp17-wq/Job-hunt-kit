import { LEVELS, type Job, type Rules } from './config';
import { levelOf, visaFor, visaRefusal, VISA_WORDS } from './match';
import { clip } from './text';

/** Lowercase words only, keeping non-Latin scripts. */
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’‘]/g, '').replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();
const inside = (hay: string, n: string) => !!n && (' ' + hay + ' ').indexOf(' ' + n + ' ') >= 0;

const FILLER = new Set(('a an and or of in on at to for with the as by from is are be no not non any has have had having lack lacks lacking without never ' +
  'experience experienced experiences background knowledge skills skill expertise exposure track record proven strong deep direct solid hands prior previous ' +
  'required requirement requirements require requires must mandatory need needs needed role roles job jobs work working worked company companies ' +
  'product products management manager managing industry domain field sector related relevant similar plus years year yrs ' +
  'exclude excluded exclusion excluding avoid skip only side based focused centric centred centered about that this these those such ' +
  'building build built owning own ownership owned leading led team teams using use understanding familiarity familiar ability').split(' '));
const stem = (w: string) => w.replace(/(ies)$/, 'y').replace(/(ing|ers|er|ed|es|s)$/, (m) => (w.length - m.length >= 3 ? '' : m));
const terms = (s: string) => fold(s).split(' ').filter((w) => w.length > 1 && !FILLER.has(w) && !/^\d/.test(w)).map(stem);
const same = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && (a.indexOf(b) === 0 || b.indexOf(a) === 0));
const shared = (a: string[], b: string[]) => a.filter((x) => b.some((y) => same(x, y)));

type Sec = '' | 'need' | 'nice' | 'duty' | 'boiler';
const HEADS: [Sec, RegExp][] = [
  ['boiler', /^(our |the )?(benefits|perks|compensation|rewards|privacy|diversity|inclusion|notice|disclaimer)|perks|benefits (and|&)|and benefits|benefits to|what (we|you can expect|we can) (can )?offer|offers$|what we offer|why (join|work|us|youll love)|^why \w+$|equal (employment )?opportunit|privacy (notice|policy|is)|your privacy|diversity and inclusion|security notice|^notice|notice to|disclaimer|scam|applicant safety|candidate safety|security matters|recruitment process|hiring process|interview process|compensation (and|package)|total rewards|our culture|^culture|life at|the legal|additional information|commitment to you|supports full time/],
  ['nice', /preferred|nice to have|good to have|bonus|desirable|desired|pluses|extra credit|great if|even better|ideally|stand out|advantageous|would be great|helpful|what excites us/],
  ['need', /qualification|requirement|^required|must have|what you(ll| will)? (need|bring|have)|what we(re| are)? look(ing)? for|what we look for|who you are|about you|you (likely |may |might )?(have|bring|are)|youll (have|bring|need|thrive|excel|be a)|^profile|your profile|candidate profile|ideal candidate|^(key |core |technical )?skills|experience and|hear from you if|is this you|you should have|what it takes|essentials|what makes you|you might thrive|competenc|what are we looking for|who we(re| are)? look(ing)? for|fits someone who|was du mitbringst|dein profil|ihr profil|anforderungen|votre profil|profil recherche|ton profil|tu te reconnais|requisitos/],
  ['duty', /responsibilit|what you(ll| will)? (do|be doing|own|work on|achieve|drive)|you will( be)?$|youll$|duties|day to day|in this role|your (role|impact|mission|day)|^mission|success|accountabilit|what the job|the impact|how you will work|how youll make an impact|was du (bei uns )?(bewirkst|machst)|deine aufgaben|vos missions|tes (futures )?missions|you will$|as (a|our|the) .* (you will|youll)|^as our/],
  ['', /^(about|the role|the job|the opportunity|overview|role summary|job description|summary|who we are|context|why this role)/],
];
function headOf(line: string): Sec | null {
  const t = line.trim();
  if (!t || t.length > 70 || /^[-•*·–]/.test(t) || (/[.!,;]$/.test(t) && !/\.\.\.$/.test(t) && !/privacy/i.test(t))) return null;
  const f = fold(t);
  if (!f || f.split(' ').length > 9) return null;
  for (const [s, re] of HEADS) if (re.test(f)) return s;
  return null;
}
const BOILER = /scam|fraudulent|recruit(ment|ing) (process|agenc|fraud)|will never (ask|request|charge|solicit)|never ask|equal (employment )?opportunit|without regard to|regardless of (race|age|gender)|reasonable accommodation|privacy (notice|policy|statement)|personal data|background check|e-verify|by (applying|submitting)|we (do not|dont|don't) accept unsolicited|unsolicited/i;

interface Line { raw: string; f: string; sec: Sec; at: number }
interface Doc { lines: Line[]; f: string; hasNeed: boolean }
function parse(text: string): Doc {
  let sec: Sec = '', at = 0;
  const lines: Line[] = [];
  for (const raw of text.split(/\n+/)) {
    const f = fold(raw);
    if (!f) continue;
    const h = headOf(raw);
    if (h !== null) sec = h;
    lines.push({ raw: raw.trim(), f, sec: BOILER.test(raw) ? 'boiler' : sec, at });
    at += f.length + 1;
  }
  return { lines, f: lines.map((l) => l.f).join(' '), hasNeed: lines.some((l) => l.sec === 'need') };
}

/** The longest part of a quote, if every part appears verbatim in the text. */
function find(hay: string, quote: string, min = 2): string {
  const parts = quote.split(/\.{3,}|…|\[\.\.\.\]/).map(fold).filter(Boolean);
  if (!parts.length || !parts.every((p) => inside(hay, p))) return '';
  const best = parts.sort((a, b) => b.length - a.length)[0];
  const wide = /[^\x00-\x7f]/.test(best);
  return best.split(' ').length >= min || (wide && best.length >= 4) ? best : '';
}
function linesAt(d: Doc, q: string): Line[] {
  const hay = ' ' + d.f + ' ', out: Line[] = [];
  for (let i = hay.indexOf(' ' + q + ' '); i >= 0; i = hay.indexOf(' ' + q + ' ', i + 1)) {
    const l = d.lines.filter((x) => x.at <= i).pop();
    if (l) out.push(l);
  }
  return out;
}
/** The clause of a line around the quote. */
function clause(l: Line, q: string) {
  const bits = l.raw.split(/(?<=[.;!?])\s+/);
  return bits.find((b) => inside(fold(b), q)) || bits.find((b) => inside(q, fold(b))) || l.raw;
}

const SOFT = /\b(preferred|preferably|ideally|nice[- ]to[- ]have|good to have|(a|an|big|huge|strong|definite) (plus|bonus|advantage|asset|benefit)|bonus|desirable|desired|advantageous|beneficial|highly valued|is valued|not (required|mandatory|necessary|essential)|optional|welcome)\b/i;
const HARD = /\b(required|requirement|must|mandatory|essential|minimum|at least)\b/i;
const soft = (s: string) => SOFT.test(s) && !HARD.test(s.replace(/not (required|mandatory|necessary|essential)/gi, ''));

// ---- exclusions ----
const loose = (s: string) => fold(s).split(' ').filter((w) => w.length > 2 && !/^(the|and|for|with|that|this|not|non|only|must|never|without|such|are|any|roles?|jobs?|positions?|compan(y|ies)|exclud\w*|avoid\w*|skip\w*|reject\w*|work|working|about|centred|centered|focused|related|type|kind|candidate|posting|stated|preferences?)$/.test(w)).map(stem);
const kwRe = (k: string) => { const f = fold(k); return f ? new RegExp(`(?:^| )${f.replace(/[+#]/g, '\\$&')}(?:s|es)?(?= |$)`, 'g') : null; };
const hits = (f: string, k: string) => { const re = kwRe(k); return re ? (f.match(re) || []).length : 0; };
const names = (v: string, k: string) => { const a = fold(v), b = fold(k); return !!b && (hits(a, k) > 0 || (b.length >= 5 && a.split(' ').some((w) => w.indexOf(b) === 0))); };
const DEFINES = /\b(is|are|as|were|we're|we’re)\s+(an?|the|one of)\b|\b(leading|largest|company|startup|exchange|firm|industry|employer|contract(or)?|freelance|temporary|fixed[- ]term|on-?site|in[- ]office|commission)\b/i;
const CUE = /\b(exclud\w*|avoid\w*|skip\w*|reject\w*|never|no|not|don'?t|do not|only|must|except|without|rule out|filter out|deal[- ]?breaker\w*)\b/i;

function exclusion(v: string, quote: string, j: Job, r: Rules, d: Doc, head: string): string {
  const visa = visaFor(j, r);
  if (VISA_WORDS.test(v) || /^visas?$/i.test(v.trim())) {
    if (visa === 'none' || (visa === 'off' && !VISA_WORDS.test(r.guidance + ' ' + r.scoringNotes))) return '';
    const q = find(d.f, quote);
    return q && visaRefusal(quote) ? 'No visa sponsorship' : '';
  }
  const q = find(head, quote, 1) || find(d.f, quote);
  if (!q) return '';
  const inHead = inside(head, q), where = linesAt(d, q).filter((l) => l.sec !== 'boiler');
  if (!inHead && !where.length) return '';

  const kws = r.excludeKeywords.concat(r.excludeCompanies);
  const cues = (r.guidance + '\n' + r.scoringNotes).split(/(?<=[.;!?])\s+|\n+/).filter((s) => CUE.test(s));
  const vt = loose(v);
  const kwHit = () => {
    const body = d.lines.filter((l) => l.sec !== 'boiler').map((l) => l.f).join(' ');
    const total = kws.reduce((n, k) => n + hits(body, k), 0);
    return kws.find((k) => hits(head, k) > 0 && (hits(q, k) > 0 || names(v, k))) ||
      kws.find((k) => hits(q, k) > 0 && (total >= 2 || where.some((l) => DEFINES.test(clause(l, q)))));
  };
  const named = kws.filter((k) => names(v, k));
  if (named.length) return kwHit() || '';
  // A free-text exclusion must trace back to the candidate's own stated exclusions.
  const src = cues.filter((s) => shared(vt, loose(s)).length);
  if (!src.length) return '';
  if (src.every((s) => kws.some((k) => names(s, k)))) {
    const own = src.some((s) => s.split(/,|\band\b/).some((c) => !kws.some((k) => names(c, k)) && shared(vt, loose(c)).length));
    if (!own) return kwHit() || (kws.some((k) => hits(d.f, k) > 0) ? clip(v, 80) : '');
  }
  return clip(v, 80);
}

// ---- level ----
function level(fit: string, quote: string, j: Job, r: Rules, d: Doc): string {
  if (fit !== 'too_junior' && fit !== 'too_senior' && fit !== 'slightly_off') return fit;
  const t = fold(j.title), inTitle = !!find(t, quote, 1);
  if (!inTitle && !find(d.f, quote)) return 'unknown';
  const lv = levelOf(j.title);
  if (inTitle && fit !== 'slightly_off' && lv >= 0 && r.seniority.indexOf(LEVELS[lv]) >= 0) return 'unknown';
  return fit;
}

// ---- language ----
const NATIVE: Record<string, string> = { german: 'deutsch', french: 'francais', spanish: 'espanol castellano', dutch: 'nederlands', italian: 'italiano', portuguese: 'portugues',
  polish: 'polski', swedish: 'svenska', danish: 'dansk', norwegian: 'norsk', finnish: 'suomi', mandarin: 'chinese putonghua 中文 普通话 国语', chinese: 'mandarin cantonese 中文',
  cantonese: 'chinese', japanese: '日本語 nihongo', korean: '한국어', thai: 'ภาษาไทย', arabic: 'العربية', russian: 'русский', czech: 'cestina cesky', indonesian: 'bahasa', malay: 'bahasa melayu' };
function language(l: string, quote: string, j: Job, r: Rules, d: Doc): string {
  if (!l || r.languages.some((x) => inside(fold(l), fold(x)) || inside(fold(x), fold(l)))) return '';
  const t = fold(j.title), inTitle = find(t, quote, 1), q = inTitle || find(d.f, quote);
  if (!q) return '';
  const ws = fold(l).split(' ').filter((w) => w.length > 2 && !/^(fluen\w*|native|professional|business|level|speaking|language|proficiency|and|or|the)$/.test(w));
  const alts = ws.reduce<string[]>((a, w) => a.concat(w, NATIVE[w] ? NATIVE[w].split(' ') : []), []);
  const named = alts.some((w) => q.indexOf(w) >= 0);
  if (!named && !/[^\x00-\x7f]/.test(q)) return '';
  if (inTitle) return l;
  const ok = linesAt(d, q).some((x) => {
    if (x.sec === 'nice' || x.sec === 'boiler') return false;
    const c = clause(x, q), bits = c.split(/[,;]|\bbut\b|\bwhile\b/);
    const bit = bits.find((b) => alts.some((w) => fold(b).indexOf(w) >= 0)) || c;
    return !soft(bit) && !(soft(c) && bits.length === 1);
  });
  return ok ? l : '';
}

// ---- must-haves ----
export interface Need { need: string; quote: string; basis: string; proof: string }
const NEVER = /\b\d+\s*\+?\s*(-|–|to)?\s*\d*\s*\+?\s*(years?|yrs?|y)\b|\byears?\b|\b(seniority|senior[- ]level|staff[- ]level|principal[- ]level|level track|entry[- ]level|junior|senior staff|staff (pm|product|level|engineer)|director[- ]level|executive presence)\b|\b(communicat\w*|stakeholder\w*|collaborat\w*|leadership|ownership|ambiguity|ambiguous|problem[- ]solving|analytical|strategic thinking|influenc\w*|cross[- ]functional|interpersonal|attention to detail|detail[- ]oriented|self[- ]starter|fast[- ]paced|empathy|product sense|product taste|product judg(e)?ment|prioriti[sz]\w*|adaptab\w*|curiosity|passion|mindset|relocat\w*|based in|located in|on-?site|hybrid|time ?zones?)\b/i;
const DEGREE = /\b(degree|bachelor\w*|master'?s|masters|mba|b\.?tech|b\.?sc?|m\.?sc?|b\.?e\.?|undergraduate|graduate|university|diploma|phd|education)\b/i;
const CREDENTIAL = /\b(md|m\.d\.|mbbs|jd|j\.d\.|llb|ll\.b|pharm\.?d|nursing|medical|medicine|law|legal|bar|cpa|acca|cfa|cams|chartered|licen[sc]e[ds]?|licensed|certified|certification|clearance|registered|qualified (lawyer|accountant|solicitor))\b/i;
const GENERAL = /\b(0[- ]?(to|-|→)[- ]?1|zero[- ]to[- ]one|gtm|go[- ]to[- ]market|growth|roadmap|strategy|execution|launch\w*|end[- ]to[- ]end|experiment\w*|a\/b|metrics|data[- ]driven|user research|discovery|startups?|scale|scaling|b2b|b2c|saas|enterprise|consumer|platform|apis?|ai tools?|ai|multi[- ]market|international|global|multiple (regions|markets|teams)|initiatives?|mentor\w*|agile|sql|excel|analytics)\b/gi;
const NEG = /\b(no|not|never|without|lacks?|lacking|none|neither|nor|hasn'?t|haven'?t|hasn’t|haven’t|didn'?t|zero|limited|little|gaps?|missing|weak\w*|unfamiliar|cannot|can'?t|can’t|doesn'?t|doesn’t|don'?t|only)\b/i;
const DUTY = /^(you('ll|’ll| will)|own|drive|define|build|lead|manage|partner|collaborate|develop|deliver|work|create|ensure|support|design|identify|establish|shape|set|run|oversee|responsible for|help|champion|launch|improve)\b/i;
const NEEDY = /\b(experience|experienced|background|knowledge|track record|expertise|degree|certif\w*|licen[sc]\w*|proficien\w*|fluen\w*|familiar\w*|understanding|skilled|have (built|shipped|worked|led|managed)|you('ve|’ve| have))\b/i;
const COMFORT = /\b(comfortable|comfort with|willing\w*|eager|keen|interest(ed)? in|curious|enjoy\w*|excited|passion\w*|happy to|open to)\b/i;

function need(n: Need, r: Rules, d: Doc): boolean {
  const label = n.need;
  if (!label || VISA_WORDS.test(label) || NEVER.test(label)) return false;
  if (DEGREE.test(label) && !CREDENTIAL.test(label)) return false;
  if (r.languages.some((x) => inside(fold(label), fold(x))) || /\b(fluen\w*|language|native speaker)\b/i.test(label)) return false;
  const q = find(d.f, n.quote);
  if (!q) return false;
  const t = terms(label);
  if (!t.length) return false;
  const line = linesAt(d, q).find((l) => {
    if (l.sec === 'nice' || l.sec === 'boiler' || l.sec === 'duty') return false;
    const c = clause(l, q), body = c.replace(/^[-•*·–\s]+/, '');
    if (l.sec !== 'need' && (d.hasNeed ? !HARD.test(c) || !NEEDY.test(c) : DUTY.test(body) || !(NEEDY.test(c) || HARD.test(c)))) return false;
    const sub = c.split(/,\s*(?=(?:ideally|preferably|preferred)\b)|;\s*|\s+(?=(?:ideally|preferably)\b)/i).find((b) => shared(t, terms(b)).length) || c;
    if (soft(sub) || /^\W*(preferred|ideally|bonus|nice)/i.test(l.raw)) return false;
    if (COMFORT.test(c) && !NEEDY.test(c) && !HARD.test(c)) return false;
    return true;
  });
  if (!line) return false;
  const qt = terms(line.raw);
  if (!shared(t, qt).length) return false;
  const prof = [r.profile, r.guidance, r.scoringNotes].join('\n');
  const bits = prof.split(/(?<=[.;!?])\s+|\n+/);
  if (n.basis === 'contradicted') {
    const p = find(fold(prof), n.proof);
    if (!p) return false;
    const bit = bits.find((b) => inside(fold(b), p)) || n.proof;
    return NEG.test(bit) && shared(terms(n.proof), t.concat(terms(n.quote))).length > 0;
  }
  if (n.basis !== 'distinct') return false;
  // Absence alone is not a lack: skip general skills and anything the profile already touches.
  const core = terms(label.replace(GENERAL, ' '));
  if (!core.length) return false;
  const known = terms(bits.filter((b) => !NEG.test(b)).join(' ') + ' ' + r.titles.join(' ') + ' ' + r.keywords.join(' '));
  return shared(core, known).length === 0;
}

export interface Findings { violates: string; violatesQuote: string; levelFit: string; levelQuote: string; language: string; languageQuote: string; mustHaves: Need[] }

/** Keeps only findings backed by a verbatim quote from the posting. */
export function ground(f: Findings, j: Job, r: Rules) {
  const d = parse(j.description || ''), head = fold(`${j.title} | ${j.company} | ${j.location} | ${(j.tags || []).join(' ')}`);
  const q = (s: string) => `"${clip(s.replace(/^["“'‘\s]+|["”'’\s]+$/g, ''), 90)}"`;
  const refusal = visaFor(j, r) === 'needed' ? visaRefusal(j.description) : '';
  const v = refusal ? 'No visa sponsorship' : f.violates ? exclusion(f.violates, f.violatesQuote, j, r, d, head) : '';
  const lv = level(f.levelFit, f.levelQuote, j, r, d);
  const lang = language(f.language, f.languageQuote, j, r, d);
  const lacks: Need[] = [];
  for (const n of f.mustHaves) {
    if (lacks.length < 3 && need(n, r, d) && !lacks.some((x) => fold(x.quote) === fold(n.quote) || shared(terms(x.need), terms(n.need)).length === terms(n.need).length)) lacks.push(n);
  }
  const out = v ? `${v} (${q(refusal || f.violatesQuote)})`
    : lv === 'too_junior' || lv === 'too_senior' ? `Too ${lv.slice(4)} (${q(f.levelQuote)})`
    : lang ? `Requires ${lang} (${q(f.languageQuote)})`
    : lacks.length >= 2 ? `Missing ${lacks.map((n) => `${n.need} (${q(n.quote)})`).join(', ')}` : '';
  return { out, levelFit: lv, lacks: lacks.map((n) => n.need) };
}

/** Shortens a long posting: drops boilerplate first, then keeps the opening and the requirements. */
export function excerpt(text: string, max: number) {
  if (text.length <= max) return text;
  const lines = parse(text).lines.filter((l) => l.sec !== 'boiler');
  const body = lines.map((l) => l.raw).join('\n');
  if (body.length <= max) return body;
  let at = 0;
  for (const l of lines) { if (l.sec === 'need') break; at += l.raw.length + 1; }
  const keep = Math.min(2400, Math.floor(max / 2));
  if (!at || at >= body.length || at + keep <= max) return body.slice(0, max);
  return body.slice(0, max - keep - 3) + '\n…\n' + body.slice(at, at + keep);
}
