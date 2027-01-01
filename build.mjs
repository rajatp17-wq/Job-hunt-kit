import { build } from 'esbuild';
import { writeTemplate } from './template.mjs';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
const BUILD = createHash('sha256').update(readdirSync('src').sort().map((f) => readFileSync('src/' + f, 'utf8')).join('')).digest('hex').slice(0, 7);
const fns = ['setup', 'tick', 'doGet', 'doPost', 'api', 'onOpen', 'openKit'];
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
await build({ entryPoints: ['src/gas.ts'], bundle: true, format: 'iife', globalName: 'Kit', target: 'es2019', define: { BUILD: JSON.stringify(BUILD) }, charset: 'utf8', outfile: 'dist/Code.gs', banner: { js: `// Job kit ${version}, build ${BUILD}` },
  footer: { js: fns.map((f) => `function ${f}(a, b) { return Kit.${f}(a, b); }`).join('\n') } });
copyFileSync('src/appsscript.json', 'dist/appsscript.json');
// The sheet version also needs to show a dialog. Standalone installs must not gain scopes: their schedule would stop until re-approved.
const sheet = JSON.parse(readFileSync('src/appsscript.json', 'utf8'));
sheet.oauthScopes.push('https://www.googleapis.com/auth/script.container.ui');
writeFileSync('dist/appsscript.sheet.json', JSON.stringify(sheet, null, 2) + '\n');
await build({ entryPoints: ['src/cli.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node18', outfile: 'dist/jobkit.mjs', banner: { js: '#!/usr/bin/env node' } });
await build({ entryPoints: ['test/kit.test.ts'], bundle: true, platform: 'node', format: 'esm', outfile: '.build/test.mjs', logLevel: 'error' });
// The guide for AI chats, as a page any of them can read.
await build({ entryPoints: ['src/template.ts'], bundle: true, platform: 'node', format: 'esm', outfile: '.build/template.mjs', logLevel: 'error' });
const { guideMarkdown, tabs } = await import('./.build/template.mjs');
writeFileSync('AI-SETUP.md', guideMarkdown());
writeTemplate('template/Job kit.xlsx', tabs());
