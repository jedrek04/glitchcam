// Each filter is a fragment shader body. It gets `p` (screen position, 0..1,
// origin top-left) and reads the camera through cam(p).
// A filter may also have a `texture` painted on a 2D canvas (captions),
// available in the shader as u_extra. It is repainted when key() changes.
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function vhsStamp() {
  const d = new Date();
  const two = (n) => String(n).padStart(2, '0');
  const hour = d.getHours() % 12 || 12;
  return [`${d.getHours() < 12 ? 'AM' : 'PM'} ${two(hour)}:${two(d.getMinutes())}`,
    `${MONTHS[d.getMonth()]}. ${two(d.getDate())} 1999`];
}

const vhsCaption = {
  key: () => [vhsStamp().join(), window.innerWidth, window.innerHeight, tilt.turn].join(),
  paint() {
    const canvas = document.createElement('canvas');
    const w = canvas.width = window.innerWidth * 2;
    const h = canvas.height = window.innerHeight * 2;
    const g = canvas.getContext('2d');
    // Held sideways, lay the text out in landscape.
    const turn = tilt.turn;
    const wide = turn ? h : w;
    const tall = turn ? w : h;
    if (turn === 90) { g.translate(0, h); g.rotate(-Math.PI / 2); }
    if (turn === -90) { g.translate(w, 0); g.rotate(Math.PI / 2); }
    const size = Math.round(w * 0.052);
    g.font = `bold ${size}px "Courier New", Courier, monospace`;
    g.textBaseline = 'top';
    g.fillStyle = '#fff';
    g.shadowColor = '#000';
    g.shadowOffsetX = g.shadowOffsetY = size * 0.1;
    g.fillText('PLAY \u25B6', wide * 0.07, tall * 0.15);
    g.textAlign = 'right';
    vhsStamp().forEach((line, i) => g.fillText(line, wide * 0.93, tall * 0.15 + i * size * 1.25));
    return canvas;
  }
};

