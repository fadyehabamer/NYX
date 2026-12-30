/*!
 * Nyx — runtime · v1.3.0 · MIT License
 * Zero dependencies. UMD: window.Nyx (or CommonJS export).
 *
 * Declarative API (no JS to write):
 *   data-nyx-toggle="modal|drawer|sheet|popover|command|dropdown|collapse"  (+ data-nyx-target)
 *   data-nyx-dismiss                                  closes its overlay
 *   data-nyx-tabs / data-nyx-tab / data-nyx-panel     tabs & pills
 *   data-nyx-accordion                                accordion (single-open) wrapper
 *   data-nyx-spy · data-nyx-reveal · data-nyx-numerals="arab"
 *   data-nyx-carousel  +  data-nyx-slide="prev|next" / data-nyx-slide-to="i"
 *   data-nyx-datepicker · data-nyx-contextmenu="#id" · data-nyx-countdown="HH:MM"
 *   data-nyx-prayers · data-nyx-qibla="deg" · class="nyx-combobox|nyx-multiselect|nyx-hierarchy"
 *   data-nyx-tour[="#scope"]  +  data-nyx-tour-step / data-title / data-text   product tour
 *   class="nyx-colorpicker|nyx-split|nyx-affix"       color picker · resizable panes · sticky affix
 *   class="nyx-table-sortable"                        click headers to sort
 *   data-nyx-splitter                                 resizable panes (arrows · Home · End · Enter)
 *   data-nyx-toggle-group="single|multiple"           aria-pressed button group (+ arrow keys)
 *
 * Imperative API:
 *   Nyx.toast · openModal · openDrawer · close · closeAll · togglePopover
 *   Nyx.openCommandPalette · setTheme · toggleTheme · setDir · toggleDir · setAccent
 *   Nyx.toArabicNumerals · Nyx.progress.{start,set,done} · init
 *   Nyx.destroy(root) — unwind a subtree: clears intervals, observers and window listeners
 *     the behaviours own, then the init guards, so a later init() can re-wire it. Call it
 *     on unmount in React/Vue; removing the DOM alone does not stop any of them.
 *   Nyx.showTab · Nyx.toggleCollapse · Nyx.toggleDropdown
 *   Nyx.getInstance · Nyx.getOrCreateInstance → { el, show, hide, toggle, dispose }
 *     (overlays · popover · collapse · dropdown; tab instances support show() only)
 *   Nyx.carousel(el) → { el, next, prev, to, dispose } (slides honor cancelable nyx:before-slide)
 *   Nyx.tour(steps, opts) → { next, prev, stop } — spotlight coachmark walkthrough
 *     steps: [{ target, title, text, placement }]. Also fires via data-nyx-tour.
 *   Nyx.position(anchor, floating, { placement, offset, padding }) — zero-dep floating
 *     engine (flip + shift, RTL-aware); pins floating:fixed by an anchor, no Popper.
 *     Opt a dropdown/popover into it with data-nyx-float="[placement]" (repositions on scroll/resize).
 * Lifecycle events (bubbling, cancelable -before-* pair):
 *   modal/drawer/sheet/popover/collapse/dropdown:
 *     nyx:<type>-before-show / -show / -shown  and  -before-hide / -hide / -hidden
 *   tabs:     nyx:tab-before-show (cancelable) · nyx:tab-show
 *   carousel: nyx:before-slide (cancelable) · nyx:slide
 *   tour:     nyx:tour-start · nyx:tour-step · nyx:tour-end
 *   stepper:  nyx:stepper-change · colorpicker: nyx:color-change · split: nyx:split-resize
 *   Call e.preventDefault() on any -before-* / before-slide event to abort the action.
 * ========================================================== */
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Nyx = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  // The factory runs eagerly under UMD, so module scope must not touch a DOM that may not
  // exist: `require('nyx-css')` in Node, or any SSR render (Next/Remix/Astro/SvelteKit),
  // evaluates this file with no `document`. Standing in for the two globals the module body
  // reads at load keeps the import side-effect-free instead of throwing, so the DOM-free
  // helpers (toHijri · fromHijri · formatHijri · qiblaBearing · zatcaQR · toArabicNumerals)
  // are usable server-side. Every DOM-driven method no-ops until this runs in a browser.
  const hasDOM = typeof document !== 'undefined';
  const noop = function () {};
  function stubNode() {                                         // a detached node that swallows every mutation
    return {
      style: { setProperty: noop, removeProperty: noop }, dataset: {},
      classList: { add: noop, remove: noop, toggle: noop, contains: function () { return false; } },
      setAttribute: noop, getAttribute: function () { return null; }, removeAttribute: noop,
      hasAttribute: function () { return false; }, toggleAttribute: noop,
      appendChild: noop, removeChild: noop, insertBefore: noop, remove: noop, focus: noop,
      addEventListener: noop, removeEventListener: noop, dispatchEvent: function () { return true; },
      querySelector: function () { return null; }, querySelectorAll: function () { return []; },
      closest: function () { return null; },
    };
  }
  const doc = hasDOM ? document : {
    addEventListener: noop, removeEventListener: noop,
    querySelector: function () { return null; }, querySelectorAll: function () { return []; },
    documentElement: stubNode(), body: stubNode(), createElement: stubNode,
    createTextNode: stubNode, readyState: 'complete',
  };
  const docEl = doc.documentElement;
  function $(sel, ctx) { return (ctx || doc).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel)); }
  function el(node) { return typeof node === 'string' ? $(node) : node; }
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function prefersReducedMotion() { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }

  /* ---------- teardown registry ---------- */
  // Removing an element does not stop an interval, disconnect an observer, or unbind a
  // listener that was attached to window/document — so every behaviour that owns one
  // registers its undo here. Nyx.destroy(root) runs them and clears the _nyx* init guards,
  // leaving the subtree exactly as init() found it: the contract a component wrapper needs
  // on unmount, and the reason repeated mount/unmount cycles no longer accumulate timers.
  const TEARDOWN = '_nyxTeardown';
  function onTeardown(node, fn) { (node[TEARDOWN] || (node[TEARDOWN] = [])).push(fn); }
  // addEventListener that destroy() can undo. Behaviours wire their elements through this:
  // clearing the init guards while the old listeners stayed bound made the next init()
  // double them, so a toggle fired twice and cancelled itself out.
  function listen(node, type, fn, opts, owner) {
    node.addEventListener(type, fn, opts);
    onTeardown(owner || node, () => node.removeEventListener(type, fn, opts));
  }
  // e.target, or the root element when an event is dispatched on document itself (no closest()).
  function targetOf(e) { return e.target && e.target.closest ? e.target : docEl; }
  // Arabic-Indic and Persian digits as typed on Arabic and Persian keyboards, in Western form.
  function latinDigits(v) {
    return String(v).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6F0);
  }
  function destroy(root) {
    if (!hasDOM) return;
    const scope = root ? el(root) : doc;
    if (!scope) return;
    const nodes = $$('*', scope);
    if (scope.nodeType === 1) nodes.push(scope);                 // the root itself, when it is an element
    nodes.forEach(n => {
      if (n._nyxUnfloat) n._nyxUnfloat();                       // a menu destroyed while open still holds window listeners
      const fns = n[TEARDOWN];
      if (fns) { for (let i = 0; i < fns.length; i++) { try { fns[i](); } catch (e) {} } }
      Object.keys(n).forEach(k => { if (k.indexOf('_nyx') === 0) { try { delete n[k]; } catch (e) { n[k] = undefined; } } });
      _instances.delete(n);
    });
  }

  /* ---------- theme + direction ---------- */
  let _mqlDark = null, _mqlHandler = null;
  function resolveTheme(t) {                                    // 'auto' → the OS preference; 'dark'/'light' pass through
    if (t !== 'auto') return t;
    try { return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch (e) { return 'dark'; }
  }
  function watchAutoTheme(on) {                                 // keep 'auto' in sync when the OS scheme flips
    try {
      if (!_mqlDark) _mqlDark = matchMedia('(prefers-color-scheme: dark)');
      if (_mqlHandler) {                                        // drop any prior registration first
        if (_mqlDark.removeEventListener) _mqlDark.removeEventListener('change', _mqlHandler);
        else if (_mqlDark.removeListener) _mqlDark.removeListener(_mqlHandler);
        _mqlHandler = null;
      }
      if (on) {                                                 // addEventListener + addListener fallback (older Safari has no onchange setter)
        _mqlHandler = () => { if (read('nyx-theme') === 'auto') docEl.setAttribute('data-theme', _mqlDark.matches ? 'dark' : 'light'); };
        if (_mqlDark.addEventListener) _mqlDark.addEventListener('change', _mqlHandler);
        else if (_mqlDark.addListener) _mqlDark.addListener(_mqlHandler);
      }
    } catch (e) {}
  }
  function setTheme(t) { store('nyx-theme', t); docEl.setAttribute('data-theme', resolveTheme(t)); watchAutoTheme(t === 'auto'); }
  function toggleTheme() { setTheme(docEl.getAttribute('data-theme') === 'light' ? 'dark' : 'light'); }
  function setDir(d) { docEl.setAttribute('dir', d); store('nyx-dir', d); }
  function toggleDir() { setDir(docEl.getAttribute('dir') === 'rtl' ? 'ltr' : 'rtl'); }
  function setAccent(a) {
    if (a && a !== 'violet') docEl.setAttribute('data-accent', a);
    else docEl.removeAttribute('data-accent');
    store('nyx-accent', a || 'violet');
  }
  (function applySaved() {
    const t = read('nyx-theme'); if (t) { docEl.setAttribute('data-theme', resolveTheme(t)); if (t === 'auto') watchAutoTheme(true); }
    const d = read('nyx-dir'); if (d) docEl.setAttribute('dir', d);
    const a = read('nyx-accent'); if (a && a !== 'violet') docEl.setAttribute('data-accent', a);
  })();

  /* ---------- shared backdrop (auto-created) ---------- */
  let _backdrop = null;
  function backdrop() {
    if (!_backdrop || !_backdrop.isConnected) {                  // also rebuilt when a router swapped <body>
      _backdrop = doc.createElement('div');
      _backdrop.className = 'nyx-overlay';
      _backdrop.setAttribute('data-nyx-backdrop', '');
      _backdrop.addEventListener('click', closeAll);
      doc.body.appendChild(_backdrop);
    }
    return _backdrop;
  }
  let _pageOverflow = null;                                     // the page's own inline value while the lock is held
  function lockScroll(on) {
    const st = doc.body.style;
    if (on) { if (_pageOverflow === null) _pageOverflow = st.overflow || ''; st.overflow = 'hidden'; }
    else if (_pageOverflow !== null) { st.overflow = _pageOverflow; _pageOverflow = null; }
  }

  /* ---------- focus management (trap + restore) ---------- */
  let _lastFocus = null;
  const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  function focusables(c) { return $$(FOCUSABLE, c).filter(e => (e.offsetWidth > 0 || e.offsetHeight > 0 || e === doc.activeElement) && getComputedStyle(e).visibility !== 'hidden'); }
  const OPEN_OVERLAYS = '.nyx-modal.open, .nyx-drawer.open, .nyx-sheet.open, .nyx-command-palette.open';
  let _openSeq = 0;
  const _openedAt = new WeakMap(), _openers = new WeakMap();    // overlay → open order · element focused before it opened
  function currentOverlay() {                                   // the most recently opened one
    return $$(OPEN_OVERLAYS).reduce((top, n) => (!top || (_openedAt.get(n) || 0) >= (_openedAt.get(top) || 0)) ? n : top, null);
  }
  function trackOpen(n) {
    _openedAt.set(n, ++_openSeq); _openers.set(n, doc.activeElement);
    if (!_lastFocus) _lastFocus = doc.activeElement;
  }
  function focusSoon(n) { if (n && n.focus) setTimeout(() => { try { n.focus({ preventScroll: true }); } catch (e) {} }, 0); }
  function releaseFocus() { const l = _lastFocus; _lastFocus = null; focusSoon(l); }
  // After an overlay closed: hand the page back, or hand focus to the overlay underneath.
  function settleOverlays(closed) {
    const top = currentOverlay();
    if (top) { const back = closed && _openers.get(closed); if (back && top.contains(back)) focusSoon(back); return; }
    if (_backdrop) _backdrop.classList.remove('open');
    lockScroll(false); clearInert(); releaseFocus();
  }

  /* ---------- overlays: modal + drawer + sheet ---------- */
  let _uid = 0;                                                 // unique-id seed for aria wiring
  // Hide the background from AT + the tab order while a dialog is open. The test has to be
  // "does this body child CONTAIN a live overlay", not "is this body child an overlay":
  // `inert` inherits, so a modal authored inside a wrapper — <main>, or the root <div> every
  // SPA renders into — got its own ancestor inerted and became unfocusable while openModal
  // had already moved focus into it and locked scroll. That is a keyboard trap, and the
  // wrapper case is the normal one.
  // Layers that sit above every overlay and must keep working while one is open.
  const TOP_LAYER = '.nyx-toast-wrap, .nyx-snackbar-wrap, .nyx-lightbox, .nyx-context-menu, .nyx-tour-overlay';
  function applyInert(keep) {
    const live = $$(OPEN_OVERLAYS);
    if (keep && live.indexOf(keep) < 0) live.push(keep);         // the caller's overlay may not be .open yet
    $$('body > *').forEach(n => {
      if (n === _backdrop || n.matches(TOP_LAYER)) return;
      if (live.some(o => n === o || n.contains(o))) {            // an overlay, or an ancestor of one
        // opened over another overlay: the first one had marked it as background
        if (n.hasAttribute('data-nyx-inert')) { n.removeAttribute('inert'); n.removeAttribute('data-nyx-inert'); }
        return;
      }
      if (!n.hasAttribute('inert')) { n.setAttribute('inert', ''); n.setAttribute('data-nyx-inert', ''); }
    });
  }
  function clearInert() { $$('[data-nyx-inert]').forEach(n => { n.removeAttribute('inert'); n.removeAttribute('data-nyx-inert'); }); }
  function dialogSemantics(m) {                                 // role=dialog on the actual panel (modal-box for modals; the element itself for drawer/sheet)
    const dlg = m.classList.contains('nyx-modal') ? (m.querySelector('.nyx-modal-box') || m) : m;
    dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true');
    if (!dlg.getAttribute('aria-label') && !dlg.getAttribute('aria-labelledby')) {
      const h = dlg.querySelector('.nyx-modal-title, .nyx-drawer-title, .nyx-sheet-title, [data-nyx-dialog-title], h1, h2, h3');
      if (h) { if (!h.id) h.id = 'nyx-dlg-' + (++_uid); dlg.setAttribute('aria-labelledby', h.id); }
    }
  }
  /* fire a cancelable "before" event → false when a listener calls preventDefault(); plus a transition-end hook for "shown"/"hidden" */
  function emitBefore(node, name) { return node.dispatchEvent(new CustomEvent(name, { bubbles: true, cancelable: true })); }
  function afterTransition(node, cb) {
    let done = false, timer = 0;
    const fin = () => {
      if (done) return; done = true;
      node.removeEventListener('transitionend', onEnd);
      node.removeEventListener('animationend', onEnd);          // overlays/popovers/dropdowns animate via @keyframes → animationend
      if (timer) clearTimeout(timer);
      cb();
    };
    const onEnd = (e) => { if (e.target === node || e.target.parentNode === node) fin(); };  // node's own transition, or a direct child's @keyframes animation (.nyx-modal-box / .nyx-pop / .nyx-dropdown-menu)
    node.addEventListener('transitionend', onEnd);
    node.addEventListener('animationend', onEnd);
    timer = setTimeout(fin, 400);                               // fallback when no transition/animation fires (e.g. reduced motion)
  }
  function overlayType(n) { return n.classList.contains('nyx-drawer') ? 'drawer' : (n.classList.contains('nyx-sheet') ? 'sheet' : 'modal'); }
  function openModal(target) {
    const m = el(target); if (!m) return;
    if (m.classList.contains('open') && _openedAt.has(m)) return; // already open
    const type = overlayType(m);
    if (!emitBefore(m, 'nyx:' + type + '-before-show')) return; // cancelable — preventDefault() aborts the open
    trackOpen(m);
    backdrop().classList.add('open');
    m.classList.add('open');
    dialogSemantics(m); applyInert(m);
    lockScroll(true);
    const f = focusables(m); if (f.length) setTimeout(() => { f[0].focus(); }, 60);
    m.dispatchEvent(new CustomEvent('nyx:' + type + '-show', { bubbles: true }));
    afterTransition(m, () => m.dispatchEvent(new CustomEvent('nyx:' + type + '-shown', { bubbles: true })));
  }
  const openDrawer = openModal;

  function close(target) {
    const t = el(target); if (!t || !t.classList.contains('open')) return;
    if (t.classList.contains('nyx-command-palette')) { closeCommandPalette(); return; }
    const type = overlayType(t);
    if (!emitBefore(t, 'nyx:' + type + '-before-hide')) return; // cancelable — preventDefault() keeps it open
    t.classList.remove('open');
    t.dispatchEvent(new CustomEvent('nyx:' + type + '-hide', { bubbles: true }));
    afterTransition(t, () => t.dispatchEvent(new CustomEvent('nyx:' + type + '-hidden', { bubbles: true })));
    settleOverlays(t);
  }
  function closeAll() {
    $$('.nyx-modal.open, .nyx-drawer.open, .nyx-sheet.open').forEach(n => {
      const type = overlayType(n);
      if (!emitBefore(n, 'nyx:' + type + '-before-hide')) return; // cancelable per panel — a refusing panel stays open
      n.classList.remove('open');
      n.dispatchEvent(new CustomEvent('nyx:' + type + '-hide', { bubbles: true }));
      afterTransition(n, () => n.dispatchEvent(new CustomEvent('nyx:' + type + '-hidden', { bubbles: true })));
    });
    closeCommandPalette();
    settleOverlays();
  }

  // Hiding a menu that holds focus drops it on <body>; hand it to the trigger instead.
  function refocusTrigger(panel, trigger) {
    if (panel && trigger && panel.contains(doc.activeElement)) trigger.focus({ preventScroll: true });
  }

  /* ---------- popover ---------- */
  function togglePopover(node, forceState) {
    let p = el(node); if (!p) return;
    if (!p.classList.contains('nyx-popover')) p = p.closest('.nyx-popover');
    if (!p) return;
    const willOpen = forceState !== undefined ? forceState : !p.classList.contains('open');
    if (willOpen) {
      if (p.classList.contains('open')) return;                   // already open — nothing to do
      if (!emitBefore(p, 'nyx:popover-before-show')) return;      // cancelable
      // Recurse through togglePopover so a sibling closing gets the same treatment as any
      // other close: the cancelable -before-hide, the -hidden pair, and its trigger's
      // aria-expanded reset. Stripping the class here left the trigger reading "expanded"
      // forever and gave consumers no way to veto.
      $$('.nyx-popover.open').forEach(o => { if (o !== p) togglePopover(o, false); });
      p.classList.add('open');
      const fl = floatFor(p); if (fl) floatOpen(fl.anchor, fl.floating, fl.placement);
      p.dispatchEvent(new CustomEvent('nyx:popover-show', { bubbles: true }));
      afterTransition(p, () => p.dispatchEvent(new CustomEvent('nyx:popover-shown', { bubbles: true })));
    } else {
      if (p.classList.contains('open')) {
        if (!emitBefore(p, 'nyx:popover-before-hide')) return;    // cancelable
        refocusTrigger(p.querySelector('.nyx-pop'), p.querySelector('[data-nyx-toggle="popover"]'));
        p.classList.remove('open');
        const fl = floatFor(p); if (fl) floatClose(fl.floating);
        p.dispatchEvent(new CustomEvent('nyx:popover-hide', { bubbles: true }));
        afterTransition(p, () => p.dispatchEvent(new CustomEvent('nyx:popover-hidden', { bubbles: true })));
      }
    }
    const trg = p.querySelector('[data-nyx-toggle="popover"]');   // keep the trigger's state in sync on every path
    if (trg) trg.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  }

  /* ---------- instance API: getInstance / getOrCreateInstance ---------- */
  const _instances = new WeakMap();                            // element → { show, hide, toggle, dispose }
  function makeInstance(node, setOpen, isOpen) {                // unified open/close handle
    const api = {
      el: node,
      show() { setOpen(true); return api; },
      hide() { setOpen(false); return api; },
      toggle() { setOpen(!isOpen()); return api; },
      // Close first: disposing an open overlay used to drop the only handle to it while
      // leaving the backdrop up, the page scroll-locked and the background inert.
      dispose() { if (isOpen()) setOpen(false); destroy(node); _instances.delete(node); }
    };
    return api;
  }
  function matchesSel(node, sel) { return node.matches ? node.matches(sel) : false; }
  function instanceFor(node) {
    if (node.classList.contains('nyx-popover'))
      return makeInstance(node, s => togglePopover(node, s), () => node.classList.contains('open'));
    if (matchesSel(node, '[data-nyx-toggle="collapse"]'))
      return makeInstance(node, s => toggleCollapse(node, s), () => { const t = el(node.getAttribute('data-nyx-target')); return !!(t && t.classList.contains('open')); });
    if (node.classList.contains('nyx-dropdown') || matchesSel(node, '[data-nyx-toggle="dropdown"]')) {
      const dd = node.classList.contains('nyx-dropdown') ? node : node.closest('.nyx-dropdown');
      return makeInstance(dd || node, s => toggleDropdown(dd || node, s), () => !!dd && dd.classList.contains('open'));
    }
    if (matchesSel(node, '[data-nyx-tab]')) {                    // tabs are a radio group — only show() is meaningful
      const api = { el: node, show() { activateTab(node); return api; }, hide() { return api; }, toggle() { activateTab(node); return api; }, dispose() { _instances.delete(node); } };
      return api;
    }
    if (node.classList.contains('nyx-carousel')) {               // delegate to the carousel handle (not an overlay)
      const c = carousel(node); if (!c) return null;
      const api = { el: node, next() { c.next(); return api; }, prev() { c.prev(); return api; }, to(i) { c.to(i); return api; }, dispose() { c.dispose(); _instances.delete(node); } };
      return api;
    }
    if (node.classList.contains('nyx-modal') || node.classList.contains('nyx-drawer') || node.classList.contains('nyx-sheet'))
      return makeInstance(node, s => s ? openModal(node) : close(node), () => node.classList.contains('open')); // modal/drawer/sheet
    return null;                                                 // unrecognized element — no assumed overlay behavior
  }
  function canonicalEl(n) {                                      // the element instances are keyed on (dropdown trigger → its container)
    if (n && !n.classList.contains('nyx-dropdown') && matchesSel(n, '[data-nyx-toggle="dropdown"]')) {
      const dd = n.closest && n.closest('.nyx-dropdown'); if (dd) return dd;
    }
    return n;
  }
  function getInstance(target) { const n = canonicalEl(el(target)); return (n && _instances.get(n)) || null; }
  function getOrCreateInstance(target) {
    const n = canonicalEl(el(target)); if (!n) return null;
    if (!_instances.has(n)) { const api = instanceFor(n); if (!api) return null; _instances.set(n, api); }
    return _instances.get(n);
  }
  /* carousel imperative handle — { el, next, prev, to, dispose }. Slides honor the cancelable nyx:before-slide event. */
  function carousel(target) {
    const car = el(target); if (!car || !car.classList.contains('nyx-carousel')) return null;
    const api = {
      el: car,
      next() { carouselStep(car, 'next'); return api; },
      prev() { carouselStep(car, 'prev'); return api; },
      to(i) { const n = $$('.nyx-slide', car).length; if (n) carouselSet(car, Math.max(0, Math.min(i | 0, n - 1))); return api; },
      dispose() { if (car._nyxCarStop) car._nyxCarStop(); }   // stop autoplay if running
    };
    return api;
  }

  /* ---------- floating engine: anchor positioning with flip + shift (zero-dep, no Popper) ----------
     position(anchor, floating, { placement, offset, padding }) pins `floating` (position:fixed)
     next to `anchor`, flips to the opposite side on the main axis when it would overflow, and shifts
     along the cross axis to stay in view. placement = <side>[-<align>], side ∈ top|bottom|left|right,
     align ∈ start|center|end (start/end are logical — they honor dir=rtl). Returns {top,left,placement}. */
  function position(anchor, floating, opts) {
    opts = opts || {};
    const a = el(anchor), f = el(floating);
    if (!a || !f || !a.getBoundingClientRect) return null;
    const parts = (opts.placement || 'bottom').split('-');
    const side0 = parts[0], align = parts[1];
    const offset = opts.offset != null ? opts.offset : 8;
    const pad = opts.padding != null ? opts.padding : 8;
    const rtl = isRtl(a);
    f.style.position = 'fixed';
    // neutralize the resting stylesheet offsets (e.g. .nyx-pop's bottom/inset-inline/margin-inline) so
    // the fixed box isn't over-constrained — we drive it purely with top/left below.
    f.style.bottom = 'auto'; f.style.right = 'auto'; f.style.marginInline = '0';
    const ar = a.getBoundingClientRect();
    const fr = f.getBoundingClientRect();
    const vw = docEl.clientWidth || 0, vh = docEl.clientHeight || 0;
    const opp = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
    const room = { top: ar.top, bottom: vh - ar.bottom, left: ar.left, right: vw - ar.right };
    const vertical = side0 === 'top' || side0 === 'bottom';
    const need = (vertical ? fr.height : fr.width) + offset;
    let side = side0;
    if (room[side] < need && room[opp[side]] > room[side]) side = opp[side];    // flip to the side with more room
    let top, left;
    if (side === 'bottom') top = ar.bottom + offset;
    else if (side === 'top') top = ar.top - fr.height - offset;
    else if (side === 'right') left = ar.right + offset;
    else left = ar.left - fr.width - offset;                                     // left
    if (side === 'top' || side === 'bottom') {
      const al = rtl ? (align === 'start' ? 'end' : align === 'end' ? 'start' : align) : align;  // logical align in RTL
      left = al === 'start' ? ar.left : al === 'end' ? ar.right - fr.width : ar.left + (ar.width - fr.width) / 2;
      left = Math.max(pad, Math.min(left, vw - fr.width - pad));                 // shift into the viewport
    } else {
      top = align === 'start' ? ar.top : align === 'end' ? ar.bottom - fr.height : ar.top + (ar.height - fr.height) / 2;
      top = Math.max(pad, Math.min(top, vh - fr.height - pad));
    }
    top = Math.round(top); left = Math.round(left);
    f.style.top = top + 'px'; f.style.left = left + 'px';
    const finalPlacement = side + (align ? '-' + align : '');
    f.setAttribute('data-nyx-placement', finalPlacement);
    return { top: top, left: left, placement: finalPlacement };
  }
  /* opt-in floating for popover/dropdown via data-nyx-float="[placement]" — keeps position() live while open */
  function floatOpen(anchor, floating, placement) {
    if (!anchor || !floating) return;
    if (floating._nyxUnfloat) floating._nyxUnfloat();                 // never stack listeners
    let frame = 0;
    const place = () => { frame = 0; position(anchor, floating, { placement: placement }); };
    const reposition = () => { if (!frame) frame = requestAnimationFrame(place); };  // coalesce scroll/resize into one frame
    position(anchor, floating, { placement: placement });            // initial placement is synchronous (before paint)
    const listen = { capture: true, passive: true };                 // capture catches scroll from any ancestor
    window.addEventListener('scroll', reposition, listen);
    window.addEventListener('resize', reposition, listen);
    floating._nyxUnfloat = () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('scroll', reposition, listen);
      window.removeEventListener('resize', reposition, listen);
      floating.style.position = ''; floating.style.top = ''; floating.style.left = '';
      floating.style.bottom = ''; floating.style.right = ''; floating.style.marginInline = '';  // undo position()'s resets
      floating.removeAttribute('data-nyx-placement');
      floating._nyxUnfloat = null;
    };
  }
  function floatClose(floating) { if (floating && floating._nyxUnfloat) floating._nyxUnfloat(); }
  function floatFor(container) {                                      // (anchor, floating, placement) for a floated dropdown/popover
    if (!container || !container.hasAttribute || !container.hasAttribute('data-nyx-float')) return null;
    const isDrop = container.classList.contains('nyx-dropdown');
    const anchor = container.querySelector(isDrop ? '[data-nyx-toggle="dropdown"]' : '[data-nyx-toggle="popover"]');
    const floating = container.querySelector(isDrop ? '.nyx-dropdown-menu' : '.nyx-pop');
    if (!anchor || !floating) return null;
    return { anchor: anchor, floating: floating, placement: container.getAttribute('data-nyx-float') || (isDrop ? 'bottom-start' : 'bottom') };
  }

  /* ---------- dropdown ---------- */
  // Every close route — outside click, item click, Esc, and the sibling auto-close when
  // another dropdown opens — funnels through toggleDropdown, so the documented lifecycle
  // (cancelable nyx:dropdown-before-hide, then -hide / -hidden) fires on all of them and
  // aria-expanded stays in sync. Closing here used to strip the class directly, which made
  // the entire dropdown event contract unreachable in normal use.
  // No recursion: the willOpen === false branch of toggleDropdown never calls back in.
  function closeDropdowns(except) {
    $$('.nyx-dropdown.open').forEach(d => { if (d !== except) toggleDropdown(d, false); });
  }
  function toggleDropdown(node, force) {
    const dd = node && (node.classList.contains('nyx-dropdown') ? node : (node.closest ? node.closest('.nyx-dropdown') : null)); if (!dd) return;
    const isOpen = dd.classList.contains('open');
    const willOpen = force === undefined ? !isOpen : !!force;
    if (willOpen === isOpen) return;
    if (!emitBefore(dd, willOpen ? 'nyx:dropdown-before-show' : 'nyx:dropdown-before-hide')) return; // cancelable
    if (willOpen) closeDropdowns(dd);
    else refocusTrigger(dd.querySelector('.nyx-dropdown-menu'), dd.querySelector('[data-nyx-toggle="dropdown"]'));
    dd.classList.toggle('open', willOpen);
    const fl = floatFor(dd); if (fl) { if (willOpen) floatOpen(fl.anchor, fl.floating, fl.placement); else floatClose(fl.floating); }
    const tg = dd.querySelector('[data-nyx-toggle="dropdown"]'); if (tg) tg.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    dd.dispatchEvent(new CustomEvent(willOpen ? 'nyx:dropdown-show' : 'nyx:dropdown-hide', { bubbles: true }));
    afterTransition(dd, () => dd.dispatchEvent(new CustomEvent(willOpen ? 'nyx:dropdown-shown' : 'nyx:dropdown-hidden', { bubbles: true })));
    if (willOpen) { const fi = dd.querySelector('.nyx-dropdown-item'); if (fi) setTimeout(() => { fi.focus(); }, 20); }
  }

  /* ---------- command palette ---------- */
  function paletteEl() { return $('.nyx-command-palette'); }
  function openCommandPalette() {
    const cp = paletteEl(); if (!cp) return;
    if (!cp.classList.contains('open')) trackOpen(cp);
    cp.classList.add('open'); applyInert(cp); lockScroll(true);
    const inp = cp.querySelector('input');
    if (inp) { inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); setTimeout(() => { inp.focus(); }, 60); }
    cp.dispatchEvent(new CustomEvent('nyx:palette-show', { bubbles: true }));
  }
  function closeCommandPalette() {
    const cp = paletteEl(); if (cp && cp.classList.contains('open')) {
      cp.classList.remove('open');
      cp.dispatchEvent(new CustomEvent('nyx:palette-hide', { bubbles: true }));
      settleOverlays(cp);
    }
  }
  /* wire the command palette: live filtering + combobox keyboard nav + ARIA */
  function initPalette(root) {
    $$('.nyx-command-palette', root).filter(cp => !cp._nyxCp).forEach(cp => {
      cp._nyxCp = true;
      if (!cp.getAttribute('role')) { cp.setAttribute('role', 'dialog'); cp.setAttribute('aria-modal', 'true'); }
      if (!cp.getAttribute('aria-label') && !cp.getAttribute('aria-labelledby')) cp.setAttribute('aria-label', 'Command palette');
      const input = cp.querySelector('.nyx-cp-input input'), list = cp.querySelector('.nyx-cp-list');
      if (!input || !list) return;
      const items = $$('.nyx-cp-item', list);
      if (!list.id) list.id = 'nyx-cp-list-' + (++_uid);
      list.setAttribute('role', 'listbox');
      input.setAttribute('role', 'combobox'); input.setAttribute('aria-controls', list.id);
      input.setAttribute('aria-expanded', 'true'); input.setAttribute('aria-autocomplete', 'list');
      items.forEach(it => { it.setAttribute('role', 'option'); it.setAttribute('aria-selected', 'false'); if (!it.id) it.id = 'nyx-cp-opt-' + (++_uid); });
      function visible() { return items.filter(it => it.style.display !== 'none'); }
      function setActive(it) {
        items.forEach(o => { o.classList.remove('active'); o.setAttribute('aria-selected', 'false'); });
        if (it) { it.classList.add('active'); it.setAttribute('aria-selected', 'true'); input.setAttribute('aria-activedescendant', it.id); it.scrollIntoView({ block: 'nearest' }); }
        else input.removeAttribute('aria-activedescendant');
      }
      listen(input, 'input', () => {
        const q = input.value.trim().toLowerCase();
        items.forEach(it => { it.style.display = (!q || it.textContent.toLowerCase().includes(q)) ? '' : 'none'; });
        setActive(visible()[0] || null);
      });
      listen(input, 'keydown', e => {
        const vis = visible(); if (!vis.length) return;
        const cur = vis.indexOf(cp.querySelector('.nyx-cp-item.active'));
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive(vis[(cur + 1) % vis.length]); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(vis[(cur - 1 + vis.length) % vis.length]); }
        else if (e.key === 'Home') { e.preventDefault(); setActive(vis[0]); }
        else if (e.key === 'End') { e.preventDefault(); setActive(vis[vis.length - 1]); }
        else if (e.key === 'Enter') { const a = cp.querySelector('.nyx-cp-item.active'); if (a) { e.preventDefault(); a.click(); } }
      });
    });
  }

  /* ---------- toast ---------- */
  const ICONS = { info: 'ℹ️', success: '✅', warning: '⚠️', danger: '⛔' };
  function removeAfterExit(n) {                                  // the timeout covers pages whose CSS drops the exit animation
    let timer = 0;
    const gone = () => { clearTimeout(timer); n.remove(); };
    n.classList.add('nyx-out');
    n.addEventListener('animationend', gone); timer = setTimeout(gone, 600);
  }
  function toastWrap(pos) {                                     // one wrap per corner (data-pos)
    pos = pos || 'bottom-right';
    let w = $('.nyx-toast-wrap[data-pos="' + pos + '"]');
    if (!w) { w = doc.createElement('div'); w.className = 'nyx-toast-wrap'; w.setAttribute('data-pos', pos); w.setAttribute('aria-live', 'polite'); doc.body.appendChild(w); }
    return w;
  }
  /* toast(msg, 'success')  ·  toast(msg, { title, action:{label,onClick}, dismissible, persistent, position, icon, duration }) */
  function toast(message, typeOrOpts, ms) {
    const o = (typeOrOpts && typeof typeOrOpts === 'object') ? typeOrOpts : { type: typeOrOpts, duration: ms };
    const type = o.type || 'info';
    const dur = o.persistent ? 0 : (o.duration != null ? o.duration : 3200);
    const t = doc.createElement('div');
    t.className = 'nyx-toast nyx-toast-' + type;
    const urgent = type === 'danger' || type === 'warning';      // errors interrupt; the rest are polite
    t.setAttribute('role', urgent ? 'alert' : 'status');
    t.setAttribute('aria-live', urgent ? 'assertive' : 'polite');
    const icon = doc.createElement('span'); icon.className = 'nyx-toast-icon'; icon.setAttribute('aria-hidden', 'true'); icon.textContent = o.icon || ICONS[type] || '•';
    t.appendChild(icon);
    const body = doc.createElement('div'); body.className = 'nyx-toast-body';
    if (o.title) { const ti = doc.createElement('strong'); ti.className = 'nyx-toast-title'; ti.textContent = o.title; body.appendChild(ti); }
    const txt = doc.createElement('span'); txt.textContent = message; body.appendChild(txt);
    t.appendChild(body);
    let timer;
    function dismiss() { clearTimeout(timer); removeAfterExit(t); }
    if (o.action) {                                            // action button (e.g. Undo)
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'nyx-toast-action';
      b.textContent = o.action.label || o.action;
      b.addEventListener('click', () => { if (o.action.onClick) o.action.onClick(); dismiss(); });
      t.appendChild(b);
    }
    if (o.dismissible) {                                       // ✕ close button
      const x = doc.createElement('button'); x.type = 'button'; x.className = 'nyx-toast-close'; x.setAttribute('aria-label', 'Dismiss'); x.textContent = '✕';
      x.addEventListener('click', dismiss); t.appendChild(x);
    }
    toastWrap(o.position).appendChild(t);
    if (dur) timer = setTimeout(dismiss, dur);
    t.dismiss = dismiss;
    return t;
  }

  /* ---------- snackbar (bottom action toast) ---------- */
  function snackbarWrap() {
    let w = $('.nyx-snackbar-wrap');
    if (!w) { w = doc.createElement('div'); w.className = 'nyx-snackbar-wrap'; w.setAttribute('aria-live', 'polite'); doc.body.appendChild(w); }
    return w;
  }
  function snackbar(message, opts) {
    opts = opts || {};
    const s = doc.createElement('div'); s.className = 'nyx-snackbar'; s.setAttribute('role', 'status');
    const msg = doc.createElement('span'); msg.className = 'nyx-snackbar-msg'; msg.textContent = message; s.appendChild(msg);
    let timer;
    function dismiss() { clearTimeout(timer); removeAfterExit(s); }
    if (opts.action) {
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'nyx-snackbar-action'; b.textContent = opts.action;
      b.addEventListener('click', () => { if (opts.onAction) opts.onAction(); dismiss(); });
      s.appendChild(b);
    }
    snackbarWrap().appendChild(s);
    if (opts.duration !== 0) timer = setTimeout(dismiss, opts.duration || 4500);
    s.dismiss = dismiss;
    return s;
  }

  /* ---------- confirm dialog → Promise<boolean> ---------- */
  function htmlEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'); }
  function confirmDialog(message, opts) {
    opts = opts || {};
    return new Promise(resolve => {
      const modal = doc.createElement('div'); modal.className = 'nyx-modal open';
      const uid = ++_uid, titleId = 'nyx-confirm-title-' + uid, msgId = 'nyx-confirm-msg-' + uid;
      const prevFocus = doc.activeElement;                          // restored when the dialog closes
      modal.innerHTML = '<div class="nyx-modal-box nyx-confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="' + (opts.title ? titleId : msgId) + '"' + (opts.title ? ' aria-describedby="' + msgId + '"' : '') + '>' +
        (opts.title ? '<h3 class="nyx-h3" id="' + titleId + '" style="margin-bottom:8px">' + htmlEsc(opts.title) + '</h3>' : '') +
        '<p class="nyx-body nyx-muted" id="' + msgId + '">' + htmlEsc(message) + '</p>' +
        '<div class="nyx-confirm-actions">' +
        '<button class="nyx-btn nyx-btn-glass" data-act="cancel">' + htmlEsc(opts.cancelText || 'Cancel') + '</button>' +
        '<button class="nyx-btn nyx-btn-primary" data-act="ok"' + (opts.danger ? ' style="background:linear-gradient(120deg,var(--nyx-danger),color-mix(in srgb,var(--nyx-danger) 65%,#000))"' : '') + '>' + htmlEsc(opts.confirmText || 'Confirm') + '</button>' +
        '</div></div>';
      doc.body.appendChild(modal);
      _openedAt.set(modal, ++_openSeq);
      backdrop().classList.add('open'); applyInert(modal); lockScroll(true);
      let settled = false;
      function done(val) {
        if (settled) return; settled = true;
        modal.classList.remove('open');
        doc.removeEventListener('keydown', onKey, true);
        settleOverlays(modal);                                   // an overlay underneath keeps its backdrop and scroll lock
        setTimeout(() => { modal.remove(); }, 250);
        if (prevFocus && prevFocus.focus && doc.contains(prevFocus)) { try { prevFocus.focus(); } catch (e) {} }
        resolve(val);
      }
      // Capture phase, and only while on top: Escape must not also close the modal that asked.
      function onKey(e) {
        if (e.key !== 'Escape' || currentOverlay() !== modal) return;
        e.preventDefault(); e.stopPropagation(); done(false);
      }
      modal.addEventListener('nyx:modal-hide', () => done(false));  // Nyx.closeAll() / close(): settle, never hang
      modal.addEventListener('click', e => {
        if (e.target === modal) { done(false); return; }
        const a = e.target.closest('[data-act]'); if (a) done(a.getAttribute('data-act') === 'ok');
      });
      doc.addEventListener('keydown', onKey, true);
      const f = modal.querySelector('[data-act="ok"]'); if (f) setTimeout(() => { f.focus(); }, 60);
    });
  }

  /* ---------- tabs / pills ---------- */
  // Panels that belong to one tab group. Numbered keys repeat in nested groups and sibling
  // groups share a parent, so matching every [data-nyx-panel] in reach blanked theirs too.
  function groupPanels(group) {
    const scope = group.parentElement || doc;
    const keys = $$('[data-nyx-tab]', group).map(t => t.getAttribute('data-nyx-tab'));
    const mine = p => keys.indexOf(p.getAttribute('data-nyx-panel')) >= 0;
    return $$('[data-nyx-panel]', scope).filter(p => {
      const outer = p.parentElement && p.parentElement.closest('[data-nyx-panel]');
      return mine(p) && !(outer && outer !== scope && scope.contains(outer) && mine(outer));
    });
  }
  function activateTab(btn) {
    const group = btn.closest('[data-nyx-tabs]'); if (!group) return;
    const key = btn.getAttribute('data-nyx-tab');
    if (!emitBefore(btn, 'nyx:tab-before-show')) return;         // cancelable — preventDefault() blocks the switch
    let activePanel = null;
    $$('[data-nyx-tab]', group).forEach(b => {
      const on = b === btn;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.setAttribute('tabindex', on ? '0' : '-1');
    });
    groupPanels(group).forEach(p => {
      const show = p.getAttribute('data-nyx-panel') === key;
      p.classList.toggle('active', show);
      if (show) activePanel = p;
    });
    if (activePanel) {
      activePanel.dispatchEvent(new CustomEvent('nyx:tab-show', { bubbles: true, detail: { tab: btn, panel: activePanel } }));
    }
    if (group.hasAttribute('data-hash') && key) { try { history.replaceState(null, '', '#' + key); } catch (e) {} }
  }

  /* ---------- collapse / accordion ---------- */
  function toggleCollapse(trigger, force) {
    const t = el(trigger.getAttribute('data-nyx-target')); if (!t) return;
    const isOpen = t.classList.contains('open');
    const willOpen = force === undefined ? !isOpen : !!force;
    if (willOpen === isOpen) return;                             // force to current state → no-op (no spurious events)
    if (!emitBefore(t, willOpen ? 'nyx:collapse-before-show' : 'nyx:collapse-before-hide')) return; // cancelable
    const acc = trigger.closest('[data-nyx-accordion]');
    if (acc && willOpen && !acc.hasAttribute('data-multi')) {     // data-multi keeps siblings open
      $$('[data-nyx-toggle="collapse"].active', acc).forEach(h => {  // close each sibling with its trigger, atomically
        const c = el(h.getAttribute('data-nyx-target'));
        if (!c || c === t || !c.classList.contains('open')) return;
        if (c.contains(trigger) || h.closest('[data-nyx-accordion]') !== acc) return;   // our own panel, or a nested accordion's
        if (!emitBefore(c, 'nyx:collapse-before-hide')) return;   // a sibling may refuse to close (cancelable)
        c.classList.remove('open');
        h.classList.remove('active'); h.setAttribute('aria-expanded', 'false');
        c.dispatchEvent(new CustomEvent('nyx:collapse-hide', { bubbles: true }));
        afterTransition(c, () => c.dispatchEvent(new CustomEvent('nyx:collapse-hidden', { bubbles: true })));
      });
    }
    t.classList.toggle('open', willOpen);
    trigger.classList.toggle('active', willOpen);
    trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    t.dispatchEvent(new CustomEvent(willOpen ? 'nyx:collapse-show' : 'nyx:collapse-hide', { bubbles: true }));
    afterTransition(t, () => t.dispatchEvent(new CustomEvent(willOpen ? 'nyx:collapse-shown' : 'nyx:collapse-hidden', { bubbles: true })));
  }
  /* open the panel(s) named by data-open (index or comma-list) on load */
  function initAccordion(root) {
    $$('[data-nyx-accordion][data-open]', root).filter(a => !a._nyxAcc).forEach(acc => {
      acc._nyxAcc = true;
      const triggers = $$('[data-nyx-toggle="collapse"]', acc);
      acc.getAttribute('data-open').split(',').forEach(n => {
        const trig = triggers[parseInt(n, 10)]; if (!trig) return;
        const t = el(trig.getAttribute('data-nyx-target')); if (!t) return;
        t.classList.add('open'); trig.classList.add('active');
      });
    });
  }
  /* decorate disclosure (collapse/accordion) triggers + their regions with ARIA */
  function initDisclosure(root) {
    $$('[data-nyx-toggle="collapse"]', root).filter(t => !t._nyxDisc).forEach(t => {
      t._nyxDisc = true;
      const tg = el(t.getAttribute('data-nyx-target'));
      t.setAttribute('aria-expanded', t.classList.contains('active') ? 'true' : 'false');
      if (tg) {
        if (!tg.id) tg.id = 'nyx-col-' + (++_uid);
        t.setAttribute('aria-controls', tg.id);
        tg.setAttribute('role', 'region');
        if (!t.id) t.id = 'nyx-colt-' + (++_uid);
        if (!tg.getAttribute('aria-labelledby')) tg.setAttribute('aria-labelledby', t.id);
      }
    });
  }
  /* declare popup affordances on overlay triggers so AT announces them */
  function initTriggers(root) {
    $$('[data-nyx-toggle="popover"]', root).filter(t => !t._nyxTp).forEach(t => { t._nyxTp = true; t.setAttribute('aria-haspopup', 'dialog'); if (!t.hasAttribute('aria-expanded')) t.setAttribute('aria-expanded', 'false'); });
    $$('[data-nyx-toggle="dropdown"]', root).filter(t => !t._nyxTd).forEach(t => { t._nyxTd = true; t.setAttribute('aria-haspopup', 'menu'); if (!t.hasAttribute('aria-expanded')) t.setAttribute('aria-expanded', 'false'); });
    $$('.nyx-fab-btn', root).filter(t => !t._nyxTf).forEach(t => { t._nyxTf = true; t.setAttribute('aria-haspopup', 'menu'); if (!t.hasAttribute('aria-expanded')) t.setAttribute('aria-expanded', 'false'); });
  }

  /* ---------- carousel ---------- */
  function carouselStep(car, dir) {
    const slides = $$('.nyx-slide', car); if (!slides.length) return;
    let cur = slides.findIndex(s => s.classList.contains('active'));
    if (cur < 0) cur = 0;
    const next = dir === 'prev' ? (cur - 1 + slides.length) % slides.length : (cur + 1) % slides.length;
    carouselSet(car, next, slides);
  }
  function carouselSet(car, i, slides) {
    slides = slides || $$('.nyx-slide', car);
    if (!slides[i]) return;                                      // a bad data-nyx-slide-to must not blank the carousel
    const oldActive = slides.findIndex(s => s.classList.contains('active'));
    if (oldActive !== i && !car.dispatchEvent(new CustomEvent('nyx:before-slide', { bubbles: true, cancelable: true, detail: { index: i, from: oldActive } }))) return; // cancelable
    slides.forEach((s, n) => { s.classList.toggle('active', n === i); });
    $$('.nyx-carousel-dots button', car).forEach((d, n) => { d.classList.toggle('active', n === i); });
    if (oldActive !== i) {
      car.dispatchEvent(new CustomEvent('nyx:slide', { bubbles: true, detail: { index: i, from: oldActive } }));
    }
  }
  /* every .nyx-carousel gets arrow-key + swipe nav; autoplay is opt-in via data-autoplay */
  function initCarousel(root) {
    $$('.nyx-carousel', root).filter(c => !c._nyxCar).forEach(car => {
      car._nyxCar = true;
      const slides = $$('.nyx-slide', car);
      if (slides.length && !slides.some(s => s.classList.contains('active'))) slides[0].classList.add('active');
      car.setAttribute('role', 'region'); car.setAttribute('aria-roledescription', 'carousel');
      if (!car.hasAttribute('tabindex')) car.setAttribute('tabindex', '0');
      listen(car, 'keydown', e => {
        if (e.target.closest('input,textarea,select,[contenteditable]')) return;   // the caret needs its arrows
        const rtl = isRtl(car);                                     // arrows follow reading direction
        if (e.key === 'ArrowLeft') { carouselStep(car, rtl ? 'next' : 'prev'); e.preventDefault(); }
        else if (e.key === 'ArrowRight') { carouselStep(car, rtl ? 'prev' : 'next'); e.preventDefault(); }
      });
      let x0 = null;                                              // pointer swipe
      listen(car, 'pointerdown', e => { x0 = e.clientX; });
      listen(car, 'pointerup', e => {
        if (x0 == null) return; const dx = e.clientX - x0; x0 = null;
        if (Math.abs(dx) > 40) carouselStep(car, (dx < 0) !== isRtl(car) ? 'next' : 'prev');
      });
      listen(car, 'pointercancel', () => { x0 = null; });
      if (car.hasAttribute('data-autoplay')) {
        // autoplay (opt-in)
        const ms = parseInt(car.getAttribute('data-interval'), 10) || 5000;
        let timer = null, dead = false;
        const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
        // `dead` makes the stop stick: the hover/focus handlers below call play() on
        // mouseleave, which used to resurrect autoplay after dispose().
        const play = () => { if (dead || prefersReducedMotion()) return; stop(); timer = setInterval(() => { carouselStep(car, 'next'); }, ms); };
        car._nyxCarStop = () => { dead = true; stop(); };
        onTeardown(car, car._nyxCarStop);
        if (car.getAttribute('data-pause-hover') !== 'false') {
          listen(car, 'mouseenter', stop); listen(car, 'mouseleave', play);
          listen(car, 'focusin', stop); listen(car, 'focusout', play);
        }
        play();
      }
    });
  }

  /* ---------- stepper (number spinbutton) ---------- */
  function stepperUnit(inp) { const s = parseFloat(inp.getAttribute('step')); return isNaN(s) || s <= 0 ? 1 : s; }
  function stepperSet(inp, v, delta) {                           // clamp, write, sync aria, emit
    v = Math.max(numAttr(inp.getAttribute('min'), -Infinity), Math.min(numAttr(inp.getAttribute('max'), Infinity), v));
    // aria-valuenow holds the last committed value; inp.value alone can't tell, a typed one is already there
    if (String(v) === inp.value && !delta && inp.getAttribute('aria-valuenow') === String(v)) return;
    inp.value = v;
    inp.setAttribute('aria-valuenow', String(v));
    inp.dispatchEvent(new CustomEvent('nyx:stepper-change', { bubbles: true, detail: { value: v, delta: delta || 0 } }));
  }
  function decimals(n) { const t = String(n), i = t.indexOf('.'); return i < 0 ? 0 : t.length - i - 1; }
  function stepperBy(inp, dir) {
    if (inp.disabled || inp.readOnly) return;
    let v = parseFloat(inp.value); if (isNaN(v)) v = 0;
    const u = stepperUnit(inp), before = inp.value;
    stepperSet(inp, +(v + dir * u).toFixed(Math.max(decimals(v), decimals(u))), dir * u);   // 0.2 + 0.1 is 0.3 here
    if (inp.value === before) return;
    // Programmatic value changes fire no events — notify listeners (forms,
    // frameworks, validation) exactly as if the user had typed the value.
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function stepperAdjust(btn) {                                  // − / + button handler (event-delegated)
    const wrap = btn.closest('.nyx-stepper'), inp = wrap && wrap.querySelector('input'); if (!inp) return;
    stepperBy(inp, btn.getAttribute('data-nyx-step') === 'dec' ? -1 : 1);
  }
  function initStepper(root) {                                   // wire spinbutton semantics + keyboard once per stepper
    $$('.nyx-stepper', root).filter(s => !s._nyxStep).forEach(wrap => {
      wrap._nyxStep = true;
      const inp = wrap.querySelector('input'); if (!inp) return;
      inp.setAttribute('role', 'spinbutton');
      if (inp.hasAttribute('min')) inp.setAttribute('aria-valuemin', inp.getAttribute('min'));
      if (inp.hasAttribute('max')) inp.setAttribute('aria-valuemax', inp.getAttribute('max'));
      const v0 = parseFloat(inp.value); if (!isNaN(v0)) inp.setAttribute('aria-valuenow', String(v0));
      listen(inp, 'keydown', e => {
        if (e.key === 'ArrowUp') { e.preventDefault(); stepperBy(inp, 1); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); stepperBy(inp, -1); }
      });
      listen(inp, 'change', () => { const n = parseFloat(inp.value); if (!isNaN(n)) stepperSet(inp, n, 0); });  // clamp typed input
      $$('button', wrap).forEach(b => { if (!b.hasAttribute('type')) b.setAttribute('type', 'button'); if (!b.hasAttribute('aria-label')) b.setAttribute('aria-label', b.getAttribute('data-nyx-step') === 'dec' ? 'Decrease' : 'Increase'); });
    });
  }
  /* ---------- watermark ---------- */
  function initWatermark(root) {                                 // paint a tiled diagonal text layer from data-text
    $$('.nyx-watermark[data-text]', root).filter(w => !w._nyxWm).forEach(w => {
      w._nyxWm = true;
      const text = w.getAttribute('data-text') || '';
      const angle = w.getAttribute('data-angle') || '-28';
      let layer = w.querySelector(':scope > .nyx-watermark-layer');
      if (!layer) { layer = doc.createElement('div'); layer.className = 'nyx-watermark-layer'; w.insertBefore(layer, w.firstChild); }
      let color = 'currentColor'; try { color = getComputedStyle(w).color || color; } catch (e) {}
      const esc = s => s.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="150">'
        + '<text x="0" y="90" transform="rotate(' + esc(angle) + ' 120 75)" fill="' + esc(color) + '" '
        + 'font-family="sans-serif" font-size="22" font-weight="600">' + esc(text) + '</text></svg>';
      layer.style.backgroundImage = 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
    });
  }

  /* ---------- color picker (v1.2) ---------- */
  function normHex(v) {                                          // '#abc' | 'abc' | 'aabbcc' → '#aabbcc' | null
    if (v == null) return null;
    let s = String(v).trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(s)) s = s.replace(/./g, c => c + c);
    return /^[0-9a-fA-F]{6}$/.test(s) ? '#' + s.toLowerCase() : null;
  }
  function colorSet(wrap, hex, from) {                           // sync swatch + hex field + preset dots, emit
    const sw = wrap.querySelector('.nyx-color-swatch'), tx = wrap.querySelector('.nyx-color-hex');
    if (sw && from !== 'swatch') sw.value = hex;
    if (tx && from !== 'hex') tx.value = hex.toUpperCase();      // don't clobber the field mid-type
    if (tx) tx.classList.remove('is-invalid');
    $$('.nyx-color-dot', wrap).forEach(d => d.classList.toggle('selected', (d.getAttribute('data-color') || '').toLowerCase() === hex));
    wrap._nyxColor = hex;
    wrap.dispatchEvent(new CustomEvent('nyx:color-change', { bubbles: true, detail: { value: hex } }));
  }
  function initColorPicker(root) {
    $$('.nyx-colorpicker', root).filter(w => !w._nyxCp).forEach(wrap => {
      wrap._nyxCp = true;
      const sw = wrap.querySelector('.nyx-color-swatch'), tx = wrap.querySelector('.nyx-color-hex');
      const presets = wrap.getAttribute('data-swatches');       // "#hex,#hex,…" → clickable dots
      if (presets && !wrap.querySelector('.nyx-color-swatches')) {
        const box = doc.createElement('div'); box.className = 'nyx-color-swatches';
        presets.split(',').map(normHex).filter(Boolean).forEach(hex => {
          const b = doc.createElement('button');
          b.type = 'button'; b.className = 'nyx-color-dot';
          b.setAttribute('data-color', hex); b.style.setProperty('--nyx-dot', hex);
          b.setAttribute('aria-label', hex); box.appendChild(b);
        });
        wrap.appendChild(box);
      }
      colorSet(wrap, normHex(sw && sw.value) || normHex(tx && tx.value) || '#6c63ff');
      if (sw) listen(sw, 'input', () => { const h = normHex(sw.value); if (h) colorSet(wrap, h, 'swatch'); });
      if (tx) listen(tx, 'input', () => { const h = normHex(tx.value); if (h) colorSet(wrap, h, 'hex'); else tx.classList.add('is-invalid'); });
      listen(wrap, 'click', e => { const d = e.target.closest('.nyx-color-dot'); if (d) { const h = normHex(d.getAttribute('data-color')); if (h) colorSet(wrap, h); } });
    });
  }

  /* ---------- resizable split panes (v1.2) ---------- */
  function splitApply(split, pane, px) {                         // clamp px to [min, total-min] and write flex-basis; return %
    const vert = split.classList.contains('nyx-split-v');
    const rect = split.getBoundingClientRect();
    const total = vert ? rect.height : rect.width;
    const min = parseFloat(getComputedStyle(split).getPropertyValue('--nyx-split-min')) || 80;
    px = Math.max(min, Math.min(total - min, px));
    pane.style.flex = '0 0 ' + px + 'px';
    return total > 0 ? Math.round(px / total * 100) : 50;
  }
  function initSplit(root) {
    $$('.nyx-split', root).filter(s => !s._nyxSplit).forEach(split => {
      split._nyxSplit = true;
      const vert = split.classList.contains('nyx-split-v');
      $$(':scope > .nyx-split-bar', split).forEach(bar => {
        const prev = bar.previousElementSibling;                 // the bar resizes the pane before it
        if (!prev || !prev.classList.contains('nyx-split-pane')) return;
        bar.setAttribute('role', 'separator');
        bar.setAttribute('tabindex', '0');
        bar.setAttribute('aria-orientation', vert ? 'horizontal' : 'vertical');
        bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100');
        if (!bar.getAttribute('aria-label')) bar.setAttribute('aria-label', 'Resize panels');
        const emit = pct => { bar.setAttribute('aria-valuenow', String(pct)); split.dispatchEvent(new CustomEvent('nyx:split-resize', { bubbles: true, detail: { pane: prev, percent: pct } })); };
        const size = () => (vert ? prev.getBoundingClientRect().height : prev.getBoundingClientRect().width);
        let start = 0, base = 0;
        const onMove = e => {
          let delta = (vert ? e.clientY : e.clientX) - start;
          if (!vert && isRtl(split)) delta = -delta;      // first pane sits on the right in RTL
          emit(splitApply(split, prev, base + delta));
        };
        const onUp = () => { split.classList.remove('nyx-dragging'); doc.removeEventListener('pointermove', onMove); doc.removeEventListener('pointerup', onUp); doc.removeEventListener('pointercancel', onUp); };
        onTeardown(bar, onUp);
        listen(bar, 'pointerdown', e => {
          e.preventDefault();
          start = vert ? e.clientY : e.clientX; base = size();
          split.classList.add('nyx-dragging');
          doc.addEventListener('pointermove', onMove); doc.addEventListener('pointerup', onUp); doc.addEventListener('pointercancel', onUp);
        });
        listen(bar, 'keydown', e => {
          const rtl = !vert && isRtl(split);
          const dec = vert ? 'ArrowUp' : (rtl ? 'ArrowRight' : 'ArrowLeft');
          const inc = vert ? 'ArrowDown' : (rtl ? 'ArrowLeft' : 'ArrowRight');
          if (e.key !== dec && e.key !== inc) return;
          e.preventDefault();
          emit(splitApply(split, prev, size() + (e.key === inc ? 1 : -1) * (e.shiftKey ? 48 : 16)));
        });
        const t = vert ? split.getBoundingClientRect().height : split.getBoundingClientRect().width;
        bar.setAttribute('aria-valuenow', String(t > 0 ? Math.round(size() / t * 100) : 50));  // seed even when unmeasured (hidden container)
      });
    });
  }

  /* ---------- affix (sticky with a pinned-state hook) (v1.2) ---------- */
  function initAffix(root) {
    $$('.nyx-affix, [data-nyx-affix]', root).filter(a => !a._nyxAffix).forEach(node => {
      node._nyxAffix = true;
      node.classList.add('nyx-affix');
      const topAttr = node.getAttribute('data-affix-top');
      if (topAttr != null && topAttr !== '') node.style.setProperty('--nyx-affix-top', parseFloat(topAttr) + 'px');
      if (!('IntersectionObserver' in window) || !node.parentNode) return;
      const sentinel = doc.createElement('div');                 // a 1px marker just above; when it leaves the top, we're pinned
      sentinel.setAttribute('aria-hidden', 'true');
      sentinel.style.cssText = 'height:0;margin:0;padding:0;border:0;visibility:hidden;pointer-events:none';
      node.parentNode.insertBefore(sentinel, node);
      const stick = Math.max(0, Math.round(parseFloat(getComputedStyle(node).top) || 0));   // it sticks here, not at 0
      const io = new IntersectionObserver(entries => {
        const en = entries[entries.length - 1];
        node.classList.toggle('is-pinned', en.intersectionRatio < 1 && en.boundingClientRect.top < stick);
      }, { threshold: [1], rootMargin: -stick + 'px 0px 0px 0px' });
      io.observe(sentinel);
      // The sentinel is injected as a sibling, so removing the affix element alone would
      // orphan it in the DOM with a live observer still pointed at it.
      onTeardown(node, () => { io.disconnect(); if (sentinel.parentNode) sentinel.parentNode.removeChild(sentinel); });
    });
  }

  /* ---------- product tour / coachmarks (v1.2) ---------- */
  let _tour = null;
  function tourEnd(reason) {
    const t = _tour; if (!t) return;
    _tour = null;
    window.removeEventListener('resize', t.reflow);
    window.removeEventListener('scroll', t.reflow, true);
    doc.removeEventListener('keydown', t.onKey, true);
    if (t.overlay) t.overlay.remove();
    if (t.back && t.back.focus && doc.contains(t.back)) t.back.focus({ preventScroll: true });
    docEl.dispatchEvent(new CustomEvent('nyx:tour-end', { bubbles: true, detail: { reason: reason || 'done', index: t.i } }));
  }
  function tourRender(scroll) {
    const t = _tour; if (!t) return;
    const step = t.steps[t.i], target = el(step.target), spot = t.spot, pop = t.pop;
    if (target && target.getBoundingClientRect) {
      if (scroll) target.scrollIntoView({ block: 'center', inline: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      const r = target.getBoundingClientRect(), pad = 6;
      spot.style.display = 'block';
      spot.style.top = (r.top - pad) + 'px'; spot.style.left = (r.left - pad) + 'px';
      spot.style.width = (r.width + pad * 2) + 'px'; spot.style.height = (r.height + pad * 2) + 'px';
      pop.style.transform = '';                                  // clear the centered fallback transform
      position(target, pop, { placement: step.placement || 'bottom', offset: 14, padding: 12 });
    } else {                                                     // no target → center the coachmark
      spot.style.display = 'none';
      pop.style.position = 'fixed'; pop.style.top = '50%'; pop.style.left = '50%'; pop.style.transform = 'translate(-50%,-50%)';
    }
    pop.querySelector('.nyx-tour-pop-title').textContent = step.title || '';
    pop.querySelector('.nyx-tour-pop-text').textContent = step.text || '';
    pop.querySelector('.nyx-tour-step').textContent = (t.i + 1) + ' / ' + t.steps.length;
    pop.querySelector('[data-nyx-tour-back]').style.visibility = t.i > 0 ? 'visible' : 'hidden';
    pop.querySelector('[data-nyx-tour-next]').textContent = t.i === t.steps.length - 1 ? t.opts.doneText : t.opts.nextText;
    if (!scroll) return;                                         // a reflow, not a step change
    docEl.dispatchEvent(new CustomEvent('nyx:tour-step', { bubbles: true, detail: { index: t.i, step: step } }));
  }
  function tourGo(n) {
    const t = _tour; if (!t) return;
    if (n < 0) return;
    if (n >= t.steps.length) { tourEnd('done'); return; }
    t.i = n; tourRender(true);
    const next = t.pop.querySelector('[data-nyx-tour-next]'); if (!t.pop.contains(doc.activeElement) || t.i === 0) next.focus({ preventScroll: true });
  }
  function tourStart(steps, opts) {
    steps = (steps || []).filter(Boolean);
    if (!steps.length) return null;
    if (_tour) tourEnd('interrupted');
    opts = opts || {};
    opts.nextText = opts.nextText || 'Next'; opts.doneText = opts.doneText || 'Done'; opts.backText = opts.backText || 'Back';
    const overlay = doc.createElement('div'); overlay.className = 'nyx-tour-overlay';
    const spot = doc.createElement('div'); spot.className = 'nyx-tour-spot';
    const pop = doc.createElement('div'); pop.className = 'nyx-tour-pop';
    pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-live', 'polite'); pop.setAttribute('aria-label', opts.label || 'Product tour');
    pop.innerHTML =
      '<button type="button" class="nyx-btn nyx-btn-icon nyx-btn-ghost nyx-btn-sm" data-nyx-tour-skip aria-label="' + htmlEsc(opts.skipText || 'End tour') + '" style="position:absolute;top:6px;inset-inline-end:6px">✕</button>' +
      '<div class="nyx-tour-pop-title"></div><div class="nyx-tour-pop-text"></div>' +
      '<div class="nyx-tour-pop-foot"><span class="nyx-tour-step"></span><div class="nyx-tour-actions">' +
      '<button type="button" class="nyx-btn nyx-btn-ghost nyx-btn-sm" data-nyx-tour-back>' + htmlEsc(opts.backText) + '</button>' +
      '<button type="button" class="nyx-btn nyx-btn-primary nyx-btn-sm" data-nyx-tour-next></button>' +
      '</div></div>';
    overlay.appendChild(spot); overlay.appendChild(pop);
    doc.body.appendChild(overlay);
    const onKey = e => {                                        // arrows navigate; buttons/Enter handle themselves (no double-advance)
      if (e.key === 'Escape') { e.preventDefault(); tourEnd('skipped'); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); tourGo(_tour.i + ((e.key === 'ArrowRight') !== isRtl(pop) ? 1 : -1)); }
    };
    const reflow = () => tourRender(false);                      // keep spot/pop aligned on scroll/resize (no re-scroll → no loop)
    _tour = { steps: steps, opts: opts, i: 0, overlay: overlay, spot: spot, pop: pop, onKey: onKey, reflow: reflow, back: doc.activeElement };
    pop.addEventListener('click', e => {
      if (e.target.closest('[data-nyx-tour-next]')) tourGo(_tour.i + 1);
      else if (e.target.closest('[data-nyx-tour-back]')) tourGo(_tour.i - 1);
      else if (e.target.closest('[data-nyx-tour-skip]')) tourEnd('skipped');
    });
    window.addEventListener('resize', reflow);
    window.addEventListener('scroll', reflow, true);
    doc.addEventListener('keydown', onKey, true);
    docEl.dispatchEvent(new CustomEvent('nyx:tour-start', { bubbles: true, detail: { steps: steps.length } }));
    tourRender(true);
    pop.querySelector('[data-nyx-tour-next]').focus({ preventScroll: true });
    return { next: () => tourGo(_tour ? _tour.i + 1 : 0), prev: () => tourGo(_tour ? _tour.i - 1 : 0), stop: () => tourEnd('stopped') };
  }
  function collectTourSteps(scope) {                              // gather [data-nyx-tour-step] elements, ordered by their numeric value then DOM
    return $$('[data-nyx-tour-step]', scope || doc)
      .map((node, idx) => ({ node: node, idx: idx, order: parseFloat(node.getAttribute('data-nyx-tour-step')) }))
      .sort((a, b) => (isNaN(a.order) || isNaN(b.order)) ? a.idx - b.idx : a.order - b.order)
      .map(x => ({ target: x.node, title: x.node.getAttribute('data-title') || '', text: x.node.getAttribute('data-text') || '', placement: x.node.getAttribute('data-placement') || 'bottom' }));
  }

  /* ---------- scrollspy ---------- */
  function initSpy(nav) {
    if (nav._nyxSpy) return; nav._nyxSpy = true;
    const links = $$('a[href^="#"]', nav), map = {}, targets = [];
    links.forEach(a => {
      const id = a.getAttribute('href').slice(1), sec = id && doc.getElementById(id);
      if (sec) { map[id] = a; targets.push(sec); }
    });
    if (!('IntersectionObserver' in window) || !targets.length) return;
    const obs = new IntersectionObserver(entries => {
      entries.forEach(en => {
        if (en.isIntersecting) {
          links.forEach(l => { l.classList.remove('active'); });
          if (map[en.target.id]) map[en.target.id].classList.add('active');
        }
      });
    }, { rootMargin: '-40% 0px -55% 0px', threshold: 0 });
    targets.forEach(s => { obs.observe(s); });
    onTeardown(nav, () => obs.disconnect());                     // targets live outside the nav
  }

  /* ---------- sortable tables ---------- */
  // Numeric only when the cell holds one number (currency, %, a unit). parseFloat alone read
  // every 2026 date as 2026 and called them equal; those now fall through to natural order.
  function sortNumber(text) {
    const t = text.replace(/−/g, '-').replace(/[$€£¥%,٬\s]/g, '');
    return /^[+-]?(\d+\.?\d*|\.\d+)\D*$/.test(t) ? parseFloat(t) : NaN;
  }
  function initSortable(table) {
    if (table._nyxSort) return; table._nyxSort = true;
    const tbody = table.tBodies[0]; if (!tbody) return;
    const ths = $$('thead th', table);
    ths.forEach((th, col) => {
      let asc = true;
      th.setAttribute('tabindex', '0'); th.setAttribute('role', 'columnheader'); th.setAttribute('aria-sort', 'none');
      function doSort() {
        const rows = Array.prototype.slice.call(tbody.rows);
        const text = r => { const c = r.cells[col]; return c ? latinDigits(c.innerText != null ? c.innerText : c.textContent).trim() : ''; };
        rows.sort((a, b) => {
          const x = text(a), y = text(b), nx = sortNumber(x), ny = sortNumber(y);
          const cmp = (!isNaN(nx) && !isNaN(ny)) ? nx - ny : x.localeCompare(y, undefined, { numeric: true });
          return asc ? cmp : -cmp;
        });
        rows.forEach(r => { tbody.appendChild(r); });
        ths.forEach(o => { if (o !== th) o.setAttribute('aria-sort', 'none'); });
        th.setAttribute('aria-sort', asc ? 'ascending' : 'descending');
        asc = !asc;
      }
      listen(th, 'click', doSort);
      listen(th, 'keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); doSort(); } });
    });
  }

  /* ---------- delegated clicks ---------- */
  /* ---------- copy-to-clipboard (data-nyx-copy) ---------- */
  function fallbackCopy(text) {
    const back = doc.activeElement, ta = doc.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; ta.style.pointerEvents = 'none';
    doc.body.appendChild(ta); ta.focus(); ta.select();
    try { doc.execCommand('copy'); } catch (e) {}
    doc.body.removeChild(ta);
    if (back && back.focus) back.focus({ preventScroll: true });
  }
  function copyCode(btn) {
    const sel = btn.getAttribute('data-nyx-copy');
    const src = sel ? el(sel) : btn.closest('.nyx-code-block');
    if (!src) return;
    const codeEl = src.matches && src.matches('code') ? src : (src.querySelector('code') || src);
    const text = (/^(INPUT|TEXTAREA|SELECT)$/.test(codeEl.tagName) ? codeEl.value : codeEl.innerText || codeEl.textContent || '').replace(/\n+$/, '');
    function done() {
      btn.classList.add('copied');
      const isRtl = doc.documentElement.getAttribute('dir') === 'rtl';
      toast(isRtl ? 'تم النسخ ✓' : 'Copied ✓', 'success');
      // Remember the ORIGINAL label once — a second click inside the 1.5s window
      // would otherwise capture "✓ Copied" and restore that forever.
      if (btn._nyxCopyHtml == null) btn._nyxCopyHtml = btn.innerHTML;
      const origHtml = btn._nyxCopyHtml;
      const cleanText = btn.textContent.trim();
      if (cleanText && cleanText !== '⧉' && cleanText !== '✓') {
        btn.innerHTML = isRtl ? '✓ تم النسخ' : '✓ Copied';
      } else {
        btn.innerHTML = '✓';
      }
      clearTimeout(btn._nyxCopyTimer);
      btn._nyxCopyTimer = setTimeout(() => {
        btn.classList.remove('copied');
        btn.innerHTML = origHtml;
        btn._nyxCopyHtml = null;
      }, 1500);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }

  /* ---------- transient widgets: outside click + Escape ---------- */
  const OPEN_WIDGETS = '.nyx-combobox.open, .nyx-multiselect.open, .nyx-datepicker.open, .nyx-fab.open, .nyx-context-menu.open';
  function closeWidget(w) {                                     // keeps the control's announced state in step with the class
    w.classList.remove('open');
    const ctl = w.querySelector('.nyx-fab-btn, [role="combobox"]');
    if (ctl) { ctl.setAttribute('aria-expanded', 'false'); ctl.removeAttribute('aria-activedescendant'); }
  }
  function closeTransient(except) {                             // everything open that does not contain `except`
    const outside = n => !except || !n.contains(except);
    $$('.nyx-popover.open').filter(outside).forEach(o => { togglePopover(o, false); });
    $$('.nyx-dropdown.open').filter(outside).forEach(o => { toggleDropdown(o, false); });
    $$(OPEN_WIDGETS).filter(outside).forEach(closeWidget);
  }

  let _pressedOn = null;                                        // where the button went down, for the backdrop test below
  doc.addEventListener('mousedown', e => { _pressedOn = e.target; }, true);
  doc.addEventListener('click', e => {
    const t = targetOf(e), pressed = _pressedOn; _pressedOn = null;
    if (e.target && e.target.ownerDocument && !e.target.ownerDocument.contains(e.target)) {
      return;
    }

    // First, whatever this click goes on to do: most branches below return early, which used to
    // leave a menu hanging open behind the modal its own item had just opened.
    closeTransient(t);
    // .nyx-modal and the palette fill the viewport above the backdrop, so a click "outside" the
    // box lands on them. A text selection dragged out of the box ends here too: that is no dismissal.
    if (t.matches('.nyx-modal.open, .nyx-command-palette.open')) { if (!pressed || pressed === t) close(t); return; }
    const menuItem = t.closest('.nyx-dropdown-item');
    if (menuItem && menuItem.getAttribute('data-nyx-toggle') !== 'dropdown') {
      closeDropdowns();
      const ctx = menuItem.closest('.nyx-context-menu'); if (ctx) closeWidget(ctx);
    }

    const copyBtn = t.closest('[data-nyx-copy]');
    if (copyBtn) { e.preventDefault(); copyCode(copyBtn); return; }

    const toggle = t.closest('[data-nyx-toggle]');
    if (toggle) {
      if (toggle.closest('.nyx-command-palette')) closeCommandPalette();
      const kind = toggle.getAttribute('data-nyx-toggle');
      const target = toggle.getAttribute('data-nyx-target');
      if (kind === 'modal') { e.preventDefault(); openModal(target); return; }
      if (kind === 'drawer') { e.preventDefault(); openDrawer(target); return; }
      if (kind === 'sheet') { e.preventDefault(); openModal(target); return; }
      if (kind === 'popover') { e.preventDefault(); togglePopover(toggle); return; }
      if (kind === 'command') { e.preventDefault(); openCommandPalette(); return; }
      if (kind === 'collapse') { e.preventDefault(); toggleCollapse(toggle); return; }
      if (kind === 'dropdown') { e.preventDefault(); toggleDropdown(toggle); return; }
    }
    // "closes its overlay" — a dismiss button inside a stacked drawer or modal must not tear
    // down the ones underneath it. Falls back to closeAll() only when it sits outside one.
    const dis = t.closest('[data-nyx-dismiss]');
    if (dis) {
      e.preventDefault();
      const own = dis.closest('.nyx-modal, .nyx-drawer, .nyx-sheet');
      if (own) close(own); else closeAll();
      return;
    }

    const step = t.closest('[data-nyx-step]');
    if (step) { stepperAdjust(step); return; }

    const tourBtn = t.closest('[data-nyx-tour]');
    if (tourBtn) {
      e.preventDefault();
      const sel = tourBtn.getAttribute('data-nyx-tour');
      const scope = sel ? (el(sel) || doc) : doc;
      const steps = collectTourSteps(scope);
      if (steps.length) tourStart(steps, {});
      return;
    }
    const tagX = t.closest('.nyx-tag-input .nyx-chip-x');
    if (tagX) {
      const ch = tagX.closest('.nyx-chip'), ti = tagX.closest('.nyx-tag-input');
      if (ch) ch.remove();
      if (ti) ti.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    const tab = t.closest('[data-nyx-tab]');
    if (tab) { e.preventDefault(); activateTab(tab); return; }

    const slide = t.closest('[data-nyx-slide]');
    if (slide) { const car = slide.closest('.nyx-carousel'); if (car) carouselStep(car, slide.getAttribute('data-nyx-slide')); return; }
    const dot = t.closest('[data-nyx-slide-to]');
    if (dot) { const c2 = dot.closest('.nyx-carousel'); if (c2) carouselSet(c2, +dot.getAttribute('data-nyx-slide-to')); return; }

    const cpItem = t.closest('.nyx-command-palette [data-nyx-target]');
    if (cpItem) { closeAll(); const sec = el(cpItem.getAttribute('data-nyx-target')); if (sec) sec.scrollIntoView(); return; }

    const hnode = t.closest('.nyx-hierarchy-node.has-kids');
    if (hnode) { const hli = hnode.closest('li'); if (hli) hli.classList.toggle('nyx-collapsed'); return; }
    const hitem = t.closest('.nyx-hierarchy-cols .nyx-hitem');
    if (hitem) { hcolSelect(hitem); return; }

    const fab = t.closest('.nyx-fab-btn');
    if (fab) { const f = fab.closest('.nyx-fab'); if (f) { fab.setAttribute('aria-expanded', f.classList.toggle('open') ? 'true' : 'false'); } return; }
    if (t.closest('.nyx-to-top')) { window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); }
  });

  /* ---------- keyboard: ⌘K palette, Tab trap, arrows, Esc ---------- */
  doc.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
      if (paletteEl()) { e.preventDefault(); openCommandPalette(); }
    }
    /* focus trap inside an open overlay */
    if (e.key === 'Tab') {
      const ov = currentOverlay();
      if (ov) {
        const f = focusables(ov), act = doc.activeElement;
        const first = f[0], last = f[f.length - 1];
        if (!first) e.preventDefault();                          // nothing to land on: stay in the dialog
        else if (e.shiftKey && act === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && act === last) { e.preventDefault(); first.focus(); }
        else if (!act || act === doc.body) { e.preventDefault(); first.focus(); }   // focus was lost: bring it back in
      }
    }
    /* roving arrows for tabs / nav-pills */
    const tabEl = targetOf(e).closest('[data-nyx-tab]');
    if (tabEl && /^(Arrow(Right|Left|Up|Down)|Home|End)$/.test(e.key)) {
      const grp = tabEl.closest('[data-nyx-tabs]'); if (grp) {
        e.preventDefault();
        const tabs = $$('[data-nyx-tab]', grp), i = tabs.indexOf(tabEl), n = tabs.length;
        const to = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (e.key === 'ArrowDown' || e.key === (isRtl(grp) ? 'ArrowLeft' : 'ArrowRight')) ? (i + 1) % n : (i - 1 + n) % n;
        tabs[to].focus(); activateTab(tabs[to]);
      }
    }
    /* arrow nav inside an open dropdown / context menu */
    const menu = $('.nyx-dropdown.open') || $('.nyx-context-menu.open');
    if (menu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const items = $$('.nyx-dropdown-item', menu); if (items.length) {
        e.preventDefault();
        const ci = items.indexOf(doc.activeElement);
        const ni = e.key === 'ArrowDown' ? (ci + 1) % items.length : (ci - 1 + items.length) % items.length;
        items[ni < 0 ? 0 : ni].focus();
      }
    }
    // One layer per press: a menu inside a dialog closes first, the dialog on the next Escape.
    if (e.key === 'Escape' && !e.defaultPrevented) {
      if ($('.nyx-popover.open, .nyx-dropdown.open, ' + OPEN_WIDGETS)) closeTransient();
      else if (!$('.nyx-lightbox.open')) closeAll();             // the lightbox closes itself
    }
  });

  /* ---------- OTP auto-advance + tag-input add ---------- */
  function otpFill(otp, from, digits) {                         // one digit per box; each fires input, which advances focus
    const ins = $$('input', otp), at = ins.indexOf(from);
    for (let k = 0; k < digits.length && ins[at + k]; k++) {
      ins[at + k].value = digits[k];
      ins[at + k].dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  doc.addEventListener('paste', e => {                          // maxlength="1" would keep only the first digit of the code
    const t = targetOf(e), otp = t.closest('.nyx-otp');
    if (!otp || t.tagName !== 'INPUT' || !e.clipboardData) return;
    const digits = latinDigits(e.clipboardData.getData('text')).replace(/\D/g, '');
    if (digits) { e.preventDefault(); otpFill(otp, t, digits); }
  });
  doc.addEventListener('input', e => {
    const t = targetOf(e), otp = t.closest('.nyx-otp');
    if (otp && t.tagName === 'INPUT') {
      const digits = latinDigits(t.value).replace(/\D/g, '');
      if (digits.length > 1) { otpFill(otp, t, digits); return; }   // autofill, or typing into a filled box
      if (t.value !== digits) t.value = digits;
      if (digits) { const ins = $$('input', otp), i = ins.indexOf(t); if (ins[i + 1]) ins[i + 1].focus(); }
    }
  });
  doc.addEventListener('keydown', e => {
    const t = targetOf(e), otp = t.closest('.nyx-otp');
    if (otp && e.key === 'Backspace' && !e.target.value) { const ins = $$('input', otp), i = ins.indexOf(e.target); if (ins[i - 1]) ins[i - 1].focus(); }
    const ti = t.closest('.nyx-tag-input');
    if (ti && t.tagName === 'INPUT' && e.key === 'Enter' && !e.isComposing) {
      e.preventDefault(); const val = e.target.value.trim(); if (!val) return;
      const chip = doc.createElement('span'); chip.className = 'nyx-chip';
      chip.appendChild(doc.createTextNode(val + ' '));
      const x = doc.createElement('span'); x.className = 'nyx-chip-x'; x.setAttribute('role', 'button'); x.setAttribute('aria-label', 'remove'); x.textContent = '×';
      chip.appendChild(x); ti.insertBefore(chip, e.target); e.target.value = '';
      ti.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });

  /* ---------- scroll reveal ---------- */
  function initReveal(root) {
    const els = $$('[data-nyx-reveal]', root).filter(e => !e._nyxReveal);
    els.forEach(e => { e._nyxReveal = true; e.classList.add('nyx-reveal'); });
    if (!els.length) return;                                     // don't mint an observer per init() with nothing to watch
    if (!('IntersectionObserver' in window) || prefersReducedMotion()) {
      els.forEach(e => { e.classList.add('nyx-in'); });           // reduce-motion: reveal immediately, never leave content at opacity:0
      return;
    }
    const ro = new IntersectionObserver(ents => {
      ents.forEach(x => { if (x.isIntersecting) { x.target.classList.add('nyx-in'); ro.unobserve(x.target); } });
    }, { rootMargin: '0px 0px -10% 0px' });
    els.forEach(e => { ro.observe(e); onTeardown(e, () => ro.unobserve(e)); });
  }

  /* ---------- interactive hover-lit squares (.nyx-bg-squares) & spotlight cards ---------- */
  function initSquares(root) {
    if (prefersReducedMotion()) return;
    $$('.nyx-bg-squares, .nyx-spotlight-card', root).filter(e => !e._nyxSq).forEach(e => {
      e._nyxSq = true;
      listen(e, 'pointermove', ev => {
        const r = e.getBoundingClientRect();
        e.style.setProperty('--nyx-mx', (ev.clientX - r.left) + 'px');
        e.style.setProperty('--nyx-my', (ev.clientY - r.top) + 'px');
      }, { passive: true });
      listen(e, 'pointerleave', () => {
        e.style.setProperty('--nyx-mx', '-999px');
        e.style.setProperty('--nyx-my', '-999px');
      });
    });
  }

  /* ---------- range slider fill (.nyx-slider) ---------- */
  function sliderFill(s) {
    const min = parseFloat(s.min) || 0;
    let max = parseFloat(s.max);
    if (isNaN(max)) max = 100;
    let v = parseFloat(s.value);if (isNaN(v)) v = min;
    s.style.setProperty('--nyx-slider', max > min ? ((v - min) / (max - min)) * 100 : 0);
    const sel = s.getAttribute('data-output');                   // live value into any element
    if (sel) { const o = el(sel); if (o) o.textContent = (s.getAttribute('data-prefix') || '') + v + (s.getAttribute('data-suffix') || ''); }
  }
  function initSlider(root) { $$('.nyx-slider', root).forEach(sliderFill); }
  doc.addEventListener('input', e => {
    const s = e.target.closest && e.target.closest('.nyx-slider');
    if (s) sliderFill(s);
  });

  /* ---------- Arabic-Indic numerals (MENA) ---------- */
  const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
  function toArabicNumerals(value) {
    return String(value).replace(/[0-9]/g, d => AR_DIGITS[+d]);
  }
  /* opt-in Arabic-Indic digits: nearest data-nyx-numerals="arab" ancestor (data-numerals kept for back-compat) */
  function wantsArab(node) {
    for (let n = node; n && n.getAttribute; n = n.parentElement) {
      let v = n.getAttribute('data-nyx-numerals'); if (v == null) v = n.getAttribute('data-numerals');
      if (v != null) return v === 'arab';
    }
    return false;
  }
  function initNumerals(root) {
    $$('[data-nyx-numerals="arab"]', root).filter(e => !e._nyxNum).forEach(e => {
      e._nyxNum = true;                                        // convert digit text nodes in place — never clobber child structure
      const w = doc.createTreeWalker(e, NodeFilter.SHOW_TEXT, null, false);
      const nodes = [];
      let t;
      while ((t = w.nextNode())) {
        const p = t.parentElement;
        if (p && !/^(STYLE|SCRIPT|TEXTAREA|NOSCRIPT)$/.test(p.tagName) && wantsArab(p)) nodes.push(t);   // the nearest setting wins
      }
      nodes.forEach(n => { if (/[0-9]/.test(n.nodeValue)) n.nodeValue = toArabicNumerals(n.nodeValue); });
    });
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  /* ---------- combobox / autocomplete ---------- */
  function initCombobox(root) {
    $$('.nyx-combobox', root).filter(c => !c._nyxCb).forEach(c => {
      c._nyxCb = true;
      const input = c.querySelector('input'); if (!input) return;   // markup without the control — skip, don't throw
      const opts = $$('.nyx-combobox-opt', c), menu = c.querySelector('.nyx-combobox-menu');
      input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-expanded', 'false');
      if (menu) { if (!menu.id) menu.id = 'nyx-cb-' + (++_uid); menu.setAttribute('role', 'listbox'); input.setAttribute('aria-controls', menu.id); }
      opts.forEach(o => { o.setAttribute('role', 'option'); o.setAttribute('tabindex', '-1'); if (!o.id) o.id = 'nyx-cbo-' + (++_uid); });
      function setOpen(on) { c.classList.toggle('open', on); input.setAttribute('aria-expanded', on ? 'true' : 'false'); if (!on) input.removeAttribute('aria-activedescendant'); }
      function filter() {
        const q = (input.value || '').trim().toLowerCase();
        let shown = 0;
        opts.forEach(o => { const hit = o.textContent.toLowerCase().includes(q); o.hidden = !hit; if (hit) shown++; });
        c.classList.toggle('empty', shown === 0);
      }
      function vis() { return opts.filter(o => !o.hidden); }
      function setActive(list, i) {
        opts.forEach(o => { o.classList.remove('active'); o.setAttribute('aria-selected', 'false'); });
        if (list[i]) { list[i].classList.add('active'); list[i].setAttribute('aria-selected', 'true'); input.setAttribute('aria-activedescendant', list[i].id); list[i].scrollIntoView({ block: 'nearest' }); }
        else input.removeAttribute('aria-activedescendant');
      }
      function choose(o) { input.value = o.getAttribute('data-value') || o.textContent.trim(); setOpen(false); input.dispatchEvent(new Event('change', { bubbles: true })); }
      listen(input, 'focus', () => { setOpen(true); filter(); });
      listen(input, 'input', () => { setOpen(true); filter(); setActive([], 0); });
      listen(input, 'keydown', e => {
        const list = vis(), cur = list.indexOf(c.querySelector('.nyx-combobox-opt.active'));
        if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(list, cur < 0 ? 0 : (cur + 1) % list.length); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); setActive(list, cur <= 0 ? list.length - 1 : cur - 1); }
        // closed: leave the value alone and let the form have its Enter
        else if (e.key === 'Enter' && c.classList.contains('open')) { const a = list[cur] || list[0]; if (a) { e.preventDefault(); choose(a); } }
      });
      listen(c, 'mousedown', e => {
        const o = e.target.closest('.nyx-combobox-opt'); if (!o) return; e.preventDefault(); choose(o);
      });
    });
  }

  /* ---------- charts: image semantics + keyboard-revealable values ---------- */
  function initCharts(root) {
    $$('.nyx-chart-bars', root).filter(c => !c._nyxCh).forEach(c => {
      c._nyxCh = true;
      const bars = $$('.nyx-bar', c);
      bars.forEach(b => { if (!b.hasAttribute('tabindex')) b.setAttribute('tabindex', '0'); });   // keyboard reveals the value tooltip
      if (!c.getAttribute('role')) c.setAttribute('role', 'img');
      if (!c.getAttribute('aria-label')) {
        let summary = c.getAttribute('data-nyx-label');
        if (!summary) {
          const pts = bars.map(b => ((b.getAttribute('data-label') || '') + ' ' + (b.getAttribute('data-val') || '')).trim()).filter(Boolean);
          summary = 'Bar chart' + (pts.length ? ': ' + pts.join(', ') : '');
        }
        c.setAttribute('aria-label', summary);
      }
    });
    $$('.nyx-chart-line, .nyx-chart-donut, .nyx-chart-pie, .nyx-donut', root).filter(c => !c._nyxCh).forEach(c => {
      c._nyxCh = true;
      if (!c.getAttribute('role')) c.setAttribute('role', 'img');
      if (!c.getAttribute('aria-label')) c.setAttribute('aria-label', c.getAttribute('data-nyx-label') || (c.classList.contains('nyx-chart-line') ? 'Line chart' : 'Donut chart'));
    });
  }

  /* ---------- multi-select ---------- */
  function initMultiselect(root) {
    $$('.nyx-multiselect', root).filter(m => !m._nyxMs).forEach(m => {
      m._nyxMs = true;
      const control = m.querySelector('.nyx-multiselect-control'); if (!control) return;
      const input = control.querySelector('input'); if (!input) return;
      const menu = m.querySelector('.nyx-multiselect-menu');
      const opts = $$('.nyx-multiselect-opt', m);
      if (menu) menu.setAttribute('role', 'listbox'); if (menu) menu.setAttribute('aria-multiselectable', 'true');
      if (menu) { if (!menu.id) menu.id = 'nyx-ms-' + (++_uid); input.setAttribute('aria-controls', menu.id); }
      input.setAttribute('role', 'combobox'); input.setAttribute('aria-expanded', 'false');
      opts.forEach(o => { o.setAttribute('role', 'option'); if (!o.id) o.id = 'nyx-mso-' + (++_uid); });
      function setOpen(on) { m.classList.toggle('open', on); input.setAttribute('aria-expanded', on ? 'true' : 'false'); }
      function setActive(o) {
        opts.forEach(x => { x.classList.toggle('active', x === o); });
        if (o) { input.setAttribute('aria-activedescendant', o.id); o.scrollIntoView({ block: 'nearest' }); }
      }
      function valOf(o) { return o.getAttribute('data-value') || o.textContent.trim(); }
      function chipFor(val) {
        // attribute-match, not interpolated selector (injection-safe)
        const chips = $$('.nyx-chip', control);

        let i;
        for (i = 0; i < chips.length; i++) if (chips[i].getAttribute('data-val') === val) return chips[i];
        return null;
      }
      function addChip(val, label) {
        if (chipFor(val)) return;
        const chip = doc.createElement('span');
        chip.className = 'nyx-chip nyx-chip-accent'; chip.setAttribute('data-val', val);
        chip.appendChild(doc.createTextNode(label + ' '));       // textContent, not innerHTML (XSS-safe)
        const x = doc.createElement('span');
        x.className = 'nyx-chip-x'; x.setAttribute('role', 'button'); x.setAttribute('aria-label', 'remove'); x.textContent = '×';
        chip.appendChild(x);
        control.insertBefore(chip, input);
      }
      function removeVal(v) {
        opts.forEach(o => { if (valOf(o) === v) { o.classList.remove('selected'); o.setAttribute('aria-selected', 'false'); } });
        const ch = chipFor(v); if (ch) ch.remove();
      }
      function toggle(o) {
        const on = o.classList.toggle('selected'); o.setAttribute('aria-selected', on ? 'true' : 'false');
        if (on) addChip(valOf(o), o.textContent.trim()); else removeVal(valOf(o));
        m.dispatchEvent(new Event('change', { bubbles: true }));
      }
      opts.forEach(o => {                                        // options preselected in the markup get their chip
        const on = o.classList.contains('selected');
        o.setAttribute('aria-selected', on ? 'true' : 'false'); if (on) addChip(valOf(o), o.textContent.trim());
      });
      listen(control, 'click', e => {
        const x = e.target.closest('.nyx-chip-x');
        if (x) {
          removeVal(x.closest('.nyx-chip').getAttribute('data-val'));
          m.dispatchEvent(new Event('change', { bubbles: true }));
          return;
        }
        setOpen(true); input.focus();
      });
      if (menu) listen(menu, 'mousedown', e => {
        const o = e.target.closest('.nyx-multiselect-opt'); if (!o) return; e.preventDefault(); toggle(o);
      });
      listen(input, 'keydown', e => {
        if (e.key === 'Backspace' && !input.value) {
          const chips = $$('.nyx-chip', control);
          if (chips.length) {
            removeVal(chips[chips.length - 1].getAttribute('data-val'));
            m.dispatchEvent(new Event('change', { bubbles: true }));
          }
          return;
        }
        const list = opts.filter(o => !o.hidden), cur = list.findIndex(o => o.classList.contains('active')), n = list.length;
        if (!n) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(list[(cur + 1) % n]); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); setActive(list[cur <= 0 ? n - 1 : cur - 1]); }
        else if (e.key === 'Enter' && cur >= 0 && m.classList.contains('open')) { e.preventDefault(); toggle(list[cur]); }
      });
    });
  }

  /* ---------- date picker ---------- */
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  function parseDay(s) {                       // 'YYYY-MM-DD' -> {y,m,d} (m 0-based) | null
    if (!s) return null; const p = String(s).split('-'); if (p.length < 3) return null;
    return { y: +p[0], m: +p[1] - 1, d: +p[2] };
  }
  function dayCmp(a, b) { return a.y - b.y || a.m - b.m || a.d - b.d; }
  /* read all calendar options off the host element */
  function calCfg(elx, footer) {
    const ws = elx.getAttribute('data-week-start');
    return {
      minY: elx.getAttribute('data-min-year') ? +elx.getAttribute('data-min-year') : null,
      maxY: elx.getAttribute('data-max-year') ? +elx.getAttribute('data-max-year') : null,
      minD: parseDay(elx.getAttribute('data-min')),       // earliest selectable day
      maxD: parseDay(elx.getAttribute('data-max')),       // latest selectable day
      weekStart: (ws === 'mon' || ws === '1') ? 1 : 0,    // 0 = Sunday (default), 1 = Monday
      footer: !!footer                                    // show Today / Clear
    };
  }
  /* format a {y,m,d} via a token pattern — YYYY / MM / DD (default 'YYYY-MM-DD') */
  function fmtDate(d, fmt) {
    return (fmt || 'YYYY-MM-DD').replace(/YYYY/g, d.y).replace(/MM/g, pad(d.m + 1)).replace(/DD/g, pad(d.d));
  }
  function dayAllowed(d, cfg) { return !((cfg.minD && dayCmp(d, cfg.minD) < 0) || (cfg.maxD && dayCmp(d, cfg.maxD) > 0)); }
  function readDate(v, fmt) {                                   // the inverse of fmtDate → {y,m,d} | null
    const parts = [], src = fmt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/YYYY|MM|DD/g, k => { parts.push(k); return k === 'YYYY' ? '(\\d{4})' : '(\\d{1,2})'; });
    const hit = new RegExp('^' + src + '$').exec(latinDigits(v).trim()); if (!hit) return null;
    const o = {}; parts.forEach((k, i) => { o[k] = +hit[i + 1]; });
    const d = new Date(o.YYYY, o.MM - 1, o.DD);
    return d.getMonth() === o.MM - 1 && d.getDate() === o.DD ? { y: o.YYYY, m: o.MM - 1, d: o.DD } : null;
  }
  // Repaint a calendar without dropping keyboard focus: innerHTML replaces the focused control.
  function calPaint(cal, html) {
    const a = cal.contains(doc.activeElement) ? doc.activeElement : null;
    const attr = a && ['data-cal', 'data-cal-set', 'data-cal-go'].find(k => a.hasAttribute(k));
    const again = attr && '[' + attr + '="' + a.getAttribute(attr) + '"]';
    cal.innerHTML = html;
    if (a) { const n = (again && $(again, cal)) || $('.day[tabindex="0"]', cal); if (n) n.focus({ preventScroll: true }); }
  }
  // One tab stop per month (roving tabindex): arrows move by day and week across months, Enter/Space picks.
  function calKeys(cal, st, cfg, render) {
    listen(cal, 'keydown', e => {
      const day = e.target.closest('.day[data-day]'); if (!day) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); day.click(); return; }
      const fwd = isRtl(cal) ? -1 : 1, by = { ArrowRight: fwd, ArrowLeft: -fwd, ArrowDown: 7, ArrowUp: -7 }[e.key];
      if (!by) return;
      e.preventDefault();
      const d = new Date(st.y, st.m, +day.getAttribute('data-day') + by), to = { y: d.getFullYear(), m: d.getMonth(), d: d.getDate() };
      if (!dayAllowed(to, cfg)) return;
      if (to.y !== st.y || to.m !== st.m) { st.y = to.y; st.m = to.m; render(); }
      $$('.day[data-day]', cal).forEach(n => {
        const on = +n.getAttribute('data-day') === to.d;
        n.setAttribute('tabindex', on ? '0' : '-1'); if (on) n.focus({ preventScroll: true });
      });
    });
  }
  function calMonthHtml(y, m, sel, today, cfg) {
    cfg = cfg || {};
    const ws = cfg.weekStart === 1 ? 1 : 0;
    let first = new Date(y, m, 1).getDay(); if (ws) first = (first + 6) % 7;     // shift Monday to col 0
    const days = new Date(y, m + 1, 0).getDate();
    const baseY = (today && today.y) || y;
    let lo = (cfg.minY != null) ? cfg.minY : (cfg.minD ? cfg.minD.y : baseY - 100);
    let hi = (cfg.maxY != null) ? cfg.maxY : (cfg.maxD ? cfg.maxD.y : baseY + 10);
    lo = Math.min(lo, y); hi = Math.max(hi, y);                       // keep the shown year selectable
    let mOpts = ''; MONTHS.forEach((name, i) => { mOpts += '<option value="' + i + '"' + (i === m ? ' selected' : '') + '>' + name + '</option>'; });
    let yOpts = ''; for (let yy = hi; yy >= lo; yy--) yOpts += '<option value="' + yy + '"' + (yy === y ? ' selected' : '') + '>' + yy + '</option>';
    const dow = ws ? DOW.slice(1).concat(DOW.slice(0, 1)) : DOW;
    let h = '<div class="nyx-calendar-head">'
      + '<button type="button" data-cal="prev" aria-label="Previous month">‹</button>'
      + '<span class="nyx-calendar-sel">'
      + '<select data-cal-set="month" aria-label="Month">' + mOpts + '</select>'
      + '<select data-cal-set="year" aria-label="Year">' + yOpts + '</select>'
      + '</span>'
      + '<button type="button" data-cal="next" aria-label="Next month">›</button>'
      + '</div><div class="nyx-calendar-grid">';
    dow.forEach(d => { h += '<span class="dow">' + d + '</span>'; });
    for (let i = 0; i < first; i++) h += '<span></span>';
    const here = x => x && x.y === y && x.m === m && dayAllowed(x, cfg);
    let stop = here(sel) ? sel.d : here(today) ? today.d : 0;         // the day that takes the tab stop
    for (let d = 1; d <= days && !stop; d++) if (dayAllowed({ y, m, d }, cfg)) stop = d;
    for (let d = 1; d <= days; d++) {
      const cur = { y, m, d };
      const dis = !dayAllowed(cur, cfg);
      let s = (sel && sel.y === y && sel.m === m && sel.d === d) ? ' selected' : '';
      if (today && today.y === y && today.m === m && today.d === d) s += ' today';
      if (dis) s += ' disabled';
      h += '<span class="day' + s + '"' + (dis ? ' aria-disabled="true"' : ' role="button" tabindex="' + (d === stop ? 0 : -1) + '" aria-label="' + d + ' ' + MONTHS[m] + ' ' + y + '" aria-pressed="' + !!(here(sel) && sel.d === d) + '" data-day="' + d + '"') + '>' + d + '</span>';   // disabled cells have no data-day → not clickable
    }
    h += '</div>';
    if (cfg.footer) h += '<div class="nyx-calendar-foot"><button type="button" data-cal-go="today"' + (today && !dayAllowed(today, cfg) ? ' disabled' : '') + '>Today</button><button type="button" data-cal-go="clear">Clear</button></div>';
    return h;
  }
  function initDatepicker(root) {
    $$('[data-nyx-datepicker]', root).filter(d => !d._nyxDp).forEach(dp => {
      dp._nyxDp = true;
      const input = dp.querySelector('input'); if (!input) return;
      let pop = dp.querySelector('.nyx-datepicker-pop');
      if (!pop) { pop = doc.createElement('div'); pop.className = 'nyx-datepicker-pop'; dp.appendChild(pop); onTeardown(dp, () => pop.remove()); }
      const cal = doc.createElement('div');cal.className = 'nyx-calendar';pop.appendChild(cal);
      onTeardown(dp, () => cal.remove());
      const now = new Date(), st = { y: now.getFullYear(), m: now.getMonth(), sel: null, today: { y: now.getFullYear(), m: now.getMonth(), d: now.getDate() } };
      const fmt = dp.getAttribute('data-format') || 'YYYY-MM-DD';
      const cfg = calCfg(dp, true);                                 // datepicker shows the Today/Clear footer
      function render() { calPaint(cal, calMonthHtml(st.y, st.m, st.sel, st.today, cfg)); }
      function sync() {                                           // follow a prefilled or typed date
        const d = readDate(input.value, fmt);
        if (d) { st.y = d.y; st.m = d.m; st.sel = d; } else if (!input.value) st.sel = null;
        render();
      }
      sync();
      let handBack = false;
      function shut(byKey) {                                      // from the keyboard, return focus to the field without reopening;
        const inside = byKey && cal.contains(doc.activeElement);  // a tap must not bring up the on-screen keyboard
        dp.classList.remove('open');
        if (inside) { handBack = true; input.focus({ preventScroll: true }); handBack = false; }
      }
      listen(input, 'focus', () => { if (!handBack) { sync(); dp.classList.add('open'); } });
      listen(input, 'click', () => { dp.classList.add('open'); });
      listen(input, 'change', sync);
      listen(input, 'keydown', e => {
        if (e.key !== 'ArrowDown') return;
        e.preventDefault(); dp.classList.add('open');
        const d = $('.day[tabindex="0"]', cal); if (d) d.focus({ preventScroll: true });
      });
      calKeys(cal, st, cfg, render);
      listen(dp, 'keydown', e => { if (e.key === 'Escape' && cal.contains(doc.activeElement)) { e.preventDefault(); shut(true); } });
      listen(dp, 'focusout', e => { if (e.relatedTarget && !dp.contains(e.relatedTarget)) dp.classList.remove('open'); });
      listen(cal, 'change', e => {               // month / year dropdowns
        const s = e.target.closest('[data-cal-set]'); if (!s) return;
        e.stopPropagation();
        if (s.getAttribute('data-cal-set') === 'year') st.y = +s.value; else st.m = +s.value;
        render();
      });
      listen(cal, 'click', e => {
        const nav = e.target.closest('[data-cal]');
        if (nav) {
          /* render() replaces the clicked button's node; without this the click would
             bubble to the document handler as a detached target and close the picker. */
          e.stopPropagation();
          st.m += nav.getAttribute('data-cal') === 'next' ? 1 : -1;
          if (st.m > 11) { st.m = 0; st.y++; } if (st.m < 0) { st.m = 11; st.y--; }
          render(); return;
        }
        const go = e.target.closest('[data-cal-go]');               // Today / Clear footer
        if (go) {
          e.stopPropagation();
          if (go.getAttribute('data-cal-go') === 'today') {
            st.y = st.today.y; st.m = st.today.m; st.sel = { y: st.today.y, m: st.today.m, d: st.today.d };
            input.value = fmtDate(st.sel, fmt); shut(!e.detail);                                      // detail is 0 for a keyboard click
          } else { st.sel = null; input.value = ''; }
          render(); input.dispatchEvent(new Event('change', { bubbles: true })); return;
        }
        const day = e.target.closest('.day[data-day]');
        if (day) {
          st.sel = { y: st.y, m: st.m, d: +day.getAttribute('data-day') };
          input.value = fmtDate(st.sel, fmt);
          shut(!e.detail); render(); input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    });
  }

  /* ---------- standalone calendar (data-nyx-calendar) ---------- */
  function initCalendar(root) {
    $$('.nyx-calendar[data-nyx-calendar]', root).filter(c => !c._nyxCal).forEach(cal => {
      cal._nyxCal = true;
      if (cal.getAttribute('data-nyx-calendar') === 'hijri') { initHijriCalendar(cal); return; }
      const now = new Date();
      const st = { y: now.getFullYear(), m: now.getMonth(), sel: null, today: { y: now.getFullYear(), m: now.getMonth(), d: now.getDate() } };
      const cfg = calCfg(cal, cal.hasAttribute('data-footer'));     // add data-footer for Today/Clear
      function render() { calPaint(cal, calMonthHtml(st.y, st.m, st.sel, st.today, cfg)); }
      render();
      calKeys(cal, st, cfg, render);
      listen(cal, 'change', e => {               // month / year dropdowns
        const s = e.target.closest('[data-cal-set]'); if (!s) return;
        if (s.getAttribute('data-cal-set') === 'year') st.y = +s.value; else st.m = +s.value;
        render();
      });
      listen(cal, 'click', e => {
        const nav = e.target.closest('[data-cal]');
        if (nav) {
          st.m += nav.getAttribute('data-cal') === 'next' ? 1 : -1;
          if (st.m > 11) { st.m = 0; st.y++; } if (st.m < 0) { st.m = 11; st.y--; }
          render(); return;
        }
        const go = e.target.closest('[data-cal-go]');               // Today / Clear footer
        if (go) {
          if (go.getAttribute('data-cal-go') === 'today') {
            st.y = st.today.y; st.m = st.today.m; st.sel = { y: st.today.y, m: st.today.m, d: st.today.d };
          } else { st.sel = null; }
          render();
          cal.dispatchEvent(new CustomEvent('nyx:date', { bubbles: true, detail: st.sel }));
          return;
        }
        const day = e.target.closest('.day[data-day]');
        if (day) {
          st.sel = { y: st.y, m: st.m, d: +day.getAttribute('data-day') };
          render();
          cal.dispatchEvent(new CustomEvent('nyx:date', { bubbles: true, detail: st.sel }));
        }
      });
    });
  }

  /* ---------- Hijri (Umm al-Qura) calendar — data-nyx-calendar="hijri" ---------- */
  function hijriParts(d, loc) {
    const f = new Intl.DateTimeFormat(loc + '-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric' });   // latn: parseInt can't read ٣
    const o = {}; f.formatToParts(d).forEach(p => { if (p.type !== 'literal') o[p.type] = parseInt(p.value, 10); });
    return o;                              // { day, month, year }
  }
  function hijriMonth(anchor, loc) {
    const hp = hijriParts(anchor, loc);
    const day1 = new Date(anchor);day1.setDate(day1.getDate() - (hp.day - 1));   // Gregorian date of Hijri day 1
    const days = [];
    const cur = new Date(day1);
    let guard = 0;
    while (guard++ < 32) {
      const p = hijriParts(cur, loc);
      if (p.month !== hp.month || p.year !== hp.year) break;
      days.push({ hd: p.day, greg: new Date(cur) });
      cur.setDate(cur.getDate() + 1);
    }
    return { day1, days };
  }
  function initHijriCalendar(cal) {
    const ar = docEl.getAttribute('dir') === 'rtl' || (docEl.getAttribute('lang') || '').indexOf('ar') === 0;
    const loc = ar ? 'ar' : 'en';
    let anchor = new Date();
    const today = new Date();
    function eq(g, t) { return g.getFullYear() === t.getFullYear() && g.getMonth() === t.getMonth() && g.getDate() === t.getDate(); }
    function render() {
      let m, head;
      try {
        m = hijriMonth(anchor, loc);
        head = new Intl.DateTimeFormat(loc + '-u-ca-islamic-umalqura', { month: 'long', year: 'numeric' }).format(m.day1);
      } catch (e) { cal.innerHTML = '<div class="nyx-caption nyx-muted" style="padding:12px">Hijri calendar not supported in this browser.</div>'; return; }
      const dows = ar ? ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'] : DOW;
      let h = '<div class="nyx-calendar-head"><button type="button" data-cal="prev" aria-label="previous month">‹</button><span>' + head + '</span><button type="button" data-cal="next" aria-label="next month">›</button></div><div class="nyx-calendar-grid">';
      dows.forEach(d => { h += '<span class="dow">' + d + '</span>'; });
      for (let i = 0; i < m.day1.getDay(); i++) h += '<span></span>';
      m.days.forEach(day => {
        const t = eq(day.greg, today) ? ' today' : '';
        const label = ar ? toArabicNumerals(day.hd) : day.hd;
        const iso = day.greg.getFullYear() + '-' + _pad(day.greg.getMonth() + 1) + '-' + _pad(day.greg.getDate());
        h += '<span class="day' + t + '" data-day="' + day.hd + '" data-greg="' + iso + '" title="' + day.greg.toLocaleDateString() + '">' + label + '</span>';
      });
      cal.innerHTML = h + '</div>';
    }
    render();
    listen(cal, 'click', e => {
      const nav = e.target.closest('[data-cal]');
      if (nav) {
        const m = hijriMonth(anchor, loc);
        if (nav.getAttribute('data-cal') === 'next') { anchor = new Date(m.days[m.days.length - 1].greg); anchor.setDate(anchor.getDate() + 1); }
        else { anchor = new Date(m.day1); anchor.setDate(anchor.getDate() - 1); }
        render(); return;
      }
      const day = e.target.closest('.day[data-day]');
      if (day) {
        $$('.day.selected', cal).forEach(x => { x.classList.remove('selected'); });
        day.classList.add('selected');
        cal.dispatchEvent(new CustomEvent('nyx:date', { bubbles: true, detail: day.getAttribute('data-greg') }));
      }
    });
  }

  /* ---------- dual-handle range (min / max); paints --nyx-lo / --nyx-hi ---------- */
  function rangeFill(wrap) {
    const ins = $$('input[type="range"]', wrap);if (ins.length < 2) return;
    const min = parseFloat(ins[0].min) || 0;
    let max = parseFloat(ins[0].max);
    if (isNaN(max)) max = 100;
    let a = parseFloat(ins[0].value), b = parseFloat(ins[1].value);
    if (isNaN(a)) a = min;if (isNaN(b)) b = max;
    const lo = Math.min(a, b), hi = Math.max(a, b);
    function pct(v) { return max > min ? ((v - min) / (max - min)) * 100 : 0; }
    wrap.style.setProperty('--nyx-lo', pct(lo));
    wrap.style.setProperty('--nyx-hi', pct(hi));
    wrap.setAttribute('data-lo', lo);wrap.setAttribute('data-hi', hi);
    const out = wrap.parentNode && wrap.parentNode.querySelector('.nyx-range-out');
    if (out) out.textContent = lo + ' – ' + hi;
  }
  function initRange(root) {
    $$('.nyx-range', root).filter(r => $$('input[type="range"]', r).length >= 2 && !r._nyxRg)
      .forEach(r => { r._nyxRg = true; rangeFill(r); });
  }
  doc.addEventListener('input', e => {
    const r = e.target.closest && e.target.closest('.nyx-range');
    if (r && e.target.type === 'range') rangeFill(r);
  });

  /* ---------- kanban: drag & drop cards within / across columns ---------- */
  function initKanban(root) {
    $$('.nyx-kanban', root).filter(k => !k._nyxKb).forEach(board => {
      board._nyxKb = true;
      let dragging = null;
      function mark() { $$('.nyx-kanban-card', board).forEach(c => { c.setAttribute('draggable', 'true'); }); }
      mark();
      listen(board, 'mouseover', e => {
        const card = e.target.closest && e.target.closest('.nyx-kanban-card');
        if (card && card.getAttribute('draggable') !== 'true') {
          card.setAttribute('draggable', 'true');
        }
      });
      function cardAfter(col, y) {
        const cards = $$('.nyx-kanban-card:not(.nyx-dragging)', col);
        let best = null;
        let bestOff = -Infinity;
        cards.forEach(c => {
          const box = c.getBoundingClientRect(), off = y - box.top - box.height / 2;
          if (off < 0 && off > bestOff) { bestOff = off; best = c; }
        });
        return best;
      }
      listen(board, 'dragstart', e => {
        const card = e.target.closest('.nyx-kanban-card'); if (!card) return;
        dragging = card; card.classList.add('nyx-dragging');
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', card.textContent); } catch (x) {}
      });
      listen(board, 'dragend', () => {
        if (dragging) dragging.classList.remove('nyx-dragging');
        $$('.nyx-kanban-col', board).forEach(col => { col.classList.remove('nyx-drop-over'); });
        if (dragging) dragging.dispatchEvent(new CustomEvent('nyx:kanban-move', { bubbles: true }));
        dragging = null;
      });
      listen(board, 'dragover', e => {
        if (!dragging) return;
        const col = e.target.closest('.nyx-kanban-col'); if (!col) return;
        e.preventDefault(); e.dataTransfer.dropEffect = 'move';
        $$('.nyx-kanban-col', board).forEach(c => { c.classList.toggle('nyx-drop-over', c === col); });
        const after = cardAfter(col, e.clientY);
        if (after == null) col.appendChild(dragging);
        else col.insertBefore(dragging, after);
      });
      listen(board, 'drop', e => { if (dragging) e.preventDefault(); });
    });
  }

  /* ---------- before/after image compare ---------- */
  function initCompare(root) {
    $$('.nyx-compare', root).filter(c => !c._nyxCmp).forEach(c => {
      c._nyxCmp = true;
      let dragging = false;
      function setPos(x) { const r = c.getBoundingClientRect(); c.style.setProperty('--nyx-pos', Math.max(0, Math.min(100, ((x - r.left) / r.width) * 100))); }
      // These two live on window, not on the element, so removing the widget left both
      // bound — each closure pinning the detached node for the life of the page.
      const onMove = e => { if (dragging) setPos(e.clientX); };
      const onUp = () => { dragging = false; };
      listen(c, 'pointerdown', e => { dragging = true; setPos(e.clientX); e.preventDefault(); });
      window.addEventListener('pointermove', onMove, { passive: true });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      onTeardown(c, () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      });
    });
  }

  /* ---------- splitter: resizable panes (WAI-ARIA window splitter) ---------- */
  function numAttr(v, fb) { var n = parseFloat(v); return isNaN(n) ? fb : n; }
  function isRtl(node) { var d = node.closest ? node.closest('[dir]') : docEl; return !!d && d.getAttribute('dir') === 'rtl'; }
  function initSplitter(root) {
    $$('[data-nyx-splitter]', root).filter(function (s) { return !s._nyxSplit; }).forEach(function (s) {
      var handle = s.querySelector(':scope > .nyx-split-handle'), pane = s.querySelector(':scope > .nyx-split-pane');
      if (!handle || !pane) return;
      s._nyxSplit = true;
      var vertical = s.classList.contains('nyx-splitter-vertical');
      var min = numAttr(s.getAttribute('data-min'), 10), max = numAttr(s.getAttribute('data-max'), 90), step = numAttr(s.getAttribute('data-step'), 5);
      var initial = numAttr(s.getAttribute('data-value'), 50), value = initial, restore = null;
      if (!pane.id) pane.id = 'nyx-pane-' + (++_uid);
      handle.setAttribute('role', 'separator');
      handle.setAttribute('tabindex', '0');
      handle.setAttribute('aria-orientation', vertical ? 'horizontal' : 'vertical');   // the line itself, not the layout
      handle.setAttribute('aria-controls', pane.id);
      handle.setAttribute('aria-valuemin', min); handle.setAttribute('aria-valuemax', max);
      if (!handle.hasAttribute('aria-label') && !handle.hasAttribute('aria-labelledby')) handle.setAttribute('aria-label', 'Resize panes');
      function set(v, emit) {
        value = Math.round(Math.max(min, Math.min(max, v)) * 10) / 10;
        s.style.setProperty('--nyx-split', value);
        handle.setAttribute('aria-valuenow', Math.round(value));
        if (emit) s.dispatchEvent(new CustomEvent('nyx:split', { bubbles: true, detail: { value: value } }));
      }
      set(initial);
      listen(handle, 'keydown', function (e) {
        // arrows move the line the way they point, so in RTL ArrowLeft grows the (right-hand) first pane
        var grow = vertical ? 'ArrowDown' : (isRtl(s) ? 'ArrowLeft' : 'ArrowRight');
        var shrink = vertical ? 'ArrowUp' : (isRtl(s) ? 'ArrowRight' : 'ArrowLeft');
        var v = null;
        if (e.key === grow) v = value + step;
        else if (e.key === shrink) v = value - step;
        else if (e.key === 'Home') v = min;
        else if (e.key === 'End') v = max;
        else if (e.key === 'Enter') { if (value > min) { restore = value; v = min; } else v = restore != null ? restore : initial; }   // collapse ⇄ restore
        if (v == null) return;
        e.preventDefault(); set(v, true);
      });
      listen(handle, 'pointerdown', function (e) {
        if (e.button !== 0) return;
        e.preventDefault(); handle.focus();
        s.classList.add('nyx-resizing');
        try { handle.setPointerCapture(e.pointerId); } catch (x) {}
      });
      listen(handle, 'pointermove', function (e) {
        if (!s.classList.contains('nyx-resizing')) return;
        var r = s.getBoundingClientRect();
        var pct = vertical ? (e.clientY - r.top) / r.height : (isRtl(s) ? r.right - e.clientX : e.clientX - r.left) / r.width;
        if (isFinite(pct)) set(pct * 100, true);
      });
      function stop() { s.classList.remove('nyx-resizing'); }
      listen(handle, 'pointerup', stop);
      listen(handle, 'pointercancel', stop);
      listen(handle, 'lostpointercapture', stop);
    });
  }

  /* ---------- toggle group: aria-pressed buttons (single | multiple) ---------- */
  function initToggleGroup(root) {
    $$('[data-nyx-toggle-group]', root).filter(function (g) { return !g._nyxTg; }).forEach(function (g) {
      g._nyxTg = true;
      var single = g.getAttribute('data-nyx-toggle-group') === 'single', required = g.hasAttribute('data-required');
      var vertical = g.classList.contains('nyx-toggle-group-vertical');
      if (!g.getAttribute('role')) g.setAttribute('role', 'group');
      function btns() { return $$(':scope > button', g); }
      function isOn(b) { return b.getAttribute('aria-pressed') === 'true'; }
      function valOf(b) { return b.getAttribute('data-value') || b.textContent.trim(); }
      btns().forEach(function (b) {
        if (!b.getAttribute('type')) b.setAttribute('type', 'button');         // never submit a surrounding form
        if (!isOn(b)) b.setAttribute('aria-pressed', 'false');
      });
      listen(g, 'click', function (e) {
        var b = e.target.closest('button');
        if (!b || b.parentElement !== g || b.disabled) return;
        var on = !isOn(b);
        if (!on && required && btns().filter(isOn).length <= 1) return;     // data-required keeps one pressed
        if (on && single) btns().forEach(function (o) { if (o !== b) o.setAttribute('aria-pressed', 'false'); });
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        g.dispatchEvent(new CustomEvent('nyx:toggle', { bubbles: true, detail: { value: btns().filter(isOn).map(valOf), button: b, pressed: on } }));
      });
      listen(g, 'keydown', function (e) {
        var list = btns().filter(function (o) { return !o.disabled; }), i = list.indexOf(doc.activeElement), n = list.length;
        if (i < 0 || !n) return;
        var next = vertical ? 'ArrowDown' : (isRtl(g) ? 'ArrowLeft' : 'ArrowRight');
        var prev = vertical ? 'ArrowUp' : (isRtl(g) ? 'ArrowRight' : 'ArrowLeft');
        var to = e.key === next ? (i + 1) % n : e.key === prev ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
        if (to < 0) return;
        e.preventDefault(); list[to].focus();
      });
    });
  }

  /* ---------- image gallery + lightbox ---------- */
  let _lightbox = null;
  function lightboxEl() {
    if (_lightbox && _lightbox.isConnected) return _lightbox;
    const lb = _lightbox = doc.createElement('div');
    lb.className = 'nyx-lightbox';
    lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true'); lb.setAttribute('aria-label', 'Image viewer');
    lb.innerHTML = '<button type="button" class="nyx-lightbox-close" aria-label="close">✕</button><button type="button" class="nyx-lightbox-prev" aria-label="previous">‹</button><img alt=""><button type="button" class="nyx-lightbox-next" aria-label="next">›</button>';
    doc.body.appendChild(lb);
    lb._imgs = []; lb._i = 0;
    const img = lb.querySelector('img');
    function show(i) { const a = lb._imgs; if (!a.length) return; lb._i = (i + a.length) % a.length; img.src = a[lb._i].src; img.alt = a[lb._i].alt; }
    function hide() {
      lb.classList.remove('open');
      if (!currentOverlay()) lockScroll(false);                  // opened from inside a dialog: the dialog still holds the lock
      focusSoon(lb._back); lb._back = null;
    }
    lb._show = show;
    lb.querySelector('.nyx-lightbox-close').addEventListener('click', hide);
    lb.querySelector('.nyx-lightbox-prev').addEventListener('click', e => { e.stopPropagation(); show(lb._i - 1); });
    lb.querySelector('.nyx-lightbox-next').addEventListener('click', e => { e.stopPropagation(); show(lb._i + 1); });
    lb.addEventListener('click', e => { if (e.target === lb) hide(); });
    doc.addEventListener('keydown', e => {
      if (lb !== _lightbox || !lb.classList.contains('open')) return;
      if (e.key === 'Escape') hide();
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') show(lb._i + ((e.key === 'ArrowRight') !== isRtl(lb) ? 1 : -1));
    });
    return lb;
  }
  function initLightbox(root) {
    $$('.nyx-gallery', root).filter(g => !g._nyxLb).forEach(g => {
      g._nyxLb = true;
      listen(g, 'click', e => {
        const img = e.target.closest('img'); if (!img) return;
        const imgs = $$('img', g);
        const lb = lightboxEl();
        lb._imgs = imgs.map(im => ({ src: im.getAttribute('data-full') || im.src, alt: im.alt }));
        lb._show(imgs.indexOf(img));
        lb._back = doc.activeElement;
        lb.classList.add('open'); lockScroll(true);
        lb.querySelector('.nyx-lightbox-close').focus({ preventScroll: true });
      });
    });
  }

  /* ---------- video facade (poster → embedded iframe on click) ---------- */
  function initVideoFacade(root) {
    $$('.nyx-video[data-embed]', root).filter(v => !v._nyxVid).forEach(v => {
      v._nyxVid = true;
      listen(v, 'click', () => {
        if (v.classList.contains('playing')) return;
        // data-embed is page data — on any CMS-backed site it is user-supplied. An <iframe>
        // navigated to a javascript: URL executes in THIS origin, and appending a query
        // string does not neuter it (a trailing // comments the suffix out). Parse and
        // allowlist the scheme instead of concatenating, which also drops the ?/& juggling.
        let u;
        try { u = new URL(v.getAttribute('data-embed') || '', location.href); } catch (e) { return; }
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return;   // no javascript:, data:, blob:, vbscript:
        u.searchParams.set('autoplay', '1');
        const h = v.offsetHeight, ifr = doc.createElement('iframe');
        ifr.src = u.href;
        ifr.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        ifr.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
        ifr.setAttribute('allowfullscreen', '');
        ifr.title = v.getAttribute('aria-label') || (v.querySelector('img') || {}).alt || 'Video player';
        ifr.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
        v.style.height = h + 'px';
        const poster = v.querySelector('img'); if (poster) poster.style.display = 'none';
        v.classList.add('playing'); v.appendChild(ifr);
      });
    });
  }

  /* ---------- back-to-top + top progress bar ---------- */
  function syncBackTop() {
    const sy = window.scrollY || doc.documentElement.scrollTop;
    $$('.nyx-to-top').forEach(b => { b.classList.toggle('show', sy > 320); });
    const sh = docEl.scrollHeight - docEl.clientHeight;
    const pct = sh > 0 ? (sy / sh) * 100 : 0;
    $$('.nyx-scroll-progress').forEach(p => { p.style.width = pct + '%'; });
    $$('.nyx-navbar-sticky').forEach(n => { n.classList.toggle('scrolled', sy > 40); });
  }
  let _tb = null, _tbTimer = null, _tbFade = null;              // trickle interval · done()'s pending fade-out
  function topSpan() { if (!hasDOM) return stubNode(); if (!_tb || !_tb.isConnected) { _tb = doc.createElement('div'); _tb.className = 'nyx-topbar'; _tb.innerHTML = '<span></span>'; doc.body.appendChild(_tb); } return _tb.firstChild; }
  function progressStop() { clearInterval(_tbTimer); clearTimeout(_tbFade); }   // a stale fade would hide the next run
  const progress = {
    start: function () { progressStop(); const s = topSpan(); s.style.opacity = '1'; let w = 8; s.style.width = '8%'; if (hasDOM) _tbTimer = setInterval(() => { w += (92 - w) * 0.12; s.style.width = w.toFixed(1) + '%'; }, 400); return progress; },
    set: function (p) { clearTimeout(_tbFade); const s = topSpan(); s.style.opacity = '1'; s.style.width = Math.max(0, Math.min(100, p)) + '%'; return progress; },
    done: function () { progressStop(); const s = topSpan(); s.style.width = '100%'; _tbFade = setTimeout(() => { s.style.opacity = '0'; _tbFade = setTimeout(() => { s.style.width = '0'; }, 350); }, 220); return progress; }
  };

  /* ---------- countdown (Iftar / Suhoor / sale) ---------- */
  function tickCountdown(c) {
    const diff = Math.max(0, Math.floor((c._nyxTarget - new Date()) / 1000));
    const u = $$('.unit b', c), m = Math.floor((diff % 3600) / 60), s = diff % 60;
    function set(node, n) { if (node) node.textContent = c._nyxArab ? toArabicNumerals(pad(n)) : pad(n); }
    if (u.length >= 4) {                                        // D : H : M : S (multi-day targets)
      set(u[0], Math.floor(diff / 86400)); set(u[1], Math.floor((diff % 86400) / 3600)); set(u[2], m); set(u[3], s);
    } else {                                                   // H : M : S (hours may exceed 24)
      set(u[0], Math.floor(diff / 3600)); set(u[1], m); set(u[2], s);
    }
  }
  function initCountdown(root) {
    $$('.nyx-countdown[data-nyx-countdown], .nyx-countdown[data-date]', root).filter(c => !c._nyxCd).forEach(c => {
      c._nyxCd = true;c._nyxArab = wantsArab(c);
      const dateAttr = c.getAttribute('data-date');
      let target;
      if (dateAttr) { target = new Date(dateAttr); }           // absolute target — ISO date or datetime
      else {
        const p = c.getAttribute('data-nyx-countdown').split(':'), now = new Date();
        target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), +p[0], +p[1] || 0, 0);
        if (target < now) target.setDate(target.getDate() + 1);   // time-of-day → same clock time tomorrow, across DST too
      }
      c._nyxTarget = target;tickCountdown(c);
      const iv = setInterval(() => {
        tickCountdown(c);
        if (!c._nyxDone && c._nyxTarget - new Date() <= 0) {   // fire once when it hits zero
          c._nyxDone = true; clearInterval(iv);
          c.classList.add('nyx-countdown-done');
          c.dispatchEvent(new CustomEvent('nyx:countdown-done', { bubbles: true }));
        }
      }, 1000);
      onTeardown(c, () => clearInterval(iv));                    // a far-future target ticks forever otherwise
    });
  }

  /* ---------- zakat / quick calculator ---------- */
  function initZakat(root) {
    $$('.nyx-zakat', root).filter(z => !z._nyxZ).forEach(z => {
      z._nyxZ = true;
      const amt = z.querySelector('.nyx-zakat-amount'), out = z.querySelector('.nyx-zakat-result');
      const rate = (parseFloat(z.getAttribute('data-rate')) || 2.5) / 100;
      const nisab = parseFloat(z.getAttribute('data-nisab')) || 0;   // threshold below which no zakat is due
      const grp = amt && amt.closest('.nyx-input-group');
      if (out) out.setAttribute('aria-live', 'polite');
      function calc() {
        if (!amt) return;
        /* string input → keep digits + a single decimal point only */
        const raw = latinDigits(amt.value).replace(/٫/g, '.').replace(/[^\d.]/g, ''), dot = raw.indexOf('.') + 1;
        const clean = dot ? raw.slice(0, dot) + raw.slice(dot).replace(/\./g, '') : raw;
        if (clean !== amt.value) amt.value = clean;
        const invalid = amt.value !== '' && isNaN(parseFloat(amt.value));
        if (grp) grp.classList.toggle('nyx-invalid', invalid);
        const v = parseFloat(amt.value) || 0;
        const below = nisab > 0 && v < nisab;                       // zakat is owed only at/above nisab
        z.classList.toggle('nyx-below-nisab', below);
        const due = below ? 0 : v * rate;
        if (out) out.textContent = due.toLocaleString(undefined, { maximumFractionDigits: 2 });
      }
      if (amt) { listen(amt, 'input', calc); calc(); }
    });
  }

  /* ---------- qibla compass ---------- */
  /* ZATCA (Saudi) e-invoice QR payload — TLV-encode the 5 phase-1 tags, Base64. Feed the result to any QR renderer. */
  function zatcaQR(o) {
    o = o || {};
    const fields = [o.seller || '', o.vatNumber || '', o.timestamp || '', String(o.total != null ? o.total : ''), String(o.vatTotal != null ? o.vatTotal : '')];
    function utf8(str) {
      if (typeof TextEncoder !== 'undefined') return Array.prototype.slice.call(new TextEncoder().encode(str));
      const out = [], s = unescape(encodeURIComponent(str)); for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i)); return out;
    }
    const bytes = [], TAGS = ['seller', 'vatNumber', 'timestamp', 'total', 'vatTotal'];
    fields.forEach((v, i) => {
      const vb = utf8(v);
      // TLV length is a single byte. Arabic is 2 bytes/char, so a ~128-character legal
      // entity name overflows it — which used to push >255 into the array and surface as an
      // opaque "Invalid character" DOMException from btoa. Name the field instead. Never
      // truncate: silently shortening a seller name on a tax document is worse than failing.
      if (vb.length > 255) {
        throw new RangeError('zatcaQR: ' + TAGS[i] + ' is ' + vb.length +
          ' UTF-8 bytes; the ZATCA TLV length field is a single byte (max 255).');
      }
      bytes.push(i + 1, vb.length);                               // tag (1-5), length, value
      for (let j = 0; j < vb.length; j++) bytes.push(vb[j]);
    });
    let bin = ''; for (let k = 0; k < bytes.length; k++) bin += String.fromCharCode(bytes[k]);
    return (typeof btoa !== 'undefined') ? btoa(bin) : bin;
  }
  function qiblaBearing(lat, lng) {                             // initial great-circle bearing to the Kaaba (21.4225°N, 39.8262°E)
    const KLA = 21.4225 * Math.PI / 180, KLO = 39.8262 * Math.PI / 180, la = lat * Math.PI / 180, dLo = KLO - lng * Math.PI / 180;
    const y = Math.sin(dLo) * Math.cos(KLA), x = Math.cos(la) * Math.sin(KLA) - Math.sin(la) * Math.cos(KLA) * Math.cos(dLo);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  function initQibla(root) {
    $$('.nyx-qibla[data-nyx-qibla], .nyx-qibla[data-coords]', root).filter(q => !q._nyxQ).forEach(q => {
      q._nyxQ = true;
      let deg;
      const coords = q.getAttribute('data-coords');
      if (coords) { const p = coords.split(',').map(parseFloat); if (p.length === 2 && !isNaN(p[0]) && !isNaN(p[1])) deg = qiblaBearing(p[0], p[1]); }
      if (deg == null) deg = parseFloat(q.getAttribute('data-nyx-qibla')) || 0;
      deg = Math.round(deg * 10) / 10;
      const n = q.querySelector('.needle');if (n) n.style.transform = 'rotate(' + deg + 'deg)';
      if (!q.getAttribute('aria-label')) q.setAttribute('aria-label', 'Qibla direction ' + Math.round(deg) + '° from north');
    });
  }

  /* ---------- national ID / Iqama input — digits-only mask + KSA validity ---------- */
  /* Saudi national ID is 10 digits; first digit 1 = citizen (مواطن), 2 = resident/Iqama (مقيم). */
  function luhnValid(s) {                                       // Saudi national ID carries a Luhn (mod-10) check digit
    let sum = 0, alt = false;
    for (let i = s.length - 1; i >= 0; i--) { let d = +s[i]; if (alt) { d *= 2; if (d > 9) d -= 9; } sum += d; alt = !alt; }
    return sum % 10 === 0;
  }
  function initIdInput(root) {
    $$('.nyx-id-input', root).filter(w => !w._nyxId).forEach(w => {
      w._nyxId = true;
      const inp = w.querySelector('input'); if (!inp) return;
      inp.setAttribute('dir', 'ltr'); inp.setAttribute('inputmode', 'numeric');   // ID digits stay LTR even on RTL pages
      const tag = w.querySelector('.nyx-id-type');
      function check(commit) {
        const d = latinDigits(inp.value).replace(/\D/g, '').slice(0, 10);
        if (d !== inp.value) inp.value = d;                       // keep digits only, cap at 10
        const kind = d.charAt(0) === '1' ? 'citizen' : d.charAt(0) === '2' ? 'resident' : '';
        if (tag) { tag.textContent = kind === 'citizen' ? 'مواطن' : kind === 'resident' ? 'مقيم' : ''; tag.setAttribute('data-kind', kind); }
        const ok = /^[12]\d{9}$/.test(d) && luhnValid(d);           // format + checksum (not format alone)
        const bad = !ok && d.length > 0 && (commit || d.length >= 10);
        w.classList.toggle('is-valid', ok);
        w.classList.toggle('is-invalid', bad);
        inp.setAttribute('aria-invalid', bad ? 'true' : 'false');
      }
      listen(inp, 'input', () => { check(false); });
      listen(inp, 'blur', () => { check(true); });
      check(false);
    });
  }

  /* ---------- Hijri ⇄ Gregorian — Umm al-Qura via Intl (zero-data, official),
     with a tabular (Kuwaiti) fallback when the islamic-umalqura calendar is absent. ---------- */
  const HIJRI_MONTHS = ['محرّم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة', 'رجب', 'شعبان', 'رمضان', 'شوّال', 'ذو القعدة', 'ذو الحجّة'];
  const _HEPOCH = 1948439.5;
  function _gToJD(y, m, d) { const a = Math.floor((14 - m) / 12), yy = y + 4800 - a, mm = m + 12 * a - 3; return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045; }
  function _jdToG(jd) { const a = jd + 32044, b = Math.floor((4 * a + 3) / 146097), c = a - Math.floor(146097 * b / 4), e2 = Math.floor((4 * c + 3) / 1461), e = c - Math.floor(1461 * e2 / 4), m = Math.floor((5 * e + 2) / 153); return { y: 100 * b + e2 - 4800 + Math.floor(m / 10), m: m + 3 - 12 * Math.floor(m / 10), d: e - Math.floor((153 * m + 2) / 5) + 1 }; }
  function _isToJD(y, m, d) { return d + Math.ceil(29.5 * (m - 1)) + (y - 1) * 354 + Math.floor((3 + 11 * y) / 30) + _HEPOCH - 1; }
  function _jdToIs(jd) { jd = Math.floor(jd) + 0.5; const y = Math.floor((30 * (jd - _HEPOCH) + 10646) / 10631); const m = Math.min(12, Math.ceil((jd - (29 + _isToJD(y, 1, 1))) / 29.5) + 1); return { y, m, d: (jd - _isToJD(y, m, 1)) + 1 }; }
  function _intlHijri(date) {
    try {
      const p = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' }).formatToParts(date);
      const o = {}; for (let i = 0; i < p.length; i++) if (p[i].type !== 'literal') o[p[i].type] = +p[i].value;
      return (o.year && o.month && o.day) ? { y: o.year, m: o.month, d: o.day } : null;
    } catch (e) { return null; }
  }
  /* Gregorian → Hijri. Pass a Date, or (year, month 1-12, day). Returns {y,m,d,month}. */
  function toHijri(y, m, d) {
    const date = y instanceof Date ? new Date(Date.UTC(y.getFullYear(), y.getMonth(), y.getDate())) : new Date(Date.UTC(y, m - 1, d));
    const h = _intlHijri(date) || _jdToIs(_gToJD(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()) - 0.5);                                   // the civil day starts half a day before its noon JD
    h.month = HIJRI_MONTHS[h.m - 1];
    return h;
  }
  /* Hijri → Gregorian Date (UTC). Tabular seed, refined to official Umm al-Qura when Intl is present. */
  function fromHijri(hy, hm, hd) {
    const s = _jdToG(Math.floor(_isToJD(hy, hm, hd) + 0.5)), dt = new Date(Date.UTC(s.y, s.m - 1, s.d));
    if (_intlHijri(dt)) {
      // Converge the tabular seed onto the Umm al-Qura calendar. Two things matter here:
      // the mean Hijri year is 354.367 days (354 drifts), and across a year rollover the
      // correction can round to exactly 0 — e.g. 30/12/1443 → 1/1/1444 gives -0.17. A zero
      // step stalls the loop, which used to return the seed date silently and put every
      // 1 Muharram one day early.
      for (let i = 0; i < 8; i++) {
        const h = _intlHijri(dt);
        if (h.y === hy && h.m === hm && h.d === hd) break;
        let step = Math.round((h.y - hy) * 354.367 + (h.m - hm) * 29.53 + (h.d - hd));
        if (step === 0) step = (h.y > hy || (h.y === hy && (h.m > hm || (h.m === hm && h.d > hd)))) ? 1 : -1;
        dt.setUTCDate(dt.getUTCDate() - step);
      }
    }
    return dt;
  }
  /* "15 رمضان 1447 هـ". input = Date or {y,m,d}. opts.numerals === 'arab' for Arabic-Indic digits. */
  function formatHijri(input, opts) {
    const h = input instanceof Date ? toHijri(input) : input;
    const s = h.d + ' ' + (h.month || HIJRI_MONTHS[h.m - 1]) + ' ' + h.y + ' هـ';
    return (opts && opts.numerals === 'arab') ? toArabicNumerals(s) : s;
  }
  function _pad(n) { return (n < 10 ? '0' : '') + n; }
  function initHijri(root) {
    /* one-attribute display: fill an element with today's Hijri date */
    $$('[data-nyx-hijri-today]', root).filter(e => !e._nyxHT).forEach(e => {
      e._nyxHT = true;
      e.textContent = formatHijri(new Date(), { numerals: wantsArab(e) ? 'arab' : null });
    });
    /* interactive bidirectional converter */
    $$('[data-nyx-hijri]', root).filter(w => !w._nyxHC).forEach(w => {
      w._nyxHC = true;
      const greg = w.querySelector('.nyx-hc-greg'), hd = w.querySelector('.nyx-hc-hd'), hm = w.querySelector('.nyx-hc-hm'), hy = w.querySelector('.nyx-hc-hy'), out = w.querySelector('[data-hijri-text]');
      if (hm && !hm.options.length) HIJRI_MONTHS.forEach((n, i) => { const o = doc.createElement('option'); o.value = i + 1; o.textContent = (i + 1) + ' · ' + n; hm.appendChild(o); });
      function showOut(h) { if (out) out.textContent = formatHijri(h, { numerals: 'arab' }); }
      function fromGreg() {
        if (!greg || !greg.value) return;
        const p = greg.value.split('-'), h = toHijri(+p[0], +p[1], +p[2]);
        if (hd) hd.value = h.d; if (hm) hm.value = h.m; if (hy) hy.value = h.y;
        showOut(h);
      }
      function fromHij() {
        if (!hy || !hd || !hm) return;
        const y = +hy.value, m = +hm.value, d = +hd.value; if (!y || !m || !d) return;
        const dt = fromHijri(y, m, d);
        if (greg) greg.value = dt.getUTCFullYear() + '-' + _pad(dt.getUTCMonth() + 1) + '-' + _pad(dt.getUTCDate());
        showOut({ y, m, d });
      }
      if (greg) listen(greg, 'change', fromGreg);
      [hd, hm, hy].forEach(f => { if (f) listen(f, 'change', fromHij); });
      if (greg && !greg.value) { const t = new Date(); greg.value = t.getFullYear() + '-' + _pad(t.getMonth() + 1) + '-' + _pad(t.getDate()); }
      fromGreg();
    });
  }

  /* ---------- tabs ARIA (roles + roving tabindex) ---------- */
  function initTabs(root) {
    $$('[data-nyx-tabs]', root).filter(g => !g._nyxTabs).forEach(g => {
      g._nyxTabs = true; g.setAttribute('role', 'tablist');
      const tabs = $$('[data-nyx-tab]', g), panels = groupPanels(g);
      tabs.forEach(t => {
        t.setAttribute('role', 'tab');
        const on = t.classList.contains('active');
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.setAttribute('tabindex', on ? '0' : '-1');
        const key = t.getAttribute('data-nyx-tab'), panel = panels.find(p => p.getAttribute('data-nyx-panel') === key);
        if (panel) { panel.setAttribute('role', 'tabpanel'); panel.setAttribute('tabindex', '0'); }
      });
      if (g.hasAttribute('data-hash') && location.hash) {       // deep-link: activate tab from #hash
        let hash = location.hash.slice(1); try { hash = decodeURIComponent(hash); } catch (e) {}   // Arabic keys arrive percent-encoded
        const hit = tabs.find(t => t.getAttribute('data-nyx-tab') === hash);
        if (hit) activateTab(hit);
      }
    });
  }

  /* ---------- hierarchy: collapsible tree + Miller columns ---------- */
  function initHierarchy(root) {
    $$('.nyx-hierarchy li', root).forEach(li => {
      const node = li.querySelector(':scope > .nyx-hierarchy-node');
      const kids = li.querySelector(':scope > ul');
      if (node && kids && !node._nyxH) {
        node._nyxH = true; node.classList.add('has-kids');
        const car = doc.createElement('span'); car.className = 'caret'; car.textContent = '▸';
        node.insertBefore(car, node.firstChild);
        onTeardown(node, () => car.remove());
      }
    });
  }
  function hcolSelect(item) {
    const col = item.closest('.nyx-hcol'), wrap = item.closest('.nyx-hierarchy-cols');
    if (!col || !wrap) return;
    $$('.nyx-hitem', col).forEach(x => { x.classList.toggle('active', x === item); });
    const cols = $$('.nyx-hcol', wrap), idx = cols.indexOf(col);
    cols.forEach((c, n) => { if (n > idx) c.hidden = true; });
    const tgt = item.getAttribute('data-nyx-hcol');
    if (tgt) { const t = $(tgt, wrap); if (t) t.hidden = false; }
  }

  /* ---------- prayer times: highlight the next prayer from the clock ---------- */
  function initPrayerTimes(root) {
    $$('.nyx-prayer-times[data-nyx-prayers]', root).forEach(wrap => {
      if (wrap._nyxP) return; wrap._nyxP = true;
      const items = $$('.nyx-prayer', wrap);
      function update() {
        // re-pick the next prayer as time passes (was computed once and went stale)
        const now = new Date();

        const cur = now.getHours() * 60 + now.getMinutes();
        let pick = null;
        items.forEach(p => {
          const t = p.getAttribute('data-time'); if (!t) return;
          const pm = (+t.split(':')[0]) * 60 + (+t.split(':')[1]);
          if (pm >= cur && !pick) pick = p;
        });
        if (!pick && items.length) pick = items[0];
        items.forEach(p => {
          const on = p === pick;
          p.classList.toggle('next', on);
          if (on) p.setAttribute('aria-current', 'true'); else p.removeAttribute('aria-current');
        });
      }
      update();
      const iv = setInterval(update, 30000);
      onTeardown(wrap, () => clearInterval(iv));                 // a 30s timer pinning a detached node otherwise
    });
  }

  /* images */
  function initImage(root) {
    $$('.nyx-image[data-loaded="false"] img', root).forEach(img => {
      const wrap = img.closest('.nyx-image');
      if (!wrap) return;
      function onL() { wrap.setAttribute('data-loaded', 'true'); }
      if (img.complete) { onL(); return; }
      if ('loading' in HTMLImageElement.prototype) {
        listen(img, 'load', onL);
      } else {
        if (window.IntersectionObserver) {
          const io = new IntersectionObserver((es, ob) => {
            es.forEach(e => { if (e.isIntersecting) { img.src = img.src; ob.disconnect(); } });
          });
          io.observe(img);
        }
        listen(img, 'load', onL);
      }
    });
  }
  /* nav */
  function initNav(root) {
    $$('.nyx-nav .nav-toggle', root).forEach(btn => {
      if (btn._nyxNavInit) return;
      btn._nyxNavInit = true;
      const nav = btn.closest('.nyx-nav');
      if (!nav) return;
      const menu = nav.querySelector('.nav-links');
      listen(btn, 'click', () => {
        const open = nav.getAttribute('data-open') === 'true';
        nav.setAttribute('data-open', !open ? 'true' : 'false');
        btn.setAttribute('aria-expanded', !open ? 'true' : 'false');
        if (!open && menu) { const a = menu.querySelector('a'); if(a) a.focus(); }
      });
      listen(nav, 'keydown', e => {
        if (e.key === 'Escape' && nav.getAttribute('data-open') === 'true') {
          nav.setAttribute('data-open', 'false');
          btn.setAttribute('aria-expanded', 'false');
          btn.focus();
        }
      });
    });
  }
  /* ---------- dynamic sliding indicator for pills / segmented ---------- */
  function initSliderNav(root) {
    $$('[data-nyx-slider-nav]', root).filter(nav => !nav._nyxSlNav).forEach(nav => {
      nav._nyxSlNav = true;
      const ind = doc.createElement('span'); ind.className = 'nyx-nav-indicator';
      nav.appendChild(ind);
      onTeardown(nav, () => ind.remove());

      function update(target) {
        if (!target) {
          ind.style.opacity = '0';
          return;
        }
        ind.style.left = target.offsetLeft + 'px';
        ind.style.width = target.offsetWidth + 'px';
        ind.style.top = target.offsetTop + 'px';
        ind.style.height = target.offsetHeight + 'px';
        ind.style.opacity = '1';
      }

      let active = nav.querySelector('.active');
      if (active) update(active);
      listen(window, 'resize', () => { update(nav.querySelector('.active')); }, { passive: true }, nav);   // it is placed in px

      const selector = nav.getAttribute('data-nyx-slider-nav') || '.nyx-tab, .nyx-btn, .nyx-nav-link, a';
      const items = $$(selector, nav);
      items.forEach(it => {
        listen(it, 'mouseenter', () => { update(it); });
        listen(it, 'click', () => {
          setTimeout(() => {
            active = nav.querySelector('.active') || it;
            update(active);
          }, 0);
        });
      });

      listen(nav, 'mouseleave', () => {
        active = nav.querySelector('.active');
        update(active);
      });

      listen(nav, 'change', e => {
        if (e.target && e.target.matches('input[type="radio"]')) {
          const label = e.target.closest('label') || e.target.parentElement;
          if (label) {
            $$(selector, nav).forEach(lbl => { lbl.classList.remove('active'); });
            label.classList.add('active');
            update(label);
          }
        }
      });
    });
  }

  /* ---------- password strength meter ---------- */
  function initPasswordStrength(root) {
    $$('.nyx-password-wrapper', root).filter(w => !w._nyxPass).forEach(w => {
      w._nyxPass = true;
      const inp = w.querySelector('input[type="password"]');
      const fill = w.querySelector('.nyx-strength-fill');
      const txt = w.querySelector('.nyx-strength-text');
      if (!inp || !fill) return;
      if (txt) txt.setAttribute('aria-live', 'polite');

      const isRtl = doc.documentElement.getAttribute('dir') === 'rtl';
      const labels = isRtl
        ? ['ضعيف جداً', 'ضعيف', 'متوسط', 'قوي', 'قوي جداً']
        : ['Very Weak', 'Weak', 'Medium', 'Strong', 'Very Strong'];

      listen(inp, 'input', () => {
        const val = inp.value;
        let score = 0;
        if (val.length >= 8) score++;
        if (/[A-Z]/.test(val)) score++;
        if (/[0-9]/.test(val)) score++;
        if (/[^A-Za-z0-9]/.test(val)) score++;

        fill.className = 'nyx-strength-fill';
        fill.style.width = '';                                   // the inline 0% below outranks every strength class
        if (val.length === 0) {
          fill.style.width = '0%';
          if (txt) txt.textContent = '';
          return;
        }

        fill.classList.add('strength-' + score);
        if (txt) txt.textContent = labels[score];
      });
    });
  }

  /* ---------- magnetic hover pull ---------- */
  function initMagnetic(root) {
    if (prefersReducedMotion()) return;
    $$('.nyx-magnetic', root).filter(m => !m._nyxMag).forEach(m => {
      m._nyxMag = true;
      listen(m, 'mousemove', e => {
        const rect = m.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = e.clientX - cx;
        const dy = e.clientY - cy;
        m.style.transform = 'translate(' + (dx * 0.3).toFixed(1) + 'px, ' + (dy * 0.3).toFixed(1) + 'px)';
      });
      listen(m, 'mouseleave', () => {
        m.style.transform = 'translate(0, 0)';
      });
    });
  }

  /* ---------- luminous cursor follower ---------- */
  function initCursorFollower(root) {
    const fol = doc.querySelector('.nyx-cursor-follower');
    if (!fol || fol._nyxFol || prefersReducedMotion()) return;
    fol._nyxFol = true;
    listen(doc, 'mousemove', e => {
      fol.style.left = e.clientX + 'px';
      fol.style.top = e.clientY + 'px';
      fol.style.opacity = '1';
    }, undefined, fol);
    listen(doc, 'mouseleave', () => {
      fol.style.opacity = '0';
    }, undefined, fol);
  }

  /* ---------- 3D tilt card ---------- */
  function initTilt(root) {
    if (prefersReducedMotion()) return;
    $$('.nyx-tilt', root).filter(el => !el._nyxTilt).forEach(el => {
      el._nyxTilt = true;
      const strength = parseFloat(el.dataset.nyxTiltStrength) || 15;
      listen(el, 'mousemove', e => {
        const rect = el.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width  - 0.5;  /* -0.5 → +0.5 */
        const y = (e.clientY - rect.top)  / rect.height - 0.5;
        el.style.transform = 'perspective(800px) rotateX(' + (-y * strength).toFixed(2) + 'deg) rotateY(' + (x * strength).toFixed(2) + 'deg)';
      });
      listen(el, 'mouseleave', () => {
        el.style.transform = 'perspective(800px) rotateX(0deg) rotateY(0deg)';
      });
    });
  }

  /* ---------- scroll-triggered animated counter ---------- */
  function initCounter(root) {
    const els = $$('[data-nyx-count]', root).filter(el => !el._nyxCount);
    if (!els.length || !('IntersectionObserver' in window)) return;   // the authored number stays
    const io = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        io.unobserve(el);
        el.setAttribute('data-nyx-count-done', '');
        const target  = parseFloat(el.dataset.nyxCount)  || 0;
        const suffix  = el.dataset.nyxSuffix  || '';
        const prefix  = el.dataset.nyxPrefix  || '';
        const decimals = parseInt(el.dataset.nyxDecimals, 10) || 0;
        const duration = parseInt(el.dataset.nyxDuration, 10) || 1800;
        if (prefersReducedMotion()) { el.textContent = prefix + target.toFixed(decimals) + suffix; return; }
        const start = 0;
        let startTime = null;
        function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
        function step(ts) {
          if (!startTime) startTime = ts;
          const progress = Math.min((ts - startTime) / duration, 1);
          const value = start + easeOut(progress) * (target - start);
          el.textContent = prefix + value.toFixed(decimals) + suffix;
          if (progress < 1) requestAnimationFrame(step);
          else el.textContent = prefix + target.toFixed(decimals) + suffix;
        }
        requestAnimationFrame(step);
      });
    }, { threshold: 0.3 });
    els.forEach(el => {
      el._nyxCount = true;
      el.textContent = (el.dataset.nyxPrefix || '') + '0' + (el.dataset.nyxSuffix || '');
      io.observe(el);
      onTeardown(el, () => io.unobserve(el));
    });
  }

  /* ---------- typewriter effect ---------- */
  function initTypewriter(root) {
    $$('.nyx-typewriter', root).filter(el => !el._nyxTW).forEach(el => {
      el._nyxTW = true;
      const text  = el.dataset.nyxText || el.textContent.trim();
      const speed = parseInt(el.dataset.nyxSpeed, 10) || 60;
      const loop  = el.hasAttribute('data-nyx-loop');
      if (prefersReducedMotion() || !('IntersectionObserver' in window)) { el.textContent = text; el.classList.add('nyx-typing-done'); return; }
      el.textContent = '';
      // Type by code point: indexing a string by UTF-16 unit splits astral characters, so
      // an emoji rendered as a lone surrogate (a � box) for one frame before repairing.
      const chars = Array.from(text);
      let i = 0, timer = null, stopped = false;
      const wait = (fn, ms) => { timer = setTimeout(fn, ms); };
      function type() {
        if (stopped) return;
        if (i < chars.length) {
          el.textContent += chars[i++];
          wait(type, speed);
        } else {
          el.classList.add('nyx-typing-done');
          if (loop) wait(() => {
            el.textContent = '';
            el.classList.remove('nyx-typing-done');
            i = 0;
            wait(type, 600);
          }, 2200);
        }
      }
      /* Start on scroll-into-view */
      const io = new IntersectionObserver(entries => {
        if (entries[0].isIntersecting) { io.disconnect(); type(); }
      }, { threshold: 0.5 });
      io.observe(el);
      // A looping typewriter never stops on its own: the chain kept appending to a detached
      // node forever once the element was removed.
      onTeardown(el, () => { stopped = true; if (timer) clearTimeout(timer); io.disconnect(); el.textContent = text; });   // never leave half a word
    });
  }

  /* ---------- init (idempotent) ---------- */
  // Every behaviour runs in isolation: markup missing a control it expects must not be able
  // to abort the ~40 behaviours registered after it. Each step is retried on the next init().
  const INIT_STEPS = [
    function spy(root) { $$('[data-nyx-spy]', root).forEach(initSpy); },
    function sortable(root) { $$('.nyx-table-sortable', root).forEach(initSortable); },
    initReveal, initSquares, initCarousel, initAccordion, initDisclosure, initTriggers,
    initPalette, initSlider, initRange, initKanban, initCalendar, initCompare, initSplitter, initToggleGroup, initLightbox,
    initVideoFacade, initNumerals, initHierarchy, initPrayerTimes, initCombobox, initCharts,
    initMultiselect, initDatepicker, initCountdown, initZakat, initQibla, initIdInput,
    initHijri, initImage, initNav, initTabs, initSliderNav, initPasswordStrength,
    initMagnetic, initCursorFollower, initTilt, initCounter, initTypewriter, initStepper,
    initWatermark, initColorPicker, initSplit, initAffix,
  ];

  function init(root) {
    if (!hasDOM) return;                                        // SSR / Node: nothing to wire up
    root = root || doc;
    for (let i = 0; i < INIT_STEPS.length; i++) {
      try { INIT_STEPS[i](root); }
      catch (e) { try { console.error('[nyx] behaviour failed: ' + (INIT_STEPS[i].name || i), e); } catch (_) {} }
    }
    syncBackTop();
  }
  if (hasDOM) window.addEventListener('scroll', syncBackTop, { passive: true });
  doc.addEventListener('mousemove', e => {
    const shiny = targetOf(e).closest('.nyx-shiny-btn, .nyx-shiny-card');
    if (shiny) {
      const rect = shiny.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      shiny.style.setProperty('--nyx-shiny-x', x + 'px');
      shiny.style.setProperty('--nyx-shiny-y', y + 'px');
    }
  });
  /* right-click context menus */
  doc.addEventListener('contextmenu', e => {
    const host = targetOf(e).closest('[data-nyx-contextmenu]'); if (!host) return;
    const menu = el(host.getAttribute('data-nyx-contextmenu')); if (!menu) return;
    e.preventDefault();
    $$('.nyx-context-menu.open').forEach(m => { m.classList.remove('open'); });
    const vw = doc.documentElement.clientWidth, vh = doc.documentElement.clientHeight;
    menu.classList.add('open');                                  // it is display:none until now, so measure after
    menu.style.left = Math.max(8, Math.min(e.clientX, vw - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(e.clientY, vh - menu.offsetHeight - 8)) + 'px';
    const fi = menu.querySelector('.nyx-dropdown-item'); if (fi) setTimeout(() => { fi.focus(); }, 20);
  });
  if (hasDOM) {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => { init(); });
    else init();
  }

  return {
    version: '1.3.0',
    init, destroy, toast,
    openModal, openDrawer, close, closeAll,
    togglePopover, openCommandPalette, closeCommandPalette,
    showTab: (t) => { const b = el(t); if (b) activateTab(b); },
    toggleCollapse: (t) => { const x = el(t); if (x) toggleCollapse(x); },
    toggleDropdown: (t) => { const x = el(t); if (x) toggleDropdown(x); },
    getInstance, getOrCreateInstance, carousel, position,
    tour: tourStart,
    setTheme, toggleTheme, setDir, toggleDir, setAccent,
    toArabicNumerals, progress,
    toHijri, fromHijri, formatHijri, qiblaBearing, zatcaQR,
    snackbar, confirm: confirmDialog
  };
});
