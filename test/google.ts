import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/** A small in-memory stand-in for Google Sheets and Apps Script, used to run the built Code.gs. */
export interface Sheet { d: string[][]; hidden: boolean; links: Record<string, string>; getName(): string; [k: string]: any }
const chain = (own: Record<string, any>): any => { const p: any = new Proxy(own, { get: (o, k) => (k in o ? o[k as string] : () => p) }); return p; };

export function google(o: { bound?: boolean; owner?: string; http?: (r: any) => { status: number; body: string }; mail?: any[] } = {}) {
  const g = { store: {} as Record<string, string>, books: {} as Record<string, any>, sent: [] as any[], triggers: [] as any[], menus: [] as string[], dialog: '', urls: [] as string[], user: o.owner || 'owner@example.com', readOnly: [] as string[], now: 0 };
  let gid = 0;
  const mkSheet = (name: string, book: any): Sheet => {
    const d: any[][] = [], id = ++gid;
    const s: Sheet = { d, hidden: false, links: {}, getName: () => name, setName: (n: string) => { name = n; return s; }, hideSheet: () => { s.hidden = true; return s; }, getSheetId: () => id,
      getLastRow: () => { let n = d.length; while (n && !(d[n - 1] || []).some((x) => x !== '' && x !== undefined)) n--; return n; }, getLastColumn: () => Math.max(0, ...d.map((r) => (r || []).length)),
      getMaxRows: () => 1000, getMaxColumns: () => 26, appendRow: (r: any[]) => { d.length = s.getLastRow(); d.push(r.map(cell)); }, deleteRow: (r: number) => { d.splice(r - 1, 1); },
      clearContents() { d.length = 0; }, setFrozenRows() {}, setColumnWidth() {}, insertRowsAfter() {}, insertColumnsAfter() {}, getDataRange: () => s.getRange(1, 1, Math.max(1, s.getLastRow()), Math.max(1, s.getLastColumn())),
      copyTo: (b: any) => { const c = b.insertSheet('copy'); c.d.push(...d.map((r) => [...r])); return c; },
      getRange: (r: any, c = 1, nr = 1, nc = 1) => {
        const at = (i: number) => (d[r - 1 + i] = d[r - 1 + i] || []), read = () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => d[r - 1 + i]?.[c - 1 + j] ?? ''));
        const me: any = chain({ getValues: read, getDisplayValues: () => read().map((x) => x.map(String)), canEdit: () => g.readOnly.indexOf(book.getId()) < 0,
          setValue: (v: any) => { at(0)[c - 1] = cell(v); return me; }, clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) at(i)[c - 1 + j] = ''; return me; },
          setValues: (v: any[][]) => { if (v.length !== nr || v.some((x) => x.length !== nc)) throw new Error(`setValues got ${v.length}x${v[0]?.length} for ${nr}x${nc}`); v.forEach((row, i) => row.forEach((x, j) => { at(i)[c - 1 + j] = cell(x); })); return me; },
          getRichTextValues: () => read().map((x, i) => x.map((_, j) => ({ getLinkUrl: () => s.links[`${r + i},${c + j}`] || null }))) });
        return me;
      } };
    return s;
  };
  // Sheets drops the quote that marks a cell as text.
  const cell = (v: any) => (typeof v === 'string' ? v.replace(/^'/, '') : v === true ? 'TRUE' : v === false ? 'FALSE' : v);
  const mkBook = (id: string, tab = 'Sheet1') => {
    const sheets: Sheet[] = [], b: any = { getId: () => id, getSheets: () => sheets, getSheetByName: (n: string) => sheets.find((s) => s.getName() === n) || null,
      insertSheet: (n: string, at = sheets.length) => { const s = mkSheet(n, b); sheets.splice(at, 0, s); return s; }, deleteSheet: (s: Sheet) => { sheets.splice(sheets.indexOf(s), 1); } };
    sheets.push(mkSheet(tab, b));
    return (g.books[id] = b);
  };
  const book = o.bound ? mkBook('copy'.padEnd(30, 'x')) : null;
  const menu: any = { addItem: (_: string, f: string) => { g.menus.push(f); return menu; }, addToUi() {} };
  const page = (h: string) => { const p: any = { h, setTitle: () => p, setWidth: () => p, setHeight: () => p }; return p; };
  const res = (q: any) => { g.urls.push(q.url); const r = (o.http || (() => ({ status: 404, body: '' })))(q); return { getResponseCode: () => r.status, getContentText: () => r.body }; };
  const ctx: any = {
    PropertiesService: { getUserProperties: () => ({ getProperty: (k: string) => g.store[k] ?? null, setProperty: (k: string, v: string) => { g.store[k] = String(v); }, deleteProperty: (k: string) => { delete g.store[k]; } }) },
    LockService: { getUserLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { WrapStrategy: {}, flush() {}, getActiveSpreadsheet: () => book, openById: (id: string) => { if (!g.books[id]) throw new Error('not found'); return g.books[id]; }, newDataValidation: () => chain({}),
      create: () => mkBook(('book' + Object.keys(g.books).length).padEnd(30, 'x')), getUi: () => ({ createMenu: () => menu, alert: (m: string) => { g.dialog = m; }, showModalDialog: (x: any) => { g.dialog = x.h; } }) },
    Session: { getActiveUser: () => ({ getEmail: () => g.user }), getEffectiveUser: () => ({ getEmail: () => o.owner || 'owner@example.com' }), getScriptTimeZone: () => 'Etc/UTC' },
    Utilities: { formatDate: (d: Date, _z: string, f: string) => { const t = new Date(d).toISOString(); return /HH mm$/.test(f) ? t.slice(0, 16).replace(/[T:]/g, ' ') : t.slice(0, 16).replace('T', ' ').replace(':', ''); }, getUuid: () => crypto.randomUUID(), sleep() {},
      base64DecodeWebSafe: (s: string) => Buffer.from(s, 'base64url'), newBlob: (b: Buffer) => ({ getDataAsString: () => b.toString() }) },
    ScriptApp: { getProjectTriggers: () => g.triggers.slice(), deleteTrigger: (t: any) => { g.triggers.splice(g.triggers.indexOf(t), 1); }, newTrigger: () => ({ timeBased: () => ({ everyMinutes: (m: number) => ({ create: () => g.triggers.push({ m, getUniqueId: () => 'u1' }) }) }) }) },
    Gmail: { Users: { Messages: { list: (_u: string, q: any) => ({ messages: (o.mail || []).filter((m) => m.app === /application/.test(q.q)).map((m) => ({ id: m.id })) }), get: (_u: string, id: string) => {
      const m = (o.mail || []).find((x) => x.id === id);
      return { internalDate: String(m.at || Date.now()), payload: { headers: [{ name: 'From', value: m.from }, { name: 'Subject', value: m.subject || '' }, { name: 'Authentication-Results', value: m.auth || '' }], parts: [{ mimeType: 'text/plain', body: { data: Buffer.from(m.text).toString('base64url') } }] } };
    } } } },
    UrlFetchApp: { fetchAll: (r: any[]) => r.map(res), fetch: (url: string, q: any) => res({ ...q, url }) },
    MailApp: { sendEmail: (m: any) => g.sent.push(m) }, HtmlService: { createHtmlOutput: page },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t: string) => ({ t, setMimeType: () => t }) },
  };
  vm.createContext(ctx); vm.runInContext(readFileSync('dist/Code.gs', 'utf8'), ctx);
  return Object.assign(g, { ctx, book, mkBook, cellOf: (b: any, key: string) => { const r = b.getSheetByName('Settings').d.find((x: any[]) => x[3] === key); return { get v() { return r[1]; }, set v(x: string) { r[1] = x; } }; } });
}
