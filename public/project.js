// A song is portable. Takes, range measurements, device settings and keys stay behind.
export function projectFile(entry) {
  const { style, bpm, difficulty, seed, draft } = entry;
  return new Blob([JSON.stringify({ format: 'lark1', style, bpm, difficulty, seed, draft }, null, 2)], {
    type: 'application/json',
  });
}

export function readProject(text) {
  const invalid = () => {
    throw new Error('Choose a valid Lark song file (.json).');
  };
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    invalid();
  }
  const { format, style, bpm, difficulty, seed, draft } = data || {};
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const list = (v, count, test) => Array.isArray(v) && v.length === count && v.every(test);
  const clean = (s, n) =>
    typeof s === 'string' && s.trim().length > 0 && s.length <= n && !/[\p{Cc}]/u.test(s);
  if (
    format !== 'lark1' ||
    !['indie', 'soul', 'acoustic', 'lofi'].includes(style) ||
    !int(bpm, 60, 140) ||
    !int(seed, 0, 0xffffffff) ||
    !['easy', 'normal', 'stretch'].includes(difficulty) ||
    !clean(draft?.title, 100) ||
    !list(
      draft.lines,
      8,
      (l) =>
        l &&
        list(l.words, 6, (w) => clean(w, 36) && !/\s/.test(w)) &&
        list(l.melody, 6, (n) => int(n, 1, 8)) &&
        list(l.chords, 2, (n) => int(n, 1, 6))
    )
  )
    invalid();
  return {
    style,
    bpm,
    difficulty,
    seed,
    draft: {
      title: draft.title,
      lines: draft.lines.map(({ words, melody, chords }) => ({ words, melody, chords })),
    },
  };
}
