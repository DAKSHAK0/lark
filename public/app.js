import { projectFile, readProject } from './project.js';
import { buildSong, makeDraft, noteName } from './songs.js';
import { drawTimeline, drawPitch, ribbon } from './visuals.js';
import { landscape } from './art.js';
import { loadBook, saveBook, storeTake, getTake, deleteTake } from './storage.js';
import { audio, halt, levels, isBusy, startSession, stableNote } from './player.js';
import { openMic } from './voice.js';
import { renderTrack, voiceWav } from './export.js';
import { icon } from './icons.js';

const $ = (id) => document.getElementById(id);
const el = (selector) => Array.from(document.querySelectorAll(selector));
const styles = { indie: 'Indie pop', acoustic: 'Acoustic', soul: 'Neo soul', lofi: 'Lo-fi' };
const difficulties = { easy: 'Easy', normal: 'Moderate', stretch: 'Stretch' };
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x]
  );
const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const stamp = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const rangeText = (r) => noteName(r.low) + ' – ' + noteName(r.high);
const guideWarning = (take) =>
  take.guideWasOn && Number.isFinite(take.report.score)
    ? '<p class="muted">Guide playback may affect this score. For a comparison, record the same line with the guide off.</p>'
    : '';
const scoreStr = (n) => (n === null ? 'Unscored' : n + '%');
const base = {
  id: 'afterglow',
  style: 'indie',
  seed: 0,
  bpm: 88,
  difficulty: 'normal',
  draft: makeDraft('indie', 0),
};
const book = loadBook() || {
  songs: [base],
  id: base.id,
  takes: [],
  range: null,
  guide: 0.68,
  backing: 0.8,
  offset: 60,
};
let item = book.songs.find((i) => i.id === book.id) || book.songs[0];
let song,
  beat = 0,
  page = 'practice',
  guide = true,
  loop = false,
  speed = 1,
  shownLine = -1,
  showFav = false;
guide = book.guide > 0;
let frames = [],
  latest = null,
  tracking = false,
  requesting = false,
  api = { enabled: false, source: false };
let cleanup = () => {},
  toastTimeout;
const range = () => book.range || { low: 57, high: 69 };
const line = () => Math.min(7, Math.floor(beat / 8));
const guideLevel = () => (guide ? book.guide : 0);
const current = () => ({ ...song, bpm: song.bpm * speed });
const label = (id, name) => {
  $(id).title = name;
  $(id).setAttribute('aria-label', name);
};
const on = (id, fn) => {
  $(id).onclick = fn;
};
const field = (name, control) => `<label class="field">${name}${control}</label>`;
const options = (values, selected) =>
  Object.entries(values)
    .map(
      ([k, v]) =>
        `<option value="${k}" ${String(selected) === k ? 'selected' : ''}>${escape(v)}</option>`
    )
    .join('');
const choose = (name, id, values, value) =>
  field(name, `<select id="${id}">${options(values, value)}</select>`);
const button = (name, id, symbol, cls = 'soft') =>
  `<button class="${cls}" id="${id}">${symbol ? icon(symbol) : ''}${name}</button>`;
const save = () => {
  if (!saveBook({ ...book, takes: book.takes.filter((t) => !t.temporary) }))
    notify('Storage is unavailable. Changes will only last for this visit.');
};
function notify(msg) {
  $('toast').textContent = msg;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => ($('toast').textContent = ''), 4200);
}
const micError = (e) =>
  ({
    NotAllowedError:
      'Microphone access was blocked. Allow the mic in your browser’s site settings or use the app on localhost.',
    NotFoundError: 'No microphone detected. Connect a mic and try again.',
    NotReadableError: 'The microphone is unavailable. Close other recording apps and try again.',
  })[e.name] || e.message;

function modal(title, content, dispose) {
  cleanup();
  cleanup = dispose || (() => {});
  $('modal-body').innerHTML =
    `<div class="panel-head"><h2 id="dialog-heading">${escape(title)}</h2><button class="sq close" id="close" aria-label="Close">${icon('close', 22)}</button></div>${content}<div class="error" id="error" role="alert"></div>`;
  if (!$('modal').open) $('modal').showModal();
  $('modal').scrollTop = 0;
  on('close', close);
}
function close() {
  cleanup();
  cleanup = () => {};
  $('modal').close();
}
$('modal').oncancel = (e) => {
  e.preventDefault();
  close();
};
$('modal').onclick = (e) => {
  if (e.target === $('modal')) close();
};
function message(msg) {
  if ($('error')) $('error').textContent = msg;
}
const block = () => {
  if (tracking || requesting) {
    notify('Stop recording first.');
    return true;
  }
  return false;
};
const stopPreview = () => {
  if (!tracking && !requesting && isBusy()) {
    halt();
    transport();
  }
};

