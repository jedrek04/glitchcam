// Small GIF encoder, run in a worker so the screen stays smooth.
// In:  { width, height, frames: [ArrayBuffer RGBA], order: [frame index], delays: [1/100 s] }
// Out: { progress } messages, then { gif: ArrayBuffer }

// Median cut over a 15-bit colour histogram -> up to 256 colours.
function makePalette(frames) {
  const hist = new Uint32Array(32768);
  for (const data of frames) {
    for (let i = 0; i < data.length; i += 4 * 7) { // every 7th pixel is plenty
      hist[((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3)]++;
    }
  }
  const colours = [];
  hist.forEach((n, key) => {
    if (n) colours.push({ n, c: [(key >> 10) << 3, ((key >> 5) & 31) << 3, (key & 31) << 3] });
  });

  function measure(box) {
    let best = -1;
    for (let axis = 0; axis < 3; axis++) {
      let min = 255, max = 0;
      for (const item of box.items) {
        if (item.c[axis] < min) min = item.c[axis];
        if (item.c[axis] > max) max = item.c[axis];
      }
      if (max - min > best) { best = max - min; box.axis = axis; }
    }
    box.total = box.items.reduce((sum, item) => sum + item.n, 0);
    box.score = box.items.length > 1 ? best * Math.sqrt(box.total) : -1;
    return box;
  }

  const boxes = [measure({ items: colours })];
  while (boxes.length < 256) {
    let pick = 0;
    boxes.forEach((box, i) => { if (box.score > boxes[pick].score) pick = i; });
    const box = boxes[pick];
    if (box.score < 0) break;
    box.items.sort((a, b) => a.c[box.axis] - b.c[box.axis]);
    let cut = 0, seen = 0;
    while (seen < box.total / 2) seen += box.items[cut++].n;
    cut = Math.max(1, Math.min(cut, box.items.length - 1));
    boxes.splice(pick, 1, measure({ items: box.items.slice(0, cut) }), measure({ items: box.items.slice(cut) }));
  }

  return boxes.map((box) => [0, 1, 2].map((axis) =>
    Math.min(255, Math.round(box.items.reduce((s, item) => s + item.c[axis] * item.n, 0) / box.total) + 4)));
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function mapFrame(data, width, height, palette, cache) {
  const out = new Uint8Array(width * height);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const d = (BAYER[(y & 3) * 4 + (x & 3)] - 7.5) * 0.9; // gentle ordered dither
      const r = Math.max(0, Math.min(255, data[i * 4] + d)) >> 3;
      const g = Math.max(0, Math.min(255, data[i * 4 + 1] + d)) >> 3;
      const b = Math.max(0, Math.min(255, data[i * 4 + 2] + d)) >> 3;
      const key = (r << 10) | (g << 5) | b;
      let index = cache[key];
      if (index < 0) {
        let best = Infinity;
        for (let p = 0; p < palette.length; p++) {
          const dr = palette[p][0] - (r * 8 + 4);
          const dg = palette[p][1] - (g * 8 + 4);
          const db = palette[p][2] - (b * 8 + 4);
          const dist = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
          if (dist < best) { best = dist; index = p; }
        }
        cache[key] = index;
      }
      out[i] = index;
    }
  }
  return out;
}

// GIF flavour of LZW, 8-bit symbols, packed into sub-blocks of 255 bytes.
function lzw(pixels, bytes) {
  const CLEAR = 256, END = 257;
  const table = new Map();
  let next = 258, size = 9, buffer = 0, bits = 0;
  let block = [];
  const flushBlock = () => {
    if (!block.length) return;
    bytes.push(block.length);
    for (const b of block) bytes.push(b);
    block = [];
  };
  const emit = (code) => {
    buffer |= code << bits;
    bits += size;
    while (bits >= 8) {
      block.push(buffer & 255);
      buffer >>= 8;
      bits -= 8;
      if (block.length === 255) flushBlock();
    }
  };

  bytes.push(8);
  emit(CLEAR);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const k = pixels[i];
    const key = (prefix << 8) | k;
    const found = table.get(key);
    if (found !== undefined) { prefix = found; continue; }
    emit(prefix);
    if (next === 4096) {
      emit(CLEAR);
      table.clear();
      next = 258;
      size = 9;
    } else {
      if (next === 1 << size) size++;
      table.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix);
  emit(END);
  if (bits > 0) block.push(buffer & 255);
  flushBlock();
  bytes.push(0);
}

function encode({ width, height, frames, order, delays }, progress) {
  const data = frames.map((f) => new Uint8ClampedArray(f));
  const palette = makePalette(data);
  const cache = new Int16Array(32768).fill(-1);

  const bytes = [];
  const word = (v) => bytes.push(v & 255, v >> 8);
  const text = (s) => { for (const c of s) bytes.push(c.charCodeAt(0)); };
  text('GIF89a');
  word(width);
  word(height);
  bytes.push(0xf7, 0, 0); // global table of 256 colours
  for (let i = 0; i < 256; i++) bytes.push(...(palette[i] || [0, 0, 0]));
  bytes.push(0x21, 0xff, 11);
  text('NETSCAPE2.0');
  bytes.push(3, 1, 0, 0, 0); // loop forever

  const packed = new Map(); // boomerang shows each frame twice
  order.forEach((index, n) => {
    if (!packed.has(index)) {
      const out = [];
      lzw(mapFrame(data[index], width, height, palette, cache), out);
      packed.set(index, out);
    }
    bytes.push(0x21, 0xf9, 4, 0x04);
    word(delays[n]);
    bytes.push(0, 0, 0x2c);
    word(0);
    word(0);
    word(width);
    word(height);
    bytes.push(0);
    for (const b of packed.get(index)) bytes.push(b);
    progress((n + 1) / order.length);
  });
  bytes.push(0x3b);
  return new Uint8Array(bytes);
}

self.onmessage = (e) => {
  const gif = encode(e.data, (progress) => self.postMessage({ progress }));
  self.postMessage({ gif: gif.buffer }, [gif.buffer]);
};
