/* ------------------------------------------------------------------
   Scroll-driven colour theme for the page below the opener.

   The MoltenMetal background (assets/molten-metal.js) and the page's own
   colour tokens move through three palettes as the visitor scrolls past
   the hand scene. Distances are counted in FULL SCREENS from the end of
   the opener track — the moment the pinned hand stage lets go of the
   page and the content below starts to show:

     0 → 1 screen       dark purple   (held for one full scroll)
     1 → 1.85 screens   ease into the orange shade
     1.85 → 2.25        orange shade  (held — "the next full scroll")
     2.25 → 3 screens   ease into the darker purple, held to the end

   Colours are interpolated in plain sRGB, eased with smoothstep, and the
   displayed distance is itself lerped towards the scroll target each
   frame so the tint glides instead of snapping.
   ------------------------------------------------------------------ */
(function () {
  var root = document.documentElement;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* page tokens in 0..255 (line: r,g,b + alpha); c1..c3 are the shader's 0..1 vec3s */
  var THEMES = {
    purple: {
      paper: [22, 14, 44], ink: [245, 241, 252], muted: [189, 177, 220], soft: [217, 207, 240],
      accent: [255, 143, 208], line: [255, 255, 255, 0.16],
      c1: [0.322, 0.153, 0.788], c2: [0.722, 0.467, 1.0], c3: [0.953, 0.914, 1.0],
      bright: 2.05, opacity: 1.0
    },
    orange: {
      paper: [143, 61, 16], ink: [255, 247, 238], muted: [240, 205, 170], soft: [255, 226, 198],
      accent: [255, 212, 138], line: [255, 242, 230, 0.26],
      c1: [0.722, 0.263, 0.039], c2: [1.0, 0.596, 0.22], c3: [1.0, 0.89, 0.722],
      bright: 1.75, opacity: 0.82
    },
    deep: {
      paper: [12, 7, 24], ink: [243, 240, 249], muted: [173, 162, 200], soft: [207, 197, 228],
      accent: [207, 169, 255], line: [255, 255, 255, 0.15],
      c1: [0.227, 0.106, 0.561], c2: [0.545, 0.361, 0.941], c3: [0.902, 0.851, 1.0],
      bright: 1.95, opacity: 1.0
    }
  };

  /* [full screens past the hand scene, theme]; smoothstep between neighbours */
  var STOPS = [[0, 'purple'], [1, 'purple'], [1.85, 'orange'], [2.25, 'orange'], [3, 'deep']];

  function smooth(t) { return t * t * (3 - 2 * t); }
  function mix(a, b, u) { return a + (b - a) * u; }
  function mixArr(a, b, u) {
    var o = new Array(a.length);
    for (var i = 0; i < a.length; i++) o[i] = mix(a[i], b[i], u);
    return o;
  }

  function paletteAt(d) {
    if (d <= STOPS[0][0]) return THEMES[STOPS[0][1]];
    for (var i = 0; i < STOPS.length - 1; i++) {
      var a = STOPS[i], b = STOPS[i + 1];
      if (d <= b[0]) {
        var A = THEMES[a[1]], B = THEMES[b[1]];
        if (A === B) return A;
        var u = smooth((d - a[0]) / (b[0] - a[0]));
        return {
          paper: mixArr(A.paper, B.paper, u), ink: mixArr(A.ink, B.ink, u),
          muted: mixArr(A.muted, B.muted, u), soft: mixArr(A.soft, B.soft, u),
          accent: mixArr(A.accent, B.accent, u), line: mixArr(A.line, B.line, u),
          c1: mixArr(A.c1, B.c1, u), c2: mixArr(A.c2, B.c2, u), c3: mixArr(A.c3, B.c3, u),
          bright: mix(A.bright, B.bright, u), opacity: mix(A.opacity, B.opacity, u)
        };
      }
    }
    return THEMES[STOPS[STOPS.length - 1][1]];
  }

  var opener = document.querySelector('[data-opener]');
  var pin = opener ? opener.querySelector('.opener__pin') : null;
  var metaTheme = document.querySelector('meta[name="theme-color"]');
  var metal = window.moltenMetal || null;

  /* scroll position where the opener track ends (the hand stage lets go) */
  function handSceneEnd() {
    if (!opener) return 0;
    return Math.max(0, opener.offsetHeight - (pin ? pin.offsetHeight : (window.innerHeight || 1)));
  }

  /* how many full screens the page has scrolled past the hand scene */
  function targetScreens() {
    var H = window.innerHeight || 1;
    var d = ((window.pageYOffset || 0) - handSceneEnd()) / H;
    return d > 0 ? d : 0;
  }

  function css(a, alpha) {
    return 'rgba(' + Math.round(a[0]) + ',' + Math.round(a[1]) + ',' + Math.round(a[2]) + ',' +
      (alpha == null ? 1 : Number(alpha.toFixed(3))) + ')';
  }
  function hex(a) {
    function h(v) { v = Math.max(0, Math.min(255, Math.round(v))).toString(16); return v.length < 2 ? '0' + v : v; }
    return '#' + h(a[0]) + h(a[1]) + h(a[2]);
  }

  var lastSig = '';
  function apply(pal) {
    var v = {
      paper: css(pal.paper), ink: css(pal.ink), muted: css(pal.muted), soft: css(pal.soft),
      accent: css(pal.accent), line: css(pal.line, pal.line[3])
    };
    var c1 = pal.c1.map(function (n) { return n.toFixed(4); }).join(','),
        c2 = pal.c2.map(function (n) { return n.toFixed(4); }).join(','),
        c3 = pal.c3.map(function (n) { return n.toFixed(4); }).join(','),
        br = pal.bright.toFixed(3), op = pal.opacity.toFixed(3);
    var sig = [v.paper, v.ink, v.muted, v.soft, v.accent, v.line, c1, c2, c3, br, op].join('|');
    if (sig === lastSig) return;
    lastSig = sig;

    root.style.setProperty('--paper', v.paper);
    root.style.setProperty('--ink', v.ink);
    root.style.setProperty('--muted', v.muted);
    root.style.setProperty('--soft', v.soft);
    root.style.setProperty('--accent', v.accent);
    root.style.setProperty('--line', v.line);
    if (metaTheme) metaTheme.setAttribute('content', hex(pal.paper));

    /* the background component reads its uniforms every frame */
    if (metal && metal.uniforms) {
      var u = metal.uniforms;
      u.uColor1 = pal.c1.slice();
      u.uColor2 = pal.c2.slice();
      u.uColor3 = pal.c3.slice();
      u.uBrightness = pal.bright;
      u.uOpacity = pal.opacity;
    }
  }

  /* boot: resume right at the current scroll position */
  var cur = targetScreens();
  apply(paletteAt(cur));

  function frame() {
    requestAnimationFrame(frame);
    var t = targetScreens();
    if (reduce) {
      cur = t;
    } else {
      cur += (t - cur) * 0.085;
      if (Math.abs(t - cur) < 0.0006) cur = t;
    }
    apply(paletteAt(cur));
  }
  requestAnimationFrame(frame);
})();
