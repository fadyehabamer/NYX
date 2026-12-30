'use strict';
/*
 * Regression tests for the December 2026 audit. Each case failed against 1.2.0.
 * Runs against the authored source and the minified build.
 */
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const open = [];
after(() => open.forEach((w) => w.close()));

function mounter(file) {
  const src = readFileSync(path.join(ROOT, file), 'utf8');
  return (body, { attrs = '', hash = '', observer = true } = {}) => {
    const { window } = new JSDOM(`<!doctype html><html ${attrs}><head></head><body class="nyx">${body}</body></html>`,
      { runScripts: 'dangerously', url: 'https://localhost/' + hash, pretendToBeVisual: true });
    open.push(window);
    if (observer) {
      window.IntersectionObserver = class {
        constructor(cb, o) { this.cb = cb; (window.observers = window.observers || []).push({ cb, o }); }
        observe() {} unobserve() {} disconnect() {}
      };
    }
    window.Element.prototype.scrollIntoView = () => {};
    // jsdom has no layout: give everything a size so focusables() sees it
    Object.defineProperty(window.HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return 10; } });
    const s = window.document.createElement('script');
    s.textContent = src;
    window.document.head.appendChild(s);
    window.Nyx.init();                                           // jsdom is still "loading" here
    const $ = (q) => window.document.querySelector(q);
    return {
      window, $, Nyx: window.Nyx, doc: window.document,
      key: (node, key, o) => { const e = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o }); node.dispatchEvent(e); return e; },
      click: (node) => { const e = new window.MouseEvent('click', { bubbles: true, cancelable: true }); node.dispatchEvent(e); return e; },
      fire: (node, type, o) => { const e = Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), o); node.dispatchEvent(e); return e; },
      type: (node, v) => { node.value = v; node.dispatchEvent(new window.Event('input', { bubbles: true })); },
      count: (node, type) => { const c = { n: 0 }; node.addEventListener(type, () => { c.n++; }); return c; },
    };
  };
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const MODALS = `<button id="opener">o</button>
  <div class="nyx-modal" id="a"><div class="nyx-modal-box"><h3>A</h3><button id="in-a">x</button></div></div>
  <div class="nyx-modal" id="b"><div class="nyx-modal-box"><h3>B</h3><button id="in-b">y</button></div></div>`;

