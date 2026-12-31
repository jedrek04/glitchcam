// Minimal WebGL pipeline: camera frame -> one full-screen shader.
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
    uniform vec2 u_res;
    uniform vec2 u_cover;
    uniform float u_mirror;
    uniform float u_time;
    uniform float u_intensity;
    uniform float u_seed;
    uniform vec2 u_touch;
    uniform float u_press;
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

  const MAIN = `
    void main() { gl_FragColor = vec4(filterColor(v_pos), 1.0); }
  `;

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

    let programs;

    function build(filter) {
      const program = gl.createProgram();
      gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
      gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, COMMON + filter.shader + MAIN));
      gl.bindAttribLocation(program, 0, 'a_pos');
      gl.linkProgram(program);
      const uniforms = {};
      for (const name of ['res', 'cover', 'mirror', 'time', 'intensity', 'seed', 'touch', 'press', 'drops']) {
        uniforms[name] = gl.getUniformLocation(program, 'u_' + name);
      }
      gl.useProgram(program);
      gl.uniform1i(gl.getUniformLocation(program, 'u_extra'), 1);
      return { filter, program, uniforms, extra: null, key: null };
    }

    function createTexture(unit) {
      const texture = gl.createTexture();
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return texture;
    }

    // Unit 1 holds the filter's own painted texture, unit 0 the camera.
    function bindExtra(entry) {
      const source = entry.filter.texture;
      if (!source) return;
      gl.activeTexture(gl.TEXTURE1);
      if (!entry.extra) entry.extra = createTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, entry.extra);
      const key = source.key();
      if (key !== entry.key) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source.paint());
        entry.key = key;
      }
      gl.activeTexture(gl.TEXTURE0);
    }

    function init() {
      programs = filters.map(build); // All up front, so swiping never stutters.

      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      createTexture(gl.TEXTURE0);
    }

    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', init);
    init();

    function draw(video, state, maxDpr = 2) {
      if (gl.isContextLost() || video.readyState < 2 || !video.videoWidth) return false;
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      const w = Math.round(canvas.clientWidth * dpr);
      const h = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);

      const entry = programs[state.filter];
      const { program, uniforms } = entry;
      gl.useProgram(program);
      bindExtra(entry);
      // "object-fit: cover" for the camera frame.
      const va = video.videoWidth / video.videoHeight;
      const ca = w / h;
      gl.uniform2f(uniforms.cover, va > ca ? ca / va : 1, va > ca ? 1 : va / ca);
      gl.uniform2f(uniforms.res, w, h);
      gl.uniform1f(uniforms.mirror, state.mirror ? 1 : 0);
      gl.uniform1f(uniforms.time, state.time);
      gl.uniform1f(uniforms.intensity, state.intensity);
      gl.uniform1f(uniforms.seed, state.seed);
      gl.uniform2fv(uniforms.touch, state.touch);
      gl.uniform1f(uniforms.press, state.press);
      gl.uniform3fv(uniforms.drops, state.drops);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    }

    // One sharper frame for a photo. toBlob copies the pixels right away.
    function snapshot(video, state) {
      return new Promise((resolve, reject) => {
        if (!draw(video, state, 3)) return reject(new Error('Camera not ready'));
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Empty photo'))), 'image/jpeg', 0.92);
      });
    }

    return { draw, snapshot };
  };
})();
