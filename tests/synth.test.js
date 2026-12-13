import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange } from '../public/synth.js';
import { renderTrack, voiceWav } from '../public/export.js';
import { buildSong, makeDraft } from '../public/songs.js';

test('a dry WAV preserves mono samples and microphone rate with a valid PCM header', async () => {
  const samples = Float32Array.of(-1, -0.5, 0, 0.5, 1);
  const wav = voiceWav({ sampleRate: 48000, samples });
  assert.equal(wav.type, 'audio/wav');
  const bytes = Buffer.from(await wav.arrayBuffer());
  assert.equal(bytes.length, 44 + 2 * samples.length);
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
  assert.equal(bytes.toString('ascii', 8, 16), 'WAVEfmt ');
  assert.equal(bytes.readUInt16LE(20), 1);
  assert.equal(bytes.readUInt16LE(22), 1);
  assert.equal(bytes.readUInt32LE(24), 48000);
  assert.equal(bytes.readUInt32LE(28), 96000);
  assert.equal(bytes.readUInt16LE(34), 16);
  assert.equal(bytes.toString('ascii', 36, 40), 'data');
  assert.equal(bytes.readUInt32LE(40), 10);
  assert.deepEqual(
    Array.from(samples, (_, i) => bytes.readInt16LE(44 + 2 * i)),
    [-32768, -16384, 0, 16384, 32767]
  );
});

test('an empty or reversed excerpt fails before allocating a render buffer', async () => {
  const song = { beats: 16, bpm: 100 };
  await assert.rejects(renderTrack(song, { from: 16 }), RangeError);
  await assert.rejects(renderTrack(song, { from: 8, to: 6 }), RangeError);
});

// Observe the musical clock and ownership of the mixer separately from the
// browser's Web Audio implementation. Nothing here needs a hardware device.
function clockFixture() {
  const scheduled = [];
  const param = () => ({
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });
  const node = () => ({
    gain: param(),
    delayTime: param(),
    frequency: param(),
    playbackRate: param(),
    connect(target) {
      this.target = target;
    },
    disconnect() {
      delete this.target;
    },
  });
  const source = () => ({
    ...node(),
    setPeriodicWave() {},
    start(time, offset) {
      this.time = time;
      this.offset = offset;
      scheduled.push(this);
    },
    stop(time) {
      this.end = time;
    },
  });
  return {
    scheduled,
    destination: node(),
    currentTime: 0,
    createGain: node,
    createDelay: node,
    createPeriodicWave() {},
    createOscillator: source,
    createBufferSource: source,
    createBuffer(channels, frames, rate) {
      return { duration: frames / rate, getChannelData: () => new Float32Array(frames) };
    },
  };
}

test('seeking into a guide note plays the correct pitch and clips both endpoints', () => {
  const ctx = clockFixture(),
    external = ctx.createGain();
  external.connect(ctx.destination);
  const song = {
    bpm: 120,
    beats: 4,
    notes: [
      { beat: 0, duration: 1, midi: 57 },
      { beat: 1, duration: 1, midi: 69 },
      { beat: 2, duration: 2, midi: 81 },
    ],
  };
  const stop = arrange(ctx, ctx.destination, song, {
    from: 0.5,
    to: 2.5,
    when: 7,
    guide: external,
    backing: 0,
  });
  assert.deepEqual(
    ctx.scheduled.map((s) => [s.time, s.end, s.frequency.value]),
    [
      [7, 7.25, 220],
      [7.25, 7.75, 440],
      [7.75, 8, 880],
    ]
  );
  stop();
  stop();
  assert.equal(external.target, ctx.destination);
  assert.ok(ctx.scheduled.every((s) => s.end === undefined));
});

test('instrument-only excerpts schedule finite samples and stay within the chosen beats', () => {
  for (const style of ['soul', 'indie', 'acoustic', 'lofi']) {
    const song = buildSong(makeDraft(style), { style, bpm: 120 });
    const ctx = clockFixture();
    const stop = arrange(ctx, ctx.destination, song, { from: 37.25, to: 39.25, when: 1, guide: 0 });
    assert.ok(ctx.scheduled.length >= 4);
    assert.ok(ctx.scheduled.some((s) => s.offset > 0));
    for (const s of ctx.scheduled) {
      assert.ok(s.buffer && s.offset >= 0 && s.offset < s.buffer.duration);
      assert.ok(s.time >= 1 && s.time < s.end && s.end <= 2);
      assert.ok(s.playbackRate.value > 0);
    }
    stop();
  }
});
