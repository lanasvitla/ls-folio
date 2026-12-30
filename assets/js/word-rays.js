// Decorative light for one word in a translated heading. The original
// text remains selectable, with shaping and wrapping handled by the browser.
(() => {
  'use strict';
  const name = document.querySelector('.author-copy__eyebrow');
  const title = name || document.querySelector('.contact-intro__title, .about-row--intro .about-intro__title');
  if (!title) return;
  const text = (title.querySelector('b') || title).firstChild;
  if (text?.nodeType !== Node.TEXT_NODE) return;
  // Use the actual translation. The home signature includes both words and the gap.
  const word = name ? text.data.trim() : text.data.trim().split(/\s/u)[0];
  if (!word) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');
  const above = document.querySelector('.about-row--switch .switch') ||
                document.querySelector('.site-header');
  const portrait = name && document.querySelector('.author-portrait__img');
  const below = title.nextElementSibling;
  if (!above || !below) return;
  const start = text.data.indexOf(word);
  const letters = Array.from(word);
  let offset = start;
  const ranges = letters.map(ch => {
    const r = document.createRange();
    r.setStart(text, offset);
    offset += ch.length;
    r.setEnd(text, offset);
    return r;
  });
  const region = document.createRange();
  region.setStart(text, start);
  region.setEnd(text, offset);

  // Find silhouettes at a larger size once per font, independent of screen DPR.
  // For each sector keep the outermost patch of ink near its centre.
  const spokes = 7;
  // Bound GPU work for the full name. Keep each ray's colour tied to its letter.
  const litCount = Math.min(5, letters.filter(ch => ch.trim()).length);
  const rays = new Float32Array(3 * spokes * litCount);
  function outlines(style) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 160;
    const ctx = tile.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.font = style.fontWeight + ' 104px ' + style.fontFamily;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    return letters.map((ch, i) => {
      ctx.clearRect(0, 0, 160, 160);
      if (!ch.trim()) return [];
      ctx.fillText(style.textTransform === 'uppercase' ? ch.toUpperCase() : ch, 80, 80);
      const pixels = ctx.getImageData(0, 0, 160, 160).data;
      const edges = Array(spokes).fill(null);
      const phase = 0.39 * i;
      for (let y = 0; y < 160; y++) {
        for (let x = 0; x < 160; x++) {
          if (pixels[(160 * y + x) * 4 + 3] < 128) continue;
          const dx = (x - 80) / 104, dy = (y - 80) / 104;
          const angle = (Math.atan2(dy, dx) + Math.PI) * spokes / (2 * Math.PI) + phase;
          const n = Math.round(angle);
          const score = (dx * dx + dy * dy) * (1 - 1.7 * (angle - n) ** 2);
          const k = n % spokes;
          if (!edges[k] || score > edges[k].score) edges[k] = { dx, dy, score };
        }
      }
      return edges;
    });
  }

  // Positions are in font units. Project each lit edge away from the moving
  // source. A cool narrow fan sits inside a wider, softer coloured penumbra.
  function makeRenderer(canvas) {
    const gl = canvas.getContext('webgl', { alpha: true, depth: false, antialias: false,
      powerPreference: 'low-power' });
    if (!gl) return null;
    const program = gl.createProgram();
    function attach(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    attach(gl.VERTEX_SHADER, `
      attribute vec2 position;
      varying vec2 uv;
      void main() {
        uv = vec2(0.5 + 0.5 * position.x, 0.5 - 0.5 * position.y);
        gl_Position = vec4(position, 0., 1.);
      }`);
    attach(gl.FRAGMENT_SHADER, `
      precision highp float;
      varying vec2 uv;
      uniform vec2 size, lamp;
      uniform vec3 edge[${spokes * litCount}];
      uniform float clock;
      const bool signature = ${name ? 'true' : 'false'};
      // Source palette in sRGB: #36CCFF, #A899FF, #F4B4E5.
      const vec3 blue = vec3(54., 204., 255.) / 255.;
      const vec3 violet = vec3(168., 153., 255.) / 255.;
      const vec3 rose = vec3(244., 180., 229.) / 255.;
      void main() {
        vec2 p = uv * size - lamp;
        float tail = 0.;
        if (signature) {
          // Keep the rays rooted in the letters. Stretch only the outer fan.
          float side = p.x < 0. ? lamp.x : size.x - lamp.x;
          float dx = abs(p.x);
          tail = dx / clamp(side, 1., 52.);
          float travel = max(0., dx - 0.9);
          p.x = sign(p.x) * (min(dx, 0.9) + 0.8 * (sqrt(1. + 2.5 * travel) - 1.));
        }
        float r = length(p);
        float mist = 0.26 * exp(-0.62 * r * r);
        float energy = mist;
        vec3 pigment = blue * mist;
        for (int i = 0; i < ${spokes * litCount}; ++i) {
          vec2 arm = edge[i].xy - lamp;
          float len = length(arm);
          vec2 axis = arm / max(len, 0.001);
          float reach = dot(axis, p) - len;
          float s = max(0., reach);
          float seed = edge[i].z * 2.39;
          float drift = sin(clock + seed);
          float across = dot(p, vec2(axis.y, -axis.x));
          across += axis.x * axis.y * s * s * 0.014;
          float width = 0.067 + s * (0.145 + 0.033 * drift);
          float u = across / width;
          float weight = smoothstep(-0.06, 0.29, reach) * smoothstep(0.02, 0.23, len);
          weight *= exp(-0.17 * s - 0.95 * len * len);
          float ray = weight * (exp(-u*u) + 0.14 * exp(-0.15*u*u));
          float hue = r + 2.1 * sin(seed + clock * 0.62) + 0.6 * drift;
          vec3 tint = mix(blue, violet, smoothstep(-0.9, 4.5, hue));
          tint = mix(tint, rose, smoothstep(4.8, 11., hue));
          pigment += tint * ray;
          energy += ray;
        }
        // Feather within the space between the surrounding elements.
        float mask = smoothstep(0., 0.33, uv.y) * smoothstep(0., 0.28, 1. - uv.y);
        if (signature) {
          // Each end fades over its own available distance to the viewport edge.
          mask *= 1. - smoothstep(0.06, 1., tail);
          mask *= mix(1., 4. * uv.y * (1. - uv.y), smoothstep(0., 0.6, tail));
        } else {
          mask *= smoothstep(0., 0.11, min(uv.x, 1. - uv.x));
        }
        float coverage = mask * 0.48 * (1. - exp(-1.38 * energy));
        gl_FragColor = vec4(pigment * coverage / max(energy, 0.0001), coverage);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return null;
    }
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const pos = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    const uniform = name => gl.getUniformLocation(program, name);
    const size = uniform('size'), lamp = uniform('lamp'), points = uniform('edge[0]'), clock = uniform('clock');
    return {
      layout(w, h) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(size, w, h);
      },
      draw(x, y, t) {
        gl.uniform3fv(points, rays);
        gl.uniform2f(lamp, x, y);
        gl.uniform1f(clock, t);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    };
  }

  const surface = document.createElement('canvas');
  surface.setAttribute('aria-hidden', 'true');
  surface.style.cssText = 'position:absolute;pointer-events:none;z-index:-1;opacity:0;';
  let renderer, shapes, unavailable = false;
  let geometry, active = false, frame = 0, lastTime = 0, phase = 0;
  let x, y, aimX, aimY;

  function layout() {
    const style = getComputedStyle(text.parentElement);
    const fontSize = parseFloat(style.fontSize);
    const em = name ? fontSize * 1.55 : fontSize;
    const heading = title.getBoundingClientRect();
    const bounds = region.getBoundingClientRect();
    const centre = (bounds.left + bounds.right) / 2;
    // Only paint in the gap between actual neighbours, including at zoom.
    const photo = portrait && portrait.getBoundingClientRect();
    const stacked = photo && photo.bottom <= bounds.top;
    const upperLimit = stacked ? photo.bottom : above.getBoundingClientRect().bottom;
    const top = Math.max(upperLimit, bounds.top - (name ? 2.6 : 1.5) * em);
    const bottom = Math.min(below.getBoundingClientRect().top, bounds.bottom + em);
    const viewport = document.documentElement.clientWidth;
    const left = name ? 0 : Math.max(0, centre - 11 * em);
    const right = name ? viewport : Math.min(viewport, centre + 13 * em);
    const w = right - left, h = bottom - top;
    if (w <= 0 || h <= 0) return false;
    shapes ||= outlines(style);
    if (!shapes) return false;
    const ratio = Math.min(devicePixelRatio, 1.25, 1440 / w);
    if (surface.width !== Math.round(w * ratio)) surface.width = Math.round(w * ratio);
    if (surface.height !== Math.round(h * ratio)) surface.height = Math.round(h * ratio);
    Object.assign(surface.style, {
      left: (left - heading.left) + 'px', top: (top - heading.top) + 'px',
      width: w + 'px', height: h + 'px'
    });
    const boxes = ranges.map((r, i) => {
      const rect = r.getBoundingClientRect();
      const cx = (rect.left + rect.width / 2 - left) / em;
      const cy = (rect.top + rect.height / 2 - top) / em;
      const points = shapes[i].map((point, k) => point
        ? [cx + point.dx * fontSize / em, cy + point.dy * fontSize / em, i * spokes + k]
        : [-100, -100, 0]);
      return { end: rect.right - bounds.left, cx, cy, points };
    });
    const ink = boxes.filter(box => box.points.length);
    geometry = { em, boxes, ink, dx: bounds.left - left, dy: bounds.top - top };
    renderer.layout(w / em, h / em);
    return true;
  }

  function updateRays() {
    // Keep a window around the light. Outside it the falloff is already near zero.
    const { ink } = geometry;
    let first = 0;
    while (first + litCount < ink.length && x - ink[first].cx > ink[first + litCount].cx - x) first++;
    if (first === geometry.first) return;
    geometry.first = first;
    let offset = 0;
    for (let i = first; i < first + litCount; i++) {
      for (const point of ink[i].points) {
        rays.set(point, offset);
        offset += 3;
      }
    }
  }

  function paint(now) {
    const dt = Math.min(64, now - lastTime);
    lastTime = now;
    const follow = 1 - Math.exp(-dt / 95);
    x += (aimX - x) * follow;
    y += (aimY - y) * follow;
    phase += dt * 0.00038;
    updateRays();
    renderer.draw(x, y, phase);
    frame = requestAnimationFrame(paint);
  }

  function dismiss() {
    if (!active) return;
    cancelAnimationFrame(frame);
    active = false;
    if (name) {
      name.style.transition = reduced.matches ? 'none' : 'color 340ms ease';
      name.style.color = '';
    }
    surface.style.transition = reduced.matches ? 'none' : 'opacity 340ms ease';
    surface.style.opacity = '0';
  }

  function track(event) {
    if (reduced.matches || unavailable || !event.isPrimary) return;
    if (event.pointerType !== 'touch' && event.buttons) return dismiss();
    const bounds = region.getBoundingClientRect();
    const dx = event.clientX - bounds.left, dy = event.clientY - bounds.top;
    if (dx < 0 || dy < 0 || dx > bounds.width || dy > bounds.height) return dismiss();

    if (!renderer) {
      renderer = makeRenderer(surface);
      if (!renderer) {
        unavailable = true;
        return;
      }
      title.style.position = 'relative';
      title.style.isolation = 'isolate';
      // Let the light pass through the white paper without washing out the ink.
      if (name) name.closest('.author-copy').style.mixBlendMode = 'multiply';
      title.append(surface);
    }
    if (!active && !layout()) return;
    const g = geometry;
    const letter = g.boxes.find(box => dx <= box.end) || g.boxes[g.boxes.length - 1];
    aimX = 0.4 * letter.cx + 0.6 * (dx + g.dx) / g.em;
    aimY = 0.4 * letter.cy + 0.6 * (dy + g.dy) / g.em;
    if (active) return;
    active = true;
    x = aimX;
    y = aimY;
    lastTime = performance.now();
    // Commit the transparent start state even on the very first hover.
    getComputedStyle(surface).opacity;
    if (name) {
      name.style.transition = 'color 180ms ease';
      name.style.color = 'var(--ink)';
    }
    surface.style.transition = 'opacity 180ms ease';
    surface.style.opacity = '1';
    paint(lastTime);
  }

  function invalidate() {
    dismiss();
    surface.style.transition = 'none';
    surface.style.width = '0px';
    surface.style.opacity = '0';
  }
  surface.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    unavailable = true;
    invalidate();
  });
  surface.addEventListener('webglcontextrestored', () => {
    renderer = null;
    unavailable = false;
  });
  title.addEventListener('pointermove', track, { passive: true });
  title.addEventListener('pointerdown', track, { passive: true });
  for (const type of ['pointercancel', 'pointerleave', 'pointerup']) {
    title.addEventListener(type, dismiss, { passive: true });
  }
  window.addEventListener('scroll', dismiss, { passive: true });
  window.addEventListener('resize', invalidate);
  window.addEventListener('blur', dismiss);
  document.addEventListener('visibilitychange', invalidate);
  reduced.addEventListener('change', () => {
    if (reduced.matches) invalidate();
  });
  document.fonts.ready.then(() => {
    shapes = null;
    if (active && !layout()) invalidate();
  });
})();
