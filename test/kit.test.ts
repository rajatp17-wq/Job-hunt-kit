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
import { dataDir, diffRules, fromMarkdown, prefs, toMarkdown } from '../src/prefs';
import { DEFAULT_RULES, parseRules, parseSettings, DEFAULT_SETTINGS, type Job } from '../src/config';
import { Kit, type Env, type Rec } from '../src/engine';
import { evaluate, refusesVisa, sameJob, select, tierOf, visaFor } from '../src/match';
import { blurb, buildPrompt, CAPS_EARLY, grok, maxCost, record, reserve, rollLedger, settle } from '../src/model';
import { renderBriefing, type Mail } from '../src/render';
import { applyDetail, gmailQuery, guessBoards, parseFeed, parseLinkedIn, type Email, type Req, type Res } from '../src/sources';
import { escCell, escHtml, linkKey, parsePay, safeUrl } from '../src/text';
import { COLUMNS, guessMap, Tracker } from '../src/tracker';
import feeds from './fixtures/feeds.json';

const fx = (f: string) => readFileSync('test/fixtures/' + f, 'utf8');
const mail = (o: Partial<Email> = {}): Email => ({ id: 'm1', from: 'LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>', subject: 'New jobs', text: fx('linkedin.txt'), html: '', ...o });
const RULES = { profile: 'Synthetic PM with payments experience.', titles: ['product manager', 'product lead'], keywords: ['payments'], seniority: ['senior', 'lead'],
  locations: ['Europe'], remote: 'from', remoteFrom: ['Europe'], minPay: { amount: 80000, currency: 'EUR', period: 'year' }, useDirectory: false,
  boards: [{ kind: 'greenhouse', slug: 'northwind', company: 'Northwind Pay' }, { kind: 'lever', slug: 'globex', company: 'Globex' }, { kind: 'ashby', slug: 'initech', company: 'Initech' }] };
const rules = parseRules(RULES);
const J = (o: Partial<Job> = {}): Job => ({ id: 'greenhouse:1', source: 'greenhouse', title: 'Senior Product Manager', company: 'Acme', location: 'Lisbon', url: 'https://example.com/1', verified: true, ...o });

const reply = (score = 85, extra = {}): Res => ({ status: 200, body: JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text',
  text: JSON.stringify({ score, reason: 'Fits <b>well</b>', gaps: '', company: 'A company', violates: '', miss: '', ...extra }) }] }], usage: { input_tokens: 1000, output_tokens: 100 } }) });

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
  assert.ok(maxCost(grok, q) <= (4000 * 1.25 + 500 * 2.5) / 1e6 + 1e-9);
  const body = JSON.parse(grok.request('k', 's', 'u').body!); assert.equal(body.max_output_tokens, 500); assert.equal(body.store, false);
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
  assert.equal(w.g.writes, 0); assert.equal(w.jobs().length, 3);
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
      getRange: (r: number, c: number, nr = 1, nc = 1) => ({ setFontWeight() {}, setWrap() {}, setFontColor() {}, setNumberFormat() {}, insertCheckboxes() { return this; }, getValues: () => vals(r, c, nr, nc), getDisplayValues: () => vals(r, c, nr, nc), setDataValidation() {},
        setValue: (v: any) => { d[r - 1][c - 1] = v; }, setValues: (v: any[][]) => v.forEach((row, i) => { d[r - 1 + i] = [...row]; }) }) };
    return s;
  };
  const ctx: any = {
    PropertiesService: { getUserProperties: () => ({ getProperty: (k: string) => store[k] ?? null, setProperty: (k: string, v: string) => { store[k] = v; }, deleteProperty: (k: string) => { delete store[k]; } }) },
    LockService: { getUserLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { flush() {}, openById: (id: string) => books[id], newDataValidation: () => ({ requireValueInList: () => ({ build() {} }) }),
      create: () => { const id = 'book' + Object.keys(books).length, sh = [mkSheet('Sheet1')]; return (books[id] = { getId: () => id, getSheets: () => sh, getSheetByName: (n: string) => sh.find((s) => s.getName() === n), insertSheet: (n: string) => { sh.push(mkSheet(n)); return sh[sh.length - 1]; } }); } },
    Session: { getActiveUser: () => ({ getEmail: () => user }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }), getScriptTimeZone: () => 'Etc/UTC' },
    Utilities: { formatDate: (d: Date) => d.toISOString().slice(0, 13).replace('T', ' '), getUuid: () => crypto.randomUUID(), sleep() {}, base64DecodeWebSafe: (s: string) => Buffer.from(s, 'base64url'), newBlob: (b: Buffer) => ({ getDataAsString: () => b.toString() }) },
    ScriptApp: { getProjectTriggers: () => triggers, deleteTrigger: () => triggers.pop(), newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => triggers.push({ getUniqueId: () => 'u1' }) }) }) }) },
    Gmail: { Users: { Messages: { list: () => ({ messages: [{ id: '1' }] }), get: () => ({ payload: { headers: [{ name: 'From', value: 'jobalerts-noreply@linkedin.com' }], parts: [{ mimeType: 'text/plain', body: { data: Buffer.from(fx('linkedin.txt')).toString('base64url') } }] } }) } } },
    UrlFetchApp: { fetchAll: (r: any[]) => r.map((q) => ({ getResponseCode: () => 200, getContentText: () => (q.method ? reply().body : '{"jobs":[]}') })) },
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
  const b = post({ action: 'briefing', token }).ok; assert.equal(b.picked.length, 2); assert.equal(b.shadow, true);
  assert.equal(Object.keys(books).length, 1);
  assert.ok(sent.every((m) => m.to === 'owner@example.com'));
  user = 'owner@example.com';
  const jobsTab = books.book0.getSheetByName('Jobs').d;
  assert.deepEqual([...jobsTab[0].slice(5)], ['json', 'score', 'reason', 'location', 'link']); assert.equal(jobsTab[1][6], 79);
  books.book0.getSheetByName('Jobs').d.forEach((r: any[], i: number) => { jobsTab[i] = r.slice(0, 6); }); // pre-upgrade layout
  assert.match(ctx.api('rescore'), /finished/); assert.equal(jobsTab[0][9], 'link'); assert.match(jobsTab[1][9], /linkedin/);
  assert.match(ctx.api('state').settingsUrl, /#gid=7$/); assert.equal(books.book0.getSheetByName('Settings').d[3][3], 'titles');
  ctx.api('shadow', { on: false });
  assert.equal(post({ action: 'applied', token, ref: b.picked[0].ref }).ok.tracker, 'added');
  ctx.api('stop'); assert.equal(triggers.length, 0);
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
  assert.equal(n.tier, 'Strong'); assert.equal(n.gaps, 'no SQL'); assert.equal(n.about, '');
  assert.match(g.gaps!, /Sponsorship/);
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
  assert.deepEqual(p.picked.map((i) => [i.company, i.tier, i.score]), [['Northwind Pay', 'Okay', 79]]);
  assert.deepEqual(p.rejected!.map((i) => [i.company, i.score, i.unverified]), [['Contoso Travel', 40, undefined]]);
  assert.ok(urls.length <= 12 && urls.every((u) => !u.includes('linkedin')));
  assert.match(renderBriefing(p).html, /40\/100/);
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
  assert.throws(() => live.kit.rescore(), /No recent jobs/);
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
  assert.equal(tierOf(85, undefined, r), 'Okay'); assert.match(buildPrompt(J(), r).system, /90-100: clear target[\s\S]*Favour B2B/);
  assert.equal(select([{ tier: 'Strong' }, { tier: 'Strong' }, { tier: 'Worth a look' }], r).picked.length, 1);
  assert.deepEqual(fromMarkdown(toMarkdown(r)), r);
  assert.equal(fromMarkdown(toMarkdown(r).split('\n## strongScore')[0]).strongScore, 80);
  const shared = JSON.stringify({ schema: 1, boards: [{ kind: 'lever', slug: 'globex', company: 'Globex' }] });
  const feed = (q: Req) => (q.url === DEFAULTS_URL ? { status: 200, body: shared } : undefined);
  const w = world({ feed }); w.kit.setRules({ boards: [], useDirectory: true, strongScore: 90 }); w.kit.tick();
  assert.equal(w.jobs().find((j) => j.job.company === 'Globex')!.tier, 'Okay');
  const off = world({ feed, settings: { sharedDefaults: false } }); off.kit.setRules({ boards: [], useDirectory: true }); off.kit.tick();
  assert.ok(off.env.get<any>('briefing').stats.sources > 3);
});

