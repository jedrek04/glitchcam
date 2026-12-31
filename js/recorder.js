// Video: records the filtered canvas, plus the microphone when allowed.
(function () {
  const TYPES = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];

  window.createRecorder = function (canvas) {
    const supported = !!(window.MediaRecorder && canvas.captureStream);
    let mic = null;
    let media = null;
    let done = null;

    // Opened on the first recording and then kept, so iOS does not ask again.
    // Between recordings the track is switched off.
    function setMic(on) {
      if (mic) mic.getAudioTracks().forEach((t) => { t.enabled = on; });
    }

    async function openMic() {
      if (mic && mic.getAudioTracks().some((t) => t.readyState === 'live')) return true;
      mic = null;
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (error) {
        console.warn(error);
      }
      setMic(false);
      return !!mic;
    }

    function start(source = canvas) {
      const stream = source.captureStream(30);
      setMic(true);
      if (mic) mic.getAudioTracks().forEach((t) => stream.addTrack(t));
      const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
      const chunks = [];
      media = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8000000 });
      done = new Promise((resolve, reject) => {
        media.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        media.onerror = (e) => reject(e.error || new Error('Recorder error'));
        media.onstop = () => {
          stream.getVideoTracks().forEach((t) => t.stop());
          setMic(false);
          const type = (media.mimeType || mimeType || 'video/mp4').split(';')[0];
          const blob = new Blob(chunks, { type });
          if (!blob.size) return reject(new Error('Empty video'));
          resolve({ blob, extension: type.includes('webm') ? 'webm' : 'mp4' });
        };
      });
      media.start();
    }

    function stop() {
      if (media && media.state !== 'inactive') media.stop();
      return done;
    }

    return { supported, openMic, start, stop };
  };
})();
