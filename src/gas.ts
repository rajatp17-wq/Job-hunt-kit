import { parseRules, parseSettings, type Settings } from './config';
import { Kit, type Env, type Rec, type ReviewTab } from './engine';
import { parseCaps, PROVIDERS, reserve, settle } from './model';
import { renderMail } from './render';
import type { Email, Res } from './sources';
import { escCell, safeUrl } from './text';
import { COLUMNS, guessMap, STATUSES, type Grid } from './tracker';
import { PAGE } from './page';
import { show } from './sheetcfg';
import { draftRequest, formToRules, keyRequest, keyVerdict, parseDraft, plainError, START } from './start';

declare const PropertiesService: any, LockService: any, SpreadsheetApp: any, UrlFetchApp: any, Gmail: any, MailApp: any,
  Session: any, Utilities: any, ScriptApp: any, HtmlService: any, ContentService: any;

const props = () => PropertiesService.getUserProperties();
const IN_SHEET = ['rules', 'decisions', 'briefing', 'preview', 'run', 'history', 'watch', 'noBoard', 'defaults', 'tabState', 'apps', 'log'];
const CHUNK = 40000;

let book: any;
/** The spreadsheet this script lives in, or null for a standalone script. */
function host() { try { return SpreadsheetApp.getActiveSpreadsheet() || null; } catch { return null; } }
function sheet(name: string, head: string[]) {
  if (!book) {
    const id = props().getProperty('settingsSheet');
    if (id) book = SpreadsheetApp.openById(id);
    else if (host()) {
      book = host(); props().setProperty('settingsSheet', book.getId());
      if (!book.getSheetByName('State')) book.insertSheet('State').hideSheet();
    } else { book = SpreadsheetApp.create('Job kit (private settings)'); props().setProperty('settingsSheet', book.getId()); book.getSheets()[0].setName('State'); }
  }
  let sh = book.getSheetByName(name);
  if (!sh) sh = book.insertSheet(name);
  if (sh.getLastRow() === 0) sh.appendRow(head);
  return sh;
}
const stateSheet = () => sheet('State', ['key', 'json']);
const JOB_HEAD = ['ref', 'company', 'role', 'state', 'tier', 'json', 'score', 'reason', 'location', 'link', 'points'];
const jobSheet = () => sheet('Jobs', JOB_HEAD);
const chunks = (s: string) => { const o: string[] = []; for (let i = 0; i < s.length; i += CHUNK) o.push('~' + s.slice(i, i + CHUNK)); return o; };
const unchunk = (c: any[]) => JSON.parse(c.filter((x) => x !== '').map((x) => String(x).slice(1)).join(''));
function writeRow(sh: any, row: number, vals: any[]) {
  const width = Math.max(vals.length, sh.getLastColumn());
  if (width > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns());
  if (row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 200);
  sh.getRange(row, 1, 1, width).setValues([vals.concat(Array(width - vals.length).fill(''))]);
}

let depth = 0;
function mutex<T>(fn: () => T): T {
  if (depth) return fn();
  const lock = LockService.getUserLock();
  if (!lock.tryLock(30000)) throw new Error('Busy, try again');
  depth++;
  try { return fn(); } finally { SpreadsheetApp.flush(); depth--; lock.releaseLock(); }
}

function settingsSheet() {
  stateSheet();
  let sh = book.getSheetByName('Settings');
  if (!sh) {
    sh = book.insertSheet('Settings', 0);
    sh.setFrozenRows(1); sh.setColumnWidth(1, 200); sh.setColumnWidth(2, 420); sh.setColumnWidth(3, 420);
    sh.getRange('A1:D1').setFontWeight('bold'); sh.getRange('B:C').setWrap(true); sh.getRange('D:D').setFontColor('#999999');
  }
  return sh;
}
const settingsTab = () => {
  const sh = settingsSheet();
  return {
    read: () => sh.getDataRange().getDisplayValues(),
    set: (r: number, v: string) => sh.getRange(r + 1, 2).setValue(v === 'FALSE' ? false : v),
    add: (r: number, cells: string[]) => { sh.getRange(r + 1, 2).setNumberFormat('@'); sh.getRange(r + 1, 1, 1, 4).setValues([cells]); },
    write: (rows: string[][]) => {
      sh.getRange(4, 2, rows.length - 3, 1).setNumberFormat('@'); // keep typed values as text
      sh.getRange(1, 1, rows.length, 4).setValues(rows);
      sh.getRange(3, 2).insertCheckboxes().setValue(rows[2][1] === 'TRUE');
    },
  };
};

