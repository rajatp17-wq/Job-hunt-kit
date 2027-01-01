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
const loose = (s: string) => fold(s).split(' ').filter((w) => w.length > 2 && !/^(the|and|for|with|that|this|not|non|only|must|never|without|such|are|any|roles?|jobs?|positions?|compan(y|ies)|exclud\w*|avoid\w*|skip\w*|reject\w*|work|working|about|centred|centered|focused|related|type|kind|candidate|posting|stated|preferences?|products?|management|managers?|managing|experience|experienced|teams?|business(es)?|industry|industries|clearly|pure|purely|heavy|level|levels|below|above|years?|asked|asking|including|like|other|than|from|into|have|has|should|dont|large|big|small|new|based|side|senior|lead|tech|technology|firms?|startups?|organi[sz]ations?|where|when|which|who|their|them|these|those|sold|owning|building)$/.test(w)).map(stem);
const kwRe = (k: string) => { const f = fold(k); return f ? new RegExp(`(?:^| )${f.replace(/[+#]/g, '\\$&')}(?:s|es)?(?= |$)`, 'g') : null; };
const hits = (f: string, k: string) => { const re = kwRe(k); return re ? (f.match(re) || []).length : 0; };
/** Related terms accepted as evidence for an excluded keyword. */
const SYNONYMS = [
  'crypto|cryptocurrency|cryptocurrencies|cryptoasset|crypto asset|web3|web 3|blockchain|defi|stablecoin|stable coin|digital asset|on chain|onchain|bitcoin|ethereum|nft|smart contract|decentralized finance|decentralised finance',
  'gambling|igaming|i gaming|casino|sportsbook|sports betting|online betting|betting|wagering',
  'adtech|ad tech|advertising technology|programmatic advertising|ad network',
  'defence|defense|military|weapons',
  'tobacco|nicotine|vaping|e cigarette',
  'cannabis|marijuana',
  'adult content|pornography|adult entertainment',
  'fossil fuel|oil and gas|oil gas',
].map((g) => g.split('|'));
const kin = (k: string) => { const f = fold(k); return SYNONYMS.find((g) => g.some((x) => x === f || x + 's' === f)) || [k]; };
const kinHits = (f: string, ks: string[]) => ks.reduce((n, k) => n + hits(f, k), 0);
const names = (v: string, k: string) => { const a = fold(v), b = fold(k); return !!b && (hits(a, k) > 0 || (b.length >= 5 && a.split(' ').some((w) => w.indexOf(b) === 0))); };
const DEFINES = /\b(is|are|as|were|we're|we’re)\s+(an?|the|one of)\b|\b(leading|largest|company|startup|exchange|firm|industry|employer|contract(or)?|freelance|temporary|fixed[- ]term|on-?site|in[- ]office|commission)\b/i;
const CUE = /\b(exclud\w*|avoid\w*|skip\w*|reject\w*|never|no|not|don'?t|do not|only|must|except|without|rule out|filter out|deal[- ]?breaker\w*)\b/i;
const LEVELISH = /\b(too[_ ](junior|senior)|below|above|under|over)[- ]?(the )?(target )?level|too[_ ](junior|senior)|seniority|entry[- ]level|\b(junior|overqualified)\b/i;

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
  const family = (k: string) => (r.excludeKeywords.indexOf(k) >= 0 ? kin(k) : [k]);
  const named = kws.filter((k) => names(v, k));
  const kwHit = () => {
    const all: string[] = [];
    for (const k of kws) for (const x of family(k)) if (all.indexOf(x) < 0) all.push(x);
    const total = kinHits(d.lines.filter((l) => l.sec !== 'boiler').map((l) => l.f).join(' '), all);
    return named.concat(kws).find((k) => { const g = family(k); return kinHits(head, g) > 0 && (kinHits(q, g) > 0 || named.indexOf(k) >= 0); }) ||
      named.concat(kws).find((k) => kinHits(q, family(k)) > 0 && (total >= 2 || where.some((l) => DEFINES.test(clause(l, q)))));
  };
  if (named.length) return kwHit() || '';
  if (r.excludeKeywords.some((k) => kinHits(fold(v), kin(k)) > 0)) return kwHit() || '';
  if (/\b(no|lacks?|lacking|missing|without)\b[^,;]{0,30}\b(experience|background|knowledge|expertise)\b/i.test(v)) return '';
  // A free-text exclusion must trace back to the candidate's own stated exclusions and to the quote.
  const cues = (r.guidance + '\n' + r.scoringNotes).split(/(?<=[.;!?])\s+|\n+/).filter((s) => CUE.test(s));
  const vt = loose(v), qt = loose(inHead ? head : where.map((l) => clause(l, q)).join(' '));
  const src = cues.filter((s) => shared(vt, loose(s)).length);
  if (!src.length) return '';
  if (src.every((s) => kws.some((k) => names(s, k)))) {
    const own = src.some((s) => s.split(/,|\band\b/).some((c) => !kws.some((k) => names(c, k)) && shared(vt, loose(c)).length));
    if (!own) return kwHit() || '';
  }
  return shared(vt, qt).length ? clip(v, 80) : '';
}

// ---- level ----
const YRS = /(?<![\d.,])(\d{1,2}(?:\.\d)?)\s*(\+)?\s*(?:(?:-|–|—|to)\s*(\d{1,2})\s*\+?\s*)?\+?\s*(?:years?|yrs?)\b/gi;
interface Yrs { lo: number; hi: number; text: string }
function yearsIn(s: string): (Yrs & { at: number })[] {
  const out: (Yrs & { at: number })[] = [];
  s.replace(YRS, (m, a, _p, b, at) => { const lo = +a, hi = b && m.indexOf('+') < 0 ? +b : 0; if (lo <= 30 && (!b || (hi > lo && hi <= 40))) out.push({ lo, hi, text: m, at }); return m; });
  return out;
}
const BY_LEVEL = [0, 1, 3, 6, 8, 10, 12];
const targets = (r: Rules) => r.seniority.map((s) => LEVELS.indexOf(s)).filter((n) => n >= 0);
/** The candidate's years of experience, from the profile or the lowest target level. */
function experience(r: Rules) {
  const ys = yearsIn(r.profile).map((y) => y.hi || y.lo);
  if (ys.length) return Math.max(...ys);
  const t = targets(r);
  return t.length ? BY_LEVEL[Math.min(...t)] : 0;
}
/** The posting's headline experience requirement. */
function asked(d: Doc): Yrs | null {
  const all: Yrs[] = [];
  for (const l of d.lines) {
    if (l.sec === 'nice' || l.sec === 'boiler' || l.sec === 'duty') continue;
    for (const y of yearsIn(l.raw)) {
      const before = l.raw.slice(Math.max(0, y.at - 40), y.at), after = l.raw.slice(y.at + y.text.length, y.at + y.text.length + 60);
      if (/^\W*(ago|old|of (history|age|growth)|in business|running|warranty|anniversary)/i.test(after) || /(over|for|in|within|during) the (last|past|next)|last|past|next|up to|founded|history|kept|vest\w*|every/i.test(before)) continue;
      if (l.sec !== 'need' && !/experience|exp\b/i.test(before + after)) continue;
      all.push(y);
    }
  }
  if (!all.length) return null;
  // The largest figure is the overall ask; smaller ones are usually subsets.
  return all.reduce((a, b) => ((b.hi || b.lo) > (a.hi || a.lo) ? b : a));
}

function level(fit: string, quote: string, j: Job, r: Rules, d: Doc): { fit: string; quote: string } {
  const t = fold(j.title), lv = levelOf(j.title), ts = targets(r), exp = experience(r), y = asked(d);
  const low = ts.length ? Math.min(...ts) : -1, high = ts.length ? Math.max(...ts) : -1;
  const junior = (x: Yrs) => !!x.hi && exp - x.hi >= 4 && x.hi * 2 <= exp;
  if (y && junior(y) && !(lv >= 0 && low >= 0 && lv >= low)) return { fit: 'too_junior', quote: y.text };
  if (fit !== 'too_junior' && fit !== 'too_senior' && fit !== 'slightly_off') return { fit, quote };
  const inTitle = !!find(t, quote, 1);
  if (!inTitle && !find(d.f, quote)) return { fit: 'unknown', quote };
  if (fit === 'slightly_off') return { fit, quote };
  if (inTitle && lv >= 0 && ts.indexOf(lv) >= 0 && !/\b(senior|sr\.?) (staff|principal)\b/i.test(j.title)) return { fit: 'unknown', quote };
  // Labels describe the role. Correct a direction that contradicts the evidence.
  const qy = yearsIn(quote)[0];
  if (inTitle && lv >= 0 && low >= 0 && (lv < low || lv > high)) fit = lv < low ? 'too_junior' : 'too_senior';
  else if (qy && exp) {
    if (fit === 'too_senior' && (qy.hi ? qy.hi < exp : qy.lo <= exp - 3)) fit = 'too_junior';
    else if (fit === 'too_junior' && qy.lo > exp) fit = 'too_senior';
  }
  return { fit, quote };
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
const NEVER = /\b(seniority|senior[- ]level|staff[- ]level|principal[- ]level|level track|entry[- ]level|junior|senior staff|staff (pm|product|level|engineer)|director[- ]level|executive presence)\b|\b(communicat\w*|stakeholder\w*|collaborat\w*|leadership|ambiguity|ambiguous|problem[- ]solving|analytical|strategic thinking|influenc\w*|cross[- ]functional|interpersonal|attention to detail|detail[- ]oriented|self[- ]starter|fast[- ]paced|empathy|product sense|product taste|product judg(e)?ment|prioriti[sz]\w*|adaptab\w*|curiosity|passion|mindset|relocat\w*|based in|located in|on-?site|hybrid|time ?zones?)\b/i;
const DEGREE = /\b(degree|bachelor\w*|master'?s|masters|mba|b\.?tech|b\.?sc?|m\.?sc?|b\.?e\.?|undergraduate|graduate|university|diploma|phd|education)\b/i;
const NEG = /\b(no|not|never|without|lacks?|lacking|none|neither|nor|hasn'?t|haven'?t|hasn’t|haven’t|didn'?t|zero|limited|little|gaps?|missing|weak\w*|unfamiliar|cannot|can'?t|can’t|doesn'?t|doesn’t|don'?t|only)\b/i;
const DUTY = /^(you('ll|’ll| will)|own|drive|define|build|lead|manage|partner|collaborate|develop|deliver|work|create|ensure|support|design|identify|establish|shape|set|run|oversee|responsible for|help|champion|launch|improve)\b/i;
const NEEDY = /\b(experience|experienced|background|knowledge|track record|expertise|degree|certif\w*|licen[sc]\w*|proficien\w*|fluen\w*|familiar\w*|understanding|skilled|have (built|shipped|worked|led|managed)|you('ve|’ve| have))\b/i;
const COMFORT = /\b(comfortable|comfort with|willing\w*|eager|keen|interest(ed)? in|curious|enjoy\w*|excited|passion\w*|happy to|open to)\b/i;
const STRICT = /\b(mandatory|must|required|essential|non-negotiable|is a requirement)\b/i;

/** Professions, credentials and specialisms that can count without a stated gap: [in the requirement, in the profile, credential]. */
const TRADES: [RegExp, RegExp, boolean?][] = [
  [/\b(cpa|acca|aca|cima|chartered accountant|qualified accountant|chartered accountancy)\b/i, /\b(cpa|acca|aca|cima|accountant|accounting|chartered)\b/i, true],
  [/\bcfa\b|chartered financial analyst/i, /\bcfa\b|chartered financial analyst/i, true],
  [/\b(cams|qualified actuary|actuarial (qualification|exams?|credential)|frm)\b/i, /\b(cams|actuar\w*|frm)\b/i, true],
  [/\b(j\.?d\.?|ll\.?b|law degree|bar admission|admitted to the bar|qualified (lawyer|solicitor|attorney)|licen[sc]ed (lawyer|attorney)|practi[sc]ing (lawyer|attorney))\b/i, /\b(lawyer|attorney|solicitor|counsel|ll\.?b|j\.d|law|legal)\b/i, true],
  [/\b(m\.d\.|mbbs|medical degree|medical licen[sc]e|licen[sc]ed (physician|clinician|doctor)|board[- ]certified|practi[sc]ing physician)\b/i, /\b(physician|doctor|clinician|clinical|mbbs|m\.d|medical|medicine)\b/i, true],
  [/\b(registered nurse|nursing (licen[sc]e|degree)|licen[sc]ed nurse|pharm\.?d|licen[sc]ed pharmacist)\b/i, /\b(nurs\w*|pharmac\w*|clinical)\b/i, true],
  [/\b(security clearance|ts\/sci|top secret|sc clearance|dv clearance)\b/i, /\bclearance\b/i, true],
  [/\b(series (7|24|63|65|79)|professional engineer|pe licen[sc]e|chartered engineer|cissp|cisa|cism)\b/i, /\b(series \d+|professional engineer|chartered engineer|cissp|cisa|cism|security)\b/i, true],
  [/\b((hands-on|professional|prior|previous|background in|experience (in|as an?|with)) (software|backend|full[- ]?stack) (development|engineering|engineer|developer)(?! life ?cycle)|software (development|engineering) (experience|background)|as an? (software |backend |full[- ]?stack )?(engineer|developer)|(writing|shipping|wrote|write|ship)( and \w+)? (production )?code|production code|coding experience|programming experience)\b/i, /\b(software (engineer|developer|development|engineering)|developer|programmer|coding|wrote code|writing code|production code|full[- ]?stack|back[- ]?end|front[- ]?end|ex-engineer|former engineer|engineering background|was an engineer|as an? engineer)\b/i],
  [/\b(ci\/cd|continuous (integration|delivery|deployment)|devops|kubernetes|site reliability)\b/i, /\b(ci\/cd|continuous (integration|delivery|deployment)|devops|kubernetes|sre|site reliability|developer tools|devtools|infrastructure engineer\w*|platform engineer\w*|software engineer)\b/i],
  [/\b(management consulting|consulting experience|strategy consulting|(experience|background) (in|as an?) (management )?consult(ing|ant)|mckinsey|big ?4|big four|accenture)\b/i, /\b(consult\w*|mckinsey|bcg|bain|big ?4|big four|accenture|deloitte|kpmg|pwc)\b/i],
  [/\b(investment banking|private equity|equity research|trading desk|quantitative trad\w*)\b/i, /\b(investment bank\w*|private equity|equity research|trad(er|ing)|quant\w*)\b/i],
  [/\b(quota[- ]carrying|closing quota|enterprise sales|direct sales experience)\b/i, /\b(sales|quota|account executive|business development)\b/i],
  [/\b(clinical (experience|background|trials?)|practi[sc]ing clinician)\b/i, /\b(clinical|clinician|physician|nurs\w*|doctor)\b/i],
  [/\b(hardware engineering|mechanical engineering|semiconductor|chip design|embedded (systems|software|firmware))\b/i, /\b(hardware|mechanical|semiconductor|chip|embedded|firmware)\b/i],
];

const stripYears = (s: string) => s.replace(/(?:\b(?:at least|minimum(?: of)?|min\.?|over|more than)\s+)?\d{1,2}\s*\+?\s*(?:(?:-|–|—|to)\s*\d{1,2}\s*)?\+?\s*(?:years?|yrs?|y)['’]?(?:\s+(?:of\s+)?(?:(?:professional|relevant|total|overall|work|working|hands-on|prior|industry)\s+)*(?:experience|exp)\b)?(?:\s+(?:of|in|with|as|on|working (?:on|in|with)|owning|focused on|spent))?/gi, ' ')
  .replace(/^[\s,;:.\-–]+|[\s,;:.\-–]+$/g, '').replace(/\s+/g, ' ');
const sentencesOf = (s: string) => s.split(/(?<=[.;!?])\s+|\n+/).filter(Boolean);
const GAPWORDS = /^(no|not|never|without|lack|lacks|lacking|limited|little|has|hasnt|havent|missing|gap|gaps|known|processing|process|solution|system|tool|tooling|service|platform|technical|technology|complex|large|scale|multiple|across|environment|sold|business|businesses|professional|hands|pm|pms|familiarity|demonstrated|significant|meaningful|practical|understanding|including|such|least|minimum|total|overall|focused|specific|specifically|etc|similar|area|areas|company|companies|candidate|candidates|irrelevant|stated|mentioned|explicit|unclear|unknown|unspecified|evidence)$/;
const key = (s: string) => terms(s).filter((w) => !GAPWORDS.test(w) && !GAPWORDS.test(w + 's') && !GAPWORDS.test(w + 'ing'));
/** Terms of the gaps a profile states outright. */
const gapTerms = (r: Rules) => key(sentencesOf(r.profile).filter((b) => /\b(no|not|never|without|lacks?|lacking|hasn['’]?t|haven['’]?t)\b/i.test(b)).map((b) => b.slice(Math.max(0, b.search(/\b(no|not|never|without|lacks?|lacking|hasn|haven)/i)))).join(' '));

/** True when the requirement offers another option the candidate may meet. */
function alternative(c: string, hit: (s: string) => boolean, ok: (s: string) => boolean) {
  const body = c.replace(/^[^:]{0,50}:\s*/, '');
  if (!/\bor\b/i.test(body)) return false;
  if (/\bor (a |an |any )?(similar|related|equivalent|comparable|other|adjacent)\b/i.test(body)) return true;
  const parts = body.split(/,|\bor\b/i).map((x) => x.trim()).filter(Boolean);
  return parts.some((x) => !hit(x) && key(x).length > 0 && ok(x));
}

function reqLine(d: Doc, q: string, t: string[]) {
  return linesAt(d, q).find((l) => {
    if (l.sec === 'nice' || l.sec === 'boiler' || l.sec === 'duty') return false;
    const c = clause(l, q), body = c.replace(/^[-•*·–\s]+/, '');
    if (l.sec !== 'need' && (d.hasNeed ? !HARD.test(c) || !NEEDY.test(c) : DUTY.test(body) || !(NEEDY.test(c) || HARD.test(c)))) return false;
    const sub = c.split(/,\s*(?=(?:ideally|preferably|preferred)\b)|;\s*|\s+(?=(?:ideally|preferably)\b)/i).find((b) => shared(t, key(b)).length) || c;
    if (soft(sub) || /^\W*(preferred|ideally|bonus|nice)/i.test(l.raw)) return false;
    if (COMFORT.test(c) && !NEEDY.test(c) && !HARD.test(c)) return false;
    return true;
  });
}

const GENERIC = /^(0|1|zero|one|gtm|go|market|growth|roadmap|strategy|strategic|execution|launch|launching|end|experiment|experimentation|metric|metrics|data|driven|user|research|discovery|startup|scaling|b2b|b2c|saas|enterprise|consumer|customer|api|apis|ai|multi|international|global|region|initiative|mentor|mentoring|agile|sql|excel|analytic|analytics|develop|developing|deliver|delivering|delivery|ship|shipping|shipped|across|multiple|function|functional|impact|outcome|result|decision|making|problem|solve|solving|fast|paced|high|quality|excellent|ability|able|successful|success|independently|autonomy|self|motivated|passion|interest|curiosity|communication|written|verbal|english|fluency|fluent|technical|technically|engineering|engineer|design|partner|partnering|cross|senior|people|project|program|process|operational|operation|operations|financial|finance|technology|software|digital|online|mobile|web|internet|tech|led|facing|oriented|heavy|deep|depth|landscape|space|world|real|new|existing|various|different|several|many|more|most|least|time|spent|through|into|within|their|them|they|you|your|our|we|will|can|who|which|where|when|how|what|been|being|was|were|it|its|this|these|those|other|others|both|either|each|all|some|also|well|good|great|proven|demonstrated|established|track|ideally|preferably|including|include|includes|e|g|eg|ie|etc|via|per|up|out|over|under|between|about|than|then|so|if|but|not|do|does|doing|make|take|taking|bring|bringing|drive|driving|run|running|set|setting|define|defining|create|creating|identify|identifying|understand|know|learn|learning|help|helping|support|supporting|ensure|ensuring|improve|improving|measure|measuring|use|using|used|apply|applying|handle|handling|navigate|navigating|operate|operating|perform|performing)$/;
const specific = (s: string) => key(stripYears(s)).filter((w) => w.length > 2 && !GENERIC.test(w) && !GENERIC.test(w + 's') && !GENERIC.test(w + 'e') && !GENERIC.test(w + 'ing'));
const SPECIALIST = /\b(experience|background|expertise|knowledge|familiarity|track record|worked|working|\d+\s*\+?\s*(?:(?:-|–|to)\s*\d+\s*)?years?)\b/i;

/** True when a title names a specific field from the candidate's profile. */
export function titleSignal(title: string, r: Rules) {
  const own = key(r.titles.join(' '));
  const t = specific(title).filter((w) => own.indexOf(w) < 0 && !/^(lead|staff|principal|head|director|group|associat|specialist|owner|chief|junior|expert|officer|executiv|consult|analyst|remot|hybrid)$/.test(w));
  return shared(t, specific(sentencesOf(r.profile).filter((b) => !NEG.test(b)).join(' '))).length > 0;
}

/** Checks a claimed shortfall against a stated requirement. Returns the lowest requirements rating it supports. */
function shortfall(quote: string, r: Rules, d: Doc): number {
  const q = find(d.f, quote);
  if (!q || VISA_WORDS.test(quote)) return 2;
  const line = reqLine(d, q, key(quote));
  if (!line) return 2;
  const core = clause(line, q).split(/,\s*(?=(?:ideally|preferably)\b)|\s+(?=(?:ideally|preferably)\b)/i)[0];
  if (DEGREE.test(quote) || !SPECIALIST.test(core)) return 2;
  const mine = sentencesOf(r.profile).filter((b) => !NEG.test(b)).join(' ') + ' ' + r.titles.join(' ');
  const trade = TRADES.find(([re]) => re.test(core));
  if (trade) { const k = need({ need: core.match(trade[0])![0], quote, basis: 'distinct', proof: '' }, r, d); return k ? 0 : 2; }
  if (NEVER.test(quote)) return 2;
  const known = key(mine + ' ' + r.keywords.join(' ')), stated = gapTerms(r);
  const t = specific(quote);
  if (!t.length) return 2;
  const met = (x: string) => shared(key(x), known).length > 0;
  if (/\bor\b/i.test(core) && (/\bor (a |an |any )?(similar|related|equivalent|comparable|other|adjacent)\b/i.test(core) || core.replace(/^[^:]{0,50}:\s*/, '').split(/,|\bor\b/i).some((x) => met(x) && !shared(key(x), stated).length))) return 2;
  if (shared(t, stated).length) return 0;
  const hit = shared(t, known).length;
  return hit === 0 ? 0 : hit * 2 < t.length ? 1 : 2;
}

type Kept = { need: string; quote: string; hard: boolean; trade?: number };
function need(n: Need, r: Rules, d: Doc): Kept | null {
  const label = stripYears(n.need);
  if (!label || VISA_WORDS.test(label) || /\byears?\b/i.test(label)) return null;
  const t = key(label);
  if (!t.length) return null;
  const q = find(d.f, n.quote);
  if (!q) return null;
  const line = reqLine(d, q, t);
  if (!line) return null;
  const c = clause(line, q), after = line.raw.slice(line.raw.indexOf(c) + c.length, line.raw.indexOf(c) + c.length + 40);
  const core = c.split(/,\s*(?=(?:ideally|preferably)\b)|\s+(?=(?:ideally|preferably)\b)/i)[0];
  if (!shared(t, key(line.raw)).length) return null;
  const bits = sentencesOf([r.profile, r.guidance, r.scoringNotes].join('\n'));
  const mine = sentencesOf(r.profile).filter((b) => !NEG.test(b)).join(' ') + ' ' + r.titles.join(' ');
  const known = key(mine + ' ' + r.keywords.join(' '));
  const out = (hard: boolean, trade?: number): Kept => ({ need: clip(label, 70), quote: n.quote, hard, trade });

  const trade = TRADES.find(([re]) => { const m = core.match(re); return !!m && (re.test(label) || shared(t, key(m[0])).length > 0 || (re.test(n.quote) && shared(t, key(core)).length >= Math.min(2, t.length))); });
  if (trade) {
    const [re, has, cred] = trade;
    const body = core.replace(/^[^:]{0,50}:\s*/, '');
    const alt = body.split(/\bor\b/i);
    const other = alt.length > 1 && (/\bor (a |an |any )?(similar|related|equivalent|comparable|other|adjacent)\b/i.test(body) || alt.some((x, i) => { const near = (i ? x.split(/[,;.(]/)[0] : x.split(/[,;.(]/).pop()!); return !re.test(near) && /\b(product|business|design|marketing|operations|finance|strategy|analytics)\b/i.test(near) && near.trim().split(/\s+/).length < 8; }));
    if (has.test(mine) || other) return null;
    return out(!!cred || STRICT.test(core) || /^\W*(this is |it is |is )?(strictly )?(mandatory|required|essential|a must)/i.test(after), TRADES.indexOf(trade));
  }
  if (n.basis !== 'contradicted' || NEVER.test(label) || DEGREE.test(label)) return null;
  const prof = bits.join('\n'), p = find(fold(prof), n.proof);
  if (!p) return null;
  const bit = bits.find((b) => inside(fold(b), p)) || n.proof;
  if (!NEG.test(bit)) return null;
  const gap = key(n.proof), both = shared(t, gap);
  if (!both.length || !shared(both, key(core)).length) return null;
  if (alternative(core, (x) => shared(key(x), gap).length > 0, (x) => shared(key(x), known).length > 0)) return null;
  return out(false);
}

/** Removes gap notes that are irrelevant, echo an unsupported profile gap, or cite only preferred skills. */
function tidyGaps(gaps: string, r: Rules, d: Doc, lacks: string[]) {
  if (!gaps) return '';
  const stated = gapTerms(r), kept = key(lacks.join(' '));
  const nice = key(d.lines.filter((l) => l.sec === 'nice').map((l) => l.raw).join(' '));
  const firm = key(d.lines.filter((l) => l.sec === 'need').map((l) => l.raw).join(' '));
  const known = key(sentencesOf(r.profile).filter((b) => !NEG.test(b)).join(' '));
  const echoes = sentencesOf(r.profile).filter((b) => /\b(no|lacks?|without)\b/i.test(b)).map((b) => fold(b.slice(b.search(/\b(no|lacks?|without)\b/i))));
  return gaps.split(/;\s*|(?<=[.!?])\s+/).filter((g) => {
    if (/\b(not|isn['’]?t|aren['’]?t)\s+(strictly\s+|directly\s+|really\s+)?(relevant|required|applicable|needed|mandatory|a (blocker|requirement|must))\b|\birrelevant\b|\b(nice[- ]to[- ]have|preferred|bonus|optional)\b|^(none|n\/a|no (major |real |significant )?gaps?)\.?$/i.test(g)) return false;
    const t = key(g);
    if (shared(t, kept).length) return true;
    const fg = fold(g);
    if (shared(t, stated).length || (fg.length > 10 && echoes.some((e) => inside(e, fg)))) return false;
    const u = t.filter((w) => !shared([w], known).length);
    return !(d.hasNeed && shared(u, nice).length > shared(u, firm).length);
  }).join('; ').replace(/([.!?]);/g, '$1');
}

export interface Findings { violates: string; violatesQuote: string; levelFit: string; levelQuote: string; language: string; languageQuote: string; mustHaves: Need[]; reqQuote?: string; reqs?: number }

/** Keeps only findings backed by a verbatim quote from the posting. */
export function ground(f: Findings, j: Job, r: Rules, gaps = '') {
  const d = parse(j.description || ''), head = fold(`${j.title} | ${j.company} | ${j.location} | ${(j.tags || []).join(' ')}`);
  const q = (s: string) => `"${clip(s.replace(/^["“'‘\s]+|["”'’\s]+$/g, ''), 90)}"`;
  const refusal = visaFor(j, r) === 'needed' ? visaRefusal(j.description) : '';
  const asLevel = !!f.violates && LEVELISH.test(f.violates);
  const v = refusal ? 'No visa sponsorship' : f.violates && !asLevel ? exclusion(f.violates, f.violatesQuote, j, r, d, head) : '';
  const lv = asLevel && !/^too_/.test(f.levelFit) ? level(/senior|above|over/i.test(f.violates) && !/overqualified/i.test(f.violates) ? 'too_senior' : 'too_junior', f.violatesQuote, j, r, d) : level(f.levelFit, f.levelQuote, j, r, d);
  const lang = language(f.language, f.languageQuote, j, r, d);
  const lacks: Kept[] = [];
  for (const n of f.mustHaves) {
    const k = lacks.length < 3 ? need(n, r, d) : null;
    if (k && !lacks.some((x) => (k.trade !== undefined && x.trade === k.trade) || fold(x.quote) === fold(k.quote) || shared(key(x.need), key(k.need)).length === key(k.need).length)) lacks.push(k);
  }
  const listed = lacks.map((n) => n.need);
  const out = v ? `${v} (${q(refusal || f.violatesQuote)})`
    : lv.fit === 'too_junior' || lv.fit === 'too_senior' ? `Too ${lv.fit.slice(4)} (${q(lv.quote)})`
    : lang ? `Requires ${lang} (${q(f.languageQuote)})`
    : lacks.length >= 2 || lacks.some((n) => n.hard) ? `Missing ${lacks.map((n) => `${n.need} (${q(n.quote)})`).join(', ')}` : '';
  const floor = lacks.some((n) => n.trade !== undefined) ? 0 : lacks.length ? 1 : 3;
  let support = 2, why = '';
  if (!lacks.length && (f.reqs ?? 3) < 2) {
    // The model sometimes leaves the quote out but names the requirement elsewhere.
    const named = key(gaps + ' ' + f.mustHaves.map((n) => n.need).join(' '));
    const implied = named.length ? d.lines.filter((l) => l.sec === 'need' && shared(specific(l.raw), named).length >= Math.min(2, specific(l.raw).length || 2)).map((l) => l.raw) : [];
    for (const c of [f.reqQuote || ''].concat(f.mustHaves.map((n) => n.quote), implied)) {
      const s = c ? shortfall(c, r, d) : 2;
      if (s < support) { support = s; why = c; }
      if (c === f.reqQuote && s < 2) break;
    }
  }
  return { out, levelFit: lv.fit, lacks: listed, floor, support, why, gaps: tidyGaps(gaps, r, d, why ? listed.concat(why) : listed) };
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

/** True when the posting itself states the quoted words as a minimum requirement, not as a wish, a duty of others or legal text. */
export function isMust(j: Job, quote: string): boolean {
  const d = parse(j.description || ''), q = find(d.f, quote);
  return !!q && linesAt(d, q).some((l) => l.sec !== 'boiler' && l.sec !== 'nice' && !soft(clause(l, q)));
}
