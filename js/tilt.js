// Which way the phone is held. With iOS rotation lock on, the page stays
// portrait, so we read the motion sensor and turn only icons and captures.
// turn: 0 = upright, 90 = phone turned clockwise, -90 = anticlockwise.
(function () {
  let turn = 0;

  function set(value) {
    if (value === turn) return;
    turn = value;
    document.documentElement.style.setProperty('--turn', `${-value}deg`);
  }

  function onTilt(e) {
    if (e.beta === null || e.gamma === null) return;
    if (window.innerWidth > window.innerHeight) return set(0); // the page rotated by itself
    const beta = e.beta * Math.PI / 180;
    const gamma = e.gamma * Math.PI / 180;
    // "Up" in the phone's own axes (x to the right edge, y to the top edge).
    const x = -Math.cos(beta) * Math.sin(gamma);
    const y = Math.sin(beta);
    if (Math.hypot(x, y) < 0.5) return; // lying flat: keep the last answer
    if (Math.abs(x) > Math.abs(y) * 1.6) set(x < 0 ? 90 : -90);
    else if (y > Math.abs(x) * 1.6) set(0);
  }

  const listen = () => window.addEventListener('deviceorientation', onTilt);
  const sensor = window.DeviceOrientationEvent;
  if (sensor && typeof sensor.requestPermission === 'function') {
    // iOS only allows asking from a tap.
    document.addEventListener('touchend', () => {
      sensor.requestPermission().then((answer) => { if (answer === 'granted') listen(); }).catch(console.warn);
    }, { once: true });
  } else listen();

  // A copy of `source` drawn into `target`, rotated to match how the phone is held.
  function draw(target, source, angle, width = source.width, height = source.height) {
    const w = angle ? height : width;
    const h = angle ? width : height;
    if (target.width !== w || target.height !== h) {
      target.width = w;
      target.height = h;
    }
    const g = target.getContext('2d');
    g.setTransform(1, 0, 0, 1, w / 2, h / 2);
    g.rotate(angle * Math.PI / 180);
    g.drawImage(source, -width / 2, -height / 2, width, height);
  }

  window.tilt = { get turn() { return turn; }, draw };
})();
