/* Gallery foreground particle drift — canvas field that lives inside
   .opener__showcase (index: #gallery-bokeh). While the carousel showcase is up
   it floats a dense field of warm dust in front of the cards: mostly tiny gold /
   white / pink sparks, some mid dust, and a few large soft bokeh discs. All of
   them drift upward on their own velocity, wander on slow sine paths and
   twinkle gently; they wrap around the edges. Only animates while
   `.opener.is-showcase` is on and the tab is visible. Respects
   prefers-reduced-motion (one static frame, no drift). */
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

  function spawn(initial) {
    /* size tiers: most are tiny sparks, a few are larger soft discs */
    var r = Math.random(), tier, size, alpha;
    if (r < 0.70) {           /* tiny sparks */
      tier = 0;
      size = rand(1.4, 4.6);  /* draw size (px); visible core ~1/3 of this */
      alpha = rand(0.5, 0.95);
    } else if (r < 0.93) {    /* mid dust */
      tier = 1;
      size = rand(4.6, 11);
      alpha = rand(0.28, 0.58);
    } else {                  /* large soft bokeh */
      tier = 2;
      size = rand(16, 44);
      alpha = rand(0.07, 0.2);
    }
    return {
      x: rand(-20, W + 20),
      y: initial ? rand(-20, H + 20) : rand(H * 0.35, H + 40),
      vx: rand(-11, 11),
      vy: rand(-24, -6) * (tier === 2 ? 0.55 : 1),
      sw: rand(8, 26),            /* sine wander amplitude */
      sf: rand(0.25, 0.75),       /* wander frequency */
      sp: rand(0, Math.PI * 2),
      size: size,
      tier: tier,
      color: Math.floor(Math.random() * PAL.length),
      a: alpha,
      tw: rand(0.5, 1.6),         /* twinkle speed */
      tp: rand(0, Math.PI * 2),
      rot: rand(0, Math.PI * 2)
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
    /* density scales with area: roughly one particle per 4600 px², more on small screens */
    var target = Math.round(Math.min(360, Math.max(110, (W * H) / 4600)));
    parts = [];
    for (var i = 0; i < target; i++) parts.push(spawn(true));
    if (reduce) draw(0);
  }

  function draw(t) {
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < parts.length; i++) {
      var q = parts[i];
      var wob = Math.sin(t * q.sf + q.sp) * q.sw;
      var x = q.x + wob;
      var y = q.y;
      /* sparkle: each particle breathes in brightness, some pulse sharper */
      var tw = q.tier === 0 ? (0.58 + 0.42 * Math.sin(t * q.tw + q.tp)) : (0.78 + 0.22 * Math.sin(t * q.tw * 0.6 + q.tp));
      var a = q.a * tw;
      if (a <= 0.01) continue;
      var s = q.size;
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
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      /* wrap with a margin so nothing pops at the edges */
      var m = q.size + q.sw + 20;
      if (q.x < -m) q.x = W + m;
      else if (q.x > W + m) q.x = -m;
      if (q.y < -m) { q.y = H + m; q.x = rand(-20, W + 20); }
      else if (q.y > H + m) { q.y = -m; q.x = rand(-20, W + 20); }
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