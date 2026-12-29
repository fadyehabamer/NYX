/* Home page behaviour: scroll animation, the pinned story, live demos,
   count-up, donut legend, theme customizer and GitHub stars. */
(function () {
  'use strict';
  var root = document.documentElement;
  var ar = root.lang === 'ar';
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var canWatch = 'IntersectionObserver' in window;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  var clamp = function (n) { return n < 0 ? 0 : n > 1 ? 1 : n; };

  /* ---------- reveal on scroll ---------- */
  if (canWatch && !reduce) {
    var targets = $$('.lp-head, .install > *, .faq > *, .closing > *, .lp .lines > *, .cmp-table tbody');
    targets.forEach(function (el) {
      el.classList.add('rv');
      if (el.parentNode.classList.contains('lines')) el.style.setProperty('--i', [].indexOf.call(el.parentNode.children, el) % 4);
    });
    root.classList.add('motion');
    var seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); seen.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -12% 0px', threshold: .05 });
    targets.forEach(function (el) { seen.observe(el); });
  }

  /* ---------- hero preview: the two values in the code bar turn a real dashboard ---------- */
  var hero = $('.hero'), app = $('#hero-app');
  if (hero && app) (function () {
    var dirBtn = $('[data-turn="dir"]', hero), themeBtn = $('[data-turn="theme"]', hero);
    var movers = $$('[data-flip]', app), touched = false;
    var pageTheme = function () { return root.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; };
    var dir, theme;

    /* centre of an element inside the preview, from layout only, so scaling does not affect it */
    function centre(el) {
      var x = el.offsetWidth / 2;
      while (el && el !== app) { x += el.offsetLeft; el = el.offsetParent; }
      return x;
    }
    var parents = movers.map(function (m) { return movers.indexOf(m.parentElement.closest('[data-flip]')); });

    function label(btn, value, other, name) {
      btn.textContent = '"' + value + '"';
      btn.setAttribute('aria-label', ar ? name + '‏: ' + value + '. بدّل إلى ' + other : name + ': ' + value + '. Switch to ' + other);
    }
    function flash(btn) { btn.classList.add('hot'); setTimeout(function () { btn.classList.remove('hot'); }, 700); }

    function setDir(d, animate) {
      if (d === dir) return;
      var move = animate && !reduce && app.animate, from = move ? movers.map(centre) : null;
      dir = d;
      app.setAttribute('dir', d);
      app.setAttribute('lang', d === 'rtl' ? 'ar' : 'en');
      $$('[data-en]', app).forEach(function (t) { t.textContent = t.getAttribute(d === 'rtl' ? 'data-ar' : 'data-en'); });
      label(dirBtn, d, d === 'rtl' ? 'ltr' : 'rtl', 'dir');
      if (!move) return;
      flash(dirBtn);
      var gap = movers.map(function (m, i) { return from[i] - centre(m); });
      movers.forEach(function (m, i) {
        var dx = gap[i] - (parents[i] < 0 ? 0 : gap[parents[i]]);   /* the parent already carries its share */
        m.animate([{ transform: 'translateX(' + dx + 'px)' }, { transform: 'none' }], { duration: 900, delay: i * 8, easing: 'cubic-bezier(.7,0,.15,1)', fill: 'backwards' });
      });
      $$('[data-en]', app).forEach(function (t) { t.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 450, delay: 300, fill: 'backwards' }); });
    }
    function setTheme(t, own) {
      theme = t;
      app.classList.remove('scope-dark', 'scope-light');
      if (own) { app.classList.add('scope-' + t); flash(themeBtn); }
      label(themeBtn, t, t === 'dark' ? 'light' : 'dark', 'data-theme');
    }

    dirBtn.addEventListener('click', function () { touched = true; setDir(dir === 'rtl' ? 'ltr' : 'rtl', true); });
    themeBtn.addEventListener('click', function () { touched = true; setTheme(theme === 'dark' ? 'light' : 'dark', true); });
    /* switching the page theme takes the preview with it */
    if ('MutationObserver' in window) new MutationObserver(function () { setTheme(pageTheme(), false); }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    setTheme(pageTheme(), false);

    if (reduce || !canWatch) { setDir(ar ? 'rtl' : 'ltr', false); return; }
    /* start in English and turn once, when enough of the preview is on screen */
    setDir('ltr', false);
    var once = new IntersectionObserver(function (es) {
      if (!es.some(function (e) { return e.isIntersecting; })) return;
      once.disconnect();
      setTimeout(function () { if (!touched) setDir('rtl', true); }, 1600);
    }, { threshold: .2 });
    once.observe(app);
  })();

  /* ---------- the story: one card, four attributes ---------- */
  var story = $('#story'), stage = $('#story-stage');
  var STEPS = [
    { dir: 'ltr', theme: 'dark', accent: '' },
    { dir: 'rtl', theme: 'dark', accent: '' },
    { dir: 'rtl', theme: 'light', accent: '' },
    { dir: 'rtl', theme: 'light', accent: '#2563eb' }
  ];
  var step = -1, stepBtns = $$('.story-step', story), codeRows = $$('.story-code [data-row]', story);

  function applyStep(i) {
    var s = STEPS[i], movers = $$('[data-flip]', stage), animate = step >= 0 && !reduce && stage.animate;
    var turned = stage.getAttribute('dir') !== s.dir;
    var from = animate && turned ? movers.map(function (m) { return m.getBoundingClientRect(); }) : null;

    stage.setAttribute('dir', s.dir);
    stage.setAttribute('lang', s.dir === 'rtl' ? 'ar' : 'en');
    stage.className = 'story-stage demo scope-' + s.theme;
    if (s.accent) stage.style.setProperty('--nyx-accent', s.accent); else stage.style.removeProperty('--nyx-accent');
    $$('[data-en]', stage).forEach(function (t) { t.textContent = t.getAttribute(s.dir === 'rtl' ? 'data-ar' : 'data-en'); });

    /* every piece travels from its old side to its mirrored one */
    if (from) movers.forEach(function (m, k) {
      var to = m.getBoundingClientRect(), dx = from[k].left - to.left;
      if (m.getAttribute('data-flip') === 'end') dx = from[k].right - to.right;
      m.animate([{ transform: 'translateX(' + dx + 'px)' }, { transform: 'none' }], { duration: 700, delay: k * 30, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' });
    });

    $('[data-v="dir"]', story).textContent = s.dir;
    $('[data-v="theme"]', story).textContent = s.theme;
    $('[data-v="accent"]', story).textContent = s.accent || '#0b8577';
    codeRows.forEach(function (r) { r.classList.toggle('hot', +r.getAttribute('data-row') === i); });
    stepBtns.forEach(function (b, k) { b.classList.toggle('on', k === i); if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
    step = i;
  }
  function storyTravel() { return story.offsetHeight - $('.story-pin', story).offsetHeight; }   /* 0 when the story is not pinned */
  if (story) {
    applyStep(0);
    stepBtns.forEach(function (b, i) {
      b.addEventListener('click', function () {
        var travel = storyTravel();
        if (travel < 200) { applyStep(i); return; }
        var top = story.getBoundingClientRect().top + window.pageYOffset - (parseInt(getComputedStyle($('.story-pin', story)).top, 10) || 0);
        window.scrollTo({ top: top + travel * (i + .4) / STEPS.length, behavior: reduce ? 'auto' : 'smooth' });
      });
    });
  }

  /* ---------- scroll-linked values: --p runs 0 to 1 ---------- */
  var frame = $('.app-stage'), rows = $$('.strip-row'), strip = $('.strip'), queued = false;
  function onScroll() {
    queued = false;
    var vh = window.innerHeight, r;
    if (!reduce) {
      if (frame) { r = frame.getBoundingClientRect(); if (r.bottom > -200) frame.style.setProperty('--p', clamp((vh - r.top) / (vh * .75)).toFixed(4)); }
      if (strip) {
        r = strip.getBoundingClientRect();
        if (r.bottom > -100 && r.top < vh + 100) { var p = clamp((vh - r.top) / (vh + r.height)).toFixed(4); rows.forEach(function (x) { x.style.setProperty('--p', p); }); }
      }
    }
    if (story) {
      var travel = storyTravel();
      if (travel >= 200) {
        r = story.getBoundingClientRect();
        var top = parseInt(getComputedStyle($('.story-pin', story)).top, 10) || 0;
        var t = clamp((top - r.top) / travel) * STEPS.length, i = Math.min(STEPS.length - 1, Math.floor(t));
        if (i !== step) applyStep(i);
        stepBtns.forEach(function (b, k) { b.style.setProperty('--fill', clamp(t - k).toFixed(3)); });
      } else stepBtns.forEach(function (b, k) { b.style.setProperty('--fill', k === step ? 1 : 0); });
    }
  }
  function queue() { if (!queued) { queued = true; requestAnimationFrame(onScroll); } }
  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', queue);
  onScroll();

  /* ---------- buttons that run the real runtime ---------- */
  var MSG = ar
    ? { copied: 'تم النسخ: npm install nyx-css', saved: 'تم حفظ التغييرات', sent: 'تم إرسال الدعوة', ask: 'حذف هذا الملف؟', yes: 'حذف', no: 'إلغاء', gone: 'تم حذف الملف' }
    : { copied: 'Copied: npm install nyx-css', saved: 'Changes saved', sent: 'Invite sent', ask: 'Delete this file?', yes: 'Delete', no: 'Cancel', gone: 'File deleted' };
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-try]'); if (!b || !window.Nyx) return;
    var what = b.getAttribute('data-try');
    if (what === 'copy') { if (navigator.clipboard) navigator.clipboard.writeText('npm install nyx-css'); Nyx.toast(MSG.copied, 'success'); }
    if (what === 'toast') Nyx.toast(MSG.saved, 'success');
    if (what === 'invite') { Nyx.closeAll(); Nyx.toast(MSG.sent, 'success'); }
    if (what === 'confirm') Nyx.confirm(MSG.ask, { confirmText: MSG.yes, cancelText: MSG.no }).then(function (ok) { if (ok) Nyx.toast(MSG.gone, 'info'); });
  });

  /* ---- animated count-up stats on scroll-reveal ---- */
  function runCount(el) {
    if (el._counted) return; el._counted = true;
    var to = +el.getAttribute('data-to') || 0, prefix = el.getAttribute('data-prefix') || '', suffix = el.getAttribute('data-suffix') || '';
    if (reduce || to === 0) { el.textContent = prefix + to + suffix; return; }
    var dur = 1100, start = null;
    requestAnimationFrame(function tick(t) {
      if (start === null) start = t;
      var p = Math.min((t - start) / dur, 1), eased = 1 - Math.pow(1 - p, 3);
      el.textContent = prefix + Math.round(to * eased) + suffix;
      if (p < 1) requestAnimationFrame(tick);
    });
  }
  var counts = [].slice.call(document.querySelectorAll('.stat b.count'));
  if ('IntersectionObserver' in window && counts.length) {
    var io = new IntersectionObserver(function (ents) {
      ents.forEach(function (en) { if (en.isIntersecting) { runCount(en.target); io.unobserve(en.target); } });
    }, { threshold: .4 });
    counts.forEach(function (c) { io.observe(c); });
  } else counts.forEach(runCount);

  /* ---- interactive donut: hover/focus a legend to read its share ---- */
  document.querySelectorAll('.donut-interactive').forEach(function (wrap) {
    var val = wrap.querySelector('.nyx-donut-val'); if (!val) return;
    var def = val.getAttribute('data-default') || val.textContent;
    var legs = [].slice.call(wrap.querySelectorAll('.nyx-legend'));
    function focusLeg(leg) { val.textContent = leg.getAttribute('data-val') || def; wrap.classList.add('dim'); legs.forEach(function (l) { l.classList.toggle('active', l === leg); }); }
    function reset() { val.textContent = def; wrap.classList.remove('dim'); legs.forEach(function (l) { l.classList.remove('active'); }); }
    legs.forEach(function (leg) {
      leg.addEventListener('mouseenter', function () { focusLeg(leg); });
      leg.addEventListener('focus', function () { focusLeg(leg); });
    });
    wrap.addEventListener('mouseleave', reset);
    wrap.addEventListener('focusout', function (e) { if (!wrap.contains(e.relatedTarget)) reset(); });
  });

  /* ---- live customizer: theme · accent (all via real Nyx APIs / tokens) ---- */
  var cz = document.getElementById('lp-customizer');
  if (cz && window.Nyx) {
    var fab = cz.querySelector('.cz-fab'), panel = cz.querySelector('.cz-panel');
    function setOpen(open) { if (open) panel.removeAttribute('hidden'); else panel.setAttribute('hidden', ''); fab.setAttribute('aria-expanded', open ? 'true' : 'false'); }
    fab.addEventListener('click', function () { setOpen(panel.hasAttribute('hidden')); });
    document.addEventListener('click', function (e) { if (!cz.contains(e.target)) setOpen(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hasAttribute('hidden')) setOpen(false); });

    function sync(sel, attr, cur) { cz.querySelectorAll(sel).forEach(function (b) { b.classList.toggle('is-on', b.getAttribute(attr) === cur); }); }
    cz.querySelectorAll('[data-accent]').forEach(function (b) { b.addEventListener('click', function () { var v = b.getAttribute('data-accent'); Nyx.setAccent(v); sync('[data-accent]', 'data-accent', v); }); });
    cz.querySelectorAll('[data-theme-set]').forEach(function (b) { b.addEventListener('click', function () { var t = b.getAttribute('data-theme-set'); Nyx.setTheme(t); sync('[data-theme-set]', 'data-theme-set', t); }); });

    var savedAccent = 'violet'; try { savedAccent = localStorage.getItem('nyx-accent') || 'violet'; } catch (e) {}
    sync('[data-accent]', 'data-accent', savedAccent);
    sync('[data-theme-set]', 'data-theme-set', root.getAttribute('data-theme') || 'dark');
  }

  /* ---- live GitHub star count: cached in localStorage so we don't hit the API (60/hr) on every load ---- */
  var gh = document.getElementById('gh-stars');
  if (gh) {
    var fmtStars = function (n) { return n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n); };
    var GH_KEY = 'nyx-gh-stars', st = null;
    try { st = JSON.parse(localStorage.getItem(GH_KEY) || 'null'); } catch (e) {}
    if (st && typeof st.n === 'number') gh.textContent = fmtStars(st.n);
    var ttl = (st && st.ok) ? 216e5 : 36e5; /* re-check every 6h after a success, 1h back-off otherwise */
    if ((!st || Date.now() - (st.t || 0) > ttl) && 'fetch' in window) {
      fetch('https://api.github.com/repos/fadyehabamer/NYX', { headers: { 'Accept': 'application/vnd.github+json' } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          var ok = d && typeof d.stargazers_count === 'number';
          if (ok) gh.textContent = fmtStars(d.stargazers_count);
          try { localStorage.setItem(GH_KEY, JSON.stringify({ n: ok ? d.stargazers_count : (st && st.n), t: Date.now(), ok: !!ok })); } catch (e) {}
        })
        .catch(function () { try { localStorage.setItem(GH_KEY, JSON.stringify({ n: st && st.n, t: Date.now(), ok: false })); } catch (e) {} });
    }
  }
})();
