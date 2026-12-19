import { arrange } from './synth.js';
import { openMic, assess } from './voice.js';

// Both the scheduler and the microphone worklet use the Web Audio clock.
// No recorded sound is played back while a microphone is open.
let ctx,
  session,
  timer,
  starting = false,
  serial = 0;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
export async function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  if (ctx.state !== 'running') await ctx.resume();
  return ctx;
}
export const isBusy = () => starting || !!session;
export const recording = () => !!session?.mic;
export const levels = (guide, backing) => {
  if (!session) return;
  if (guide > 0) session.guideWasOn = true;
  session.guide.gain.setTargetAtTime(guide, ctx.currentTime, 0.012);
  session.backing.gain.setTargetAtTime(backing, ctx.currentTime, 0.012);
};

function tick(when, n) {
  const bell = ctx.createOscillator(),
    g = ctx.createGain();
  bell.frequency.value = n === 0 ? 950 : 690;
  g.gain.setValueAtTime(0.1, when);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.075);
  bell.connect(g);
  g.connect(ctx.destination);
  bell.start(when);
  bell.stop(when + 0.08);
  return () => {
    g.disconnect();
    bell.stop();
  };
}

export function halt(keep = true) {
  serial++;
  starting = false;
  clearInterval(timer);
  const s = session;
  if (!s) return;
  session = null;
  const end = clamp(s.from + (ctx.currentTime - s.when) / s.step, s.from, s.to);
  s.stop?.();
  s.ticks.forEach((fn) => fn());
  s.backing.disconnect();
  s.guide.disconnect();
  const pcm = s.mic?.stop();
  if (!pcm || !keep) return;
  const index = Math.round((s.when + s.latency - pcm.startedAt) * pcm.sampleRate);
  const samples = pcm.samples.slice(
    Math.max(0, index),
    Math.max(0, index + Math.round((end - s.from) * s.step * pcm.sampleRate))
  );
  if (samples.length < pcm.sampleRate * 0.33) return;
  const evaluated = s.song.notes
    .filter((n) => n.beat >= s.from && n.beat < end - 0.16)
    .map((n) => ({ ...n, duration: Math.min(n.duration, end - n.beat) }));
  if (!evaluated.length) return;
  const report = assess(evaluated, s.frames, s.song.bpm);
  return {
    song: s.song,
    from: s.from,
    to: end,
    report,
    guideWasOn: s.guideWasOn,
    evaluated,
    frames: s.frames,
    voice: { samples, sampleRate: pcm.sampleRate },
  };
}
export async function startSession({
  song,
  from,
  to,
  repeat,
  record,
  guide,
  backing,
  offset,
  update,
  finish,
}) {
  halt(false);
  starting = true;
  const token = serial;
  const s = { song, from, to, frames: [], ticks: [], step: 60 / song.bpm };
  try {
    const context = await audio();
    if (token !== serial) return;
    s.latency = offset / 1000;
    if (record) {
      s.mic = await openMic(context, (f) => {
        if (session !== s || !Number.isFinite(s.when)) return;
        const time = f.time - s.when - s.latency;
        if (time >= 0 && time <= (to - from) * s.step)
          s.frames.push({ time: time + from * s.step, beat: from + time / s.step, midi: f.midi });
      });
      if (token !== serial) {
        s.mic.stop();
        return;
      }
    }
    s.guideWasOn = guide > 0;
    s.guide = ctx.createGain();
    s.guide.gain.value = guide;
    s.guide.connect(ctx.destination);
    s.backing = ctx.createGain();
    s.backing.gain.value = backing;
    s.backing.connect(ctx.destination);
    session = s;
    starting = false;
    const begin = ctx.currentTime + 0.15;
    s.when = begin + (record ? 4 * s.step : 0);
    if (record) for (let i = 0; i < 4; i++) s.ticks.push(tick(begin + i * s.step, i));
    const schedule = () =>
      arrange(ctx, ctx.destination, song, {
        when: s.when,
        from,
        to,
        guide: s.guide,
        backing: s.backing,
      });
    s.stop = schedule();
    let queued;
    const period = (to - from) * s.step;
    const run = () => {
      const elapsed = ctx.currentTime - s.when;
      if (repeat && !record && !queued && period - elapsed < 0.35) {
        queued = arrange(ctx, ctx.destination, song, {
          when: s.when + period,
          from,
          to,
          guide: s.guide,
          backing: s.backing,
        });
        const stop = s.stop;
        const cancel = queued;
        s.stop = () => {
          stop();
          cancel();
        };
      }
      if (elapsed >= period + (record ? s.latency + 0.065 : 0)) {
        if (repeat && !record) {
          s.when += period;
          s.stop = queued;
          queued = null;
          if (ctx.currentTime > s.when + period) {
            s.stop();
            s.when = ctx.currentTime + 0.12;
            s.stop = schedule();
          }
        } else {
          finish(halt());
          return;
        }
      }
      const pos = clamp(from + (ctx.currentTime - s.when) / s.step, from, to - 0.0001);
      update(pos, s.frames, record ? clamp(Math.ceil((s.when - ctx.currentTime) / s.step), 0, 4) : 0);
    };
    run();
    timer = setInterval(run, 28);
  } catch (error) {
    if (token !== serial) return;
    if (session !== s) s.mic?.stop();
    halt(false);
    throw error;
  }
}

// Use several consecutive stable readings, rather than a squeak or a subharmonic.
export function stableNote(values) {
  const tail = values
    .slice(-32)
    .filter((m) => m >= 36 && m <= 84)
    .sort((a, b) => a - b);
  const n = tail.length;
  if (n < 18 || tail[Math.floor(n * 0.8)] - tail[Math.floor(n * 0.2)] > 1.35) return null;
  return Math.round(tail[Math.floor(n / 2)]);
}
