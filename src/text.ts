import type { Pay } from './config';

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', ndash: '–', mdash: '—', bull: '•', rsquo: '’', lsquo: '‘', hellip: '…' };
export const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
  const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
});
export const htmlToText = (h: string) => decode(h
  .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<(br|\/p|\/div|\/li|\/tr|\/td|\/h\d|\/a|li)\b[^>]*>/gi, '\n')
  .replace(/<[^>]*>/g, ' ')).replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n[\s]*/g, '\n').trim();

/** Single-line, length-capped plain text with control and bidi characters removed. */
export const clean = (v: unknown, max = 200) => String(v ?? '')
  .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
/** Like clean, but cuts at a word boundary. */
export const clip = (v: unknown, max: number) => {
  const s = clean(v, 100000);
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1), i = cut.lastIndexOf(' ');
  return (i > max / 2 ? cut.slice(0, i) : cut).replace(/[\s,;:.\-–]+$/, '') + '…';
};
export const escHtml = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Neutralise spreadsheet formulas. */
export const escCell = (v: unknown) => { const s = String(v ?? ''); return /^[\s]*[=+\-@\t\r＝＋－＠]/.test(s) || /^[\t\r]/.test(s) ? "'" + s : s; };
export const safeUrl = (v: unknown) => { const s = String(v ?? '').trim(); return /^https?:\/\/[^\s"'<>\\`]+$/i.test(s) && s.length < 1000 ? s : ''; };

export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9+#]+/g, ' ').trim();
export const has = (hay: string, needle: string) => { const n = norm(needle); return !!n && (' ' + norm(hay) + ' ').indexOf(' ' + n + ' ') >= 0; };

/** Stable key for a posting link (no URL global in Apps Script). */
export function linkKey(url: string): string {
  const u = url.trim();
  let m = u.match(/linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^/?#]*-)?(\d{6,})/i) || u.match(/linkedin\.com.*[?&]currentJobId=(\d+)/i);
  if (m) return 'linkedin:' + m[1];
  m = u.match(/greenhouse\.io\/.*\/jobs\/(\d+)/i) || u.match(/[?&](?:gh_jid|token)=(\d{6,})/i);
  if (m && /greenhouse|gh_jid/i.test(u)) return 'greenhouse:' + m[1];
  m = u.match(/lever\.co\/[^/]+\/([0-9a-f-]{36})/i); if (m) return 'lever:' + m[1].toLowerCase();
  m = u.match(/ashbyhq\.com\/[^/]+\/([0-9a-f-]{36})/i) || u.match(/[?&]ashby_jid=([0-9a-f-]{36})/i); if (m) return 'ashby:' + m[1].toLowerCase();
  m = u.match(/^https?:\/\/(?:www\.)?([^/?#]+)([^?#]*)(?:\?([^#]*))?/i);
  if (!m) return '';
  const q = (m[3] || '').split('&').filter((p) => p && !/^(utm_|ref|refid|source|src|trk|tracking|gh_src|lever-|fbclid|gclid|mc_)/i.test(p)).sort();
  return (m[1] + m[2].replace(/\/+$/, '')).toLowerCase() + (q.length ? '?' + q.join('&') : '');
}

/** Approximate USD per unit, used only to compare pay. */
export const FX: Record<string, number> = { USD: 1, EUR: 1.1, GBP: 1.3, SGD: 0.75, INR: 0.012, AED: 0.272, THB: 0.029, CAD: 0.72, AUD: 0.66, CHF: 1.15, JPY: 0.0067, HKD: 0.128, SEK: 0.1, PLN: 0.26, MYR: 0.23, IDR: 0.000062, PHP: 0.017, BRL: 0.18, MXN: 0.055, DKK: 0.15, NOK: 0.095 };
let rates: Record<string, number> = FX;
export const setRates = (r?: Record<string, number>) => { rates = { ...FX, ...(r || {}) }; };
const PER = { year: 1, month: 12, hour: 2080 };
export const yearlyUsd = (amount: number, currency: string, period: Pay['period']) => (rates[currency] > 0 && typeof rates[currency] === 'number' ? amount * rates[currency] * PER[period] : null);

export function makePay(min: any, max: any, currency: any, interval: any): Pay | undefined {
  const lo = Number(min) || Number(max), hi = Number(max) || Number(min);
  if (!(lo > 0) || !currency) return undefined;
  const i = String(interval || 'year').toLowerCase();
  const period = /hour/.test(i) ? 'hour' : /month/.test(i) ? 'month' : /year|annual/.test(i) ? 'year' : null;
  return period ? { min: lo, max: hi, currency: String(currency).toUpperCase(), period } : undefined;
}
export const payLabel = (p?: Pay) => (p ? `${p.currency} ${p.min}${p.max !== p.min ? '-' + p.max : ''}/${p.period}` : '');

/** Conservative parser for ranges such as "$120,000 - $150,000" or "£90K–£110K". */
export function parsePay(text: string): Pay | undefined {
  const cur = '(USD|EUR|GBP|SGD|INR|AED|US\\$|S\\$|\\$|£|€|₹)';
  const n = '(\\d[\\d,]*(?:\\.\\d+)?)\\s?([kK])?';
  const m = text.match(new RegExp(`${cur}\\s?${n}\\s?(?:-|–|—|to)\\s?(?:${cur})?\\s?${n}(.{0,25})`));
  if (!m) return undefined;
  const map: Record<string, string> = { '$': 'USD', 'US$': 'USD', 'S$': 'SGD', '£': 'GBP', '€': 'EUR', '₹': 'INR' };
  const c = map[m[1]] || m[1];
  const val = (x: string, k?: string) => parseFloat(x.replace(/,/g, '')) * (k ? 1000 : 1);
  const lo = val(m[2], m[3] || m[6]), hi = val(m[5], m[6]);
  const tail = m[7].toLowerCase();
  const period = /^.{0,8}(hour|hr)/.test(tail) ? 'hour' : /^.{0,8}(month|\/mo)/.test(tail) ? 'month' : 'year';
  const y = yearlyUsd(hi, c, period) || 0;
  return hi >= lo && y >= 10000 && y <= 1500000 ? { min: lo, max: hi, currency: c, period } : undefined;
}
