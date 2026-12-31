(function () {
  const $ = (id) => document.getElementById(id);
  const video = $('video');
  const canvas = $('view');
  const flip = $('flip');
  const overlay = $('overlay');
  const message = $('message');
  const retry = $('retry');

  const camera = createCamera(video);
  const filters = GlitchFilters;
  const strength = filters.map((f) => f.intensity); // remembered per filter
  const target = [0.5, 0.42]; // where the finger last was
  const state = {
    filter: 0, mirror: true, time: 0, seed: 0.2, intensity: strength[0],
    touch: target.slice(), press: 0, drops: new Float32Array(24).fill(-10)
  };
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
    renderer = createRenderer(canvas, filters);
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

  const slider = $('intensity');
  const label = $('filterName');
  const hint = $('hint');
  const dots = filters.map(() => $('dots').appendChild(document.createElement('i')));
  let hintTimer;

  function select(index) {
    state.filter = (index + filters.length) % filters.length;
    state.intensity = strength[state.filter];
    slider.value = Math.round(state.intensity * 100);
    const filter = filters[state.filter];
    label.textContent = filter.name;
    label.classList.remove('pop');
    void label.offsetWidth; // restart the animation
    label.classList.add('pop');
    dots.forEach((dot, i) => dot.classList.toggle('on', i === state.filter));
    hint.textContent = filter.hint;
    hint.classList.remove('gone');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.add('gone'), 3500);
  }

  slider.addEventListener('input', () => {
    state.intensity = strength[state.filter] = slider.value / 100;
  });

  let diceTurns = 0;
  $('dice').addEventListener('click', () => {
    const step = 1 + Math.floor(Math.random() * (filters.length - 1)); // never the same one
    const index = (state.filter + step) % filters.length;
    strength[index] = 0.35 + Math.random() * 0.65;
    state.seed = Math.random();
    $('dice').querySelector('svg').style.transform = `rotate(${++diceTurns * 360}deg)`;
    select(index);
  });

  // Finger: drag bends the effect, a quick horizontal flick changes the filter.
  let next = 0;
  let last = 0;
  let gesture = null;
  function touch(e) {
    const rect = canvas.getBoundingClientRect();
    target[0] = (e.clientX - rect.left) / rect.width;
    target[1] = (e.clientY - rect.top) / rect.height;
    if (now() - last > 0.12) {
      state.drops.set([target[0], target[1], now()], next * 3);
      next = (next + 1) % 8;
      last = now();
    }
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, at: now(), target: target.slice() };
    hint.classList.add('gone');
    last = 0;
    touch(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (gesture && e.pointerId === gesture.id) touch(e);
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!gesture || e.pointerId !== gesture.id) return;
    const dx = e.clientX - gesture.x;
    const dy = e.clientY - gesture.y;
    if (now() - gesture.at < 0.4 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      target[0] = gesture.target[0]; // a swipe should not move the effect
      target[1] = gesture.target[1];
      select(state.filter + (dx < 0 ? 1 : -1));
    }
    gesture = null;
  });
  canvas.addEventListener('pointercancel', () => { gesture = null; });

  // Photo: capture, review, then discard or save.
  const review = $('review');
  const shot = $('shot');
  let photo = null;
  let capturing = false;

  function fileName() {
    const d = new Date();
    const two = (n) => String(n).padStart(2, '0');
    return `glitchcam-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}` +
      `-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.jpg`;
  }

  function closeReview() {
    review.hidden = true;
    URL.revokeObjectURL(shot.src);
    shot.removeAttribute('src');
    photo = null;
  }

  function download(file) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  $('shutter').addEventListener('click', async () => {
    if (capturing || photo || !camera.live) return;
    capturing = true;
    try {
      const flash = $('flash');
      flash.classList.remove('go');
      void flash.offsetWidth;
      flash.classList.add('go');
      const blob = await renderer.snapshot(video, state);
      photo = new File([blob], fileName(), { type: 'image/jpeg' });
      shot.src = URL.createObjectURL(photo);
      review.hidden = false;
    } catch (error) {
      console.error(error);
    }
    capturing = false;
  });

  $('discard').addEventListener('click', closeReview);

  // The file is ready beforehand: Safari only opens the share sheet straight from a tap.
  $('save').addEventListener('click', async () => {
    if (!photo) return;
    const data = { files: [photo] };
    if (navigator.canShare && navigator.canShare(data)) {
      try {
        await navigator.share(data);
        closeReview();
        return;
      } catch (error) {
        if (error.name === 'AbortError') return; // sheet dismissed, keep the photo
        console.error(error);
      }
    }
    download(photo);
    closeReview();
  });

  document.addEventListener('gesturestart', (e) => e.preventDefault());

  // iOS may freeze or kill the stream while the app is in the background.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) camera.stop();
    else run(() => camera.start());
  });

  function frame() {
    state.time = now();
    state.touch[0] += (target[0] - state.touch[0]) * 0.2; // smooth follow
    state.touch[1] += (target[1] - state.touch[1]) * 0.2;
    state.press += ((gesture ? 1 : 0) - state.press) * 0.2;
    if (!photo && !capturing) renderer.draw(video, state);
    requestAnimationFrame(frame);
  }
  select(0);
  requestAnimationFrame(frame);
  run(() => camera.start());
})();