/** Rewrites the Run log tab: status lines on top, then one row per run, newest first. */
function runLog(rows: string[][]) {
  stateSheet();
  let sh = book.getSheetByName('Run log');
  if (!sh) {
    sh = book.insertSheet('Run log', 1);
    sh.setColumnWidth(1, 150); sh.setColumnWidth(2, 110); sh.setColumnWidth(3, 260); sh.setColumnWidth(11, 420);
    sh.getRange('A1:A4').setFontWeight('bold'); sh.getRange('A6:K6').setFontWeight('bold');
  }
  const width = Math.max(...rows.map((r) => r.length));
  sh.getRange(1, 1, rows.length, width).setValues(rows.map((r) => r.map(escCell).concat(Array(width - r.length).fill(''))));
}

const REVIEW_HEAD = ['Ref', 'Job', 'Company', 'Location', 'Link', 'Why it needs you', 'Your answer', 'Your reason (optional)', 'Or paste the job description (double-click the cell first)', 'Result'];
/** The tab where the user answers for jobs without a posting. */
function reviewTab(): ReviewTab {
  stateSheet();
  const n = REVIEW_HEAD.length;
  let sh = book.getSheetByName('Manual review');
  if (!sh) {
    sh = book.insertSheet('Manual review', 0);
    sh.getRange(1, 1, 1, n).setValues([REVIEW_HEAD]).setFontWeight('bold').setWrap(true);
    sh.setFrozenRows(1);
    [60, 240, 140, 140, 220, 280, 120, 200, 260, 280].forEach((w, i) => sh.setColumnWidth(i + 1, w));
    sh.getRange('F2:F').setWrap(true); sh.getRange('J2:J').setWrap(true);
    sh.getRange('H2:I').setNumberFormat('@'); sh.getRange('I2:I').setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
    sh.getRange('G2:G').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['Interested', 'Not for me'], true).build());
  }
  return {
    read: () => sh.getRange(1, 1, Math.max(1, sh.getLastRow()), n).getValues().map((r: any[]) => r.map(String)),
    add: (rows) => {
      const at = sh.getLastRow() + 1, need = at + rows.length - 1 - sh.getMaxRows();
      if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need + 50);
      sh.getRange(at, 1, rows.length, n).setValues(rows.map((r) => r.map(escCell)));
    },
    result: (row, text) => { sh.getRange(row + 1, n).setValue(escCell(text)); },
    remove: (row) => { sh.deleteRow(row + 1); },
    url: () => `https://docs.google.com/spreadsheets/d/${book.getId()}/edit#gid=${sh.getSheetId()}`,
  };
}

let rowOf: Record<string, number> = {};
const owner = () => props().getProperty('owner') || Session.getEffectiveUser().getEmail();

function body(part: any, out: { text: string; html: string }) {
  if (part.parts) part.parts.forEach((p: any) => body(p, out));
  const data = part.body?.data;
  if (!data || part.filename) return;
  const k = part.mimeType === 'text/plain' ? 'text' : part.mimeType === 'text/html' ? 'html' : '';
  if (k) out[k] += Utilities.newBlob(Array.isArray(data) ? data : Utilities.base64DecodeWebSafe(data + '==='.slice((data.length + 3) % 4))).getDataAsString() + '\n';
}

