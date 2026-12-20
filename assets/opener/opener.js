/* ------------------------------------------------------------------
   Opener sequence — scroll-scrubbed hero.

   Scroll progress over .opener drives clips 1 and 2 frame by frame
   (video.currentTime), then at the bottom of the track clip 3 (the
   hand) plays once as the finale. A wheel / touch / key trap holds the
   page there until it finishes, then scrolling carries on into the page.

   The same progress also drives the type: the opening copy leaves line
   by line (masked slide-ups, word wave, CTAs last) and the finale
   curtain builds line by line while the hand clip plays.
   ------------------------------------------------------------------ */
(function () {
  var root = document.querySelector('[data-opener]');
  if (!root) return;

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var clips = [].slice.call(root.querySelectorAll('video[data-clip]'));
  if (reduce || !clips.length || clips.length < 3) {
    root.classList.add('opener--static');
    return;
  }

  var stage = root.querySelector('.opener__pin');
  var railFill = root.querySelector('.opener__rail i');
  var shadeIntro = root.querySelector('.opener__shade--intro');
  var copyRoot = root.querySelector('.opener__copy');
  var curtainRoot = root.querySelector('.opener__curtain');
  var FINALE = clips.length - 1;
  var SCRUB = clips.slice(0, FINALE);
  var dur = SCRUB.map(function (v) { return parseFloat(v.getAttribute('data-dur')) || 4; });
  var scrubTotal = dur.reduce(function (a, b) { return a + b; }, 0);

  var p = 0;             // scroll progress through the track, 0..1
  var qSmooth = 0;       // smoothed copy-exit progress, 0..1
  var fpSmooth = 0;      // smoothed finale playback progress, 0..1
  var target = 0;        // target time on the scrub timeline (s)
  var current = 0;       // smoothed playhead (s)
  var active = 0;        // clip currently on screen
  var state = 'scrub';   // 'scrub' | 'finale' | 'done'
  var lastSeek = 0;
  var lastY = window.pageYOffset || 0;
  var guardUntil = 0;    // short window after an in-page jump link: never hijack that jump
  var lastCopyQ = -1;
  var lastFp = -1;
  var lastShade = -1;

  var COPY_SPAN = 0.24;  // the opening copy exits over the first 24% of scroll travel
  var isNarrow = !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);

  var KEYS_DOWN = { ' ': 1, Spacebar: 1, PageDown: 1, ArrowDown: 1, End: 1 };
  var KEYS_UP = { PageUp: 1, ArrowUp: 1, Home: 1 };

  var fx = { kicker: null, lines: [], words: [], ctas: [], metas: [], cKicker: null, cLines: [], cCtas: [] };

  /* real durations once metadata lands (beats the data-dur defaults) */
  SCRUB.forEach(function (v, i) {
    v.addEventListener('loadedmetadata', function () {
      if (isFinite(v.duration) && v.duration > 0.2) {
        dur[i] = v.duration;
        scrubTotal = dur.reduce(function (a, b) { return a + b; }, 0);
        onScroll();
      }
    });
  });

  clips[FINALE].addEventListener('ended', function () {
    if (state !== 'finale') return;
    state = 'done';                       // hold the last frame, curtain stays, scroll is free again
    fpSmooth = 1;
    lastFp = -1;
    applyCurtainFX(1);
    root.classList.add('is-curtain');
  });

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function seg(v, a, b) { return clamp01((v - a) / (b - a)); }
  function smooth(t) { return t * t * (3 - 2 * t); }

  /* ------------------------------------------------------------------
     Type helpers. The language toggle rewrites [data-en]/[data-zh]
     innerHTML, so bindFX() is re-run after every language click.
     ------------------------------------------------------------------ */
  function tokenizeChunk(chunk) {
    if (/[\u3400-\u9fff]/.test(chunk)) {
      /* Chinese has no spaces: one glyph per beat, punctuation rides with the glyph before it. */
      return chunk.match(/[\u3400-\u9fff][，。、；：！？·…）」』】》]*|[^\u3400-\u9fff]+/g) || [chunk];
    }
    return [chunk];
  }

  function wrapWhole(el, cls) {
    if (!el) return null;
    var existing = el.querySelector('.' + cls);
    if (existing) return existing;
    var span = document.createElement('span');
    span.className = cls;
    while (el.firstChild) span.appendChild(el.firstChild);
    el.appendChild(span);
    return span;
  }

  function wrapWords(el, cls) {
    if (!el) return [];
    if (el.querySelector('.' + cls)) return [].slice.call(el.querySelectorAll('.' + cls));
    var text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) return [];
    var chunks = text.split(' ');
    var out = [];
    el.textContent = '';
    chunks.forEach(function (chunk, ci) {
      tokenizeChunk(chunk).forEach(function (tok) {
        var s = document.createElement('span');
        s.className = cls;
        s.textContent = tok;
        el.appendChild(s);
        out.push(s);
      });
      if (ci < chunks.length - 1) el.appendChild(document.createTextNode(' '));
    });
    return out;
  }

  function splitLines(el) {
    if (!el) return [];
    if (el.querySelector('.fx-line')) return [].slice.call(el.querySelectorAll('.fx-line__in'));
    var html = el.innerHTML.trim();
    var lines = html.split(/<br\s*\/?>/i);
    if (lines.length === 1) {
      /* Chinese h1 keeps its <span class="h1b"> inline and its <span class="svc"> as the second line. */
      var m = html.match(/^(.*?)(<span[^>]*class=["']svc["'][^>]*>[\s\S]*<\/span>)\s*$/i);
      if (m && m[1].replace(/<[^>]+>/g, '').trim()) lines = [m[1].trim(), m[2]];
    }
    el.innerHTML = lines.map(function (l) {
      return '<span class="fx-line"><span class="fx-line__in">' + l.trim() + '</span></span>';
    }).join('');
    return [].slice.call(el.querySelectorAll('.fx-line__in'));
  }

  function applyCopyFX(q) {
    if (fx.kicker) {
      var s = smooth(seg(q, 0.00, 0.34));
      fx.kicker.style.transform = 'translate3d(0,' + (-28 * s).toFixed(2) + 'px,0)';
      fx.kicker.style.opacity = (1 - s).toFixed(3);
    }
    if (fx.lines[0]) {
      var t1 = seg(q, 0.08, 0.62), l1 = smooth(t1);
      fx.lines[0].style.transform = 'translate3d(0,' + (-112 * l1).toFixed(2) + '%,0)';
      fx.lines[0].style.opacity = (1 - smooth(seg(t1, 0.52, 1))).toFixed(3);
    }
    if (fx.lines[1]) {
      var t2 = seg(q, 0.18, 0.76), l2 = smooth(t2);
      fx.lines[1].style.transform = 'translate3d(0,' + (-112 * l2).toFixed(2) + '%,0)';
      fx.lines[1].style.opacity = (1 - smooth(seg(t2, 0.52, 1))).toFixed(3);
    }
    var n = fx.words.length, i;
    var st = n > 1 ? Math.min(0.012, 0.14 / (n - 1)) : 0;
    for (i = 0; i < n; i++) {
      var ws = smooth(seg(q, 0.30 + i * st, 0.72 + i * st));
      fx.words[i].style.transform = 'translate3d(0,' + (-12 * ws).toFixed(2) + 'px,0)';
      fx.words[i].style.opacity = (1 - ws).toFixed(3);
    }
    for (i = 0; i < fx.ctas.length; i++) {
      var cs = smooth(seg(q, 0.42 + i * 0.04, 0.76 + i * 0.04));
      fx.ctas[i].style.transform = 'translate3d(0,' + (-16 * cs).toFixed(2) + 'px,0)';
      fx.ctas[i].style.opacity = (1 - cs).toFixed(3);
    }
    for (i = 0; i < fx.metas.length; i++) {
      var ms = smooth(seg(q, 0.50 + i * 0.012, 0.90 + i * 0.012));
      fx.metas[i].style.transform = 'translate3d(0,' + (-8 * ms).toFixed(2) + 'px,0)';
      fx.metas[i].style.opacity = (1 - ms).toFixed(3);
    }
  }

  function applyCurtainFX(fp) {
    if (fx.cKicker) {
      var ks = smooth(seg(fp, 0.03, 0.22));
      fx.cKicker.style.transform = 'translate3d(0,' + ((1 - ks) * 14).toFixed(2) + 'px,0)';
      fx.cKicker.style.opacity = ks.toFixed(3);
    }
    if (fx.cLines[0]) {
      var ct1 = seg(fp, 0.10, 0.44), cl1 = smooth(ct1);
      fx.cLines[0].style.transform = 'translate3d(0,' + ((1 - cl1) * 112).toFixed(2) + '%,0)';
      fx.cLines[0].style.opacity = smooth(seg(ct1, 0, 0.22)).toFixed(3);
    }
    if (fx.cLines[1]) {
      var ct2 = seg(fp, 0.18, 0.52), cl2 = smooth(ct2);
      fx.cLines[1].style.transform = 'translate3d(0,' + ((1 - cl2) * 112).toFixed(2) + '%,0)';
      fx.cLines[1].style.opacity = smooth(seg(ct2, 0, 0.22)).toFixed(3);
    }
    for (var i = 0; i < fx.cCtas.length; i++) {
      var cs = smooth(seg(fp, 0.36 + i * 0.06, 0.58 + i * 0.06));
      fx.cCtas[i].style.transform = 'translate3d(0,' + ((1 - cs) * 14).toFixed(2) + 'px,0)';
      fx.cCtas[i].style.opacity = cs.toFixed(3);
    }
  }

  function bindFX() {
    fx.kicker = wrapWhole(copyRoot.querySelector('.kicker'), 'fx-kicker');
    fx.lines = splitLines(copyRoot.querySelector('h1'));
    fx.words = wrapWords(copyRoot.querySelector('.lede'), 'fx-w');
    fx.ctas = [].slice.call(copyRoot.querySelectorAll('.cta .btn'));
    fx.metas = [].slice.call(copyRoot.querySelectorAll('.meta > *'));
    fx.cKicker = wrapWhole(curtainRoot.querySelector('.kicker'), 'fx-kicker');
    fx.cLines = splitLines(curtainRoot.querySelector('h2'));
    fx.cCtas = [].slice.call(curtainRoot.querySelectorAll('.cta .btn'));
    lastCopyQ = -1;
    lastFp = -1;
    applyCopyFX(qSmooth);
    applyCurtainFX(fpSmooth);
  }

  /* ------------------------------------------------------------------
     Framing. One crop for every clip keeps the 1→2 and 2→3 cuts on the
     same pixels. On phones the 16:9 frame is cropped much tighter, so
     the window pans smoothly with the action (seated right → float left
     → palm centred) without ever jumping at a cut.
     ------------------------------------------------------------------ */
  function frameClip(idx, local) {
    var v = clips[idx];
    if (!v) return;
    var x = 54, y = 46;
    if (isNarrow) {
      y = 50;
      if (idx === 0) {
        x = 60;
      } else if (idx === 1) {
        var u = clamp(local / dur[1], 0, 1);
        x = 60 - 16 * smooth(seg(u, 0.18, 0.86));
      } else {
        x = 44 + 11 * smooth(seg(fpSmooth, 0.04, 0.86));
      }
    }
    var pos = x.toFixed(2) + '% ' + y + '%';
    if (v.getAttribute('data-pos') !== pos) {
      v.style.objectPosition = pos;
      v.setAttribute('data-pos', pos);
    }
  }

  function progress() {
    var rect = root.getBoundingClientRect();
    var total = root.offsetHeight - stage.offsetHeight;
    if (total < 1) return { p: 0, past: -1, total: 0 };
    return {
      p: clamp(-rect.top / total, 0, 1),
      /* how far the page has travelled beyond the bottom of the track (px) */
      past: -rect.top - total,
      total: total,
    };
  }

  function activate(idx) {
    if (idx === active) return;
    clips.forEach(function (v, i) { v.classList.toggle('is-active', i === idx); });
    active = idx;
  }

  function setRail(v) {
    if (railFill) railFill.style.transform = 'scaleX(' + v.toFixed(4) + ')';
  }

  function resetToScrub() {
    state = 'scrub';
    clips[FINALE].pause();
    root.classList.remove('is-finale', 'is-curtain');
    fpSmooth = 0;
    lastFp = -1;
    applyCurtainFX(0);
    target = p * scrubTotal;
    current = target;
  }

  function enterFinale() {
    if (state !== 'scrub') return;
    state = 'finale';
    clips.forEach(function (v, i) { v.classList.toggle('is-active', i === FINALE); });
    active = FINALE;
    fpSmooth = 0;
    lastFp = -1;
    applyCurtainFX(0);
    frameClip(FINALE, 0);
    var f = clips[FINALE];
    try { f.currentTime = 0; } catch (e) {}
    root.classList.add('is-finale');
    /* reveal the curtain once the frame is actually moving */
    var show = function () { if (state === 'finale' || state === 'done') root.classList.add('is-curtain'); };
    f.addEventListener('playing', show, { once: true });
    var pr = f.play();
    if (pr && pr.catch) {
      pr.catch(function () {
        /* autoplay refused — don't trap the visitor; show the payoff frame + CTA */
        state = 'done';
        fpSmooth = 1;
        lastFp = -1;
        applyCurtainFX(1);
        show();
        setRail(1);
      });
    }
    setRail(1);
  }

  function onScroll() {
    var m = progress();
    var y = window.pageYOffset || 0;
    var trackEndAbs = y - m.past;
    var wasBelow = lastY > trackEndAbs + 2.5;
    lastY = y;
    p = m.p;

    /* pointer-events + hint belong to the opening beat */
    root.classList.toggle('is-copy-out', p > 0.012);

    if (state === 'finale') {
      if (p < 0.998 || m.past > 2.5) resetToScrub();   // pulled back up mid-finale, or jumped out via a CTA
      return;
    }
    if (state === 'done') {
      if (p < 0.998 || m.past > 2.5) resetToScrub();
      return;
    }
    if (p >= 0.998) {
      /* An anchor jump or a restored deep scroll is already below the opener — never
         drag it back. A scroll that arrives from inside the track (momentum, scrollbar,
         PageDown) is clamped to the bottom and starts the hand finale. */
      if (performance.now() < guardUntil || wasBelow) {
        target = p * scrubTotal;
        current = target;
        return;
      }
      if (m.past > 0.75) {
        window.scrollTo(0, Math.max(0, y - m.past));
        lastY = window.pageYOffset || 0;
      }
      root.classList.add('is-copy-out');
      enterFinale();
      return;
    }
    target = p * scrubTotal;
    setRail(p);
  }

  /* rAF: lerp the playhead toward the scroll target, seek the active clip, and run the type */
  function tick(now) {
    requestAnimationFrame(tick);

    var q = clamp01(p / COPY_SPAN);
    qSmooth += (q - qSmooth) * 0.22;
    if (Math.abs(q - qSmooth) < 0.0004) qSmooth = q;

    if (qSmooth !== lastCopyQ) {
      lastCopyQ = qSmooth;
      applyCopyFX(qSmooth);
      var so = 1 - smooth(seg(qSmooth, 0, 0.80));
      if (shadeIntro && so !== lastShade) {
        lastShade = so;
        shadeIntro.style.opacity = so.toFixed(3);
      }
    }

    var f = clips[FINALE];
    var fdur = (isFinite(f.duration) && f.duration > 0.2) ? f.duration : 4.04;
    var fTarget = state === 'finale' ? clamp01(f.currentTime / fdur) : (state === 'done' ? 1 : 0);
    if (state === 'done') {
      fpSmooth = 1;
    } else {
      fpSmooth += (fTarget - fpSmooth) * 0.24;
      if (Math.abs(fTarget - fpSmooth) < 0.0004) fpSmooth = fTarget;
    }
    if (fpSmooth !== lastFp) {
      lastFp = fpSmooth;
      applyCurtainFX(fpSmooth);
    }

    if (state !== 'scrub') {
      frameClip(FINALE, 0);
      return;
    }

    var diff = target - current;
    if (Math.abs(diff) > 0.004) current += diff * 0.18;
    else current = target;

    var idx = 0, local = current, acc = 0;
    for (var i = 0; i < SCRUB.length; i++) {
      if (current < acc + dur[i] - 1e-4 || i === SCRUB.length - 1) {
        idx = i; local = clamp(current - acc, 0, dur[i] - 0.02); break;
      }
      acc += dur[i];
    }
    activate(idx);
    frameClip(idx, local);

    var v = clips[idx];
    if (!v || v.readyState < 2 || v.seeking) return;
    if (Math.abs(v.currentTime - local) < 0.012) return;
    if (now - lastSeek < 24 && Math.abs(diff) < 0.02) return;   /* ≈ 24 fps clips */
    v.currentTime = local;
    lastSeek = now;
  }

  /* ---- scroll handling -------------------------------------------------- */
  function wheelDelta(e) {
    var dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= window.innerHeight;
    return dy;
  }

  function onWheel(e) {
    if (state === 'finale') {
      if (e.deltaY < 0) { resetToScrub(); return; }   /* upward gesture: cancel and let the page scroll back */
      if (e.cancelable) e.preventDefault();
      return;
    }
    if (state !== 'scrub') return;
    var dy = wheelDelta(e);
    if (dy <= 0) return;
    var m = progress();
    if (m.total < 1) return;
    var y = window.pageYOffset || 0;
    var rem = (y - m.past) - y;                       /* px left before the track ends */
    if (rem >= -1 && rem <= dy + 2) {
      /* This notch would carry the page past the end of the track. Catch it here so
         the hand finale is never skipped off-screen. Land on the exact end first (the
         pin is fixed, so nothing visibly jumps); that keeps "scrolled back up" tests honest. */
      if (e.cancelable) e.preventDefault();
      if (rem > 0.5) {
        window.scrollTo(0, Math.round(y + rem));
        lastY = window.pageYOffset || y;
      }
      enterFinale();
    }
  }

  var touchY = null;
  function onTouchStart(e) { touchY = e.touches && e.touches[0] ? e.touches[0].clientY : null; }
  function onTouchMove(e) {
    if (state !== 'finale' || touchY == null || !e.touches || !e.touches[0]) return;
    var dy = touchY - e.touches[0].clientY;
    if (dy > 0) { if (e.cancelable) e.preventDefault(); }   /* finger up = scroll down: hold */
    else if (dy < -4) resetToScrub();
  }

  function onKey(e) {
    var k = e.key;
    if (state === 'finale') {
      if (KEYS_UP[k]) { resetToScrub(); return; }
      if (KEYS_DOWN[k]) e.preventDefault();
      return;
    }
    if (state === 'scrub' && k === 'End') armGuard();   /* End jumps to the page bottom: don't drag it back */
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  }

  function onResize() {
    isNarrow = !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);
    onScroll();
  }

  function armGuard(ms) { guardUntil = Math.max(guardUntil, performance.now() + (ms || 1000)); }

  /* In-page jump links (nav, CTAs) land below the opener; flag them so the
     finale logic knows the visitor left on purpose. */
  document.addEventListener('click', function (e) {
    var el = e.target;
    while (el && el !== document) {
      if (el.tagName === 'A' && el.getAttribute) {
        var href = el.getAttribute('href') || '';
        if (href.charAt(0) === '#' && href.length > 1) armGuard();
        break;
      }
      el = el.parentNode;
    }
  }, true);

  /* Language toggle rewrites [data-en]/[data-zh] innerHTML; re-wrap afterwards.
     (The inline script registers its handler first, so ours runs second.) */
  var langBtns = document.querySelectorAll('[data-lang-btn]');
  for (var li = 0; li < langBtns.length; li++) {
    langBtns[li].addEventListener('click', function () {
      window.requestAnimationFrame(bindFX);
    });
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('keydown', onKey);

  /* ---- boot ---- */
  clips[0].classList.add('is-active');
  try { clips[0].currentTime = 0.001; } catch (e) {}
  lastY = window.pageYOffset || 0;
  isNarrow = !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);
  bindFX();
  frameClip(0, 0);
  /* A reload / back-forward can restore a deep scroll position a beat after boot;
     a URL hash lands below the opener too. Neither may be dragged back to the finale. */
  var navEntry = null;
  try { navEntry = performance.getEntriesByType && performance.getEntriesByType('navigation')[0]; } catch (e) {}
  if (navEntry && (navEntry.type === 'reload' || navEntry.type === 'back_forward')) armGuard(2500);
  if (location.hash && location.hash.length > 1) armGuard(1000);
  onScroll();
  applyCurtainFX(0);
  requestAnimationFrame(tick);
})();
