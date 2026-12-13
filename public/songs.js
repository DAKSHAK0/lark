// Drafts are relative scores. Only the last step chooses a key and writes MIDI.
const scale = [0, 2, 4, 5, 7, 9, 11, 12];
const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export function noteName(midi) {
  const n = Math.round(midi);
  return names[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
}

// Each row has a title, two verse lines, two lines of refrain, and a second verse.
// A single short word occupies each note, so even the first take is singable.
const lyrics = [
  [
    'Afterglow',
    'The sky turns gold for us',
    'We miss the last bus home',
    'Stay till the last light goes',
    'Stay till the whole town glows',
    'The shops pull down their blinds',
    'We take the long way home',
  ],
  [
    'Pocket Change',
    'Two coins roll down the street',
    'I tap time with my feet',
    'Drop that change in my hand',
    'We can start our own band',
    'The train tracks hum your tune',
    'I catch the beat too soon',
  ],
  [
    'Northbound',
    'This road winds through the pines',
    'We pass the same old signs',
    'One more mile then we turn',
    'Where the lights of home burn',
    'Rain drums soft on the roof',
    'The moon slips out of view',
  ],
  [
    'Night Shift',
    'The clock says half past two',
    'My tea goes cold once more',
    'Keep one light on for me',
    'I will be home by dawn',
    'Street lights blink off in pairs',
    'I hear the first train roar',
  ],
  [
    'Salt Air',
    'I left my shoes on shore',
    'The waves ran up the sand',
    'Come sit here by my side',
    'Watch the moon pull the tide',
    'We drew maps with our toes',
    'The sea took back the land',
  ],
  [
    'Loose Ends',
    'Your coat still hangs up here',
    'One sleeve turned wrong side out',
    'I could let you go now',
    'If I just knew quite how',
    'A thread falls from the cuff',
    'I wind it round my thumb',
  ],
  [
    'Wild Mint',
    'Wild mint grows through these cracks',
    'Blue paint peels from the door',
    'We could build it once more',
    'Board by board floor by floor',
    'Your hands are rough with dust',
    'Mine smell just like the rain',
  ],
  [
    'Side B',
    'I found our old mix tape',
    'The case still bears your name',
    'Play that part one more time',
    'Your voice still sings with mine',
    'The tape hiss fills the room',
    'Then drums come in too soon',
  ],
];

// Each cell specifies two chord roots and a six-note phrase in scale degrees.
// Strong beats (notes 1 and 4) land on chord tones. Reprise the hook verbatim.
const patterns = {
  indie: [
    ['14 135654', '65 345542', '41 456875', '51 542321'],
    ['16 123653', '45 456542', '41 654578', '51 575321'],
    ['64 356654', '15 321232', '61 656875', '41 465321'],
  ],
  soul: [
    ['25 246542', '36 345653', '45 456575', '21 426321'],
    ['36 357653', '25 432575', '41 656875', '51 542321'],
    ['65 653232', '41 456543', '25 246757', '41 865321'],
  ],
  acoustic: [
    ['15 135542', '41 456321', '64 356865', '51 575321'],
    ['41 465321', '65 356542', '14 535654', '51 245321'],
    ['64 313464', '25 242575', '41 456875', '51 542321'],
  ],
  lofi: [
    ['46 465353', '25 424232', '31 535875', '41 654321'],
    ['36 535653', '45 654232', '61 656875', '21 424321'],
    ['24 232464', '35 353575', '41 656543', '51 245321'],
  ],
};

function randomStream(seed) {
  let x = Math.imul(seed, 0x9e3779b1) ^ 0x83f12b51;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

export function makeDraft(style = 'indie', seed = 0) {
  const index = seed >>> 0;
  const offset = { indie: 0, soul: 1, acoustic: 2, lofi: 3 }[style] ?? 0;
  const [title, ...text] = lyrics[(index + offset) % lyrics.length];
  const sequences = patterns[style] ?? patterns.indie;
  const cells = sequences[index % sequences.length];
  const random = randomStream(index);
  const motifs = cells.map((cell) => {
    const [harmony, song] = cell.split(' ');
    const melody = Array.from(song, Number);
    // Decorate passing notes, leaving the harmonic anchors and cadences intact.
    if (index !== 0) {
      for (const i of [1, 4]) {
        if (random() < 0.5) melody[i] = Math.max(1, Math.min(8, melody[i] + (random() < 0.5 ? -1 : 1)));
      }
    }
    return { chords: Array.from(harmony, Number), melody };
  });
  const lines = [0, 1, 2, 3, 4, 5, 2, 3].map((i) => {
    const motif = motifs[i % 4];
    const melody = [...motif.melody];
    // Echo the opening verse with a changed pickup in the second verse.
    if (i === 4 || i === 5) melody[1] = melody[2];
    return { words: text[i].split(' '), chords: [...motif.chords], melody };
  });
  return { title, lines };
}

function triad(degree) {
  return [0, 2, 4].map((step) => scale[(degree - 1 + step) % 7]);
}

function accompaniment(tonic, degree) {
  const [root, third, fifth] = triad(degree);
  const bass = 48 + ((tonic + root) % 12);
  return [bass, bass + ((third - root + 12) % 12), bass + ((fifth - root + 12) % 12)];
}

// Compress the contour before snapping pitches back to the scale. Clipping
// high phrases instead would leave beginners singing the same note for a bar.
function fitPhrase(line, limit, maxLeap) {
  const pitches = line.melody.map((d) => scale[d - 1]);
  const compression = limit / Math.max(limit, ...pitches, 1);
  const options = scale.filter((n) => n <= limit);
  const result = [];
  for (const [j, pitch] of pitches.entries()) {
    const chord = triad(line.chords[j < 3 ? 0 : 1]);
    const anchor = (j === 0 || j === 3 || j === 5) && chord.includes(pitch % 12);
    const target = pitch * compression;
    const direction = j ? Math.sign(pitch - pitches[j - 1]) : 0;
    const cost = (candidate) => {
      const delta = j ? candidate - result[j - 1] : 0;
      const jump = Math.max(0, Math.abs(delta) - maxLeap);
      const turn = direction && Math.sign(delta) !== direction ? 1.35 : 0;
      const dissonance = anchor && !chord.includes(candidate % 12) ? 3 : 0;
      return Math.abs(target - candidate) + dissonance + jump * 2 + turn;
    };
    result.push(options.reduce((best, n) => (cost(n) < cost(best) ? n : best)));
  }
  return result;
}

const rhythms = {
  indie: [
    [0, 1, 2, 4, 5, 6],
    [0, 1.5, 2, 4, 5.5, 6],
  ],
  acoustic: [
    [0, 1, 2.5, 4, 5, 6],
    [0, 1, 2, 4, 5, 6],
  ],
  soul: [
    [0, 1.5, 2.5, 4, 5.5, 6],
    [0, 1, 2.5, 4, 4.5, 6],
  ],
  lofi: [
    [0, 1.5, 2, 4, 5, 6.5],
    [0, 1, 2, 4, 5.5, 6],
  ],
};

export function buildSong(
  draft,
  { low = 57, high = 69, bpm = 88, style = 'indie', difficulty = 'normal', seed = 0 } = {}
) {
  const floor = Math.ceil(low);
  const ceiling = Math.floor(high);
  if (!Number.isFinite(floor + ceiling) || floor > ceiling)
    throw new RangeError('Choose a valid vocal range.');
  const span = Math.min(ceiling - floor, { easy: 7, normal: 9, stretch: 12 }[difficulty] ?? 9);
  const limit = Math.max(...scale.filter((n) => n <= span));
  const maxLeap = { easy: 3, normal: 5, stretch: 12 }[difficulty] ?? 5;
  const rhythm = rhythms[style] ?? rhythms.indie;
  const notes = [];
  const chords = [];
  draft.lines.forEach((line, i) => {
    const starts = difficulty === 'easy' ? rhythms.indie[0] : rhythm[(i + (seed >>> 0)) % rhythm.length];
    fitPhrase(line, limit, maxLeap).forEach((pitch, j) => {
      notes.push({
        beat: i * 8 + starts[j],
        duration: (starts[j + 1] ?? 7.55) - starts[j] - 0.08,
        midi: pitch,
        word: line.words[j],
      });
    });
  });

  // Center the actual melody in the comfortable range, even for an API draft
  // that uses only the upper or lower part of the scale.
  const pitches = notes.map((n) => n.midi);
  const tonic = Math.round((floor + ceiling - Math.min(...pitches) - Math.max(...pitches)) / 2);
  for (const n of notes) n.midi += tonic;
  draft.lines.forEach((line, i) =>
    line.chords.forEach((degree, j) => {
      chords.push({ beat: i * 8 + j * 4, duration: 4, midis: accompaniment(tonic, degree) });
    })
  );
  return { title: draft.title, style, bpm, beats: 64, notes, chords, key: names[tonic % 12] + ' major' };
}
