/* React Bits "CircularCarousel" (orbit preset) ported to a classic script.
 * Keeps the orbit ring, intro spin, pointer drag, hover pause, focus-on-click
 * and autoplay drift. No React runtime needed. Items are real project links.
 *   var api = createCircularCarousel(rootEl, props);
 * With autoStart:false the carousel sits dormant until api.startIntro() is
 * called — that is when the intro spin (the native "spin" reveal) begins and
 * the drift autoplay takes over; api.stop() puts it back to sleep and the next
 * startIntro() replays the spin from the top.
 */
(function () {
  var TO_RAD = Math.PI / 180;
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var wrap = function (d) { return ((((d + 180) % 360) + 360) % 360) - 180; };
  var easeOut = function (t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 4); };

  var DEFAULTS = {
    items: [], preset: 'orbit', intro: 'spin', cardWidth: 256, aspectRatio: 1.333,
    spread: 1.45, mobileSpread: 0.95,
    speed: 8, gap: 0, tilt: -10, curve: 0, perspective: 1500, autoplay: 'drift',
    direction: 'left', momentum: 0.1, snap: true, pauseOnHover: true,
    focusOnClick: true, draggable: true, parallax: 0.58, stretch: 0.68,
    fadeColor: '#000000', depthFade: 1, innerShade: 0.25, cornerRadius: 10,
    attract: 12, attractRadius: 200,
    autoStart: true
  };

  window.createCircularCarousel = function (root, props) {
    if (!root) return null;
    var p = {};
    Object.keys(DEFAULTS).forEach(function (k) { p[k] = props && props[k] != null ? props[k] : DEFAULTS[k]; });
    var items = p.items && p.items.length ? p.items : [];
    if (!items.length) return null;

    var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (reduce) { p.autoplay = 'off'; p.intro = 'none'; }
    var n = items.length, step = 360 / n;
    var cardW = Math.max(40, p.cardWidth);
    var cardH = cardW / clamp(p.aspectRatio, 0.2, 5);
    var spread = 1.45; /* orbit preset */
    var radius = Math.max((cardW + p.gap) / (2 * Math.sin(Math.PI / n)) * p.spread, cardW * 0.6);
    var dir = p.direction === 'right' ? 1 : -1;
    var state = {
      angle: 0, velocity: 0, target: null, drag: false, hover: false,
      press: null, introStart: 0, introDone: reduce || p.intro === 'none',
      started: p.autoStart !== false,
      yaw: 0, pitch: 0, pointerInside: false, fit: 1, last: 0, holdUntil: 0,
      active: -1, captionIdx: -1, sparkPrev: -1,
      dir: dir, suppressClick: false, wheelTimer: 0,
      pull: 0, nearDx: 0, nearW: 0
    };

    root.style.setProperty('--cc-fade', p.fadeColor);
    root.style.setProperty('--cc-radius', Math.max(0, p.cornerRadius) + 'px');
    root.style.setProperty('--cc-inner', clamp(p.innerShade, 0, 1).toFixed(3));
    if (p.draggable) root.setAttribute('data-draggable', '');
    root.setAttribute('data-shape', p.preset);
    root.setAttribute('data-axis', 'y');
    root.tabIndex = 0;

    var view = document.createElement('div'); view.className = 'circular-carousel__view';
    var stage = document.createElement('div'); stage.className = 'circular-carousel__stage';
    var camera = document.createElement('div'); camera.className = 'circular-carousel__camera';
    var ring = document.createElement('div'); ring.className = 'circular-carousel__ring';
    camera.appendChild(ring); stage.appendChild(camera); view.appendChild(stage);
    root.appendChild(view);

    var cards = items.map(function (item, i) {
      var card = document.createElement('div');
      card.className = 'circular-carousel__card';
      card.setAttribute('data-cc-index', i);
      card.setAttribute('role', 'group');
      card.setAttribute('aria-label', (item.title || item.alt || 'Project') + ', ' + (i + 1) + ' of ' + n);
      card.style.width = cardW + 'px';
      card.style.height = cardH + 'px';
      /* centre the card box on the ring axis: the ring origin sits at the camera
         centre, so without this the whole orbit hangs half a card down-right */
      card.style.marginLeft = (-cardW / 2) + 'px';
      card.style.marginTop = (-cardH / 2) + 'px';
      var a = document.createElement('a');
      a.href = item.href || '#work';
      a.draggable = false;   /* links are natively draggable; that would eat pointermove during drag */
      if (/^https?:/.test(a.href)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
      a.setAttribute('aria-label', (item.title || '') + (item.client ? ' — ' + item.client : ''));
      var img = document.createElement('img');
      img.className = 'circular-carousel__photo';
      img.src = item.src; img.alt = item.alt || ''; img.draggable = false; img.decoding = 'async';
      var inner = document.createElement('div'); inner.className = 'circular-carousel__inner';
      var shade = document.createElement('div'); shade.className = 'circular-carousel__shade';
      a.appendChild(img); a.appendChild(inner); a.appendChild(shade); card.appendChild(a);
      ring.appendChild(card);
      return card;
    });

    var caption = document.createElement('div'); caption.className = 'circular-carousel__caption';
    var title = document.createElement('span'); title.className = 'circular-carousel__title';
    var client = document.createElement('span'); client.className = 'circular-carousel__client';
    /* rolling counter: 01 / 09 — two digit reels plus the fixed total */
    var countEl = document.createElement('span'); countEl.className = 'circular-carousel__count';
    countEl.setAttribute('aria-hidden', 'true');
    function makeReel() {
      var d = document.createElement('span'); d.className = 'circular-carousel__digit';
      var r = document.createElement('span'); r.className = 'circular-carousel__reel';
      for (var k = 0; k < 10; k++) { var s = document.createElement('span'); s.textContent = String(k); r.appendChild(s); }
      d.appendChild(r); return { box: d, reel: r };
    }
    var reelT = makeReel(), reelO = makeReel();
    countEl.appendChild(reelT.box); countEl.appendChild(reelO.box);
    var ofEl = document.createElement('span'); ofEl.className = 'circular-carousel__of';
    ofEl.textContent = ' / ' + (n < 10 ? '0' : '') + n;
    countEl.appendChild(ofEl);
    function setCount(num) {
      var s = (num < 10 ? '0' : '') + num;
      reelT.reel.style.transform = 'translateY(-' + (Number(s.charAt(0)) * 10) + '%)';
      reelO.reel.style.transform = 'translateY(-' + (Number(s.charAt(1)) * 10) + '%)';
    }
    caption.appendChild(title); caption.appendChild(client); caption.appendChild(countEl);
    root.appendChild(caption);
    var live = document.createElement('div'); live.className = 'circular-carousel__live';
    live.setAttribute('aria-live', 'polite'); root.appendChild(live);

    function measure() {
      /* the orbit is fitted to its own region (the top 60% of the screen), not the root */
      var w = view.clientWidth || root.clientWidth || 1, h = view.clientHeight || root.clientHeight || 1;
      /* tighter orbit on phones so the covers stay readable */
      var spread = w < 600 ? p.mobileSpread : p.spread;
      radius = Math.max((cardW + p.gap) / (2 * Math.sin(Math.PI / n)) * spread, cardW * 0.6);
      var span = 2 * (radius + cardW / 2);
      state.fit = clamp(Math.min(w * 0.94 / span, (h - 70) / (cardH + 90)), 0.18, 1.4);
      stage.style.perspective = p.perspective + 'px';
      stage.style.transform = 'translate3d(0,-4%,0) scale(' + state.fit.toFixed(3) + ')';
    }

    /* One-shot spark burst around a card that just rotated into the centre. */
    function sparkBurst(card) {
      if (!card || reduce) return;
      var rr = root.getBoundingClientRect(), cr = card.getBoundingClientRect();
      if (!rr.width || !cr.width) return;
      var l = cr.left - rr.left, t = cr.top - rr.top, w = cr.width, h = cr.height;
      var count = w < 220 ? 10 : 18;
      for (var i = 0; i < count; i++) {
        var s = document.createElement('i');
        s.className = 'cc-spark' + (Math.random() < 0.28 ? ' pk' : '');
        var side = i % 4, x, y;
        if (side === 0) { x = l + Math.random() * w; y = t + Math.random() * 4; }
        else if (side === 1) { x = l + w - Math.random() * 4; y = t + Math.random() * h; }
        else if (side === 2) { x = l + Math.random() * w; y = t + h - Math.random() * 4; }
        else { x = l + Math.random() * 4; y = t + Math.random() * h; }
        var ang = Math.atan2(y - (t + h / 2), x - (l + w / 2)) + (Math.random() - 0.5) * 0.9;
        var dist = 16 + Math.random() * 48;
        s.style.left = x.toFixed(1) + 'px';
        s.style.top = y.toFixed(1) + 'px';
        s.style.setProperty('--dx', (Math.cos(ang) * dist).toFixed(1) + 'px');
        s.style.setProperty('--dy', (Math.sin(ang) * dist - 16).toFixed(1) + 'px');
        s.style.setProperty('--s', (2.4 + Math.random() * 4.6).toFixed(2) + 'px');
        s.style.setProperty('--life', (0.9 + Math.random() * 0.7).toFixed(2) + 's');
        s.style.animationDelay = (Math.random() * 0.18).toFixed(2) + 's';
        root.appendChild(s);
        (function (el) { setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 2000); })(s);
      }
    }

    function render(now) {
      var spin = 0, introR = 1;
      if (!state.introDone) {
        var t = now - state.introStart;
        var ip = easeOut(clamp(t / 1800, 0, 1));
        spin = -300 * state.dir * (1 - ip);
        introR = 1 + 0.28 * (1 - ip);   /* the ring swells outward, then settles into place */
        if (t >= 1800) state.introDone = true;
      }
      var angle = state.angle + spin + state.pull;
      var R = radius * introR * (1 + p.stretch * 0.12 * Math.min(1, Math.abs(state.velocity) / 420));
      camera.style.transform = 'translate3d(0,0,' + (-R) + 'px) rotateX(' + (p.tilt + state.pitch) + 'deg) rotateY(' + state.yaw + 'deg)';
      ring.style.transform = 'rotateY(' + angle.toFixed(3) + 'deg)';
      var active = 0, best = 361;
      for (var i = 0; i < n; i++) {
        var base = i * step;
        var world = wrap(base + angle);
        cards[i].style.transform = 'rotateY(' + base.toFixed(3) + 'deg) translateZ(' + R.toFixed(2) + 'px) rotateY(' + (-base - angle).toFixed(3) + 'deg)';
        var facing = Math.cos(world * TO_RAD);
        var behind = (1 - facing) / 2;
        var fade = clamp(p.depthFade * Math.pow(behind, 1.08), 0, 1.35);
        cards[i].style.setProperty('--cc-depth', clamp(fade, 0, 1).toFixed(3));
        cards[i].style.opacity = Math.max(0.06, 1 - fade * 0.9).toFixed(3);
        /* the card nearest the camera (smallest |world|) is the one in the centre */
        if (Math.abs(world) < best) { best = Math.abs(world); active = i; }
      }
      var item = items[active];
      if (active !== state.active) {
        state.active = active;
        for (var ci = 0; ci < n; ci++) cards[ci].classList.toggle('is-front', ci === active);
        /* sparks fire only once the spin intro has settled and the centre card actually changes */
        if (state.started && state.introDone && state.sparkPrev !== -1 && state.sparkPrev !== active) sparkBurst(cards[active]);
        if (state.introDone) state.sparkPrev = active;
      }
      if (state.introDone && state.captionIdx !== active) {
        state.captionIdx = active;
        var tTxt = item.title || item.alt || '';
        title.textContent = tTxt;
        client.textContent = item.client ? 'Client · ' + item.client : '';
        setCount(active + 1);
        live.textContent = tTxt + (item.client ? ', ' + item.client : '') + ', ' + (active + 1) + ' of ' + n;
        caption.classList.remove('is-swap'); void caption.offsetWidth; caption.classList.add('is-swap');
      }
    }

    var raf = 0, visible = true;
    function frame(now) {
      raf = 0;
      if (!visible || document.hidden || !state.started) return;
      var dt = state.last ? Math.min((now - state.last) / 1000, 0.05) : 1 / 60;
      state.last = now;
      var paused = (p.pauseOnHover && state.hover) || state.drag || now < state.holdUntil;
      if (state.target !== null) {
        var damping = 21.7; /* 2*sqrt(118) */
        var remain = dt;
        while (remain > 0) {
          var hh = Math.min(remain, 1 / 240);
          state.velocity += (118 * (state.target - state.angle) - damping * state.velocity) * hh;
          state.angle += state.velocity * hh;
          remain -= hh;
        }
        if (Math.abs(state.target - state.angle) < 0.004 && Math.abs(state.velocity) < 0.03) {
          state.angle = state.target; state.velocity = 0; state.target = null;
        }
      } else if (!state.drag) {
        var cruise = (p.autoplay === 'drift' && !paused && state.introDone) ? p.speed * state.dir : 0;
        var tau = 0.18 + p.momentum * 1.5;
        state.velocity += (cruise - state.velocity) * (1 - Math.exp(-dt / tau));
        state.angle += state.velocity * dt;
        if (p.snap && cruise === 0 && Math.abs(state.velocity) < 9) state.target = Math.round(state.angle / step) * step;
      }
      var ease = 1 - Math.exp(-dt / 0.35);
      var aimYaw = state.pointerInside ? (state.pointerX || 0) * p.parallax * 9 : 0;
      var aimPitch = state.pointerInside ? -(state.pointerY || 0) * p.parallax * 6 : 0;
      state.yaw += (aimYaw - state.yaw) * ease;
      state.pitch += (aimPitch - state.pitch) * ease;
      /* subtle magnetic pull toward the cursor when it is inside or near the gallery */
      var wantPull = (state.target === null && !state.drag && now >= state.holdUntil) ? state.nearDx * p.attract * state.nearW : 0;
      state.pull += (wantPull - state.pull) * (1 - Math.exp(-dt / 0.42));
      render(now);
      raf = requestAnimationFrame(frame);
    }
    function wake() { if (state.started && !raf && visible && !document.hidden) { state.last = 0; raf = requestAnimationFrame(frame); } }

    /* Wake the carousel and play the intro spin from the top. Everything resets
       (angle, velocity, pointer parallax) so a re-entry replays the same reveal. */
    function startIntro() {
      state.started = true;
      state.angle = 0; state.velocity = 0; state.target = null;
      state.dir = dir;
      state.drag = false; state.press = null; state.yaw = 0; state.pitch = 0;
      state.pull = 0; state.nearDx = 0; state.nearW = 0;
      state.last = 0; state.holdUntil = 0; state.suppressClick = false;
      state.introDone = reduce || p.intro === 'none';
      state.introStart = performance.now();
      state.active = -1; state.captionIdx = -1; state.sparkPrev = -1;
      title.textContent = ''; client.textContent = '';
      setCount(0);
      caption.classList.remove('is-swap');
      root.setAttribute('data-started', '');
      measure();
      render(state.introStart);
      wake();
    }
    /* Park it again (scrolling back up out of the hand loop); the next startIntro() replays the spin. */
    function stop() {
      state.started = false;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      state.last = 0; state.angle = 0; state.velocity = 0; state.target = null;
      state.drag = false; state.press = null; state.pull = 0; state.nearDx = 0; state.nearW = 0;
      clearTimeout(state.wheelTimer);
      state.active = -1; state.captionIdx = -1; state.sparkPrev = -1;
      caption.classList.remove('is-swap');
      root.removeAttribute('data-started');
    }
    if (state.started) root.setAttribute('data-started', '');

    function nearest(angle) { return Math.round(angle / step) * step; }
    function focusIndex(i) {
      var target = -i * step;
      target += 360 * Math.round((state.angle - target) / 360);
      state.target = target;
      state.holdUntil = performance.now() + 2800;
      wake();
    }

    root.addEventListener('pointerenter', function (e) {
      if (!state.started) return;
      if (e.pointerType === 'mouse') { state.hover = true; state.pointerInside = true; wake(); }
    });
    root.addEventListener('pointerleave', function (e) {
      if (!state.started) return;
      if (e.pointerType === 'mouse') { state.hover = false; state.pointerInside = false; wake(); }
    });
    root.addEventListener('pointermove', function (e) {
      if (!state.started) return;
      if (e.pointerType === 'mouse') {
        var r = root.getBoundingClientRect();
        state.pointerX = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
        state.pointerY = clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1);
        state.pointerInside = true;
      }
      var press = state.press;
      if (!press || press.id !== e.pointerId || !p.draggable) { wake(); return; }
      var delta = e.clientX - press.x, cross = e.clientY - press.y;
      if (!press.moved) {
        if (Math.abs(delta) < 5) return;
        /* vertical touch swipes scroll the page, not the ring */
        if (Math.abs(cross) > Math.abs(delta) * 1.2 && e.pointerType !== 'mouse') { state.press = null; return; }
        press.moved = true;
        press.origin = delta;
        state.drag = true; state.target = null; state.velocity = 0;
        root.setAttribute('data-dragging', '');
        try { root.setPointerCapture(e.pointerId); } catch (err) {}
      }
      state.angle = press.angle + (delta - press.origin) * 180 / (Math.PI * radius * state.fit);
      var nw = performance.now();
      press.samples.push({ time: nw, angle: state.angle });
      while (press.samples.length > 2 && nw - press.samples[0].time > 110) press.samples.shift();
      wake();
    });
    function release(e) {
      var press = state.press;
      if (!press || press.id !== e.pointerId) return;
      state.press = null;
      if (!press.moved) return;
      state.drag = false;
      root.removeAttribute('data-dragging');
      state.suppressClick = true;
      /* fling: read the drag velocity over the last ~110 ms and let the ring coast */
      var first = press.samples[0], last = press.samples[press.samples.length - 1];
      var span = (last.time - first.time) / 1000;
      var velocity = span > 0.008 ? clamp((last.angle - first.angle) / span, -1400, 1400) : 0;
      state.velocity = velocity;
      if (Math.abs(velocity) > 60) state.dir = velocity > 0 ? 1 : -1;
      var tau = 0.18 + p.momentum * 1.5;
      var coasting = p.autoplay === 'drift' && !(p.pauseOnHover && state.hover && e.pointerType === 'mouse');
      if (p.snap && !coasting) state.target = Math.round((state.angle + velocity * tau * 0.55) / step) * step;
      wake();
    }
    root.addEventListener('pointerdown', function (e) {
      if (!state.started || !p.draggable || e.button !== 0) return;
      state.suppressClick = false;
      state.press = { id: e.pointerId, x: e.clientX, y: e.clientY, angle: state.angle, moved: false, origin: 0, samples: [{ time: performance.now(), angle: state.angle }] };
    });
    root.addEventListener('pointerup', release);
    root.addEventListener('pointercancel', release);
    root.addEventListener('dragstart', function (e) { e.preventDefault(); });
    root.addEventListener('click', function (e) {
      if (!state.started) return;
      if (state.suppressClick || state.drag || (state.press && state.press.moved)) {
        state.suppressClick = false;
        e.preventDefault(); e.stopPropagation();
        return;
      }
      var card = e.target.closest ? e.target.closest('[data-cc-index]') : null;
      if (!card) return;
      var i = Number(card.getAttribute('data-cc-index'));
      if (p.focusOnClick) focusIndex(i);
    });
    root.addEventListener('keydown', function (e) {
      if (!state.started) return;
      if (e.key === 'ArrowRight') { state.target = (state.target || nearest(state.angle)) - step; }
      else if (e.key === 'ArrowLeft') { state.target = (state.target || nearest(state.angle)) + step; }
      else if (e.key === 'Home') { focusIndex(0); e.preventDefault(); return; }
      else if (e.key === 'End') { focusIndex(n - 1); e.preventDefault(); return; }
      else if (e.key === 'Enter' || e.key === ' ') {
        var cur = items[state.active < 0 ? 0 : state.active];
        if (cur && cur.href) {
          if (/^https?:/.test(cur.href)) window.open(cur.href, '_blank', 'noopener');
          else window.location.hash = cur.href;
        }
        e.preventDefault(); return;
      }
      else return;
      state.holdUntil = performance.now() + 2800;
      e.preventDefault(); wake();
    });
    root.addEventListener('wheel', function (e) {
      if (!state.started) return;
      var delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0;
      if (!p.draggable || !delta) return;
      e.preventDefault();
      var perPixel = 180 / (Math.PI * radius * state.fit);
      state.target = null;
      state.angle -= delta * perPixel;
      state.velocity = -delta * perPixel * 30;
      state.holdUntil = performance.now() + 1600;
      clearTimeout(state.wheelTimer);
      state.wheelTimer = setTimeout(function () {
        if (p.snap) state.target = Math.round((state.angle + state.velocity * 0.12) / step) * step;
        wake();
      }, 140);
      wake();
    }, { passive: false });

    function trackNear(x, y) {
      if (!state.started) return;
      var r = root.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var ox = Math.max(r.left - x, 0, x - r.right);
      var oy = Math.max(r.top - y, 0, y - r.bottom);
      var dist = Math.sqrt(ox * ox + oy * oy);
      var span = Math.max(40, p.attractRadius || 200);
      var w = clamp(1 - dist / span, 0, 1);
      state.nearW = w * w * (3 - 2 * w);
      state.nearDx = clamp(((x - (r.left + r.width / 2)) / (r.width / 2)), -1, 1);
    }
    window.addEventListener('pointermove', function (e) {
      if (!state.started || e.pointerType !== 'mouse') return;
      trackNear(e.clientX, e.clientY);
      wake();
    }, { passive: true });
    document.addEventListener('mouseleave', function () {
      state.nearW = 0; state.nearDx = 0;
    });

    var ro = new ResizeObserver(function () { measure(); wake(); });
    ro.observe(root);
    var io = new IntersectionObserver(function (entries) {
      visible = entries.some(function (en) { return en.isIntersecting; });
      if (visible) wake();
      else if (raf) { cancelAnimationFrame(raf); raf = 0; state.last = 0; }
    });
    io.observe(root);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && raf) { cancelAnimationFrame(raf); raf = 0; }
      else wake();
    });

    if (!reduce && state.started) state.introStart = performance.now();
    measure();
    render(performance.now());
    root.setAttribute('data-ready', '');
    wake();
    root.__cc = { state: state, settings: p };
    return { root: root, items: items, settings: p, wake: wake, startIntro: startIntro, stop: stop };
  };
})();
