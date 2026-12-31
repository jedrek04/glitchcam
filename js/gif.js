// Collects small copies of the filtered canvas and turns them into a GIF.
(function () {
  const WIDTH = 360;
  const MODES = {
    gif: { frames: 30, every: 0.083 },
    boomerang: { frames: 18, every: 0.066 }
  };

  window.createGifCapture = function (canvas) {
    const small = document.createElement('canvas');
    const g = small.getContext('2d', { willReadFrequently: true });
    let shot = null;

    function begin(mode, angle) {
      const height = Math.round(WIDTH * canvas.height / canvas.width);
      small.width = angle ? height : WIDTH;
      small.height = angle ? WIDTH : height;
      shot = { mode, ...MODES[mode], angle, height, data: [], times: [] };
    }

    // Call right after the renderer painted. Returns progress 0..1.
    function add(time) {
      const last = shot.times[shot.times.length - 1];
      if (last === undefined || time - last >= shot.every * 0.85) {
        tilt.draw(small, canvas, shot.angle, WIDTH, shot.height);
        shot.data.push(g.getImageData(0, 0, small.width, small.height).data.buffer);
        shot.times.push(time);
      }
      return shot.data.length / shot.frames;
    }

    function encode(onProgress) {
      const { mode, data, times, every } = shot;
      shot = null;
      if (data.length < 2) return Promise.reject(new Error('Too short'));
      let order = data.map((_, i) => i);
      // Real timing, so a slow phone does not speed the clip up.
      let delays = order.map((i) => Math.max(4, Math.round(100 * (i + 1 < times.length ? times[i + 1] - times[i] : every))));
      if (mode === 'boomerang') {
        order = order.concat(order.slice(1, -1).reverse());
        delays = order.map((i) => Math.max(3, Math.round(delays[i] * 0.7)));
      }
      return new Promise((resolve, reject) => {
        const worker = new Worker('js/gif-worker.js?v=11');
        worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || 'GIF worker failed')); };
        worker.onmessage = (e) => {
          if (e.data.gif) {
            worker.terminate();
            resolve(new Blob([e.data.gif], { type: 'image/gif' }));
          } else onProgress(e.data.progress);
        };
        worker.postMessage({ width: small.width, height: small.height, frames: data, order, delays }, data);
      });
    }

    return { begin, add, encode, cancel() { shot = null; }, get active() { return !!shot; } };
  };
})();
