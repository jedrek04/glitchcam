// Each filter is a fragment shader body. It gets `p` (screen position, 0..1,
// origin top-left) and reads the camera through cam(p).
window.GlitchFilters = [
  {
    id: 'liquid-melt',
    name: 'Liquid Melt',
    shader: `
      vec3 filterColor(vec2 p) {
        float k = u_intensity;
        float t = u_time;
        float aspect = u_res.x / u_res.y;

        // Slow liquid wobble (domain-warped noise).
        vec2 q = vec2(noise(p * 3.0 + vec2(0.0, -t * 0.25)),
                      noise(p * 3.0 + vec2(5.2, -t * 0.31)));
        vec2 off = (q - 0.5) * 0.09 * k;

        // Drips: each column sags by its own amount, more towards the bottom.
        float col = noise(vec2(p.x * 9.0, t * 0.12));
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
  }
];
