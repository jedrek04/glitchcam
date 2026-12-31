// Camera stream handling: start, stop, front/back switch.
(function () {
  window.createCamera = function (video) {
    let stream = null;
    let facing = 'user';
    let lens = 'wide'; // or 'ultra', the 0.5x back camera
    let ultraId = null;
    let request = 0;

    function stop() {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }

    async function start(nextFacing = facing, nextLens = lens) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('NotSupported');
      }
      const id = ++request;
      stop(); // iOS allows only one active camera at a time.
      const fresh = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...(nextLens === 'ultra' && ultraId ? { deviceId: { exact: ultraId } } : { facingMode: { ideal: nextFacing } }),
          width: { ideal: 1920 }, height: { ideal: 1080 }
        }
      });
      if (id !== request) { // A newer start() took over.
        fresh.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = fresh;
      facing = nextFacing;
      lens = nextLens;
      video.srcObject = stream;
      await video.play();
      // Labels are only filled in once the camera is allowed. They are localised,
      // but the ultra wide one says "ultra" in the languages iOS uses it for.
      const devices = await navigator.mediaDevices.enumerateDevices();
      const ultra = devices.find((d) => d.kind === 'videoinput' && /ultra/i.test(d.label) && !/front|przedni/i.test(d.label));
      ultraId = ultra ? ultra.deviceId : null;
    }

    return {
      start,
      stop() { request++; stop(); },
      flip: () => start(facing === 'user' ? 'environment' : 'user', 'wide'),
      setLens: (next) => start('environment', next),
      get lens() { return lens; },
      get hasUltra() { return facing === 'environment' && !!ultraId; },
      get facing() { return facing; },
      get healthy() {
        return !!stream && !video.paused && stream.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted);
      },
      get live() { return !!stream && stream.getVideoTracks().some((t) => t.readyState === 'live'); }
    };
  };
})();