const toReq = (r: any) => (r.method ? { url: r.url, method: r.method, headers: r.headers, payload: r.body, contentType: 'application/json', muteHttpExceptions: true, followRedirects: false }
  : r.headers ? { url: r.url, headers: r.headers, muteHttpExceptions: true, followRedirects: false } : { url: r.url, muteHttpExceptions: true });
const toRes = (r: any): Res => ({ status: r.getResponseCode(), body: r.getContentText() });

const env: Env = {
  now: () => Date.now(),
  local: (ms, tz) => { const [day, hour, min] = Utilities.formatDate(new Date(ms), tz, 'yyyy-MM-dd HH mm').split(' '); return { day, hour: +hour, min: +min || 0 }; },
  get(k) {
    if (IN_SHEET.indexOf(k) < 0) { const v = props().getProperty(k); return v === null ? null : JSON.parse(v); }
    const row = stateSheet().getDataRange().getValues().find((r: any[]) => r[0] === k);
    return row ? unchunk(row.slice(1)) : null;
  },
  set(k, v) {
    if (IN_SHEET.indexOf(k) < 0) { if (v === null) props().deleteProperty(k); else props().setProperty(k, JSON.stringify(v)); return; }
    const sh = stateSheet(), keys = sh.getRange(1, 1, sh.getLastRow(), 1).getValues().map((r: any[]) => r[0]);
    const i = keys.indexOf(k);
    writeRow(sh, i < 0 ? keys.length + 1 : i + 1, [k, ...chunks(JSON.stringify(v))]);
  },
  loadJobs() {
    const rows = jobSheet().getDataRange().getValues().slice(1);
    rowOf = {};
    return rows.map((r: any[], i: number) => { rowOf[r[0]] = i + 2; return unchunk([r[5]]); });
  },
  saveJobs(list: Rec[]) {
    if (!list.length) return;
    const sh = jobSheet(), n = JOB_HEAD.length;
    if (sh.getLastColumn() < n) sh.getRange(1, 1, 1, n).setValues([JOB_HEAD]);
    const row = (r: Rec) => [r.ref, "'" + r.job.company, "'" + r.job.title, r.state, r.tier || (r.state === 'review' ? 'Manual review required' : ''), chunks(JSON.stringify(r))[0],
      r.score ?? '', escCell(r.reason), escCell(r.job.location), safeUrl(r.job.url), escCell(r.points)];
    const fresh: any[][] = [];
    for (const r of list) { if (rowOf[r.ref]) sh.getRange(rowOf[r.ref], 1, 1, n).setValues([row(r)]); else { fresh.push(row(r)); rowOf[r.ref] = sh.getLastRow() + fresh.length; } }
    if (fresh.length) {
      const start = sh.getLastRow() + 1, need = start + fresh.length - sh.getMaxRows();
      if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need + 200);
      sh.getRange(start, 1, fresh.length, n).setValues(fresh);
    }
    SpreadsheetApp.flush();
  },
  http(reqs) {
    if (!reqs.length) return [];
    try { return UrlFetchApp.fetchAll(reqs.map(toReq)).map(toRes); } catch {
      // One bad host fails the whole batch. Retry free GETs singly; paid calls count as timed out.
      return reqs.map((r) => { if (r.method) return { status: 0, body: '' }; try { return toRes(UrlFetchApp.fetch(r.url, toReq(r))); } catch { return { status: 0, body: '' }; } });
    }
  },
  mail(q, includeSpamTrash, skip) {
    const list = (Gmail.Users.Messages.list('me', { q, includeSpamTrash, maxResults: skip ? 200 : 100 }).messages || []).filter((m: any) => !skip || skip.indexOf(m.id) < 0).slice(skip ? -40 : -100);
    return list.map((m: any): Email => {
      const full = Gmail.Users.Messages.get('me', m.id, { format: 'full' });
      const hd = (n: string) => (full.payload.headers.find((x: any) => x.name.toLowerCase() === n) || {}).value || '';
      const out = { text: '', html: '' }; body(full.payload, out);
      // Gmail puts its own Authentication-Results header first.
      return { id: m.id, from: hd('from'), subject: hd('subject'), ...out, at: Number(full.internalDate) || 0, auth: hd('authentication-results') };
    });
  },
  send: (m) => MailApp.sendEmail({ to: owner(), subject: m.subject, body: m.text, htmlBody: m.html }),
  grid: (id, tab): Grid => {
    const sh = SpreadsheetApp.openById(id).getSheetByName(tab);
    if (!sh) throw new Error(`No tab "${tab}"`);
    return { read: () => sh.getDataRange().getDisplayValues(), append: (r) => sh.appendRow(r), set: (r, c, v) => sh.getRange(r + 1, c + 1).setValue(v) };
  },
  backup: (id, tab) => {
    const ss = SpreadsheetApp.openById(id), sh = ss.getSheetByName(tab);
    if (!sh) throw new Error(`No tab "${tab}"`);
    sh.copyTo(ss).setName(`Backup before email tracking ${Utilities.formatDate(new Date(), kit.settings().timeZone, 'yyyy-MM-dd HHmmss')}`);
    SpreadsheetApp.flush();
  },
  mutex, sleep: (ms) => Utilities.sleep(ms), provider: PROVIDERS.grok, settingsTab, runLog, reviewTab,
};
const kit = new Kit(env);

