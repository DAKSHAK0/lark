import { noteName } from './songs.js';

function init(canvas) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    d = Math.min(window.devicePixelRatio || 1, 2);
  if (!w || !h) return null;
  if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
  }
  const c = canvas.getContext('2d');
  c.setTransform(d, 0, 0, d, 0, 0);
  c.clearRect(0, 0, w, h);
  return { c, w, h };
}

export function drawTimeline(canvas, song, beat) {
  const info = init(canvas);
  if (!info) return;
  const { c, w, h } = info;
  const n = Math.max(22, Math.round(w / 3.8));
  let j = 0;
  for (let i = 0; i < n; i++) {
    const b = (i / n) * song.beats;
    while (j + 1 < song.notes.length && song.notes[j + 1].beat <= b) j++;
    const note = song.notes[j];
    const env = Math.pow(Math.max(0.02, 1 - (b - note.beat) / (note.duration + 0.2)), 0.5);
    const energy =
      0.13 +
      0.87 *
        env *
        (0.52 + 0.46 * Math.abs(Math.sin(i * 5.3 + note.midi))) *
        (0.8 + 0.2 * Math.sin(b * 2));
    const bar = energy * h,
      x = (i / n) * w;
    c.fillStyle = b <= beat ? '#e0cfff' : '#eeebff8e';
    c.beginPath();
    c.roundRect(x, (h - bar) / 2, 2.2, bar, 2);
    c.fill();
  }
}

export function drawPitch(canvas, song, line, beat, frames) {
  const info = init(canvas);
  if (!info) return;
  const { c, w, h } = info,
    start = line * 8;
  const notes = song.notes.slice(line * 6, line * 6 + 6);
  const pitches = notes.map((n) => n.midi),
    gutter = w < 400 ? 32 : 42;
  const center = (Math.max(...pitches) + Math.min(...pitches)) / 2;
  const low = Math.floor(center - Math.max(4, (Math.max(...pitches) - Math.min(...pitches)) / 2));
  const high = Math.ceil(center + Math.max(4, (Math.max(...pitches) - Math.min(...pitches)) / 2));
  const x = (b) => gutter + 2 + ((b - start) / 8) * (w - gutter - 4);
  const y = (m) => h - 16 - ((h - 32) * (m - low)) / (high - low);
  const levels = [...new Set(pitches)];
  for (let i = high; levels.length < 5 && i >= low; i--) {
    if (levels.every((n) => Math.abs(i - n) >= 2)) levels.push(i);
  }
  levels.sort((a, b) => b - a);
  c.font = '600 11px Manrope, sans-serif';
  c.textBaseline = 'middle';
  c.lineWidth = 1;
  let last = -100;
  function rule(x1, y1, x2, y2, color) {
    c.strokeStyle = color;
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
  }
  for (const m of levels) {
    const yy = y(m);
    c.setLineDash([3, 5]);
    rule(gutter, yy, w, yy, '#ffffff1b');
    if (yy - last >= 13) {
      c.fillStyle = '#a29fb2';
      c.fillText(noteName(m), 1, yy);
      last = yy;
    }
  }
  c.setLineDash([]);
  for (let i = 0; i <= 8; i++) {
    const xx = x(start + i);
    rule(xx, 4, xx, h - 4, i === 4 ? '#ffffff1a' : '#ffffff0b');
  }
  for (const n of notes) {
    const xx = x(n.beat) + 2,
      yy = y(n.midi),
      width = Math.max(6, x(n.beat + n.duration) - xx - 2);
    const active = beat > 0 && beat >= n.beat && beat < n.beat + n.duration;
    c.fillStyle = active ? '#e8daff' : '#bda1ff';
    c.shadowBlur = active ? 14 : 5;
    c.shadowColor = active ? '#ab7cfc' : '#a17af92b';
    c.beginPath();
    c.roundRect(xx, yy - 5.5, width, 11, 7);
    c.fill();
    c.shadowBlur = 0;
  }
  c.save();
  c.beginPath();
  c.rect(gutter, 0, w - gutter, h);
  c.clip();
  c.lineWidth = 2.8;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.strokeStyle = '#ffa38c';
  c.beginPath();
  let previous = null;
  for (const f of frames) {
    if (f.beat < start || f.beat >= start + 8 || f.midi === null) {
      previous = null;
      continue;
    }
    const yy = Math.min(h - 2, Math.max(2, y(f.midi)));
    if (!previous || Math.abs(f.midi - previous.midi) > 4 || f.beat - previous.beat > 0.19)
      c.moveTo(x(f.beat), yy);
    else c.lineTo(x(f.beat), yy);
    previous = f;
  }
  c.stroke();
  c.restore();
  const now = x(beat);
  c.lineWidth = 1.6;
  rule(now, 6, now, h - 4, '#eee4ffd9');
  c.beginPath();
  c.fillStyle = '#f3e8ff';
  c.arc(now, 5, 3.5, 0, Math.PI * 2);
  c.fill();
}

export function ribbon(canvas, energy = 0) {
  const info = init(canvas);
  if (!info) return;
  const { c, w, h } = info;
  const g = c.createLinearGradient(0, 0, w, 0);
  ['#9c79f000', '#9174ff', '#cf9fff', '#faacc5', '#ffa892', '#ffa89200'].forEach((color, i) =>
    g.addColorStop(i / 5, color)
  );
  c.strokeStyle = g;
  for (let i = 0; i < 38; i++) {
    c.globalAlpha = 0.25 + 0.35 * Math.cos(i * 0.08) ** 4;
    c.lineWidth = 0.85;
    c.beginPath();
    for (let j = 0; j <= 200; j++) {
      const t = j / 200,
        amp = Math.sin(Math.PI * t) ** 2;
      const shape = Math.sin(t * 14 + i * 0.066 + energy) * Math.cos(t * 8 - i * 0.039 + 1.3);
      const yy = h * (0.5 + amp * (0.37 * shape + 0.12 * Math.sin(19 * t - i * 0.052 + energy)));
      c.lineTo(t * w, yy);
    }
    c.stroke();
  }
  c.globalAlpha = 1;
}
