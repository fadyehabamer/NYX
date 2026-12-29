#!/usr/bin/env node
/*
 * Keeps the file paths of nyx-css 1.0.x working inside the published package.
 *
 * 1.0.x shipped nyx.css, nyx.min.css, nyx.js, nyx.min.js and components/ at the
 * package root. The sources now live in src/ and dist/, so CDN links such as
 * nyx-css@1/nyx.min.css would return 404. "prepack" copies the files back to the
 * root and "postpack" removes them, so the repository never holds duplicates.
 *
 *   node tools/legacy-paths.js            write the copies
 *   node tools/legacy-paths.js --clean    remove them
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const FILES = {
  'nyx.css': 'src/nyx.css',
  'nyx.js': 'src/nyx.js',
  'nyx.min.css': 'dist/nyx.min.css',
  'nyx.min.js': 'dist/nyx.min.js',
};
const MODULES = { 'components': 'dist/components' };

function write(root) {
  for (const [to, from] of Object.entries(FILES)) {
    let body = fs.readFileSync(path.join(root, from), 'utf8');
    // the source map stays in dist/
    if (to === 'nyx.min.js') body = body.replace('sourceMappingURL=nyx.min.js.map', 'sourceMappingURL=dist/nyx.min.js.map');
    fs.writeFileSync(path.join(root, to), body);
  }
  for (const [to, from] of Object.entries(MODULES)) {
    fs.mkdirSync(path.join(root, to), { recursive: true });
    for (const f of fs.readdirSync(path.join(root, from))) {
      fs.copyFileSync(path.join(root, from, f), path.join(root, to, f));
    }
  }
}

// Removes only what write() creates; anything else in components/ is left alone.
function clean(root) {
  for (const to of Object.keys(FILES)) fs.rmSync(path.join(root, to), { force: true });
  for (const [to, from] of Object.entries(MODULES)) {
    const dir = path.join(root, to);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(path.join(root, from))) fs.rmSync(path.join(dir, f), { force: true });
    if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
  }
}

module.exports = { FILES, MODULES, write, clean };

if (require.main === module) {
  const root = path.join(__dirname, '..');
  if (process.argv.includes('--clean')) clean(root); else write(root);
}
