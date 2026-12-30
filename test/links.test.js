'use strict';
// npm shows the README of a published version for good, but resolves its relative image
// paths against the repository as it is today. Moving logo-black.png broke the 1.0.3 page.
const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const RAW = 'https://raw.githubusercontent.com/fadyehabamer/NYX/main/';

describe('README images', () => {
  const text = read('README.md').replace(/```[\s\S]*?```/g, '');   // code samples are not links
  const images = [...text.matchAll(/(?:src|srcset)="([^"]+)"|!\[[^\]]*\]\(([^)\s]+)/g)].map((m) => m[1] || m[2]);

  it('use full addresses', () => {
    assert.ok(images.length > 3);
    assert.deepEqual(images.filter((u) => !u.startsWith('https://')), []);
  });
  it('point at files that exist in the repository', () => {
    const own = images.filter((u) => u.startsWith(RAW)).map((u) => u.slice(RAW.length));
    assert.ok(own.length >= 3);
    assert.deepEqual(own.filter((f) => !fs.existsSync(path.join(root, f))), []);
  });
});

describe('local links in pages', () => {
  const pages = execFileSync('git', ['ls-files', '*.html'], { cwd: root, encoding: 'utf8' }).split('\n')
    // locales/ holds fragments that build.js places in the root page
    .filter((f) => f && !f.startsWith('video/') && !f.startsWith('src/locales/'))
    // git lists a deleted page until the deletion is committed
    .filter((f) => fs.existsSync(path.join(root, f)));

  for (const page of pages) {
    it(page, () => {
      const html = read(page).replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/g, '$1');
      const missing = [...html.matchAll(/<[a-z][^>]*?\s(?:href|src)="([^"#?]+)[^"]*"/gi)].map((m) => m[1])
        .filter((u) => !/^(?:[a-z]+:|\/\/)/i.test(u))
        .filter((u) => !fs.existsSync(path.join(root, path.dirname(page), decodeURIComponent(u))));
      assert.deepEqual(missing, []);
    });
  }
});
