import { arrange } from './synth.js';

// Little-endian 16-bit PCM, with one common scale for the left and right
// channels. A loud mix can exceed 1 in a floating-point OfflineAudioContext.
function larkPcmWave(channels, rate, protectMix = false) {
  const frames = channels[0].length;
  const block = channels.length * 2;
  const size = frames * block;
  const data = new ArrayBuffer(44 + size);
  const view = new DataView(data);
  function tag(offset, str) {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  }
  tag(0, 'RIFF');
  view.setUint32(4, 36 + size, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * block, true);
  view.setUint16(32, block, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, size, true);

  let scale = 1;
  if (protectMix) {
    let peak = 0;
    for (const ch of channels) {
      for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(ch[i]));
    }
    if (peak > 0.98) scale = 0.98 / peak;
  }
  let pos = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels.length; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i] * scale));
      view.setInt16(pos, Math.round(s * (s < 0 ? 32768 : 32767)), true);
      pos += 2;
    }
  }
  return new Blob([data], { type: 'audio/wav' });
}

// Leave a solo take untouched, including the microphone's original sample rate.
export function voiceWav(voice) {
  return larkPcmWave([voice.samples], voice.sampleRate);
}

// Match the level of active vocal phrases to the instruments. Skip pauses and
// cap the gain on quiet inputs so a near-silent mic doesn't become loud hiss.
function larkVocalGain(samples, rate) {
  const step = Math.round(rate * 0.04);
  let energy = 0,
    active = 0;
  for (let i = 0; i < samples.length; i += step) {
    const end = Math.min(i + step, samples.length);
    let sum = 0;
    for (let j = i; j < end; j++) sum += samples[j] * samples[j];
    if (sum > (end - i) * 0.005 ** 2) {
      energy += sum;
      active += end - i;
    }
  }
  return active ? Math.min(5, 0.08 / Math.sqrt(energy / active)) : 1;
}

export async function renderTrack(
  song,
  { from = 0, to = song.beats, guide = 0, backing = 0.8, voice = null, vocal = 1 } = {}
) {
  const duration = ((to - from) * 60) / song.bpm;
  if (!(duration > 0) || !Number.isFinite(duration))
    throw new RangeError('Select a song or phrase to export.');
  const rate = voice?.sampleRate === 48000 ? 48000 : 44100;
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Offline) throw new Error('This browser does not support offline audio export.');
  const ctx = new Offline(2, Math.max(1, Math.round(duration * rate)), rate);
  const stop = arrange(ctx, ctx.destination, song, { when: 0, from, to, guide, backing });
  try {
    if (voice?.samples?.length && vocal > 0) {
      const hz = voice.sampleRate;
      if (!(hz >= 3000 && hz <= 384000)) throw new RangeError('Invalid recording sample rate.');
      // The host has already trimmed the count-in. Play at the source sample
      // rate so an excerpt starts on beat "from" with no stretching or retuning.
      const samples = voice.samples.subarray(0, Math.ceil(hz * duration));
      const buf = ctx.createBuffer(1, samples.length, hz);
      buf.getChannelData(0).set(samples);
      const source = ctx.createBufferSource();
      source.buffer = buf;
      const gain = ctx.createGain();
      const level = vocal * larkVocalGain(samples, hz);
      const end = Math.min(duration, buf.duration),
        edge = Math.min(0.004, end / 3);
      gain.gain.setValueAtTime(0, 0);
      gain.gain.linearRampToValueAtTime(level, edge);
      gain.gain.setValueAtTime(level, end - edge);
      gain.gain.linearRampToValueAtTime(0, end);
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(0);
    }
    const rendered = await ctx.startRendering();
    return larkPcmWave([rendered.getChannelData(0), rendered.getChannelData(1)], rate, true);
  } finally {
    stop();
  }
}
