import { evalRules, outcome, passes } from '../src/eval';
import { FIELDS, show } from '../src/sheetcfg';
import { applyFindings, parseScore } from '../src/model';
import { parseRates, parseShared, refresh, DEFAULTS_URL } from '../src/defaults';
import { levelOf, tune } from '../src/match';
import { FX, setRates, yearlyUsd } from '../src/text';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { privateFile, dataDir, diffRules, fromMarkdown, prefs, toMarkdown } from '../src/prefs';
import { DEFAULT_RULES, parseRules, parseSettings, DEFAULT_SETTINGS, type Job } from '../src/config';
import { Kit, type Env, type Rec } from '../src/engine';
import { evaluate, inTracker, refusesVisa, sameJob, select, tierOf, visaFor } from '../src/match';
import { findRequest, parseLinks, readPosting } from '../src/find';
import { blurb, buildPrompt, CAPS_EARLY, grok, grokModel, maxCost, record, reserve, rollLedger, settle } from '../src/model';
import { renderBriefing, type Mail } from '../src/render';
import { applyDetail, gmailQuery, isAlert, guessBoards, parseFeed, parseLinkedIn, type Email, type Req, type Res } from '../src/sources';
import { escCell, escHtml, linkKey, parsePay, safeUrl } from '../src/text';
import { COLUMNS, guessMap, Tracker } from '../src/tracker';
import feeds from './fixtures/feeds.json';
import apps from './fixtures/applications.json';
import { draftRequest, formToRules, keyVerdict, parseDraft } from '../src/start';
import { appliedQuery, parseApplied, plan, verified, type Applied, type Row } from '../src/applied';

const fx = (f: string) => readFileSync('test/fixtures/' + f, 'utf8');
const mail = (o: Partial<Email> = {}): Email => ({ id: 'm1', from: 'LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>', subject: 'New jobs', text: fx('linkedin.txt'), html: '', ...o });
const RULES = { profile: 'Synthetic PM with payments experience.', titles: ['product manager', 'product lead'], keywords: ['payments'], seniority: ['senior', 'lead'],
  locations: ['Europe'], remote: 'from', remoteFrom: ['Europe'], minPay: { amount: 80000, currency: 'EUR', period: 'year' }, useDirectory: false,
  boards: [{ kind: 'greenhouse', slug: 'northwind', company: 'Northwind Pay' }, { kind: 'lever', slug: 'globex', company: 'Globex' }, { kind: 'ashby', slug: 'initech', company: 'Initech' }] };
const rules = parseRules(RULES);
const J = (o: Partial<Job> = {}): Job => ({ id: 'greenhouse:1', source: 'greenhouse', title: 'Senior Product Manager', company: 'Acme', location: 'Lisbon', url: 'https://example.com/1', verified: true, ...o });

const fac = (n: number) => ({ domainFit: n >= 80 ? 3 : n >= 60 ? 4 : 2, workOverlap: n >= 80 ? 4 : n >= 60 ? 2 : 1, requirements: 3, requirementsQuote: '', preference: 0 });
const reply = (score = 85, extra = {}): Res => ({ status: 200, body: JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text',
  text: JSON.stringify({ ...fac(score), reason: 'Fits <b>well</b>', gaps: '', company: 'A company', violates: '', miss: '', ...extra }) }] }], usage: { input_tokens: 1000, output_tokens: 100 } }) });

function grid(rows: string[][]) {
  const g = { rows, writes: 0, read: () => rows.map((r) => r.slice()), append: (r: string[]) => { g.writes++; rows.push(r); }, set: (r: number, c: number, v: string) => { g.writes++; rows[r][c] = v; } };
  return g;
}
function world(o: { model?: (r: Req) => Res; feed?: (r: Req) => Res | undefined; shadow?: boolean; settings?: object } = {}) {
  const kv = new Map<string, string>(), db = new Map<string, string>();
  const head = Object.values(COLUMNS);
  const w = { t: Date.parse('2027-01-04T08:05:00Z'), sent: [] as Mail[], calls: 0, g: grid([head, ['Contoso Travel', 'Product Lead', 'Porto', '', '', '', '', '', 'Applied']]), kv };
  const env: Env = {
    now: () => w.t, local: (ms) => ({ day: new Date(ms).toISOString().slice(0, 10), hour: new Date(ms).getUTCHours() }),
    get: (k) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null), set: (k, v) => { if (v === null) kv.delete(k); else kv.set(k, JSON.stringify(v)); },
    loadJobs: () => [...db.values()].map((s) => JSON.parse(s)), saveJobs: (l) => l.forEach((r) => db.set(r.ref, JSON.stringify(r))),
    http: (reqs) => reqs.map((r) => {
      if (r.method) { w.calls++; assert.ok(JSON.parse(kv.get('ledger')!).usd > 0, 'reserved before call'); return (o.model || (() => reply()))(r); }
      const c = o.feed?.(r); if (c) return c;
      if (/er-api|githubusercontent/.test(r.url)) return { status: 404, body: '' };
      const d = r.url.includes('/jobs/') ? feeds.detail : r.url.includes('greenhouse') ? feeds.greenhouse : r.url.includes('lever') ? feeds.lever : feeds.ashby;
      return { status: 200, body: JSON.stringify(d) };
    }),
    mail: () => [mail()], send: (m) => w.sent.push(m), grid: () => w.g, mutex: (f) => f(), sleep: () => {}, provider: grok,
  };
  const kit = new Kit(env);
  kit.setRules(RULES);
  env.set('apiKey', 'test-key'); env.set('live', true);
  env.set('settings', { ...DEFAULT_SETTINGS, ...(o.shadow === false ? { shadow: false } : {}), tracker: guessMap('x', 'Applications', head), ...o.settings });
  return Object.assign(w, { env, kit, jobs: () => env.loadJobs() as Rec[] });
}

test('linkedin: direct, html, forwarded, rejected senders', () => {
  const a = parseLinkedIn(mail());
  assert.deepEqual(a.map((j) => [j.id, j.title, j.company, j.location]), [['linkedin:4000000001', 'Senior Product Manager, Payments', 'Northwind Pay', 'Lisbon, Portugal'], ['linkedin:4000000002', 'Product Lead', 'Contoso Travel', 'Porto, Portugal (Hybrid)']]);
  assert.equal(a[0].verified, false); assert.equal(a[0].url, 'https://www.linkedin.com/jobs/view/4000000001/'); assert.match(a[1].payText!, /80K/);
  const h = parseLinkedIn(mail({ text: '', html: fx('linkedin.html') }));
  assert.deepEqual(h.map((j) => [j.title, j.company]), [['Senior Product Designer', 'Fabrikam & Co'], ['Lead Product Designer', 'Tailspin']]);
  assert.equal(h[1].remote, true);
  const fwd = mail({ from: 'Me <me@example.com>', subject: 'Fwd: New jobs', text: '---------- Forwarded message ---------\nFrom: LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>\nDate: Mon\nSubject: New jobs\nTo: <me@example.com>\n\n' + fx('linkedin.txt') });
  assert.equal(parseLinkedIn(fwd, ['me@example.com']).length, 2);
  assert.equal(parseLinkedIn(fwd).length, 0);
  assert.equal(parseLinkedIn(mail({ from: 'x@evil.test' })).length, 0);
  assert.match(gmailQuery(['me@example.com'], 5000), /from:me@example.com\} -in:spam after:5/);
});

test('feeds', () => {
  const [g] = parseFeed(rules.boards[0], JSON.stringify(feeds.greenhouse)); applyDetail(g, JSON.stringify(feeds.detail));
  assert.equal(g.description, 'Northwind builds payment tools.'); assert.equal(g.pay!.max, 110000);
  const [l] = parseFeed(rules.boards[1], JSON.stringify(feeds.lever)); assert.match(l.description!, /Own checkout/); assert.equal(l.pay!.period, 'year');
  const a = parseFeed(rules.boards[2], JSON.stringify(feeds.ashby)); assert.equal(a.length, 1); assert.equal(a[0].remote, true);
  assert.deepEqual(parsePay('Pay: $120,000 - $150,000 per year'), { min: 120000, max: 150000, currency: 'USD', period: 'year' });
  assert.equal(parsePay('$5 - $10'), undefined);
});

test('config validation', () => {
  assert.throws(() => parseRules({ titles: ['x'], caps: 1 }));
  assert.throws(() => parseRules({ titles: ['x'], boards: [{ kind: 'lever', slug: '../evil' }] }));
  assert.throws(() => parseSettings({ shadow: false }, DEFAULT_SETTINGS));
  assert.equal(DEFAULT_SETTINGS.shadow, true);
});

test('filters, tiers, selection', () => {
  const pay = (max: number) => ({ min: max, max, currency: 'EUR', period: 'year' as const });
  assert.deepEqual(evaluate(J(), rules), { ok: true, miss: undefined });
  assert.equal(evaluate(J({ location: '' }), rules).ok, true);
  assert.equal(evaluate(J({ location: 'Tokyo' }), rules).ok, false);
  assert.equal(evaluate(J({ location: 'Remote - US', remote: true }), rules).ok, false);
  assert.equal(evaluate(J({ title: 'Junior Product Manager' }), rules).ok, false);
  assert.match(evaluate(J({ title: 'Director Product Manager' }), rules).miss!, /director/);
  assert.deepEqual(evaluate(J({ title: 'Product Manager' }), rules), { ok: true, miss: undefined });
  assert.match(evaluate(J({ pay: pay(72000) }), rules).miss!, /10%/);
  assert.equal(evaluate(J({ pay: pay(60000) }), rules).ok, false);
  assert.equal(evaluate(J({ title: 'Director Product Manager', pay: pay(72000) }), rules).ok, false);
  assert.equal(evaluate(J(), { ...rules, excludeCompanies: ['acme'] }).ok, false);
  assert.deepEqual([tierOf(80), tierOf(79), tierOf(59), tierOf(85, 'm'), tierOf(70, 'm')], ['Strong', 'Okay', null, 'Worth a look', null]);
  const mk = (tier: any, n: number) => Array.from({ length: n }, (_, i) => ({ tier, score: 90 - i }));
  assert.equal(select(mk('Strong', 14)).picked.length, 10);
  assert.equal(select([...mk('Strong', 7), ...mk('Okay', 3)]).picked.length, 7);
  const s = select([...mk('Strong', 2), ...mk('Okay', 6), ...mk('Worth a look', 4)]);
  assert.equal(s.picked.length, 7); assert.equal(s.more.length, 5);
});