function updateSong(reset = true) {
  if (reset) {
    beat = 0;
    frames = [];
    latest = null;
    loop = false;
    speed = 1;
  }
  song = buildSong(item.draft, { ...item, ...range() });
  shownLine = -1;
  $('style').innerHTML = icon('studio') + styles[item.style];
  $('title').textContent = song.title;
  $('title').title = song.title;
  $('title').classList.toggle('long', song.title.length > 16);
  $('key').textContent = song.key;
  $('level').textContent = difficulties[item.difficulty];
  $('voice').querySelector('span').textContent = book.range ? rangeText(book.range) : 'My voice';
  $('like').setAttribute('aria-pressed', !!item.fav);
  label('like', item.fav ? 'Remove from favorites' : 'Add to favorites');
  $('guide').setAttribute('aria-checked', guide);
  $('loop').setAttribute('aria-pressed', loop);
  if (page === 'practice') {
    landscape($('art'), song.style, item.seed);
    transport();
    paint();
    coach();
    recent();
  }
}

function paint() {
  const k = line(),
    s = current();
  $('elapsed').textContent = clock((beat * 60) / s.bpm);
  $('seek').value = beat;
  if (k !== shownLine) {
    shownLine = k;
    if (book.range && !latest && !tracking && !requesting && $('hear')) coach();
    const words = item.draft.lines[k].words;
    const notes = song.notes.slice(k * 6, k * 6 + 6);
    $('note-buttons').replaceChildren(
      ...notes.map((n) => {
        const control = document.createElement('button');
        control.title = 'Hear “' + n.word + '” · ' + noteName(n.midi);
        control.setAttribute('aria-label', control.title);
        control.style.left = (n.beat - k * 8) * 12.5 + '%';
        control.style.width = n.duration * 12.5 + '%';
        control.onclick = () => previewNote(n);
        return control;
      })
    );
    $('line').innerHTML = words.map((w) => '<span>' + escape(w) + '</span>').join(' ');
    $('next-line').textContent = item.draft.lines[k + 1]?.words.join(' ') || 'End of song';
    $('graph').setAttribute(
      'aria-label',
      'Pitch targets for line ' +
        (k + 1) +
        '. ' +
        song.notes
          .slice(k * 6, k * 6 + 6)
          .map((n) => n.word + ' ' + noteName(n.midi))
          .join(', ')
    );
  }
  [...$('line').children].forEach((e, i) => {
    const n = song.notes[k * 6 + i];
    const cls = beat > n.beat + n.duration ? 'sung' : beat >= n.beat && beat > 0 ? 'singing' : '';
    if (e.className !== cls) e.className = cls;
  });
  $('prev').disabled = k === 0 || tracking;
  $('next').disabled = k === 7 || tracking;
  drawTimeline($('waveform'), song, beat);
  drawPitch($('graph'), song, k, beat, frames);
}
// Listen to one difficult word without changing the recording or training range.
async function previewNote(n) {
  if (block()) return;
  stopPreview();
  const startBeat = line() * 8;
  const from = n.beat,
    to = n.beat + n.duration;
  try {
    const playing = startSession({
      song: current(),
      from,
      to,
      record: false,
      repeat: false,
      guide: book.guide || 0.68,
      backing: 0,
      offset: 0,
      update: (pos) => {
        beat = pos;
        paint();
      },
      finish: () => {
        beat = startBeat;
        transport();
        paint();
      },
    });
    transport();
    await playing;
  } catch (e) {
    transport();
    notify(e.message);
  }
}
function transport() {
  $('note-buttons').inert = tracking || requesting;
  $('tempo').textContent = song.bpm + ' BPM';
  $('speed').textContent = speed + '×';
  $('duration').textContent = clock(Math.round((song.beats * 60) / current().bpm));
  $('play').innerHTML = icon(isBusy() ? 'pause' : 'play');
  label('play', isBusy() ? 'Pause' : 'Play');
  $('record').innerHTML =
    '<span class="record-dot"></span>' + (tracking || requesting ? 'Stop' : 'Record');
  $('record').classList.toggle('on', tracking || requesting);
  if (!tracking) $('record').removeAttribute('data-count');
  for (const id of [
    'play',
    'loop',
    'speed',
    'seek',
    'lyrics',
    'all',
    'new',
    'more',
    'voice',
    'settings',
    'mixer',
  ])
    $(id).disabled = tracking || requesting;
  $('loop').setAttribute('aria-pressed', loop);
}
function coach() {
  const wrap = $('advice');
  $('coach-label').textContent = '';
  if (tracking || requesting) {
    $('coach-label').textContent = requesting ? 'Starting' : 'Recording';
    wrap.innerHTML = `<canvas id="ribbon"></canvas><div id="live-note" class="big-note">…</div><p id="live-help">Allow microphone access to sing along.</p>`;
  } else if (latest) {
    const t = latest;
    $('coach-label').textContent = 'Last take';
    wrap.innerHTML = `<div class="big-note">${scoreStr(t.report.score)}</div><small>Pitch score · ${Math.round(100 * t.report.coverage)}% voiced</small><p>${escape(t.report.tip)}</p>${guideWarning(t)}${button('Practice line ' + (t.weak + 1), 'retry', 'repeat')}`;
    on('retry', () => {
      stopPreview();
      loop = true;
      beat = t.weak * 8;
      transport();
      paint();
      play(false);
    });
  } else {
    const n = song.notes[line() * 6];
    wrap.innerHTML = `<canvas id="ribbon" aria-hidden="true"></canvas><h4>${book.range ? 'Ready in your range' : 'Find your range'}</h4>
      <p>${book.range ? 'Listen for ' + noteName(n.midi) + ' on “' + escape(n.word) + '”. Tap a pitch bar to hear its note, then sing the line.' : 'Sing a few notes to adapt the melody to your comfortable vocal range.'}</p>
      ${book.range ? button('Hear this line', 'hear', 'play') : button('Check my range', 'test', 'mic')}`;
    if (book.range)
      on('hear', () => {
        stopPreview();
        loop = true;
        beat = line() * 8;
        transport();
        paint();
        play(false);
      });
    else
      on('test', () => {
        stopPreview();
        voiceDialog();
      });
  }
  if ($('ribbon')) ribbon($('ribbon'));
}

