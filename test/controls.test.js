'use strict';

// Splitter, toggle group and the 1.1.0 runtime fixes, against source and minified builds.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

function mount(file, body, attrs = '') {
  const dom = new JSDOM(`<!doctype html><html ${attrs}><body class="nyx">${body}</body></html>`, { runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  dom.window.eval(read(file));
  dom.window.Nyx.init();
  const doc = dom.window.document;
  const key = (node, k) => node.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  return { win: dom.window, doc, Nyx: dom.window.Nyx, key, $: (s) => doc.querySelector(s) };
}
const SPLITTER = '<div class="nyx-splitter" data-nyx-splitter data-value="40"><div class="nyx-split-pane"></div><div class="nyx-split-handle"></div><div class="nyx-split-pane"></div></div>';
const TABS = '<div><div data-nyx-tabs><button data-nyx-tab="a">A</button><button data-nyx-tab="b">B</button><button data-nyx-tab="c">C</button></div></div>';

for (const file of ['src/nyx.js', 'dist/nyx.min.js']) {
  describe(`controls (${file})`, () => {
    it('splitter: arrows, Home/End and Enter move the separator and emit nyx:split', () => {
      const { doc, key, $ } = mount(file, SPLITTER);
      const h = $('.nyx-split-handle'), seen = [];
      doc.addEventListener('nyx:split', (e) => seen.push(e.detail.value));
      assert.equal(h.getAttribute('role'), 'separator');
      assert.equal(h.getAttribute('aria-valuenow'), '40');
      ['ArrowRight', 'End', 'Home', 'Enter'].forEach((k) => key(h, k));
      assert.deepEqual(seen, [45, 90, 10, 40]);
    });

    it('splitter: arrows mirror in RTL', () => {
      const { key, $ } = mount(file, SPLITTER, 'dir="rtl"');
      key($('.nyx-split-handle'), 'ArrowLeft');
      assert.equal($('.nyx-split-handle').getAttribute('aria-valuenow'), '45');
    });

    it('toggle group: single + data-required keeps exactly one pressed', () => {
      const { doc, $ } = mount(file, '<div data-nyx-toggle-group="single" data-required><button id="a" data-value="a" aria-pressed="true">A</button><button id="b" data-value="b">B</button></div>');
      const seen = [];
      doc.addEventListener('nyx:toggle', (e) => seen.push([...e.detail.value].join()));
      $('#a').click(); $('#b').click();
      assert.deepEqual(seen, ['b']);
      assert.equal($('#a').getAttribute('aria-pressed'), 'false');
    });

    it('stepper buttons fire native input/change alongside nyx:stepper-change, but not at a bound', () => {
      const { doc, $ } = mount(file, '<div class="nyx-stepper"><button data-nyx-step="dec">-</button><input value="1" max="2"><button id="inc" data-nyx-step="inc">+</button></div>');
      const n = { input: 0, change: 0, 'nyx:stepper-change': 0 };
      Object.keys(n).forEach((t) => doc.addEventListener(t, () => n[t]++));
      $('#inc').click();
      assert.deepEqual(n, { input: 1, change: 1, 'nyx:stepper-change': 1 });
      $('#inc').click();
      assert.equal($('input').value, '2');
      assert.equal(n.input, 1);
    });

    it('tab arrow keys follow the reading direction', () => {
      for (const [attrs, k] of [['', 'ArrowRight'], ['dir="rtl"', 'ArrowLeft']]) {
        const { doc, key, $ } = mount(file, TABS, attrs);
        $('[data-nyx-tab="a"]').focus(); key($('[data-nyx-tab="a"]'), k);
        assert.equal(doc.activeElement.getAttribute('data-nyx-tab'), 'b', attrs || 'ltr');
      }
    });

    it('confirm() is a labelled alertdialog and restores focus', async () => {
      const { doc, Nyx, $ } = mount(file, '<button id="opener">x</button>');
      $('#opener').focus();
      const answer = Nyx.confirm('Delete it?', { title: 'Sure?' });
      const box = $('.nyx-confirm-box');
      assert.equal(box.getAttribute('role'), 'alertdialog');
      assert.equal(doc.getElementById(box.getAttribute('aria-labelledby')).textContent, 'Sure?');
      $('[data-act="ok"]').focus(); $('[data-act="ok"]').click();
      assert.equal(await answer, true);
      assert.equal(doc.activeElement.id, 'opener');
    });

    it('a double click on copy still restores the original label', async () => {
      const { win, $ } = mount(file, '<div class="nyx-code-block"><button data-nyx-copy>Copy</button><code>x</code></div>');
      win.document.execCommand = () => true;
      const b = $('[data-nyx-copy]');
      b.click(); b.click();
      assert.match(b.textContent, /Copied/);
      await new Promise((r) => setTimeout(r, 1700));
      assert.equal(b.textContent, 'Copy');
    });
  });
}

describe('1.1.0 components in the split build', () => {
  it('keeps splitter pane rules off the .nyx-split component', () => {
    const css = read('dist/components/controls.css');
    assert.match(css, /\.nyx-splitter > \.nyx-split-pane\{/);
    assert.doesNotMatch(css, /^\.nyx-split-pane/m);
  });
  it('ships the colour picker, swatches and date inputs together in forms-pro.css', () => {
    const css = read('dist/components/forms-pro.css');
    for (const c of ['.nyx-colorpicker{', '.nyx-swatches{', '.nyx-date-range{']) assert.ok(css.includes(c), c);
  });
  it('gives each landing page its own canonical URL and matching hreflang alternates', () => {
    const en = read('index.html'), ar = read('index.ar.html');
    const alternates = (h) => h.slice(0, h.indexOf('</head>')).match(/<link rel="alternate"[^>]*>/g);
    assert.match(en, /rel="canonical" href="https:\/\/fadyehabamer\.github\.io\/NYX\/"/);
    assert.match(ar, /rel="canonical" href="https:\/\/fadyehabamer\.github\.io\/NYX\/index\.ar\.html"/);
    assert.match(ar, /property="og:url" content="[^"]*index\.ar\.html"/);
    assert.match(ar, /property="og:locale" content="ar_AR"/);
    assert.equal(alternates(en).length, 3);
    assert.deepEqual(alternates(ar), alternates(en));
  });
});
