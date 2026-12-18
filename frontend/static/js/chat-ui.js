/**
 * TravelBot — Mosaic Prompt Studio Visual Engine
 * Pure Vanilla JS powering the WebGL mosaic/prism/waves sky, code-drawn pixel
 * typography with pointer-repel & shimmer, liquid-glass sheen, typing placeholder,
 * scope chips, transport selector menu, and responsive mobile nav drawer.
 */
(function () {
  'use strict';

  const root = document.getElementById('mpt-root');
  if (!root) return;

  const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* --------------------------------------------------------------------------
     1. Pixel Font Renderer & 7x7 Pixel Icons
     -------------------------------------------------------------------------- */
  const GLYPHS = {
    A: '.###./#...#/#...#/#####/#...#/#...#/#...#',
    B: '####./#...#/#...#/####./#...#/#...#/####.',
    C: '.###./#...#/#..../#..../#..../#...#/.###.',
    D: '####./#...#/#...#/#...#/#...#/#...#/####.',
    E: '#####/#..../#..../####./#..../#..../#####',
    F: '#####/#..../#..../####./#..../#..../#....',
    G: '.###./#...#/#..../#.###/#...#/#...#/.####',
    H: '#...#/#...#/#...#/#####/#...#/#...#/#...#',
    I: '###/.#./.#./.#./.#./.#./###',
    J: '..###/...#./...#./...#./...#./#..#./.##..',
    K: '#...#/#..#./#.#../##.../#.#../#..#./#...#',
    L: '#..../#..../#..../#..../#..../#..../#####',
    M: '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#',
    N: '#...#/##..#/#.#.#/#..##/#...#/#...#/#...#',
    O: '.###./#...#/#...#/#...#/#...#/#...#/.###.',
    P: '####./#...#/#...#/####./#..../#..../#....',
    Q: '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#',
    R: '####./#...#/#...#/####./#.#../#..#./#...#',
    S: '.####/#..../#..../.###./....#/....#/####.',
    T: '#####/..#../..#../..#../..#../..#../..#..',
    U: '#...#/#...#/#...#/#...#/#...#/#...#/.###.',
    V: '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
    W: '#...#/#...#/#...#/#.#.#/#.#.#/#.#.#/.#.#.',
    X: '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
    Y: '#...#/#...#/.#.#./..#../..#../..#../..#..',
    Z: '#####/....#/...#./..#../.#.../#..../#####',
    a: '...../...../.###./....#/.####/#...#/.####',
    b: '#..../#..../####./#...#/#...#/#...#/####.',
    c: '..../..../.###/#.../#.../#.../.###',
    d: '....#/....#/.####/#...#/#...#/#...#/.####',
    e: '...../...../.###./#...#/#####/#..../.###.',
    f: '.##/#../###/#../#../#../#..',
    g: '...../...../.####/#...#/#...#/.####/....#/.###.',
    h: '#..../#..../####./#...#/#...#/#...#/#...#',
    i: '#/./#/#/#/#/#',
    j: '..#/.../..#/..#/..#/..#/..#/##.',
    k: '#.../#.../#..#/#.#./##../#.#./#..#',
    l: '#./#./#./#./#./#./.#',
    m: '...../...../##.#./#.#.#/#.#.#/#...#/#...#',
    n: '...../...../####./#...#/#...#/#...#/#...#',
    o: '...../...../.###./#...#/#...#/#...#/.###.',
    p: '...../...../####./#...#/#...#/####./#..../#....',
    q: '...../...../.####/#...#/#...#/.####/....#/....#',
    r: '..../..../#.##/##../#.../#.../#...',
    s: '...../...../.####/#..../.###./....#/####.',
    t: '.#../.#../####/.#../.#../.#../..##',
    u: '...../...../#...#/#...#/#...#/#...#/.####',
    v: '...../...../#...#/#...#/#...#/.#.#./..#..',
    w: '...../...../#...#/#...#/#.#.#/#.#.#/.#.#.',
    x: '...../...../#...#/.#.#./..#../.#.#./#...#',
    y: '...../...../#...#/#...#/#...#/.####/....#/.###.',
    z: '...../...../#####/...#./..#../.#.../#####',
    '.': '././././././#',
    ',': '././././././#/#',
    "'": '#/#/././././.',
    '!': '#/#/#/#/#/./#',
    '-': '.../.../.../###/.../.../...'
  };

  function layoutPixels(text) {
    const glyphs = [];
    let x = 0;
    for (const ch of text) {
      const g = GLYPHS[ch] || GLYPHS[ch.toUpperCase()];
      if (!g) {
        x += 3;
        continue;
      }
      const rows = g.split('/');
      const w = Math.max(...rows.map((r) => r.length));
      const cells = [];
      rows.forEach((r, y) => {
        for (let i = 0; i < r.length; i++) {
          if (r[i] === '#') cells.push([x + i, y]);
        }
      });
      glyphs.push({ x, w, cells });
      x += w + 1;
    }
    return { width: Math.max(1, x - 1), height: 8, glyphs };
  }

  function mountPixelTexts() {
    const targets = Array.from(document.querySelectorAll('[data-pixel-text]'));
    const layouts = targets.map((el) => ({
      el,
      text: el.getAttribute('data-pixel-text') || '',
      layout: layoutPixels(el.getAttribute('data-pixel-text') || '')
    }));

    const h1Lines = layouts.filter((item) => item.el.closest('.mpt-h1'));
    const h1MaxWidth = h1Lines.length
      ? Math.max(...h1Lines.map((item) => item.layout.width + 1))
      : 100;

    const svgNS = 'http://www.w3.org/2000/svg';
    layouts.forEach(({ el, layout }) => {
      const vw = layout.width + 1;
      const vh = layout.height + 1;
      const maxW = el.closest('.mpt-h1') ? h1MaxWidth : vw;

      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('class', el.className);
      svg.setAttribute('viewBox', `-0.5 -0.5 ${vw} ${vh}`);
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      svg.style.setProperty('--w', String(vw));
      svg.style.setProperty('--wmax', String(maxW));
      svg.style.aspectRatio = `${vw} / ${vh}`;

      layout.glyphs.forEach((g) => {
        const group = document.createElementNS(svgNS, 'g');
        group.setAttribute('class', 'mpt-glyph');
        g.cells.forEach(([cx, cy]) => {
          const rect = document.createElementNS(svgNS, 'rect');
          rect.setAttribute('class', 'mpt-px');
          rect.setAttribute('x', (cx + 0.06).toFixed(2));
          rect.setAttribute('y', (cy + 0.06).toFixed(2));
          rect.setAttribute('width', '0.88');
          rect.setAttribute('height', '0.88');
          rect.setAttribute('rx', '0.16');
          rect.dataset.x = (cx + 0.06).toFixed(2);
          rect.dataset.y = (cy + 0.06).toFixed(2);
          group.appendChild(rect);
        });
        svg.appendChild(group);
      });

      el.replaceWith(svg);
    });
  }

  /* --------------------------------------------------------------------------
     2. Pixel Headline Shimmer & Pointer Repel
     -------------------------------------------------------------------------- */
  function initHeadlineInteractions() {
    if (prefersReducedMotion()) return;

    const h1 = document.querySelector('.mpt-h1');
    if (!h1) return;

    const heroPx = Array.from(h1.querySelectorAll('.mpt-px'));
    if (!heroPx.length) return;

    // Gentle pixel accent shimmer
    function shimmer() {
      const count = Math.min(7, heroPx.length);
      for (let i = 0; i < count; i++) {
        const el = heroPx[Math.floor(Math.random() * heroPx.length)];
        window.setTimeout(() => el.classList.add('is-lit'), i * 80);
        window.setTimeout(() => el.classList.remove('is-lit'), 900 + i * 80);
      }
      window.setTimeout(shimmer, 1800 + Math.random() * 1400);
    }
    window.setTimeout(shimmer, 1200);

    // Pointer repel on pixel rects
    const svgs = Array.from(h1.querySelectorAll('.mpt-ptext'));
    const pts = svgs.map((svg) =>
      Array.from(svg.querySelectorAll('.mpt-px')).map((el) => ({
        el,
        ox: Number(el.dataset.x || 0),
        oy: Number(el.dataset.y || 0),
        x: Number(el.dataset.x || 0),
        y: Number(el.dataset.y || 0),
        tx: Number(el.dataset.x || 0),
        ty: Number(el.dataset.y || 0)
      }))
    );

    let lastPtr = { x: -1e4, y: -1e4 };
    let rafId = 0;
    const RADIUS = 3.4;

    function tickRepel() {
      let moving = false;
      svgs.forEach((svg, si) => {
        const r = svg.getBoundingClientRect();
        const vbW = svg.viewBox.baseVal.width || 1;
        const unit = r.width / vbW;
        if (!unit) return;
        const ux = (lastPtr.x - r.left) / unit - 0.5;
        const uy = (lastPtr.y - r.top) / unit - 0.5;

        pts[si].forEach((p) => {
          const dx = p.ox + 0.44 - ux;
          const dy = p.oy + 0.44 - uy;
          const d = Math.hypot(dx, dy);
          if (d < RADIUS) {
            const push = (1 - d / RADIUS) * 1.45;
            const nx = d ? dx / d : 0;
            const ny = d ? dy / d : -1;
            p.tx = p.ox + nx * push;
            p.ty = p.oy + ny * push;
          } else {
            p.tx = p.ox;
            p.ty = p.oy;
          }
          p.x += (p.tx - p.x) * 0.22;
          p.y += (p.ty - p.y) * 0.22;
          if (Math.abs(p.tx - p.x) > 0.005 || Math.abs(p.ty - p.y) > 0.005) {
            moving = true;
          }
          p.el.setAttribute('x', p.x.toFixed(3));
          p.el.setAttribute('y', p.y.toFixed(3));
        });
      });

      if (moving || lastPtr.x > -1000) {
        rafId = window.requestAnimationFrame(tickRepel);
      } else {
        rafId = 0;
      }
    }

    h1.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      lastPtr = { x: e.clientX, y: e.clientY };
      if (!rafId) rafId = window.requestAnimationFrame(tickRepel);
    });

    h1.addEventListener('pointerleave', () => {
      lastPtr = { x: -1e4, y: -1e4 };
      if (!rafId) rafId = window.requestAnimationFrame(tickRepel);
    });
  }

  /* --------------------------------------------------------------------------
     3. Living WebGL Sky (Mosaic -> Prism -> Coastal Waves, Zero Violet)
     -------------------------------------------------------------------------- */
  function initWebGLSky() {
    const sky = document.getElementById('mpt-sky');
    if (!sky) return;

    const canvas = document.createElement('canvas');
    canvas.className = 'mpt-canvas';
    sky.prepend(canvas);

    const gl = canvas.getContext('webgl', {
      antialias: false,
      premultipliedAlpha: false,
      powerPreference: 'low-power'
    });
    if (!gl) {
      root.dataset.sky = 'fallback';
      canvas.remove();
      return;
    }

    const VERT = 'attribute vec2 aPos;void main(){gl_Position=vec4(aPos,0.0,1.0);}';
    const FRAG = `precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uMix;
uniform vec2 uPtr;
uniform float uPtrOn;
uniform vec3 uAccent;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p){ float v = 0.0; float a = 0.5; for (int i = 0; i < 4; i++){ v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return v; }
vec3 oceanSpec(float x){
  return mix(vec3(0.28, 0.65, 0.94), vec3(0.45, 0.90, 0.84), 0.5 + 0.5 * sin(6.28318 * x));
}

/* Studio Hero: Mosaic of soft light, quantized into rounded tiles. */
vec3 mosaic(vec2 frag){
  float cell = max(uRes.y / 30.0, 9.0);
  vec2 id = floor(frag / cell);
  vec2 f = fract(frag / cell);
  vec2 p = (id + 0.5) * cell / uRes.y;
  float ax = uRes.x / uRes.y;
  float t = uTime * 0.07;
  vec2 l1 = vec2(ax * 0.5 + 0.38 * sin(t * 2.1), 0.56 + 0.14 * cos(t * 1.7));
  vec2 l2 = vec2(ax * 0.5 - 0.55 * cos(t * 1.3), 0.2 + 0.1 * sin(t * 2.3));
  vec2 l3 = vec2(ax * 0.5 + 0.62 * cos(t * 0.9 + 2.0), 0.86 + 0.08 * sin(t * 1.1));
  float L = 0.62 * exp(-2.6 * dot(p - l1, p - l1)) + 0.42 * exp(-3.8 * dot(p - l2, p - l2)) + 0.3 * exp(-5.0 * dot(p - l3, p - l3));
  L += uPtrOn * 0.5 * exp(-14.0 * dot(p - uPtr, p - uPtr));
  float n = fbm(p * 3.0 + vec2(t * 1.6, -t * 1.1));
  L *= 0.45 + n;
  float h = hash(id);
  L *= 0.8 + 0.28 * sin(uTime * (0.5 + h * 1.4) + h * 40.0);
  L = clamp(L, 0.0, 1.0);
  L = floor(L * 8.0 + h * 0.6) / 8.0;
  vec2 q = abs(f - 0.5);
  float tile = smoothstep(0.47, 0.41, max(q.x, q.y));
  vec3 cool = vec3(0.54, 0.72, 0.92);
  vec3 warm = vec3(0.92, 0.88, 0.78);
  vec3 col = mix(cool, warm, smoothstep(0.25, 0.75, n)) * L * 0.58;
  col = mix(col, uAccent * L * 0.78, 0.24 * L);
  col *= tile * (0.82 + 0.36 * f.y);
  return col + vec3(0.014, 0.020, 0.032);
}

/* Capabilities: Diagonal prismatic facets on slate blue. */
vec3 prism(vec2 frag){
  vec2 p = frag / uRes.y;
  float t = uTime * 0.05;
  vec3 col = mix(vec3(0.05, 0.08, 0.14), vec3(0.14, 0.22, 0.32), smoothstep(-0.2, 1.3, p.y + p.x * 0.15));
  float d = dot(p, normalize(vec2(1.0, -0.58)));
  float warp = fbm(vec2(d * 1.2 - t, p.y * 0.8 + t)) * 0.7;
  float bands = d * 2.6 + warp - t * 1.6;
  float s = fract(bands);
  float facet = smoothstep(0.0, 0.03, s) * (1.0 - smoothstep(0.03, 0.6, s));
  vec3 spec = oceanSpec(bands * 0.31 + p.y * 0.25 + t * 0.5);
  float beam = exp(-pow((d - (0.55 + 0.35 * sin(t * 2.0))) * 2.4, 2.0));
  col += spec * facet * (0.10 + 0.30 * beam);
  col += spec * beam * 0.06;
  float glint = pow(max(0.0, 1.0 - abs(s - 0.02) * 30.0), 3.0) * beam;
  col += vec3(0.88, 0.95, 1.0) * glint * 0.22;
  col += uAccent * 0.03;
  return col;
}

/* Sample Trips: Flowing cyan & ice silk waves on deep marine slate. */
vec3 waves(vec2 frag){
  vec2 p = frag / uRes.y;
  float t = uTime * 0.11;
  vec3 col = mix(vec3(0.04, 0.07, 0.11), vec3(0.08, 0.19, 0.24), smoothstep(0.0, 1.1, p.y));
  for (int i = 0; i < 5; i++){
    float fi = float(i);
    float y = 0.52 + (fi - 2.0) * 0.055
      + 0.16 * sin(p.x * (1.5 + fi * 0.3) + t * (1.0 + fi * 0.22) + fi * 1.7)
      + 0.05 * sin(p.x * 3.7 - t * 1.4 + fi * 2.3);
    float dist = abs(p.y - y);
    vec3 c = oceanSpec(fi * 0.18 + p.x * 0.12 - t * 0.25);
    col += c * (exp(-dist * 42.0) * 0.26 + exp(-dist * 7.0) * 0.05);
  }
  col *= 0.88 + 0.24 * fbm(p * 2.2 + t);
  return col;
}

void main(){
  vec2 frag = gl_FragCoord.xy;
  float m = clamp(uMix, 0.0, 2.0);
  vec3 a; vec3 b = vec3(0.0); float k;
  if (m < 1.0) { k = m; a = mosaic(frag); if (k > 0.001) b = prism(frag); }
  else { k = m - 1.0; a = prism(frag); if (k > 0.001) b = waves(frag); }
  float cell = max(uRes.y / 30.0, 9.0);
  float thr = hash(floor(frag / cell) + 7.0) * 0.65 + (frag.y / uRes.y) * 0.35;
  float w = smoothstep(thr - 0.06, thr + 0.06, k * 1.12 - 0.06);
  vec3 col = mix(a, b, w);
  vec2 uv = frag / uRes;
  float vig = smoothstep(1.25, 0.25, length((uv - 0.5) * vec2(1.0, 1.15)));
  col *= 0.56 + 0.44 * vig;
  col += (hash(frag + fract(uTime)) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

    function compile(type, src) {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    }

    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) {
      root.dataset.sky = 'fallback';
      canvas.remove();
      return;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      root.dataset.sky = 'fallback';
      canvas.remove();
      return;
    }
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const U = {
      res: gl.getUniformLocation(prog, 'uRes'),
      time: gl.getUniformLocation(prog, 'uTime'),
      mix: gl.getUniformLocation(prog, 'uMix'),
      ptr: gl.getUniformLocation(prog, 'uPtr'),
      ptrOn: gl.getUniformLocation(prog, 'uPtrOn'),
      accent: gl.getUniformLocation(prog, 'uAccent')
    };
    gl.uniform3f(U.accent, 0.55, 0.78, 1.0);
    root.dataset.sky = 'webgl';

    let w = 0;
    let h = 0;
    let dirty = true;
    const ptr = [0.5, 0.5];
    let targetPtrOn = 0;
    let ptrOn = 0;

    function size() {
      const r = sky.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio || 1, 1.5) * 0.75;
      w = Math.max(1, Math.round(r.width * scale));
      h = Math.max(1, Math.round(r.height * scale));
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
      dirty = true;
    }
    size();
    if (window.ResizeObserver) new ResizeObserver(size).observe(sky);
    else window.addEventListener('resize', size);

    function computeScrollMix() {
      const featuresEl = document.getElementById('features');
      const presetsEl = document.getElementById('presets');
      if (!featuresEl || !presetsEl) return 0;

      const vh = window.innerHeight || 900;
      const fTop = featuresEl.getBoundingClientRect().top;
      const pTop = presetsEl.getBoundingClientRect().top;

      const a = Math.max(0, Math.min(1, (vh * 0.85 - fTop) / (vh * 0.65)));
      const b = Math.max(0, Math.min(1, (vh * 0.85 - pTop) / (vh * 0.65)));
      return a + b;
    }

    const t0 = performance.now();
    let rafId = 0;
    const reduced = prefersReducedMotion();

    function drawFrame(now) {
      rafId = window.requestAnimationFrame(drawFrame);
      if (reduced && !dirty) return;
      dirty = false;
      ptrOn += (targetPtrOn - ptrOn) * 0.08;
      gl.uniform2f(U.res, w, h);
      gl.uniform1f(U.time, reduced ? 12.0 : (now - t0) / 1000);
      gl.uniform1f(U.mix, computeScrollMix());
      gl.uniform2f(U.ptr, ptr[0], ptr[1]);
      gl.uniform1f(U.ptrOn, reduced ? 0 : ptrOn);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    window.addEventListener('scroll', () => { dirty = true; }, { passive: true });
    root.addEventListener('pointermove', (e) => {
      const r = sky.getBoundingClientRect();
      ptr[0] = (e.clientX - r.left) / (r.height || 1);
      ptr[1] = (r.bottom - e.clientY) / (r.height || 1);
      targetPtrOn = 1;
      dirty = true;
    });
    root.addEventListener('pointerleave', () => {
      targetPtrOn = 0;
    });

    rafId = window.requestAnimationFrame(drawFrame);
    window.addEventListener('beforeunload', () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    });
  }

  /* --------------------------------------------------------------------------
     4. Header Scroll Glass, Sliding Nav Pill & Mobile Sheet
     -------------------------------------------------------------------------- */
  function initNavigation() {
    const header = document.getElementById('mpt-header');
    const linksWrap = document.getElementById('mpt-links');
    const pill = document.getElementById('mpt-pill');
    const navItems = linksWrap ? Array.from(linksWrap.querySelectorAll('.mpt-link')) : [];
    const burger = document.getElementById('mpt-burger');
    const sheet = document.getElementById('mpt-sheet');

    function syncHeader() {
      if (!header) return;
      if (window.scrollY > 12) header.classList.add('is-scrolled');
      else header.classList.remove('is-scrolled');

      // Highlight section pill
      const sections = [
        { name: 'studio', el: document.getElementById('studio') },
        { name: 'features', el: document.getElementById('features') },
        { name: 'presets', el: document.getElementById('presets') }
      ];
      const mid = (window.innerHeight || 900) * 0.45;
      let activeName = 'studio';
      sections.forEach((s) => {
        if (!s.el) return;
        const r = s.el.getBoundingClientRect();
        if (r.top <= mid && r.bottom >= mid) activeName = s.name;
      });

      navItems.forEach((item) => {
        const isCurrent = item.dataset.nav === activeName;
        if (isCurrent) item.setAttribute('aria-current', 'true');
        else item.removeAttribute('aria-current');
      });

      if (pill && linksWrap) {
        const activeEl = linksWrap.querySelector('[aria-current="true"]');
        if (activeEl) {
          pill.style.opacity = '1';
          pill.style.width = `${activeEl.offsetWidth}px`;
          pill.style.transform = `translateX(${activeEl.offsetLeft}px)`;
        } else {
          pill.style.opacity = '0';
        }
      }
    }

    window.addEventListener('scroll', syncHeader, { passive: true });
    window.addEventListener('resize', syncHeader);
    syncHeader();

    function setSheetOpen(open) {
      if (!sheet || !burger) return;
      sheet.setAttribute('data-open', open ? 'true' : 'false');
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) sheet.removeAttribute('inert');
      else sheet.setAttribute('inert', '');
    }

    if (burger && sheet) {
      sheet.setAttribute('inert', '');
      burger.addEventListener('click', () => {
        const isOpen = sheet.getAttribute('data-open') === 'true';
        setSheetOpen(!isOpen);
      });
      sheet.querySelectorAll('a, button').forEach((el) => {
        el.addEventListener('click', () => setSheetOpen(false));
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && sheet.getAttribute('data-open') === 'true') {
          setSheetOpen(false);
          burger.focus();
        }
      });
    }
  }

  /* --------------------------------------------------------------------------
     5. Liquid-Glass Sheen, Auto-Typing Placeholder, Chips & Mode Menu
     -------------------------------------------------------------------------- */
  function initComposerUI() {
    // Pointer sheen on liquid-glass surfaces
    document.querySelectorAll('.mpt-studio, .mpt-glass').forEach((el) => {
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        el.style.setProperty('--mx', `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
        el.style.setProperty('--my', `${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
      });
    });

    // Typing placeholder prompts
    const input = document.getElementById('message');
    const ph = document.getElementById('chat-ph');
    const phText = document.getElementById('chat-ph-text');
    const sendBtn = document.getElementById('chat-send-btn');

    const SAMPLE_PROMPTS = [
      'Plan a 5-day trip from Delhi to Goa for 2 people with ₹50,000...',
      'Plan a 4-day heritage trip from Jaipur to Udaipur for 3 travelers under ₹28,000...',
      'Plan a 7-day international route from Mumbai to Tokyo for 2 people with ₹1,50,000...',
      'Suggest a 3-day weekend trip from Bengaluru to Coorg for 4 people with ₹18,000...'
    ];

    function syncInputState() {
      if (!input) return;
      const hasValue = input.value.trim().length > 0;
      if (sendBtn) sendBtn.setAttribute('data-ready', hasValue ? 'true' : 'false');
      if (ph) ph.style.display = input.value.length > 0 ? 'none' : '-webkit-box';
    }

    if (input) {
      input.addEventListener('input', syncInputState);
      input.addEventListener('focus', () => {
        if (phText && input.value.length === 0) {
          phText.textContent = 'Describe cities, travelers, days, and budget...';
        }
      });
      syncInputState();
    }

    if (phText && !prefersReducedMotion()) {
      let i = 0;
      let n = 0;
      let back = false;
      let timer = 0;

      function tickPrompt() {
        if (input && (document.activeElement === input || input.value.length > 0)) {
          timer = window.setTimeout(tickPrompt, 500);
          return;
        }
        const full = SAMPLE_PROMPTS[i % SAMPLE_PROMPTS.length];
        if (!back) {
          n++;
          phText.textContent = full.slice(0, n);
          if (n >= full.length) {
            back = true;
            timer = window.setTimeout(tickPrompt, 2100);
            return;
          }
          timer = window.setTimeout(tickPrompt, 26 + Math.random() * 34);
        } else {
          n = Math.max(0, n - 3);
          phText.textContent = full.slice(0, n);
          if (n === 0) {
            back = false;
            i++;
            timer = window.setTimeout(tickPrompt, 360);
            return;
          }
          timer = window.setTimeout(tickPrompt, 14);
        }
      }
      timer = window.setTimeout(tickPrompt, 700);
    } else if (phText) {
      phText.textContent = SAMPLE_PROMPTS[0];
    }

    // Scope Chips (City Trip / International / Weekend / Family)
    const chips = Array.from(document.querySelectorAll('#chat-scope-chips .mpt-chip'));
    chips.forEach((chip) => {
      chip.addEventListener('click', () => {
        chips.forEach((c) => c.setAttribute('aria-checked', 'false'));
        chip.setAttribute('aria-checked', 'true');
        window.tpChatContext = window.tpChatContext || {};
        window.tpChatContext.scope = chip.dataset.scope || '';
      });
    });

    // Transport Preference Menu
    const modeBtn = document.getElementById('mode-menu-btn');
    const modeMenu = document.getElementById('mode-menu');
    const modeLabel = document.getElementById('mode-menu-label');
    const modeItems = modeMenu ? Array.from(modeMenu.querySelectorAll('[role="menuitemradio"]')) : [];

    function closeModeMenu(restoreFocus) {
      if (!modeBtn || !modeMenu) return;
      modeMenu.hidden = true;
      modeBtn.setAttribute('aria-expanded', 'false');
      if (restoreFocus) modeBtn.focus();
    }

    if (modeBtn && modeMenu) {
      modeBtn.addEventListener('click', () => {
        const isOpen = !modeMenu.hidden;
        if (isOpen) {
          closeModeMenu(false);
        } else {
          modeMenu.hidden = false;
          modeBtn.setAttribute('aria-expanded', 'true');
          if (modeItems[0]) modeItems[0].focus();
        }
      });

      modeItems.forEach((item) => {
        item.addEventListener('click', () => {
          modeItems.forEach((m) => m.setAttribute('aria-checked', 'false'));
          item.setAttribute('aria-checked', 'true');
          const modeVal = item.dataset.mode || 'Auto (ML)';
          if (modeLabel) modeLabel.textContent = modeVal;
          window.tpChatContext = window.tpChatContext || {};
          window.tpChatContext.transport = modeVal;
          closeModeMenu(true);
        });
      });

      modeMenu.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeModeMenu(true);
          return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const idx = modeItems.indexOf(document.activeElement);
          const next = (idx + (e.key === 'ArrowDown' ? 1 : -1) + modeItems.length) % modeItems.length;
          if (modeItems[next]) modeItems[next].focus();
        }
      });

      document.addEventListener('pointerdown', (e) => {
        if (!modeMenu.hidden && !modeMenu.contains(e.target) && !modeBtn.contains(e.target)) {
          closeModeMenu(false);
        }
      });
    }

    // Preset Prompt Buttons ("Use this prompt")
    document.querySelectorAll('[data-use-prompt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const text = btn.getAttribute('data-use-prompt') || '';
        if (input && text) {
          input.value = text;
          syncInputState();
          window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
          window.setTimeout(() => input.focus(), prefersReducedMotion() ? 0 : 450);
        }
      });
    });

    // Expose sync helper so chat.js can reset placeholder state after submit
    window.tpSyncChatInput = syncInputState;
  }

  mountPixelTexts();
  initHeadlineInteractions();
  initWebGLSky();
  initNavigation();
  initComposerUI();
})();
