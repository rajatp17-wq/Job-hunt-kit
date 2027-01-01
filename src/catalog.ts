import type { Req } from './sources';

/** Keeps the models current that the kit picks: one cheap and one strong model per company. A newer model of the same family can take their place.
 * Fixed rules decide, never an AI, so the outcome can be explained and repeated. */
export interface Listed { id: string; name?: string; at?: number; efforts?: string[]; retires?: number; aliases?: string[]; inPrice?: number; outPrice?: number }
export interface Model { model: string; name: string; effort: string; inPrice: number; outPrice: number }
/** `was` is the model the kit shipped with. `prev` is what this one replaced, for undo. */
export interface Swap extends Model { was: string; prev?: Swap; at: number }
export type Role = 'cheap' | 'strong';
export interface Offer extends Model { slot: Role; from: string; times: number }
export interface Entry { at: number; swap: Record<string, Swap>; extra: (Model & { id: string; hint: string; levels?: string[] })[]; gone: string[]; levels: Record<string, string[]>; no: Record<string, number>; offers: Offer[] }
export type Catalog = Record<string, Entry>;
export const DAY = 864e5, SOON = 30 * DAY, MAX_RISE = 1.5;

let now: Catalog = {};
export const useCatalog = (c: Catalog | null) => { now = c || {}; };
export const entry = (p: string): Entry | undefined => now[p];
/** The model that took the place of one written in this code, for the web searches. */
export const live = (model: string) => { for (const p in now) for (const s in now[p].swap) if (now[p].swap[s].was === model) return now[p].swap[s].model; return model; };