window.GlitchFilters = [
  {
    id: 'normal',
    name: 'Normal',
    hint: 'No effects, just the camera',
    intensity: 1,
    plain: true, // no strength slider
    shader: 'vec3 filterColor(vec2 p) { return cam(p); }'
  },
  {
    id: 'mono',
    name: 'Mono',
    hint: 'Strength changes the contrast',
    intensity: 0.4,
    shader: `
      vec3 filterColor(vec2 p) {
        float grey = dot(cam(p), vec3(0.299, 0.587, 0.114));
        float punch = (grey - 0.5) * (1.0 + 1.2 * u_intensity) + 0.5;
        return vec3(clamp(punch, 0.0, 1.0));
      }
    `
  },
  {
    id: 'liquid-melt',
    name: 'Liquid Melt',
    hint: 'Drag your finger to make waves',
    intensity: 0.7,
    shader: `
      vec3 filterColor(vec2 p) {
        float k = u_intensity * 1.7;
        float t = u_time;
        float aspect = u_res.x / u_res.y;

        // Slow liquid wobble (domain-warped noise).
        vec2 q = vec2(noise(p * 3.0 + vec2(u_seed * 17.0, -t * 0.25)),
                      noise(p * 3.0 + vec2(5.2, -t * 0.31)));
        vec2 off = (q - 0.5) * 0.09 * k;

        // Drips: each column sags by its own amount, more towards the bottom.
        float col = noise(vec2(p.x * 9.0 + u_seed * 31.0, t * 0.12));
        float drip = pow(col, 3.0) * (0.55 + 0.45 * sin(t * 0.7 + col * 12.0));
        off.y -= drip * smoothstep(0.1, 1.0, p.y) * 0.32 * k;

        // Ripples left behind by the finger.
        float glow = 0.0;
        for (int i = 0; i < 8; i++) {
          float age = t - u_drops[i].z;
          if (age < 0.0 || age > 2.5) continue;
          vec2 d = (p - u_drops[i].xy) * vec2(aspect, 1.0);
          float r = length(d);
          float x = r - age * 0.45;
          float wave = sin(x * 55.0) * exp(-x * x * 90.0) * exp(-age * 1.6);
          off += (d / (r + 0.001)) * wave * 0.08;
          glow += abs(wave);
        }

        vec2 uv = p + off;
        vec2 split = off * 0.12;
        vec3 c = vec3(cam(uv + split).r, cam(uv).g, cam(uv - split).b);

        // Oily iridescent sheen where the image is bent the most.
        float bend = clamp(length(off) * 6.0, 0.0, 1.0);
        vec3 sheen = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + q.x + q.y + t * 0.08));
        c += sheen * bend * 0.16 * k;
        c += glow * 0.18;
        return c;
      }
    `
  },
  {
    id: 'black-hole',
    name: 'Black Hole',
    hint: 'Touch to move the black hole',
    intensity: 0.65,
    shader: `
      vec3 filterColor(vec2 p) {
        float k = u_intensity;
        vec2 asp = vec2(u_res.x / u_res.y, 1.0);
        vec2 d = (p - u_touch) * asp;
        float r = length(d) + 0.0001;
        float size = 0.05 + 0.11 * k;
        float spin = u_seed > 0.5 ? -1.0 : 1.0;
        float a = spin * k * (6.0 + 0.8 * sin(u_time * 1.3)) * exp(-r * 4.0);
        vec2 dir = mat2(cos(a), sin(a), -sin(a), cos(a)) * (d / r);
        float bent = r + size * size * 0.9 / (r + 0.03);
        vec3 c = mirrored(u_touch + dir * bent / asp);

        float ring = exp(-pow((r - size * 0.8) / 0.016, 2.0));
        float swirl = noise(vec2(atan(dir.y, dir.x) * 4.0 + u_time * 2.0 * spin, r * 30.0));
        c *= smoothstep(size * 0.5, size * 0.85, r);
        c += vec3(1.0, 0.55, 0.15) * ring * (0.6 + swirl);
        c += vec3(0.35, 0.2, 0.9) * exp(-r * 7.0) * swirl * k * smoothstep(size * 0.7, size, r);
        return c;
      }
    `
  },
  {
    id: 'kaleidoscope',
    name: 'Kaleidoscope',
    hint: 'Drag to explore the pattern',
    intensity: 0.4,
    shader: `
      vec3 filterColor(vec2 p) {
        float k = u_intensity;
        vec2 asp = vec2(u_res.x / u_res.y, 1.0);
        vec2 d = (p - u_touch) * asp;
        float r = length(d);
        // Few, wide mirrors, turning slowly. The middle stays real.
        float slice = 6.28318 / (2.0 + floor(k * 4.0));
        float a = atan(d.y, d.x);
        float turn = u_seed * 6.28318 + u_time * 0.03;
        float folded = abs(mod(a - turn + slice * 0.5, slice) - slice * 0.5) + turn;
        vec3 mirror = mirrored(u_touch + vec2(cos(folded), sin(folded)) * r / asp);
        float clear = mix(0.42, 0.14, k);
        return mix(cam(p), mirror, smoothstep(clear - 0.06, clear + 0.06, r));
      }
    `
  },
  {
    id: 'bubble-head',
    name: 'Bubble Head',
    hint: 'Put the bubble on a face',
    intensity: 0.8,
    shader: `
      vec3 filterColor(vec2 p) {
        vec2 asp = vec2(u_res.x / u_res.y, 1.0);
        vec2 d = (p - u_touch) * asp;
        float R = 0.36 + 0.06 * u_seed;
        float t = length(d) / (R * (1.0 + 0.025 * sin(u_time * 4.0)));
        float zoom = mix(1.0 - 0.78 * u_intensity, 1.0, smoothstep(0.0, 1.0, t));
        vec3 c = mirrored(u_touch + d * zoom / asp);
        float rim = exp(-pow((t - 0.93) / 0.05, 2.0));
        float shine = exp(-dot(d / R - vec2(-0.45, -0.55), d / R - vec2(-0.45, -0.55)) * 22.0);
        c += (vec3(0.55, 0.85, 1.0) * rim * 0.16 + shine * 0.3) * u_intensity;
        return c;
      }
    `
  },
  {
    id: 'rgb-glitch',
    name: 'RGB Glitch',
    hint: 'Touch to tear the signal',
    intensity: 0.55,
    shader: `
      vec3 filterColor(vec2 p) {
        float k = u_intensity;
        float tick = floor(u_time * 9.0) + u_seed * 71.0;
        float band = floor(p.y * (14.0 + 20.0 * hash(vec2(tick, 3.0))));
        float torn = step(1.0 - 0.35 * k, hash(vec2(band, tick)));
        float shift = (hash(vec2(tick, band)) - 0.5) * 0.3 * k * torn;

        float near = exp(-pow((p.y - u_touch.y) / 0.05, 2.0));
        shift += near * (hash(vec2(floor(p.y * 160.0), tick)) - 0.5) * 0.18 * k;

        vec2 block = floor(p * vec2(7.0, 18.0));
        float broken = step(1.0 - 0.06 * k, hash(block + tick));
        vec2 uv = p + vec2(shift, 0.0);
        uv += broken * (vec2(hash(block), hash(block.yx)) - 0.5) * 0.25;

        float split = 0.006 + 0.03 * k * (0.3 + torn + near);
        vec3 c = vec3(cam(uv + vec2(split, 0.0)).r, cam(uv).g, cam(uv - vec2(split, 0.004 * k)).b);
        c = mix(c, c.brg * 1.3, broken);
        c *= 0.92 + 0.08 * sin(p.y * u_res.y * 1.6);
        c += torn * step(0.9, hash(vec2(band, tick + 5.0))) * 0.35;
        return c;
      }
    `
  },
  {
    id: 'vhs-1999',
    name: 'VHS 1999',
    hint: 'Touch to move the tracking noise',
    intensity: 0.6,
    texture: vhsCaption,
    shader: `
      vec3 filterColor(vec2 p) {
        float k = u_intensity;
        float t = u_time;
        float line = floor(p.y * 320.0);
        float wobble = (noise(vec2(line * 0.08, t * 6.0)) - 0.5) * 0.012 * k;

        float roll = fract(t * 0.11 + u_seed);
        float track = exp(-pow((p.y - roll) / 0.025, 2.0)) +
                      exp(-pow((p.y - u_touch.y) / 0.035, 2.0));
        wobble += track * (hash(vec2(line, floor(t * 30.0))) - 0.5) * 0.09 * k;
        vec2 uv = p + vec2(wobble, 0.0);

        // Sharp-ish brightness, smeared colour.
        vec3 weights = vec3(0.299, 0.587, 0.114);
        vec3 centre = cam(uv);
        float y = dot(centre, weights);
        vec3 smear = vec3(0.0);
        for (int i = 0; i < 6; i++) smear += cam(uv - vec2(float(i) * 0.008 * (0.3 + k), 0.0));
        smear /= 6.0;
        vec3 c = vec3(y) + (smear - dot(smear, weights)) * 1.35;

        c = c * vec3(1.05, 1.0, 0.94) * (1.0 - 0.12 * k) + 0.07 * k;
        float grain = hash(p * u_res + fract(t) * 91.0) - 0.5;
        c += grain * (0.16 * k + track * 0.5);
        c *= 0.93 + 0.07 * sin(p.y * u_res.y * 1.3);
        c *= 1.0 - 0.55 * k * pow(length(p - 0.5), 2.0);

        vec4 text = texture2D(u_extra, p + vec2(wobble * 0.5, 0.0));
        return mix(c, text.rgb, text.a);
      }
    `
  },
  {
    id: 'thermal',
    name: 'Thermal',
    hint: 'Hold your finger to heat things up',
    intensity: 0.5,
    shader: `
      vec3 palette(float h) {
        vec3 c = mix(vec3(0.0, 0.0, 0.12), vec3(0.15, 0.0, 0.65), smoothstep(0.0, 0.2, h));
        c = mix(c, vec3(0.75, 0.0, 0.6), smoothstep(0.2, 0.4, h));
        c = mix(c, vec3(1.0, 0.2, 0.05), smoothstep(0.4, 0.6, h));
        c = mix(c, vec3(1.0, 0.8, 0.0), smoothstep(0.6, 0.82, h));
        return mix(c, vec3(1.0, 1.0, 0.9), smoothstep(0.82, 1.0, h));
      }
      vec3 filterColor(vec2 p) {
        vec2 px = 3.0 / u_res;
        vec3 soft = cam(p) * 0.4 + (cam(p + px) + cam(p - px) +
          cam(p + vec2(px.x, -px.y)) + cam(p + vec2(-px.x, px.y))) * 0.15;
        // Warm tones (skin) read hotter than cold ones.
        float heat = dot(soft, vec3(0.5, 0.4, 0.1)) + (soft.r - soft.b) * 0.3;
        heat = (heat - 0.5) * (0.8 + 1.4 * u_intensity) + 0.5 + (u_seed - 0.5) * 0.15;

        float r = length((p - u_touch) * vec2(u_res.x / u_res.y, 1.0));
        heat += exp(-r * r * 90.0) * u_press * 0.55;
        heat += (hash(p * u_res * 0.5 + fract(u_time) * 57.0) - 0.5) * 0.05;
        return palette(clamp(heat, 0.0, 1.0));
      }
    `
  },
  {
    id: 'acid-trip',
    name: 'Acid Trip',
    hint: 'The colours pulse from your finger',
    intensity: 0.6,
    shader: `
      vec3 hueShift(vec3 c, float a) {
        vec3 axis = vec3(0.57735);
        return c * cos(a) + cross(axis, c) * sin(a) + axis * dot(axis, c) * (1.0 - cos(a));
      }
      vec3 filterColor(vec2 p) {
        float k = u_intensity;
        float t = u_time;
        vec2 d = (p - u_touch) * vec2(u_res.x / u_res.y, 1.0);
        float r = length(d);

        vec2 uv = u_touch + (p - u_touch) * (1.0 + 0.05 * k * sin(t * 1.7 - r * 9.0));
        uv += k * 0.018 * vec2(sin(uv.y * 17.0 + t * 2.1), cos(uv.x * 13.0 + t * 1.6));

        vec3 base = cam(uv);
        float light = dot(base, vec3(0.299, 0.587, 0.114));
        vec3 c = hueShift(base, t * 1.2 + light * 6.0 * k + r * 7.0 + u_seed * 6.28);
        vec3 rainbow = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + light * 2.0 + r * 1.5 - t * 0.35));
        c = mix(c, rainbow * (0.35 + 0.9 * light), 0.55 * k);

        float grey = dot(c, vec3(0.333));
        return mix(vec3(grey), c, 1.0 + 0.8 * k);
      }
    `
  },
  {
    id: 'neon-edges',
    name: 'Neon Edges',
    hint: 'Touch to light up the area',
    intensity: 0.6,
    shader: `
      float light(vec2 p) { return dot(cam(p), vec3(0.299, 0.587, 0.114)); }
      vec3 filterColor(vec2 p) {
        float k = u_intensity;
        vec2 o = (1.5 + 2.0 * k) / u_res;
        float tl = light(p - o), br = light(p + o);
        float tr = light(p + vec2(o.x, -o.y)), bl = light(p + vec2(-o.x, o.y));
        float l = light(p - vec2(o.x, 0.0)), r = light(p + vec2(o.x, 0.0));
        float t = light(p - vec2(0.0, o.y)), b = light(p + vec2(0.0, o.y));
        float gx = tr + 2.0 * r + br - tl - 2.0 * l - bl;
        float gy = bl + 2.0 * b + br - tl - 2.0 * t - tr;
        float edge = smoothstep(0.1, 0.55, length(vec2(gx, gy)) * (0.6 + 2.2 * k));

        float hue = p.y * 0.8 + p.x * 0.3 - u_time * 0.15 + u_seed;
        vec3 neon = 0.55 + 0.45 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + hue));
        float d = length((p - u_touch) * vec2(u_res.x / u_res.y, 1.0));
        float boost = 1.0 + 1.5 * u_press * exp(-d * d * 25.0);

        vec3 c = cam(p) * 0.08 * boost;
        c += neon * edge * 1.25 * boost;
        c += vec3(pow(edge, 4.0)) * 0.35; // white-hot core
        return c;
      }
    `
  },
  {
    id: 'echo-trails',
    name: 'Echo Trails',
    hint: 'Move! Longer trails with more strength',
    intensity: 0.65,
    temporal: 'feedback',
    shader: `
      vec3 hueShift(vec3 c, float a) {
        vec3 axis = vec3(0.57735);
        return c * cos(a) + cross(axis, c) * sin(a) + axis * dot(axis, c) * (1.0 - cos(a));
      }
      vec4 filterPixel(vec2 p) {
        vec3 now = cam(p);
        vec3 c = now;
        if (u_fresh < 0.5) {
          // Old frames drift away from your finger and change colour.
          vec2 from = u_touch + (p - u_touch) * (1.0 - 0.012 * (0.4 + u_press));
          vec3 ghost = hueShift(prev(from).rgb - now, 0.22 + 0.2 * u_seed) * (0.7 + 0.27 * u_intensity);
          c += sign(ghost) * max(abs(ghost) - 0.006, 0.0); // lets 8-bit trails die out
        }
        return vec4(c, dot(now, vec3(0.299, 0.587, 0.114)));
      }
    `
  },
  {
    id: 'time-slit',
    name: 'Time Slit',
    hint: 'Wave! Your finger marks the present',
    intensity: 0.75,
    temporal: 'history',
    shader: `
      vec3 filterColor(vec2 p) {
        vec2 away = abs(p - u_touch);
        float d = u_seed > 0.66 ? away.x : away.y; // some dice rolls slice sideways
        float ago = clamp(d * 1.7, 0.0, 1.0) * (6.0 + 33.0 * u_intensity);
        return mix(past(p, ago), past(p, ago + 1.0), fract(ago));
      }
    `
  },
  {
    id: 'tiny-clones',
    name: 'Tiny Clones',
    hint: 'Strength changes how many you get',
    intensity: 0.4,
    temporal: 'history',
    shader: `
      vec3 filterColor(vec2 p) {
        float n = floor(2.0 + u_intensity * 3.99);
        vec2 cell = floor(p * n);
        vec2 local = fract(p * n);
        float order = (cell.x + cell.y * n) / (n * n - 1.0);
        if (u_seed > 0.66) order = fract((cell.x + cell.y) / n);
        vec3 c = past(local, order * 39.0);

        vec3 tint = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + order * 0.8));
        c = mix(c, c * (0.5 + tint), 0.35);
        vec2 edge = min(local, 1.0 - local) * u_res / n;
        return c * smoothstep(1.0, 3.0, min(edge.x, edge.y));
      }
    `
  }
];