test('dedupe and escaping', () => {
  assert.equal(linkKey('https://www.example.com/j/1/?utm_source=x#a'), 'example.com/j/1');
  assert.equal(linkKey('https://acme.com/careers?gh_jid=1234567'), 'greenhouse:1234567');
  assert.ok(sameJob(J(), J({ id: 'linkedin:9', url: 'https://l.test/9', title: 'Sr. Product Manager', company: 'Acme Inc', location: 'Lisbon, Portugal' })));
  assert.ok(!sameJob(J(), J({ id: 'linkedin:9', url: 'https://l.test/9', location: 'Madrid' })));
  assert.equal(escCell('=1+1'), "'=1+1"); assert.equal(escCell(' @x'), "' @x"); assert.equal(escCell('ok'), 'ok');
  assert.ok(!/[<>"']/.test(escHtml(`<a href="x">'`))); assert.equal(safeUrl('javascript:alert(1)'), '');
});

test('budget, breaker, grok adapter', () => {
  const l = rollLedger(null, '2027-01-01');
  assert.equal(reserve(l, { ...CAPS_EARLY, usdPerDay: 1 }, 0.6, 0, true), '');
  assert.equal(reserve(l, { ...CAPS_EARLY, usdPerDay: 1 }, 0.6, 0, true), 'daily spend');
  assert.equal(reserve(l, { ...CAPS_EARLY, usdPerMonth: 1 }, 0.6, 0, true), 'monthly spend');
  assert.equal(reserve(l, CAPS_EARLY, 0, 240, true), 'calls per run');
  assert.equal(reserve(l, { ...CAPS_EARLY, callsPerDay: 1 }, 0, 0, true), 'calls per day');
  assert.equal(reserve(l, { ...CAPS_EARLY, jobsPerDay: 1 }, 0, 0, true), 'jobs per day');
  settle(l, 0.6, NaN); assert.equal(l.usd, 0.6);
  record(l, false); record(l, false); record(l, false); assert.equal(reserve(l, CAPS_EARLY, 0, 0, true), 'breaker');
  const n = rollLedger(l, '2027-01-02'); assert.equal(n.tripped, ''); assert.equal(n.monthUsd, 0.6);
  assert.equal(rollLedger(l, '2027-02-01').monthUsd, 0);
  const q = buildPrompt(J({ description: 'x'.repeat(50000) }), rules);
  assert.ok(maxCost(grok, q) <= (4000 * 1.25 + 800 * 2.5) / 1e6 + 1e-9);
  const body = JSON.parse(grok.request('k', 's', 'u').body!); assert.equal(body.max_output_tokens, 800); assert.equal(body.store, false); assert.equal(body.temperature, 0);
  const big = JSON.parse(grokModel('grok-4.7', 'high').request('k', 's', 'u').body!);
  assert.equal(big.model, 'grok-4.7'); assert.equal(big.reasoning.effort, 'high'); assert.equal(big.temperature, 0.7);
  assert.equal(grok.classify({ status: 400, body: 'Incorrect API key provided' }), 'auth');
  assert.equal(grok.classify({ status: 429, body: 'used all available credits' }), 'credit');
  assert.equal(grok.classify({ status: 503, body: '' }), 'retry');
});

test('e2e shadow: run, dedupe, decide, no repeats, no tracker writes', () => {
  const w = world();
  const p = w.kit.preview(); assert.equal(p.picked.length, 3); assert.equal(w.jobs().length, 0);
  w.kit.testEmail(); assert.match(w.sent.pop()!.subject, /test/);
  assert.equal(w.kit.tick(), 'done'); assert.equal(w.kit.tick(), 'idle');
  const b: any = w.kit.sync({ action: 'briefing' });
  assert.deepEqual(b.picked.map((i: any) => [i.company, i.tier]).sort(), [['Globex', 'Strong'], ['Initech', 'Worth a look'], ['Northwind Pay', 'Strong']]);
  assert.ok(b.picked.every((i: any) => !i.unverified && i.reason));
  assert.ok(!w.sent[0].html.includes('<img') && !w.sent[0].html.includes('<b>well'));
  const [a, c, d] = b.picked.map((i: any) => i.ref);
  assert.throws(() => w.kit.sync({ action: 'skip', ref: a }));
  assert.throws(() => w.kit.sync({ action: 'saveCaps' }));
  w.kit.sync({ action: 'applied', ref: a }); w.kit.sync({ action: 'skip', ref: c, reason: 'too far' }); w.kit.sync({ action: 'later', ref: d, days: 2 });
  w.t += 864e5; w.kit.tick(); assert.equal((w.kit.sync({ action: 'briefing' }) as any).picked.length, 0);
  w.t += 864e5; w.kit.tick(); assert.deepEqual((w.kit.sync({ action: 'briefing' }) as any).picked.map((i: any) => i.ref), [d]);
  assert.equal(w.g.writes, 0); assert.equal(w.jobs().length, 4); // three scored, one filtered out with its reason
  assert.ok(!JSON.stringify(w.kit.sync({ action: 'status' })).includes('test-key'));
});

test('e2e live tracker writes and mapped tracker', () => {
  const w = world({ shadow: false }); w.kit.tick();
  assert.equal(w.g.rows.length, 5);
  assert.ok(w.g.rows.some((r) => r[5] === "'=HYPERLINK(1)"));
  const ref = (w.kit.sync({ action: 'briefing' }) as any).picked[0].ref;
  assert.equal((w.kit.sync({ action: 'applied', ref }) as any).tracker, 'updated');
  assert.ok(w.g.rows.some((r) => r[8] === 'Applied' && r[9] === '2027-01-04'));
  const g = grid([['Employer', 'Opening', 'Stage', 'Comments'], ['Acme', 'Senior Product Manager', 'Todo', 'mine']]);
  const t = new Tracker(g, guessMap('x', 't', g.rows[0], { columns: { role: 'Opening' }, statuses: { Shortlisted: 'Todo', Skipped: 'Pass' } }), false);
  assert.equal(t.add([{ job: J(), fit: '', notes: '', status: 'Shortlisted' }], sameJob), 0);
  t.decide(J(), 'Skipped', 'd', 'no', sameJob); assert.deepEqual(g.rows[1].slice(2), ['Pass', 'mine | no']);
  assert.match(t.decide(J(), 'Applied', 'd', '', sameJob), /kept/);
});

test('failures: bad key, outage, cap, source, crash', () => {
  let w = world({ model: () => ({ status: 401, body: '' }) }); w.kit.tick();
  assert.equal(w.calls, 3); assert.match(w.sent[0].text, /rejected the key/); assert.match(w.sent[0].text, /Not scored/);
  w.kit.alert('model', 'again', []); assert.equal(w.sent.length, 1);
  w = world({ model: () => ({ status: 0, body: '' }) }); w.kit.tick();
  assert.equal(w.calls, 9); assert.equal(w.kit.ledger().tripped, 'outage'); assert.ok(w.kit.ledger().usd > 0);
  w = world(); w.env.set('caps', { ...CAPS_EARLY, jobsPerDay: 1 }); w.kit.tick();
  const b: any = w.kit.sync({ action: 'briefing' }); assert.equal(w.calls, 1); assert.equal(b.unscored.length, 2);
  w = world({ feed: (r) => (r.url.includes('lever') ? { status: 500, body: '' } : undefined) }); w.kit.tick();
  assert.match(w.sent[0].text, /Globex: HTTP 500/); assert.equal(w.sent.length, 2);
  w = world(); w.env.loadJobs = () => { throw new Error('boom'); };
  for (let i = 0; i < 3; i++) assert.throws(() => w.kit.tick());
  assert.equal(w.sent.length, 1); assert.equal(w.kit.tick(), 'idle');
});

test('checkpoint, lock, kill switch, agent watchdog, rules', () => {
  const w = world({ settings: { agentSync: true }, feed: (q) => { if (/greenhouse|lever|ashby/.test(q.url)) w.t += 5 * 60e3; return undefined; } });
  w.env.set('lease', { id: 'other', until: w.t + 1000 }); assert.equal(w.kit.tick(), 'busy'); w.env.set('lease', null);
  assert.equal(w.kit.tick(), 'checkpoint'); assert.equal(w.calls, 0);
  assert.equal(w.kit.tick(), 'done'); assert.equal(w.sent.length, 0);
  w.t += 3 * 36e5; assert.equal(w.kit.tick(), 'fallback'); assert.match(w.sent[0].subject, /agent/);
  const v = world({ settings: { agentSync: true } }); v.kit.tick(); v.kit.sync({ action: 'briefing' }); v.kit.sync({ action: 'briefing' });
  assert.equal(v.sent.length, 1); assert.match(v.sent[0].text, /workspace/);
  v.env.set('killed', true); assert.equal(v.kit.tick(), 'off'); assert.throws(() => v.kit.preview());
  assert.throws(() => v.kit.sync({ action: 'set_rules', version: 1, patch: { guidance: 'x' } }));
  v.kit.sync({ action: 'set_rules', version: 1, patch: { guidance: 'x' }, confirmed: true });
  v.kit.sync({ action: 'revert_rules', confirmed: true }); assert.equal(v.kit.rules().rules.guidance, '');
  assert.ok(renderBriefing(v.env.get('briefing')!).text.length > 0);
});

test('apps script bundle against stubbed services', () => {
  const store: Record<string, string> = {}, books: Record<string, any> = {}, sent: any[] = [], triggers: any[] = [];
  let user = 'owner@example.com';
  const mkSheet = (name: string) => {
    const d: any[][] = [];
    const vals = (r: number, c: number, nr: number, nc: number) => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => d[r - 1 + i]?.[c - 1 + j] ?? ''));
    const s: any = { d, getName: () => name, setName: (n: string) => { name = n; return s; }, getLastRow: () => d.length, getLastColumn: () => Math.max(0, ...d.map((r) => r.length)),
      getMaxRows: () => 1000, getMaxColumns: () => 26, appendRow: (r: any[]) => d.push([...r]), setFrozenRows() {}, setColumnWidth() {}, getSheetId: () => 7,
      getDataRange: () => s.getRange(1, 1, d.length, s.getLastColumn()),
      getRange: (r: number, c: number, nr = 1, nc = 1) => ({ setFontWeight() { return this; }, setWrap() {}, setWrapStrategy() {}, setFontColor() {}, setNumberFormat() {}, insertCheckboxes() { return this; }, getValues: () => vals(r, c, nr, nc), getDisplayValues: () => vals(r, c, nr, nc), setDataValidation() {},
        setValue: (v: any) => { d[r - 1][c - 1] = v; }, setValues(v: any[][]) { v.forEach((row, i) => { d[r - 1 + i] = [...row]; }); return this; } }) };
    return s;
  };
  const ctx: any = {
    PropertiesService: { getUserProperties: () => ({ getProperty: (k: string) => store[k] ?? null, setProperty: (k: string, v: string) => { store[k] = v; }, deleteProperty: (k: string) => { delete store[k]; } }) },
    LockService: { getUserLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { WrapStrategy: {}, flush() {}, openById: (id: string) => books[id], newDataValidation: () => ({ requireValueInList: () => ({ build() {} }) }),
      create: () => { const id = 'book' + Object.keys(books).length, sh = [mkSheet('Sheet1')]; return (books[id] = { getId: () => id, getSheets: () => sh, getSheetByName: (n: string) => sh.find((s) => s.getName() === n), insertSheet: (n: string) => { sh.push(mkSheet(n)); return sh[sh.length - 1]; } }); } },
    Session: { getActiveUser: () => ({ getEmail: () => user }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }), getScriptTimeZone: () => 'Etc/UTC' },
    Utilities: { formatDate: (d: Date) => d.toISOString().slice(0, 13).replace('T', ' '), getUuid: () => crypto.randomUUID(), sleep() {}, base64DecodeWebSafe: (s: string) => Buffer.from(s, 'base64url'), newBlob: (b: Buffer) => ({ getDataAsString: () => b.toString() }) },
    ScriptApp: { getProjectTriggers: () => triggers, deleteTrigger: () => triggers.pop(), newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => triggers.push({ getUniqueId: () => 'u1' }) }) }) }) },
    Gmail: { Users: { Messages: { list: (_u: string, o: any) => ({ messages: [{ id: /application/.test(o.q) ? '2' : '1' }] }), get: (_u: string, id: string) => id === '2' ? { internalDate: String(Date.now() + 1000), payload: { mimeType: 'text/plain', body: { data: Buffer.from('We received your application for the Data Analyst role at Fabrikam.').toString('base64url') },
      headers: [{ name: 'From', value: 'Fabrikam <no-reply@hire.lever.co>' }, { name: 'Subject', value: 'Thank you for applying to Fabrikam' }, { name: 'Authentication-Results', value: 'mx.google.com; dmarc=pass header.from=hire.lever.co' }] } } : ({ payload: { headers: [{ name: 'From', value: 'jobalerts-noreply@linkedin.com' }], parts: [{ mimeType: 'text/plain', body: { data: Buffer.from(fx('linkedin.txt')).toString('base64url') } }] } }) } } },
    UrlFetchApp: { fetchAll: (r: any[]) => r.map((q) => ({ getResponseCode: () => 200, getContentText: () => (q.method ? reply(90, { domainFit: 4, company: 'Global card payments network' }).body : '{"jobs":[]}') })) },
    MailApp: { sendEmail: (m: any) => sent.push(m) },
    HtmlService: { createHtmlOutput: (h: string) => ({ setTitle: () => h }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t: string) => ({ t, setMimeType() { return t; } }) },
  };
  vm.createContext(ctx); vm.runInContext(fx('../../dist/Code.gs'), ctx);
  ctx.setup();
  new vm.Script(ctx.doGet().match(/<script>([\s\S]*)<\/script>/)[1]);
  ctx.api('saveKey', { key: 'k'.repeat(30) });
  ctx.api('saveConfig', { json: JSON.stringify({ rules: { ...RULES, boards: [] }, settings: { hour: 0 } }) });
  assert.ok(!JSON.stringify(ctx.api('state')).includes('k'.repeat(30)));
  ctx.api('preview'); ctx.api('testEmail');
  const token = ctx.api('newToken'); ctx.api('goLive');
  user = '';
  assert.throws(() => ctx.api('state')); assert.throws(() => ctx.tick({ triggerUid: 'nope' })); assert.equal(ctx.doGet().t, 'Not available');
  assert.equal(ctx.tick({ triggerUid: 'u1' }), 'done');
  const post = (o: object) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(o) } }));
  assert.equal(post({ action: 'status', token: 'bad' }).error, 'Unauthorized');
  const b = post({ action: 'briefing', token }).ok; assert.equal(b.review.length, 2); assert.equal(b.shadow, true);
  const asks = () => books.book0.getSheetByName('Manual review').d; assert.equal(asks().length, 3); assert.equal(asks()[1][0], b.review[0].ref); assert.match(b.reviewUrl, /#gid=7$/);
  assert.equal(Object.keys(books).length, 1);
  assert.ok(sent.every((m) => m.to === 'owner@example.com'));
  user = 'owner@example.com';
  const jobsTab = books.book0.getSheetByName('Jobs').d;
  assert.deepEqual([...jobsTab[0].slice(5)], ['json', 'score', 'reason', 'location', 'link', 'points']); assert.deepEqual([jobsTab[1][3], jobsTab[1][4]], ['review', 'Manual review required']);
  books.book0.getSheetByName('Jobs').d.forEach((r: any[], i: number) => { jobsTab[i] = r.slice(0, 6); }); // pre-upgrade layout
  assert.match(ctx.api('rescore'), /finished/); assert.equal(jobsTab[0][9], 'link'); assert.match(jobsTab[1][9], /linkedin/);
  assert.match(ctx.api('state').settingsUrl, /#gid=7$/); assert.equal(books.book0.getSheetByName('Settings').d[3][3], 'titles');
  ctx.api('shadow', { on: false });
  assert.equal(post({ action: 'applied', token, ref: b.review[0].ref }).ok.tracker, 'added');
  const run = () => books.book0.getSheetByName('Settings').d.find((r: any[]) => r[3] === '_run')[1];
  assert.match(run(), /^Live\. Last check-in: \d{4}-/);
  ctx.api('stop'); assert.equal(triggers.length, 0); assert.match(run(), /^Stopped/);
  assert.match(ctx.api('resume'), /schedule is running/); assert.equal(triggers.length, 1); assert.match(run(), /^Live/); assert.equal(ctx.api('state').live, true);

  const trk = books.book1.getSheets()[0];
  trk.copyTo = (b: any) => { const c = b.insertSheet('copy'); c.d.push(...trk.d.map((r: any[]) => [...r])); return c; };
  const before = trk.d.length;
  books.book0.getSheetByName('Settings').d.find((r: any[]) => r[3] === '_track')[1] = 'yes';
  const state = books.book0.getSheetByName('State').d; state.splice(state.findIndex((r: any[]) => r[0] === 'run'), 1);
  assert.equal(ctx.tick({ triggerUid: 'u1' }), 'done');
  assert.equal(post({ action: 'briefing', token }).ok.applications[0].result, 'added');
  assert.equal(trk.d.length, before + 1);
  const copy = books.book1.getSheets()[1]; assert.match(copy.getName(), /^Backup before email tracking/); assert.equal(copy.d.length, before);
});

