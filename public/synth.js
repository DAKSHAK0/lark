// Procedural instrument samples. The same score renders identically live and offline.
const larkSamplerRate = 24000;
const larkSamplerCache = new Map();

function larkInstrument(name) {
  if (larkSamplerCache.has(name)) return larkSamplerCache.get(name);
  const rate = larkSamplerRate;
  const voices = {
    // Root MIDI key, sample length, hammer/pick attack, then partials as
    // [frequency ratio, strength, decay in seconds, initial phase].
    keys: [
      58,
      5,
      0.005,
      [
        [1, 1, 2.1],
        [1.002, 0.19, 1.4],
        [2, 0.32, 1.1, 0.3],
        [3.002, 0.19, 0.58],
        [4.008, 0.11, 0.27],
        [6.03, 0.07, 0.09],
        [10.02, 0.085, 0.14],
      ],
    ],
    felt: [
      59,
      5,
      0.012,
      [
        [1, 1, 1.6],
        [0.996, 0.31, 1.4],
        [2.001, 0.55, 0.95, 0.6],
        [2.005, 0.22, 1.2],
        [3.006, 0.24, 0.62],
        [4.015, 0.09, 0.21],
        [5.025, 0.07, 0.16],
      ],
    ],
    guitar: [
      57,
      4,
      0.002,
      [
        [1, 1, 1.45],
        [2.0003, 0.72, 0.83, 0.5],
        [3.001, 0.42, 0.62, 1],
        [4.004, 0.21, 0.44, 0.5],
        [5.009, 0.09, 0.2],
        [7.01, 0.085, 0.25],
        [8.02, 0.11, 0.15, 0.2],
        [9.03, 0.12, 0.09, 0.4],
        [11.05, 0.06, 0.07],
        [13.08, 0.055, 0.06],
      ],
    ],
    glass: [
      64,
      3,
      0.004,
      [
        [1, 1, 0.85],
        [1.004, 0.39, 0.62],
        [2, 0.36, 0.31],
        [3, 0.17, 0.24, 0.6],
        [4.005, 0.15, 0.18],
        [5.012, 0.09, 0.14],
        [7, 0.06, 0.08],
      ],
    ],
    pad: [
      60,
      7,
      0.18,
      [
        [1, 1, 5],
        [0.994, 0.5, 5],
        [1.004, 0.55, 4],
        [2.006, 0.31, 3],
        [1.993, 0.17, 4],
        [3.011, 0.21, 3, 0.6],
        [4.01, 0.08, 3],
        [5.02, 0.05, 3],
      ],
    ],
    bass: [
      36,
      5,
      0.007,
      [
        [1, 1, 1.5],
        [2, 0.52, 0.68, 0.5],
        [3, 0.29, 0.43, 0.2],
        [4, 0.13, 0.23],
        [5, 0.1, 0.12],
        [6, 0.08, 0.09],
      ],
    ],
  };
  const [root, seconds, attack, partials] = voices[name] || [
    null,
    { kick: 0.7, snare: 0.4, rim: 0.18, clap: 0.33, hat: 0.2, brush: 0.31 }[name],
    0.0007,
    [],
  ];
  const x = new Float32Array(Math.round(rate * seconds));
  // Damped resonators preserve the early harmonics of a strike while the body rings out.
  for (const [ratio, level, decay, phase = 0] of partials) {
    const omega = (2 * Math.PI * 440 * 2 ** ((root - 69) / 12) * ratio) / rate;
    const r = Math.exp(-1 / (rate * decay)),
      a = 2 * Math.cos(omega) * r,
      b = r * r;
    let u = level * Math.sin(phase),
      v = (level * Math.sin(phase - omega)) / r;
    for (let i = 0; i < x.length; i++) {
      x[i] += u;
      const next = a * u - b * v;
      v = u;
      u = next;
    }
  }
  let seed = 73951,
    low = 0,
    mid = 0,
    peak = 0;
  const noisy = root === null || name === 'guitar' || name === 'felt';
  for (let i = 0; noisy && i < x.length; i++) {
    const t = i / rate;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = seed / 2147483648 - 1;
    low += 0.12 * (white - low);
    mid += 0.65 * (white - mid);
    const ring = (hz) => Math.sin(2 * Math.PI * hz * t);
    if (name === 'kick') {
      const phase = 2 * Math.PI * (52 * t + 4.8 * (1 - Math.exp(-29 * t)));
      x[i] = Math.tanh(1.5 * Math.sin(phase)) * Math.exp(-8 * t) + 0.26 * mid * Math.exp(-250 * t);
    } else if (name === 'snare') {
      x[i] = (ring(184) + 0.48 * ring(332)) * Math.exp(-24 * t) + 1.6 * (mid - low) * Math.exp(-14 * t);
    } else if (name === 'rim') {
      x[i] = (0.8 * ring(428) + 0.52 * ring(805) + 0.43 * ring(1287) + white) * Math.exp(-46 * t);
    } else if (name === 'clap') {
      const bursts = t < 0.028 ? Math.exp(-230 * (t % 0.0095)) : 0.76 * Math.exp(-21 * (t - 0.028));
      x[i] = (mid - low) * bursts;
    } else if (name === 'hat') {
      x[i] = (white - mid + 0.055 * ring(7038) + 0.04 * ring(5371)) * Math.exp(-37 * t);
    } else if (name === 'brush') {
      x[i] = (white - 0.84 * mid - 0.16 * low) * Math.min(1, t / 0.025) * Math.exp(-22 * t);
    } else if (name === 'guitar' || name === 'felt') {
      x[i] += (name === 'felt' ? 0.3 * low : 0.14 * (mid - low)) * Math.exp(-60 * t);
    }
  }
  for (let i = 0; i < x.length; i++) {
    x[i] *= Math.min(1, i / (rate * attack)) * Math.min(1, (x.length - i) / (rate * 0.035));
    peak = Math.max(peak, Math.abs(x[i]));
  }
  for (let i = 0; i < x.length; i++) x[i] /= peak;
  const sample = { root, x };
  larkSamplerCache.set(name, sample);
  return sample;
}

