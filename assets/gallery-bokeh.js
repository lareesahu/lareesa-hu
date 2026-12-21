/* Gallery foreground particle drift — canvas field that lives inside
   .opener__showcase (index: #gallery-bokeh). While the carousel showcase is up
   it floats a dense field of warm dust in front of the cards: mostly tiny gold /
   white / pink sparks, some mid dust, and a few soft bokeh discs. The drift
   mirrors the landing-page Particles background (assets/particles-bg.js,
   drift:"forward"): particles stream outward from the centre toward the edges,
   speeding up and growing as they approach, fading in near the middle and out at
   the rim, while twinkling gently. Only animates while `.opener.is-showcase` is
   on and the tab is visible. Respects prefers-reduced-motion (one static frame,
   no drift). */
(function () {
  var canvas = document.getElementById('gallery-bokeh');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var root = document.querySelector('[data-opener]');
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  var W = 0, H = 0, dpr = 1;
  var parts = [];
  var sprites = [];

  /* palette: warm gold · near-white gold · rose pink · soft coral */
  var PAL = [
    ['#fffaf0', '#ffe2a0', 'rgba(255,186,96,'],
    ['#ffffff', '#ffeccc', 'rgba(255,220,170,'],
    ['#fff4fa', '#ffc0e0', 'rgba(255,140,190,'],
    ['#fff2e8', '#ffb890', 'rgba(255,130,96,']
  ];

  function makeSprite(pi) {
    var s = 64, c = document.createElement('canvas');
    c.width = s; c.height = s;
    var x = c.getContext('2d');
    var p = PAL[pi];
    var g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, p[0]);
    g.addColorStop(0.16, p[1]);
    g.addColorStop(0.36, p[2] + '0.55)');
    g.addColorStop(0.68, p[2] + '0.14)');
    g.addColorStop(1, p[2] + '0)');
    x.fillStyle = g;
    x.fillRect(0, 0, s, s);
    return c;
  }
  for (var k = 0; k < PAL.length; k++) sprites.push(makeSprite(k));

  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function smooth(v) { v = clamp01(v); return v * v * (3 - 2 * v); }

  function spawn(initial) {
    /* size tiers (half of the previous draw sizes): mostly tiny sparks, a few soft discs */
    var r = Math.random(), tier, size, alpha;
    if (r < 0.70) {           /* tiny sparks */
      tier = 0;
      size = rand(0.7, 2.3);  /* draw size (px) at reference depth */
      alpha = rand(0.5, 0.95);
    } else if (r < 0.93) {    /* mid dust */
      tier = 1;
      size = rand(2.3, 5.5);
      alpha = rand(0.28, 0.58);
    } else {                  /* large soft bokeh */
      tier = 2;
      size = rand(8, 22);
      alpha = rand(0.07, 0.2);
    }
    return {
      ang: rand(0, Math.PI * 2),  /* outward ray from the centre */
      p: initial ? Math.random() : 0, /* 0 = centre, 1 = rim */
      sw: rand(0, 0.035),         /* slow angular wander */
      sf: rand(0.25, 0.75),
      sp: rand(0, Math.PI * 2),
      size: size,
      tier: tier,
      color: Math.floor(Math.random() * PAL.length),
      a: alpha,
      tw: rand(0.5, 1.6),         /* twinkle speed */
      tp: rand(0, Math.PI * 2)
    };
  }

  function resize() {
    var rect = canvas.parentNode && canvas.parentNode.getBoundingClientRect ? canvas.parentNode.getBoundingClientRect() : canvas.getBoundingClientRect();
    var w = Math.max(1, Math.round(rect.width || window.innerWidth));
    var h = Math.max(1, Math.round(rect.height || window.innerHeight));
    dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === W && h === H && parts.length) return;
    W = w; H = h;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    /* density scales with area: double the previous field, capped for perf */
    var target = Math.round(Math.min(720, Math.max(220, (W * H) / 2300)));
    parts = [];
    for (var i = 0; i < target; i++) parts.push(spawn(true));
    if (reduce) draw(0);
  }

  /* distance from the centre to the viewport edge along an angle */
  function edgeRadius(ang, halfW, halfH) {
    var dx = Math.cos(ang), dy = Math.sin(ang);
    var tx = Math.abs(dx) > 1e-4 ? halfW / Math.abs(dx) : 1e9;
    var ty = Math.abs(dy) > 1e-4 ? halfH / Math.abs(dy) : 1e9;
    return Math.min(tx, ty);
  }

  function draw(t) {
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    var halfW = W * 0.5, halfH = H * 0.5;
    for (var i = 0; i < parts.length; i++) {
      var q = parts[i];
      var p = q.p;
      /* fade in near the centre, fade out at the rim (matches the forward drift) */
      var fadeIn = smooth((p - 0.01) / 0.10);
      var fadeOut = 1 - smooth((p - 0.82) / 0.18);
      if (fadeIn <= 0.002 || fadeOut <= 0.002) continue;
      var ang = q.ang + Math.sin(t * q.sf + q.sp) * q.sw;
      var R = edgeRadius(ang, halfW, halfH) * 1.04;
      var rad = Math.pow(p, 1.06) * R;
      var x = halfW + Math.cos(ang) * rad;
      var y = halfH + Math.sin(ang) * rad;
      /* grows as it approaches the viewer */
      var s = q.size * (0.62 + 0.58 * p);
      /* sparkle: each particle breathes in brightness, some pulse sharper */
      var tw = q.tier === 0 ? (0.58 + 0.42 * Math.sin(t * q.tw + q.tp)) : (0.78 + 0.22 * Math.sin(t * q.tw * 0.6 + q.tp));
      var a = q.a * tw * fadeIn * fadeOut;
      if (a <= 0.01) continue;
      ctx.globalAlpha = a;
      ctx.drawImage(sprites[q.color], x - s / 2, y - s / 2, s, s);
      if (q.tier === 0 && tw > 0.82) {
        /* brief accent glint on the brightest tiny sparks */
        ctx.globalAlpha = a * 0.85;
        ctx.drawImage(sprites[0], x - s * 0.9, y - s * 0.9, s * 1.8, s * 1.8);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  var last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!W || !H) return;
    if (document.hidden) { last = 0; return; }
    if (reduce) return;
    if (root && !root.classList.contains('is-showcase')) { last = 0; return; }
    var dt = last ? Math.min((now - last) / 1000, 0.05) : 0.016;
    last = now;
    var t = now / 1000;
    for (var i = 0; i < parts.length; i++) {
      var q = parts[i];
      /* outward toward the rim; slower near the edge so the field fills the frame */
      q.p += dt * (0.095 - 0.07 * q.p);
      if (q.p >= 1) parts[i] = spawn(false);
    }
    draw(t);
  }

  resize();
  var rzT = 0;
  window.addEventListener('resize', function () {
    clearTimeout(rzT);
    rzT = setTimeout(resize, 120);
  }, { passive: true });
  if (window.ResizeObserver && canvas.parentNode) {
    new ResizeObserver(function () { clearTimeout(rzT); rzT = setTimeout(resize, 120); }).observe(canvas.parentNode);
  }
  if (reduce) draw(0);
  else requestAnimationFrame(frame);
})();