test('apps script inside a copied spreadsheet: menu, first-run form, no second sheet', () => {
  const store: Record<string, string> = {}, menus: string[] = [], triggers: any[] = [], urls: string[] = [];
  let status = 200, dialog = '', grok = '{}';
  const mk = (name: string) => {
    const d: any[][] = [];
    const range = (r: any, c = 1, nr = 1, nc = 1): any => { const o: any = { setValue: (v: any) => { d[r - 1][c - 1] = v; }, setValues: (v: any[][]) => { v.forEach((row, i) => { d[r - 1 + i] = [...row]; }); return o; },
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => d[r - 1 + i]?.[c - 1 + j] ?? '')) }; o.getDisplayValues = o.getValues;
      for (const k of ['setWrap', 'setFontWeight', 'setFontSize', 'setFontColor', 'setNumberFormat', 'insertCheckboxes']) o[k] = () => o; return o; };
    const s: any = { d, hidden: false, getName: () => name, setName: (n: string) => { name = n; return s; }, hideSheet: () => { s.hidden = true; }, getLastRow: () => d.length, getLastColumn: () => Math.max(0, ...d.map((r) => r.length)),
      getMaxRows: () => 1000, getMaxColumns: () => 26, appendRow: (r: any[]) => d.push([...r]), setFrozenRows() {}, setColumnWidth: () => s, getSheetId: () => 7, getRange: range, getDataRange: () => range(1, 1, d.length, s.getLastColumn()) };
    return s;
  };
  const sheets = [mk('Sheet1')], tab = (n: string) => sheets.find((s) => s.getName() === n);
  const ss = { getId: () => 'copy', getSheets: () => sheets, getSheetByName: tab, insertSheet: (n: string) => { const s = mk(n); sheets.push(s); return s; } };
  const menu: any = { addItem: (_: string, f: string) => { menus.push(f); return menu; }, addToUi() {} };
  const html: any = (h: string) => { const o: any = { h, setTitle: () => o, setWidth: () => o, setHeight: () => o }; return o; };
  const ctx: any = {
    PropertiesService: { getUserProperties: () => ({ getProperty: (k: string) => store[k] ?? null, setProperty: (k: string, v: string) => { store[k] = v; }, deleteProperty: (k: string) => { delete store[k]; } }) },
    LockService: { getUserLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ss, openById: () => ss, create: () => assert.fail('must not create a second spreadsheet'), getUi: () => ({ createMenu: () => menu, showModalDialog: (o: any) => { dialog = o.h; } }) },
    Session: { getActiveUser: () => ({ getEmail: () => 'new@example.com' }), getEffectiveUser: () => ({ getEmail: () => 'new@example.com' }), getScriptTimeZone: () => 'Etc/UTC' },
    Utilities: { formatDate: (d: Date) => d.toISOString().slice(0, 16).replace(/[T:]/g, ' '), sleep() {} },
    ScriptApp: { getProjectTriggers: () => triggers, deleteTrigger: () => triggers.pop(), newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => triggers.push({}) }) }) }) },
    UrlFetchApp: { fetchAll: (r: any[]) => r.map((q) => { urls.push(q.url); return { getResponseCode: () => status, getContentText: () => grok }; }) },
    HtmlService: { createHtmlOutput: html },
  };
  vm.createContext(ctx); vm.runInContext(fx('../../dist/Code.gs'), ctx);
  ctx.onOpen();
  assert.deepEqual(menus, ['openKit']); assert.equal(sheets[0].getName(), 'Start here'); assert.equal(Object.keys(store).length, 0);
  const welcome = JSON.stringify(sheets[0].d); ctx.onOpen(); assert.equal(JSON.stringify(sheets[0].d), welcome);
  ctx.openKit(); assert.match(dialog, /Get started/);
  let st = ctx.api('state'); assert.equal(st.started, false); assert.equal(store.settingsSheet, 'copy'); assert.equal(tab('State')!.hidden, true);
  status = 401; grok = '{"error":"bad"}';
  assert.throws(() => ctx.api('saveKey', { key: 'k'.repeat(30) }), /rejected this key/); assert.equal(store.apiKey, undefined);
  status = 200; grok = '{"api_key_blocked":false,"api_key_disabled":false,"team_blocked":false}';
  assert.equal(ctx.api('saveKey', { key: 'k'.repeat(30) }), 'Key checked and saved'); assert.match(urls[urls.length - 1], /\/v1\/api-key$/);
  grok = reply(0).body.replace(/"text":"(?:[^"\\]|\\.)*"/, '"text":' + JSON.stringify(JSON.stringify({ profile: 'PM, 9 years.', titles: ['product manager'], seniority: ['senior'], locations: ['Lisbon'], languages: [], guidance: '' })));
  const d = ctx.api('draft', { cv: 'Product manager. '.repeat(30) }); assert.equal(d.titles, 'product manager');
  const spent = JSON.parse(store.ledger); assert.equal(spent.calls, 1); assert.ok(spent.usd > 0 && spent.usd < 0.01);
  assert.throws(() => ctx.api('saveForm', { form: { titles: '' }, hour: 8, timeZone: 'Europe/Lisbon' }), /Add at least one job title/);
  assert.throws(() => ctx.api('saveForm', { form: { ...d, seniority: 'wizard' }, hour: 8, timeZone: 'Europe/Lisbon' }), /Levels must be one of/);
  ctx.api('saveForm', { form: { ...d, workAuth: 'Portugal', minPay: '90000 EUR per year' }, hour: 7, timeZone: 'Europe/Lisbon' });
  st = ctx.api('state'); assert.equal(st.settings.hour, 7); assert.equal(st.form.minPay, '90000 EUR per year'); assert.equal(st.rules.workAuth[0], 'Portugal');
  assert.ok(tab('Settings')); ctx.api('goLive'); assert.equal(triggers.length, 1); assert.equal(ctx.api('state').started, true);
});

test('first-run form, draft and key check', () => {
  assert.deepEqual(formToRules({ titles: 'a, b', workAuth: '', languages: '' }), { titles: ['a', 'b'], workAuth: null, languages: [] });
  assert.throws(() => formToRules({ titles: 'a', minPay: 'lots' }), /Minimum pay: use a format/);
  assert.throws(() => draftRequest('k', 'short'), /Paste more/); assert.throws(() => draftRequest('k', 'x'.repeat(20001)), /too long/);
  const { req, cost } = draftRequest('k', 'x'.repeat(20000)); assert.ok(cost < 0.03); assert.equal(JSON.parse(req.body!).store, false);
  assert.equal(parseDraft('{"titles":["a, b"],"profile":1}').titles, 'a b');
  assert.match(keyVerdict({ status: 0, body: '' }), /could not be reached/); assert.match(keyVerdict({ status: 200, body: '{"team_blocked":true}' }), /blocked its team/);
  assert.throws(() => keyVerdict({ status: 200, body: '{"api_key_disabled":true}' }), /turned off/);
});

test('every drop is explained', () => {
  const r = parseRules({ ...RULES, seniority: ['senior', 'lead'], locations: ['India', 'Europe'], homePlaces: ['India'], levelRules: ['place=India|title=senior product manager|action=below'], excludeKeywords: ['crypto'] });
  const f = (domainFit: string, workOverlap: string, o: Partial<Job> = {}, x = {}) => applyFindings(parseScore(JSON.stringify({ domainFit, workOverlap, requirements: 'met', preference: 'none', reason: 'Payments role', gaps: '', company: '', violates: '', levelFit: 'fit', missingLanguage: '', missingMustHaves: [], ...x })), r, J({ location: 'Gurugram, India', ...o }));
  const text = 'Own payments products for clinics.', pl = { title: 'Product Lead', description: text }, low = f('core', 'some', pl, { domainQuote: 'payments products' });
  assert.equal(low.score, 70); assert.equal(low.reason, 'Payments role');
  assert.match(f('adjacent', 'some', pl).reason, /^Scored 52, needs 60\. Weak match: the field is adjacent and daily work is some overlap\. Model: Payments role$/);
  assert.match(f('core', 'some', { description: text }, { domainQuote: 'payments products', requirements: 'notable' }).reason, /^Scored 59, needs 60\. Biggest cost: 8 points, your level rule/);
  const why = (o: Partial<Job>) => evaluate(J(o), r).detail!;
  assert.match(why({ location: 'Toronto' }), /"Toronto" is outside your places/); assert.match(why({ title: 'Product Manager Intern' }), /reads as intern level, and you want senior or lead/); assert.match(why({ title: 'Senior Product Manager, Crypto' }), /excluded keyword "crypto"/);

  const w = world({}); w.kit.tick();
  const b = w.kit.sync({ action: 'briefing' }) as any, mail = w.sent[w.sent.length - 1], gone = w.jobs().filter((j) => j.state === 'rejected');
  assert.ok(gone.length && gone.every((j) => j.reason!.length > 15 && j.pre === 1)); assert.equal(b.dropped.length, gone.length);
  assert.match(mail.text, /Dropped, and why/); assert.ok(mail.text.includes(gone[0].reason!));
  const n = w.jobs().length; w.t += 864e5; w.kit.tick();
  assert.equal(w.jobs().length, n); assert.equal((w.kit.sync({ action: 'briefing' }) as any).dropped.length, 0); // listed once
});

test('data dir stays outside the repo', () => {
  const t = mkdtempSync(join(tmpdir(), 'jk-')), repo = join(t, 'repo');
  mkdirSync(repo);
  try {
    assert.throws(() => dataDir({ JOBKIT_DATA: 'job-kit-data' }), /inside the repo/);
    assert.throws(() => dataDir({ JOBKIT_DATA: repo }, repo), /inside the repo/);
    symlinkSync(repo, join(t, 'link'));
    assert.throws(() => dataDir({ JOBKIT_DATA: join(t, 'link', 'x') }, repo), /inside the repo/);
    assert.ok(dataDir({}, repo, t).endsWith('job-kit-data'));
    assert.ok(existsSync(dataDir({ JOBKIT_DATA: join(t, 'repo-data') }, repo)));
  } finally { rmSync(t, { recursive: true }); }
});

