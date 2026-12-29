'use strict';
// CDN links written for 1.0.x (nyx-css@1/nyx.min.css, nyx-css@1/components/buttons.css)
// must keep resolving in every 1.x release.
const { describe, it, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { write, clean } = require('../tools/legacy-paths.js');
const pkg = require('../package.json');

const root = path.join(__dirname, '..');
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');

// every CSS/JS path in the published nyx-css@1.0.3 tarball
const V1_PATHS = ['nyx.css', 'nyx.js', 'nyx.min.css', 'nyx.min.js'].concat([
  'backgrounds', 'base', 'blocks-plus', 'blocks', 'buttons', 'cards', 'charts', 'code', 'commerce',
  'data', 'enhancements', 'extras', 'feedback', 'forms-plus', 'forms', 'hierarchy', 'hijri', 'layout',
  'media', 'motion', 'navigation', 'nyx.bundle', 'overlays-plus', 'overlays', 'regional-plus',
  'regional-pro', 'regional', 'rtl', 'signature', 'tokens', 'typography', 'utilities',
].map((n) => `components/${n}.css`));

describe('1.0.x file paths in the package', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nyx-legacy-'));
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  for (const d of ['src', 'dist']) fs.cpSync(path.join(root, d), path.join(tmp, d), { recursive: true });
  write(tmp);

  it('writes every path 1.0.3 had', () => {
    assert.deepEqual(V1_PATHS.filter((p) => !fs.existsSync(path.join(tmp, p))), []);
  });

  it('copies the current build', () => {
    assert.equal(read(tmp, 'nyx.css'), read(root, 'src/nyx.css'));
    assert.equal(read(tmp, 'nyx.min.css'), read(root, 'dist/nyx.min.css'));
    assert.equal(read(tmp, 'components/buttons.css'), read(root, 'dist/components/buttons.css'));
    assert.match(read(tmp, 'nyx.min.js'), /sourceMappingURL=dist\/nyx\.min\.js\.map/);
  });

  it('runs around npm pack, and the package lists the copies', () => {
    assert.equal(pkg.scripts.prepack, 'node tools/legacy-paths.js');
    assert.equal(pkg.scripts.postpack, 'node tools/legacy-paths.js --clean');
    for (const f of ['nyx.css', 'nyx.js', 'nyx.min.css', 'nyx.min.js', 'components/']) assert.ok(pkg.files.includes(f), f);
  });

  it('cleans up only its own files', () => {
    fs.writeFileSync(path.join(tmp, 'components/mine.css'), 'a{}');
    clean(tmp);
    assert.deepEqual(fs.readdirSync(tmp).sort(), ['components', 'dist', 'src']);
    assert.deepEqual(fs.readdirSync(path.join(tmp, 'components')), ['mine.css']);
  });
});