test('rubric and separate findings', () => {
  const r = parseRules({ ...RULES, languages: ['English', 'Portuguese'] });
  const f = (o: object, full = true) => applyFindings(parseScore(JSON.stringify({ score: 90, reason: 'r', gaps: '', company: '', violates: '', levelFit: 'fit', missingLanguage: '', missingMustHaves: [], ...o })), r, full);
  assert.deepEqual(f({}), { out: '', score: 90, gaps: '' });
  assert.equal(f({ levelFit: 'unknown' }).score, 90);
  assert.equal(f({ levelFit: 'too_junior' }).out, 'Too junior');
  assert.equal(f({ levelFit: 'slightly_off' }).score, 79);
  assert.equal(f({ missingLanguage: 'German' }).out, 'Requires German');
  assert.equal(f({ missingLanguage: 'Portuguese' }).out, '');
  assert.deepEqual(f({ missingMustHaves: ['SQL'] }), { out: '', score: 79, gaps: 'Missing: SQL.' });
  assert.match(f({ missingMustHaves: ['SQL', 'Kubernetes'] }).out, /Missing SQL/);
  assert.equal(f({ missingMustHaves: ['SQL', 'Kubernetes'] }, false).out, '');
  assert.equal(applyFindings(parseScore('{"score":70,"reason":"r"}'), r, true).score, 70);
  const sys = buildPrompt(J(), r).system;
  assert.match(sys, /35-59: plausible but unremarkable/); assert.match(sys, /English, Portuguese/);
  const w = world({ model: () => reply(90, { levelFit: 'too_junior' }) }); w.kit.tick();
  assert.ok(w.jobs().every((j) => !j.tier && j.ver!.startsWith('p3/')));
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
  w.env.settingsTab = () => ({ read: () => rows.map((r) => r.slice()), write: (r) => { rows = r.map((x) => x.slice()); }, set: (i, v) => { rows[i][1] = v; } });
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

  w.kit.setRules({ locations: ['Lisbon, Portugal', 'Rome'], boards: [{ kind: 'lever', slug: 'acme', company: 'Acme', eu: true }], minPay: { amount: 100, currency: 'USD', period: 'month', margin: 0.07 } });
  const saved = w.kit.rules();
  w.env.set('tabState', { v: saved.v, vals: Object.fromEntries(FIELDS.map(([k]) => [k, '~'])) });
  assert.equal(w.kit.syncSettings(), ''); assert.deepEqual(w.kit.rules().rules, saved.rules); assert.equal(show('locations', saved.rules), 'Lisbon, Portugal; Rome');
  rows = []; w.kit.syncSettings(); assert.equal(val('locations'), 'Lisbon, Portugal; Rome');
});
