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
    if (gesture) return; // one finger on the picture; another may be holding the shutter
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

  // Shutter: tap = photo, hold = video. Then review, and discard or save.
  const HOLD_MS = 350;
  const MAX_SECONDS = 30;
  const shutter = $('shutter');
  const review = $('review');
  const shot = $('shot');
  const clip = $('clip');
  const recorder = createRecorder(canvas);
  let pending = null; // the photo or video waiting for Discard / Save
  let capturing = false;
  let press = null; // the finger currently on the shutter
  let recording = null; // { startedAt, ticker }
  const gif = createGifCapture(canvas);
  let mode = 'camera';

  function fileName(extension) {
    const d = new Date();
    const two = (n) => String(n).padStart(2, '0');
    return `glitchcam-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}` +
      `-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.${extension}`;
  }

  function toast(text) {
    hint.textContent = text;
    hint.classList.remove('gone');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.add('gone'), 3500);
  }

  function openReview(file) {
    pending = file;
    const isVideo = file.type.startsWith('video/');
    const view = isVideo ? clip : shot;
    shot.hidden = isVideo;
    clip.hidden = !isVideo;
    view.src = URL.createObjectURL(file);
    review.hidden = false;
    if (isVideo) {
      clip.muted = false;
      clip.play().catch(() => { // iOS may refuse sound without a tap
        clip.muted = true;
        clip.play().catch(console.error);
      });
    }
  }

  function closeReview() {
    review.hidden = true;
    clip.pause();
    for (const view of [shot, clip]) {
      if (view.src) URL.revokeObjectURL(view.src);
      view.removeAttribute('src');
    }
    clip.load();
    pending = null;
  }

  // Tapping the clip switches its sound on and off.
  clip.addEventListener('click', () => {
    clip.muted = !clip.muted;
    clip.play().catch(console.error);
  });

  function download(file) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  async function takePhoto() {
    if (capturing || pending || !camera.live) return;
    capturing = true;
    try {
      const flash = $('flash');
      flash.classList.remove('go');
      void flash.offsetWidth;
      flash.classList.add('go');
      const blob = await renderer.snapshot(video, state);
      openReview(new File([blob], fileName('jpg'), { type: 'image/jpeg' }));
    } catch (error) {
      console.error(error);
    }
    capturing = false;
  }

  const modeButtons = Array.from($('modes').children);
  modeButtons.forEach((button) => button.addEventListener('click', () => {
    if (recording || gif.active || capturing) return;
    mode = button.dataset.mode;
    modeButtons.forEach((b) => b.classList.toggle('on', b === button));
    shutter.setAttribute('aria-label', mode === 'camera' ? 'Tap for photo, hold for video' : `Record ${mode}`);
    toast({ camera: 'Tap for a photo, hold for video', gif: 'Tap to record a 2.5 s GIF', boomerang: 'Tap, then move!' }[mode]);
  }));

  // GIF and boomerang: tap to start; stops by itself (or on a second tap).
  function showStatus(text) {
    $('elapsed').textContent = text || '';
    $('brand').hidden = !!text;
    $('timer').hidden = !text;
  }

  function startGif() {
    if (pending || capturing || !camera.live) return;
    gif.begin(mode);
    shutter.classList.add('recording');
    showStatus('0%');
  }

  async function finishGif() {
    if (!gif.active) return;
    capturing = true;
    shutter.classList.remove('recording');
    showStatus('Making GIF…');
    try {
      const blob = await gif.encode((p) => showStatus(`Making GIF… ${Math.round(p * 100)}%`));
      openReview(new File([blob], fileName('gif'), { type: 'image/gif' }));
    } catch (error) {
      console.error(error);
      toast(error.message === 'Too short' ? 'Too short, try again' : 'Could not make the GIF');
    }
    showStatus('');
    capturing = false;
  }

  function cancelGif() {
    if (!gif.active) return;
    gif.cancel();
    shutter.classList.remove('recording');
    showStatus('');
  }

  function tapShutter() {
    if (mode === 'camera') takePhoto();
    else if (gif.active) finishGif();
    else startGif();
  }

  function showTimer(seconds) {
    $('elapsed').textContent = `0:${String(Math.floor(seconds)).padStart(2, '0')}`;
  }

  async function startRecording(held) {
    if (recording || pending || !camera.live) return;
    if (!recorder.supported) return toast('Video is not supported on this device');
    const mic = await recorder.openMic();
    if (press !== held) { // released while iOS was asking or the mic was starting
      recorder.closeMic();
      return toast(mic ? 'Hold the button to record' : 'No microphone. Hold to record without sound');
    }
    try {
      recorder.start();
    } catch (error) {
      console.error(error);
      recorder.closeMic();
      return toast('Could not start recording');
    }
    if (!mic) toast('Recording without sound');
    const startedAt = now();
    recording = {
      startedAt,
      ticker: setInterval(() => {
        showTimer(now() - startedAt);
        if (now() - startedAt >= MAX_SECONDS) stopRecording();
      }, 200)
    };
    showTimer(0);
    $('brand').hidden = true;
    $('timer').hidden = false;
    shutter.classList.add('recording');
  }

  async function stopRecording() {
    if (!recording) return;
    clearInterval(recording.ticker);
    recording = null;
    shutter.classList.remove('recording');
    $('timer').hidden = true;
    $('brand').hidden = false;
    capturing = true;
    try {
      const { blob, extension } = await recorder.stop();
      openReview(new File([blob], fileName(extension), { type: blob.type }));
    } catch (error) {
      console.error(error);
      toast('Recording failed');
    }
    capturing = false;
  }

  function release(e, cancelled) {
    if (!press || e.pointerId !== press.id) return;
    const { timer, held } = press;
    clearTimeout(timer);
    press = null;
    if (recording) stopRecording();
    else if (!held && !cancelled) tapShutter();
  }

  shutter.addEventListener('pointerdown', (e) => {
    if (press || capturing || pending) return;
    shutter.setPointerCapture(e.pointerId);
    const current = { id: e.pointerId, held: false };
    current.timer = setTimeout(() => {
      if (mode !== 'camera') return; // a long press is just a tap here
      current.held = true;
      startRecording(current);
    }, HOLD_MS);
    press = current;
  });
  shutter.addEventListener('pointerup', (e) => release(e, false));
  shutter.addEventListener('pointercancel', (e) => release(e, true));
  shutter.addEventListener('click', (e) => { if (e.detail === 0) tapShutter(); }); // keyboard
  shutter.addEventListener('contextmenu', (e) => e.preventDefault());

  $('discard').addEventListener('click', closeReview);

  // The file is ready beforehand: Safari only opens the share sheet straight from a tap.
  $('save').addEventListener('click', async () => {
    if (!pending) return;
    const data = { files: [pending] };
    if (navigator.canShare && navigator.canShare(data)) {
      try {
        await navigator.share(data);
        closeReview();
        return;
      } catch (error) {
        if (error.name === 'AbortError') return; // sheet dismissed, keep the file
        console.error(error);
      }
    }
    download(pending);
    closeReview();
  });

  document.addEventListener('gesturestart', (e) => e.preventDefault());

  // iOS may freeze or kill the stream while the app is in the background.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      press = null;
      stopRecording();
      cancelGif();
      camera.stop();
    } else run(() => camera.start());
  });

  function frame() {
    state.time = now();
    state.touch[0] += (target[0] - state.touch[0]) * 0.2; // smooth follow
    state.touch[1] += (target[1] - state.touch[1]) * 0.2;
    state.press += ((gesture ? 1 : 0) - state.press) * 0.2;
    if (!pending && (!capturing || recording) && renderer.draw(video, state) && gif.active) {
      const done = gif.add(state.time);
      showStatus(`${Math.round(Math.min(done, 1) * 100)}%`);
      if (done >= 1) finishGif();
    }
    requestAnimationFrame(frame);
  }
  select(0);
  toast('Tap for a photo, hold for video');
  requestAnimationFrame(frame);
  run(() => camera.start());
})();
