// Video: records the filtered canvas, plus the microphone when allowed.
(function () {
  const TYPES = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];

  window.createRecorder = function (canvas) {
    const supported = !!(window.MediaRecorder && canvas.captureStream);
    let mic = null;
    let media = null;
    let done = null;

    // The mic is only open while recording, so iOS drops its orange dot after.
    function closeMic() {
      if (mic) mic.getTracks().forEach((t) => t.stop());
      mic = null;
    }

    async function openMic() {
      closeMic();
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (error) {
        console.warn(error);
      }
      return !!mic;
    }

    function start() {
      const stream = canvas.captureStream(30);
      if (mic) mic.getAudioTracks().forEach((t) => stream.addTrack(t));
      const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
      const chunks = [];
      media = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8000000 });
      done = new Promise((resolve, reject) => {
        media.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        media.onerror = (e) => reject(e.error || new Error('Recorder error'));
        media.onstop = () => {
          stream.getVideoTracks().forEach((t) => t.stop());
          closeMic();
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

    return { supported, openMic, closeMic, start, stop };
  };
})();
