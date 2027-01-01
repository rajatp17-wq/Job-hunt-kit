import { parseSettings, type Settings } from './config';
import { CHECKS, Kit, type CheckId, type Env, type Rec, type ReviewTab } from './engine';
import { LEARN_HEAD, learnRows, NOTHING_YET, REASONS, type LearnTab } from './learn';
import { choicesFor, parseCaps, per100, PROVIDERS, STRONG } from './model';
import { num, type TrackerMap } from './config';
import type { Email, Res } from './sources';
import { escCell, norm, safeUrl } from './text';
import { COLUMNS, copyRows, guessMap, headerRow, STATUSES, Tracker, type Grid } from './tracker';
import { PAGE } from './page';
import { CHOICES, WIDTHS } from './template';
import { ANSWERS, OLD_TODO, TODO, TODO_HEAD } from './todo';
import { followPrompt, followTime, TOOLS } from './follow';
import { blankTab, type SettingsTab } from './sheetcfg';
import { chatPrompt, GUIDE } from './guide';

declare const BUILD: string;
declare const PropertiesService: any, LockService: any, SpreadsheetApp: any, UrlFetchApp: any, Gmail: any, MailApp: any,
  Session: any, Utilities: any, ScriptApp: any, HtmlService: any, ContentService: any;

const props = () => PropertiesService.getUserProperties();
const IN_SHEET = ['rules', 'decisions', 'briefing', 'preview', 'run', 'history', 'watch', 'noBoard', 'defaults', 'tabState', 'apps', 'log', 'check', 'signals', 'ideas'];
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
const JOB_HEAD = ['ref', 'company', 'role', 'state', 'tier', 'json', 'score', 'reason', 'location', 'link', 'points', 'reviewed by', 'model', 'reviewed at', 'double-check'];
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

/** Puts a tab at the front group, in the order a user reads them. */
const ORDER = ['Settings', 'Applications', TODO, 'Learning', 'Run log'];
const place = (ss: any, name: string) => ORDER.slice(0, ORDER.indexOf(name)).filter((n) => ss.getSheetByName(n)).length;
const list = (v: string[], strict = false) => { const r = SpreadsheetApp.newDataValidation().requireValueInList(v, true); return (strict ? r : r.setAllowInvalid(true)).build(); };

function newSettings(ss: any) {
  const sh = ss.insertSheet('Settings', place(ss, 'Settings'));
  sh.setFrozenRows(1); sh.setColumnWidth(1, 220); sh.setColumnWidth(2, 420); sh.setColumnWidth(3, 420);
  sh.getRange('A1:D1').setFontWeight('bold'); sh.getRange('B:C').setWrap(true); sh.getRange('D:D').setFontColor('#999999');
  return sh;
}
const tabOn = (sh: any): SettingsTab => ({
  read: () => (sh.getLastRow() ? sh.getDataRange().getDisplayValues() : []),
  set: (r: number, v: string) => sh.getRange(r + 1, 2).setValue(v === 'FALSE' ? false : v),
  write: (rows: string[][]) => {
    const box = rows.findIndex((r) => r[3] === '_rescore');
    // Rows can move between versions, so old checkboxes and bold headings are cleared first. Values stay text.
    sh.getRange(2, 2, rows.length - 1, 1).clearDataValidations().setNumberFormat('@');
    // An older version can have had more rows. Left behind, they would be read as settings. The user's own notes stay.
    const left = sh.getLastRow() - rows.length, names = rows.map((r) => r[0]);
    if (left > 0) sh.getRange(rows.length + 1, 1, left, 4).getDisplayValues().forEach((r: string[], i: number) => { if (r[3] || (r[0] && names.indexOf(r[0]) >= 0)) sh.getRange(rows.length + 1 + i, 1, 1, 4).clearDataValidations().clearContent(); });
    sh.getRange(1, 1, rows.length, 4).setValues(rows);
    sh.getRange(1, 1, rows.length, 1).setFontWeights(rows.map((r, i) => [!i || !r[3] ? 'bold' : 'normal']));
    sh.getRange(box + 1, 2).setNumberFormat('General').insertCheckboxes().setValue(rows[box][1] === 'TRUE');
  },
});
const settingsTab = () => { stateSheet(); return tabOn(book.getSheetByName('Settings') || newSettings(book)); };
/** The guide moved to AI-SETUP.md and the Job kit page. Removes the tab that older kits made, and nothing else with that name. */
function dropGuideTab(ss: any) {
  const sh = ss.getSheetByName('Guide for AI');
  if (sh && /^Guide for AI \(version \d+\)$/.test(String(sh.getRange(1, 1).getValues()[0][0]))) ss.deleteSheet(sh);
}

