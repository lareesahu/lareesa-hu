/* ------------------------------------------------------------------
   Opener sequence — she looks at your cursor, scroll tells the rest.

   Beat 1 (top of page): the gaze clip is cursor-driven, the way
   will-swan-portfolio runs its pointer stage. She works at the laptop;
   move the cursor and she looks where it is (left ↔ right across the
   viewport); leave the window and she goes back to the laptop. Touch
   devices get a slow idle look-around instead.

   Beat 2 (scroll): the stage pins and scroll scrubs the rise clip
   frame by frame (video.currentTime). The first 5% of the track is a
   dissolve from the gaze pose into the rise's first frame.

   Beat 3 (end of track): the hand clip plays once as the finale, the
   curtain building line by line while it plays. A wheel / touch / key
   trap holds the page there until it finishes, then scrolling carries
   on into the page.

   The scroll progress also drives the opening copy: it leaves line by
   line (masked slide-ups, word wave, CTAs last).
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

  var GAZE = 0;            /* cursor-driven while the visitor is at the top */
  var RISE = 1;            /* scroll playhead */
  var FINALE = clips.length - 1;
  var LEAD = 0.05;         /* first 5% of the track: dissolve gaze → rise before the rise scrub starts */

  var stage = root.querySelector('.opener__pin');
  var railFill = root.querySelector('.opener__rail i');
  var shadeIntro = root.querySelector('.opener__shade--intro');
  var copyRoot = root.querySelector('.opener__copy');
  var curtainRoot = root.querySelector('.opener__curtain');

  var dur = clips.map(function (v, i) { return parseFloat(v.getAttribute('data-dur')) || (i === RISE ? 5.04 : 4.04); });
  var gazeDur = dur[GAZE];
  var riseDur = dur[RISE];

  var p = 0;             // scroll progress through the track, 0..1
  var qSmooth = 0;       // smoothed copy-exit progress, 0..1
  var fpSmooth = 0;      // smoothed finale playback progress, 0..1
  var target = 0;        // target time on the rise timeline (s)
  var current = 0;       // smoothed rise playhead (s)
  var active = -1;       // clip layer currently on screen
  var state = 'scrub';   // 'scrub' | 'finale' | 'done' | 'released'
  var lastSeek = 0;
  var lastY = window.pageYOffset || 0;
  var guardUntil = 0;    // short window after a programmatic jump: never hijack that jump
  var lastCopyQ = -1;
  var lastFp = -1;
  var lastShade = -1;

  var COPY_SPAN = 0.24;  // the opening copy exits over the first 24% of scroll travel
  var isNarrow = !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);
  var coarse = !!(window.matchMedia && window.matchMedia('(hover: none)').matches);

  var KEYS_DOWN = { ' ': 1, Spacebar: 1, PageDown: 1, ArrowDown: 1, End: 1 };
  var KEYS_UP = { PageUp: 1, ArrowUp: 1, Home: 1 };

  var fx = { kicker: null, lines: [], words: [], ctas: [], metas: [], cKicker: null, cLines: [], cCtas: [] };

  /* real durations once metadata lands (beats the data-dur defaults) */
  clips.forEach(function (v, i) {
    v.addEventListener('loadedmetadata', function () {
      if (isFinite(v.duration) && v.duration > 0.2) {
        dur[i] = v.duration;
        if (i === GAZE) gazeDur = v.duration;
        if (i === RISE) { riseDur = v.duration; onScroll(); }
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
     Framing. One crop for every clip keeps the gaze → rise → hand cuts
     on the same pixels. On phones the 16:9 frame is cropped much
     tighter, so the window pans smoothly with the action (seated right
     → float left → palm centred) without ever jumping at a cut.
     ------------------------------------------------------------------ */
  function frameClip(idx, local) {
    var v = clips[idx];
    if (!v) return;
    var x = 54, y = 46;
    if (isNarrow) {
      y = 50;
      if (idx === GAZE) {
        x = 60;
      } else if (idx === RISE) {
        var u = clamp(local / riseDur, 0, 1);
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

  /* the track's first LEAD is the dissolve; the rise clip owns the rest */
  function riseTargetAt(pv) {
    return clamp01((pv - LEAD) / (1 - LEAD)) * riseDur;
  }

  function stopFinale() {
    clips[FINALE].pause();
    root.classList.remove('is-finale', 'is-curtain');
    fpSmooth = 0;
    lastFp = -1;
    applyCurtainFX(0);
  }

  function resetToScrub() {
    state = 'scrub';
    stopFinale();
    target = riseTargetAt(p);
    current = target;
  }

  /* The visitor is below the opener (an anchor / CTA jump, End key, reload at depth):
     let go of the finale so the page scrolls freely. Scrolling back up into the track
     picks the scrub up again. */
  function release() {
    state = 'released';
    stopFinale();
    target = riseDur;
    current = riseDur;
  }

  /* Overshoot a scroller can produce in one step (PageDown ≈ 0.9 screen, a trackpad
     flick / scroll momentum a bit more). Anything further is a jump, not a scroll. */
  function overshootLimit() { return Math.max(window.innerHeight * 2.5, 900); }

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
    var endY = Math.max(0, y - m.past);   /* scroll position of the track end */
    lastY = y;
    p = m.p;

    /* pointer-events + hint belong to the opening beat */
    root.classList.toggle('is-copy-out', p > 0.012);
    if (m.total < 1) return;

    /* A jump that is not scrolling — nav / CTA link, End key, hash URL, reload that
       restored a deep position — lands below the opener on purpose: let it go. */
    if (p >= 0.998 && performance.now() < guardUntil) {
      if (state !== 'released') release();
      return;
    }

    if (state === 'released') {
      if (p < 0.998) resetToScrub();          /* scrolling back up into the track: scrub again */
      return;
    }

    if (state === 'finale') {
      if (p < 0.998) { resetToScrub(); return; }   /* pulled back up: the hand clip restarts next time */
      if (m.past > 0.75) {                         /* overshot while the hand clip plays: hold it in place */
        window.scrollTo(0, endY);
        lastY = window.pageYOffset || y;
      }
      return;
    }

    if (state === 'done') {
      if (p < 0.998) { resetToScrub(); return; }
      if (m.past > 0.75) release();                /* finale watched: now scrolling carries on into the page */
      return;
    }

    if (p >= 0.998) {
      /* The track end was reached by scrolling, possibly with overshoot: PageDown, a
         keyboard page step, a trackpad flick, scroll momentum or a scrollbar drag can
         all land a little (or a screen) past it. Land on the exact end and start the
         hand finale. Only a jump that is clearly not scrolling is let go. */
      if (m.past > overshootLimit()) { release(); return; }
      if (m.past > 0.75) {
        window.scrollTo(0, endY);
        lastY = window.pageYOffset || y;
      }
      root.classList.add('is-copy-out');
      enterFinale();
      return;
    }
    target = riseTargetAt(p);
    setRail(p);
  }

  /* ---- gaze layer: she looks at the cursor ---------------------------------- */
  var pointerX = 0;
  var pointerY = 0;
  var pointerActive = false;
  var gazeNow = 0;
  var gazeTarget = 0;
  var lastGazeSeek = 0;

  /* cursor across the viewport (vw × vh) → clip time.
     Measured beats on the current clip: looking down at the laptop 0.00 s ·
     head lifts and looks up ≈ 0.80 s (0.198) · look to the viewer's left peaks
     ≈ 1.90 s (0.470) · neutral ≈ 2.50 s (0.6185) · look to the viewer's right
     peaks ≈ 3.15 s (0.779) · lowers back to the laptop ≈ 4.00 s (= the start). */
  var GAZE_UP = 0.198, GAZE_LEFT = 0.470, GAZE_CENTRE = 0.6185, GAZE_RIGHT = 0.779;
  function gazeFromPointer() {
    var u = clamp01(pointerX / Math.max(1, window.innerWidth));
    var v = clamp01(pointerY / Math.max(1, window.innerHeight));   /* 0 = top, 1 = bottom */
    var raised;
    if (u <= 0.5) raised = gazeDur * (GAZE_LEFT + (GAZE_CENTRE - GAZE_LEFT) * (u / 0.5));
    else raised = gazeDur * (GAZE_CENTRE + (GAZE_RIGHT - GAZE_CENTRE) * ((u - 0.5) / 0.5));
    /* looking down is the loop's end pose: left half of the screen walks back to
       0.00 s, right half walks forward to 4.00 s, so the head never swings the wrong way */
    var down = u <= 0.5 ? 0 : Math.max(0, gazeDur - 0.02);
    var w = 1 - smooth(seg(v, 0.46, 0.94));   /* 1 = head raised, 0 = eyes on the laptop */
    return down + (raised - down) * w;
  }

  /* touch devices: a slow look-around loop over the whole clip (up, left, centre,
     right, then back down at the laptop) */
  var IDLE_KEYS = [[0, 0], [0.10, 0.198], [0.20, 0.198], [0.32, 0.470], [0.42, 0.6185], [0.52, 0.779], [0.72, 0.779], [1, 0]];
  function gazeIdle(now) {
    var u = (now % 12000) / 12000, i;
    for (i = 0; i < IDLE_KEYS.length - 1; i++) {
      var a = IDLE_KEYS[i], b = IDLE_KEYS[i + 1];
      if (u <= b[0]) return gazeDur * (a[1] + (b[1] - a[1]) * smooth((u - a[0]) / (b[0] - a[0])));
    }
    return 0;
  }

  window.addEventListener('pointermove', function (e) {
    if (state !== 'scrub' || p > 0.002) return;   /* only matters at the top, before any scroll */
    if (e.pointerType === 'touch') { pointerX = e.clientX; pointerY = e.clientY; pointerActive = true; return; }
    if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    pointerX = e.clientX;
    pointerY = e.clientY;
    pointerActive = true;
  }, { passive: true });

  function pointerOff() { pointerActive = false; }
  document.documentElement.addEventListener('pointerleave', pointerOff, { passive: true });
  window.addEventListener('blur', pointerOff);
  window.addEventListener('pointerup', function (e) { if (e.pointerType === 'touch') pointerOff(); }, { passive: true });
  window.addEventListener('pointercancel', pointerOff, { passive: true });

  /* rAF: lerp the rise playhead toward the scroll target, seek the active clip, run the gaze + type */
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

    /* ---- gaze: cursor-driven while at the top; the moment scrolling starts she
       turns back to the work (end pose == the rise's first frame) ---- */
    var scrolling = p > 0.002;
    if (scrolling) gazeTarget = (pointerActive || coarse) ? gazeDur : 0;
    else if (pointerActive) gazeTarget = gazeFromPointer();
    else if (coarse) gazeTarget = gazeIdle(now);
    else gazeTarget = 0;
    if (gazeNow !== gazeTarget) {
      gazeNow += (gazeTarget - gazeNow) * 0.16;
      if (Math.abs(gazeTarget - gazeNow) < 0.008) gazeNow = gazeTarget;
    }

    var layer = p < LEAD ? GAZE : RISE;
    activate(layer);

    if (layer === GAZE) {
      frameClip(GAZE, 0);
      var gv = clips[GAZE];
      if (gv.readyState >= 2 && !gv.seeking && Math.abs(gv.currentTime - gazeNow) >= 0.012 && now - lastGazeSeek >= 24) {
        gv.currentTime = gazeNow;
        lastGazeSeek = now;
      }
      return;
    }

    /* ---- rise: the scroll playhead ---- */
    var diff = target - current;
    if (Math.abs(diff) > 0.004) current += diff * 0.18;
    else current = target;

    var local = clamp(current, 0, Math.max(0, riseDur - 0.02));
    frameClip(RISE, local);

    var v = clips[RISE];
    if (!v || v.readyState < 2 || v.seeking) return;
    if (Math.abs(v.currentTime - local) < 0.012) return;
    if (now - lastSeek < 24 && Math.abs(diff) < 0.02) return;   /* ≈ 24 fps clip */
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
         pin is fixed, so nothing visibly jumps). */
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
    coarse = !!(window.matchMedia && window.matchMedia('(hover: none)').matches);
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
  clips[GAZE].classList.add('is-active');
  active = GAZE;
  try { clips[GAZE].currentTime = 0.001; } catch (e) {}
  lastY = window.pageYOffset || 0;
  isNarrow = !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);
  coarse = !!(window.matchMedia && window.matchMedia('(hover: none)').matches);
  bindFX();
  frameClip(GAZE, 0);
  /* A reload / back-forward can restore a deep scroll position a beat after boot;
     a URL hash lands below the opener too. Neither may be dragged back to the finale. */
  var navEntry = null;
  try { navEntry = performance.getEntriesByType && performance.getEntriesByType('navigation')[0]; } catch (e) {}
  if (navEntry && (navEntry.type === 'reload' || navEntry.type === 'back_forward')) armGuard(2500);
  if (location.hash && location.hash.length > 1) armGuard(1000);
  window.addEventListener('pageshow', function (e) { if (e.persisted) armGuard(2500); });
  onScroll();
  applyCurtainFX(0);
  requestAnimationFrame(tick);
})();