test('preferences round-trip every field', () => {
  const full = parseRules({ ...RULES, guidance: 'Intro\n\n## Heading\n\\slash\n- bullet', excludeTitles: ['intern'], seniorityFlexible: false,
    flexibleLocations: ['Lisbon, Portugal'], excludeCompanies: ['"Quoted" Co', 'two\nlines'], excludeKeywords: ['gambling'], boardsPerDay: 7, workAuth: ['Portugal'],
    minPay: { amount: 5000, currency: 'USD', period: 'month', flexible: false, margin: 0.2 },
    boards: [{ kind: 'lever', slug: 'acme', company: 'Acme [eu]', eu: true }, { kind: 'ashby', slug: 'a.io', company: 'Odd [eu]' }] });
  for (const r of [DEFAULT_RULES, full, { ...full, profile: ' padded\r\n', titles: [''], boards: [{ kind: 'lever' as const, slug: 'x', company: 'X', tags: ['t'] }] }])
    assert.deepEqual(fromMarkdown(toMarkdown(r)), r);
  assert.deepEqual(fromMarkdown(toMarkdown(full).replace(/\n/g, '\r\n')), full);
  assert.throws(() => fromMarkdown(toMarkdown(full).replace('## titles', '## titlez')), /unknown section/);
  assert.throws(() => fromMarkdown('# empty'), /missing sections/);
  assert.deepEqual(fromMarkdown(toMarkdown({ ...full, workAuth: [] })).workAuth, []);
  assert.equal(fromMarkdown(toMarkdown(full).replace(/## workAuth[^#]*/, '')).workAuth, null);
});

test('preferences diff', () => {
  assert.equal(diffRules(rules, rules), '');
  const d = diffRules(rules, { ...rules, titles: ['product manager', 'head of product'], minPay: null, guidance: 'Async' });
  assert.match(d, /titles:\n- product lead\n\+ head of product/);
  assert.match(d, /minPay:\n- amount=80000.*\n\+ none/);
  assert.match(d, /\+ Async/);
  assert.doesNotMatch(d, /keywords/);
});

test('preferences pull, push and conflict', async () => {
  const t = mkdtempSync(join(tmpdir(), 'jk-')), w = world(), f = join(t, 'preferences.md');
  let race = false;
  const p = prefs(t, async (b: any) => { if (race && b.action === 'set_rules') w.kit.setRules({ guidance: 'raced' }); return w.kit.sync(b); });
  const edit = (a: string, b: string) => writeFileSync(f, readFileSync(f, 'utf8').replace(a, b));
  try {
    await p.pull(); await p.pull();
    edit('- payments', '- fintech');
    await assert.rejects(p.pull(), /unpushed/);
    assert.match(await p.diff(), /\+ fintech/);
    await assert.rejects(p.push(false), /confirmation/);
    assert.equal(w.kit.rules().v, 1);
    assert.equal((await p.push(true)).version, 2);
    assert.deepEqual(w.kit.rules().rules.keywords, ['fintech']);
    edit('- fintech', '- lending');
    w.kit.setRules({ keywords: ['insurance'] });
    await assert.rejects(p.push(true), /changed since[\s\S]*- insurance\n\+ lending/);
    assert.deepEqual(w.kit.rules().rules.keywords, ['insurance']);
    await p.pull(true);
    edit('- insurance', '- lending'); race = true;
    await assert.rejects(p.push(true), /changed since[\s\S]*raced/);
    assert.match(readFileSync(f, 'utf8'), /lending/);
  } finally { rmSync(t, { recursive: true }); }
});

test('work authorisation and SEA', () => {
  const r = parseRules({ ...RULES, workAuth: ['Portugal'], remoteFrom: ['Portugal'] });
  assert.equal(visaFor(J(), rules), 'off');
  assert.equal(visaFor(J({ location: 'Porto' }), r), 'none');
  assert.equal(visaFor(J({ location: 'Madrid, Spain' }), r), 'needed');
  assert.equal(visaFor(J({ location: 'Remote - Europe', remote: true }), r), 'none');
  assert.equal(visaFor(J({ location: 'Atlantis' }), r), 'unknown');
  for (const t of ['We are unable to sponsor visas.', 'Visa sponsorship is not available for this role.', 'Must be authorized to work without sponsorship.', 'We do not offer visa sponsorship.']) assert.ok(refusesVisa(t), t);
  for (const t of ['We offer visa sponsorship.', 'Sponsorship may be available.', 'Candidates with or without sponsorship welcome.']) assert.ok(!refusesVisa(t), t);
  const no = 'We cannot provide visa sponsorship.';
  assert.equal(evaluate(J({ location: 'Madrid', description: no }), r).why, 'no visa sponsorship');
  assert.ok(evaluate(J({ description: no }), r).ok);
  assert.match(buildPrompt(J(), r).system, /Never mention visas/);
  const sea = parseRules({ titles: ['product manager'], locations: ['Southeast Asia'] });
  assert.ok(evaluate(J({ location: 'SEA' }), sea).ok);
  assert.ok(!evaluate(J({ location: 'SF, NYC, SEA' }), sea).ok);
  assert.ok(evaluate(J({ location: 'SF / SEA' }), { ...sea, locations: ['Seattle'] }).ok);
});

test('only code misses make Worth a look; visa noise and empty blurbs dropped', () => {
  assert.equal(blurb('Acme', 'Acme'), ''); assert.equal(blurb('Acme builds payment tools for shops', 'Acme'), 'Acme builds payment tools for shops');
  const w = world({ model: () => reply(90, { miss: 'asks 5 years', gaps: 'Sponsorship unconfirmed; no SQL', company: 'x' }) });
  w.kit.setRules({ workAuth: ['Portugal'] }); w.kit.tick();
  const n = w.jobs().find((j) => j.job.company === 'Northwind Pay')!, g = w.jobs().find((j) => j.job.company === 'Globex')!;
  assert.equal(n.tier, 'Strong'); assert.equal(n.gaps, 'no SQL.'); assert.equal(n.about, '');
  assert.equal(g.gaps, 'no SQL.');
});

test('lead lookup, cap without description, preview rejects', () => {
  assert.equal(guessBoards('Contoso Travel Ltd', []).boards.length, 3);
  assert.ok(guessBoards('Contoso Technologies', []).boards.length <= 6);
  const urls: string[] = [];
  const w = world({ model: (q) => reply(/Contoso/.test(q.body!) ? 40 : 90), feed: (q) => {
    urls.push(q.url);
    if (q.url.includes('lever.co/v0/postings/contosotravel')) return { status: 200, body: JSON.stringify([{ id: 'c1', text: 'Product Lead', categories: { location: 'Porto' }, hostedUrl: 'https://jobs.lever.co/contosotravel/c1', descriptionPlain: 'Lead travel products.' }]) };
    return { status: 404, body: "" };
  } });
  w.g.rows.pop();
  w.kit.setRules({ boards: [] });
  const p = w.kit.preview();
  assert.deepEqual(p.picked, []); assert.deepEqual(p.review!.map((i) => i.company), ['Northwind Pay']);
  assert.deepEqual(p.rejected!.map((i) => [i.company, i.score, i.unverified]), [['Contoso Travel', 38, undefined]]);
  assert.ok(urls.length <= 12 && urls.every((u) => !u.includes('linkedin')));
  assert.match(renderBriefing(p).html, /Fit 38/);
  const v = world(); const f = v.kit.preview();
  assert.deepEqual(f.filtered, { 'in tracker': 1, title: 1, location: 1 });
  assert.match(renderBriefing(f).text, /Filtered out: /);
});

test('rescore and legacy rules', () => {
  let score = 50;
  const w = world({ model: () => reply(score) });
  const { workAuth, ...legacy } = w.kit.rules().rules;
  w.env.set('rules', [{ v: 1, at: 0, rules: legacy }]);
  assert.equal(w.kit.rules().rules.workAuth, null);
  w.kit.tick(); assert.equal(w.calls, 3);
  score = 90;
  assert.equal(w.kit.rescore(), 'done'); assert.equal(w.calls, 6);
  const b: any = w.kit.sync({ action: 'briefing' }); assert.equal(b.picked.length, 3);
  w.kit.sync({ action: 'skip', ref: b.picked[0].ref, reason: 'no' });
  w.env.set('caps', { ...CAPS_EARLY, jobsPerDay: 7 });
  w.kit.rescore(); assert.equal(w.calls, 7);
  const live = world({ shadow: false }); live.kit.tick();
  const before = live.calls; live.kit.rescore(); assert.equal(live.calls, before); // only the filtered job is checked again, without a model call
});

test('live rates with cache and fallback', () => {
  const body = (k = 1) => JSON.stringify({ result: 'success', base_code: 'USD', rates: Object.fromEntries(Object.entries(FX).map(([c, v]) => [c, c === 'USD' ? 1 : k / v])) });
  const http = (b: string) => (reqs: { url: string }[]) => reqs.map(() => ({ status: 200, body: b }));
  const c = refresh(null, http(body(1.1)), 0, true);
  assert.ok(Math.abs(c.rates!.AED - FX.AED / 1.1) < 0.001); assert.equal(c.shared, undefined);
  assert.equal(refresh(c, () => { throw new Error('cached'); }, 1000, true), c);
  assert.throws(() => parseRates(body(5)));
  assert.deepEqual(refresh(c, http(body(5)), 2 * 864e5, true).rates, c.rates);
  assert.equal(refresh(null, () => { throw new Error('down'); }, 0, true).rates, undefined);
  setRates(c.rates); assert.ok(yearlyUsd(100, 'AED', 'year')! < 100 * FX.AED); setRates();
});

test('shared defaults and tuning rules', () => {
  assert.ok(parseShared(readFileSync('defaults.json', 'utf8')).boards.length > 10);
  assert.throws(() => parseShared('{"schema":1,"visaRefusals":["we are looking for"]}'));
  assert.throws(() => parseShared('{"schema":1,"boards":[{"kind":"lever","slug":"../x"}]}'));
  assert.throws(() => parseRules({ ...RULES, okayScore: 90 }));
  assert.throws(() => parseRules({ ...RULES, seniorityWords: ['guru=wizard'] }));
  tune(['lx=lisbon'], ['guru=lead'], ['visas are off the table']);
  assert.ok(evaluate(J({ location: 'LX' }), rules).ok); assert.equal(levelOf('Guru PM'), 4); assert.ok(refusesVisa('Sorry, visas are off the table'));
  tune();
  const r = parseRules({ ...RULES, strongScore: 90, okayScore: 70, scoringNotes: 'Favour B2B', maxStrong: 1, minBriefing: 0, maxWorthALook: 0 });
  assert.equal(tierOf(85, undefined, r), 'Okay'); assert.match(buildPrompt(J(), r).system, /Favour B2B/);
  assert.equal(select([{ tier: 'Strong' }, { tier: 'Strong' }, { tier: 'Worth a look' }], r).picked.length, 1);
  assert.deepEqual(fromMarkdown(toMarkdown(r)), r);
  assert.equal(fromMarkdown(toMarkdown(r).split('\n## strongScore')[0]).strongScore, 80);
  const shared = JSON.stringify({ schema: 1, boards: [{ kind: 'lever', slug: 'globex', company: 'Globex' }] });
  const feed = (q: Req) => (q.url === DEFAULTS_URL ? { status: 200, body: shared } : undefined);
  const w = world({ feed, model: () => reply(70) }); w.kit.setRules({ boards: [], useDirectory: true, strongScore: 90 }); w.kit.tick();
  assert.equal(w.jobs().find((j) => j.job.company === 'Globex')!.tier, 'Okay');
  const off = world({ feed, settings: { sharedDefaults: false } }); off.kit.setRules({ boards: [], useDirectory: true }); off.kit.tick();
  assert.ok(off.env.get<any>('briefing').stats.sources > 3);
});

test('rubric and grounded findings', () => {
  const r = parseRules({ ...RULES, profile: 'Senior PM with 8 years in payments. No treasury experience. Has not worked in insurance.', languages: ['English', 'Portuguese'],
    excludeKeywords: ['crypto', 'web3'], guidance: 'Prefer fintech. Exclude gambling companies and pure sales roles.' });
  const description = ['Acme builds payment tools for shops.', 'Responsibilities', 'Own the treasury roadmap for merchants', 'Requirements',
    '5+ years of product experience', 'Experience with treasury management', 'Hands-on insurance underwriting experience', 'Active CPA certification',
    "Bachelor's degree in engineering", 'Experience shipping 0-to-1 products', 'Deep payments knowledge', 'Fluent German required', 'Fluent Portuguese', 'French is a plus',
    'This role asks for 3-5 years in total', 'Experience in treasury or payments', 'At least 3 years of hands-on software development. This is mandatory.', 'Experience leading technical products or a background in computer science', 'Preferred qualifications', 'Experience in treasury operations', 'Kubernetes exposure', 'Hedging derivatives', 'Benefits', 'We will never ask for crypto payments. No crypto fees.'].join('\n');
  const job = J({ title: 'Product Manager', description });
  const f = (o: object, j: Job = job, rr = r) => applyFindings(parseScore(JSON.stringify({ ...fac(90), reason: 'Good overlap', gaps: '', company: '', violates: '', levelFit: 'fit', missingLanguage: '', missingMustHaves: [], ...o })), rr, j);
  const need = (n: string, quote: string, basis = 'distinct', profileQuote = '') => ({ need: n, quote, basis, profileQuote });
  const tre = need('treasury', 'Experience with treasury management', 'contradicted', 'No treasury experience');
  const ins = need('insurance underwriting', 'Hands-on insurance underwriting experience', 'contradicted', 'Has not worked in insurance');

  assert.deepEqual(f({}), { out: '', points: '88 = 88 (field: close; daily work: the same)', capped: false, score: 88, chance: 'high', gaps: '', factors: 'domain 3/4, work 4/4, reqs 3/3, level fit, chance high', reason: 'Good overlap' });
  assert.equal(f({ levelFit: 'unknown' }).score, 88);
  const jr = f({ levelFit: 'too_junior', levelQuote: 'asks for 3-5 years' });
  assert.equal(jr.reason, 'Excluded: Too junior ("asks for 3-5 years"). Model: Good overlap');
  assert.equal(f({ levelFit: 'too_junior' }).out, '');
  assert.equal(f({ levelFit: 'too_junior', levelQuote: 'entry level role' }).out, '');
  assert.equal(f({ levelFit: 'slightly_off', levelQuote: 'Product Manager' }).score, 79);
  assert.equal(f({ levelFit: 'slightly_off' }).score, 88);
  assert.equal(f({ levelFit: 'too_senior', levelQuote: 'Senior Product Manager' }, { ...job, title: 'Senior Product Manager' }).out, '');
  assert.equal(levelOf('Product Manager I'), 1); assert.equal(levelOf('Product Manager II'), 2);

  assert.match(f({ missingLanguage: 'German', languageQuote: 'Fluent German required' }).out, /Requires German/);
  assert.equal(f({ missingLanguage: 'German', languageQuote: 'Fluent Portuguese' }).out, '');
  assert.equal(f({ missingLanguage: 'Portuguese', languageQuote: 'Fluent Portuguese' }).out, '');
  assert.equal(f({ missingLanguage: 'French', languageQuote: 'French is a plus' }).out, '');

  assert.deepEqual(f({ gaps: 'No SQL', missingMustHaves: [tre] }), { out: '', points: '74 = 88 (field: close; daily work: the same) -14 missing treasury', capped: true, score: 74, chance: 'low', gaps: 'No SQL. Missing: treasury.', factors: 'domain 3/4, work 4/4, reqs 1/3, level fit, chance low', reason: 'Good overlap' });
  assert.match(f({ missingMustHaves: [tre, ins] }).out, /Missing treasury/);
  assert.equal(f({ missingMustHaves: [tre, tre] }).out, '');
  assert.match(f({ missingMustHaves: [need('CPA certification', 'Active CPA certification')] }).out, /Missing CPA/);
  const dev = 'At least 3 years of hands-on software development';
  assert.match(f({ missingMustHaves: [need(dev, dev, 'contradicted', 'Senior PM with 8 years')] }).out, /^Missing hands-on software development/);
  assert.equal(f({ missingMustHaves: [need(dev, dev)] }, job, { ...r, profile: 'Former software engineer, now a PM.' }).out, '');
  assert.ok(f({ missingMustHaves: [need('2+ years in treasury', 'Experience with treasury management', 'contradicted', 'No treasury experience')] }).capped);
  assert.equal(f({ missingMustHaves: [need('treasury', 'Experience in treasury or payments', 'contradicted', 'No treasury experience')] }).score, 88);
  assert.equal(f({ missingMustHaves: [need('technical products', 'Experience leading technical products')] }).score, 88);
  assert.equal(f({ gaps: 'no insurance experience; hedging derivatives; SQL not relevant here; pricing' }).gaps, 'pricing.');

  const lvl = (d: string, o = {}, title = 'Product Manager') => f(o, J({ title, description: 'Requirements\n' + d })).out;
  assert.equal(lvl('1-3 years of product experience'), 'Too junior ("1-3 years")');
  assert.match(lvl('1 to 3 years in product', { levelFit: 'role_too_senior', levelQuote: '1 to 3 years' }), /^Too junior/);
  assert.match(lvl('2-5 years in product', { levelFit: 'too_senior', levelQuote: '2-5 years in product' }), /^Too junior/);
  assert.equal(lvl('6+ years in product, with at least 1-2 years in APIs'), '');
  assert.equal(lvl('2-3+ years in product'), '');
  assert.equal(lvl('1-3 years in product', {}, 'Senior Product Manager'), '');
  assert.match(lvl('1-3 years in product', { violates: 'too_junior', violatesQuote: '1-3 years in product' }), /^Too junior/);
  for (const bad of ['SQL', need('treasury', 'Own the treasury roadmap', 'contradicted', 'No treasury experience'),
    need('treasury operations', 'Experience in treasury operations', 'contradicted', 'No treasury experience'),
    need('treasury', 'Experience with treasury management', 'contradicted', 'No treasury background at all'),
    need('treasury', 'Experience with treasury management', 'contradicted', '8 years in payments'),
    need('5+ years', '5+ years of product experience'), need("Bachelor's degree", "Bachelor's degree in engineering"),
    need('0-to-1 products', 'Experience shipping 0-to-1 products'), need('payments', 'Deep payments knowledge'), need('payouts', 'Experience with payouts')])
    assert.equal(f({ missingMustHaves: [bad] }).score, 88, JSON.stringify(bad));
  assert.equal(f({ missingMustHaves: [tre, ins] }, J()).gaps, 'No full description found.');
  assert.equal(applyFindings(parseScore(JSON.stringify({ ...fac(70), reason: 'r' })), r, job).score, 70);
  assert.throws(() => parseScore('{"score":70,"reason":"r"}'));
  const sc = (domainFit: number, workOverlap: number, o = {}, rr = r) => f({ domainFit, workOverlap, ...o }, job, rr).score;
  assert.ok(sc(4, 4) > sc(4, 3) && sc(4, 3) >= 80 && sc(3, 3) < 80 && sc(3, 2) >= 60 && sc(2, 2) < 60 && sc(4, 1) < 60);
  const lo = { ...r, okayScore: 50, strongScore: 70 };
  assert.equal(tierOf(sc(2, 2, {}, lo), undefined, lo), 'Okay'); assert.equal(sc(4, 4, { levelFit: 'slightly_off', levelQuote: 'Product Manager' }, lo), 69);
  assert.equal(sc(4, 3, { preference: 1 }), 91); assert.equal(sc(4, 3, { preference: 1 }, { ...r, guidance: '' }), 86);
  assert.equal(sc(4, 4, { requirements: 0, requirementsQuote: 'Hands-on insurance underwriting experience' }), 72);
  for (const q of ['', 'Experience in treasury operations', 'Deep payments knowledge', '5+ years of product experience', 'Experience in treasury or payments', 'Own the treasury roadmap'])
    assert.equal(sc(4, 4, { requirements: 0, requirementsQuote: q }), 93, q);
  const bare = (o: Partial<Job>, x = {}) => f({ domainFit: 4, workOverlap: 3, ...x }, J(o)).score;
  assert.equal(bare({ title: 'Product Manager, Payments' }), 76);
  assert.equal(bare({ title: 'Product Manager' }), 55);
  assert.equal(bare({ title: 'Product Manager' }, { company: 'Global card payments network' }), 76);
  assert.equal(bare({ title: 'Product Manager' }, { domainFit: 3, workOverlap: 4, company: 'Global card payments network' }), 55);
  assert.match(buildPrompt(J(), r).user, /Never guess/);

  const ex = (violates: string, violatesQuote: string, d = description, rr = r) => f({ violates, violatesQuote }, { ...job, description: d }, rr).out;
  assert.equal(ex('crypto, web3', 'Acme builds payment tools'), '');
  assert.equal(ex('crypto', 'never ask for crypto payments'), '');
  assert.match(ex('crypto, web3', 'leading crypto exchange', 'Acme is a leading crypto exchange.\nTrade crypto daily.'), /^crypto \(/);
  assert.equal(ex('crypto', 'banks and crypto firms', 'Our clients include banks and crypto firms.'), '');
  assert.match(ex('gambling', 'online gambling operator', 'Acme is an online gambling operator.'), /^gambling/);
  assert.equal(ex('too corporate', 'Acme builds payment tools'), '');
  assert.match(ex('crypto', 'Own stablecoin card products', 'Own stablecoin card products.\nSettle in digital assets.'), /^crypto \(/);
  assert.equal(ex('gambling', 'Acme builds payment tools'), '');
  const g = { ...r, guidance: 'Product management roles only. Exclude sales roles.' };
  assert.equal(ex('no experience in B2B products', 'Experience building B2B products', 'Experience building B2B products', g), '');
  assert.equal(ex('non-product role', 'Experience building B2B products', 'Experience building B2B products', g), '');
  assert.match(ex('sales role', 'carry a sales quota', 'You will carry a sales quota.', g), /^sales role/);

  const v = parseRules({ ...r, workAuth: ['Spain'] });
  assert.equal(ex('No visa sponsorship', 'Acme builds payment tools', description, v), '');
  assert.match(ex('', '', 'You must have the right to work in Portugal.', v), /No visa sponsorship \("must have the right to work"\)/);
  assert.equal(ex('No visa sponsorship', 'We cannot sponsor visas', 'We cannot sponsor visas.', parseRules({ ...r, workAuth: ['Portugal'] })), '');
  assert.ok(refusesVisa('Unfortunately we do not offer visa support.'));
  assert.ok(!refusesVisa('You must be legally authorized to work here. We offer visa sponsorship.'));

  const long = parseScore(JSON.stringify({ ...fac(50), reason: 'word '.repeat(100) })).reason;
  assert.ok(long.length <= 300 && /word…$/.test(long));
  const sys = buildPrompt(J(), r).system;
  assert.match(sys, /domainFit, the specific field[\s\S]*workOverlap, how much/); assert.match(sys, /English, Portuguese/); assert.match(sys, /Do not give an overall score/);
  const w = world({ model: (q) => reply(88, { levelFit: 'too_junior', levelQuote: JSON.parse(JSON.parse(q.body!).input[1].content.split('\n')[0]).title }) });
  w.kit.setRules({ seniority: [] }); w.kit.tick();
  assert.ok(w.jobs().filter((j) => j.state === 'scored').every((j) => !j.tier && j.ver!.startsWith('p7/') && /Model: Fits/.test(j.reason!)));
});

test('eval set', () => {
  const set = JSON.parse(readFileSync('eval/cases.json', 'utf8')), r = evalRules(set);
  assert.ok(set.cases.length >= 8);
  const seen: Record<string, number | null> = {};
  for (const c of set.cases) { const o = outcome(c, r, JSON.stringify(c.sample)); seen[c.name] = o.score; assert.ok(passes(c, o.got, o.score, seen[c.below]), `${c.name}: ${o.got}`); }
  assert.ok(!passes({ expect: ['okay'] } as any, 'okay', 70, 70));
  const bg = set.cases.find((c: any) => c.name === 'required-background');
  assert.equal(outcome(bg, r, JSON.stringify({ ...bg.sample, requirementsQuote: '' })).got, 'capped');
  assert.throws(() => privateFile('config.example.json', '.'), /outside the repo/);
  const t = mkdtempSync(join(tmpdir(), 'jk-'));
  try {
    writeFileSync(join(t, 'c.json'), JSON.stringify({ rules: { ...RULES, excludeKeywords: ['stripe'] } }));
    assert.ok(privateFile(join(t, 'c.json'), '.').endsWith('c.json'));
    const run = (...a: string[]) => execFileSync('node', ['dist/jobkit.mjs', 'eval', ...a], { encoding: 'utf8', stdio: 'pipe', env: { PATH: process.env.PATH } });
    assert.throws(() => run(), /XAI_API_KEY/);
    assert.match(run('--offline', '--config', join(t, 'c.json')), /excluded:excluded keyword[\s\S]*scored with your config/);
  } finally { rmSync(t, { recursive: true }); }
});

test('cross-source dedupe and per-company cap', () => {
  const li = J({ id: 'linkedin:1', url: 'https://l.test/1', title: 'Senior Product Manager – Cards', location: 'Greater Bengaluru Area' });
  const gh = J({ title: 'Senior Product Manager - Cards', location: 'India; Jakarta, Indonesia; Singapore' });
  assert.ok(sameJob(li, gh));
  assert.ok(!sameJob(li, { ...gh, location: 'Mumbai' }));
  assert.ok(!sameJob(li, { ...gh, title: 'Senior Product Manager - Lending' }));
  assert.ok(sameJob(J({ id: 'linkedin:2', url: 'https://l.test/2', title: 'Product Manager (m/w/d)', location: 'Berlin' }), J({ title: 'Product Manager - Berlin', location: 'Berlin, Germany' })));
  const mk = (c: string, tier: any, score: number) => ({ c, tier, score });
  const all = [mk('A', 'Strong', 95), mk('A Inc', 'Strong', 94), mk('A', 'Strong', 93), mk('B', 'Okay', 70), mk('A', 'Worth a look', 90)];
  const s = select(all, rules, (x) => x.c);
  assert.deepEqual(s.picked.map((x) => x.score), [95, 94, 70]); assert.equal(s.more.length, 2);
  assert.equal(select(all, { ...rules, maxPerCompany: 0 }, (x) => x.c).picked.length, 5);
  const w = world(); w.kit.tick();
  const g = w.jobs().find((j) => j.job.company === 'Globex')!;
  w.env.saveJobs([{ ...g, ref: 'J99', job: { ...g.job, id: 'linkedin:99', url: 'https://l.test/99', source: 'linkedin', verified: false, location: 'Spain' } }]);
  w.kit.rescore();
  assert.equal(w.jobs().find((j) => j.ref === 'J99')!.reason, 'duplicate'); assert.equal(w.calls, 6);
});

test('settings tab', () => {
  const w = world();
  let rows: string[][] = [];
  const row = (k: string) => rows.find((r) => r[3] === k)!;
  const val = (k: string) => row(k)[1];
  const edit = (k: string, v: string) => { row(k)[1] = v; };
  w.env.settingsTab = () => ({ read: () => rows.map((r) => r.slice()), write: (r) => { rows = r.map((x) => x.slice()); }, set: (i, v) => { rows[i][1] = v; }, add: (i, c) => { rows[i] = c; } });
  assert.deepEqual(FIELDS.map((f) => f[0]).sort(), Object.keys(DEFAULT_RULES).sort());
  assert.equal(w.kit.syncSettings(), ''); assert.equal(val('titles'), 'product manager, product lead'); assert.equal(val('minPay'), '80000 EUR per year');
  assert.ok(!/test-key|usdPerDay|shadow|apiKey/i.test(JSON.stringify(rows)));
  w.kit.syncSettings(); assert.equal(w.kit.rules().v, 1);

  edit('languages', 'English, French'); edit('minPay', '5,000 USD / month, firm'); edit('workAuth', 'none'); edit('seniorityFlexible', 'FALSE');
  w.kit.tick();
  const r = w.kit.rules().rules;
  assert.deepEqual([r.languages, r.minPay!.amount, r.minPay!.flexible, r.workAuth, r.seniorityFlexible], [['English', 'French'], 5000, false, [], false]);
  assert.equal(w.env.get<any>('run').v, 2);

  edit('okayScore', 'lots'); edit('keywords', 'lending');
  w.kit.preview();
  assert.match(val('_status'), /Not applied.*Okay score/); assert.equal(val('keywords'), 'lending');
  assert.deepEqual(w.kit.rules().rules.keywords, ['payments']);
  assert.match((w.kit.sync({ action: 'status' }) as any).settingsError, /Okay score/);
  assert.match(w.env.get<any>('preview').errors[0], /Settings tab/);
  edit('okayScore', '60'); w.kit.syncSettings();
  assert.deepEqual(w.kit.rules().rules.keywords, ['lending']); assert.match(val('_status'), /Up to date/);

  edit('locations', 'Spain');
  w.kit.setRules({ guidance: '=cmd()' });
  assert.equal(val('guidance'), "'=cmd()"); assert.deepEqual(w.kit.rules().rules.locations, ['Spain']);
  assert.equal(w.kit.rules().rules.guidance, '=cmd()');
  edit('locations', 'Italy'); w.kit.setRules({ locations: ['France'] });
  assert.equal(val('locations'), 'Italy'); assert.match(val('_status'), /also changed elsewhere/);
  edit('locations', 'France'); assert.equal(w.kit.syncSettings(), '');
  w.kit.sync({ action: 'revert_rules', confirmed: true }); assert.equal(val('locations'), 'Spain');

  const before = w.calls; edit('_rescore', 'TRUE');
  assert.equal(w.kit.tick(), 'done'); assert.ok(w.calls > before); assert.equal(val('_rescore'), 'FALSE');
  assert.equal(w.kit.tick(), 'idle');
  assert.equal(val('_run'), 'Live. Last check-in: 2027-01-04 08:00 UTC. Next run: tomorrow, 2027-01-05 08:00 UTC.');
  edit('_rescore', 'TRUE'); assert.equal(w.kit.rescore(), 'done'); assert.equal(val('_rescore'), 'FALSE');
  rows.pop(); rows.pop(); edit('keywords', 'cards'); w.t += 15 * 60e3; w.kit.checkIn(true);
  assert.equal(val('keywords'), 'cards'); assert.match(val('_run'), /^Live/);
  w.env.set('killed', true); w.env.set('live', null); w.kit.checkIn(); assert.match(val('_run'), /^Stopped\. Last check-in: 2027/);
  w.kit.syncSettings(); assert.match(val('_run'), /^Stopped/);
  w.env.set('killed', null); w.env.set('live', true);

  w.kit.setRules({ locations: ['Lisbon, Portugal', 'Rome'], boards: [{ kind: 'lever', slug: 'acme', company: 'Acme', eu: true }], minPay: { amount: 100, currency: 'USD', period: 'month', margin: 0.07 } });
  const saved = w.kit.rules();
  w.env.set('tabState', { v: saved.v, vals: Object.fromEntries(FIELDS.map(([k]) => [k, '~'])) });
  assert.equal(w.kit.syncSettings(), ''); assert.deepEqual(w.kit.rules().rules, saved.rules); assert.equal(show('locations', saved.rules), 'Lisbon, Portugal; Rome');
  rows = []; w.kit.syncSettings(); assert.equal(val('locations'), 'Lisbon, Portugal; Rome');
});

test('tracker matching and rechecks', () => {
  const T = (company: string, title: string, location = 'Lisbon', url = '') => ({ id: 'tracker:1', company, title, location, url });
  const L = (title: string, company = 'Acme', location = 'Lisbon, Portugal') => J({ id: 'linkedin:4000000009', url: 'https://www.linkedin.com/jobs/view/4000000009', title, company, location });
  const yes: [string, string][] = [
    ['Senior Product Manager, GPN', 'Senior Product Manager, GPN (Global Payments Network)'],
    ['Senior Product Manager - EMEA Expansion', 'Senior Product Manager, EMEA Expansion (vacancy 1234)'],
    ['Senior Product Manager - Payouts', 'Senior Product Manager, Payouts (R0012345)'],
    ['Senior Product Manager, Payouts', 'Sr PM Payouts - Req ID 55667'],
    ['Senior Product Manager (Payments)', 'Senior Product Manager, Payments'],
    ['(Senior) Product Manager Payments', 'Senior Product Manager, Payment'],
  ];
  for (const [a, b] of yes) assert.ok(inTracker(L(a), T('Acme', b, 'Lisbon, on site', 'https://acme.jobs/job/x-1234')), b);
  const no: [string, string][] = [
    ['Senior Product Manager', 'Senior Product Manager, International Expansion'],
    ['Senior Product Manager', 'Senior Product Manager, International Expansion (EU payments)'],
    ['Senior Product Manager', 'Senior Product Manager (Payments)'],
    ['Senior Product Manager (Cards)', 'Senior Product Manager (Lending)'],
    ['Senior Product Manager, Payments (Cards)', 'Senior Product Manager, Payments (Lending)'],
    ['Product Manager, Payments', 'Senior Product Manager, Payments (vacancy 1234)'],
  ];
  for (const [a, b] of no) assert.ok(!inTracker(L(a), T('Acme', b)), `${a} / ${b}`);
  assert.ok(inTracker(L('Product Lead, Cards'), T('Acme (Oldname)', 'Product Lead, Cards')));
  assert.ok(inTracker(L('Product Lead, Cards', 'Oldname'), T('Acme (Oldname)', 'Product Lead, Cards')));
  assert.ok(!inTracker(L('Product Lead, Cards'), T('Acme', 'Product Lead, Cards (vacancy 1234)', 'Madrid')));
  assert.ok(inTracker(L('Product Lead'), T('Acme', 'Title unknown (LinkedIn job 4000000009)')));
  const gh = (n: number) => `https://job-boards.greenhouse.io/acme/jobs/${n}`;
  assert.ok(!inTracker(J({ id: 'greenhouse:1000001', url: gh(1000001), title: 'Product Lead, Cards' }), T('Acme', 'Product Lead, Cards (EU)', 'Lisbon', gh(1000002))));

  // A lead that only matches once merged with its board posting.
  const url = 'https://jobs.lever.co/contosotravel/c1';
  const feed = (q: Req) => (q.url.includes('lever.co/v0/postings/contosotravel') ? { status: 200, body: JSON.stringify([{ id: 'c1', text: 'Product Lead', categories: { location: 'Porto' }, hostedUrl: url, descriptionPlain: 'Lead travel products.' }]) } : { status: 404, body: '' });
  const w = world({ feed });
  w.g.rows[1] = ['Contoso Travel', 'Unlisted title', 'Porto', url, '', '', '', '', 'Applied'];
  w.kit.setRules({ boards: [] }); w.kit.tick();
  assert.equal(w.jobs().find((j) => j.job.company === 'Contoso Travel')!.reason, 'in tracker'); assert.equal(w.calls, 1); // one web search

  // Added to the tracker while scoring, then before a rescore.
  let add = true;
  const v = world({ model: () => { if (add) { add = false; v.g.rows.push(['Globex', 'Product Lead (vacancy 999)', 'Madrid']); } return reply(); } });
  v.kit.tick();
  const of = (c: string) => v.jobs().find((j) => j.job.company === c)!;
  assert.equal(of('Globex').reason, 'in tracker');
  assert.ok(!v.env.get<any>('briefing').picked.some((i: any) => i.company === 'Globex'));
  v.g.rows.push(['Northwind Pay (NW)', 'Senior PM - Payments [R12345]', 'Lisbon']);
  const calls = v.calls; v.kit.rescore();
  assert.equal(of('Northwind Pay').reason, 'in tracker'); assert.equal(v.calls, calls + 1);
});

test('configured level, language and place rules', () => {
  const base = parseRules({ ...RULES, seniority: ['senior', 'lead'], seniorityFlexible: true,
    juniorYearsMax: 9, openYearsNeedSenior: true, flexibleLeveling: true, languagePreference: 'strong', languages: ['English'],
    locations: ['India', 'Europe', 'Singapore'], homePlaces: ['India'], specialistGap: 'keep', minPay: { amount: 6000, currency: 'USD', period: 'month' },
    levelRules: ['place=India|title=senior product manager|not=lead, group|action=below', 'company=Xendit|title=product manager|not=senior, lead, staff, director|action=far below'] });
  const job = (o: Partial<Job>) => J({ location: 'Bengaluru', ...o });
  assert.match(evaluate(job({ title: 'Product Manager', description: 'Requirements\n6-9 years of product experience' }), base).why || '', /6-9 years/);
  assert.equal(evaluate(job({ title: 'Senior Product Manager', description: 'Requirements\n5+ years of product experience' }), base).ok, true);
  assert.match(evaluate(job({ title: 'Product Manager', description: 'Requirements\n5+ years of product experience' }), base).why || '', /5\+ years/);
  assert.equal(evaluate(job({ title: 'Product Lead', description: 'This role is open to candidates with varying levels of experience. The final job title, grade, and compensation will be calibrated and re-leveled accordingly based on the successful candidate\'s qualifications.\nRequirements\n6-9 years of experience' }), base).ok, true);
  assert.match(evaluate(job({ company: 'Xendit', title: 'Product Manager', location: 'Singapore', description: 'Own developer experience.' }), base).why || '', /well below/);
  const scored = applyFindings(parseScore(JSON.stringify({ domainFit: 'core', workOverlap: 'same', requirements: 'met', preference: 'none', reason: 'Close match', gaps: '', company: '', violates: '', levelFit: 'fit', missingLanguage: '', missingMustHaves: [] })), base,
    job({ title: 'Senior Product Manager', description: 'Requirements\nPayments experience' }));
  assert.ok(scored.score < 80 && !scored.out);
  const lang = applyFindings(parseScore(JSON.stringify({ domainFit: 4, workOverlap: 4, requirements: 3, preference: 0, reason: 'Close match', gaps: '', company: '', violates: '', levelFit: 'fit', missingLanguage: '', missingMustHaves: [] })), base,
    job({ title: 'Senior Product Manager', location: 'Milan', description: 'Italian is highly recommended.\nRequirements\nPayments onboarding' }));
  assert.match(lang.out, /Italian/);
  const mild = applyFindings(parseScore(JSON.stringify({ domainFit: 4, workOverlap: 4, requirements: 3, preference: 0, reason: 'Close match', gaps: '', company: '', violates: '', levelFit: 'fit', missingLanguage: '', missingMustHaves: [] })), base,
    job({ title: 'Senior Product Manager', location: 'Bengaluru', description: 'Italian is a plus.\nRequirements\nPayments onboarding' }));
  assert.equal(mild.out, '');
  const beside = applyFindings(parseScore(JSON.stringify({ domainFit: 4, workOverlap: 4, requirements: 3, preference: 0, reason: 'Close match', gaps: '', company: '', violates: '', levelFit: 'fit', missingLanguage: '', missingMustHaves: [] })), base,
    job({ title: 'Senior Product Manager', location: 'Bengaluru', description: 'Fluent English required; Swedish is an advantage.\nRequirements\nPayments onboarding' }));
  assert.equal(beside.out, '');
  const away = applyFindings(parseScore(JSON.stringify({ domainFit: 'adjacent', workOverlap: 'some', requirements: 'met', preference: 'none', reason: 'Some overlap', gaps: '', company: '', violates: '', levelFit: 'fit', missingLanguage: '', missingMustHaves: [] })), base,
    job({ title: 'Senior Product Manager', location: 'Milan', description: 'Messaging products for clinics.' }));
  assert.match(away.out, /Outside your home places a job needs/);
  assert.throws(() => parseRules({ ...RULES, specialistGap: 'maybe' }));
  assert.throws(() => parseSettings({ model: 'grok-9' }, DEFAULT_SETTINGS));
  assert.equal(parseSettings({ model: 'grok-4.6', reasoningEffort: 'high' }, DEFAULT_SETTINGS).model, 'grok-4.6');
});

test('regional match bars and closed year ranges', () => {
  assert.equal(DEFAULT_RULES.homePlaces.length, 0); assert.equal(DEFAULT_RULES.relaxedMatchPlaces.length, 0);
  const loose = applyFindings(parseScore(JSON.stringify({ domainFit: 'adjacent', workOverlap: 'some', requirements: 'met', preference: 'none', reason: 'Match', gaps: '', company: '', violates: '', levelFit: 'fit', missingLanguage: '', missingMustHaves: [] })), parseRules(RULES), J({ location: 'Milan', description: 'Requirements\nPayments experience' }));
  assert.equal(loose.out, '');
  assert.equal(DEFAULT_RULES.juniorYearsMax, 0); assert.equal(DEFAULT_SETTINGS.model, 'grok-4.20-0309-non-reasoning');
  const bars = parseRules({ ...RULES, locations: ['India', 'Europe', 'Singapore', 'Dubai', 'Bangkok'], seniority: ['senior', 'lead'], seniorityFlexible: true,
    juniorYearsMax: 8, openYearsNeedSenior: false, flexibleLeveling: true, homePlaces: ['India'],
    relaxedMatchPlaces: ['Dubai', 'Abu Dhabi', 'Southeast Asia'],
    levelRules: ['place=India|title=senior product manager|not=lead, group|action=below'] });
  const job = (o: Partial<Job>) => J({ title: 'Senior Product Manager', description: 'Requirements\nPayments experience', ...o });
  const score = (domainFit: string, workOverlap: string, o: Partial<Job> = {}) => applyFindings(parseScore(JSON.stringify({
    domainFit, workOverlap, requirements: 'met', preference: 'none', reason: 'Match', gaps: '', company: '', violates: '',
    levelFit: 'fit', missingLanguage: '', missingMustHaves: [] })), bars, job(o));

  assert.match(score('close', 'some', { location: 'Milan' }).out, /Outside your home places a job needs/);
  assert.match(score('close', 'most', { location: 'Lisbon' }).out, /^$/);
  assert.match(score('adjacent', 'most', { location: 'London' }).out, /Outside your home places a job needs/);
  assert.equal(score('close', 'some', { location: 'Dubai' }).out, '');
  assert.equal(score('close', 'some', { location: 'Abu Dhabi' }).out, '');
  assert.equal(score('close', 'some', { location: 'Singapore' }).out, '');
  assert.equal(score('close', 'some', { location: 'Bangkok' }).out, '');
  assert.match(score('adjacent', 'some', { location: 'Singapore' }).out, /In this place a job needs/);
  assert.equal(score('adjacent', 'some', { location: 'Bengaluru' }).out, '');
  assert.equal(score('weak', 'general', { location: 'Mumbai' }).out, '');
  assert.match(score('close', 'some', { location: 'Milan' }).out, /Outside your home places a job needs/);

  const years = (description: string, title = 'Senior Product Manager', location = 'Bengaluru') =>
    evaluate(job({ title, location, description }), bars);
  assert.match(years('Requirements\n4-6 years required').why || '', /4-6 years/);
  assert.match(years('Requirements\n6-8 years of product experience').why || '', /6-8 years/);
  assert.equal(years('Requirements\n6-9 years of product experience').ok, true);
  assert.equal(years('Requirements\n6+ years of product experience').ok, true);
  assert.equal(years('Requirements\nAt least 6 years of product experience').ok, true);
  assert.match(years('Own payments products.', 'Product Manager, 3-5 years').why || '', /3-5 years/);
  const indiaSenior = score('core', 'same', { location: 'Bengaluru', description: 'Requirements\nPayments experience' });
  assert.ok(!indiaSenior.out && indiaSenior.score < 80);
  assert.match(years('Requirements\n4-6 years required', 'Senior Product Manager', 'Bengaluru').why || '', /4-6 years/);
  assert.equal(evaluate(job({ location: 'Milan', description: 'Requirements\n4-6 years required' }), parseRules({ ...RULES, juniorYearsMax: 0 })).ok, true);
});

const auth = (from: string) => { const d = from.match(/@([^>]+)/)![1]; return `mx.google.com; dkim=pass header.i=@${d} header.s=s1; spf=pass (google.com: domain designates 1.2.3.4) smtp.mailfrom=x@${d}; dmarc=pass (p=REJECT) header.from=${d}`; };
const app = (name: string, o: Partial<Email> = {}): Email => {
  const f = apps.find((a) => a.name === name)!;
  return { id: name, from: f.from, subject: f.subject, text: f.text, html: '', at: 1, auth: auth(o.from || f.from), ...o };
};
const confirm = (id: string, company: string, title: string, at: number, extra = ''): Email =>
  app('lever', { id, at, from: `${company} <no-reply@hire.lever.co>`, subject: `Thank you for applying to ${company}`, text: `Hi Sam,\n\nWe received your application for the ${title} role at ${company}.\n${extra}` });

test('application emails: parsing', () => {
  for (const f of apps as any[]) {
    const a: any = parseApplied(app(f.name), '2027-01-04');
    if (!f.want) { assert.equal(a, null, f.name); continue; }
    assert.ok(a, f.name); assert.equal(a.day, '2027-01-04');
    for (const k in f.want) if (k === 'doubt') assert.ok(a.doubt?.startsWith(f.want[k]), `${f.name}: ${a.doubt}`); else assert.equal(a[k], f.want[k], `${f.name} ${k}`);
    if (!f.want.doubt) assert.equal(a.doubt, undefined, f.name);
  }
  assert.ok(!isAlert(app('linkedin'), [])); assert.deepEqual(parseLinkedIn(app('linkedin')), []);
  assert.ok(!isAlert(app('linkedin-viewed'), []));
  assert.ok(!isAlert(mail({ from: 'me@example.com', subject: 'Fwd: hello', text: '---------- Forwarded message ---------\nFrom: <jobs-noreply@linkedin.com>\nSubject: Sam, your application was sent to Acme\n' + fx('linkedin.txt') }), ['me@example.com']));
  assert.ok(isAlert(mail({ from: 'LinkedIn <jobs-noreply@linkedin.com>' }), []));

  const html = '<p>Your application was sent to Acme</p><a href="https://www.linkedin.com/comm/jobs/view/4000000077/?x=1"><table><tr><td>Data Analyst</td></tr><tr><td>Acme · Rome, Italy (On-site)</td></tr></table></a><p>Applied on January 4</p><h2>Similar jobs</h2><a href="https://www.linkedin.com/comm/jobs/view/4000000078/"><div>Other Role</div><div>Acme</div><div>Rome</div></a>';
  const h = parseApplied(app('linkedin', { subject: 'Sam, your application was sent to Acme', text: '', html }), 'd')!;
  assert.deepEqual([h.title, h.location, h.url], ['Data Analyst', 'Rome, Italy', 'https://www.linkedin.com/jobs/view/4000000077/']);

  const p = (text: string, o: Partial<Email> = {}) => parseApplied({ ...confirm('x', 'Acme', 'X', 1), text, ...o }, 'd');
  assert.equal(p('Thank you for applying to Acme for the Sales and Marketing Manager position. We will review it.')!.title, 'Sales and Marketing Manager');
  assert.equal(p('We have received your application for the following position:\n\nSenior Buyer\n\nRegards')!.title, 'Senior Buyer');
  for (const no of ['We have decided not to proceed.', 'We are unable to offer you an interview.', 'We have filled this role.', 'We will not be progressing your application.', 'We hope our paths cross again.', 'Please keep an eye on future openings.', 'We regret to inform you that the search ended.'])
    assert.equal(p('Thank you for applying for the Data Analyst role. We received many applications. ' + no), null, no);
  assert.equal(p('We received your application for the Data Analyst role. Once we have reviewed your application we will be in touch. If we are not moving forward, we will let you know.')!.doubt, undefined);
  assert.equal(p('We received your application.', { subject: 'Re: Thank you for applying' }), null);

  assert.match(parseApplied(app('lever', { auth: '' }), 'd')!.doubt!, /verified/);
  assert.ok(verified('mx.google.com; dkim=pass header.d=mail.acme.com', 'acme.com'));
  assert.ok(!verified('mx.google.com; dkim=pass header.d=evil.test; spf=pass smtp.mailfrom=a@evil.test', 'acme.com'));
  assert.ok(!verified('mx.google.com; dkim=pass header.d=acme.com; dmarc=fail header.from=acme.com', 'acme.com'));
  assert.ok(!verified('evil.test; dmarc=pass header.from=acme.com', 'acme.com'));
  assert.match(appliedQuery(5000), /"thank you for applying".*from:ashbyhq\.com.*-from:me.*after:5$/);
});

test('application emails: planning', () => {
  const at = Date.parse('2027-01-04T08:00:00Z');
  const A = (o: Partial<Applied> = {}): Applied => ({ id: 'a', at, day: '2027-01-04', company: 'Acme', title: 'Senior Product Manager, Payments', location: '', url: '', req: '', via: 'Greenhouse', subject: 's', ...o });
  const R = (o: Partial<Row> = {}): Row => { const r = { id: 'tracker:1', company: 'Acme', title: 'Senior PM - Payments', location: 'Lisbon', url: '', status: 'Shortlisted', applied: '', source: '', ...o }; return { ...r, open: r.status === 'Shortlisted' }; };
  const act = (a: Partial<Applied>, ...rows: Partial<Row>[]) => { const p = plan(A(a), rows.map(R)); return p.act === 'flag' ? p.why : p.act; };
  assert.equal(act({}), 'add');
  assert.equal(act({}, { company: 'Globex' }), 'add');
  assert.equal(act({}, { title: 'Head of Finance' }), 'add');
  assert.equal(act({}, {}), 'update');
  assert.equal(act({}, { company: 'Acme (Oldname)' }), 'update');
  for (const status of ['Applied', 'Interviewing', 'Offer', 'Rejected', 'Skipped', 'Closed', 'On hold']) assert.equal(act({}, { status }), 'keep');
  assert.match(act({}, { status: '' }), /no status/);
  assert.match(act({}, {}, { id: 'tracker:2', status: 'Applied' }), /2 tracker rows/);
  assert.match(act({ title: '' }, {}), /no role title/);
  assert.equal(act({ title: '' }, { status: 'Applied', applied: '3 Jan 2027' }), 'keep');
  assert.match(act({ title: 'Senior Product Manager' }, {}), /may be/);
  assert.match(act({}, { title: 'Role title not confirmed' }), /may be/);
  assert.match(act({ company: 'Acme India' }, {}), /may be/);
  assert.match(act({ title: 'Growth Lead' }, { status: 'Applied', applied: '2027-01-04', source: 'LinkedIn (from email)' }), /same application/);
  assert.match(act({ doubt: 'unclear sender' }, {}), /unclear/);
  assert.equal(act({ req: 'R0012345', title: 'Other name' }, { title: 'Something (R0012345)' }, { id: 'tracker:2', title: 'Other name (R0099999)' }), 'update');
  assert.equal(act({ req: 'R0012345' }, { title: 'Senior PM - Payments (R0099999)' }), 'add');
  assert.equal(act({ url: 'https://www.linkedin.com/jobs/view/4000000001/', title: 'Renamed' }, { title: 'Unknown (LinkedIn job 4000000001)' }), 'update');
});

test('application emails: tracking runs', () => {
  const H = 36e5, D = 24 * H;
  const setup = (shadow: boolean) => {
    const w = world({ shadow });
    const box: Email[] = [], queries: string[] = [], log: string[] = [];
    w.env.mail = (q, _t, skip) => { if (!skip) return [mail()]; queries.push(q); return box.filter((e) => skip.indexOf(e.id) < 0); };
    w.env.backup = () => { log.push('backup@' + w.g.writes); };
    const col = (k: string) => Object.keys(COLUMNS).indexOf(k);
    const cell = (i: number, k: string) => w.g.rows[i][col(k)] || '';
    const row = (o: Record<string, string>) => { const r = Object.keys(COLUMNS).map((k) => o[k] || ''); w.g.rows.push(r); return w.g.rows.length - 1; };
    const next = () => { w.t += D; assert.equal(w.kit.tick(), 'done'); return w.env.get<any>('briefing'); };
    return { w, box, queries, log, cell, row, next };
  };

  // Off by default.
  const off = setup(false); off.box.push(confirm('1', 'Fabrikam', 'Data Analyst', off.w.t));
  off.w.kit.tick(); assert.equal(off.queries.length, 0); assert.equal((off.w.kit.sync({ action: 'status' }) as any).trackApplications, false);

  const { w, box, queries, log, cell, row, next } = setup(false);
  const open = row({ company: 'Globex', role: 'Product Lead', status: 'Shortlisted', notes: 'Mine' });
  const dated = row({ company: 'Wingtip', role: 'Staff Software Engineer', status: 'Shortlisted', applied: '2027-01-01' });
  const final = row({ company: 'Adatum', role: 'Operations Lead - Madrid', status: 'Rejected' });
  row({ company: 'Tailspin', role: '(Senior) Data Analyst – Growth', status: 'Shortlisted' }); row({ company: 'Tailspin', role: '(Senior) Data Analyst – Growth', status: 'Interviewing' });
  const snap = JSON.stringify(w.g.rows[final]);
  w.kit.setTracking(true);
  const t = w.t + H;
  box.push(confirm('old', 'Oldco', 'Data Analyst', w.t - H), app('linkedin', { at: t }), app('greenhouse', { at: t + 60e3, text: app('greenhouse').text.replace(/https\S+/, '') }),
    confirm('g', 'Globex', 'Product Lead', t), app('lever', { at: t }), app('rippling', { at: t }), app('ashby', { at: t }), app('greenhouse-no-role', { at: t }),
    app('workday', { at: t }), app('reject-soft', { at: t }), app('free-mail', { at: t }));
  const b = next();
  assert.ok(queries[0].endsWith('after:' + Math.floor((t - H) / 1000)));
  assert.deepEqual(log, ['backup@0']);
  const res = b.applications.map((a: any) => `${a.result}:${a.company}`).sort();
  assert.deepEqual(res, ['added:Litware', 'added:Northwind Pay', 'check:Fabrikam', 'check:Fabrikam', 'check:Tailspin', 'updated:Globex', 'updated:Wingtip']);
  assert.equal(cell(open, 'status'), 'Applied'); assert.equal(cell(open, 'applied'), '2027-01-04'); assert.match(cell(open, 'notes'), /^Mine \| Recorded from a confirmation email/);
  assert.equal(cell(dated, 'status'), 'Applied'); assert.equal(cell(dated, 'applied'), '2027-01-01');
  assert.equal(JSON.stringify(w.g.rows[final]), snap);
  const n = w.g.rows.findIndex((r) => r[0] === 'Northwind Pay');
  assert.deepEqual(['role', 'status', 'applied', 'source', 'link'].map((k) => cell(n, k)), ['Senior Product Manager, Payments', 'Applied', '2027-01-04', 'LinkedIn (from email)', 'https://www.linkedin.com/jobs/view/4000000001/']);
  assert.match(cell(n, 'notes'), /confirmation email/);
  assert.ok(w.g.rows.some((r) => r[1] === 'Finance Manager, Treasury'));
  assert.ok(!w.g.rows.some((r) => r[0] === 'Oldco' || r[0] === 'Fabrikam'));
  assert.ok(!b.picked.some((i: any) => /Northwind|Globex/.test(i.company)));
  assert.match(renderBriefing(b).text, /Applications from email\n[\s\S]*Please check: Fabrikam[\s\S]*no role title/);
  assert.equal((w.kit.sync({ action: 'briefing' }) as any).applications.length, 7);

  // Nothing repeats, a later twin is ignored, and the backup happens once.
  const count = w.g.rows.length;
  box.push(confirm('twin', 'Northwind Pay', 'Senior Product Manager, Payments', w.t + H));
  assert.equal(next().applications, undefined); assert.equal(w.g.rows.length, count);
  box.push(confirm('new', 'Fabrikam', 'Data Analyst', w.t + H));
  w.sent.length = 0;
  assert.equal(next().applications[0].result, 'added'); assert.equal(log.length, 1);
  assert.match(w.sent[0].text, /Added as Applied: Data Analyst at Fabrikam/);

  // Switching off and on starts afresh.
  w.kit.setTracking(false); box.push(confirm('gap', 'Gapco', 'Data Analyst', w.t + H)); w.t += 2 * H; w.kit.setTracking(true);
  assert.equal(next().applications, undefined);

  // A failed backup blocks writes and the mail is retried.
  const f = setup(false); f.w.kit.setTracking(true); f.w.env.backup = () => { throw new Error('quota'); };
  f.box.push(confirm('1', 'Fabrikam', 'Data Analyst', f.w.t + H));
  assert.match(f.next().errors.join(), /Application emails: quota/); assert.ok(!f.w.g.rows.some((r) => r[0] === 'Fabrikam'));
  f.w.env.backup = () => {};
  assert.equal(f.next().applications[0].result, 'added');

  // Shadow mode only reports, and still hides queued, scored and snoozed suggestions.
  const s = setup(true); s.w.kit.setTracking(true);
  s.w.kit.tick();
  const [j1, j2, j3] = s.w.jobs().filter((j) => j.tier);
  s.w.env.saveJobs([{ ...j1, shown: undefined }, { ...j2, state: 'queued', tier: undefined, shown: undefined }]);
  s.w.kit.sync({ action: 'later', ref: j3.ref, days: 1 });
  for (const j of [j1, j2, j3]) s.box.push(confirm(j.ref, j.job.company, j.job.title, s.w.t + H, j.job.url));
  const sb = s.next();
  assert.equal(s.w.g.writes, 0); assert.equal(s.log.length, 0);
  assert.deepEqual(sb.applications.map((a: any) => a.result), ['would add', 'would add', 'would add']);
  assert.equal(sb.picked.length, 0);
  assert.ok(s.w.jobs().filter((j) => [j1, j2, j3].some((x) => x.ref === j.ref)).every((j) => j.reason === 'applied'));
  s.w.env.saveJobs([{ ...j1, ref: 'J90', job: { ...j1.job, id: 'x:1', url: 'https://example.com/90', company: 'Elsewhere', aliases: [] } }]);
  assert.equal(s.w.kit.rescore(), 'done'); assert.equal(s.w.env.get<any>('briefing').applications.length, 3);
});

test('application emails: settings switch', () => {
  const w = world();
  let rows: string[][] = [];
  w.env.settingsTab = () => ({ read: () => rows.map((r) => r.slice()), write: (r) => { rows = r.map((x) => x.slice()); }, set: (i, v) => { rows[i][1] = v; }, add: (i, c) => { rows[i] = c; } });
  w.kit.syncSettings();
  assert.deepEqual([rows[41][3], rows[42][3], rows[42][1]], ['_run', '_track', 'no']);
  rows.pop(); w.kit.syncSettings(); assert.equal(rows[42][1], 'no'); // added on upgrade
  rows[42][1] = 'Yes'; w.kit.tick();
  assert.ok(w.kit.tracking()); assert.equal(w.env.get('trackSince'), w.t); assert.equal(rows[42][1], 'yes');
  w.t += 60e3; w.kit.setRules({ keywords: ['cards'] });
  assert.equal(rows[42][1], 'yes'); assert.equal(w.env.get('trackSince'), w.t - 60e3);
  rows[42][1] = 'maybe'; assert.match(w.kit.syncSettings(), /yes or no/); assert.equal(rows[42][1], 'yes');
  rows[42][1] = 'no'; w.kit.syncSettings(); assert.ok(!w.kit.tracking());
});

test('run visibility: an early rescore or manual run keeps the scheduled run', () => {
  const w = world(); w.kit.tick();
  w.t = Date.parse('2027-01-05T04:35:00Z'); assert.equal(w.kit.rescore(), 'done');
  assert.match(w.kit.nextRun(), /^today, 2027-01-05 08:00 UTC/);
  w.t += 60e3; assert.equal(w.kit.runNow(), 'done'); assert.match(w.kit.nextRun(), /^today/);
  w.t = Date.parse('2027-01-05T08:05:00Z'); w.sent.length = 0;
  assert.equal(w.kit.tick(), 'done'); assert.match(w.kit.nextRun(), /^tomorrow, 2027-01-06/);
  assert.match(w.sent[0].subject, /no new roles for 2027-01-05/); assert.match(w.sent[0].text, /Next run: tomorrow/);
  assert.equal(w.kit.tick(), 'idle');
  w.t += 36e5; assert.equal(w.kit.rescore(), 'done'); assert.equal(w.kit.tick(), 'idle'); // a later rescore does not repeat it
  assert.deepEqual(w.kit.report().log.map((l) => l.kind), ['Rescore', 'Daily run', 'Run now', 'Rescore', 'Daily run']);
  const day = w.env.get<any[]>('history')!.find((h) => h.day === '2027-01-05'); assert.equal(day.scored, 6);
  w.env.set('killed', true); assert.match(w.kit.nextRun(), /Resume/);
});

test('run visibility: paused scoring is explained and retries by itself', () => {
  let broke = true;
  const w = world({ model: () => (broke ? { status: 429, body: 'used all available credits' } : reply()) }); w.kit.tick();
  let r = w.kit.report();
  assert.match(w.sent[0].subject, /out of API credit/); assert.match(w.sent[0].text, /do not need a new key/);
  assert.match(r.log[0].result, /out of API credit/); assert.match(r.problem, /3 job\(s\) are waiting/); assert.match(r.problem, /hourly/); assert.equal(r.log[0].waiting, 3);
  const calls = w.calls; assert.equal(w.kit.tick(), 'idle');
  w.t += 36e5; assert.equal(w.kit.tick(), 'done'); assert.equal(w.calls, calls + 1); assert.equal(w.sent.length, 1); // one free probe, no repeat email
  broke = false; w.t += 36e5; assert.equal(w.kit.tick(), 'done');
  r = w.kit.report(); assert.equal(r.problem, ''); assert.equal(r.log.length, 1); assert.deepEqual([r.log[0].result, r.log[0].scored, r.log[0].shown], ['Finished', 3, 3]);
  assert.match(w.sent[1].subject, /3 role/); assert.equal((w.kit.sync({ action: 'briefing' }) as any).picked.length, 3); assert.equal(w.kit.tick(), 'idle');

  broke = true; const v = world({ model: () => (broke ? { status: 401, body: '' } : reply()) }); v.kit.tick();
  broke = false; v.kit.retrySoon(); assert.equal(v.kit.tick(), 'done'); assert.equal(v.kit.report().log[0].scored, 3);
});

test('run visibility: progress, crashes and the Run log tab', () => {
  const w = world({ feed: (q) => { if (/greenhouse|lever|ashby/.test(q.url)) w.t += 5 * 60e3; return undefined; } });
  let tab: string[][] = [];
  w.env.settingsTab = () => ({ read: () => [], write() {}, set() {}, add() {} }); w.env.runLog = (rows) => { tab = rows; };
  assert.equal(w.kit.tick(), 'checkpoint');
  assert.match(tab[0][1], /^Running: /); assert.equal(tab[6][2], 'Running'); assert.match(w.kit.nextRun(), /^tomorrow/);
  w.kit.tick(); assert.equal(tab[6][2], 'Finished'); assert.match(tab[1][1], /^tomorrow/);
  const c = world(), load = c.env.loadJobs; c.env.loadJobs = () => { throw new Error('boom'); };
  assert.throws(() => c.kit.tick()); assert.match(c.kit.report().problem, /boom/); assert.match(c.kit.report().log[0].result, /retry/);
  c.env.loadJobs = load; assert.equal(c.kit.tick(), 'done'); assert.equal(c.kit.report().problem, '');
});

test('a noted level costs a little but never drops a job, and a closed range below the limit still rejects', () => {
  const rule = (action: string) => parseRules({ ...RULES, seniority: ['senior', 'lead'], juniorYearsMax: 9, flexibleLeveling: true, locations: ['India'], homePlaces: ['India'],
    levelRules: [`place=India|title=senior product manager|action=${action}`] });
  const note = rule('note'), job = (description: string) => J({ title: 'Senior Product Manager', location: 'Bengaluru', description });
  const score = (r: typeof note, levelFit = 'slightly_below') => applyFindings(parseScore(JSON.stringify({ domainFit: 'core', workOverlap: 'same', requirements: 'met', preference: 'none', reason: 'Match', gaps: '',
    company: '', violates: '', levelFit, levelQuote: 'Payments experience', missingLanguage: '', missingMustHaves: [] })), r, job('Requirements\nPayments experience'));
  assert.equal(score(note).score, score(note, 'fit').score); assert.match(score(note).points, /-4 slightly below your level/);
  const bar = (okayScore: number) => applyFindings(parseScore(JSON.stringify({ domainFit: 'core', workOverlap: 'same', requirements: 'met', preference: 'none', reason: 'Match', gaps: '', company: '', violates: '', levelFit: 'fit', missingLanguage: '', missingMustHaves: [],
    domainQuote: 'Payments experience', workQuote: 'Payments experience' })), { ...note, okayScore, strongScore: 100 }, job('Requirements\nPayments experience')).score;
  const top = bar(50) + 4; assert.equal(bar(top - 2), top - 2); assert.equal(bar(top), top); assert.equal(bar(top + 1), top - 4);
  assert.ok(score(note).score > score(rule('below')).score);
  assert.match(score(note).gaps, /slightly below your experience/);
  assert.match(buildPrompt(job('x'), note).system, /slightly below their experience/);
  assert.doesNotMatch(buildPrompt(job('x'), rule('below')).system, /slightly below their experience/);
  const why = (r: typeof note, d: string) => evaluate(job(d), r).why || '';
  assert.match(why(note, 'Requirements\n5-7 years of product experience'), /5-7 years/);
  assert.equal(why(note, 'Requirements\n5+ years of product experience'), '');
  assert.equal(why(note, 'Requirements\n8-12 years of product experience'), '');
  const pay = '\nCompensation is determined based on your experience.', grade = '\nThe final title and grade will be determined based on your experience.';
  for (const r of [note, rule('accept')]) assert.match(why(r, 'Requirements\n5-7 years of product experience' + pay), /5-7 years/);
  assert.match(why(note, 'Requirements\n5-7 years of product experience' + grade), /5-7 years/);
  assert.equal(why(rule('below'), 'Requirements\n5-7 years of product experience' + grade), '');
});

const posting = (o: object = {}) => `<html><head><script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': [{ '@type': 'JobPosting', title: 'Senior Product Manager', hiringOrganization: { name: 'Fabrikam' },
  jobLocation: [{ address: { addressLocality: 'Gurgaon', addressCountry: 'IN' } }], description: '&lt;p&gt;Own payments products.&lt;/p&gt;&lt;p&gt;Requirements: 8+ years of product experience.&lt;/p&gt;' + ' Lead the roadmap with partners.'.repeat(12), ...o }] })}</script></head><body>Jobs</body></html>`;

test('a web page counts as the posting only when company, title and place match', () => {
  const lead = J({ id: 'linkedin:5', source: 'linkedin', company: 'Fabrikam India', location: 'Gurugram, Haryana, India', verified: false }), now = Date.parse('2027-01-04'), u = 'https://careers.fabrikam.example/jobs/5';
  const read = (html: string, l = lead) => readPosting(l, u, html, now);
  const ok = read(posting())!;
  assert.match(ok.description!, /8\+ years/); assert.equal(ok.verified, true); assert.equal(ok.url, u); assert.equal(ok.company, 'Fabrikam India');
  assert.equal(read(posting({ title: 'Senior Product Designer' })), null); assert.equal(read(posting({ title: 'Product Manager' })), null);
  assert.equal(read(posting({ hiringOrganization: { name: 'Globex' } })), null);
  assert.equal(read(posting({ jobLocation: { address: { addressLocality: 'Bengaluru', addressCountry: 'India' } } })), null);
  assert.ok(read(posting({ jobLocation: { address: { addressCountry: 'India' } } })));
  assert.equal(read(posting({ validThrough: '2026-11-01' })), null); assert.equal(read(posting() + 'This job is no longer available'), null);
  const plain = (h: string, place = 'Gurgaon') => `<title>${h}</title><h1>${h}</h1><p>Fabrikam India, ${place}</p><p>Requirements</p>` + '<p>Product work with partners and teams.</p>'.repeat(20);
  assert.ok(read(plain('Senior Product Manager'))); assert.equal(read(plain('All open jobs')), null); assert.equal(read(plain('Senior Product Manager', 'Berlin')), null);
  assert.deepEqual(parseLinks('{"urls":["https://a.example/1","https://www.linkedin.com/jobs/view/1","javascript:x","http://b.example","https://a.example/1"]}'), ['https://a.example/1']);
  const q = JSON.parse(findRequest('k', lead).body!); // nothing about the candidate leaves with a search
  assert.deepEqual(Object.keys(JSON.parse(q.input[1].content)), ['title', 'company', 'location']); assert.equal(q.tools[0].type, 'web_search');
});

test('alert jobs are searched on the web, then scored on the full posting or sent to manual review', () => {
  const links = (urls: string[]): Res => ({ status: 200, body: JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ urls }) }] }], usage: { cost_in_usd_ticks: 4e8 } }) });
  const page = posting({ hiringOrganization: { name: 'Contoso Travel' }, title: 'Product Lead', jobLocation: { address: { addressLocality: 'Porto', addressCountry: 'PT' } } });
  const run = (find: () => Res, html = page) => {
    const asked: string[] = [], w = world({ model: (r) => { const b = JSON.parse(r.body!); if (b.tools) { asked.push(JSON.parse(b.input[1].content).company); return find(); } return reply(85, { domainFit: 4, workOverlap: 1 }); },
      feed: (r) => (/careers\.contoso/.test(r.url) ? { status: 200, body: html } : undefined) });
    w.g.rows.splice(1); w.kit.tick();
    return { w, asked, job: w.jobs().find((j) => j.job.company === 'Contoso Travel')!, mail: w.sent[w.sent.length - 1].text };
  };
  const hit = run(() => links(['https://careers.contoso.example/1']));
  assert.deepEqual(hit.asked, ['Contoso Travel']); assert.equal(hit.job.job.url, 'https://careers.contoso.example/1'); assert.equal(hit.job.job.verified, true); assert.equal(hit.job.state, 'scored');
  assert.match(hit.mail, /Searched the web for 1 posting\(s\) missing from the alert, and found 1/);
  assert.ok(Math.abs(hit.w.kit.ledger().findUsd! - 0.04) < 1e-9);
  hit.w.kit.rescore(); // the page is read again without a second search
  assert.equal(hit.asked.length, 1); assert.equal(hit.w.jobs().find((j) => j.ref === hit.job.ref)!.state, 'scored');
  const miss = run(() => links(['https://careers.contoso.example/1']), '<h1>All jobs</h1>');
  assert.equal(miss.job.state, 'review'); assert.match(miss.job.reason!, /Possible posting, not confirmed: https:\/\/careers\.contoso/); assert.match(miss.job.job.url, /linkedin/);
  assert.match(run(() => links([])).job.reason!, /found no matching posting/);
  const broke = run(() => ({ status: 402, body: 'out of credit' }));
  assert.equal(broke.job.state, 'queued'); assert.ok(!broke.job.finds); // tried again once the account works
});