/** Rewrites the Run log tab: status lines on top, then one row per run, newest first. */
function runLog(rows: string[][]) {
  stateSheet();
  let sh = book.getSheetByName('Run log');
  if (!sh) {
    sh = book.insertSheet('Run log', place(book, 'Run log'));
    sh.setColumnWidth(1, 150); sh.setColumnWidth(2, 110); sh.setColumnWidth(3, 260); sh.setColumnWidth(11, 420);
    sh.getRange('A1:A4').setFontWeight('bold'); sh.getRange('A6:K6').setFontWeight('bold');
  }
  const width = Math.max(...rows.map((r) => r.length));
  sh.getRange(1, 1, rows.length, width).setValues(rows.map((r) => r.map(escCell).concat(Array(width - r.length).fill(''))));
}

/** The built-in tracker. */
function appsTab(ss: any) {
  let sh = ss.getSheetByName('Applications');
  if (!sh) { sh = ss.insertSheet('Applications', place(ss, 'Applications')); sh.setFrozenRows(1); }
  const head = Object.keys(COLUMNS).map((k) => COLUMNS[k]);
  if (!sh.getLastRow()) {
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.getRange(2, head.indexOf('Status') + 1, 999, 1).setDataValidation(list(STATUSES));
  }
  return sh;
}
function learnSheet(ss: any) {
  let sh = ss.getSheetByName('Learning');
  const n = LEARN_HEAD.length;
  if (!sh) {
    sh = ss.insertSheet('Learning', place(ss, 'Learning'));
    WIDTHS.learn.forEach((w, i) => sh.setColumnWidth(i + 1, w));
    sh.getRange('A1:F2').setFontWeight('bold'); sh.getRange('A3:F').setWrap(true); sh.setFrozenRows(2);
    sh.getRange('D3:D').setDataValidation(list(CHOICES));
    const rows = learnRows([], NOTHING_YET);
    sh.getRange(1, 1, rows.length, n).setValues(rows);
  }
  return sh;
}
const learnTab = (): LearnTab => {
  stateSheet();
  const sh = learnSheet(book), n = LEARN_HEAD.length;
  return {
    read: () => sh.getRange(1, 1, Math.max(1, sh.getLastRow()), n).getDisplayValues(),
    write: (rows) => {
      const extra = sh.getLastRow() - rows.length;
      sh.getRange(1, 1, rows.length, n).setValues(rows.map((r) => r.map(escCell)));
      if (extra > 0) sh.getRange(rows.length + 1, 1, extra, n).clearContent();
    },
  };
};
function reviewSheet(ss: any) {
  const n = TODO_HEAD.length;
  let sh = ss.getSheetByName(TODO);
  if (!sh && ss.getSheetByName(OLD_TODO)) {
    sh = ss.getSheetByName(OLD_TODO); sh.setName(TODO);
    sh.getRange(1, 1, 1, n).setValues([TODO_HEAD]).setFontWeight('bold').setWrap(true); sh.getRange('G2:G').setDataValidation(list(ANSWERS, true));
  }
  if (!sh) {
    sh = ss.insertSheet(TODO, place(ss, TODO));
    sh.getRange(1, 1, 1, n).setValues([TODO_HEAD]).setFontWeight('bold').setWrap(true);
    sh.setFrozenRows(1);
    WIDTHS.review.forEach((w, i) => sh.setColumnWidth(i + 1, w));
    sh.getRange('F2:F').setWrap(true); sh.getRange('J2:J').setWrap(true);
    sh.getRange('H2:I').setNumberFormat('@'); sh.getRange('I2:I').setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
    sh.getRange('G2:G').setDataValidation(list(ANSWERS, true));
  }
  return sh;
}
/** The tab with every job that waits for the user: matches, jobs without a posting, and close calls. */
function reviewTab(): ReviewTab {
  stateSheet();
  const n = TODO_HEAD.length, sh = reviewSheet(book);
  // Sheets made before the reason list existed get it here. Other words are allowed too.
  if (!props().getProperty('reasonList')) { sh.getRange('H2:H').setDataValidation(list(REASONS)); props().setProperty('reasonList', '1'); }
  return {
    read: () => sh.getRange(1, 1, Math.max(1, sh.getLastRow()), n).getValues().map((r: any[]) => r.map(String)),
    add: (rows) => {
      const at = sh.getLastRow() + 1, need = at + rows.length - 1 - sh.getMaxRows();
      if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need + 50);
      sh.getRange(at, 1, rows.length, n).setValues(rows.map((r) => r.map(escCell)));
    },
    result: (row, text) => { sh.getRange(row + 1, TODO_HEAD.indexOf('Result') + 1).setValue(escCell(text)); },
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
    const who = kit.reviewer(), row = (r: Rec) => [r.ref, "'" + r.job.company, "'" + r.job.title, r.state, r.tier || (r.state === 'review' ? 'Manual review required' : ''), chunks(JSON.stringify(r))[0],
      r.score ?? '', escCell(r.reason), escCell(r.job.location), safeUrl(r.job.url), escCell(r.points), ...who(r)];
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
  learnTab,
  testTab: (rows) => { const sh = sheet('Scoring test', ['Scoring test']), n = Math.max(...rows.map((r) => r.length)); sh.clearContents(); sh.getRange(1, 1, rows.length, n).setValues(rows.map((r) => [...r, ...Array(n - r.length).fill('')].map(escCell))); },
  control: {
    daily: (on) => { actions[on ? 'goLive' : 'stop']({}); },
    trackerLink: (link) => linkTracker(link),
    trackerMap: (given) => mutex(() => {
      const s = kit.settings(), t = s.tracker;
      if (!t) throw new Error('there is no tracker yet');
      // Names given now win over the ones matched before.
      saveSettings({ ...s, tracker: readMap(t.sheetId, openTab(t.sheetId, t.tab), { columns: { ...t.columns, ...given.columns }, statuses: given.statuses || t.statuses }) });
    }),
    trackerCheck: () => {
      const t = kit.settings().tracker!, sh = openTab(t.sheetId, t.tab);
      if (!sh.getRange(1, 1).canEdit()) return `${owner()} can view your tracker but not edit it. Share it with that address as Editor, or put its link in Copy an old tracker`;
      new Tracker(env.grid(t.sheetId, t.tab), t, true).jobs();
      return '';
    },
    trackerCopy: (link) => copyTracker(link),
    builtin,
    writes: (on) => mutex(() => {
      const s = kit.settings();
      if (on) { if (!s.tracker) s.tracker = builtin(true); else if (!isBuiltin(s.tracker)) backup(s.tracker, s.timeZone); }
      s.shadow = !on; saveSettings(s);
    }),
    get owner() { return owner(); },
    get jobsUrl() { return tabUrl('Jobs'); },
    get page() { return host() ? 'In this spreadsheet, choose Job kit > Open Job kit (right of Help)' : 'Open your Job kit page'; },
  },
};
const kit = new Kit(env);

