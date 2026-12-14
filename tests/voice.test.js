import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPitch, assess, openMic } from '../public/voice.js';

function tone(midi, rate = 48000, seconds = 0.05, waveform = Math.sin) {
  const omega = (2 * Math.PI * 440 * 2 ** ((midi - 69) / 12)) / rate;
  return Float32Array.from({ length: rate * seconds }, (_, i) => 0.3 * waveform(i * omega));
}

test('tracks fractional MIDI pitches across registers and input rates', () => {
  for (const rate of [16000, 44100, 48000, 96000]) {
    for (const midi of [34, 39.6, 57, 69, 72.25, 81, 84]) {
      const found = detectPitch(tone(midi, rate), rate);
      assert.ok(Math.abs(midi - found) < 0.06, 'expected ' + midi + ', got ' + found + ' at ' + rate);
    }
  }
});

test('recovers the fundamental with a strong second harmonic and a DC offset', () => {
  const wave = (x) => 0.25 + 0.22 * Math.sin(x) + Math.sin(2 * x) + 0.1 * Math.sin(3 * x);
  const result = detectPitch(tone(56.75, 44100, 0.05, wave), 44100);
  assert.ok(Math.abs(result - 56.75) < 0.06);
});

test('returns null for silence, very quiet input, noise and short buffers', () => {
  let state = 43;
  const noise = Float32Array.from({ length: 2400 }, () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 32 - 0.5;
  });
  for (const input of [
    new Float32Array(),
    new Float32Array(2400),
    new Float32Array(2400).fill(0.12),
    tone(69).map((x) => x / 1000),
    noise,
    tone(69).slice(0, 10),
  ]) {
    assert.equal(detectPitch(input, 48000), null);
  }
});

const notes = [
  { beat: 0, duration: 1, midi: 60, word: 'shine' },
  { beat: 1, duration: 1, midi: 62, word: 'on' },
];
function singing(first, second) {
  return Array.from({ length: 50 }, (_, i) => ({
    time: (i - 5) / 40,
    midi: i < 25 ? first : second,
    rms: 0.1,
  }));
}

test('scores the written pitches at the given tempo and ignores pre-roll', () => {
  const frames = singing(60, 62);
  frames[1].midi = 38;
  const result = assess(notes, frames.reverse(), 120);
  assert.equal(result.score, 100);
  assert.ok(result.coverage > 0.94 && result.coverage <= 1);
  assert.deepEqual(
    result.details.map((d) => d.cents),
    [0, 0]
  );
  assert.equal(assess(notes, singing(72, 74), 120).score, 0);
  assert.match(assess(notes, singing(72, 74), 120).tip, /octave/);
});

test('penalizes flat, sharp and unstable singing, with word-specific feedback', () => {
  const flat = assess(notes, singing(59.45, 62), 120);
  assert.equal(flat.details[0].cents, -55);
  assert.ok(flat.score < 100 && flat.score > 60);
  assert.match(flat.tip, /shine.*higher/);
  const sharp = assess(notes, singing(60, 62.66), 120);
  assert.equal(sharp.details[1].cents, 66);
  assert.match(sharp.tip, /on.*lower/);
  const wavering = singing(60, 62).map((f, i) => ({ ...f, midi: f.midi + (i % 2 ? 1 : -1) }));
  assert.ok(assess(notes, wavering, 120).score < 50);
});

test('missed notes reduce score even if the frame data has a gap', () => {
  for (const frames of [singing(60, null), singing(60, 62).filter((f) => f.time < 0.5)]) {
    const result = assess(notes, frames, 120);
    assert.equal(result.score, 50);
    assert.ok(result.coverage > 0.45 && result.coverage <= 0.5);
    assert.deepEqual(result.details[1], { cents: null, score: null, coverage: 0 });
    assert.match(result.tip, /on/);
  }
});

test('no score instead of a misleading zero when the mic hears too little', () => {
  for (const frames of [[], singing(null, null), [{ midi: 60, time: 0.2 }]]) {
    assert.equal(assess(notes, frames, 120).score, null);
  }
  assert.equal(assess([], [], 120).score, null);
});

function replaceGlobal(t, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete globalThis[name];
  });
}

function mockWorklet(t) {
  let worklet,
    workletClass,
    loaded = 0;
  const node = () => ({ connect() {}, disconnect() {} });
  const ctx = {
    sampleRate: 48000,
    currentTime: 9,
    createMediaStreamSource: node,
    createGain: () => ({ ...node(), gain: { value: 1 } }),
    audioWorklet: {
      async addModule(url) {
        loaded++;
        await import(url + '?worklet=' + encodeURIComponent(t.name));
      },
    },
  };
  replaceGlobal(t, 'navigator', {
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) },
  });
  replaceGlobal(
    t,
    'AudioWorkletProcessor',
    class {
      port = {};
    }
  );
  replaceGlobal(t, 'currentFrame', 0);
  replaceGlobal(t, 'registerProcessor', (name, klass) => {
    assert.equal(name, 'lark-capture');
    workletClass = klass;
  });
  replaceGlobal(
    t,
    'AudioWorkletNode',
    class {
      constructor() {
        worklet = new workletClass();
        this.port = { postMessage: () => worklet.port.onmessage(), close() {} };
        worklet.port = { ...worklet.port, postMessage: (data) => this.port.onmessage({ data }) };
      }
      connect() {}
      disconnect() {}
    }
  );
  return { ctx, get loaded() { return loaded; }, send(frame, input) {
    globalThis.currentFrame = frame;
    return worklet.process(input ? [[input]] : []);
  } };
}