function guard() {
  const me = Session.getActiveUser().getEmail();
  if (!me || me !== Session.getEffectiveUser().getEmail() || me !== owner()) throw new Error('Owner only');
}
const saveSettings = (s: Settings) => env.set('settings', s);
const clearTriggers = () => ScriptApp.getProjectTriggers().forEach((t: any) => ScriptApp.deleteTrigger(t));

/** Run once from the editor to grant permissions. */
export function setup() {
  guard();
  mutex(() => {
    props().setProperty('owner', owner());
    stateSheet(); jobSheet();
    if (!env.get('settings')) saveSettings({ ...kit.settings(), timeZone: Session.getScriptTimeZone() });
  });
  return 'Ready. Now deploy as a web app (Execute as: Me, Access: Only myself).';
}

export function tick(e?: any) {
  const uid = e && e.triggerUid;
  if (!uid || !ScriptApp.getProjectTriggers().some((t: any) => t.getUniqueId() === uid)) guard();
  return kit.tick();
}

export function doGet() {
  try { guard(); } catch { return ContentService.createTextOutput('Not available'); }
  return HtmlService.createHtmlOutput(PAGE).setTitle('Job kit settings');
}

const WELCOME = ['Job kit', 'Finds jobs daily, scores them against your profile and emails you the best ones.', '',
  'To start, open the Job kit menu (right of Help) and choose Open Job kit.',
  'Google asks for permission the first time. This copy of the script is yours and runs only in your account. If Google says it is not verified, choose Advanced, then continue. Then open the menu again.',
  'You need a Grok API key with a little prepaid credit, from console.x.ai.', '', 'Keep this spreadsheet private. It will hold your profile and job history.'];
/** Adds the menu when the script lives in a spreadsheet. Runs without permissions. */
export function onOpen() {
  const ss = host();
  if (!ss) return;
  SpreadsheetApp.getUi().createMenu('Job kit').addItem('Open Job kit', 'openKit').addToUi();
  const all = ss.getSheets();
  if (all.length !== 1 || all[0].getLastRow()) return;
  all[0].setName('Start here').setColumnWidth(1, 640);
  all[0].getRange(1, 1, WELCOME.length, 1).setValues(WELCOME.map((x) => [x])).setWrap(true);
  all[0].getRange('A1').setFontWeight('bold').setFontSize(16);
}
export function openKit() {
  guard();
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(PAGE).setWidth(780).setHeight(640), 'Job kit');
}