const get = (url: string, headers: Record<string, string>): Req => ({ url, headers });
const LIST: Record<string, (key: string) => Req> = {
  grok: (k) => get('https://api.grok.com/v1/language-models', { Authorization: 'Bearer ' + k }),
  claude: (k) => get('https://api.anthropic.com/v1/models?limit=100', { 'x-api-key': k, 'anthropic-version': '2026-10-21' }),
  openai: (k) => get('https://api.openai.com/v1/models', { Authorization: 'Bearer ' + k }),
  deepseek: (k) => get('https://api.deepseek.com/models', { Authorization: 'Bearer ' + k }),
  gemini: (k) => get('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { 'x-goog-api-key': k }),
};
export const listRequest = (p: string, key: string): Req | null => (LIST[p] ? LIST[p](key) : null);
/** Public price list. No key and nothing about the user is sent. */
export const PRICES: Req = { url: 'https://openrouter.ai/api/v1/models' };

const when = (v: unknown) => { const t = typeof v === 'number' ? v * 1000 : Date.parse(String(v || '')); return t > 0 ? t : undefined; };
/** What a company says about its models. Each one reports something else. */
export function parseList(p: string, body: string): Listed[] {
  const d = JSON.parse(body), rows: any[] = d.models || d.data || [];
  return rows.map((m): Listed => {
    const levels = m.capabilities?.reasoning_effort ?? m.effort?.supported_levels, c = m.capabilities?.effort;
    const efforts = Array.isArray(levels) ? levels.map(String) : c ? Object.keys(c).filter((k) => c[k]?.supported) : p === 'gemini' && m.thinking === false ? [] : undefined;
    // Grok states US cents per 100 million tokens.
    const own = typeof m.prompt_text_token_price === 'number' && m.prompt_text_token_price > 0 ? { inPrice: m.prompt_text_token_price / 1e4, outPrice: m.completion_text_token_price / 1e4 } : {};
    return { id: String(m.id || m.name || '').replace(/^models\//, ''), name: m.display_name || m.displayName || undefined, at: when(m.created ?? m.created_at), efforts,
      retires: m.lifecycle === 'retired' ? 1 : when(m.retires_at ?? m.shutdown_date), aliases: Array.isArray(m.aliases) ? m.aliases.map(String) : [], ...own };
  }).filter((m) => m.id && !(p === 'gemini' && rows[0]?.supportedGenerationMethods && !rows.find((r) => r.name === 'models/' + m.id)?.supportedGenerationMethods?.includes('generateContent')));
}
const VENDOR: Record<string, string> = { grok: 'x-ai/', claude: 'anthropic/', openai: 'openai/', deepseek: 'deepseek/', gemini: 'google/' };
const plain = (id: string) => id.toLowerCase().replace(/[._]/g, '-').replace(/-(20\d{6}|20\d\d-\d\d-\d\d)$/, '');
/** Prices per million tokens, by company and model. */
export function parsePrices(p: string, body: string): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  for (const m of JSON.parse(body).data || []) {
    const id = String(m.id || ''), i = +m.pricing?.prompt * 1e6, o = +m.pricing?.completion * 1e6;
    if (VENDOR[p] && id.indexOf(VENDOR[p]) === 0 && id.indexOf(':') < 0 && i > 0 && o > 0) out[plain(id.slice(VENDOR[p].length))] = [+i.toFixed(4), +o.toFixed(4)];
  }
  return out;
}

const NOT_CHAT = /preview|beta|exp\b|experimental|latest|image|audio|live|tts|voice|speech|cyber|codex|search|embed|batch|tee\b|fast\b|vision|video|imagine|moderation|transcri|realtime|robotics|computer|instruct|research|customtools/i;
/** The name without its version: claude-haiku-5-5 and claude-haiku-6 are the same family. */
export const family = (id: string) => plain(id).split('-').filter((t) => !/^v?\d+[a-z]?$/.test(t)).join('-');
const version = (id: string) => plain(id).split('-').filter((t) => /^v?\d{1,2}$/.test(t)).map((t) => +t.replace('v', ''));
function newer(a: Listed, b: Listed | undefined, bId: string) {
  if (b && a.at && b.at) return a.at > b.at + DAY;
  const x = version(a.id), y = version(bId);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
const match = (l: Listed[], model: string) => l.find((m) => m.id === model || (m.aliases || []).indexOf(model) >= 0) || l.find((m) => plain(m.id) === plain(model) || m.id.indexOf(model + '-') === 0);
const nice = (m: Listed) => m.name || m.id.split('-').map((w) => (/^(gpt)$/i.test(w) ? 'GPT' : /^deepseek$/i.test(w) ? 'DeepSeek' : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
const effortFor = (m: Listed, want: string) => (!m.efforts || want === 'none' ? want : !m.efforts.length ? '' : m.efforts.indexOf(want || 'low') >= 0 ? want || 'low' : m.efforts.indexOf('low') >= 0 ? 'low' : m.efforts[0]);
const mix = (x: { inPrice: number; outPrice: number }) => 4 * x.inPrice + x.outPrice;

export interface Place extends Model { id: Role; was: string }
export interface Plan { swaps: { slot: Role; to: Model; sure: boolean; gone: boolean }[]; offers: Offer[]; extra: Entry['extra']; gone: string[]; levels: Record<string, string[]> }
/** Decides, per place, whether a newer model takes over. `gone` models must be replaced, and `sure` says the company itself announced it. */
export function planModels(places: Place[], listed: Listed[], prices: Record<string, [number, number]>, no: Record<string, number>, at: number, shipped: string[] = []): Plan {
  const out: Plan = { swaps: [], offers: [], extra: [], gone: shipped.filter((m) => { const x = match(listed, m); return !x || (!!x.retires && x.retires < at); }), levels: {} };
  for (const m of shipped) { const x = match(listed, m); if (x?.efforts?.length) out.levels[m] = x.efforts; }
  const ok = listed.filter((m) => !NOT_CHAT.test(m.id) && !(m.retires && m.retires < at + SOON) && !(no[m.id] > at));
  const cost = (m: Listed, floor?: Model) => {
    if (m.inPrice && m.outPrice) return { inPrice: m.inPrice, outPrice: m.outPrice };
    const x = prices[plain(m.id)];
    // A price from the public list can be lower than what the company itself charges, so a newer model never counts as cheaper than the old one.
    return x && { inPrice: Math.max(x[0], floor?.inPrice || 0), outPrice: Math.max(x[1], floor?.outPrice || 0) };
  };
  const best = (l: Listed[]) => l.reduce<Listed | undefined>((a, m) => (!a || newer(m, a, a.id) || (!newer(a, m, m.id) && m.id.length < a.id.length) ? m : a), undefined);
  for (const s of places) {
    const mine = match(listed, s.model), leaving = !!mine?.retires && mine.retires < at + SOON, gone = !mine || leaving;
    let to = best(ok.filter((m) => family(m.id) === family(s.model) && m !== mine && newer(m, mine, s.model)));
    if (!to && gone) {
      // The family ended: the model closest in price, and never much dearer.
      const near = ok.map((m) => ({ m, c: cost(m) })).filter((x) => x.c && m0(x.m, s) && mix(x.c) <= MAX_RISE * mix(s)).sort((a, b) => mix(b.c!) - mix(a.c!) || (b.m.at || 0) - (a.m.at || 0));
      to = near[0]?.m;
    }
    if (!to) continue;
    const c = cost(to, s), model = { model: to.id, name: nice(to), effort: effortFor(to, s.effort) };
    if (c && mix(c) <= MAX_RISE * mix(s)) out.swaps.push({ slot: s.id, to: { ...model, ...c }, sure: leaving, gone });
    else if (c) out.offers.push({ slot: s.id, from: s.name, ...model, ...c, times: +(mix(c) / mix(s)).toFixed(1) });
  }
  // The newest model of every family is on the list the user can choose from, when its price is known.
  const fresh: Record<string, Listed> = {};
  for (const m of ok) if (cost(m)) { const f = family(m.id); fresh[f] = best([m].concat(fresh[f] || []))!; }
  const since = (m: Listed) => m.at || 0;
  out.extra = Object.keys(fresh).map((f) => fresh[f]).filter((m) => !since(m) || since(m) > at - 400 * DAY).sort((a, b) => since(b) - since(a)).slice(0, 12)
    .map((m) => { const c = cost(m)!, effort = effortFor(m, 'low'); return { id: effort ? `${m.id}:${effort}` : m.id, model: m.id, name: nice(m), effort, levels: m.efforts, ...c, hint: 'newly found' }; });
  return out;
}
const m0 = (m: Listed, s: Place) => m.id !== s.model;
