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

const DROPPED = 'Dropped, and why', REVIEW = 'Manual review required (no full posting found, so not scored)';
const dropText = (i: Item) => `${i.title} at ${i.company}: ${i.reason || 'no reason recorded'}`;

export function summary(b: Briefing) {
  const s = b.stats, f = b.filtered || {};
  const filtered = Object.keys(f).sort((x, y) => f[y] - f[x]).map((k) => `${f[k]} ${k}`).join(', ');
  return [`${s.sources} sources checked, ${s.alerts} alert emails${s.alerts ? '' : ' (waiting for alerts)'}, ${s.found} matching titles, ${s.fresh} new, ${s.scored} scored, cost $${s.usd.toFixed(3)}.`,
    s.searched ? `Searched the web for ${s.searched} posting(s) missing from the alert, and found ${s.located || 0}.` : '',
    b.review?.length ? `${b.review.length + (b.reviewMore || 0)} need your review${b.reviewMore ? `, ${b.reviewMore} of them only in the Manual review tab` : ''}.` : '',
    b.waiting ? `${b.waiting} earlier job(s) still wait for your answer in the Manual review tab.` : '',
    b.dropped?.length ? `${b.dropped.length + (b.droppedMore || 0)} dropped${b.droppedMore ? `, ${b.droppedMore} of them only in the Jobs tab` : ''}.` : '',
    b.preview && filtered ? `Filtered out: ${filtered}.` : '',
    b.shadow ? 'Shadow mode: your tracker was not changed.' : '', b.more.length ? `${b.more.length} more matches available on request.` : '',
    b.cap ? `Cap reached (${b.cap}); ${s.queued} jobs wait in the queue.` : '', b.modelError || '', ...b.errors.map((e) => 'Problem: ' + e), b.next ? `Next run: ${b.next}` : ''].filter(Boolean);
}

const APP: Record<AppNote['result'], string> = { added: 'Added as Applied', updated: 'Moved to Applied', 'would add': 'Would add as Applied', 'would update': 'Would move to Applied', check: 'Please check' };
const appText = (a: AppNote) => `${APP[a.result]}: ${[a.title, a.company].filter(Boolean).join(' at ') || 'Unknown role'} (${a.via}, ${a.day})` + (a.why ? `. Not recorded: ${a.why}. Email: "${a.subject}"` : '');

export function renderMail(subject: string, lines: string[], b?: Briefing): Mail {
  const groups: [string, Item[]][] = b ? ['Strong', 'Okay', 'Worth a look'].map((t): [string, Item[]] => [t, b.picked.filter((i) => i.tier === t)]).concat([[REVIEW, b.review || []], ['Scored but rejected', b.rejected || []], ['Not scored', b.unscored]]) : [];
  const shown = groups.filter((g) => g[1].length);
  const apps = (b?.applications || []).map(appText), AH = 'Applications from email';
  const lost = b?.dropped || [];
  const foot = b ? summary(b).concat(b.picked.length || !b.preview ? [] : ['No matches in this sample.']) : [];
  return {
    subject: clean(subject, 150),
    text: [lines.join('\n'), ...shown.map(([t, l]) => `${t}\n${l.map(itemText).join('\n')}`), apps.length ? `${AH}\n${apps.join('\n')}` : '', lost.length ? `${DROPPED}\n${lost.map((i) => '- ' + dropText(i)).join('\n')}` : '', foot.join('\n')].filter(Boolean).join('\n\n'),
    html: `<div style="font-family:sans-serif;line-height:1.4">${lines.map((l) => `<p>${/^https:\/\//.test(l) && safeUrl(l) ? `<a href="${h(l)}">${h(l)}</a>` : h(l)}</p>`).join('')}` +
      shown.map(([t, l]) => `<h3>${h(t)}</h3><ul>${l.map(itemHtml).join('')}</ul>`).join('') + (apps.length ? `<h3>${AH}</h3><ul>${apps.map((a) => `<li>${h(a)}</li>`).join('')}</ul>` : '') + (lost.length ? `<h3>${h(DROPPED)}</h3><ul>${lost.map((i) => { const u = safeUrl(i.url), t = h(`${i.title} at ${i.company}`); return `<li><small>${u ? `<a href="${h(u)}">${t}</a>` : t}: ${h(i.reason || 'no reason recorded')}</small></li>`; }).join('')}</ul>` : '') + foot.map((l) => `<p><small>${h(l)}</small></p>`).join('') + '</div>',
  };
}
export function renderBriefing(b: Briefing): Mail {
  const n = (b.review?.length || 0) + (b.reviewMore || 0), some = b.picked.length || n;
  const ask = n || b.waiting ? [`${n || b.waiting} job(s) need your answer. In the Manual review tab, pick Interested or Not for me, or paste the job description and the kit scores it.`, b.reviewUrl || ''].filter(Boolean) : [];
  return renderMail(some ? `Job kit: ${[b.picked.length && `${b.picked.length} role(s)`, n && `${n} to review`].filter(Boolean).join(', ')} for ${b.day}` : `Job kit: no new roles for ${b.day}`,
    (some || b.cap ? [] : ['The kit ran and found no new roles that fit.']).concat(ask), b);
}