async function play(record = false) {
  if (isBusy() || tracking || requesting) {
    finish(halt());
    return;
  }
  const from = loop || record ? line() * 8 : beat >= 63.98 ? 0 : beat;
  const to = loop ? from + 8 : song.beats;
  if (record) {
    requesting = true;
    frames = [];
    beat = from;
    coach();
    paint();
  }
  let banner = '';
  const update = (pos, observations, count) => {
    beat = pos;
    if (record) {
      if (requesting) {
        requesting = false;
        tracking = true;
        transport();
        coach();
      }
      frames = observations;
      const m = frames.at(-1)?.midi;
      const now = count ? String(count) : m != null ? noteName(m) : '–';
      const prompt = count
        ? 'Count in · Sing after four clicks'
        : m == null
          ? 'Sing along with the guide melody.'
          : 'Your pitch · ' + (loop ? 'Line ' + (line() + 1) : 'Live take');
      if (now + prompt !== banner) {
        if (count) $('record').dataset.count = count;
        else $('record').removeAttribute('data-count');
        $('live-note').textContent = now;
        $('live-help').textContent = prompt;
        banner = now + prompt;
      }
      ribbon($('ribbon'), beat * 0.85);
    }
    paint();
  };
  try {
    const start = startSession({
      song: current(),
      from,
      to,
      repeat: loop && !record,
      record,
      guide: guideLevel(),
      backing: book.backing,
      offset: book.offset,
      update,
      finish: (take) => {
        beat = record ? from : 0;
        finish(take);
      },
    });
    transport();
    await start;
    transport();
  } catch (error) {
    tracking = requesting = false;
    transport();
    coach();
    paint();
    notify(record ? micError(error) : 'Audio could not start. ' + error.message);
  }
}
function finish(take) {
  const wasRecording = tracking || requesting;
  tracking = requesting = false;
  if (take) {
    const bad = take.report.details.reduce(
      (worst, d, i, ds) => ((d.score ?? -1) < (ds[worst].score ?? -1) ? i : worst),
      0
    );
    const weak = Math.floor(take.evaluated[bad].beat / 8);
    const t = {
      id: stamp(),
      date: Date.now(),
      songId: item.id,
      title: item.draft.title,
      score: take.report.score,
      seconds: ((take.to - take.from) * 60) / take.song.bpm,
      start: take.from / 8 + 1,
      end: Math.ceil(take.to / 8),
      weak,
      key: take.song.key,
    };
    latest = { ...take, weak };
    frames = take.frames;
    beat = weak * 8;
    persist(t, take);
  } else if (wasRecording) {
    notify('Take too short to save. Sing after the count-in.');
  }
  transport();
  paint();
  if (wasRecording || book.range) coach();
}
async function persist(t, take) {
  const saved = await storeTake(t.id, take);
  if (!saved) {
    notify('Storage is full. Export this take before closing the tab.');
    t.temporary = true;
  }
  book.takes.unshift(t);
  save();
  recent();
  if (page === 'progress') progress();
}
function seek(pos) {
  if (block()) return;
  const resume = isBusy();
  stopPreview();
  beat = Math.min(63.999, Math.max(0, pos));
  paint();
  if (!latest && book.range) coach();
  if (resume) play();
}
on('play', () => play());
on('record', () => {
  if (requesting || tracking) {
    finish(halt());
    return;
  }
  stopPreview();
  play(true);
});
on('loop', () => {
  const resume = isBusy();
  stopPreview();
  loop = !loop;
  if (loop) beat = line() * 8;
  transport();
  paint();
  if (resume) play();
  notify(loop ? 'Play repeats this line. Record captures it once.' : 'Full song mode');
});
on('guide', () => {
  guide = !guide;
  if (guide && !book.guide) {
    book.guide = 0.68;
    save();
  }
  $('guide').setAttribute('aria-checked', guide);
  levels(guideLevel(), book.backing);
});
on('prev', () => seek((line() - 1) * 8));
on('next', () => seek((line() + 1) * 8));
let resumeSeek = false;
$('seek').oninput = (e) => {
  if (isBusy()) {
    resumeSeek = true;
    stopPreview();
  }
  beat = Math.min(63.999, +e.target.value);
  paint();
};
$('seek').onchange = () => {
  if (resumeSeek) play();
  resumeSeek = false;
  if (book.range && !latest) coach();
};
on('speed', () => {
  const list = [0.5, 0.75, 0.9, 1, 1.1, 1.25];
  modal(
    'Playback speed',
    '<p>Change the pace and keep the same notes.</p><div class="options">' +
      list
        .map(
          (n) =>
            `<button data-speed="${n}" class="${speed === n ? 'selected' : ''}">${n}× · ${Math.round(n * song.bpm)} BPM ${n === speed ? icon('check') : ''}</button>`
        )
        .join('') +
      '</div>'
  );
  for (const b of el('[data-speed]'))
    b.onclick = () => {
      const resume = isBusy();
      stopPreview();
      speed = +b.dataset.speed;
      close();
      transport();
      paint();
      if (resume) play();
    };
});
function slider(name, id, n, lo = 0, hi = 100, unit = '%') {
  return field(
    name + `<span id="${id}Val">${n}${unit}</span>`,
    `<input id="${id}" type="range" value="${n}" min="${lo}" max="${hi}" aria-label="${name}">`
  );
}
on('mixer', () => {
  modal(
    'Audio mixer',
    slider('Instruments', 'backing', Math.round(book.backing * 100)) +
      slider('Guide melody', 'lead', Math.round(book.guide * 100)) +
      '<small>Headphones help the pitch detector hear just your voice.</small>'
  );
  for (const id of ['backing', 'lead'])
    $(id).oninput = (e) => {
      $(id + 'Val').textContent = e.target.value + '%';
      if (id === 'lead') {
        guide = +e.target.value > 0;
        $('guide').setAttribute('aria-checked', guide);
      }
      book[id === 'lead' ? 'guide' : id] = +e.target.value / 100;
      save();
      levels(guideLevel(), book.backing);
    };
});
function lyrics() {
  modal(
    'Lyrics',
    `<p>${escape(song.title)} · Choose a line to jump to it.</p><div class="options">${item.draft.lines.map((l, i) => `<button data-line="${i}" class="${line() === i ? 'selected' : ''}"><small>0${i + 1}</small>${escape(l.words.join(' '))}</button>`).join('')}</div>`
  );
  for (const b of el('[data-line]'))
    b.onclick = () => {
      close();
      seek(+b.dataset.line * 8);
    };
}
on('lyrics', lyrics);
on('all', lyrics);
on('like', () => {
  item.fav = !item.fav;
  save();
  $('like').setAttribute('aria-pressed', !!item.fav);
  label('like', item.fav ? 'Remove from favorites' : 'Add to favorites');
});

