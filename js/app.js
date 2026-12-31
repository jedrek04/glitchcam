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
    touch: target.slice(), press: 0, zoom: 1, detail: 1, drops: new Float32Array(24).fill(-10)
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

  const options = { timer: 0, flash: false, mirror: true };
  const applyMirror = () => { state.mirror = camera.facing === 'user' && options.mirror; };

  async function run(action) {
    try {
      await action();
      applyMirror();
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
    zoomTarget = state.zoom = 1;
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
    $('slider').classList.toggle('off', !!filter.plain);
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
    // Never the same one again, and never the plain camera.
    const choices = filters.map((f, i) => i).filter((i) => i !== state.filter && !filters[i].plain);
    const index = choices[Math.floor(Math.random() * choices.length)];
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
  // Zoom: what you see = lens (1 or 0.5) x digital crop.
  const MAX_ZOOM = 6;
  let zoomTarget = 1; // digital part
  let switching = false;
  const zoomLevel = $('zoomLevel');
  const lensFactor = () => (camera.lens === 'ultra' ? 0.5 : 1);
  let zoomTimer;

  // Shown while zooming and for one second after.
  function showZoom(value) {
    zoomLevel.textContent = `${Math.round(value * 10) / 10}×`;
    zoomLevel.classList.add('show');
    clearTimeout(zoomTimer);
    zoomTimer = setTimeout(() => zoomLevel.classList.remove('show'), 1000);
  }

  // Go to a zoom value, changing lens when it crosses 1x on the back camera.
  async function setZoom(value) {
    const lens = value < 0.98 && camera.hasUltra ? 'ultra' : 'wide';
    const digital = Math.min(MAX_ZOOM, Math.max(1, value / (lens === 'ultra' ? 0.5 : 1)));
    if (lens !== camera.lens && camera.facing === 'environment') {
      if (switching || recording) return;
      switching = true;
      canvas.classList.add('switching');
      await run(() => camera.setLens(lens));
      canvas.classList.remove('switching');
      switching = false;
      state.zoom = digital;
    }
    zoomTarget = digital;
    showZoom(lensFactor() * digital);
  }

  // Two fingers on the picture pinch to zoom.
  const fingers = new Map();
  let pinch = null;
  const spread = () => {
    const [a, b] = Array.from(fingers.values());
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    hint.classList.add('gone');
    if (fingers.size === 2) {
      if (gesture) { // it was the start of a pinch, not a drag
        target[0] = gesture.target[0];
        target[1] = gesture.target[1];
        gesture = null;
      }
      const from = lensFactor() * zoomTarget;
      pinch = { distance: spread(), from, value: from };
      return;
    }
    if (fingers.size > 2) return;
    gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, at: now(), target: target.slice() };
    last = 0;
    touch(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    const finger = fingers.get(e.pointerId);
    if (!finger) return;
    finger.x = e.clientX;
    finger.y = e.clientY;
    if (pinch && fingers.size === 2) {
      const min = camera.hasUltra && !recording ? 0.5 : lensFactor();
      pinch.value = Math.min(MAX_ZOOM * lensFactor(), Math.max(min, pinch.from * spread() / pinch.distance));
      zoomTarget = Math.max(1, pinch.value / lensFactor());
      showZoom(pinch.value);
    } else if (gesture && e.pointerId === gesture.id) touch(e);
  });
  function lift(e, cancelled) {
    if (!fingers.delete(e.pointerId)) return;
    if (pinch && fingers.size < 2) {
      const { value } = pinch;
      pinch = null;
      setZoom(value); // the lens only changes once the fingers are up
    }
    if (!gesture || e.pointerId !== gesture.id) return;
    const dx = e.clientX - gesture.x;
    const dy = e.clientY - gesture.y;
    if (!cancelled && now() - gesture.at < 0.4 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      target[0] = gesture.target[0]; // a swipe should not move the effect
      target[1] = gesture.target[1];
      select(state.filter + (dx < 0 ? 1 : -1));
    }
    gesture = null;
  }
  canvas.addEventListener('pointerup', (e) => lift(e, false));
  canvas.addEventListener('pointercancel', (e) => lift(e, true));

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
  let gifTurn = 0;
  let recordingTurn = 0;
  const sidewaysVideo = document.createElement('canvas');
  let sequence = null; // a countdown or collage in progress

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

  function openReview(file, sheetLayout = false, angle = 0) {
    review.classList.toggle('turned', !!angle);
    review.style.setProperty('--media-turn', `${-angle}deg`);
    pending = file;
    review.classList.toggle('sheet', sheetLayout);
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

  // One still frame, lit by the screen when the selfie flash is on.
  async function snap(angle) {
    const lamp = options.flash && camera.facing === 'user';
    if (lamp) {
      $('lamp').classList.add('on');
      await wait(400); // let the camera adjust its exposure
    }
    capturing = true;
    try {
      if (!lamp) {
        const flash = $('flash');
        flash.classList.remove('go');
        void flash.offsetWidth;
        flash.classList.add('go');
      }
      const blob = await renderer.snapshot(video, state);
      if (!angle) return blob;
      const sideways = document.createElement('canvas');
      tilt.draw(sideways, await createImageBitmap(blob), angle);
      return await new Promise((resolve) => sideways.toBlob(resolve, 'image/jpeg', 0.92));
    } finally {
      capturing = false;
      $('lamp').classList.remove('on');
    }
  }

  async function takePhoto() {
    const angle = tilt.turn;
    const blob = await snap(angle);
    openReview(new File([blob], fileName('jpg'), { type: 'image/jpeg' }), false, angle);
  }

  // Two small pop-up menus beside the shutter.
  const menus = [[$('modeButton'), $('modeMenu')], [$('timerButton'), $('timerMenu')]];
  function closeMenus() {
    menus.forEach(([button, menu]) => {
      menu.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    });
  }
  menus.forEach(([button, menu]) => button.addEventListener('click', () => {
    const opening = menu.hidden;
    closeMenus();
    menu.hidden = !opening;
    button.setAttribute('aria-expanded', String(opening));
  }));
  document.addEventListener('pointerdown', (e) => {
    if (!menus.some(([button, menu]) => button.contains(e.target) || menu.contains(e.target))) closeMenus();
  }, true);

  const busy = () => !!(recording || gif.active || capturing || sequence);
  const modeButtons = Array.from($('modeMenu').children);
  modeButtons.forEach((button) => button.addEventListener('click', () => {
    closeMenus();
    if (busy()) return;
    mode = button.dataset.mode;
    modeButtons.forEach((b) => b.classList.toggle('on', b === button));
    $('modeButton').querySelectorAll('[data-icon]').forEach((icon) => {
      icon.toggleAttribute('hidden', icon.dataset.icon !== mode);
    });
    shutter.setAttribute('aria-label', mode === 'camera' ? 'Tap for photo, hold for video' : `Record ${mode}`);
    toast({
      camera: 'Tap for a photo, hold for video', gif: 'Tap to record a 2.5 s GIF',
      boomerang: 'Tap, then move!', collage: 'Tap for 4 shots in a row'
    }[mode]);
  }));

  const timerButtons = Array.from($('timerMenu').querySelectorAll('[data-timer]'));
  timerButtons.forEach((button) => button.addEventListener('click', () => {
    options.timer = Number(button.dataset.timer);
    timerButtons.forEach((b) => b.classList.toggle('on', b === button));
    $('badge').hidden = !options.timer;
    $('badge').textContent = options.timer;
    closeMenus();
  }));
  $('flashToggle').addEventListener('click', () => {
    options.flash = !options.flash;
    $('flashToggle').classList.toggle('on', options.flash);
    if (options.flash && camera.facing !== 'user') toast('Selfie flash works with the front camera');
  });
  $('mirrorToggle').addEventListener('click', () => {
    options.mirror = !options.mirror;
    $('mirrorToggle').classList.toggle('on', options.mirror);
    applyMirror();
  });

  // GIF and boomerang: tap to start; stops by itself (or on a second tap).
  function showStatus(text) {
    $('elapsed').textContent = text || '';
    $('timer').hidden = !text;
  }

  function startGif() {
    if (pending || capturing || !camera.live) return;
    gifTurn = tilt.turn;
    gif.begin(mode, gifTurn);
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
      openReview(new File([blob], fileName('gif'), { type: 'image/gif' }), false, gifTurn);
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

  // Countdown before a shot. Resolves false if it was cancelled.
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function countdown(seconds, token) {
    const box = $('countdown');
    for (let left = seconds; left > 0 && sequence === token; left--) {
      box.innerHTML = `<span>${left}</span>`;
      box.hidden = false;
      await wait(1000);
    }
    if (sequence === token || !sequence) box.hidden = true;
    return sequence === token;
  }

  function cancelSequence() {
    sequence = null;
    $('countdown').hidden = true;
    $('lamp').classList.remove('on');
    showStatus('');
  }

  // Four photos in a 2x2 photo booth sheet.
  async function collage(token) {
    const shots = [];
    const angle = tilt.turn; // one orientation for the whole sheet
    for (let i = 0; i < 4; i++) {
      showStatus(`${i + 1} / 4`);
      if (i && !(await countdown(options.timer || 3, token))) return;
      const blob = await snap(angle);
      if (sequence !== token) return;
      shots.push(await createImageBitmap(blob));
    }
    const { width, height } = shots[0];
    const w = Math.round(width / 2);
    const h = Math.round(height / 2);
    const gap = 24;
    const sheet = document.createElement('canvas');
    sheet.width = 2 * w + 3 * gap;
    sheet.height = 2 * h + 3 * gap + 70;
    const g = sheet.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, sheet.width, sheet.height);
    shots.forEach((shotImage, i) => {
      g.drawImage(shotImage, gap + (i % 2) * (w + gap), gap + Math.floor(i / 2) * (h + gap), w, h);
    });
    g.fillStyle = '#111';
    g.font = '800 34px -apple-system, system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText('GLITCHCAM', sheet.width / 2, sheet.height - 34);
    const blob = await new Promise((resolve) => sheet.toBlob(resolve, 'image/jpeg', 0.92));
    if (sequence === token) openReview(new File([blob], fileName('jpg'), { type: 'image/jpeg' }), true, angle);
  }

  async function shoot() {
    if (pending || capturing || !camera.live) return;
    const token = sequence = {};
    try {
      if (await countdown(options.timer, token)) {
        if (mode === 'camera') await takePhoto();
        else if (mode === 'collage') await collage(token);
        else startGif();
      }
    } catch (error) {
      console.error(error);
      toast('Something went wrong, try again');
    }
    if (sequence === token) {
      sequence = null;
      if (!gif.active && !capturing) showStatus('');
    }
  }

  function tapShutter() {
    closeMenus();
    if (gif.active) finishGif();
    else if (sequence) cancelSequence();
    else shoot();
  }

  function showTimer(seconds) {
    $('elapsed').textContent = `0:${String(Math.floor(seconds)).padStart(2, '0')}`;
  }

  async function startRecording(held) {
    if (recording || pending || sequence || gif.active || !camera.live) return;
    closeMenus();
    if (!recorder.supported) return toast('Video is not supported on this device');
    const mic = await recorder.openMic();
    if (press !== held) { // released while iOS was asking or the mic was starting
      return toast(mic ? 'Hold the button to record' : 'No microphone. Hold to record without sound');
    }
    try {
      const angle = tilt.turn;
      if (angle) tilt.draw(sidewaysVideo, canvas, angle);
      recorder.start(angle ? sidewaysVideo : canvas);
      recordingTurn = angle;
    } catch (error) {
      console.error(error);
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
    $('timer').hidden = false;
    shutter.classList.add('recording');
  }

  async function stopRecording() {
    if (!recording) return;
    clearInterval(recording.ticker);
    recording = null;
    shutter.classList.remove('recording');
    $('timer').hidden = true;
    capturing = true;
    try {
      const { blob, extension } = await recorder.stop();
      openReview(new File([blob], fileName(extension), { type: blob.type }), false, recordingTurn);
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
      cancelSequence();
      return; // keep the streams: asking for them again can bring the prompt back
    }
    video.play().catch(() => {});
    setTimeout(() => { // restart only if iOS really dropped the camera
      if (!document.hidden && !camera.healthy) run(() => camera.start());
    }, 800);
  });

  function frame() {
    state.time = now();
    state.touch[0] += (target[0] - state.touch[0]) * 0.2; // smooth follow
    state.touch[1] += (target[1] - state.touch[1]) * 0.2;
    state.zoom += (zoomTarget - state.zoom) * 0.35;
    state.press += ((gesture ? 1 : 0) - state.press) * 0.2;
    state.detail = gif.active ? 0.6 : 1;
    const painted = !pending && (!capturing || recording) && renderer.draw(video, state);
    // Copy right away: the WebGL picture is only readable in the same frame.
    if (painted && recording && recordingTurn) tilt.draw(sidewaysVideo, canvas, recordingTurn);
    if (painted && gif.active) {
      const done = gif.add(state.time);
      showStatus(`${Math.round(Math.min(done, 1) * 100)}%`);
      if (done >= 1) finishGif();
    }
    requestAnimationFrame(frame);
  }
  // Offline support. Failing is fine: the app then just loads from the network.
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);

  select(0);
  toast('Tap for a photo, hold for video');
  requestAnimationFrame(frame);
  run(() => camera.start());
})();
