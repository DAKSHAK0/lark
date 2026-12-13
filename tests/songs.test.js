import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDraft, buildSong, noteName } from '../public/songs.js';

const styles = ['indie', 'soul', 'acoustic', 'lofi'];
const within = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const pitches = (song) => song.notes.map((n) => n.midi);
const span = (song) => Math.max(...pitches(song)) - Math.min(...pitches(song));

test('Afterglow has the opening hook, returning chorus and requested pitch contour', () => {
  const draft = makeDraft('indie', 0);
  assert.equal(draft.title, 'Afterglow');
  assert.equal(draft.lines[0].words.join(' '), 'The sky turns gold for us');
  assert.deepEqual(draft.lines.slice(2, 4), draft.lines.slice(6));
  const song = buildSong(draft);
  assert.equal(song.beats, 64);
  assert.equal(song.notes.length, 48);
  assert.equal(song.chords.length, 16);
  assert.ok(span(song) >= 8 && span(song) <= 9);
  const hook = pitches(song).slice(0, 6);
  assert.ok(new Set(hook).size >= 4);
  assert.ok(hook[0] < hook[1] && hook[1] < hook[2] && hook[3] > hook[4] && hook[4] > hook[5]);
});

test('local lyrics, hooks and chords conform to the API draft contract', () => {
  for (const style of styles) {
    const titles = new Set();
    for (let seed = 0; seed < 24; seed++) {
      const draft = makeDraft(style, seed);
      assert.deepEqual(draft, makeDraft(style, seed));
      titles.add(draft.title);
      assert.equal(draft.lines.length, 8);
      for (const { words, melody, chords } of draft.lines) {
        assert.equal(words.length, 6);
        assert.ok(words.every((word) => /^\p{L}+$/u.test(word)));
        assert.equal(melody.length, 6);
        assert.ok(melody.every((m) => within(m, 1, 8)));
        assert.equal(chords.length, 2);
        assert.ok(chords.every((c) => within(c, 1, 6)));
      }
    }
    assert.ok(titles.size >= 4);
  }
});

test('chords and note timing stay playable even for very small comfortable ranges', () => {
  for (const style of styles) {
    for (const difficulty of ['easy', 'normal', 'stretch']) {
      for (const [low, high] of [
        [36, 40],
        [80, 84],
        [48, 54],
        [58, 69],
        [43, 63],
        [36, 84],
      ]) {
        for (let seed = 0; seed < 6; seed++) {
          const draft = makeDraft(style, seed);
          const song = buildSong(draft, { low, high, bpm: 94, style, difficulty, seed });
          assert.equal(song.bpm, 94);
          assert.equal(song.style, style);
          assert.ok(pitches(song).every((n) => within(n, low, high)));
          assert.ok(span(song) > 0);
          for (const [j, note] of song.notes.entries()) {
            const line = Math.floor(j / 6);
            assert.equal(note.word, draft.lines[line].words[j % 6]);
            assert.ok(note.duration > 0);
            if (j % 3 === 0) assert.equal(note.beat, (j / 3) * 4);
            assert.ok(note.beat + note.duration < (song.notes[j + 1]?.beat ?? song.beats));
          }
          for (const [i, chord] of song.chords.entries()) {
            assert.equal(chord.duration, 4);
            assert.equal(chord.beat, 4 * i);
            assert.ok(chord.midis.every((n) => within(n, 48, 67)));
            const [root, third, fifth] = chord.midis;
            assert.ok(third - root === 3 || third - root === 4);
            assert.equal(fifth - root, 7);
          }
        }
      }
    }
  }
});

test('a different vocal center transposes the arrangement, keeping rhythm, words and contour', () => {
  const draft = makeDraft('acoustic', 13);
  const low = buildSong(draft, { low: 48, high: 60 });
  const high = buildSong(draft, { low: 53, high: 65 });
  assert.notEqual(low.key, high.key);
  assert.deepEqual(
    high.notes,
    low.notes.map((n) => ({ ...n, midi: n.midi + 5 }))
  );
  assert.deepEqual(
    high.chords.map((c) => c.midis[0] % 12),
    low.chords.map((c) => (c.midis[0] + 5) % 12)
  );
  assert.deepEqual(draft, makeDraft('acoustic', 13));
});

test('a comfortable octave supports increasingly wide practice', () => {
  const draft = makeDraft('indie', 0);
  const widths = ['easy', 'normal', 'stretch'].map((difficulty) =>
    span(buildSong(draft, { difficulty }))
  );
  assert.deepEqual(widths, [7, 9, 12]);
  assert.equal(noteName(60), 'C4');
  assert.equal(noteName(61), 'C♯4');
  assert.equal(noteName(69.02), 'A4');
});

test('an API draft with repeated high notes fits without changing the words', () => {
  const draft = {
    title: 'From the API',
    lines: Array.from({ length: 8 }, () => ({
      words: ['Sing', 'this', 'line', 'with', 'me', 'now'],
      melody: [8, 8, 7, 8, 7, 8],
      chords: [1, 4],
    })),
  };
  const score = buildSong(draft, { low: 52, high: 56, difficulty: 'easy' });
  assert.equal(score.title, draft.title);
  assert.ok(score.notes.every((n) => within(n.midi, 52, 56)));
  assert.deepEqual(
    score.notes.map((n) => n.word),
    draft.lines.flatMap((line) => line.words)
  );
});
