import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Google's own Apps Script command line tool, pinned. npx fetches it on first use. */
const CLASP = '@google/clasp@3.4.1';
export type Clasp = (args: string[], cwd: string, interactive?: boolean) => string;
export const clasp: Clasp = (args, cwd, interactive) => {
  try { return execFileSync('npx', ['-y', CLASP, ...args], { cwd, encoding: 'utf8', stdio: interactive ? 'inherit' : ['ignore', 'pipe', 'pipe'] }) || ''; }
  catch (e: any) {
    const out = `${e.stderr || ''}${e.stdout || ''}`;
    if (/usersettings|Apps Script API/i.test(out)) throw new Error('Turn on the Apps Script API at https://script.google.com/home/usersettings, wait a minute and run this again');
    throw new Error(`clasp ${args[0]} failed. ${out.replace(/^npm .*$/gm, '').trim().slice(0, 400) || e.message}`);
  }
};
const json = (s: string) => { const i = s.search(/[[{]/); if (i < 0) throw new Error('Unexpected reply from clasp'); return JSON.parse(s.slice(i)); };

export function scriptId(link: string) {
  const m = link.match(/\/(?:d|projects)\/([-\w]{40,})/) || link.match(/^([-\w]{40,})$/);
  if (!m) throw new Error('Pass the script link, like https://script.google.com/d/.../edit');
  return m[1];
}
export const kitVersion = (code: string) => code.match(/^\/\/ Job kit (\d+\.\d+\.\d+)/m)?.[1] || '';
const newer = (a: string, b: string) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

function login(run: Clasp, cwd: string) {
  if (!json(run(['show-authorized-user', '--json'], cwd)).loggedIn) run(['login'], cwd, true);
}
function stage(dir: string, dist: string, manifest: object, id: string) {
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(dist, 'Code.gs'), join(dir, 'Code.js'));
  writeFileSync(join(dir, 'appsscript.json'), JSON.stringify(manifest, null, 2));
  writeFileSync(join(dir, '.clasp.json'), JSON.stringify({ scriptId: id, rootDir: '.' }));
}
const manifestOf = (dist: string, sheet: boolean) => JSON.parse(readFileSync(join(dist, sheet ? 'appsscript.sheet.json' : 'appsscript.json'), 'utf8'));

/** Replaces the code of an existing install, after saving a copy of what is there. */
export function updateScript(link: string | undefined, o: { confirmed: boolean; data: string; dist: string; run?: Clasp; stamp?: string }) {
  const run = o.run || clasp, saved = join(o.data, 'script.json');
  const id = link ? scriptId(link) : existsSync(saved) ? JSON.parse(readFileSync(saved, 'utf8')).scriptId : '';
  if (!id) throw new Error('Pass the script link the first time');
  const backup = join(o.data, 'script-backups', o.stamp || new Date().toISOString().replace(/[:.]/g, '-'));
  mkdirSync(backup, { recursive: true });
  writeFileSync(join(backup, '.clasp.json'), JSON.stringify({ scriptId: id, rootDir: '.' }));
  login(run, backup);
  run(['pull'], backup);
  const code = readdirSync(backup).filter((f) => /\.(js|gs)$/.test(f)).map((f) => readFileSync(join(backup, f), 'utf8')).join('\n');
  if (!/\bvar Kit = /.test(code)) throw new Error('That script is not a Job kit, so nothing was changed');
  const from = kitVersion(code), to = kitVersion(readFileSync(join(o.dist, 'Code.gs'), 'utf8'));
  if (from && newer(from, to)) throw new Error(`The script runs ${from}, which is newer than this copy (${to}). Get the latest code first`);
  const live = JSON.parse(readFileSync(join(backup, 'appsscript.json'), 'utf8'));
  const sheet = (live.oauthScopes || []).some((s: string) => s.endsWith('/script.container.ui'));
  const manifest = { ...manifestOf(o.dist, sheet), timeZone: live.timeZone, ...(live.webapp ? { webapp: live.webapp } : {}) };
  const scopes = manifest.oauthScopes.filter((s: string) => (live.oauthScopes || []).indexOf(s) < 0);
  const apps = json(run(['list-deployments', '--json'], backup)).filter((d: any) => d.versionNumber);
  const info = { from: from || 'before 0.2.0', to, backup, webApps: apps.length, newPermissions: scopes.length ? scopes : undefined };
  if (!o.confirmed) return { ...info, changed: false, next: 'Run again with --confirmed to update.' };
  const dir = join(o.data, 'script-stage');
  stage(dir, o.dist, manifest, id);
  run(['push', '--force'], dir);
  writeFileSync(saved, JSON.stringify({ scriptId: id }));
  const next: string[] = [];
  if (apps.length === 1) {
    const v = json(run(['create-version', `Job kit ${to}`, '--json'], dir)).versionNumber;
    run(['update-deployment', '-V', String(v), '-d', `Job kit ${to}`, apps[0].deploymentId], dir);
  } else if (apps.length > 1) {
    // All deployments of a version share one access level, so updating them together could open or close the wrong one.
    next.push('You have several web apps with different access. In the script, use Deploy > Manage deployments > Edit > New version for each.');
  }
  next.push(scopes.length ? 'Open the kit and approve the new permissions, then press Go live. The schedule is paused until you do.' : 'Open the kit to check it loads. If it was live, press Go live once to refresh the schedule.');
  next.push(`To undo: cd "${backup}" && npx ${CLASP} push --force`);
  return { ...info, changed: true, next };
}

/** Creates, or updates, the spreadsheet that other people copy. */
export function template(o: { data: string; dist: string; run?: Clasp }) {
  const run = o.run || clasp, dir = join(o.data, 'template'), saved = join(dir, 'template.json');
  mkdirSync(dir, { recursive: true });
  login(run, dir);
  if (!existsSync(saved)) {
    const r = json(run(['create-script', '--type', 'sheets', '--title', 'Job kit', '--json'], dir));
    if (!r.scriptId || !r.parentId) throw new Error('Google did not return the new spreadsheet');
    writeFileSync(saved, JSON.stringify({ scriptId: r.scriptId, sheetId: r.parentId }));
  }
  const t = JSON.parse(readFileSync(saved, 'utf8')), src = join(dir, 'src');
  stage(src, o.dist, manifestOf(o.dist, true), t.scriptId);
  run(['push', '--force'], src);
  const url = `https://docs.google.com/spreadsheets/d/${t.sheetId}`;
  return { template: url + '/edit', copyLink: url + '/copy', next: ['Open the template once so it writes its Start here page. Do not run Job kit in it.', 'Share it as Anyone with the link, Viewer.', 'Give people the copyLink.'] };
}