const same = (a: string, b: string) => { let d = a.length ^ b.length; for (let i = 0; i < b.length; i++) d |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i); return d === 0; };
export function doPost(e: any) {
  let out: unknown;
  try {
    const raw = e?.postData?.contents || '';
    if (raw.length > 50000) throw new Error('Too large');
    const req = JSON.parse(raw), tok = props().getProperty('syncToken');
    if (!tok || typeof req.token !== 'string' || !same(req.token, tok)) out = { error: 'Unauthorized' };
    else out = { ok: kit.sync(req) };
  } catch (err) { out = { error: err instanceof SyntaxError ? 'Bad request' : String((err as Error).message).slice(0, 300) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function activateTracker(s: Settings) {
  if (s.tracker) {
    const ss = SpreadsheetApp.openById(s.tracker.sheetId);
    ss.getSheetByName(s.tracker.tab).copyTo(ss).setName(`Backup ${Utilities.formatDate(new Date(), s.timeZone, 'yyyy-MM-dd HHmm')}`);
    return;
  }
  const ss = SpreadsheetApp.create('Job applications'), sh = ss.getSheets()[0].setName('Applications');
  const head = Object.keys(COLUMNS).map((k) => COLUMNS[k]);
  sh.appendRow(head); sh.setFrozenRows(1);
  sh.getRange(2, head.indexOf('Status') + 1, 999, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).build());
  s.tracker = guessMap(ss.getId(), 'Applications', head);
}

const actions: Record<string, (a: any) => unknown> = {
  report: () => kit.report(),
  runNow: () => {
    const r = kit.runNow();
    return r === 'done' ? 'Run finished. ' + (kit.report().problem || 'The result is under Status, and in your email if email is on.') : r === 'checkpoint' ? (env.get('live') ? 'The run continues in the background. Progress is under Status.' : 'Partly done. Press Run now again to continue.') : 'Run ' + r;
  },
  state: () => {
    const fresh = !env.get('settings');
    if (fresh) setup();
    kit.syncSettings(); kit.checkIn();
    const id = props().getProperty('settingsSheet'), tab = book && book.getSheetByName('Settings');
    return { ...(kit.sync({ action: 'status' }) as object), settings: kit.settings(), rules: kit.rules().rules, owner: owner(), fresh, started: !!env.get('liveAt'),
      form: START.reduce((o: Record<string, string>, k) => { o[k] = kit.rules().v ? show(k, kit.rules().rules) : ''; return o; }, {}),
      report: kit.report(), dataUrl: id ? `https://docs.google.com/spreadsheets/d/${id}` : '', settingsUrl: tab ? `https://docs.google.com/spreadsheets/d/${id}/edit#gid=${tab.getSheetId()}` : '' };
  },
  saveKey: (a) => {
    const k = String(a.key || '').trim();
    if (!/^[\x21-\x7e]{20,300}$/.test(k)) throw new Error('That does not look like an API key');
    const verdict = keyVerdict(env.http([keyRequest(k)])[0]);
    env.set('apiKey', k);
    const l = kit.ledger(); l.tripped = ''; l.fails = 0; env.set('ledger', l);
    kit.retrySoon();
    return verdict;
  },
  draft: (a) => {
    const key = env.get<string>('apiKey'), p = PROVIDERS.grok;
    if (!key) throw new Error('Save your Grok key first');
    const { req, cost } = draftRequest(key, String(a.cv || ''));
    const cap = mutex(() => { const l = kit.ledger(), c = reserve(l, kit.caps(), cost, 0, false); if (!c) env.set('ledger', l); return c; });
    if (cap) throw new Error(`Spending cap reached (${cap}). Fill in the form yourself or raise the cap`);
    const res = env.http([req])[0];
    if (res.status !== 200) {
      const why = p.classify(res);
      throw new Error(why === 'auth' ? 'Grok rejected your key' : why === 'credit' ? 'Your Grok account is out of credit' : 'Grok did not answer. Try again, or fill in the form yourself');
    }
    const u = p.parse(res.body);
    mutex(() => { const l = kit.ledger(); settle(l, cost, u.cost); env.set('ledger', l); });
    try { return parseDraft(u.text); } catch { throw new Error('Could not read the draft. Try again, or fill in the form yourself'); }
  },
  saveForm: (a) => {
    const s = parseSettings({ hour: a.hour, timeZone: a.timeZone }, kit.settings());
    try { kit.setRules(formToRules(a.form)); } catch (e) { throw plainError(e); }
    saveSettings(s);
    kit.checkIn();
    return 'Saved';
  },
  saveConfig: (a) => {
    const c = JSON.parse(a.json);
    const s = parseSettings(c.settings || {}, kit.settings());
    parseRules(c.rules || c);
    if (c.tracker) actions.mapTracker(c.tracker);
    kit.setRules(c.rules || c, true);
    saveSettings({ ...s, tracker: kit.settings().tracker });
    kit.checkIn();
    return 'Config saved';
  },
  saveSettings: (a) => { saveSettings(parseSettings(a, kit.settings())); return 'Settings saved'; },
  saveCaps: (a) => { env.set('caps', parseCaps(a)); return 'Caps saved'; },
  mapTracker: (a) => {
    const id = (String(a.url || a.sheetId || '').match(/[-\w]{25,}/) || [''])[0];
    if (!id) throw new Error('Paste the tracker link');
    const ss = SpreadsheetApp.openById(id), sh = a.tab ? ss.getSheetByName(a.tab) : ss.getSheets()[0];
    if (!sh) throw new Error('Tab not found');
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
    const t = guessMap(id, sh.getName(), head, a);
    saveSettings({ ...kit.settings(), tracker: t, shadow: true });
    return 'Mapped: ' + JSON.stringify(t.columns);
  },
  shadow: (a) => mutex(() => {
    const s = kit.settings();
    if (a.on === false) { activateTracker(s); s.shadow = false; } else s.shadow = true;
    saveSettings(s);
    return s.shadow ? 'Shadow mode on' : 'Tracker writes enabled';
  }),
  newToken: () => {
    const t = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props().setProperty('syncToken', t);
    saveSettings({ ...kit.settings(), agentSync: true });
    return t;
  },
  preview: () => renderMail('', [], kit.preview()).html,
  rescore: () => {
    const r = kit.rescore();
    return r === 'done' ? 'Rescoring finished. Check your email or the data sheet.' : r === 'checkpoint' ? (env.get('live') ? 'Rescoring continues in the background.' : 'Partly done. Press Rescore again to continue.') : 'Rescoring ' + r;
  },
  testEmail: () => { kit.testEmail(); return 'Test email sent to ' + owner(); },
  goLive: () => {
    if (!kit.rules().v) throw new Error('Save your config first');
    if (!env.get('apiKey')) throw new Error('Save an API key first');
    clearTriggers();
    ScriptApp.newTrigger('tick').timeBased().everyMinutes(15).create();
    env.set('killed', null); env.set('live', true);
    if (!env.get('liveAt')) env.set('liveAt', Date.now());
    kit.checkIn();
    return 'Live. Next run: ' + kit.nextRun();
  },
  stop: () => { env.set('killed', true); env.set('live', null); clearTriggers(); kit.checkIn(); return 'Stopped. No runs or model calls until you resume.'; },
  resume: () => {
    env.set('killed', null);
    // A kit that was never live stays off until the owner presses Go live.
    if (env.get('liveAt') && kit.rules().v && env.get('apiKey')) { actions.goLive({}); return 'Resumed. The schedule is running again. Next run: ' + kit.nextRun(); }
    kit.checkIn();
    return 'Resumed. Press Go live when you are ready to start the schedule.';
  },
};

export function api(action: string, arg: any) {
  guard();
  if (!Object.prototype.hasOwnProperty.call(actions, action)) throw new Error('Unknown action');
  return actions[action](arg || {});
}
