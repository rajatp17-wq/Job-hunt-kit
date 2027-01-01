import type { AppNote, Briefing, Item } from './engine';
import { clean, escHtml as h, safeUrl } from './text';

export interface Mail { subject: string; text: string; html: string }

const facts = (i: Item) => [i.location, i.pay, i.unverified && 'unverified', i.change, i.miss && 'Miss: ' + i.miss].filter(Boolean).join(' · ');
const fit = (i: Item) => i.score === undefined ? '' : `Fit ${i.score}${i.chance ? ` · Chance ${i.chance}` : ''}`;
const itemText = (i: Item) => [`[${i.ref}] ${i.tier ? i.tier + ': ' : ''}${fit(i) ? fit(i) + ': ' : ''}${i.title} at ${i.company}`, facts(i), i.about, i.reason, i.gaps && 'Gaps: ' + i.gaps, safeUrl(i.url)].filter(Boolean).join('\n  ');
const itemHtml = (i: Item) => {
  const u = safeUrl(i.url), t = h(`${i.title} at ${i.company}`);
  return `<li>${i.tier || !fit(i) ? '' : h(fit(i)) + ' '}<b>${u ? `<a href="${h(u)}">${t}</a>` : t}</b> <small>${h(i.ref)}</small><br><small>${h(facts(i))}</small>` +
    [i.about, i.reason, i.gaps && 'Gaps: ' + i.gaps].filter(Boolean).map((x) => `<br>${h(x)}`).join('') + '</li>';
};

const CLOSE = 'Close calls (scored just under your bar)', REVIEW = 'Manual review required (no full posting found, so not scored)';
/** Dropped jobs as one line of counts. The Jobs tab has each one with its reason. */
const lostLine = (b: Briefing) => { const f = b.lost || {}, k = Object.keys(f).sort((x, y) => f[y] - f[x]), n = k.reduce((a, x) => a + f[x], 0); return n ? `${n} dropped: ${k.map((x) => `${f[x]} ${x}`).join(', ')}.` : ''; };

export function summary(b: Briefing) {
  const s = b.stats, f = b.filtered || {};
  const filtered = Object.keys(f).sort((x, y) => f[y] - f[x]).map((k) => `${f[k]} ${k}`).join(', ');
  return [`${s.sources} sources checked, ${s.alerts} alert emails${s.alerts ? '' : ' (waiting for alerts)'}, ${s.found} matching titles, ${s.fresh} new, ${s.scored} scored, cost $${s.usd.toFixed(3)}.`,
    s.searched ? `Searched the web for ${s.searched} posting(s) missing from the alert, and found ${s.located || 0}.` : '',
    s.checked ? `${s.checked} close call(s) got a second score from a stronger model.` : '',
    b.review?.length ? `${b.review.length + (b.reviewMore || 0)} need your review${b.reviewMore ? `, ${b.reviewMore} of them only in the Manual review tab` : ''}.` : '',
    b.waiting ? `${b.waiting} earlier job(s) still wait for your answer in the Manual review tab.` : '',
    lostLine(b) ? `${lostLine(b)}${b.jobsUrl ? ' Each one and its reason is in the Jobs tab:' : ''}` : '', lostLine(b) && b.jobsUrl || '',
    b.preview && filtered ? `Filtered out: ${filtered}.` : '',
    b.shadow ? 'Shadow mode: your tracker was not changed.' : '', b.more.length ? `${b.more.length} more matches available on request.` : '',
    b.cap ? `Cap reached (${b.cap}); ${s.queued} jobs wait in the queue.` : '', b.modelError || '', ...b.errors.map((e) => 'Problem: ' + e), b.next ? `Next run: ${b.next}` : ''].filter(Boolean);
}

const APP: Record<AppNote['result'], string> = { added: 'Added as Applied', updated: 'Moved to Applied', 'would add': 'Would add as Applied', 'would update': 'Would move to Applied', check: 'Please check' };
const appText = (a: AppNote) => `${APP[a.result]}: ${[a.title, a.company].filter(Boolean).join(' at ') || 'Unknown role'} (${a.via}, ${a.day})` + (a.why ? `. Not recorded: ${a.why}. Email: "${a.subject}"` : '');

export function renderMail(subject: string, lines: string[], b?: Briefing): Mail {
  const groups: [string, Item[]][] = b ? ['Strong', 'Okay', 'Worth a look'].map((t): [string, Item[]] => [t, b.picked.filter((i) => i.tier === t)]).concat([[REVIEW, b.review || []], [CLOSE, b.close || []], ['Scored but rejected', b.rejected || []], ['Not scored', b.unscored]]) : [];
  const shown = groups.filter((g) => g[1].length);
  const apps = (b?.applications || []).map(appText), AH = 'Applications from email';
  const foot = b ? summary(b).concat(b.picked.length || !b.preview ? [] : ['No matches in this sample.']) : [];
  return {
    subject: clean(subject, 150),
    text: [lines.join('\n'), ...shown.map(([t, l]) => `${t}\n${l.map(itemText).join('\n')}`), apps.length ? `${AH}\n${apps.join('\n')}` : '', foot.join('\n')].filter(Boolean).join('\n\n'),
    html: `<div style="font-family:sans-serif;line-height:1.4">${lines.map((l) => `<p>${/^https:\/\//.test(l) && safeUrl(l) ? `<a href="${h(l)}">${h(l)}</a>` : h(l)}</p>`).join('')}` +
      shown.map(([t, l]) => `<h3>${h(t)}</h3><ul>${l.map(itemHtml).join('')}</ul>`).join('') + (apps.length ? `<h3>${AH}</h3><ul>${apps.map((a) => `<li>${h(a)}</li>`).join('')}</ul>` : '') + foot.map((l) => `<p><small>${/^https:\/\//.test(l) && safeUrl(l) ? `<a href="${h(l)}">Open the Jobs tab</a>` : h(l)}</small></p>`).join('') + '</div>',
  };
}
export function renderBriefing(b: Briefing): Mail {
  const n = (b.review?.length || 0) + (b.reviewMore || 0), some = b.picked.length || n;
  const ask = n || b.waiting ? [`${n || b.waiting} job(s) need your answer. In the Manual review tab, pick Interested or Not for me, or paste the job description and the kit scores it.`, b.reviewUrl || ''].filter(Boolean) : [];
  return renderMail(some ? `Job kit: ${[b.picked.length && `${b.picked.length} role(s)`, n && `${n} to review`].filter(Boolean).join(', ')} for ${b.day}` : `Job kit: no new roles for ${b.day}`,
    (some || b.cap ? [] : ['The kit ran and found no new roles that fit.']).concat(ask, b.close?.length ? [`${b.close.length} close call${b.close.length === 1 ? ' is' : 's are'} listed below. Pick Interested in the Manual review tab to rescue one. Your answers teach the kit.`] : [], b.notes || []), b);
}
