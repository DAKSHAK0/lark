// The microphone is only ever analyzed and recorded locally. Nothing here
// copies the input into an audio output (which would create feedback).
const HOP_HZ = 40;
const WINDOW_SECONDS = 0.05;
const MIN_RMS = 0.003;

function level(samples) {
  let sum = 0,
    sumSquares = 0;
  for (const x of samples) {
    sum += x;
    sumSquares += x * x;
  }
  const n = samples.length;
  return Math.sqrt(Math.max(0, sumSquares / n - (sum / n) ** 2));
}

// YIN's cumulative mean normalized difference. Average adjacent samples
// before downsampling to keep this inexpensive at studio sample rates.
export function detectPitch(samples, sampleRate) {
  if (!(sampleRate > 0) || !(level(samples) >= MIN_RMS)) return null;
  const stride = Math.max(1, Math.floor(sampleRate / 11000));
  const rate = sampleRate / stride;
  const n = Math.floor(Math.min(samples.length, WINDOW_SECONDS * sampleRate) / stride);
  const minLag = Math.max(2, Math.floor(rate / 1300));
  const maxLag = Math.min(Math.ceil(rate / 55), Math.floor(n / 2) - 1);
  if (maxLag <= minLag) return null;
  const data = new Float32Array(n);
  let index = samples.length - n * stride;
  for (let i = 0; i < n; i++) {
    let total = 0;
    for (let j = 0; j < stride; j++) total += samples[index++];
    data[i] = total / stride;
  }
  const diff = new Float32Array(maxLag + 2);
  const norm = new Float32Array(maxLag + 2);
  let running = 0;
  const span = n - maxLag - 1;
  for (let lag = 1; lag <= maxLag + 1; lag++) {
    let d = 0;
    for (let i = 0; i < span; i++) {
      const dx = data[i] - data[i + lag];
      d += dx * dx;
    }
    running += d;
    diff[lag] = d;
    norm[lag] = running ? (lag * d) / running : 1;
  }
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (norm[lag] >= norm[lag - 1] || norm[lag] > norm[lag + 1]) continue;
    if (!best || norm[lag] < norm[best]) best = lag;
    if (norm[best] < 0.15) break;
  }
  if (!best || norm[best] > 0.26) return null;
  // A strong second harmonic can produce a false dip at half the period.
  // Estimate the dip *between* samples first; a high pure tone may otherwise
  // look like a closer match at exactly double its period on the sample grid.
  const residual = (t) => {
    const a = norm[t - 1],
      b = norm[t],
      c = norm[t + 1];
    if (b > a || b > c || a + c <= 2 * b) return 1;
    return b - (a - c) ** 2 / (8 * (a + c - 2 * b));
  };
  const error = residual(best);
  if (error > 0.025) {
    const candidate = 2 * best;
    for (let t = candidate - 1; t <= Math.min(maxLag, candidate + 1); t++) {
      if (residual(t) < 0.2 * error) best = t;
    }
  }
  const left = diff[best - 1],
    right = diff[best + 1];
  const curve = left + right - 2 * diff[best];
  const shift = curve > 0 ? (left - right) / (2 * curve) : 0;
  const hz = rate / (best + Math.max(-0.5, Math.min(0.5, shift)));
  return hz >= 54 && hz <= 1310 ? 69 + 12 * Math.log2(hz / 440) : null;
}

// This same ES module runs in the worklet scope. Send short mono blocks
// tagged with the render clock so main-thread scheduling can't move a note.
if (typeof AudioWorkletProcessor !== 'undefined') {
  registerProcessor(
    'lark-capture',
    class extends AudioWorkletProcessor {
      constructor() {
        super();
        this.active = true;
        this.port.onmessage = () => {
          this.active = false;
        };
      }
      process(inputs) {
        const input = inputs[0]?.[0];
        if (!this.active) return false;
        if (input?.length) this.port.postMessage({ samples: input, frame: currentFrame });
        return true;
      }
    }
  );
}

const worklets = new WeakMap();