function rangeFields(r) {
  const choices = Object.fromEntries(Array.from({ length: 49 }, (_, i) => [36 + i, noteName(36 + i)]));
  return (
    '<div class="row">' +
    choose('Low note', 'low', choices, r.low) +
    choose('High note', 'high', choices, r.high) +
    '</div>'
  );
}
function voiceDialog() {
  stopPreview();
  let mic,
    cancelled = false,
    timeout;
  const stopMic = () => {
    mic?.stop();
    mic = null;
    clearTimeout(timeout);
  };
  modal(
    'My voice',
    `<p>Use your comfortable notes. A gentle hum is enough. Stop if it feels strained.</p>
    <div class="center" id="testarea">${button('Start range check', 'start-range', 'mic', 'primary full')}</div>
    <hr><p class="muted">You can also set your range by hand. The default is A3 to A4 until you save a range.</p>
    ${rangeFields(range())}<small>Saving fits every song to this range. Previous recordings stay unchanged.</small>
    <div class="buttons">${button('Save range', 'save-range', 'check', 'primary')}</div>`,
    () => {
      cancelled = true;
      stopMic();
    }
  );
  on('save-range', () => {
    const low = +$('low').value,
      high = +$('high').value;
    if (high - low < 4) {
      message('Choose a high note at least four semitones above your low note.');
      return;
    }
    book.range = { low, high };
    save();
    close();
    updateSong();
    if (page === 'progress') progress();
    notify('Songs fitted to ' + rangeText(book.range));
  });
  on('start-range', async () => {
    message('');
    $('start-range').disabled = true;
    let stage = 0,
      values = [],
      receive = () => {};
    const showStep = () => {
      $('testarea').innerHTML =
        `<p>${stage === 0 ? '1 of 2 · Hold a comfortable low note.' : '2 of 2 · Hold a comfortable high note.'}</p><strong id="detected" class="big-note">–</strong>
        <div id="listening"><div></div></div><small id="steady">Hold a steady note for a moment.</small>
        <div class="buttons"><button id="accept" class="primary full" disabled>Use this ${stage ? 'high' : 'low'} note</button></div>`;
      let found = null;
      on('accept', () => {
        if (found == null) return;
        const id = stage ? 'high' : 'low';
        if (stage && found < +$('low').value + 4) {
          message(
            'That’s close to your low note. Try a comfortably higher note or adjust the range below.'
          );
          return;
        }
        $(id).value = found;
        stage++;
        values = [];
        message('');
        if (stage === 1) receive = showStep();
        else {
          stopMic();
          $('testarea').innerHTML =
            '<h4>' +
            rangeText({ low: +$('low').value, high: +$('high').value }) +
            '</h4><p>Check the notes below and save your range.</p>';
        }
      });
      return (f) => {
        values.push(f.midi);
        if (values.length > 32) values.shift();
        $('listening').firstElementChild.style.width = Math.min(100, f.rms * 600) + '%';
        const steady = stableNote(values);
        if (steady !== null) {
          found = steady;
          $('accept').disabled = false;
          $('steady').textContent = 'Steady note detected. Sing again to change it.';
        }
        $('detected').textContent =
          found != null ? noteName(found) : f.midi != null ? noteName(f.midi) : '–';
      };
    };
    try {
      const context = await audio();
      if (cancelled) return;
      mic = await openMic(context, (f) => receive(f));
      if (cancelled) {
        stopMic();
        return;
      }
      receive = showStep();
      timeout = setTimeout(() => {
        stopMic();
        voiceDialog();
        message('Range check stopped after 90 seconds. Try again or set your range by hand.');
      }, 90000);
    } catch (e) {
      if (cancelled) return;
      stopMic();
      message(micError(e));
      $('start-range').disabled = false;
    }
  });
}
on('voice', voiceDialog);