test('worklet records against its audio clock even if delivery is delayed', async (t) => {
  const worklet = mockWorklet(t);
  const { ctx } = worklet;
  const frames = [];
  const mic = await openMic(ctx, (f) => frames.push(f));
  const input = tone(69, 48000, 4096 / 48000);
  for (let i = 0; i < input.length; i += 128) {
    worklet.send(48000 + i, input.subarray(i, i + 128));
  }
  const recording = mic.stop();
  assert.equal(recording.startedAt, 1);
  assert.deepEqual(recording.samples, input);
  assert.equal(frames[0].time, 1.025);
  assert.equal(frames[1].time, 1.05);
  assert.equal(worklet.send(0), false);
  const another = await openMic(ctx);
  assert.equal(another.stop().samples.length, 0);
  assert.equal(worklet.loaded, 1);
});

test('a missing worklet span stays silent without moving later audio or scoring the gap', async (t) => {
  const worklet = mockWorklet(t);
  const frames = [];
  const mic = await openMic(worklet.ctx, (frame) => frames.push(frame));
  const start = 24000;
  const input = tone(69, 48000, 12800 / 48000);
  const gapStart = 3840;
  const gapEnd = gapStart + 5 * 128;
  const marker = 8960;
  input[marker] = 0.91;
  // Use unequal chunk lengths to ensure the code uses actual frame positions.
  for (let i = 0; i < input.length;) {
    const next = Math.min(i + (i % 128 === 0 ? 192 : 64), input.length);
    if (i === gapStart) {
      i = gapEnd;
      continue;
    }
    worklet.send(start + i, input.subarray(i, next));
    i = next;
  }

  const recording = mic.stop();
  const expected = input.slice();
  expected.fill(0, gapStart, gapEnd);
  assert.equal(recording.startedAt, 0.5);
  assert.equal(recording.samples.length, input.length);
  assert.equal(recording.samples[marker], input[marker]);
  assert.deepEqual(recording.samples, expected);
  const gapMid = (start + (gapStart + gapEnd) / 2) / 48000;
  assert.ok(frames.some(({ time, midi }) => time === gapMid && midi === null));
  const afterGap = (start + gapEnd) / 48000;
  assert.ok(frames.some(({ time, midi }) => time >= afterGap + 0.025 - 1e-9 && Number.isFinite(midi)));
  assert.ok(!frames.some(({ time, midi }) =>
    Number.isFinite(midi) && time > (start + gapStart) / 48000 - 0.025 + 1e-9 && time < afterGap + 0.025 - 1e-9
  ));
});

test('fallback mic captures PCM copies with centered timestamps and stops once', async (t) => {
  let stops = 0,
    disconnections = 0;
  const node = () => ({
    connect() {},
    disconnect() {
      disconnections++;
    },
  });
  const processor = node();
  const mute = { ...node(), gain: { value: 1 } };
  const input = tone(57, 48000, 1);
  const stream = {
    getTracks: () => [
      {
        stop() {
          stops++;
        },
      },
    ],
  };
  const ctx = {
    sampleRate: 48000,
    currentTime: 3,
    createGain: () => mute,
    createScriptProcessor: () => processor,
    createMediaStreamSource: node,
  };
  replaceGlobal(t, 'navigator', { mediaDevices: { getUserMedia: async () => stream } });
  const frames = [];
  const mic = await openMic(ctx, (f) => frames.push(f));
  for (let i = 0; i < 40960; i += 1024) {
    ctx.currentTime = 3 + (i + 1024) / 48000;
    const buffer = input.slice(i, i + 1024);
    processor.onaudioprocess({ inputBuffer: { getChannelData: () => buffer } });
    buffer.fill(0);
  }
  const recording = mic.stop();
  assert.equal(mic.stop(), recording);
  assert.deepEqual(recording.samples, input.slice(0, 40960));
  assert.equal(recording.sampleRate, 48000);
  assert.equal(recording.startedAt, 3);
  assert.equal(frames.length, 33);
  assert.equal(frames[0].time, 3.025);
  assert.ok(frames.every((f) => Math.abs(f.midi - 57) < 0.01 && f.rms > 0.1));
  assert.equal(mute.gain.value, 0);
  assert.equal(stops, 1);
  assert.equal(disconnections, 3);
  assert.equal(processor.onaudioprocess, null);
});
