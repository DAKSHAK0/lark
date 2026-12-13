// Original landscapes drawn at runtime. Each song seed keeps its own horizon.
export function landscape(canvas, style, seed) {
  const c = canvas.getContext('2d');
  const h = (canvas.height = 560),
    w = (canvas.width = Math.round((h * canvas.clientWidth) / (canvas.clientHeight || 220)));
  let s = (Number(seed) || 0) + 348;
  const rand = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const sky = {
    indie: ['#242043', '#805295', '#e48496', '#ffb47e', '#ffe6af', '#44366e', '#201b46', '#11152d'],
    acoustic: ['#4b394e', '#a56664', '#f2936c', '#ffc16e', '#fff3ca', '#8b4349', '#452b45', '#231f39'],
    soul: ['#111e55', '#4a4e9f', '#ba7eac', '#feabb2', '#ffe4cd', '#54326a', '#332554', '#131337'],
    lofi: ['#17204a', '#355b91', '#5696be', '#9dccc4', '#ffffd4', '#255982', '#193058', '#141b37'],
  }[style];
  const gradient = (x, y, X, Y, stops) => {
    const g = c.createLinearGradient(x, y, X, Y);
    stops.forEach(([i, color]) => g.addColorStop(i, color));
    return g;
  };
  const xSun = w * (w / h < 2 ? 0.77 : 0.71 + (seed % 3) * 0.008),
    ySun = h * 0.36,
    r = h * (w / h < 2 ? 0.125 : 0.162);
  c.fillStyle = gradient(0, -50, 0, h * 0.67, [
    [0, sky[0]],
    [0.32, sky[1]],
    [0.64, sky[2]],
    [1, sky[3]],
  ]);
  c.fillRect(0, 0, w, h);
  const glow = c.createRadialGradient(xSun, ySun, r * 0.8, xSun, ySun, h * 1.45);
  glow.addColorStop(0, sky[3] + 'ed');
  glow.addColorStop(0.28, sky[2] + '89');
  glow.addColorStop(1, sky[2] + '00');
  c.fillStyle = glow;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < w * 0.22; i++) {
    const x = rand() * w,
      y = rand() * h * 0.41;
    c.fillStyle = 'rgba(255,244,239,' + rand() * (0.7 - y / h) + ')';
    c.fillRect(x, y, rand() * 2.6, rand() * 2.5);
  }
  c.fillStyle = gradient(0, ySun - r, 0, ySun + r, [
    [0, '#fff8de'],
    [0.5, sky[4]],
    [1, sky[3]],
  ]);
  c.beginPath();
  c.arc(xSun, ySun, r, 0, 2 * Math.PI);
  c.fill();
  for (let i = 0; i < 115; i++) {
    let x = rand() * w,
      y = (0.18 + rand() * 0.4) * h;
    c.fillStyle = rand() > 0.5 ? '#ffe7ce15' : '#fff3d612';
    c.beginPath();
    c.ellipse(x, y, rand() * w * 0.105, rand() * 2 + 0.4, -0.016, 0, 7);
    c.fill();
  }
  function terrain(level, amp, rough, tilt, base, layer = 0) {
    const phases = Array.from({ length: 10 }, () => rand() * 1000);
    const peaks = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      let a = Math.abs(x - xSun) / w,
        y = level - tilt * Math.pow(a, 1.15);
      for (let i = 0; i < 10; i++)
        y +=
          Math.sin(phases[i] + (x * Math.pow(2.13, i)) / (h * 0.235)) *
          amp *
          Math.pow(0.54, i) *
          (i < 2 ? 1 : rough);
      peaks[x] = y * h;
    }
    c.beginPath();
    c.moveTo(0, h);
    for (let x = 0; x < w; x++) c.lineTo(x, peaks[x]);
    c.lineTo(w, h);
    c.closePath();
    c.fillStyle = base;
    c.fill();
    if (layer) {
      c.fillStyle = base;
      for (let x = 0; x < w; x += 1 + rand() * 3) {
        const y = peaks[Math.floor(x)] + 3,
          size = (0.3 + rand() ** 2) * layer * (0.45 + Math.abs(x - xSun) / w);
        c.beginPath();
        c.moveTo(x, y - size);
        for (let i = 1; i <= 5; i++) {
          c.lineTo(x - size * 0.038 * i, y - size + size * 0.21 * i);
          c.lineTo(x - size * 0.012 * i, y - size + size * 0.17 * i);
        }
        for (let i = 5; i > 0; i--) {
          c.lineTo(x + size * 0.038 * i, y - size + size * 0.21 * i);
          c.lineTo(x + size * 0.012 * i, y - size + size * 0.17 * i);
        }
        c.fill();
      }
    }
  }
  terrain(0.495, 0.029, 1.3, 0.47, sky[5] + '55');
  terrain(0.536, 0.03, 1.35, 0.53, sky[5] + '85');
  terrain(0.585, 0.033, 1.2, 0.74, sky[5] + 'c5', 7);
  terrain(0.623, 0.038, 1, 0.79, sky[6] + 'd6', 16);
  const lake = h * 0.63;
  c.fillStyle = gradient(0, lake, 0, h, [
    [0, sky[2]],
    [0.16, sky[1]],
    [1, sky[6]],
  ]);
  c.fillRect(0, lake, w, h);
  for (let i = 0; i < 3700; i++) {
    const y = rand() * h * 0.37,
      reflux = i % 3 === 0;
    const x = reflux ? xSun + (rand() + rand() - 1) * (r * 0.73 + y * 0.76) : rand() * w;
    c.fillStyle = reflux ? sky[4] + '66' : rand() > 0.5 ? sky[5] + '54' : '#ffcabc3a';
    c.fillRect(x, lake + y, rand() * 38 + 0.2, rand() * 2 + 0.2);
  }
  terrain(0.82, 0.03, 0.84, 1.24, sky[6], 35);
  terrain(0.99, 0.048, 0.4, 1.72, sky[7], 96);
  // Hand-drawn swifts above the valley
  c.strokeStyle = sky[7] + 'cc';
  c.lineCap = 'round';
  for (const [x, y, size] of [
    [-2.4, -0.45, 12],
    [-2.14, -0.78, 9],
    [-1.85, -0.31, 14],
    [-1.49, -0.53, 7],
    [-2.64, 0.1, 7],
  ]) {
    c.save();
    c.translate(xSun + x * r, ySun + y * r);
    c.rotate(-0.45 + rand() * 0.64);
    c.beginPath();
    c.moveTo(-size, -size * 0.4);
    c.quadraticCurveTo(-size * 0.35, -size * 0.42, 0, 0);
    c.quadraticCurveTo(size * 0.38, -size * 0.59, size, -size * 0.35);
    c.lineWidth = size / 6;
    c.stroke();
    c.restore();
  }
  const bits = c.getImageData(0, 0, w, h);
  for (let i = 0; i < bits.data.length; i += 4) {
    const n = (rand() - 0.5) * 19;
    bits.data[i] += n;
    bits.data[i + 1] += n;
    bits.data[i + 2] += n;
  }
  c.putImageData(bits, 0, 0);
}