function settings() {
  stopPreview();
  modal(
    'Studio settings',
    `<h3>${icon('sparkle')} Songwriter API</h3>
    <p>${api.enabled ? 'Configured to use ' + escape(api.model) + '. Select OpenAI under New song to write from a prompt.' : 'Local mode is ready. For prompt-based songs, run Lark on your computer with an OpenAI API key.'}</p>
    ${api.source ? '<p><a href="Lark-source.zip" download>Download Lark source (.zip)</a></p>' : ''}
    ${!api.enabled ? `<details><summary>Connect a key on your computer</summary><p>Unzip the project, install Node.js 22.13 or later and copy .env.example to .env in the project folder. Set the key there, then start the server.</p><pre>OPENAI_API_KEY=your_key_here</pre><pre>node server.js</pre><p>Open http://127.0.0.1:3000. Keep your .env private.</p></details>` : ''}
    <small>OpenAI mode sends the prompt, music settings, note range and any selected practice tip. Rework also sends the current score and lyrics. API charges may apply. Microphone audio stays in this browser.</small>
    <hr>${slider('Recording delay compensation', 'offset', book.offset, 0, 400, ' ms')}
    <p class="muted">If your recorded voice sounds late, increase this value. Wired headphones work best.</p>
    <hr><p>Saved songs and takes are stored in this browser. Download important recordings before clearing site data.</p>
    ${button('Set my vocal range', 'settings-voice', 'mic', 'soft full')}`
  );
  on('settings-voice', voiceDialog);
  $('offset').oninput = (e) => {
    book.offset = +e.target.value;
    $('offsetVal').textContent = book.offset + ' ms';
    save();
  };
}
on('settings', settings);

function createDialog(rework = false) {
  stopPreview();
  let controller;
  const suggested = latest?.report.score;
  const difficulty =
    suggested == null
      ? item.difficulty
      : suggested < 65
        ? 'easy'
        : suggested > 91
          ? 'stretch'
          : 'normal';
  const reference = item.draft.lines
    .map((l) => l.words.join(' ') + ' | ' + l.melody.join('') + ' | ' + l.chords.join(''))
    .join('\n');
  modal(
    rework ? 'Rework song' : 'New song',
    `
    <p>${rework ? 'Save a new version of “' + escape(item.draft.title) + '”. Your current song stays in the library.' : 'Write a 16-bar song for ' + rangeText(range()) + '. You sing every word.'}</p>
    <div class="row">${choose('Style', 'style-select', styles, item.style)}${choose('Difficulty', 'difficulty', difficulties, difficulty)}</div>
    ${slider('Tempo', 'bpm', item.bpm, 60, 140, ' BPM')}
    ${choose('Songwriter', 'mode', { local: 'Local · No API key', ai: api.enabled ? 'OpenAI · ' + api.model : 'OpenAI · Setup required' }, api.enabled ? 'ai' : 'local')}
    <div id="brief"></div><div class="buttons">${button(rework ? 'Save new version' : 'Create song', 'compose', 'sparkle', 'primary full')}</div>`,
    () => controller?.abort()
  );
  const showBrief = () => {
    const ai = $('mode').value === 'ai';
    $('compose').disabled = ai && !api.enabled;
    $('brief').innerHTML = ai
      ? api.enabled
        ? field(
            rework ? 'What should change?' : 'Song idea',
            '<textarea maxlength="2000" id="prompt" placeholder="A warm summer night, steady beat, gentle chorus…"></textarea>'
          ) +
          (latest
            ? '<label class="checkbox"><input type="checkbox" id="focus">Apply my latest coaching tip</label>'
            : '') +
          '<small>' +
          (rework ? 'The lyrics, melody and chords of this song will be sent with your prompt. ' : '') +
          'Only text and settings go to OpenAI. Your audio stays here. API charges may apply.</small>'
        : '<p>Add an API key on your own server to write from a prompt.</p><button id="setup" class="textlink">View setup instructions</button>'
      : rework
        ? '<small>Keep your lyrics and try a new melody, rhythm and chords in your range.</small>'
        : '<small>Local mode combines eight lyric sets with chord patterns and melody variations. You can edit the words and notes after creation.</small>';
    if ($('setup')) on('setup', settings);
  };
  showBrief();
  $('mode').onchange = showBrief;
  $('bpm').oninput = (e) => ($('bpmVal').textContent = e.target.value + ' BPM');
  on('compose', async () => {
    const style = $('style-select').value,
      bpm = +$('bpm').value,
      difficulty = $('difficulty').value;
    const seed = ((book.songs.find((x) => x.style === style)?.seed ?? -1) + 1) >>> 0;
    let draft;
    if ($('mode').value === 'ai') {
      controller = new AbortController();
      message('');
      $('compose').textContent = 'Composing…';
      $('compose').disabled = true;
      el('#modal-body input,#modal-body select,#modal-body textarea').forEach(
        (x) => (x.disabled = true)
      );
      try {
        const prompt =
          (rework
            ? 'Rework this song (lyrics | melody | chords). Keep lyrics unless asked to change them.\n' +
              reference +
              '\nRequest: '
            : '') + $('prompt').value;
        if (prompt.length > 2000) throw new Error('Please shorten the prompt or the current lyrics.');
        const brief = {
          style,
          bpm,
          difficulty,
          ...range(),
          prompt,
          focus: $('focus')?.checked ? latest.report.tip : '',
        };
        const res = await fetch('/api/compose', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(brief),
          signal: controller.signal,
        });
        const result = await res.json();
        if (controller.signal.aborted) return;
        if (!res.ok || !result.lines)
          throw new Error(result.error || 'Could not compose. Try another prompt.');
        draft = result;
      } catch (e) {
        if (controller.signal.aborted) return;
        message(e.message);
        $('compose').textContent = 'Try again';
        $('compose').disabled = false;
        el('#modal-body input,#modal-body select,#modal-body textarea').forEach(
          (x) => (x.disabled = false)
        );
        return;
      }
    } else {
      draft = makeDraft(style, seed);
      if (rework) {
        draft.title = item.draft.title.slice(0, 83) + ' · Take ' + (seed + 1);
        draft.lines.forEach((l, i) => (l.words = [...item.draft.lines[i].words]));
      }
    }
    const entry = { id: stamp(), style, bpm, difficulty, seed, draft };
    book.songs.unshift(entry);
    close();
    selectSong(entry);
  });
}
on('new', () => createDialog());

function editor() {
  const i = line();
  const draft = structuredClone(item.draft);
  modal(
    'Edit song',
    field('Title', `<input type="text" id="name" value="${escape(draft.title)}" maxlength="100">`) +
      `<div class="row">${choose('Style', 'style-select', styles, item.style)}${choose('Difficulty', 'difficulty', difficulties, item.difficulty)}</div>` +
      slider('Tempo', 'bpm', item.bpm, 60, 140, ' BPM') +
      '<details open><summary>Words & melody</summary><p class="muted">Each line uses six words and six scale degrees from 1 to 8. Lark adjusts the final notes to fit your range.</p>' +
      choose(
        'Edit line',
        'part',
        draft.lines.map((l, n) => n + 1 + '. ' + l.words.join(' ')),
        i
      ) +
      field('Lyrics', '<input id="words" maxlength="224">') +
      field(
        'Melody · 1 is the root, 8 is the octave',
        '<input id="notes" inputmode="numeric" maxlength="11">'
      ) +
      field(
        'Two chords · scale degrees 1 to 6',
        '<input id="chords" inputmode="numeric" maxlength="3">'
      ) +
      '</details><div class="buttons">' +
      button('Save changes', 'submit', 'check', 'primary full') +
      '</div>'
  );
  $('bpm').oninput = (e) => ($('bpmVal').textContent = e.target.value + ' BPM');
  let part = i;
  function show() {
    const l = draft.lines[part];
    for (const id of ['words', 'notes', 'chords'])
      $(id).value = l[id === 'notes' ? 'melody' : id].join(' ');
  }
  function apply() {
    const words = $('words').value.trim().split(/\s+/);
    const melody = $('notes').value.replace(/\s/g, ''),
      chords = $('chords').value.replace(/\s/g, '');
    if (words.length !== 6 || words.some((w) => !w || w.length > 36)) {
      message('Use six short words for this line.');
      return false;
    }
    if (!/^[1-8]{6}$/.test(melody) || !/^[1-6]{2}$/.test(chords)) {
      message('Use six notes (1–8) and two chords (1–6).');
      return false;
    }
    draft.lines[part] = {
      words,
      melody: Array.from(melody, Number),
      chords: Array.from(chords, Number),
    };
    $('part').options[part].textContent = part + 1 + '. ' + words.join(' ');
    message('');
    return true;
  }
  show();
  $('part').onchange = () => {
    if (!apply()) {
      $('part').value = part;
      return;
    }
    part = +$('part').value;
    show();
  };
  on('submit', () => {
    if (!apply()) return;
    draft.title = $('name').value.trim() || item.draft.title;
    Object.assign(item, {
      draft,
      bpm: +$('bpm').value,
      style: $('style-select').value,
      difficulty: $('difficulty').value,
    });
    save();
    close();
    updateSong();
    seek(part * 8);
  });
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[^\p{L}\p{N}_. -]/gu, '_');
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
on('more', () => {
  stopPreview();
  modal(
    'Song options',
    '<div class="options">' +
      button('Edit song', 'edit', 'edit', '') +
      button('Rework song', 'rework', 'sparkle', '') +
      button('Duplicate and edit', 'duplicate', 'plus', '') +
      button('Download instrumental WAV', 'instrumental', 'download', '') +
      button('Download WAV with guide', 'reference', 'music', '') +
      button('Save song file (.json)', 'save-song', 'code', '') +
      '</div>'
  );
  on('save-song', () => {
    download(projectFile(item), item.draft.title + '.lark.json');
    close();
  });
  on('rework', () => createDialog(true));
  on('edit', editor);
  on('duplicate', () => {
    const clone = { ...structuredClone(item), id: stamp(), fav: false };
    clone.draft.title = clone.draft.title.slice(0, 93) + ' (copy)';
    book.songs.unshift(clone);
    selectSong(clone);
    editor();
  });
  for (const name of ['instrumental', 'reference'])
    on(name, async () => {
      const s = current();
      close();
      notify('Rendering WAV…');
      try {
        const file = await renderTrack(s, {
          guide: name === 'reference' ? book.guide || 0.68 : 0,
          backing: book.backing || 0.8,
        });
        download(file, s.title + '-' + name + '.wav');
        notify('WAV ready');
      } catch (e) {
        notify(e.message);
      }
    });
});

function selectSong(next) {
  stopPreview();
  item = next;
  book.id = next.id;
  save();
  navigate('practice', true);
}

function library() {
  const entries = book.songs.filter((s) => !showFav || s.fav);
  $('library').innerHTML =
    `<div class="tabs"><button id="songs" class="${showFav ? '' : 'active'}">All songs (${book.songs.length})</button>
    <button id="favorites" class="${showFav ? 'active' : ''}">${icon('heart', 15)}Favorites</button><button id="import">${icon('plus', 16)}Import song</button><input type="file" accept=".json" hidden id="project"></div>` +
    (entries.length
      ? '<div class="library-grid">' +
        entries
          .map(
            (s, i) => `<article class="panel tile">
      <button class="body" data-index="${i}"><canvas aria-hidden="true"></canvas><span>${escape(s.draft.title)}</span>
      <small>${styles[s.style]} · ${s.bpm} BPM · ${difficulties[s.difficulty]}</small></button>
      <div class="actions"><button class="glass sq" aria-label="Toggle favorite" aria-pressed="${!!s.fav}" data-like="${i}">${icon('heart')}</button>
      ${book.songs.length > 1 ? `<button class="glass sq" data-delete="${i}" aria-label="Delete song">${icon('trash', 16)}</button>` : ''}</div></article>`
          )
          .join('') +
        '</div>'
      : '<div class="panel empty"><h4>No favorites yet</h4><p>Select the heart on a song to keep it here.</p></div>');
  on('import', () => $('project').click());
  $('project').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    try {
      if (file.size > 65536) throw new Error('This file is too large for a Lark score.');
      const entry = { id: stamp(), ...readProject(await file.text()) };
      book.songs.unshift(entry);
      showFav = false;
      selectSong(entry);
    } catch (e) {
      notify(e.message);
    }
  };
  on('songs', () => {
    showFav = false;
    library();
  });
  on('favorites', () => {
    showFav = true;
    library();
  });
  for (const b of el('[data-index]')) {
    const entry = entries[b.dataset.index];
    b.onclick = () => selectSong(entry);
    landscape(b.querySelector('canvas'), entry.style, entry.seed);
  }
  for (const b of el('[data-like]'))
    b.onclick = () => {
      const s = entries[b.dataset.like];
      s.fav = !s.fav;
      save();
      library();
    };
  for (const b of el('[data-delete]'))
    b.onclick = () => {
      const s = entries[b.dataset.delete];
      modal(
        'Delete song?',
        `<p>Remove “${escape(s.draft.title)}” from this browser? Your takes will stay in Progress.</p>${button('Delete song', 'remove', 'trash', 'danger full')}`
      );
      on('remove', () => {
        book.songs = book.songs.filter((entry) => entry !== s);
        if (s === item) {
          item = book.songs[0];
          book.id = item.id;
          updateSong();
        }
        save();
        close();
        library();
      });
    };
}

function takeRows(list) {
  return list
    .map(
      (
        t
      ) => `<div class="take"><div class="take-text">${escape(t.title)} <small>${new Date(t.date).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${t.start === t.end ? 'Line ' + t.start : 'Lines ' + t.start + '–' + t.end} · ${clock(Math.round(t.seconds))}${t.temporary ? ' · Temporary' : ''}</small></div>
      <span class="rate">${scoreStr(t.score)}</span>
      <button class="soft" data-review="${t.id}">${icon('play', 13)}Review</button>
      <button class="sq" aria-label="Delete recording" title="Delete recording" data-remove="${t.id}">${icon('trash', 16)}</button></div>`
    )
    .join('');
}
function recent() {
  const these = book.takes.filter((t) => t.songId === item.id).slice(0, 3);
  $('takes').innerHTML = these.length
    ? `<article class="panel"><div class="panel-head"><h3>Recent takes</h3><button id="to-progress" class="textlink">View all ${icon('right', 15)}</button></div>${takeRows(these)}</article>`
    : '';
  if (these.length) on('to-progress', () => navigate('progress'));
}
function progress() {
  const list = book.takes;
  const scores = list.map((t) => t.score).filter(Number.isFinite);
  const metrics = [
    [list.length, 'Recordings'],
    [clock(Math.round(list.reduce((a, t) => a + t.seconds, 0))), 'Time sung'],
    [scores.length ? Math.max(...scores) + '%' : '—', 'Best pitch score'],
  ];
  $('progress').innerHTML = list.length
    ? `<div class="summary">${metrics.map(([v, k]) => `<div class="metric"><strong>${v}</strong><small>${k}</small></div>`).join('')}</div>
      <article class="panel"><div class="panel-head"><h3>Practice history</h3><small>On this device</small></div>${takeRows(list)}</article>`
    : '<article class="panel empty"><h4>Your first take starts here</h4><p>Use Record in the studio to see pitch scores, listen back and compare your takes.</p>' +
      button('Go to practice', 'back', 'mic', 'primary') +
      '</article>';
  if (!list.length) on('back', () => navigate('practice'));
}
async function review(t) {
  let take;
  try {
    take = await getTake(t.id);
  } catch {}
  if (!take) {
    notify('This recording is no longer in browser storage.');
    return;
  }
  const { song: s, voice, from, to, report, evaluated } = take;
  let url,
    disposed = false;
  modal(
    t.title,
    `<h3>${scoreStr(t.score)} · ${s.key} · ${Math.round(s.bpm)} BPM</h3>
    <p>${escape(report.tip)}</p>
    ${guideWarning(take)}
    <div id="scorelist" class="scorelist">${report.details.map((d, i) => `<span>${escape(evaluated[i].word)} <small>${d.cents == null ? '—' : (d.cents > 0 ? '+' : '') + d.cents + '¢'}</small></span>`).join('')}</div>
    <p class="muted">Cents show pitch distance. Positive is sharp, negative is flat. A dash means no steady pitch was detected.</p>
    <label class="checkbox"><input type="checkbox" checked id="include">Play with backing track</label>
    <audio id="take-player" controls></audio>
    <div class="buttons">${button('Voice WAV', 'dry', 'download')}${button('Mix WAV', 'mix', 'download', 'primary')}</div>`,
    () => {
      disposed = true;
      $('take-player')?.pause();
      if (url) URL.revokeObjectURL(url);
    }
  );
  const raw = voiceWav(voice);
  let mix;
  function setClip() {
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL($('include').checked && mix ? mix : raw);
    $('take-player').src = url;
  }
  $('mix').disabled = true;
  $('include').disabled = true;
  on('dry', () => download(raw, s.title + '-voice.wav'));
  try {
    mix = await renderTrack(s, { from, to, voice });
    if (disposed) return;
    $('mix').disabled = false;
    $('include').disabled = false;
    $('include').onchange = setClip;
    on('mix', () => download(mix, s.title + '-mix.wav'));
    setClip();
  } catch (e) {
    if (!disposed) {
      $('include').checked = false;
      setClip();
      message(e.message);
    }
  }
}
document.addEventListener('click', (e) => {
  const control = e.target.closest('[data-review],[data-remove]');
  if (!control || block()) return;
  stopPreview();
  const t = book.takes.find((x) => x.id === (control.dataset.review || control.dataset.remove));
  if (!t) return;
  if (control.dataset.review) {
    review(t);
    return;
  }
  modal(
    'Delete take?',
    `<p>This will permanently remove this recording and its score from this browser.</p>${button('Delete take', 'delete', 'trash', 'danger full')}`
  );
  on('delete', async () => {
    try {
      await deleteTake(t.id);
      book.takes = book.takes.filter((r) => r.id !== t.id);
      save();
      if (t.songId === item.id) {
        latest = null;
        frames = [];
        coach();
        paint();
      }
      recent();
      progress();
      close();
    } catch {
      message('Could not delete this take. Please try again.');
    }
  });
});
function navigate(to, reset = false) {
  if (block()) return;
  stopPreview();
  page = to;
  for (const id of ['practice', 'library', 'progress']) $(id).hidden = page !== id;
  for (const b of el('nav button')) {
    b.classList.toggle('active', b.dataset.go === page);
    b.setAttribute('aria-current', b.dataset.go === page ? 'page' : 'false');
  }
  document.querySelector('h1').textContent = {
    practice: 'Practice studio',
    library: 'Song library',
    progress: 'My progress',
  }[page];
  if (page === 'practice') updateSong(reset);
  if (page === 'library') library();
  if (page === 'progress') progress();
}
for (const b of el('[data-go]')) b.onclick = () => navigate(b.dataset.go);
for (const i of el('[data-i]')) i.innerHTML = icon(i.dataset.i);
document.addEventListener('keydown', (e) => {
  if (page !== 'practice' || $('modal').open || e.target.closest('input,textarea,select,button,a'))
    return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) play();
  }
  if (e.key === 'ArrowRight' && line() < 7) seek((line() + 1) * 8);
  if (e.key === 'ArrowLeft') seek((line() - 1) * 8);
});
window.addEventListener('pagehide', () => {
  halt(false);
  close();
  tracking = requesting = false;
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) navigate(page);
});
let resize;
window.addEventListener('resize', () => {
  clearTimeout(resize);
  resize = setTimeout(() => {
    if (page !== 'practice') return;
    landscape($('art'), song.style, item.seed);
    paint();
    if ($('ribbon')) ribbon($('ribbon'));
  }, 90);
});
async function getApi() {
  try {
    const res = await fetch('/api/status');
    api = await res.json();
    document.querySelector('.source').hidden = !api.source;
  } catch {}
}
navigate('practice');
getApi();
document.fonts.ready.then(() => {
  if (page === 'practice') paint();
});
