// WebGL pipeline. Plain filters: camera -> shader -> screen.
// temporal: 'feedback' filters also read their previous output (u_prev) and
// return vec4 from filterPixel(), keeping the camera brightness in alpha.
// temporal: 'history' filters read recent frames with past(p, ago).
(function () {
  const VERTEX = `
    attribute vec2 a_pos;
    varying vec2 v_pos;
    void main() {
      v_pos = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  const COMMON = `
    precision highp float;
    varying vec2 v_pos;
    uniform sampler2D u_tex;
    uniform sampler2D u_extra;
    uniform sampler2D u_prev;
    uniform sampler2D u_past;
    uniform vec2 u_res;
    uniform vec2 u_cover;
    uniform vec2 u_grid;
    uniform vec2 u_tile;
    uniform float u_head;
    uniform float u_filled;
    uniform float u_fresh;
    uniform float u_mirror;
    uniform float u_time;
    uniform float u_intensity;
    uniform float u_seed;
    uniform vec2 u_touch;
    uniform float u_press;
    uniform float u_turn;
    uniform float u_detail;
    uniform vec3 u_drops[8];

    vec3 cam(vec2 p) {
      p = clamp(p, 0.0, 1.0);
      if (u_mirror > 0.5) p.x = 1.0 - p.x;
      return texture2D(u_tex, (p - 0.5) * u_cover + 0.5).rgb;
    }
    // Like cam(), but reflects at the edges instead of smearing them.
    vec3 mirrored(vec2 p) {
      return cam(1.0 - abs(mod(p, 2.0) - 1.0));
    }
    // Buffers we rendered ourselves are stored bottom-up.
    vec4 prev(vec2 p) {
      p = clamp(p, 0.0, 1.0);
      return texture2D(u_prev, vec2(p.x, 1.0 - p.y));
    }
    // The camera as it was \`ago\` stored frames back (0 = newest).
    vec3 past(vec2 p, float ago) {
      float count = u_grid.x * u_grid.y;
      ago = clamp(floor(ago), 0.0, u_filled - 1.0);
      float index = mod(u_head - ago + count, count);
      vec2 cell = vec2(mod(index, u_grid.x), floor((index + 0.5) / u_grid.x));
      p = clamp(p, 0.5 / u_tile, 1.0 - 0.5 / u_tile); // no bleeding between tiles
      return texture2D(u_past, (cell + vec2(p.x, 1.0 - p.y)) / u_grid).rgb;
    }
    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                 mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
  `;

  const MAIN = 'void main() { gl_FragColor = vec4(filterColor(v_pos), 1.0); }';
  const FEEDBACK_MAIN = 'void main() { gl_FragColor = filterPixel(v_pos); }';
  const CAMERA_COPY = { shader: 'vec3 filterColor(vec2 p) { return cam(p); }' };
  const SCREEN_COPY = { shader: 'vec3 filterColor(vec2 p) { return prev(p).rgb; }' };

  const UNIFORMS = ['res', 'cover', 'grid', 'tile', 'head', 'filled', 'fresh', 'mirror',
    'time', 'intensity', 'seed', 'touch', 'press', 'turn', 'detail', 'drops'];
  const SAMPLERS = ['tex', 'extra', 'prev', 'past']; // texture units 0..3
  const STEP = { feedback: 1 / 30, history: 1 / 24 }; // seconds between stored frames

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  window.createRenderer = function (canvas, filters) {
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false });
    if (!gl) throw new Error('WebGL is not available on this device.');

    let programs, cameraCopy, screenCopy, video0;
    let pair, atlas; // feedback buffers, frame history
    let current = -1, mirrored = null, lastTick = -10;

    function build(filter) {
      const program = gl.createProgram();
      const main = filter.temporal === 'feedback' ? FEEDBACK_MAIN : MAIN;
      gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
      gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, COMMON + filter.shader + main));
      gl.bindAttribLocation(program, 0, 'a_pos');
      gl.linkProgram(program);
      gl.useProgram(program);
      SAMPLERS.forEach((name, unit) => gl.uniform1i(gl.getUniformLocation(program, 'u_' + name), unit));
      const uniforms = {};
      for (const name of UNIFORMS) uniforms[name] = gl.getUniformLocation(program, 'u_' + name);
      return { filter, program, uniforms, extra: null, key: null };
    }

    function createTexture(unit) {
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return texture;
    }

    function createTarget(unit, width, height) {
      const texture = createTexture(unit);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const buffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { texture, buffer, width, height };
    }

    function deleteTarget(target) {
      gl.deleteTexture(target.texture);
      gl.deleteFramebuffer(target.buffer);
    }

    function init() {
      programs = filters.map(build); // All up front, so swiping never stutters.
      cameraCopy = build(CAMERA_COPY);
      screenCopy = build(SCREEN_COPY);

      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      video0 = createTexture(0);
      pair = atlas = null;
      current = -1;
    }

    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', init);
    init();

    // Unit 1 holds the filter's own painted texture.
    function bindExtra(entry) {
      const source = entry.filter.texture;
      if (!source) return;
      if (!entry.extra) entry.extra = createTexture(1);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, entry.extra);
      const key = source.key();
      if (key !== entry.key) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source.paint());
        entry.key = key;
      }
    }

    function ensurePair() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(canvas.clientWidth * dpr);
      const h = Math.round(canvas.clientHeight * dpr);
      if (pair && pair.read.width === w && pair.read.height === h) return;
      if (pair) [pair.read, pair.write].forEach(deleteTarget);
      pair = { read: createTarget(2, w, h), write: createTarget(2, w, h), fresh: true };
    }

    function ensureAtlas() {
      const max = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 4096);
      const tw = 360;
      const th = Math.round(tw * canvas.clientHeight / canvas.clientWidth);
      if (atlas && atlas.tw === tw && atlas.th === th) return;
      if (atlas) deleteTarget(atlas);
      const cols = Math.floor(max / tw);
      const rows = Math.max(1, Math.min(5, Math.floor(max / th)));
      atlas = createTarget(3, Math.min(max, cols * tw), Math.min(max, rows * th));
      Object.assign(atlas, { tw, th, cols: Math.floor(atlas.width / tw), rows: Math.floor(atlas.height / th), head: -1, filled: 0 });
    }

    function paint(entry, state, video, width, height) {
      const { program, uniforms: u } = entry;
      gl.useProgram(program);
      // "object-fit: cover" for the camera frame.
      const va = video.videoWidth / video.videoHeight;
      const ca = canvas.clientWidth / canvas.clientHeight;
      gl.uniform2f(u.cover, (va > ca ? ca / va : 1) / state.zoom, (va > ca ? 1 : va / ca) / state.zoom);
      gl.uniform2f(u.res, width, height);
      gl.uniform1f(u.mirror, state.mirror ? 1 : 0);
      gl.uniform1f(u.time, state.time);
      gl.uniform1f(u.intensity, state.intensity);
      gl.uniform1f(u.seed, state.seed);
      gl.uniform2fv(u.touch, state.touch);
      gl.uniform1f(u.press, state.press);
      gl.uniform1f(u.turn, tilt.turn / 90);
      gl.uniform1f(u.detail, state.detail);
      gl.uniform3fv(u.drops, state.drops);
      if (pair) gl.uniform1f(u.fresh, pair.fresh ? 1 : 0);
      if (atlas) {
        gl.uniform2f(u.grid, atlas.cols, atlas.rows);
        gl.uniform2f(u.tile, atlas.tw, atlas.th);
        gl.uniform1f(u.head, atlas.head);
        gl.uniform1f(u.filled, atlas.filled);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function toScreen(entry, state, video, width, height) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      paint(entry, state, video, width, height);
    }

    // still = redraw for a photo without advancing time.
    function draw(video, state, maxDpr = 2, still = false) {
      if (gl.isContextLost() || video.readyState < 2 || !video.videoWidth) return false;
      const entry = programs[state.filter];
      const temporal = entry.filter.temporal;

      if (!still) {
        const gap = state.time - lastTick;
        const changed = state.filter !== current || state.mirror !== mirrored;
        if (temporal && !changed && gap < STEP[temporal] * 0.8) return false; // nothing new; the canvas keeps the last frame
        if (changed || gap > 0.5) { // forget the past after a switch or a pause
          if (pair) pair.fresh = true;
          if (atlas) { atlas.head = -1; atlas.filled = 0; }
          current = state.filter;
          mirrored = state.mirror;
        }
        lastTick = state.time;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      const w = Math.round(canvas.clientWidth * dpr) & ~1; // even, for the video encoder
      const h = Math.round(canvas.clientHeight * dpr) & ~1;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, video0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
      bindExtra(entry);

      if (temporal === 'feedback') {
        ensurePair();
        if (!still) {
          gl.activeTexture(gl.TEXTURE2);
          gl.bindTexture(gl.TEXTURE_2D, pair.read.texture);
          gl.bindFramebuffer(gl.FRAMEBUFFER, pair.write.buffer);
          gl.viewport(0, 0, pair.write.width, pair.write.height);
          paint(entry, state, video, pair.write.width, pair.write.height);
          [pair.read, pair.write] = [pair.write, pair.read];
          pair.fresh = false;
        }
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, pair.read.texture);
        toScreen(screenCopy, state, video, w, h);
        return true;
      }

      if (temporal === 'history') {
        ensureAtlas();
        if (!still) {
          const count = atlas.cols * atlas.rows;
          atlas.head = (atlas.head + 1) % count;
          atlas.filled = Math.min(atlas.filled + 1, count);
          gl.bindFramebuffer(gl.FRAMEBUFFER, atlas.buffer);
          gl.viewport((atlas.head % atlas.cols) * atlas.tw, Math.floor(atlas.head / atlas.cols) * atlas.th,
            atlas.tw, atlas.th);
          paint(cameraCopy, state, video, atlas.tw, atlas.th);
        }
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, atlas.texture);
      }

      toScreen(entry, state, video, w, h);
      return true;
    }

    // One sharper frame for a photo. toBlob copies the pixels right away.
    function snapshot(video, state) {
      return new Promise((resolve, reject) => {
        if (!draw(video, state, 3, true)) return reject(new Error('Camera not ready'));
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Empty photo'))), 'image/jpeg', 0.92);
      });
    }

    return { draw, snapshot };
  };
})();