// Prepare one sample at a time before the first performance, without opening
// an audio device. A call to arrange can also create any missing samples.
if (typeof window !== 'undefined') {
  const queue = [
    'bass',
    'keys',
    'kick',
    'hat',
    'pad',
    'glass',
    'guitar',
    'snare',
    'clap',
    'rim',
    'brush',
    'felt',
  ];
  const prepare = () => {
    larkInstrument(queue.shift());
    if (queue.length) schedule();
  };
  const schedule = () =>
    window.requestIdleCallback
      ? window.requestIdleCallback(prepare, { timeout: 180 })
      : window.setTimeout(prepare, 30);
  schedule();
}

// Preserve the harmonic root for bass notes even when the keys play an inversion.
function larkBassNotes(midis) {
  const pitches = midis.map((m) => m % 12);
  const pc =
    pitches.find(
      (a) =>
        [3, 4].some((i) => pitches.includes((a + i) % 12)) &&
        [7, 6].some((i) => pitches.includes((a + i) % 12))
    ) ?? pitches[0];
  const root = pc < 8 ? 36 + pc : 24 + pc;
  return [root, root + (pitches.includes((pc + 7) % 12) ? 7 : 6)];
}

/**
 * Schedule a half-open beat range. A supplied mixer node is already routed by the
 * host. Numeric levels go straight to dest. The returned stop owns only this take.
 */
