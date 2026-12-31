// Each filter is a fragment shader body. It gets `p` (screen position, 0..1,
// origin top-left) and reads the camera through cam(p).
window.GlitchFilters = [
  {
    id: 'liquid-melt',
    name: 'Liquid Melt',
    hint: 'Drag your finger to make waves',
    intensity: 0.7,
    shader: `
      vec3 filterColor(vec2 p) {
        float k = u_intensity;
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
          off += (d / (r + 0.001)) * wave * 0.05;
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
    intensity: 0.45,
    shader: `
      vec3 filterColor(vec2 p) {
        vec2 asp = vec2(u_res.x / u_res.y, 1.0);
        vec2 d = (p - 0.5) * asp;
        float r = length(d);
        float slice = 6.28318 / (3.0 + floor(u_intensity * 9.0));
        float a = atan(d.y, d.x) + u_time * 0.12;
        a = abs(mod(a, slice) - slice * 0.5) + u_seed * 6.28318 + u_time * 0.05;
        vec2 uv = u_touch + vec2(cos(a), sin(a)) * r / asp;
        vec3 c = mirrored(uv);
        c *= 1.0 + 0.12 * sin(r * 24.0 - u_time * 2.0);
        return c;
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
        float R = 0.24 + 0.05 * u_seed;
        float t = length(d) / (R * (1.0 + 0.025 * sin(u_time * 4.0)));
        float zoom = mix(1.0 - 0.68 * u_intensity, 1.0, smoothstep(0.0, 1.0, t));
        vec3 c = mirrored(u_touch + d * zoom / asp);
        float rim = exp(-pow((t - 0.93) / 0.05, 2.0));
        float shine = exp(-dot(d / R - vec2(-0.45, -0.55), d / R - vec2(-0.45, -0.55)) * 22.0);
        c += (vec3(0.55, 0.85, 1.0) * rim * 0.16 + shine * 0.3) * u_intensity;
        return c;
      }
    `
  }
];