export async function openMic(ctx, onPitch = () => {}) {
  if (!globalThis.navigator?.mediaDevices?.getUserMedia) {
    throw new Error('Microphone access requires HTTPS or localhost in a supported browser.');
  }
  if (ctx.state === 'suspended') await ctx.resume();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: false, autoGainControl: false, noiseSuppression: false },
  });
  const sampleRate = ctx.sampleRate;
  const window = new Float32Array(Math.round(WINDOW_SECONDS * sampleRate));
  const hop = Math.round(sampleRate / HOP_HZ);
  const blocks = [];
  let source, processor, mute, result, startedAt, firstFrame;
  let count = 0,
    filled = 0;

  function accept(samples, frame, useRenderClock = false) {
    if (result || !samples?.length || !Number.isSafeInteger(frame) || frame < 0) return;
    if (firstFrame == null) {
      firstFrame = frame;
      startedAt = frame / sampleRate;
    }
    if (useRenderClock) {
      const delta = frame - firstFrame - count;
      if (delta > 0) {
        // Reserve silence in the recording without allocating it during capture.
        blocks.push(delta);
        onPitch({ time: (firstFrame + count + delta / 2) / sampleRate, midi: null, rms: 0 });
        count += delta;
        // The next pitch window must contain only real, contiguous samples.
        filled = 0;
      } else if (delta < 0) {
        samples = samples.subarray(-delta);
        if (!samples.length) return;
      }
    }
    blocks.push(samples);
    count += samples.length;
    let offset = 0;
    while (offset < samples.length) {
      const take = Math.min(samples.length - offset, window.length - filled);
      window.set(samples.subarray(offset, offset + take), filled);
      filled += take;
      offset += take;
      if (filled === window.length) {
        // The estimate belongs at the center of the analysis window.
        const time = startedAt + (count - samples.length + offset - window.length / 2) / sampleRate;
        onPitch({ time, midi: detectPitch(window, sampleRate), rms: level(window) });
        window.copyWithin(0, hop);
        filled -= hop;
      }
    }
  }

  function close() {
    for (const track of stream.getTracks()) track.stop();
    source?.disconnect();
    if (processor?.port) {
      processor.port.postMessage('stop');
      processor.port.close();
    } else if (processor) processor.onaudioprocess = null;
    processor?.disconnect();
    mute?.disconnect();
  }

  try {
    source = ctx.createMediaStreamSource(stream);
    mute = ctx.createGain();
    mute.gain.value = 0;
    if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      try {
        if (!worklets.has(ctx)) worklets.set(ctx, ctx.audioWorklet.addModule(import.meta.url));
        await worklets.get(ctx);
        processor = new AudioWorkletNode(ctx, 'lark-capture', {
          channelCount: 1,
          channelCountMode: 'explicit',
          outputChannelCount: [1],
        });
        processor.port.onmessage = ({ data }) => accept(data.samples, data.frame, true);
      } catch (error) {
        if (!ctx.createScriptProcessor) throw error;
      }
    }
    if (!processor) {
      // Older browsers only expose main-thread capture. Anchor the first
      // block to the context clock and count samples from there.
      processor = ctx.createScriptProcessor(1024, 1, 1);
      processor.onaudioprocess = ({ inputBuffer }) => {
        const block = inputBuffer.getChannelData(0).slice();
        accept(block, Math.round(ctx.currentTime * sampleRate) - block.length);
      };
    }
    source.connect(processor);
    processor.connect(mute);
    mute.connect(ctx.destination);
  } catch (error) {
    close();
    throw error;
  }

  return {
    stop() {
      if (result) return result;
      close();
      const samples = new Float32Array(count);
      let offset = 0;
      for (const block of blocks) {
        if (typeof block === 'number') offset += block;
        else {
          samples.set(block, offset);
          offset += block.length;
        }
      }
      blocks.length = 0;
      result = { samples, sampleRate, startedAt: startedAt ?? ctx.currentTime };
      return result;
    },
  };
}