export function arrange(
  ctx,
  dest,
  song,
  { when = ctx.currentTime, from = 0, to = song.beats, guide = 0.65, backing = 0.8 } = {}
) {
  if (!(to > from) || !(song.bpm > 0)) return () => {};
  const beatSec = 60 / song.bpm;
  const finish = when + (to - from) * beatSec;
  const clock = (beat) => when + (beat - from) * beatSec;
  const playing = [],
    outs = [],
    buffers = new Map();
  function bus(level) {
    if (level === 0) return null;
    const out = ctx.createGain();
    const numeric = typeof level === 'number';
    const amp = numeric ? Math.max(0, Math.min(1, level)) : 1;
    const fade = Math.min(0.014, (finish - when) / 4);
    out.gain.setValueAtTime(0, when);
    out.gain.linearRampToValueAtTime(amp, when + fade * 0.32);
    out.gain.setValueAtTime(amp, finish - fade);
    out.gain.linearRampToValueAtTime(0, finish);
    out.connect(numeric ? dest : level);
    outs.push(out);
    return out;
  }
  function channel(target, pan, volume = 1) {
    const g = ctx.createGain();
    g.gain.value = volume;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      p.connect(target);
    } else g.connect(target);
    return g;
  }
  // Short, quiet stereo room reflections. Keep the rhythm section dry.
  function room(input, out, size) {
    for (const [pan, time, level] of [
      [-0.71, 0.034, 0.12],
      [0.73, 0.055, 0.1],
      [-0.25, 0.094, 0.065],
      [0.3, 0.148, 0.037],
    ]) {
      const delay = ctx.createDelay(0.3);
      delay.delayTime.value = time * size;
      input.connect(delay);
      delay.connect(channel(out, pan, level));
    }
  }
  const band = bus(backing),
    lead = bus(guide);
  if (lead) {
    // Rounded reed-like tone with a distinct attack, no synthetic vocals.
    const wave = ctx.createPeriodicWave(
      new Float32Array(6),
      new Float32Array([0, 1, 0.22, 0.12, 0.04, 0.02])
    );
    const line = channel(lead, 0);
    room(line, lead, 0.8);
    for (const n of song.notes) {
      const start = Math.max(when, clock(n.beat));
      const end = Math.min(finish, clock(n.beat + n.duration));
      const len = end - start;
      if (len < 0.002 || !Number.isFinite(n.midi)) continue;
      const voice = ctx.createOscillator(),
        v = ctx.createGain();
      voice.setPeriodicWave(wave);
      voice.frequency.value = 440 * 2 ** ((n.midi - 69) / 12);
      const level = 0.211 * Math.min(1.13, 2 ** ((62 - n.midi) / 54));
      v.gain.setValueAtTime(0, start);
      v.gain.linearRampToValueAtTime(level, start + Math.min(0.014, len * 0.15));
      v.gain.exponentialRampToValueAtTime(level * 0.78, start + Math.min(0.12, len * 0.45));
      v.gain.setValueAtTime(level * 0.78, end - Math.min(0.066, len * 0.4));
      v.gain.linearRampToValueAtTime(0, end);
      voice.connect(v);
      v.connect(line);
      voice.start(start);
      voice.stop(end);
      playing.push(voice);
    }
  }
  if (band) {
    const soul = song.style === 'soul',
      lofi = song.style === 'lofi';
    const indie = song.style === 'indie',
      acoustic = song.style === 'acoustic';
    const keys = channel(band, -0.21),
      high = channel(band, 0.28),
      pad = channel(band, -0.07);
    const perc = channel(band, 0.19);
    room(keys, band, lofi ? 1.5 : 1);
    room(high, band, indie ? 1.4 : 0.9);
    function hit(name, at, length, gain, node, midi = null, speed = 1) {
      if (at >= to || at + length <= from) return;
      const start = Math.max(when, clock(at));
      let sample = buffers.get(name);
      if (!sample) {
        const { root, x } = larkInstrument(name);
        const data = ctx.createBuffer(1, x.length, larkSamplerRate);
        data.getChannelData(0).set(x);
        sample = { root, data };
        buffers.set(name, sample);
      }
      const rate = midi == null ? speed : 2 ** ((midi - sample.root) / 12);
      const stop = Math.min(finish, clock(at + length), clock(at) + sample.data.duration / rate);
      if (stop - start < 0.002) return;
      const voice = ctx.createBufferSource(),
        level = ctx.createGain();
      voice.buffer = sample.data;
      voice.playbackRate.value = rate;
      const release = Math.min(
        (stop - start) * 0.45,
        name === 'pad' ? 0.38 : midi == null ? 0.022 : 0.095
      );
      level.gain.setValueAtTime(gain, start);
      level.gain.setValueAtTime(gain, stop - release);
      level.gain.linearRampToValueAtTime(0, stop);
      voice.connect(level);
      level.connect(node);
      // Preserve the phase and natural decay of notes already ringing at a seek.
      voice.start(start, (start - clock(at)) * rate);
      voice.stop(stop);
      playing.push(voice);
    }
    for (const ch of song.chords) {
      const b = ch.beat,
        bar = Math.floor(b / 4),
        span = ch.duration;
      if (b >= to || b + span <= from || !ch.midis?.length) continue;
      const notes = ch.midis.slice().sort((a, z) => a - z);
      const [root, fifth] = larkBassNotes(ch.midis);
      const top = notes[notes.length - 1],
        middle = notes[1] ?? top;
      const ending = b + span >= song.beats - 0.001,
        turn = bar % 4 === 3;
      const lift = b >= song.beats * 0.5 && !ending;
      const sway = soul ? 0.102 : lofi ? 0.076 : acoustic ? 0.018 : 0;
      const groove = (pos) => pos + (pos % 1 === 0.5 ? sway : 0);
      const play = (kind, pos, len, vel, node, midi, speed) =>
        hit(kind, b + pos, Math.min(len, span - pos), vel, node, midi, speed);
      function strum(kind, pos, len, amp, group, spread = 0.009) {
        notes.forEach((m, i) =>
          play(kind, pos + (i * spread) / beatSec, len, amp * (1 - i * 0.055), group, m)
        );
      }
      if (acoustic) {
        // Fingerpicking, with a brushed strum in the second half.
        strum('guitar', 0, 2.5, 0.102, keys, 0.022);
        const pattern =
          bar % 2
            ? [root + 12, top, middle, top + 12, notes[0], middle, top, middle]
            : [root + 12, middle, top, middle, notes[0], top + 12, top, middle];
        for (let i = 1; i < (ending ? 3 : 8); i++) {
          if (lift && i === 4) strum('guitar', 2, 1.96, 0.077, keys, 0.017);
          else play('guitar', groove(i / 2), 1.24, i % 2 ? 0.077 : 0.098, high, pattern[i]);
        }
      } else if (indie) {
        strum('pad', 0, 4, 0.066, pad);
        strum('keys', 0, 1.83, 0.089, keys);
        if (!ending) {
          strum('keys', 2.5, 1.48, 0.067, keys);
          const arp = bar % 2 ? [middle, top, notes[0] + 12, top] : [top, middle, notes[0] + 12, middle];
          arp.forEach((m, i) => play('glass', i + 0.5, 0.92, 0.066, high, m));
          if (lift) [1, 3].forEach((i) => play('glass', i, 0.48, 0.048, high, top + 12));
        }
      } else {
        const voice = lofi ? 'felt' : 'keys';
        strum(voice, 0, ending ? 4 : 1.53, 0.113, keys, 0.013);
        if (!ending) {
          strum(voice, groove(1.5), lofi ? 2.25 : 0.97, 0.084, keys, 0.011);
          if (soul) strum(voice, groove(2.5), 1.29, 0.081, keys);
          if (bar % 2 || lift) play('guitar', groove(0.5), 1, 0.056, high, top + 12);
          if (turn || lift) play(voice, 3, 1, 0.069, high, middle + 12);
          if (lift) strum('pad', 0, 4, 0.034, pad);
        }
      }
      play('bass', 0, ending ? 3.83 : 1.77, acoustic ? 0.143 : 0.19, band, root);
      if (!ending) {
        play('bass', 2, 1.23, acoustic ? 0.12 : 0.154, band, bar % 2 || soul ? fifth : root);
        if ((turn || soul || lift) && !acoustic)
          play('bass', groove(3.5), 0.42, 0.124, band, turn ? fifth : root + 12);
      }
      const drum = (name, pos, gain, rate = 1, node = band) =>
        play(name, groove(pos), 1.2, gain, node, null, rate);
      drum('kick', 0, acoustic ? 0.102 : 0.194, lofi ? 0.91 : 1);
      if (ending) continue;
      if (acoustic) {
        [1, 3].forEach((t) => drum('rim', t, 0.05, 0.77));
        if (lift) drum('kick', 2, 0.091);
      } else {
        if (soul || lofi) drum('kick', 1.5, 0.127, 0.98);
        if (!lofi || bar % 2) drum('kick', 2, 0.16);
        if (turn || (indie && lift)) drum('kick', 2.5, 0.113);
        [1, 3].forEach((t) => {
          const late = lofi ? 0.028 : soul ? 0.018 : 0;
          drum(
            lofi || (soul && !lift) ? 'rim' : 'snare',
            t + late,
            lofi ? 0.085 : 0.11,
            lofi ? 0.68 : 0.96
          );
          if (indie || lift) drum('clap', t + late + 0.013, 0.083, 0.88, perc);
        });
      }
      for (let i = 0; i < 8; i++) {
        if (i % 2 === 0 && (!lift || acoustic)) continue;
        const vel = (i % 2 ? 0.036 : 0.019) * (i % 4 === 3 ? 0.83 : 1);
        drum(
          acoustic || lofi ? 'brush' : 'hat',
          i / 2,
          vel,
          lofi ? 0.72 : i % 4 === 1 ? 0.9 : 1.05,
          perc
        );
      }
    }
  }
  return () => {
    for (const node of outs.splice(0)) node.disconnect();
    for (const voice of playing.splice(0)) voice.stop();
  };
}