for (const file of ['src/nyx.js', 'dist/nyx.min.js']) {
  const mount = mounter(file);
  describe(`audit: ${file}`, () => {
    describe('overlays', () => {
      it('a second overlay opened over the first is not inert', () => {
        const { Nyx, $ } = mount(MODALS);
        Nyx.openModal('#a'); Nyx.openModal('#b');
        assert.equal($('#b').hasAttribute('inert'), false);
        assert.equal($('#opener').hasAttribute('inert'), true);
      });
      it('the command palette opened over a modal is not inert', () => {
        const { Nyx, $ } = mount(MODALS + '<div class="nyx-command-palette"><div class="nyx-cp-box"><div class="nyx-cp-input"><input></div><div class="nyx-cp-list"></div></div></div>');
        Nyx.openModal('#a'); Nyx.openCommandPalette();
        assert.equal($('.nyx-command-palette').hasAttribute('inert'), false);
      });
      it('toasts stay usable while a modal is open', () => {
        const { Nyx, $ } = mount(MODALS);
        Nyx.toast('first', { persistent: true }); Nyx.openModal('#a');
        assert.equal($('.nyx-toast-wrap').hasAttribute('inert'), false);
      });
      it('closing the top overlay returns focus into the one below', async () => {
        const { Nyx, $, doc } = mount(MODALS);
        Nyx.openModal('#a'); $('#in-a').focus(); Nyx.openModal('#b'); $('#in-b').focus();
        await wait(80); Nyx.close('#b'); await wait(20);
        assert.equal(doc.activeElement.id, 'in-a');
      });
      it('opening twice or closing a closed overlay fires nothing', () => {
        const { Nyx, $, count } = mount(MODALS);
        const s = count($('#a'), 'nyx:modal-show'), h = count($('#a'), 'nyx:modal-hide');
        Nyx.close('#a'); assert.equal(h.n, 0);
        Nyx.openModal('#a'); Nyx.openModal('#a'); assert.equal(s.n, 1);
      });
      it('scroll lock restores the inline overflow the page had', () => {
        const { Nyx, doc, key } = mount(MODALS);
        doc.body.style.overflow = 'clip';
        key(doc.body, 'Escape'); assert.equal(doc.body.style.overflow, 'clip');
        Nyx.openModal('#a'); assert.equal(doc.body.style.overflow, 'hidden');
        Nyx.closeAll(); assert.equal(doc.body.style.overflow, 'clip');
      });
      it('Escape closes an open menu before the dialog around it', () => {
        const { Nyx, $, key } = mount('<div class="nyx-modal" id="a"><div class="nyx-modal-box"><div class="nyx-dropdown" id="d"><button data-nyx-toggle="dropdown" id="t">m</button><div class="nyx-dropdown-menu"><button class="nyx-dropdown-item">i</button></div></div></div></div>');
        Nyx.openModal('#a'); Nyx.toggleDropdown('#d');
        key($('#t'), 'Escape');
        assert.equal($('#d').classList.contains('open'), false);
        assert.equal($('#a').classList.contains('open'), true);
        key($('#t'), 'Escape'); assert.equal($('#a').classList.contains('open'), false);
      });
      it('Escape dispatched on document does not throw and closes', () => {
        const { Nyx, $, doc, key, window } = mount(MODALS);
        let err = null; window.addEventListener('error', (e) => { err = e.message; e.preventDefault(); });
        Nyx.openModal('#a'); key(doc, 'Escape');
        assert.equal(err, null); assert.equal($('#a').classList.contains('open'), false);
      });
    });

    describe('clicking outside the box', () => {
      it('closes a modal, but not when the press began inside it', () => {
        const { Nyx, $, click, fire } = mount(MODALS);
        Nyx.openModal('#a');
        fire($('#a h3'), 'mousedown'); click($('#a')); assert.equal($('#a').classList.contains('open'), true);
        click($('#a h3')); assert.equal($('#a').classList.contains('open'), true);
        fire($('#a'), 'mousedown'); click($('#a')); assert.equal($('#a').classList.contains('open'), false);
      });
      it('closes the command palette', () => {
        const { Nyx, $, click } = mount('<div class="nyx-command-palette"><div class="nyx-cp-box"><div class="nyx-cp-input"><input></div><div class="nyx-cp-list"></div></div></div>');
        Nyx.openCommandPalette(); click($('.nyx-command-palette'));
        assert.equal($('.nyx-command-palette').classList.contains('open'), false);
      });
    });

    describe('confirm', () => {
      it('settles when closeAll() dismisses it', async () => {
        const { Nyx } = mount('');
        const p = Nyx.confirm('sure?'); Nyx.closeAll();
        assert.equal(await Promise.race([p, wait(300).then(() => 'pending')]), false);
      });
      it('Escape leaves the modal underneath open and scroll-locked', async () => {
        const { Nyx, $, doc, key } = mount(MODALS);
        Nyx.openModal('#a'); const p = Nyx.confirm('sure?');
        key(doc.body, 'Escape'); assert.equal(await p, false);
        assert.equal($('#a').classList.contains('open'), true);
        assert.equal(doc.body.style.overflow, 'hidden');
      });
    });

    describe('menus', () => {
      const DD = '<div class="nyx-dropdown" id="d"><button data-nyx-toggle="dropdown" id="t">m</button><div class="nyx-dropdown-menu"><button class="nyx-dropdown-item" id="i" data-nyx-toggle="modal" data-nyx-target="#a">i</button></div></div>';
      it('an item that opens a modal also closes its dropdown', () => {
        const { $, click } = mount(MODALS + DD);
        click($('#t')); click($('#i'));
        assert.equal($('#a').classList.contains('open'), true);
        assert.equal($('#d').classList.contains('open'), false);
      });
      it('Escape in a dropdown returns focus to its trigger', () => {
        const { $, click, key, doc } = mount(MODALS + DD);
        click($('#t')); $('#i').focus(); key($('#i'), 'Escape');
        assert.equal(doc.activeElement.id, 't');
      });
      it('choosing a context menu item closes the menu', () => {
        const { $, click } = mount('<div class="nyx-context-menu open" id="m"><button class="nyx-dropdown-item">Copy</button></div>');
        click($('.nyx-dropdown-item')); assert.equal($('#m').classList.contains('open'), false);
      });
      it('a context menu is measured while visible, so it stays on screen', () => {
        const { $, window, fire } = mount('<div data-nyx-contextmenu="#m" id="h">h</div><div class="nyx-context-menu" id="m"></div>');
        Object.defineProperty(window.document.documentElement, 'clientWidth', { value: 300 });
        Object.defineProperty($('#m'), 'offsetWidth', { get() { return this.classList.contains('open') ? 200 : 0; } });
        fire($('#h'), 'contextmenu', { clientX: 290, clientY: 0 });
        assert.equal($('#m').style.left, '92px');
      });
      it('closing a FAB or combobox from outside resets aria-expanded', () => {
        const { $, click, doc } = mount('<div class="nyx-fab"><button class="nyx-fab-btn">+</button></div><div class="nyx-combobox"><input><div class="nyx-combobox-menu"><div class="nyx-combobox-opt">a</div></div></div>');
        click($('.nyx-fab-btn')); $('.nyx-combobox input').focus(); click(doc.body);
        assert.equal($('.nyx-fab-btn').getAttribute('aria-expanded'), 'false');
        assert.equal($('.nyx-combobox input').getAttribute('aria-expanded'), 'false');
      });
    });

    describe('tabs and accordions', () => {
      const tabs = '<div class="nyx-tabs" data-nyx-tabs><button data-nyx-tab="1" class="active">1</button><button data-nyx-tab="2">2</button><button data-nyx-tab="3">3</button></div><div data-nyx-panel="1" class="active"></div><div data-nyx-panel="2"></div><div data-nyx-panel="3"></div>';
      it('one arrow press activates one tab, once', () => {
        const { $, doc, key, count } = mount(`<section>${tabs}</section>`);
        const c = count(doc, 'nyx:tab-show'); key($('[data-nyx-tab="1"]'), 'ArrowRight');
        assert.equal(c.n, 1); assert.equal(doc.activeElement.getAttribute('data-nyx-tab'), '2');
      });
      it('RTL arrows never visit the wrong tab', () => {
        const { $, doc, key } = mount(`<section>${tabs}</section>`, { attrs: 'dir="rtl"' });
        const seen = []; doc.addEventListener('nyx:tab-show', (e) => seen.push(e.detail.tab.getAttribute('data-nyx-tab')));
        key($('[data-nyx-tab="1"]'), 'ArrowLeft'); assert.deepEqual(seen, ['2']);
      });
      it('switching outer tabs keeps the nested active panel', () => {
        const { $, click } = mount('<section><div data-nyx-tabs><button data-nyx-tab="o1" class="active">1</button><button data-nyx-tab="o2">2</button></div><div data-nyx-panel="o1" class="active"><div data-nyx-tabs><button data-nyx-tab="n1" class="active">n</button></div><div data-nyx-panel="n1" class="active" id="n">n</div></div><div data-nyx-panel="o2"></div></section>');
        click($('[data-nyx-tab="o2"]')); click($('[data-nyx-tab="o1"]'));
        assert.equal($('#n').classList.contains('active'), true);
      });
      it('deep-links a tab with a non-ASCII key', () => {
        const { $ } = mount('<div data-nyx-tabs data-hash><button data-nyx-tab="a" class="active">a</button><button data-nyx-tab="سعر">b</button></div>', { hash: '#سعر' });
        assert.equal($('[data-nyx-tab="سعر"]').classList.contains('active'), true);
      });
      it('a collapse inside an accordion panel does not close its own panel', () => {
        const { $, click } = mount('<div data-nyx-accordion><button data-nyx-toggle="collapse" data-nyx-target="#p" id="h">h</button><div class="nyx-collapse" id="p"><button data-nyx-toggle="collapse" data-nyx-target="#q" id="more">more</button><div class="nyx-collapse" id="q"></div></div></div>');
        click($('#h')); click($('#more'));
        assert.equal($('#p').classList.contains('open'), true); assert.equal($('#q').classList.contains('open'), true);
      });
    });

    describe('form controls', () => {
      const CB = '<div class="nyx-combobox"><input><div class="nyx-combobox-menu"><div class="nyx-combobox-opt">Riyadh</div><div class="nyx-combobox-opt">Cairo</div></div></div>';
      it('Enter on a closed combobox keeps the chosen value and lets the form submit', () => {
        const { $, doc, fire, key } = mount(CB);
        $('input').focus(); fire(doc.querySelectorAll('.nyx-combobox-opt')[1], 'mousedown');
        const e = key($('input'), 'Enter');
        assert.equal($('input').value, 'Cairo'); assert.equal(e.defaultPrevented, false);
      });
      it('Enter never picks an option the filter has hidden', () => {
        const { $, key, type } = mount(CB);
        $('input').focus(); key($('input'), 'ArrowDown'); type($('input'), 'cai'); key($('input'), 'Enter');
        assert.equal($('input').value, 'Cairo');
      });
      it('multiselect shows preselected options as chips and works from the keyboard', () => {
        const { $, doc, key } = mount('<div class="nyx-multiselect"><div class="nyx-multiselect-control"><input></div><div class="nyx-multiselect-menu"><div class="nyx-multiselect-opt selected">A</div><div class="nyx-multiselect-opt">B</div></div></div>');
        assert.equal(doc.querySelectorAll('.nyx-chip').length, 1);
        assert.equal($('.nyx-multiselect-opt').getAttribute('aria-selected'), 'true');
        const i = $('input'); i.focus(); key(i, 'ArrowDown'); key(i, 'ArrowDown'); key(i, 'Enter');
        assert.equal(doc.querySelectorAll('.nyx-chip').length, 2);
      });
      it('OTP takes a pasted code and Arabic-Indic digits', () => {
        const { $, doc, fire, type } = mount('<div class="nyx-otp"><input maxlength="1"><input maxlength="1"><input maxlength="1"><input maxlength="1"></div>');
        const code = () => [...doc.querySelectorAll('input')].map((i) => i.value).join('');
        const e = fire($('input'), 'paste', { clipboardData: { getData: () => '12 34' } });
        assert.equal(code(), '1234'); assert.equal(e.defaultPrevented, true);
        type($('input'), '٧'); assert.equal(code(), '7234');
      });
      it('national ID and zakat accept Arabic-Indic digits', () => {
        const { $, type } = mount('<div class="nyx-id-input"><input></div><div class="nyx-zakat"><input class="nyx-zakat-amount"><b class="nyx-zakat-result"></b></div>');
        type($('.nyx-id-input input'), '١٠٠٠'); assert.equal($('.nyx-id-input input').value, '1000');
        type($('.nyx-zakat-amount'), '١٠٠٠'); assert.equal($('.nyx-zakat-result').textContent, '25');
      });
      it('stepper has no float noise and announces typed values', () => {
        const { $, click, fire, count } = mount('<div class="nyx-stepper"><button data-nyx-step="dec">-</button><input type="number" step="0.1" value="0.2"><button data-nyx-step="inc">+</button></div>');
        click($('[data-nyx-step="inc"]')); assert.equal($('input').value, '0.3');
        assert.equal($('[data-nyx-step="inc"]').type, 'button');
        const c = count(fire && $('.nyx-stepper'), 'nyx:stepper-change');
        $('input').value = '5'; fire($('input'), 'change');
        assert.equal($('input').getAttribute('aria-valuenow'), '5'); assert.equal(c.n, 1);
      });
      it('the password meter works again after the field is cleared', () => {
        const { $, type } = mount('<div class="nyx-password-wrapper"><input type="password"><div class="nyx-strength-bar"><span class="nyx-strength-fill"></span></div></div>');
        type($('input'), 'abc'); type($('input'), ''); type($('input'), 'Abcdef12!');
        assert.equal($('.nyx-strength-fill').style.width, '');
      });
      it('datepicker opens on the date already in the field and Today honours data-max', () => {
        const { $ } = mount('<div class="nyx-datepicker" data-nyx-datepicker data-format="DD/MM/YYYY" data-max="2020-01-31"><input value="15/03/2019"></div>');
        assert.equal($('[data-cal-set="year"]').value, '2019'); assert.equal($('[data-cal-set="month"]').value, '2');
        assert.equal($('.day.selected').textContent, '15');
        assert.equal($('[data-cal-go="today"]').disabled, true);
      });
    });

    describe('calendar keyboard', () => {
      const DP = '<div class="nyx-datepicker" data-nyx-datepicker data-min="2026-01-10"><input readonly value="2026-01-31"></div>';
      it('opens, moves across months and picks without a mouse', () => {
        const { $, doc, key } = mount(DP);
        $('input').focus(); key($('input'), 'ArrowDown');
        assert.equal(doc.activeElement.textContent, '31');
        key(doc.activeElement, 'ArrowRight');
        assert.equal(doc.activeElement.getAttribute('aria-label'), '1 February 2026');
        key(doc.activeElement, 'Enter');
        assert.equal($('input').value, '2026-02-01'); assert.equal(doc.activeElement, $('input'));
        assert.equal($('.nyx-datepicker').classList.contains('open'), false);
      });
      it('arrows stop at data-min and follow the reading direction', () => {
        const { $, doc, key } = mount('<div class="nyx-datepicker" data-nyx-datepicker data-min="2026-01-10"><input value="2026-01-10"></div>', { attrs: 'dir="rtl"' });
        $('input').focus(); key($('input'), 'ArrowDown');
        key(doc.activeElement, 'ArrowRight'); assert.equal(doc.activeElement.textContent, '10');
        key(doc.activeElement, 'ArrowLeft'); assert.equal(doc.activeElement.textContent, '11');
      });
      it('paging months keeps focus on the button', () => {
        const { $, doc, click } = mount(DP);
        $('input').focus(); $('[data-cal="next"]').focus(); click($('[data-cal="next"]'));
        assert.equal(doc.activeElement, $('[data-cal="next"]'));
      });
      it('Escape inside the calendar closes only the calendar', () => {
        const { $, Nyx, doc, key } = mount('<div class="nyx-modal" id="a"><div class="nyx-modal-box">' + DP + '</div></div>');
        Nyx.openModal('#a'); $('input').focus(); key($('input'), 'ArrowDown'); key(doc.activeElement, 'Escape');
        assert.equal($('.nyx-datepicker').classList.contains('open'), false); assert.equal($('#a').classList.contains('open'), true);
      });
    });

    describe('data', () => {
      const table = (cells) => `<table class="nyx-table-sortable"><thead><tr><th>h</th></tr></thead><tbody>${cells.map((c) => `<tr><td>${c}</td></tr>`).join('')}</tbody></table>`;
      const sorted = (cells) => { const { $, doc, click } = mount(table(cells)); click($('th')); return [...doc.querySelectorAll('td')].map((d) => d.textContent); };
      it('sorts ISO dates within a year', () => assert.deepEqual(sorted(['2026-03-01', '2026-01-05', '2026-02-09']), ['2026-01-05', '2026-02-09', '2026-03-01']));
      it('sorts Arabic-Indic numbers by value', () => assert.deepEqual(sorted(['١٠', '٩', '٢']), ['٢', '٩', '١٠']));
      it('still sorts currency', () => assert.deepEqual(sorted(['$1,200', '$90', '-$5']), ['-$5', '$90', '$1,200']));
      it('numerals conversion skips styles and opted-out subtrees', () => {
        const { $ } = mount('<div data-nyx-numerals="arab"><style>a{top:1px}</style><i>1</i><b data-nyx-numerals="latn">1</b></div>');
        assert.equal($('style').textContent, 'a{top:1px}'); assert.equal($('i').textContent, '١'); assert.equal($('b').textContent, '1');
      });
      it('the Hijri calendar renders in Arabic', () => {
        const { doc } = mount('<div class="nyx-calendar" data-nyx-calendar="hijri"></div>', { attrs: 'lang="ar" dir="rtl"' });
        const n = doc.querySelectorAll('.day').length; assert.ok(n === 29 || n === 30, String(n));
        assert.equal(doc.querySelector('[data-cal]').type, 'button');
      });
      it('copies the value of a form field', async () => {
        const { $, click, window } = mount('<input id="k" value="npm i"><button data-nyx-copy="#k">c</button>');
        let got; Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: (t) => { got = t; return Promise.resolve(); } } });
        click($('button')); assert.equal(got, 'npm i');
      });
    });

    describe('tour and progress', () => {
      it('labels are text, not markup', () => {
        const { Nyx, doc } = mount('');
        Nyx.tour([{ title: 'x' }], { backText: '<img id=x1>', skipText: '"><img id=x2>' });
        assert.equal(doc.querySelectorAll('.nyx-tour-pop img').length, 0);
      });
      it('scrolling does not fire nyx:tour-step', () => {
        const { Nyx, doc, window, count } = mount('');
        const c = count(doc, 'nyx:tour-step'); Nyx.tour([{ title: 'x' }]);
        window.dispatchEvent(new window.Event('scroll')); assert.equal(c.n, 1);
      });
      it('progress restarted right after done() stays visible', async () => {
        const { Nyx, $ } = mount('');
        Nyx.progress.start().done(); Nyx.progress.start(); await wait(650);
        assert.equal($('.nyx-topbar span').style.opacity, '1'); Nyx.progress.done();
      });
    });

    describe('destroy() then init()', () => {
      const cycle = (n) => { n.destroy(); n.init(); };
      it('does not double element listeners', () => {
        const { Nyx, $, click, key, doc } = mount('<div data-nyx-toggle-group="multiple"><button id="g">b</button></div><nav class="nyx-nav"><button class="nav-toggle">m</button><div class="nav-links"><a href="#">a</a></div></nav><div class="nyx-carousel"><div class="nyx-slide active">1</div><div class="nyx-slide">2</div><div class="nyx-slide">3</div></div>');
        cycle(Nyx); click($('#g')); assert.equal($('#g').getAttribute('aria-pressed'), 'true');
        click($('.nav-toggle')); assert.equal($('.nyx-nav').getAttribute('data-open'), 'true');
        key($('.nyx-carousel'), 'ArrowRight');
        assert.equal(doc.querySelector('.nyx-slide.active').textContent, '2');
      });
      it('does not duplicate injected nodes', () => {
        const { Nyx, doc } = mount('<div data-nyx-datepicker><input></div><ul class="nyx-hierarchy"><li><div class="nyx-hierarchy-node">n</div><ul><li></li></ul></li></ul><div data-nyx-slider-nav><a class="active">a</a></div>');
        cycle(Nyx);
        for (const q of ['.nyx-calendar', '.caret', '.nyx-nav-indicator']) assert.equal(doc.querySelectorAll(q).length, 1, q);
      });
      it('keeps the typewriter text', () => {
        const { Nyx, $ } = mount('<p class="nyx-typewriter">Hello</p>'); Nyx.destroy();
        assert.equal($('p').textContent, 'Hello');
      });
      it('releases window listeners of an open floated dropdown', () => {
        const { Nyx, window } = mount('<div class="nyx-dropdown" id="d" data-nyx-float><button data-nyx-toggle="dropdown">m</button><div class="nyx-dropdown-menu"></div></div>');
        let live = 0; const add = window.addEventListener, rem = window.removeEventListener;
        window.addEventListener = function (...a) { live++; return add.apply(this, a); };
        window.removeEventListener = function (...a) { live--; return rem.apply(this, a); };
        Nyx.toggleDropdown('#d'); assert.equal(live, 2); Nyx.destroy('#d'); assert.equal(live, 0);
      });
    });

    it('typewriter and counter still show content without IntersectionObserver', () => {
      const { doc } = mount('<p class="nyx-typewriter">Hello</p><b data-nyx-count="42">42</b>', { observer: false });
      assert.equal(doc.querySelector('p').textContent, 'Hello'); assert.equal(doc.querySelector('b').textContent, '42');
    });
    it('without the Umm al-Qura calendar, Hijri dates match the civil calendar', () => {
      const m = { exports: {} };
      new Function('module', 'Intl', readFileSync(path.join(ROOT, file), 'utf8'))(m, undefined);
      const f = new Intl.DateTimeFormat('en-u-ca-islamic-civil-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });
      for (let t = Date.UTC(2020, 0, 1); t < Date.UTC(2032, 0, 1); t += 7 * 864e5) {
        const d = new Date(t), o = {}; f.formatToParts(d).forEach((p) => { o[p.type] = +p.value; });
        const h = m.exports.toHijri(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
        assert.deepEqual([h.y, h.m, h.d], [o.year, o.month, o.day]);
        assert.equal(+m.exports.fromHijri(h.y, h.m, h.d), t);
      }
    });
    it('a new backdrop is made when the page body was replaced', () => {
      const { Nyx, doc } = mount(MODALS);
      Nyx.openModal('#a'); Nyx.closeAll(); doc.body.innerHTML = MODALS; Nyx.openModal('#a');
      assert.ok(doc.querySelector('.nyx-overlay.open'));
    });
  });
}

describe('audit: stylesheet', () => {
  const css = readFileSync(path.join(ROOT, 'src/nyx.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('no two animations share a @keyframes name', () => {
    const names = [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]);
    assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), []);
  });
  it('every var() without a fallback is defined', () => {
    const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    assert.deepEqual([...css.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map((m) => m[1]).filter((v) => !defined.has(v)), []);
  });
  it('closed off-canvas panels leave the tab order', () => {
    for (const c of ['drawer', 'sheet', 'collapse']) {
      assert.match(css, new RegExp(`\\.nyx-${c}\\{[^}]*visibility:hidden`));
      assert.match(css, new RegExp(`\\.nyx-${c}\\.open\\{[^}]*visibility:inherit`));
    }
  });
});