// Signed median for the direction of the coaching tip. Score every voiced
// frame separately so going equally flat and sharp can't average to perfect.
function gradeNote(note, frames, seconds) {
  const duration = note.duration * seconds;
  const start = note.beat * seconds + Math.min(0.075, duration * 0.12);
  const end = (note.beat + note.duration) * seconds - Math.min(0.05, duration * 0.08);
  const errors = [];
  let voiced = 0,
    points = 0;
  for (const { time, midi, left, right } of frames) {
    if (time < start || time > end || !Number.isFinite(midi)) continue;
    const weight = Math.min(end, right) - Math.max(start, left);
    if (weight <= 0) continue;
    const cents = (midi - note.midi) * 100;
    errors.push({ cents, weight });
    voiced += weight;
    points += weight * Math.max(0, 100 - 0.8 * Math.max(0, Math.abs(cents) - 20));
  }
  if (!voiced) return { cents: null, score: null, coverage: 0 };
  const coverage = Math.min(1, voiced / (end - start));
  const score = Math.round((points / voiced) * Math.min(1, coverage / 0.9));
  errors.sort((a, b) => a.cents - b.cents);
  let remaining = voiced / 2;
  const median = errors.find((e) => (remaining -= e.weight) <= 0);
  return { cents: Math.round(median.cents) || 0, score, coverage };
}

function feedback(notes, details, score, coverage) {
  if (score == null) return 'I heard too little of the melody. Move closer to the mic and try again.';
  const words = (i) => (notes[i].word ? '“' + notes[i].word + '”' : 'note ' + (i + 1));
  const lowest = (key) =>
    details.reduce((i, d, j) => ((d[key] ?? 0) < (details[i][key] ?? 0) ? j : i), 0);
  if (coverage < 0.7)
    return 'I lost your voice on ' + words(lowest('coverage')) + '. Hold that note through the beat.';
  const i = lowest('score');
  const { cents, coverage: heard } = details[i];
  if (heard < 0.65) return 'Give ' + words(i) + ' a little more time. Keep singing until the next note.';
  if (score >= 92 && details[i].score >= 80)
    return 'You stayed close to the melody. Keep that steady pitch as you sing the words.';
  if (Math.abs(Math.abs(cents) - 1200) < 90) {
    return (
      'You sang ' +
      words(i) +
      ' an octave ' +
      (cents > 0 ? 'above' : 'below') +
      ' the guide. Try a more comfortable key.'
    );
  }
  if (Math.abs(cents) > 25) {
    return (
      'Try ' +
      words(i) +
      ' a little ' +
      (cents > 0 ? 'lower' : 'higher') +
      '. Hum the guide note first, then sing it.'
    );
  }
  return 'Keep ' + words(i) + ' steady. Hold the vowel on one pitch before adding the consonants.';
}

export function assess(notes, frames, bpm) {
  const seconds = 60 / bpm;
  // Limit each observation's support. Missing frames should count as gaps,
  // even when no explicit silence frames were delivered by the browser.
  const sorted = frames.filter((f) => Number.isFinite(f.time)).sort((a, b) => a.time - b.time);
  const observations = sorted.map(({ time, midi }, i) => ({
    time,
    midi,
    left: time - Math.min(0.04, i ? (time - sorted[i - 1].time) / 2 : 0.5 / HOP_HZ),
    right: time + Math.min(0.04, i + 1 < sorted.length ? (sorted[i + 1].time - time) / 2 : 0.5 / HOP_HZ),
  }));
  const details = notes.map((note) => gradeNote(note, observations, seconds));
  let total = 0,
    points = 0,
    heard = 0;
  notes.forEach(({ duration }, i) => {
    total += duration;
    heard += details[i].coverage * duration;
    points += (details[i].score ?? 0) * duration;
  });
  const coverage = total ? heard / total : 0;
  const score =
    coverage < 0.1 || heard * seconds < Math.min(0.09, total * seconds * 0.4)
      ? null
      : Math.round(points / total);
  return { score, coverage, details, tip: feedback(notes, details, score, coverage) };
}
