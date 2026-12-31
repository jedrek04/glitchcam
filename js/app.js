(function () {
  const $ = (id) => document.getElementById(id);
  const video = $('video');
  const canvas = $('view');
  const flip = $('flip');
  const overlay = $('overlay');
  const message = $('message');
  const retry = $('retry');

  const camera = createCamera(video);
  const state = { mirror: true, time: 0, intensity: 0.7, drops: new Float32Array(24).fill(-10) };
  const startedAt = performance.now();
  const now = () => (performance.now() - startedAt) / 1000;

  function showMessage(text, canRetry) {
    message.textContent = text;
    retry.hidden = !canRetry;
    overlay.classList.remove('hidden');
  }

  function explain(error) {
    const name = error.name === 'Error' ? error.message : error.name;
    if (name === 'NotAllowedError') return 'Camera access is blocked. Allow the camera for this site, then try again.';
    if (name === 'NotFoundError') return 'No camera found on this device.';
    if (name === 'NotSupported') return 'This browser cannot use the camera. Open the page in Safari over HTTPS.';
    return 'Could not start the camera (' + name + ').';
  }

  async function run(action) {
    try {
      await action();
      state.mirror = camera.facing === 'user';
      overlay.classList.add('hidden');
    } catch (error) {
      console.error(error);
      showMessage(explain(error), true);
    }
  }

  let renderer;
  try {
    renderer = createRenderer(canvas, GlitchFilters[0]);
  } catch (error) {
    console.error(error);
    showMessage('Graphics failed to start: ' + error.message, false);
    return;
  }

  retry.addEventListener('click', () => {
    showMessage('Starting camera…', false);
    run(() => camera.start());
  });

  let flipping = false;
  let turns = 0;
  flip.addEventListener('click', async () => {
    if (flipping) return;
    flipping = true;
    flip.querySelector('svg').style.transform = `rotate(${++turns * 180}deg)`;
    canvas.classList.add('switching');
    await new Promise((resolve) => setTimeout(resolve, 220));
    await run(() => camera.flip());
    canvas.classList.remove('switching');
    flipping = false;
  });

  // Finger ripples: a ring buffer of 8 drops (x, y, birth time).
  let next = 0;
  let last = 0;
  function drop(e) {
    const rect = canvas.getBoundingClientRect();
    state.drops.set([(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height, now()], next * 3);
    next = (next + 1) % 8;
    last = now();
  }
  canvas.addEventListener('pointerdown', (e) => {
    $('hint').classList.add('gone');
    drop(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons && now() - last > 0.12) drop(e);
  });
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  // iOS may freeze or kill the stream while the app is in the background.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) camera.stop();
    else run(() => camera.start());
  });

  function frame() {
    state.time = now();
    renderer.draw(video, state);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  run(() => camera.start());
})();