function guard() {
  const me = Session.getActiveUser().getEmail();
  if (!me || me !== Session.getEffectiveUser().getEmail() || me !== owner()) throw new Error('Owner only');
}
const saveSettings = (s: Settings) => env.set('settings', s);
const fileUrl = () => { stateSheet(); return `https://docs.google.com/spreadsheets/d/${book.getId()}/edit`; };
const tabUrl = (name: string) => { const u = fileUrl(), sh = book.getSheetByName(name); return sh ? `${u}#gid=${sh.getSheetId()}` : u; };

// ---- tracker files ----
function openFile(id: string) {
  try { return SpreadsheetApp.openById(id); } catch { throw new Error(`the kit cannot open this sheet. Share it with ${owner()} as Editor, and check that it is a Google Sheet, not an Excel file`); }
}
const openTab = (id: string, tab: string) => { const sh = openFile(id).getSheetByName(tab); if (!sh) throw new Error(`no tab "${tab}"`); return sh; };
/** The tab a link points to. */
function fromLink(link: string) {
  const id = (link.match(/[-\w]{25,}/) || [''])[0], gid = (link.match(/[#&?]gid=(\d+)/) || [])[1];
  if (!id) throw new Error('paste the full link to a Google Sheet');
  const all = openFile(id).getSheets(), sh = gid ? all.find((x: any) => String(x.getSheetId()) === gid) : all[0];
  if (!sh) throw new Error('the tab in this link no longer exists');
  return { id, sh };
}
/** Matches a tab's headings and the statuses in use to the kit's own. */
function readMap(id: string, sh: any, given: Partial<TrackerMap> = {}) {
  const rows: string[][] = sh.getDataRange().getDisplayValues(), at = headerRow(rows), head = rows[at] || [];
  const col = head.indexOf(guessMap(id, sh.getName(), head, given).columns.status);
  return guessMap(id, sh.getName(), head, given, rows.slice(at + 1).map((r) => r[col]).filter((v, i, a) => v && a.indexOf(v) === i));
}
function builtin(create: boolean): TrackerMap | null {
  stateSheet();
  const sh = create ? appsTab(book) : book.getSheetByName('Applications');
  return sh && sh.getLastRow() ? guessMap(book.getId(), 'Applications', sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0]) : null;
}
const isBuiltin = (t: TrackerMap) => { stateSheet(); return t.sheetId === book.getId() && t.tab === 'Applications'; };
/** A dated copy of the user's own tracker tab, made before the kit first writes to it. */
function backup(t: TrackerMap, zone: string) {
  const ss = openFile(t.sheetId), name = `Backup ${Utilities.formatDate(new Date(), zone, 'yyyy-MM-dd HHmm')}`;
  if (ss.getSheetByName(t.tab).getRange(1, 1).canEdit() && !ss.getSheetByName(name)) ss.getSheetByName(t.tab).copyTo(ss).setName(name);
}
function linkTracker(link: string) {
  mutex(() => {
    const s = kit.settings();
    if (!link) { saveSettings({ ...s, tracker: builtin(true) }); return; }
    const { id, sh } = fromLink(link), t = readMap(id, sh);
    if (s.shadow === false && !isBuiltin(t)) backup(t, s.timeZone);
    saveSettings({ ...s, tracker: t });
  });
}
/** Copies every row and column of another tracker into the Applications tab. The source is only read. */
function copyTracker(link: string): string {
  return mutex(() => {
    const { id, sh } = fromLink(link);
    stateSheet();
    if (id === book.getId()) throw new Error('this link points to the Job kit file itself. Use the link of your old tracker');
    const t = readMap(id, sh), rows: string[][] = sh.getDataRange().getDisplayValues(), at = headerRow(rows), lc = rows[at].indexOf(t.columns.link);
    // A link behind a word, such as "Apply", would be lost when only the text is copied.
    if (lc >= 0 && rows.length > at + 1) sh.getRange(at + 2, lc + 1, rows.length - at - 1, 1).getRichTextValues().forEach((r: any[], i: number) => { const u = r[0] && r[0].getLinkUrl(); if (u) rows[at + 1 + i][lc] = u; });
    const to = appsTab(book), now: string[][] = to.getDataRange().getDisplayValues(), got = copyRows(rows[at], rows.slice(at + 1), t, now[0]);
    const text = (r: string[]) => norm(got.head.map((_, i) => r[i] || '').join(' ')), have: Record<string, boolean> = {};
    now.slice(1).forEach((r) => { have[text(r)] = true; });
    const fresh = got.rows.filter((r) => !have[text(r)]), n = got.head.length, start = now.length + 1;
    if (n > to.getMaxColumns()) to.insertColumnsAfter(to.getMaxColumns(), n - to.getMaxColumns());
    if (n > now[0].length) to.getRange(1, 1, 1, n).setValues([got.head.map(escCell)]).setFontWeight('bold');
    if (fresh.length) {
      if (start + fresh.length > to.getMaxRows()) to.insertRowsAfter(to.getMaxRows(), fresh.length + 100);
      to.getRange(start, 1, fresh.length, n).setValues(fresh.map((r) => r.map(escCell)));
    }
    SpreadsheetApp.flush();
    const after = to.getDataRange().getDisplayValues().length - now.length;
    if (after !== fresh.length) throw new Error(`only ${after} of ${fresh.length} rows arrived. Check the Applications tab`);
    const s = kit.settings();
    if (!s.tracker || s.tracker.sheetId === id) saveSettings({ ...s, tracker: builtin(true) });
    const old = got.rows.length - fresh.length;
    return `${fresh.length} of ${got.rows.length} rows copied${old ? `, ${old} were already there` : ''}. Your old tracker was not changed`;
  });
}
const clearTriggers = () => ScriptApp.getProjectTriggers().forEach((t: any) => ScriptApp.deleteTrigger(t));
/** One timer. Before the first live day it only reads the Settings tab, so an AI chat gets answers sooner. */
/** The timer keeps running the version that made it, so the page makes a new one after an update. */
const timer = () => { clearTriggers(); env.set('timerFor', BUILD); ScriptApp.newTrigger('tick').timeBased().everyMinutes(env.get('liveAt') ? 15 : 5).create(); };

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
  return HtmlService.createHtmlOutput(PAGE).setTitle('Job kit');
}

/** Adds the menu when the script lives in a spreadsheet, and makes sure every tab is there before any permission is given. */
export function onOpen() {
  const ss = host();
  if (!ss) return;
  SpreadsheetApp.getUi().createMenu('Job kit').addItem('Open Job kit', 'openKit').addToUi();
  if (ss.getSheetByName('State')) return;
  const all = ss.getSheets(), spare = all.length === 1 && !all[0].getLastRow() ? all[0] : null;
  if (!ss.getSheetByName('Settings')) tabOn(newSettings(ss)).write(blankTab());
  appsTab(ss); reviewSheet(ss); learnSheet(ss);
  if (spare) ss.deleteSheet(spare);
}
export function openKit() {
  // The permissions file is a second paste, and easy to miss.
  if (typeof Gmail === 'undefined') { SpreadsheetApp.getUi().alert('One step is missing: the permissions file. In Extensions > Apps Script, click the gear, tick Show "appsscript.json", then paste the second file from the setup guide over it and save.'); return; }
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

/** How the keys share the work, for the page. */
const team = () => ({ news: kit.modelView(), autoModels: kit.autoModels(), mode: kit.mode(), strongOrder: kit.strongIds(), checkCap: kit.checkCap(), checkUsed: kit.checkUsed() });
const testView = (t: any) => t && { at: t.at, done: !!t.done, text: t.text || '', count: t.rows.length, left: t.refs.length };
/** The daily follow-up in an AI chat: the tools, the one picked, and the message to paste there. */
const followView = () => { const s = kit.settings(), id = env.get<string>('follow') || '', time = followTime(s.hour); return { tool: id, time, zone: s.timeZone, tools: TOOLS, text: id && id !== 'none' ? followPrompt(tabUrl(TODO), time, s.timeZone, id) : '' }; };
const testUrl = () => tabUrl('Scoring test');
const actions: Record<string, (a: any) => unknown> = {
  report: () => kit.report(),
  runNow: () => {
    const r = kit.runNow();
    return r === 'done' ? 'Run finished. ' + (kit.report().problem || 'The result is under Status, and in your email if email is on.') : r === 'checkpoint' ? (env.get('live') ? 'The run continues in the background. Progress is under Status.' : 'Partly done. Press Run now again to continue.') : 'Run ' + r;
  },
  state: () => {
    const fresh = !env.get('settings');
    if (fresh) setup();
    if (!ScriptApp.getProjectTriggers().length || env.get('timerFor') !== BUILD) timer();
    kit.migrateModels(); kit.syncSettings(); kit.recheck(); kit.checkIn(); dropGuideTab(book); reviewSheet(book);
    const s = kit.settings();
    return { ...(kit.sync({ action: 'status' }) as object), owner: owner(), started: !!env.get('liveAt'), hour: s.hour, timeZone: s.timeZone, includeTrash: s.includeTrash, workspaceUrl: s.workspaceUrl,
      keys: kit.keyViews(), ...team(), testPrice: kit.testPrice(), scoreTest: testView(env.get('scoreTest')), providers: Object.keys(PROVIDERS).map((id) => ({ id, label: PROVIDERS[id].label, url: PROVIDERS[id].keyUrl, like: PROVIDERS[id].keyLike.source, pay: PROVIDERS[id].pay, search: !!PROVIDERS[id].find, models: choicesFor(id).map((c) => ({ id: c.id, name: c.name, model: c.model, hint: c.hint, per100: per100(c), levels: (c.levels || []).map((l) => ({ id: l, per100: per100({ ...c, effort: l }) })) })), auto: !!STRONG[id] })), check: kit.checkView(), alertAt: env.get('lastAlert'), alertLook: env.get('alertLook'), build: BUILD, now: Date.now(),
      tracker: { name: !s.tracker ? '' : isBuiltin(s.tracker) ? 'Applications tab' : 'Your own tracker', url: s.tracker ? `https://docs.google.com/spreadsheets/d/${s.tracker.sheetId}/edit` : '', line: kit.trackerLine(), on: s.shadow === false, bad: !!env.get<any>('trackerState')?.bad },
      waiting: kit.reviewCount(), nextStep: kit.nextStep(), report: kit.report(), settingsUrl: tabUrl('Settings'), testUrl: book.getSheetByName('Scoring test') ? tabUrl('Scoring test') : '', reviewUrl: tabUrl(TODO), follow: followView(), jobsUrl: tabUrl('Jobs'), prompt: chatPrompt(fileUrl()), guide: GUIDE.join('\n') };
  },
  paste: (a) => kit.paste(a.text),
  setFollow: (a) => { if (!TOOLS.some((t) => t.id === a.tool)) throw new Error('Unknown AI tool'); env.set('follow', a.tool); return followView(); },
  // These answer at once, so the page can show the result. Its next status call updates the sheet.
  addKey: (a) => { const k = kit.addKey(String(a.p || 'grok'), String(a.key || ''), String(a.replace || ''), String(a.model || ''), a.custom); return { id: k.id, keys: a.first ? kit.moveKey(k.id) : kit.keyViews() }; },
  testSearch: (a) => { kit.testSearch(String(a.id)); return { id: a.id, keys: kit.keyViews() }; },
  checkKey: (a) => { kit.checkKey(String(a.id)); return { id: a.id, keys: kit.keyViews() }; },
  setModel: (a) => { kit.setModel(String(a.id), String(a.model)); return { id: a.id, keys: kit.keyViews(), ...team() }; },
  testStrong: (a) => { kit.testStrong(String(a.id)); return { id: a.id, keys: kit.keyViews(), ...team() }; },
  setStrong: (a) => { kit.setStrong(String(a.id), String(a.model)); return { id: a.id, keys: kit.keyViews(), ...team() }; },
  moveStrong: (a) => { kit.moveStrong(String(a.id)); return { id: a.id, keys: kit.keyViews(), ...team() }; },
  findModels: (a) => { const text = kit.findModels(String(a.id), !!a.force); return { id: a.id, text, keys: kit.keyViews(), ...team() }; },
  undoModel: (a) => { kit.undoModel(String(a.p), a.slot === 'strong' ? 'strong' : 'cheap'); return 'The earlier model is back'; },
  takeOffer: (a) => { kit.takeOffer(String(a.p), a.slot === 'strong' ? 'strong' : 'cheap'); return 'The newer model passed the test and is in use'; },
  setAutoModels: (a) => { env.set('autoModels', !!a.on); return a.on ? 'The kit keeps models up to date' : 'Models now change only when you change them'; },
  setMode: (a) => { kit.setMode(String(a.mode)); return team(); },
  saveCheckCap: (a) => { env.set('checkCap', num(Number(a.usd), 'The limit for double-checks', 0, 200)); return 'Limit for double-checks saved'; },
  scoringTest: (a) => { const t = testView(kit.scoringTest(!!a.start)); return t.done ? { ...t, url: testUrl() } : t; },
  removeKey: (a) => { kit.removeKey(String(a.id)); kit.checkIn(); return 'Key removed'; },
  moveKey: (a) => ({ id: a.id, keys: kit.moveKey(String(a.id), +a.to || 0) }),
  startCheck: () => { if (!ScriptApp.getProjectTriggers().length) timer(); kit.startCheck(); return 'Check started'; },
  checkStep: (a) => { if (CHECKS.indexOf(a.id) < 0 || a.id === 'timer') throw new Error('Unknown check'); kit.checkStep(a.id as CheckId); kit.checkIn(); return kit.checkView(); },
  saveLimit: (a) => { env.set('limit', num(Number(a.usd), 'The monthly limit', 0, 200)); return 'Monthly limit saved'; },
  saveSettings: (a) => { saveSettings(parseSettings(a, kit.settings())); return 'Settings saved'; },
  saveCaps: (a) => { env.set('caps', parseCaps(a)); env.set('limit', null); return 'Limits saved'; },
  newToken: () => {
    const t = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props().setProperty('syncToken', t);
    saveSettings({ ...kit.settings(), agentSync: true });
    return t;
  },
  rescore: () => {
    const r = kit.rescore();
    return r === 'done' ? 'Rescoring finished. Check your email or the data sheet.' : r === 'checkpoint' ? (env.get('live') ? 'Rescoring continues in the background.' : 'Partly done. Press Rescore again to continue.') : 'Rescoring ' + r;
  },
  goLive: () => {
    if (!kit.rules().v) throw new Error('Fill in your job titles first');
    if (!kit.keys().length) throw new Error('Add your AI key first');
    env.set('killed', null); env.set('live', true);
    if (!env.get('liveAt')) env.set('liveAt', Date.now());
    timer(); kit.checkIn();
    return 'Daily runs are on. Next run: ' + kit.nextRun();
  },
  // The timer stays, so the Settings tab keeps showing what is saved. It makes no model calls while runs are off.
  stop: () => { env.set('killed', true); env.set('live', null); timer(); kit.checkIn(); return 'Daily runs are off. Nothing runs and nothing is spent until you turn them on.'; },
};

export function api(action: string, arg: any) {
  guard();
  if (!Object.prototype.hasOwnProperty.call(actions, action)) throw new Error('Unknown action');
  return actions[action](arg || {});
}
