import type { Job } from './config';
import { hasReq, inTracker, keysOf, nearCompany, nearTitle, reqIds, sameCompany } from './match';
import { addr, liJobs, type Email } from './sources';
import { clean, clip, decode, htmlToText, linkKey, norm, safeUrl } from './text';

/** An application confirmed by email. `doubt` says why it must not be written automatically. */
export interface Applied { id: string; at: number; day: string; company: string; title: string; location: string; url: string; req: string; via: string; subject: string; doubt?: string }
export interface Row { id: string; company: string; title: string; location: string; url: string; status: string; applied: string; source: string; open: boolean }
export type Plan = { act: 'add' } | { act: 'update'; row: Row } | { act: 'keep'; row: Row } | { act: 'flag'; why: string };

const ATS: [string, RegExp, string][] = [
  ['Greenhouse', /(^|\.)(greenhouse-mail\.io|greenhouse\.io)$/, 'greenhouse-mail.io greenhouse.io'],
  ['Ashby', /(^|\.)ashbyhq\.com$/, 'ashbyhq.com'],
  ['Lever', /(^|\.)lever\.co$/, 'lever.co'],
  ['Workday', /(^|\.)(myworkday\.com|workday\.com|myworkdayjobs\.com)$/, 'myworkday.com workday.com myworkdayjobs.com'],
  ['SmartRecruiters', /(^|\.)smartrecruiters\.com$/, 'smartrecruiters.com'],
  ['Rippling', /(^|\.)rippling\.com$/, 'rippling.com'],
];
/** Other hiring systems and job boards. Their mail is read like employer mail. */
const OTHER = /(^|\.)(workablemail\.com|workable\.com|teamtailor-mail\.com|teamtailor\.com|icims\.com|jobvite\.com|bamboohr\.com|recruitee(-mailbox)?\.com|successfactors\.(com|eu)|taleo\.net|breezy-mail\.com|personio\.(de|com)|pinpointhq\.com|keka\.com|darwinbox\.(in|com)|zohorecruit\.(com|in|eu)|freshteam\.com|indeed(email)?\.com|wellfound\.com|naukri\.com|iimjobs\.com|instahyre\.com|otta\.com|welcometothejungle\.com|jobsdb\.com|seek\.com(\.au)?|glassdoor\.com)$/;
const FREE = /^(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|aol|proton|protonmail|pm|gmx|rediffmail|zoho|yandex)\.(?:com?|[a-z]{2})(?:\.[a-z]{2})?$|^mail\.(?:com|ru)$/;

const PHRASES = ['thank you for applying', 'thanks for applying', 'thank you for your application', 'thanks for your application', 'application received',
  'received your application', 'application has been received', 'application was received', 'application submitted', 'application has been submitted',
  'application was submitted', 'application was sent', 'successfully applied', 'successfully submitted', 'application confirmation', 'thank you for submitting', 'we have your application'];
export function appliedQuery(sinceMs: number) {
  const from = ATS.map((a) => a[2]).join(' ').split(' ').map((d) => 'from:' + d);
  return `{${PHRASES.map((p) => `"${p}"`).concat(from, 'subject:application subject:applying').join(' ')}} -from:me -in:spam -in:chats after:${Math.floor(sinceMs / 1000)}`;
}

// ---- classification ----
const THANKS = String.raw`(?:many )?thank(?:s| you)(?: so much| very much| again)? for`;
const CONFIRM = new RegExp(String.raw`\b${THANKS} (?:applying|your (?:recent )?(?:job )?application|submitting (?:your|an|the) (?:job )?(?:application|candidacy|resume|résumé|cv|profile)|taking (?:the )?time to apply)\b` +
  String.raw`|\b(?:we(?:'ve| have)?|have|has|team has) (?:successfully |just |now )?(?:received|got|gotten) your (?:job )?(?:application|resume|résumé|cv|candidacy|candidature)\b` +
  String.raw`|\bapplication (?:[^.!?\n]{0,120}? )?(?:has been|was|is) (?:successfully |now )?(?:received|submitted|sent)\b` +
  String.raw`|\b(?:job )?application (?:successfully )?(?:received|submitted|confirmation|confirmed)\b|\b(?:received|receipt of) your (?:job )?application\b|\bconfirm(?:ing|ation of)? (?:the )?(?:receipt of )?your (?:job )?application\b` +
  String.raw`|\b(?:you(?:'ve| have)? )?successfully (?:applied|submitted your application)\b|\byou(?:'ve| have)? (?:just )?applied (?:for|to)\b|\bwe(?:'ve| have)? (?:got )?your application\b|\bgot your application\b`, 'i');
