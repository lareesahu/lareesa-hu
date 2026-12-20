/* ------------------------------------------------------------------
   Opener sequence — scroll-scrubbed hero.
   Scroll progress over .opener drives clips 1 and 2 frame by frame
   (video.currentTime), then at the bottom of the track clip 3 plays
   once as the finale; a wheel / touch / key trap holds the page there
   until it finishes, then scrolling carries on into the page.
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
  var FINALE = clips.length - 1;
  var SCRUB = clips.slice(0, FINALE);
  var dur = SCRUB.map(function (v) { return parseFloat(v.getAttribute('data-dur')) || 4; });
  var scrubTotal = dur.reduce(function (a, b) { return a + b; }, 0);

  var p = 0;            // scroll progress through the track, 0..1
  var target = 0;       // target time on the scrub timeline (s)
  var current = 0;      // smoothed playhead (s)
  var active = 0;       // clip currently on screen
  var state = 'scrub';  // 'scrub' | 'finale' | 'done'
  var lastSeek = 0;

  var KEYS_DOWN = { ' ': 1, Spacebar: 1, PageDown: 1, ArrowDown: 1, End: 1 };
  var KEYS_UP = { PageUp: 1, ArrowUp: 1, Home: 1 };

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
  });

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function progress() {
    var rect = root.getBoundingClientRect();
    var total = root.offsetHeight - stage.offsetHeight;
    if (total < 1) return { p: 0, past: -1 };
    return {
      p: clamp(-rect.top / total, 0, 1),
      /* how far the page has travelled beyond the bottom of the track (px) */
      past: -rect.top - total,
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
    target = p * scrubTotal;
    current = target;
  }

  function enterFinale() {
    state = 'finale';
    clips.forEach(function (v, i) { v.classList.toggle('is-active', i === FINALE); });
    active = FINALE;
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
        show();
        setRail(1);
      });
    }
    setRail(1);
  }

  function onScroll() {
    var m = progress();
    p = m.p;
    /* copy + veil belong to the opening beat; keep them in sync whatever the state */
    root.classList.toggle('is-copy-out', p > 0.075);
    root.classList.toggle('is-lifted', p > 0.105);
    if (state === 'finale') {
      if (p < 0.998) resetToScrub();      // pulled back up mid-finale
      return;
    }
    if (state === 'done') {
      if (p < 0.998) resetToScrub();
      return;
    }
    /* Only a scroll that actually arrives at the end of the track starts the finale.
       A jump link that lands past the whole opener (past > 0) must not fire it off-screen. */
    if (p > 0.998) {
      if (m.past <= 2) enterFinale();
      return;
    }
    target = p * scrubTotal;
    setRail(p);
  }

  /* rAF: lerp the playhead toward the scroll target and seek the active clip */
  function tick(now) {
    requestAnimationFrame(tick);
    if (state !== 'scrub') return;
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

    var v = clips[idx];
    if (!v || v.readyState < 2 || v.seeking) return;
    if (Math.abs(v.currentTime - local) < 0.012) return;
    if (now - lastSeek < 24 && Math.abs(diff) < 0.02) return;   /* ≈ 24 fps clips */
    v.currentTime = local;
    lastSeek = now;
  }

  /* ---- finale scroll trap: hold the page at the bottom of the track while clip 3 plays ---- */
  function onWheel(e) {
    if (state !== 'finale') return;
    if (e.deltaY < 0) { resetToScrub(); return; }   /* upward gesture: cancel and let the page scroll back */
    if (e.cancelable) e.preventDefault();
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
    if (state !== 'finale') return;
    var k = e.key;
    if (KEYS_UP[k]) { resetToScrub(); return; }
    if (KEYS_DOWN[k]) e.preventDefault();
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  window.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('keydown', onKey);

  /* ---- boot ---- */
  clips[0].classList.add('is-active');
  try { clips[0].currentTime = 0.001; } catch (e) {}
  onScroll();
  requestAnimationFrame(tick);
})();
