import { build } from 'esbuild';
import { copyFileSync } from 'node:fs';
const fns = ['setup', 'tick', 'doGet', 'doPost', 'api'];
await build({ entryPoints: ['src/gas.ts'], bundle: true, format: 'iife', globalName: 'Kit', target: 'es2019', charset: 'utf8', outfile: 'dist/Code.gs',
  footer: { js: fns.map((f) => `function ${f}(a, b) { return Kit.${f}(a, b); }`).join('\n') } });
copyFileSync('src/appsscript.json', 'dist/appsscript.json');
await build({ entryPoints: ['src/cli.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node18', outfile: 'dist/jobkit.mjs', banner: { js: '#!/usr/bin/env node' } });
await build({ entryPoints: ['test/kit.test.ts'], bundle: true, platform: 'node', format: 'esm', outfile: '.build/test.mjs', logLevel: 'error' });