const INTEREST = new RegExp(String.raw`\b${THANKS} (?:your )?(?:interest|considering|expressing)`, 'i');
const REJECT = new RegExp([
  String.raw`\bunfortunately\b`, String.raw`\bregret(?:fully)?\b`, String.raw`\b(?:we(?:'re| are)|i(?:'m| am)) sorry\b|\bsorry to (?:inform|tell|say|let)`,
  String.raw`\b(?:not|won't|wont|cannot|can't|unable to|decided against|chosen not to|aren't|isn't|no longer)(?: be)?(?: able to)?(?: to)? (?:mov(?:e|ing)|go(?:ing)?|proceed(?:ing)?|progress(?:ing)?|tak(?:e|ing)|advanc(?:e|ing)|pursu(?:e|ing)|continu(?:e|ing)|consider(?:ing)?) (?:forward|ahead|further|on\b|with|your|you\b|it\b|this\b)`,
  String.raw`\b(?:not|won't|cannot|can't|unable to)(?: be)? (?:progress(?:ing)?|pursu(?:e|ing)|advanc(?:e|ing)|shortlist(?:ing)?|select(?:ing)?) (?:your|you\b)`,
  String.raw`\b(?:mov(?:e|ed|ing)|go(?:ing)?|gone|proceed(?:ing|ed)?|progress(?:ing)?) (?:forward |ahead |on )?with (?:other|another|a different|candidates|someone|an? (?:other|internal))`,
  String.raw`\b(?:pursu(?:e|ing)|selected|chosen|chose|hired) (?:other|another|a different|candidates whose|someone else)`,
  String.raw`\bother (?:candidates|applicants) (?:whose|who|that|with|more)`, String.raw`\b(?:more )?closely (?:match|align|fit)`,
  String.raw`\b(?:not|n't|haven't|hasn't|weren't|wasn't) (?:been )?(?:selected|shortlisted|successful|chosen|the (?:right|best) (?:fit|match)|a (?:good |strong |right )?(?:fit|match))\b|\bnot (?:a |the )?(?:right |best |good |ideal )?(?:fit|match)\b`,
  String.raw`\bunsuccessful\b|\b(?:has|have) (?:now )?been filled\b|\b(?:position|role|vacancy|job|opening) (?:is|has been) (?:now )?(?:closed|filled|cancel+ed|put on hold)\b|\bno longer (?:under consideration|being considered|considering|available|open)\b`,
  String.raw`\bwish(?:ing)? you (?:all )?(?:the (?:very )?best|(?:good |best of )?luck|(?:every |continued |much )?success)\b|\bbest of luck\b|\bgood luck (?:in|with) your\b`,
  String.raw`\b(?:after|following|upon) (?:a |our )?(?:careful|thorough|much|close) (?:review|consideration|thought|deliberation)\b|\bwe(?:'ve| have) (?:carefully )?(?:reviewed|considered) your (?:application|profile|background|resume|cv|experience)\b`,
  String.raw`\b(?:decided|chosen|elected|opted) (?:not|against)\b|\b(?:not|won't|unable to|cannot|can't)(?: be)?(?: able to)? (?:offer(?:ing)? you|invite|inviting|proceed|progress|shortlist|consider you)\b|\b(?:have|has|'ve) (?:now )?(?:filled|closed)\b|\b(?:filled|closed) (?:this|the) (?:role|position)`,
  String.raw`\bpaths (?:may |will )?cross\b|\b(?:it's|it is|this is) a no\b|\bnot (?:this time|at this time)\b|\b(?:future|other) (?:openings|opportunities|roles|positions|vacancies)\b|\bkeep an eye\b|\bapply again\b|\breapply\b|\b(?:in|with) your (?:job |career )?(?:search|hunt|future|endeavou?rs|career journey)\b|\b(?:although|while|though|despite) (?:we were |your )?(?:impressed|impressive|your (?:background|experience|qualifications|skills|profile))|\bimpressive,? (?:but|however)\b`,
  String.raw`\bdifficult decision\b|\bkeep (?:your|you) (?:(?:resume|cv|details|profile|application|information) )?(?:on file|in mind)\b|\bdecided (?:not|to (?:move|go|proceed|pursue|pass))\b`,
].join('|'), 'i');
/** Boilerplate in confirmations that only sounds like a rejection. */
const HARMLESS = /\b(?:respond|reply|get back|contact|reach out|provide|give|offer|acknowledge|answer)\w*\b[^.!?]{0,40}\b(?:each|every|all|individual|personal|feedback)|\b(?:each|every|all|individual\w*)\b[^.!?]{0,40}\b(?:respond|reply|feedback)/i;
/** Signs that the application is still being looked at. A bare thank-you without one is held for review. */
const PENDING = /\b(?:receiv\w*|receipt|submitted|submitting|reviews|reviewing|in touch|reach out|get back to you|contact you|be contacting|if (?:your|you(?:'re| are)?|there(?:'s| is)|we|selected|shortlisted)\b|got your|have your application|in our hands|(?:will|'ll|are|is|am|currently|now|to) (?:be |now |carefully |currently )?(?:review\w*|look\w*|consider\w*|assess\w*|evaluat\w*|go(?:ing)? through|screen\w*)|under (?:review|consideration)|being (?:reviewed|considered)|(?:will|'ll|shall|may) (?:be in touch|reach out|contact|get back|follow up|let you know|notify|update)|what(?:'s| happens| comes)? next|next steps?|hear (?:back )?from us|look(?:ing)? forward to (?:review|learn|get|read))\b/i;
const LATER = /\b(?:invit(?:e|ing|ation) (?:you )?(?:to|for) (?:an? |the )?(?:interview|call|chat|assessment|phone)|(?:schedule|book|arrange|set up) (?:an? |your |the )?(?:interview|call|chat|time|phone)|your availability|let (?:me|us) know (?:your|when|what time)|(?:complete|take) (?:the|an|this|our) (?:online )?(?:assessment|test|challenge)|pleased to (?:offer|invite|extend)|(?:would|'d) (?:love|like) to (?:invite|schedule|speak|chat|meet|move)|move (?:you )?forward (?:with you|to the next))\b/i;
const SKIP_SUBJECT = /^(?:re|fwd?|fw|aw|wg)\s*:|\b(?:password|passcode|verif(?:y|ication)|security code|one[- ]time|otp|confirm your (?:email|identity|account)|activate|reset|invitation|invited|referred|referral|interview|assessment|reminder|incomplete|unfinished|draft|complete your|finish your|continue your|keep track|still interested|don't forget|job alert|new jobs?|jobs for you|recommended|newsletter|webinar|talent (?:community|network|pool)|withdraw\w*|status update|update (?:on|regarding|about|to) your|regarding your application|application update|application status|decision)\b/i;
const SKIP_BODY = /\b(?:you(?:'ve| have)? (?:started|begun) (?:an|your) application|(?:complete|finish|continue) your application|application is (?:incomplete|not complete|still pending)|welcome to (?:our|the) [^.]{0,30}talent (?:community|network|pool)|you(?:'ve| have) been referred|invited you to apply)\b/i;
const JOBBY = /\b(?:job|role|position|vacancy|opening|career|careers|hiring|recruit\w*|talent|candidate|candidacy|candidature|resume|résumé|cv|employment|opportunit\w*|join(?:ing)? (?:us|our))\b/i;
const NOTJOB = /\b(?:loan|mortgage|credit card|debit card|bank account|account opening|visa application|passport|admission|scholarship|grant|insurance|policy|claim|rental|tenancy|lease|membership|refund|permit|licen[cs]e|reimbursement|leave application|course|university|college|fellowship application|accelerator|grant application|merchant account|kyc)\b/i;

const tidy = (s: string) => s.replace(/[\u200b-\u200f\u2060\ufeff\u00ad\u034f]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\r/g, '').replace(/[ \t\u00a0]+/g, ' ');
const sentences = (s: string) => s.replace(/([^.!?:;\n])\n(?=[a-z])/g, '$1 ').split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);

export function isRejection(text: string) {
  return sentences(text).some((s) => {
    const m = s.match(REJECT);
    if (!m) return false;
    // "If your application is unsuccessful, ..." and "Unfortunately we cannot reply to everyone" are normal in confirmations.
    const before = s.slice(0, m.index);
    if (/\b(?:if|should you|should we|in (?:the )?(?:event|case)|unless|whether)\b/i.test(before) && !/\b(?:we(?:'ve| have)? decided|regret)\b/i.test(s)) return false;
    if (/^(?:future|other|keep an eye|apply again|reapply)/i.test(m[0]) && /\b(?:if|should|unless|in the meantime|meanwhile|while you wait)\b/i.test(s)) return false;
    if (/unfortunately|sorry/i.test(m[0]) && HARMLESS.test(s)) return false;
    if (/\b(?:once|after|when|until|as soon as)\b[^.!?]{0,15}$/i.test(before) && /reviewed|considered/i.test(m[0])) return false;
    return true;
  });
}

// ---- sender ----
const base = (d: string) => { const p = d.toLowerCase().replace(/\.$/, '').split('.'); const n = p.length > 2 && /^(co|com|org|net|ac|gov|edu)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2 ? 3 : 2; return p.slice(-n).join('.'); };
/** True when Gmail verified that the mail really comes from the From domain. */
export function verified(auth: string | undefined, domain: string) {
  const a = (auth || '').toLowerCase().replace(/\([^)]*\)/g, ' ');
  if (!/^\s*mx\.google\.com\s*;/.test(a) || !domain) return false;
  const parts = a.split(';').map((p) => p.trim());
  const aligned = (d?: string) => !!d && base(d.replace(/^.*@/, '')) === base(domain);
  const dmarc = parts.find((p) => /^dmarc=/.test(p));
  if (dmarc && /^dmarc=pass\b/.test(dmarc)) { const f = dmarc.match(/header\.from=([^\s;]+)/); return !f || aligned(f[1]); }
  if (dmarc && /^dmarc=fail\b/.test(dmarc)) return false;
  return parts.some((p) => (/^dkim=pass\b/.test(p) && aligned((p.match(/header\.[di]=([^\s;]+)/) || [])[1])) || (/^spf=pass\b/.test(p) && aligned((p.match(/smtp\.mailfrom=([^\s;]+)/) || [])[1])));
}
const squash = (s: string) => norm(s).replace(/\b(inc|ltd|llc|limited|gmbh|pvt|private|corp|corporation|plc|the)\b/g, '').replace(/[^a-z0-9]/g, '');
/** True when an employer's sending domain plausibly belongs to the named company. */
export function ownsDomain(company: string, domain: string) {
  const names = [base(domain).split('.')[0]];
  const c = squash(company), first = squash(norm(company).split(' ')[0] || '');
  if (c.length < 2) return false;
  return names.some((n) => {
    const d = n.replace(/[^a-z0-9]/g, '');
    if (d.length < 2) return false;
    if (d === c) return true;
    const core = d.replace(/^(join|get|try|use|go|hello|team|work|life|careers|jobs|my|the)/, '').replace(/(group|careers?|jobs|hq|global|inc|corp|tech|app|hr|recruiting|recruitment|talent|mail|team)$/, '');
    if (core === c) return true;
    return (c.length >= 4 && (d.indexOf(c) === 0 || core.indexOf(c) === 0)) || (d.length >= 4 && c.indexOf(d) === 0) || (first.length >= 5 && d === first);
  });
}

// ---- extraction ----
const ROLE = /\b(?:manager|mgr|engineer|engineering manager|developer|designer|analyst|scientist|lead|leader|head|director|specialist|consultant|associate|architect|executive|officer|owner|intern|internship|trainee|apprentice|coordinator|co-ordinator|administrator|admin|representative|rep|strategist|researcher|writer|editor|accountant|recruiter|partner|president|vp|svp|avp|evp|chief|cto|cfo|coo|cpo|ceo|pm|apm|sde|swe|sre|qa|advisor|adviser|advisor|assistant|agent|technician|nurse|teacher|tutor|counsel|lawyer|attorney|paralegal|controller|auditor|actuary|underwriter|trader|banker|buyer|planner|marketer|operator|supervisor|generalist|expert|fellow|principal|producer|general manager|customer success|business development|programmer|tester|economist|statistician|counsel+or|therapist|physician|pharmacist|chef|driver|clerk|cashier|salesperson|ambassador|evangelist|advocate|member of technical staff|mts|copywriter|illustrator|animator|translator|instructor|coach|trainer|founder'?s office|chief of staff)\b/i;
const isRole = (s: string) => ROLE.test(s) && !/^(?:our|your|this|any|all|each|every|other|future|open|current|available)\b/i.test(s.trim());
const JUNK = /^(?:us|our\b.*|the (?:team|company|role|position|job|opportunity)|this\b.*|that\b.*|your\b.*|you|it|them|here|join\w*\b.*|work\w* (?:with|at|for)\b.*|be\b.*|a\b|an\b|one of\b.*|position|role|job|opportunity|opening|vacancy|career|careers|employment|application|team|company|hiring team|recruiting|recruitment|talent|hr|no-?reply|notifications?|greenhouse|lever|ashby|workday|smartrecruiters|rippling|linkedin|workable|teamtailor|indeed)$/i;

const REQ = String.raw`(?:[A-Z]{1,5}[-_ ]?)?\d{3,12}[A-Z]?(?:-\d{1,2})?`;
const REQ_LABEL = new RegExp(String.raw`\b(?:(?:job|req(?:uisition)?|posting|vacancy|position|reference|ref|opening|role)\s*(?:id|no\.?|number|code|#|ref(?:erence)?)|(?:job\s+)?(?:requisition|req)|id|ref)\s*(?:id)?\s*[:#.\-]?\s*#?\s*(${REQ})\b`, 'i');
const REQ_BARE = /\b((?:JR|REQ|REF|R|WD|JOB|P)-?\d{4,10}[A-Z]?)\b/;

function findReq(s: string) {
  const m = s.match(REQ_LABEL);
  if (m && !(/^(?:19|20)\d\d$/.test(m[1]) && !/id|req|ref/i.test(m[0]))) return m[1].toUpperCase();
  const b = s.match(REQ_BARE);
  return b ? b[1] : '';
}

const ABBR = /\b(sr|jr|mgr|dir|assoc|asst|exec|eng|spec|st|mr|ms|dr|no|inc|ltd|co|corp|intl|mktg|ops|tech|dev|mgmt|e\.g|i\.e|u\.s|u\.k)\./gi;
const mask = (s: string) => s.replace(ABBR, (m) => m.slice(0, -1) + '\u0001');
const unmask = (s: string) => s.replace(/\u0001/g, '.');
const X = String.raw`([^.!?\n;]{2,140}?)`;
const END = String.raw`(?=\s*(?:[.!?;\n]|$|,? and (?:we|our|i|you|are|is|am|for|look|looking|thank|thanks|taking|take|want|wanted|will|appreciate|appreciated|have|would|hope|wish|can't|cannot|the time|your|considering|showing|expressing|sharing|submitting|interest|in joining|to join|being)\b|, and\b| but\b|,? (?:has|have|was|is|were) (?:been|now|received|submitted|under|successfully|currently|being)|,? (?:which|where|we|we'll|we're|please|through|via|on linkedin|today|yesterday|recently)\b|,\s*(?:we|our|thank)|:))`;
const NOUN = String.raw`(?:role|position|job|opening|vacancy|opportunity|posting|req(?:uisition)?)`;
const ART = String.raw`(?:(?:the|our|this|an?|following|open|advertised) )*`;
const PRE = String.raw`(?:appl(?:y|ying|ied)|application|candidacy|candidature|interest(?:ed)?|resume|cv|résumé|submission)`;

const re = (s: string) => new RegExp(s, 'gi');
// Each returns [role, company] capture indexes.
const PATTERNS: [RegExp, number, number, boolean][] = [
  // "for the role of X at Y"
  [re(String.raw`\b${PRE}\b[^.!?\n]{0,25}?\b(?:for|to|in|as) ${ART}${NOUN}(?: of| as|:| -| –|,)? ${X}(?: (?:at|with|@) ${X})?${END}`), 1, 2, true],
  // "to Y for the X role" / "to Y for X"
  [re(String.raw`\b${PRE} (?:to|at|with) ${X},? for ${ART}(?:${NOUN}(?: of| as|:)? )?${X}(?: ${NOUN})?${END}`), 2, 1, false],
  // "for the X role at Y"
  [re(String.raw`\b${PRE}\b[^.!?\n]{0,25}?\b(?:for|to|in) ${ART}${X} ${NOUN}(?: (?:at|with|@|in|here at) ${X})?${END}`), 1, 2, true],
  // "for X at Y"
  [re(String.raw`\b${PRE} (?:for|to|as|in) ${ART}${X} (?:at|with|@) ${X}${END}`), 1, 2, false],
  // "for X"
  [re(String.raw`\b${PRE}(?:'s)? (?:for|as) ${ART}${X}${END}`), 1, 0, false],
  [re(String.raw`\b${PRE} (?:to|in) ${ART}${X}${END}`), 1, 0, false],
];
const COMPANY: RegExp[] = [
  re(String.raw`\b(?:appl(?:y|ying|ied)|application|interest(?:ed)?|candidacy) (?:to|at|with|in|for) (?:joining |working (?:at|for|with) |a (?:career|role|position|job) (?:at|with) |careers? (?:at|with) )?${X}(?:'s)?(?: careers?| team)?${END}`),
  re(String.raw`\b(?:join(?:ing)?|work(?:ing)? (?:at|with|for)|career (?:at|with|in)|considering|consideration of) ${X}(?: as (?:a|an|your) [^.!?\n]*)?${END}`),
];

function cleanRole(s: string, company = '') {
  let t = clean(unmask(s || ''), 200).replace(/^["'*\[<]+|["'*\]>,:;\s-]+$/g, '').replace(/^(?:the|our|a|an|following)\s+/i, '').replace(/\s+(?:role|position|job|opening|vacancy|opportunity|posting)$/i, '');
  t = t.replace(new RegExp(String.raw`\s*[(\[]\s*(?:(?:job|req\w*|posting|ref\w*|position)\s*)?(?:id|no\.?|number|code|#)?\s*[:#.]?\s*${REQ}\s*[)\]]`, 'i'), '')
    .replace(new RegExp(String.raw`\s*[-–,:|]?\s*(?:job|req\w*|ref\w*)\s*(?:id|no\.?|number|#)?\s*[:#]?\s*${REQ}\s*$`, 'i'), '')
    .replace(new RegExp(String.raw`^${REQ_BARE.source}\s*[-–:|]?\s*`), '').replace(new RegExp(String.raw`\s*[-–:|]?\s*${REQ_BARE.source}$`), '').trim();
  if (company) {
    const c = company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(String.raw`\s+(?:at|with|@)\s+${c}$`, 'i'), '').replace(new RegExp(String.raw`^${c}\s*[-–:|]\s*|\s*[-–|]\s*${c}$`, 'i'), '');
  }
  t = t.replace(/["'*]+/g, (m) => (m === "'" ? m : '')).replace(/[\s,:;\-–|]+$/, '').trim();
  if (t.length < 3 || t.length > 120 || JUNK.test(t) || /https?:|@/.test(t) || t.split(' ').length > 16) return '';
  if (/^(?:this|that|these|your|our|my|any|all|such|future|other|similar|open|current|above|said|same|being|becoming|joining|working|considering|taking|learning|exploring|employment|career|opportunities|roles|positions|jobs)\b/i.test(t)) return '';
  if (/\b(?:we|you|your|will|thank|thanks|please|received|reviewing)\b/i.test(t)) return '';
  return t;
}
function cleanCompany(s: string) {
  let t = clean(unmask(s || ''), 120).split(/\s+[\/|]\s+(?=[^\x00-\x7f])/)[0];
  t = t.replace(/^["'*\[]+|["'*\]!,.:;\s-]+$/g, '').replace(/^(?:the team at|team|joining|working (?:at|with|for))\s+/i, '')
    .replace(/(?:'s)?(?:\s*[-–|,]?\s*)(?:\b(?:hiring|recruiting|recruitment|talent(?: acquisition)?|people|hr|human resources|careers?|jobs|ta|global|university|campus)\b(?:\s*(?:&|and)\s*\w+)?)*(?:\s+(?:team|department|dept|group team|notifications?|no-?reply|workday|portal|system))?$/i, (m) => (m.trim() && !/^\s*global$/i.test(m) ? '' : m))
    .replace(/^the\s+(?=.+\bteam$)/i, '').replace(/\s+(?:via|on behalf of|from|powered by)\s+.*$/i, '').replace(/[\s,:;\-–|@]+$/, '').trim();
  if (t.length < 2 || t.length > 60 || JUNK.test(t) || /https?:|@/.test(t) || t.split(' ').length > 6) return '';
  if (/^(?:this|that|these|your|our|my|any|all|a|an|one|future|other|being|becoming|joining|working|considering|taking|learning|exploring|employment|opportunities|roles|positions|jobs|no.?reply|do.?not.?reply|mail|info|admin|system|support)\b/i.test(t)) return '';
  if (/\b(?:we|you|your|will|thank|thanks|please|received|us|me|who|what|how)\b/i.test(t)) return '';
  return t;
}
const each = (r: RegExp, s: string) => { const out: RegExpExecArray[] = []; r.lastIndex = 0; let m; while ((m = r.exec(s)) && out.length < 6) { out.push(m); r.lastIndex = m.index + 1; } return out; };

function senderName(from: string) {
  const m = from.match(/^\s*"?([^"<]*?)"?\s*</);
  return m ? cleanCompany(tidy(m[1]).replace(/\s*[\(\[].*$/, '').replace(/^.*\s(?:at|from|@)\s+(?=\S)/i, '')) : '';
}

const POSTING: RegExp[] = [
  /https?:\/\/(?:job-boards|boards)(?:\.eu)?\.greenhouse\.io\/[\w.-]+\/jobs\/\d+/i,
  /https?:\/\/jobs(?:\.eu)?\.lever\.co\/[\w.-]+\/[0-9a-f-]{36}/i,
  /https?:\/\/jobs\.ashbyhq\.com\/[\w.%-]+\/[0-9a-f-]{36}/i,
  /https?:\/\/[\w-]+\.wd\d+\.myworkdayjobs\.com\/(?:[\w-]+\/)*?job\/[^\s"'<>?#)\]]+/i,
  /https?:\/\/(?:jobs|careers)\.smartrecruiters\.com\/[\w-]+\/\d{6,}[\w-]*/i,
  /https?:\/\/ats\.rippling\.com\/(?:[\w-]+\/)?[\w-]+\/jobs\/[0-9a-f-]{36}/i,
  /https?:\/\/(?:www\.)?linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[\w%-]*-)?\d{6,}/i,
];
function posting(e: Email, domain: string) {
  const all = decode(e.html + '\n' + e.text).slice(0, 200000);
  for (const r of POSTING) {
    const m = all.match(r);
    if (m) { const k = linkKey(m[0]); return k.indexOf('linkedin:') === 0 ? `https://www.linkedin.com/jobs/view/${k.slice(9)}/` : safeUrl(m[0].replace(/[.,]+$/, '')); }
  }
  const links = all.match(/https:\/\/[^\s"'<>)\]]+/g) || [];
  for (const l of links) {
    const m = l.match(/^https:\/\/([^/?#]+)(\/[^?#]*)?(\?[^#]*)?/i);
    if (!m || base(m[1]) !== base(domain)) continue;
    const path = m[2] || '', gh = (m[3] || '').match(/[?&](gh_jid=\d{6,}|ashby_jid=[0-9a-f-]{36})/i);
    if (/unsub|withdraw|token|login|signin|candidate|profile|account|apply|privacy|confirm|verify/i.test(path)) continue;
    if (gh) return safeUrl(`https://${m[1]}${path}?${gh[1]}`);
    if (/\/(?:jobs?|careers?|positions?|openings?|vacanc(?:y|ies))\/(?:[\w%-]+\/)*[\w%-]*\d{4,}[\w%-]*\/?$/i.test(path)) return safeUrl(`https://${m[1]}${path}`);
  }
  return '';
}

function linkedIn(e: Email, out: Applied, body: string): Applied | null {
  const m = (out.subject + '\n' + body.slice(0, 800)).match(/your application (?:was|has been) (?:sent|submitted) to ([^\n]+)/i);
  if (!m) return null;
  const company = clean(m[1].replace(/[!.\s]+$/, ''), 100);
  const head = (s: string) => s.split(/now,? take these next steps|similar jobs|more jobs|jobs you may|top job picks|other jobs|people also|recommended jobs|view similar/i)[0];
  const cut: Email = { ...e, text: head(tidy(e.text)), html: head(e.html) };
  const cards = liJobs(cut);
  const card = cards.find((j) => sameCompany(j.company, company));
  out.company = company; out.via = 'LinkedIn';
  if (card) {
    Object.assign(out, { title: clean(card.title, 150), location: clean(card.location.replace(/\s*\((?:on-?site|hybrid|remote)\)\s*$/i, ''), 100), url: card.url });
    return out;
  }
  // Some layouts put the link before the card or omit it.
  const lines = head(body).split('\n').map((l) => l.trim()).filter((l) => l && !/https?:/.test(l));
  const i = lines.findIndex((l, n) => n > 0 && sameCompany(l.split(/\s+[·•]\s+/)[0], company) && !/application/i.test(lines[n - 1]));
  if (i > 0) {
    out.title = clean(lines[i - 1], 150);
    out.location = clean((lines[i].split(/\s+[·•]\s+/)[1] || '').replace(/\s*\((?:on-?site|hybrid|remote)\)\s*$/i, ''), 100);
    const k = head(e.text + e.html).match(/linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^/?\s"']*-)?(\d{6,})/i);
    if (k) out.url = `https://www.linkedin.com/jobs/view/${k[1]}/`;
  }
  return out;
}

/** Reads one email. Returns null unless it confirms a submitted job application. */
export function parseApplied(e: Email, day: string): Applied | null {
  const from = addr(e.from), domain = from.split('@')[1] || '';
  const subject = clean(tidy(e.subject || ''), 250);
  if (!domain || SKIP_SUBJECT.test(subject)) return null;
  const plain = tidy(e.text || '').trim(), rich = e.html ? tidy(htmlToText(e.html.slice(0, 200000))) : '';
  const body = (plain.length > 80 || !rich ? plain : rich).slice(0, 8000);
  const out: Applied = { id: e.id, at: e.at || 0, day, company: '', title: '', location: '', url: '', req: '', via: '', subject: clip(subject, 120) };
  const trust = (a: Applied, sure = true) => { if (!a.doubt && !verified(e.auth, domain)) a.doubt = 'sender could not be verified'; if (!a.doubt && !sure) a.doubt = 'not clearly a confirmation'; return a; };

  if (/(^|\.)linkedin\.com$/.test(domain)) {
    if (!/^jobs-noreply@/.test(from) || /viewed|update|no longer|similar|new jobs/i.test(subject)) return null;
    const a = linkedIn(e, out, body);
    return a && trust(a);
  }
  const ats = ATS.find((a) => a[1].test(domain)), other = OTHER.test(domain);
  const text = `${subject}\n${body}`;
  const lead = `${subject}\n${body.slice(0, 2500)}`;
  const firm = CONFIRM.test(lead);
  if (!firm && !(ats && INTEREST.test(lead) && /\b(?:application|applied|applying|candidacy|resume|cv)\b/i.test(lead))) return null;
  if (isRejection(text) || isRejection(rich.slice(0, 8000)) || LATER.test(lead) || SKIP_BODY.test(lead)) return null;
  if (!ats && !other) {
    const careers = /(?:^|[.@+-])(?:careers?|jobs?|recruit\w*|talent|hiring|hr|people)(?:[.@+-]|$)/i.test(from) || /\.jobs$/.test(domain);
    if (!careers && (NOTJOB.test(subject) || !JOBBY.test(lead) || (NOTJOB.test(body.slice(0, 400)) && !/\b(?:job|position|role|recruit\w*|hiring|candidate|resume|cv)\b/i.test(lead)))) return null;
  }
  out.via = ats ? ats[0] : 'Employer email';

  const bare = (s: string) => s.replace(new RegExp(String.raw`\s*[(\[]\s*(?:(?:job|req\w*|posting|ref\w*|position|vacancy)\s*)?(?:id|no\.?|number|code|#)?\s*[:#.]?\s*${REQ}\s*[)\]]`, 'gi'), '');
  const flat = mask(`${bare(subject)}\n${bare(body.slice(0, 3000)).replace(/<?https?:\/\/\S+>?/g, '').replace(/\*+/g, '').replace(/([^.!?:;\n])\n(?=[a-z(])/g, '$1 ')}`);
  const name = senderName(e.from);
  let company = '', title = '';
  const known = (c: string) => !!c && ((!!name && sameCompany(c, name)) || (!ats && !other && ownsDomain(c, domain)));

  // "Thank you for your application with Acme - Senior Analyst" or "Acme | Application received for Analyst"
  const subj = mask(bare(subject));
  const dash = subj.match(/^(.*?\b(?:appl(?:ying|ication)|applied)\b.*?\b(?:to|at|with|for)\s+)(.+?)\s+[-–—|:]\s+(.+)$/i);
  if (dash) {
    const l = cleanCompany(dash[2]), r = cleanRole(dash[3], l);
    if (l && r && !isRole(l) && (isRole(r) || known(l))) { company = l; title = r; }
    else if (isRole(dash[2]) && cleanCompany(dash[3]) && (known(cleanCompany(dash[3])) || !isRole(dash[3]))) { title = cleanRole(dash[2]); company = cleanCompany(dash[3]); }
  }
  const pre = subj.match(/^(.{2,60}?)\s*(?:[-–—|:]|\s[-–—])\s*(.*(?:appl|candid).*)$/i);
  if (!company && pre && !/appl|thank|receiv|confirm|success|congrat|hello|hi\b|welcome|update/i.test(pre[1])) {
    if (isRole(pre[1]) && !known(pre[1])) title = title || cleanRole(pre[1]); else company = cleanCompany(pre[1]);
  }
  const post = subj.match(/^(?:(?:job )?application (?:received|submitted|confirmation|confirmed)|thank(?:s| you) for (?:applying|your application))[!.]?\s*[-–—|:]\s*(.+)$/i);
  if (post) {
    const bits = post[1].split(/\s+[-–—|]\s+|\s+at\s+/i);
    for (const b of bits.length > 2 && isRole(bits[0]) ? [bits.slice(0, -1).join(' - '), bits[bits.length - 1]] : bits) {
      if (isRole(b) && !known(b)) title = title || cleanRole(b); else company = company || cleanCompany(b);
    }
  }

  const lab = (k: string) => { const m = body.match(new RegExp(String.raw`(?:^|\n)\s*(?:${k})\s*(?::|-)\s*\n?\s*([^\n]{2,120})`, 'i')); return m ? m[1].trim() : ''; };
  const below = body.match(/(?:following|this|below) (?:position|role|job|opening|vacancy|requisition)s?\s*:?\s*\n+\s*([^\n]{3,120})/i);
  if (!title && below && isRole(below[1])) title = cleanRole(below[1]);
  title = title || cleanRole(lab('job title|position title|position applied(?: for)?|role applied(?: for)?|job applied(?: for)?|applied for|position|role|job|requisition|job requisition|vacancy|opening'));
  company = company || cleanCompany(lab('company|company name|employer|organi[sz]ation'));
  out.location = clean(lab('job location|location'), 80);

  const scope = dash && title ? flat.slice(subj.length) : flat;
  for (const [r, ti, ci, strong] of PATTERNS) {
    if (title && company) break;
    for (const m of each(r, scope)) {
      const c = ci && m[ci] ? cleanCompany(m[ci]) : '';
      let t = cleanRole(m[ti], c || company || name);
      if (t && (known(t) || (company && sameCompany(t, company)))) t = '';
      if (t && !isRole(t) && !(strong && /^[A-Z(\[]/.test(t) && t.split(' ').length <= 10 && !/\b(?:for|in|to|of|with|at)$/i.test(t) && !/^(?:job|career|work|open|new|exciting|great)\b/i.test(t))) t = '';
      if (!t) continue;
      title = title || t;
      if (!company && c && (!isRole(c) || known(c))) company = c;
      break;
    }
  }
  if (!company) {
    for (const r of COMPANY) {
      for (const m of each(r, scope)) {
        const raw = unmask(m[1]).replace(/\s+for\s+(?:the|our|a|an)\b.*$/i, '');
        const c = cleanCompany(raw);
        if (c && (known(c) || (!isRole(c) && /^[A-Z0-9]|[a-z][A-Z]/.test(c)))) { company = c; break; }
      }
      if (company) break;
    }
  }
  if (title) title = cleanRole(title, company || name);
  if (!company && name && (ats || other || ownsDomain(name, domain))) company = name;

  if (!company && !other && (!ats || ats[0] === 'Workday')) {
    // Fall back to the sender's own domain or Workday tenant.
    const slug = (ats ? from.split('@')[0] : base(domain).split('.')[0]).replace(/[^a-z]/gi, '');
    if (slug.length >= 3 && !/^(?:noreply|donotreply|workday|notification|careers|jobs|hr|mail|email|recruiting)$/i.test(slug)) company = slug[0].toUpperCase() + slug.slice(1);
  }
  out.company = company; out.title = title;
  out.url = posting(e, domain);
  out.req = findReq(subject) || findReq(body.slice(0, 3000).replace(/https?:\/\/\S+/g, '')) || (out.url.match(/_((?:JR|R|REQ|REF)-?\d{4,}[A-Z]?)(?:-\d+)?$/i) || ['', ''])[1];
  if (FREE.test(domain)) out.doubt = 'unclear sender (personal email address)';
  else if (!company) out.doubt = 'company not found';
  else if (!ats && !other && !ownsDomain(company, domain) && !(name && ownsDomain(name, domain) && nearCompany(name, company))) out.doubt = `unclear sender (${clip(domain, 50)})`;
  return trust(out, PENDING.test(lead));
}

// ---- planning ----
const DAY = 864e5;
export const asJob = (a: Applied): Job => ({ id: 'email:' + a.id, source: a.via, title: a.title, company: a.company, location: a.location, url: a.url, verified: true });
/** Title as stored, keeping the requisition id so later mail and scans can match it. */
export const rowTitle = (a: Applied) => (a.req && !hasReq({ title: '', url: a.url }, a.req) ? `${a.title} (req ${a.req})` : a.title);
const ident = (a: Applied) => ({ id: 'email:' + a.id, company: a.company, title: rowTitle(a), location: '', url: a.url });

function byId(a: Applied, r: { id: string; title: string; url: string; company: string; aliases?: string[] }) {
  const k = linkKey(a.url);
  if (k && (keysOf(r).indexOf(k) >= 0 || (/^(linkedin|greenhouse):/.test(k) && r.title.indexOf(k.split(':')[1]) >= 0))) return true;
  return !!a.req && (sameCompany(a.company, r.company) || nearCompany(a.company, r.company)) && hasReq(r, a.req);
}
const clash = (a: Applied, r: Row) => {
  if (a.req) { const ids = reqIds({ title: r.title, url: '' }); if (ids.length && !hasReq(r, a.req)) return true; }
  const x = linkKey(a.url), y = linkKey(r.url), s = x.split(':')[0];
  return !!x && !!y && x !== y && /^(greenhouse|lever|ashby)$/.test(s) && y.split(':')[0] === s;
};
export const sameApplied = (a: Applied, j: Pick<Job, 'id' | 'title' | 'company' | 'location' | 'url' | 'aliases'>) =>
  byId(a, j) || (!(a.req && reqIds({ title: j.title, url: '' }).length) && inTracker({ ...j, location: '' }, { ...ident(a), id: 'tracker:email' }));

const recent = (r: Row, a: Applied) => { const t = Date.parse(r.applied); return isFinite(t) && Math.abs(t - a.at) < 3 * DAY; };

/** Decides what one confirmation should do to the tracker. */
export function plan(a: Applied, rows: Row[]): Plan {
  if (a.doubt) return { act: 'flag', why: a.doubt };
  const pick = (hits: Row[]): Plan => {
    if (hits.length > 1) return { act: 'flag', why: `${hits.length} tracker rows match` };
    const r = hits[0];
    if (r.open) return { act: 'update', row: r };
    return r.status ? { act: 'keep', row: r } : { act: 'flag', why: 'matching tracker row has no status' };
  };
  const ids = rows.filter((r) => byId(a, r));
  if (ids.length) return pick(ids);
  const mine = rows.filter((r) => sameCompany(a.company, r.company) && !clash(a, r));
  if (!a.title) {
    const done = mine.filter((r) => !r.open && recent(r, a));
    if (done.length === 1 && !mine.some((r) => r.open)) return { act: 'keep', row: done[0] };
    return { act: 'flag', why: 'no role title in the email' };
  }
  const me = ident(a);
  const hits = mine.filter((r) => inTracker(me, { ...r, location: '' }));
  if (hits.length) return pick(hits);
  const near = mine.filter((r) => (r.open || recent(r, a) || !r.status) && nearTitle(a.title, r.title));
  if (near.length) return { act: 'flag', why: `may be the tracked role "${clip(near[0].title || 'untitled', 60)}"` };
  // LinkedIn and the employer sometimes name the same role differently.
  const twin = mine.find((r) => recent(r, a) && /email/i.test(r.source) && /linkedin/i.test(r.source) !== (a.via === 'LinkedIn'));
  if (twin) return { act: 'flag', why: `may be the same application as "${clip(twin.title, 60)}"` };
  const kin = rows.find((r) => nearCompany(a.company, r.company) && (r.open || recent(r, a)) && nearTitle(a.title, r.title));
  if (kin) return { act: 'flag', why: `may be the tracked role at "${clip(kin.company, 50)}"` };
  return { act: 'add' };
}
