/* ------------------------------------------------------------------
   Opener sequence — she looks at your cursor, scroll tells the rest.

   Beat 1 (top of page): the gaze clip is cursor-driven, the way
   will-swan-portfolio runs its pointer stage. She works at the laptop;
   move the cursor and she looks where it is (left ↔ right across the
   viewport); leave the window and she goes back to the laptop. Touch
   devices get a slow idle look-around instead.

   Beat 2 (scroll): the stage pins and scroll scrubs the rise clip
   frame by frame (video.currentTime) across two full screens of scroll.
   The first 5% of the track is a dissolve from the gaze pose into the
   rise's first frame.

   Beat 3 (more scroll): the hand clip is scrubbed for its first round —
   float → reach → camera pushes into the palm → the sparkle ring — over one
   full screen, full-bleed, with the curtain building line by line. When round
   1 completes the palm-hover loop clip takes over on its own and starts
   looping right there. Only at that moment does the footage settle into a
   bottom-centred 80svh plate and the project carousel fade into the top 60%
   of the screen with its spin intro; the caption stays at the bottom. The
   loop then holds pinned for two full screens before the opener lets go and
   scrolls away (the loop keeps playing until the opener is fully out of
   view). Scrolling back up re-scrubs everything in reverse and parks the
   carousel again — the next pass replays the spin.

   The scroll progress itself is low-pass filtered (≈0.17 s time constant,
   Webflow-style momentum) before it drives anything, so the whole scrub
   glides forward on a wheel step and settles instead of stepping with the
   wheel; the copy exit rides the same smoothed playhead.
   ------------------------------------------------------------------ */
