// Camera stream handling: start, stop, front/back switch.
(function () {
  window.createCamera = function (video) {
    let stream = null;
    let facing = 'user';
    let request = 0;

    function stop() {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }

    async function start(nextFacing = facing) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('NotSupported');
      }
      const id = ++request;
      stop(); // iOS allows only one active camera at a time.
      const fresh = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: nextFacing }, width: { ideal: 1920 }, height: { ideal: 1080 } }
      });
      if (id !== request) { // A newer start() took over.
        fresh.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = fresh;
      facing = nextFacing;
      video.srcObject = stream;
      await video.play();
    }

    return {
      start,
      stop() { request++; stop(); },
      flip: () => start(facing === 'user' ? 'environment' : 'user'),
      get facing() { return facing; },
      get live() { return !!stream && stream.getVideoTracks().some((t) => t.readyState === 'live'); }
    };
  };
})();