test('titles that state a dealbreaker are rejected without a posting, with the words quoted', () => {
  const r = parseRules({ ...RULES, juniorYearsMax: 9 }), why = (title: string) => evaluate(J({ title, verified: false }), r).detail || '';
  assert.match(why('Senior Product Manager (5-7 yrs)'), /5-7 yrs/); assert.match(why('Senior Product Manager, 5 to 7 years experience'), /5 to 7 years/);
  assert.match(why('Senior Product Manager - Mandarin required'), /"Mandarin required"/); assert.match(why('Senior Product Manager (German-speaking)'), /"German-speaking"/); assert.match(why('Senior Product Manager, fluent in French'), /"fluent in French"/);
  for (const t of ['Senior Product Manager (10+ years)', 'Senior Product Manager (8-12 years)', 'Senior Product Manager, Mandarin preferred', 'Senior Product Manager, German Market', 'Senior Product Manager, fluent in English']) assert.equal(why(t), '');
});

test('manual review: the answer updates the sheet, tracker and score', () => {
  const rows: string[][] = [['Ref', 'Job', 'Company', 'Location', 'Link', 'Why', 'Answer', 'Reason', 'Description', 'Result']];
  const tab = { read: () => rows.map((r) => r.slice()), add: (x: string[][]) => { rows.push(...x.map((r) => r.slice())); }, result: (i: number, v: string) => { rows[i][9] = v; }, remove: (i: number) => { rows.splice(i, 1); }, url: () => 'https://sheet.example/#gid=1' };
  const make = (shadow: boolean) => {
    rows.splice(1);
    const w = world({ shadow: shadow ? undefined : false, feed: () => ({ status: 404, body: '' }) });
    w.env.reviewTab = () => tab; w.g.rows.splice(1); w.kit.tick();
    return w;
  };
  const text = 'Own payments products. ' + 'Lead the roadmap with partners. '.repeat(12), put = (i: number, o: Record<number, string>) => { for (const k in o) rows[i][+k] = o[k]; };
  let w = make(false);
  const job = (i: number) => w.jobs().find((j) => j.ref === rows[i][0])!;
  assert.equal(rows.length, 3); assert.ok([1, 2].every((i) => job(i).state === 'review'));
  const mail = w.sent[w.sent.length - 1]; assert.match(mail.subject, /2 to review/); assert.match(mail.text, /Manual review required/); assert.match(mail.html, /href="https:&#47;&#47;sheet|sheet\.example/);

  put(1, { 6: 'Interested', 7: 'great team' }); put(2, { 6: 'Not for me', 7: 'too junior' }); w.t += 9e5; w.kit.tick();
  assert.match(rows[1][9], /^Added to your tracker/); assert.match(rows[2][9], /^Closed/);
  assert.ok(w.g.rows.some((r) => r.includes('Shortlisted') && r.some((c) => /great team/.test(c)))); assert.ok(w.g.rows.some((r) => r.includes('Skipped')));
  assert.equal(w.jobs().find((j) => j.ref === rows[2][0])!.reason, 'You said no: too junior');
  const n = w.g.rows.length; w.t += 9e5; w.kit.tick(); assert.equal(w.g.rows.length, n); // applied once
  w.t += 9 * 864e5; w.kit.tick(); assert.ok(rows.length <= 1 || !rows.slice(1).some((r) => /^Added|^Closed/.test(r[9]))); // settled rows are cleared

  w = make(true); put(1, { 6: 'Interested' }); w.t += 9e5; w.kit.tick();
  assert.match(rows[1][9], /^Noted: .*shadow/); assert.equal(w.g.rows.length, 1);
  w.env.set('settings', { ...w.kit.settings(), shadow: false }); w.t += 9e5; w.kit.tick();
  assert.match(rows[1][9], /^Added/); assert.equal(w.g.rows.length, 2); // written once tracker writes are on

  w = make(false); put(1, { 8: 'Requirements' }); put(2, { 8: text }); w.t += 9e5; w.kit.tick();
  assert.match(rows[1][9], /^Please check/); assert.match(rows[2][9], /^Please check/); // a paste spread over rows is not scored
  const calls = w.calls; put(1, { 8: text }); put(2, { 8: '' }); w.t += 9e5; w.kit.tick();
  assert.equal(w.calls, calls + 1); assert.match(rows[1][9], /^Scored \d+: (Strong|Okay)/); assert.ok(job(1).job.description);
  assert.ok(w.g.rows.some((r) => r.includes('Shortlisted'))); assert.match(w.sent[w.sent.length - 1].subject, /1 role/);
  w.kit.sync({ action: 'review', ref: rows[2][0], answer: 'not_for_me', text: 'no' }); assert.match(rows[2][9], /^Closed/);
});

test('every daily run picks up jobs that were never scored, however old', () => {
  let up = false;
  const w = world({ model: (r) => (!up ? { status: 402, body: 'out of credit' } : JSON.parse(r.body!).tools ? { status: 200, body: '{}' } : reply()) });
  w.g.rows.splice(1); w.kit.tick(); const waiting = () => w.jobs().filter((j) => j.state === 'queued').length, first = waiting();
  assert.ok(first > 1);
  for (let d = 0; d < 9; d++) { w.t += 864e5; w.kit.tick(); }
  assert.ok(waiting() > 0); assert.equal(w.jobs().filter((j) => j.state === 'expired').length, 0);
  assert.ok(w.jobs().some((j) => j.state === 'review' && /could not search the web for it yet/.test(j.reason!)));
  const old = w.jobs().find((j) => j.state === 'queued')!; w.env.saveJobs([{ ...old, ref: 'J900', state: 'expired', reason: undefined, job: { ...old.job, id: 'linkedin:4999999999', url: 'https://www.linkedin.com/jobs/view/4999999999/', company: 'Older Co', source: 'linkedin', verified: false, description: undefined } }]);
  up = true; w.t += 864e5; w.kit.tick();
  assert.equal(waiting(), 0); assert.equal(w.jobs().find((j) => j.ref === old.ref)!.state, 'scored');
  assert.ok((w.kit.sync({ action: 'briefing' }) as any).picked.some((i: any) => i.ref === old.ref)); // still shown after ten days
  assert.ok(['scored', 'review'].includes(w.jobs().find((j) => j.ref === 'J900')!.state)); // dropped by an older version without being scored
});