(function () {
  var root = document.querySelector('[data-opener]');
  if (!root) return;

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var clips = [].slice.call(root.querySelectorAll('video[data-clip]'));
  if (reduce || !clips.length || clips.length < 4) {
    root.classList.add('opener--static');
    return;
  }

  var GAZE = 0;            /* cursor-driven while the visitor is at the top */
  var RISE = 1;            /* scroll playhead: typing → laptop lifts → she floats out of the chair */
  var HAND = 2;            /* scroll playhead, round 1: float → reaches out → palm → ring */
  var LOOP = 3;            /* palm-hover loop: takes over and loops on idle once the hand round completes */
  var LEAD = 0.05;         /* first 5% of the track: dissolve gaze → rise before the rise scrub starts */
  /* Track shares (CSS --opener-dist: 500svh = 5 full screens of scroll):
     rise = first 2 screens (LEAD dissolve + rise scrub) · hand round 1 = 1 screen,
     full-bleed (the push into the palm) · palm loop + carousel = last 2 screens,
     pinned (sticky) and looping before the opener scrolls away. */
  var RISE_END = 2 / 5;    /* track share where the rise clip completes and the hand round starts */
  var HAND_END = 3 / 5;    /* track share where hand round 1 completes and the palm loop takes over */

  var stage = root.querySelector('.opener__pin');
  var railFill = root.querySelector('.opener__rail i');
  var shadeIntro = root.querySelector('.opener__shade--intro');
  var copyRoot = root.querySelector('.opener__copy');
  var curtainRoot = root.querySelector('.opener__curtain');

  var dur = clips.map(function (v, i) { return parseFloat(v.getAttribute('data-dur')) || (i === RISE ? 5.04 : 4.04); });
  var gazeDur = dur[GAZE];
  var riseDur = dur[RISE];
  var handDur = dur[HAND];

  var p = 0;             // smoothed scroll progress through the track, 0..1
  var rawP = 0;          // scroll progress straight from the scroll position (target for p)
  var rawPast = -1;      // px travelled past the bottom of the track
  var lastTick = 0;
  var qSmooth = 0;       // smoothed copy-exit progress, 0..1
  var fpSmooth = 0;      // smoothed finale playback progress, 0..1
  var target = 0;        // target time on the rise timeline (s)
  var current = 0;       // smoothed rise playhead (s)
  var handTarget = 0;    // target time on the hand round-1 timeline (s)
  var handCurrent = 0;   // smoothed hand playhead (s)
  var active = -1;       // clip layer currently on screen
  var state = 'scrub';   // 'scrub' | 'loop' | 'released'
  var lastSeek = 0;
  var guardUntil = 0;    // short window after a programmatic jump: never hijack that jump
  var lastCopyQ = -1;
  var lastFp = -1;
  var lastShade = -1;

  var COPY_SPAN = 0.17;  // the opening copy exits over the first 17% of scroll travel (≈ the first 0.85 of the 5 screens)
  var isNarrow = !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);
  var coarse = !!(window.matchMedia && window.matchMedia('(hover: none)').matches);

  var fx = { kicker: null, lines: [], words: [], ctas: [], metas: [], cKicker: null, cLines: [], cCtas: [] };

  /* real durations once metadata lands (beats the data-dur defaults) */
  clips.forEach(function (v, i) {
    v.addEventListener('loadedmetadata', function () {
      if (isFinite(v.duration) && v.duration > 0.2) {
        dur[i] = v.duration;
        if (i === GAZE) gazeDur = v.duration;
        if (i === RISE) { riseDur = v.duration; onScroll(); }
        if (i === HAND) handDur = v.duration;
      }
    });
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

  /* the track's first LEAD is the dissolve; then RISE, then HAND round 1, then the loop tail */
  function riseTargetAt(pv) {
    return clamp01((pv - LEAD) / (RISE_END - LEAD)) * riseDur;
  }
  function handProgressAt(pv) {
    return clamp01((pv - RISE_END) / (HAND_END - RISE_END));
  }

  /* the hand scene (curtain + shade) is on stage from RISE_END onwards */
  function syncScene() {
    var handIn = p >= RISE_END;
    root.classList.toggle('is-finale', handIn);
    root.classList.toggle('is-curtain', handIn);
  }

  function stageInView() {
    var r = stage.getBoundingClientRect();
    return r.bottom > 0 && r.top < (window.innerHeight || stage.offsetHeight || 1);
  }

  function playLoop() {
    var lv = clips[LOOP];
    if (!lv || !lv.loop || !lv.paused || lv.readyState < 2) return;
    var pr = lv.play();
    if (pr && pr.catch) {
      pr.catch(function () {
        /* autoplay refused: hold the palm's first frame, curtain still shown */
      });
    }
  }

  /* ---- project carousel gallery (top 60% of the screen, caption at the bottom) ---- */
  var showcaseEl = root.querySelector('.opener__showcase');
  var galleryOn = false;       /* the opener wants the gallery visible (loop phase) */
  var galleryLive = false;     /* the carousel was found and its intro spin has been started */
  function startGallery() {
    galleryOn = true;
    if (showcaseEl) showcaseEl.inert = false;
    var cc = window.lareesaCarousel;
    if (cc && cc.startIntro) {
      cc.startIntro();           /* fade in with the native spin intro */
      galleryLive = true;
    }
  }
  function stopGallery() {
    if (!galleryOn && !galleryLive) return;
    galleryOn = false;
    galleryLive = false;
    if (showcaseEl) showcaseEl.inert = true;
    var cc = window.lareesaCarousel;
    if (cc && cc.stop) cc.stop();
  }
  if (showcaseEl && 'inert' in showcaseEl) showcaseEl.inert = true;

  /* Hand round 1 is done: hand the stage over to the palm-hover loop clip — its first
     frame is the hand clip's last frame, so the cut lands on the same pixels. It starts
     looping right away, the footage settles into the 80svh plate and the project
     carousel fades in with its spin intro. */
  function enterLoop() {
    var lv = clips[LOOP];
    if (!lv.loop) {
      clips.forEach(function (v, i) { v.classList.toggle('is-active', i === LOOP); });
      active = LOOP;
      var hv = clips[HAND];
      try { hv.pause(); hv.currentTime = Math.max(0, handDur - 0.02); } catch (e) {}
      lv.muted = true;
      lv.loop = true;
      try { lv.currentTime = 0; } catch (e) {}
      frameClip(LOOP, 0);
    }
    target = riseDur;
    current = riseDur;
    handTarget = handDur;
    handCurrent = handDur;
    state = 'loop';
    root.classList.add('is-finale', 'is-curtain', 'is-showcase');
    startGallery();
    setRail(1);
    playLoop();
  }

  function resetToScrub() {
    state = 'scrub';
    root.classList.remove('is-showcase');
    stopGallery();
    var lv = clips[LOOP];
    if (lv) { try { lv.pause(); lv.loop = false; } catch (e) {} }
    target = riseTargetAt(p);
    current = target;
    handTarget = handProgressAt(p) * handDur;
    handCurrent = handTarget;
  }

  function onScroll() {
    var m = progress();
    rawP = m.p;
    rawPast = m.past;

    /* pointer-events + hint belong to the opening beat */
    root.classList.toggle('is-copy-out', rawP > 0.012);
    if (m.total < 1) return;

    /* A jump that is not scrolling — nav / CTA link, End key, hash URL, reload that
       restored a deep position — lands below the opener on purpose: let it go. */
    if (rawP >= 0.998 && performance.now() < guardUntil) {
      if (!clips[LOOP].loop) enterLoop();
      state = 'released';
      p = rawP;
    }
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
     peaks ≈ 3.15 s (0.779) · lowers back to the laptop ≈ 4.00 s (= the start).
     Horizontal: already full left 10 vw in from the left edge, full right 20 vw in
     from the right edge, eased across the middle so the turn is gradual. */
  var GAZE_UP = 0.198, GAZE_LEFT = 0.470, GAZE_CENTRE = 0.6185, GAZE_RIGHT = 0.779;
  var GAZE_L_EDGE = 0.10, GAZE_R_EDGE = 0.80, GAZE_MID = 0.45;
  function gazeFromPointer() {
    var iw = Math.max(1, window.innerWidth), ih = Math.max(1, window.innerHeight);
    var px = pointerX / iw;                 /* position across the viewport */
    var v = clamp01(pointerY / ih);         /* 0 = top, 1 = bottom */
    var raised;
    if (px <= GAZE_L_EDGE) raised = gazeDur * GAZE_LEFT;
    else if (px >= GAZE_R_EDGE) raised = gazeDur * GAZE_RIGHT;
    else if (px <= GAZE_MID) raised = gazeDur * (GAZE_LEFT + (GAZE_CENTRE - GAZE_LEFT) * smooth((px - GAZE_L_EDGE) / (GAZE_MID - GAZE_L_EDGE)));
    else raised = gazeDur * (GAZE_CENTRE + (GAZE_RIGHT - GAZE_CENTRE) * smooth((px - GAZE_MID) / (GAZE_R_EDGE - GAZE_MID)));
    /* looking down is the loop's end pose: left half of the screen walks back to
       0.00 s, right half walks forward to 4.00 s, so the head never swings the wrong way */
    var down = px <= GAZE_MID ? 0 : Math.max(0, gazeDur - 0.02);
    var w = 1 - smooth(seg(v, 0.50, 0.58));   /* once the cursor passes 50vh she looks down at the laptop right away */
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
    if (state !== 'scrub' || rawP > 0.002) return;   /* only matters at the top, before any scroll */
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

    /* ---- scroll momentum: the playhead follows the scroll position through a
       low-pass filter, so a wheel step keeps the animation gliding forward for a
       beat and then settles — Webflow-style smoothing, no per-frame jitter ---- */
    var nw = now || performance.now();
    if (!lastTick) lastTick = nw;
    var dt = clamp((nw - lastTick) / 1000, 0.001, 0.05);
    lastTick = nw;
    var kP = 1 - Math.exp(-dt / 0.17);
    p += (rawP - p) * kP;
    if (Math.abs(rawP - p) < 0.00035) p = rawP;

    /* Leaving the released state: scrolling back up from below the track must
       re-enter the scrub / loop states so the finale scrubs in reverse and the
       showcase parks again instead of staying stuck on screen. */
    if (state === 'released' && rawP < 0.998) state = 'loop';
    if (state !== 'released') {
      if (p < HAND_END) {
        if (state !== 'scrub') resetToScrub();
        target = riseTargetAt(p);
        handTarget = handProgressAt(p) * handDur;
        setRail(p);
        syncScene();
      } else {
        if (state === 'scrub') enterLoop();
        state = (rawP >= 0.998 && rawPast > 0.5) ? 'released' : 'loop';
        setRail(1);
        syncScene();
      }
    }

    var q = clamp01(p / COPY_SPAN);
    qSmooth += (q - qSmooth) * 0.16;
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

    /* ---- curtain: builds with the hand round-1 scrub; fully open from the loop on ---- */
    var fpT = p >= HAND_END ? 1 : handProgressAt(p);
    fpSmooth += (fpT - fpSmooth) * 0.18;
    if (Math.abs(fpT - fpSmooth) < 0.0004) fpSmooth = fpT;
    if (fpSmooth !== lastFp) {
      lastFp = fpSmooth;
      applyCurtainFX(fpSmooth);
    }

    if (state === 'loop' || state === 'released') {
      /* the palm loop keeps playing for as long as the opener is on screen — pinned for
         the two sticky screens of the loop hold, then while it scrolls away — and pauses
         only once the opener is fully out of view */
      if (galleryOn && !galleryLive) startGallery();   /* carousel may be created after a deep-reload boot */
      var lv = clips[LOOP];
      if (stageInView()) playLoop();
      else if (lv && !lv.paused) { try { lv.pause(); } catch (e) {} }
      frameClip(LOOP, 0);
      return;
    }

    /* ---- gaze: cursor-driven while at the top; the moment scrolling starts she
       turns back to the work (end pose == the rise's first frame) ---- */
    var scrolling = rawP > 0.002;
    /* the moment scrolling starts she turns back to the work (end pose == the rise's
       first frame) — whether or not a pointer is over the page (wheel without a move) */
    if (scrolling) gazeTarget = gazeDur;
    else if (pointerActive) gazeTarget = gazeFromPointer();
    else if (coarse) gazeTarget = gazeIdle(now);
    else gazeTarget = 0;
    if (gazeNow !== gazeTarget) {
      gazeNow += (gazeTarget - gazeNow) * (scrolling ? 0.26 : 0.075);
      if (Math.abs(gazeTarget - gazeNow) < 0.008) gazeNow = gazeTarget;
    }

    /* Let each clip finish its own hand-off before the next one takes over: the gaze
       settles back to the laptop, the rise plays out to its last frame — even when a
       scroll step jumps past the phase boundary. */
    var layer;
    if (p < LEAD) layer = GAZE;
    else if (active === GAZE && p < RISE_END && gazeNow < gazeDur - 0.12) layer = GAZE;
    else if (p < RISE_END) layer = RISE;
    else if (current < riseDur - 0.08 && (active === RISE || active === GAZE)) layer = RISE;
    else layer = HAND;
    activate(layer);
    /* (the showcase — 80svh plate + project carousel — is NOT switched on here: the
       hand round 1 scrub stays full-bleed like the rest of the sequence; enterLoop()
       adds .is-showcase only once the palm loop starts.) */

    if (layer === GAZE) {
      frameClip(GAZE, 0);
      var gv = clips[GAZE];
      if (gv.readyState >= 2 && !gv.seeking && Math.abs(gv.currentTime - gazeNow) >= 0.012 && now - lastGazeSeek >= 24) {
        gv.currentTime = gazeNow;
        lastGazeSeek = now;
      }
      return;
    }

    if (layer === RISE) {
      /* ---- rise: the scroll playhead ---- */
      var diff = target - current;
      if (Math.abs(diff) > 0.004) current += diff * 0.30;
      else current = target;

      /* keep the hand playhead tracking while the rise finishes, so the cut lands on frame */
      var hd0 = handTarget - handCurrent;
      if (Math.abs(hd0) > 0.004) handCurrent += hd0 * 0.30;
      else handCurrent = handTarget;

      var local = clamp(current, 0, Math.max(0, riseDur - 0.02));
      frameClip(RISE, local);

      var v = clips[RISE];
      if (!v || v.readyState < 2 || v.seeking) return;
      if (Math.abs(v.currentTime - local) < 0.012) return;
      if (now - lastSeek < 24 && Math.abs(diff) < 0.02) return;   /* ≈ 24 fps clip */
      v.currentTime = local;
      lastSeek = now;
      return;
    }

    /* ---- hand round 1: the scroll playhead, scrubbed frame by frame ---- */
    var hdiff = handTarget - handCurrent;
    if (Math.abs(hdiff) > 0.004) handCurrent += hdiff * 0.30;
    else handCurrent = handTarget;

    var hlocal = clamp(handCurrent, 0, Math.max(0, handDur - 0.02));
    frameClip(HAND, hlocal);

    var hv = clips[HAND];
    if (!hv || hv.readyState < 2 || hv.seeking) return;
    if (!hv.paused) { try { hv.pause(); } catch (e) {} }
    if (Math.abs(hv.currentTime - hlocal) < 0.012) return;
    if (now - lastSeek < 24 && Math.abs(hdiff) < 0.02) return;
    hv.currentTime = hlocal;
    lastSeek = now;
  }

  /* ---- scroll handling -------------------------------------------------- */
  function onKey(e) {
    var k = e.key;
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
  window.addEventListener('keydown', onKey);

  /* ---- boot ---- */
  clips[GAZE].classList.add('is-active');
  active = GAZE;
  try { clips[GAZE].currentTime = 0.001; } catch (e) {}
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
