import test from 'node:test';
import assert from 'node:assert/strict';
import { projectFile, readProject } from '../public/project.js';
import { makeDraft } from '../public/songs.js';
import { stableNote } from '../public/player.js';
const item = { bpm: 88, style: 'indie', seed: 1, difficulty: 'normal', draft: makeDraft('indie', 1) };
test('project files carry only music settings and the score', async () => {
  const file = projectFile({ ...item, id: 'myid', range: { low: 32, high: 55 }, recordings: [{}] });
  assert.deepEqual(readProject(await file.text()), item);
});
test('bad drafts and invalid pitches fail import', () => {
  for (const change of [
    { draft: null },
    { bpm: 1 },
    { difficulty: 'a' },
    { style: '__proto__' },
    { seed: -2 },
  ]) {
    assert.throws(() => readProject(JSON.stringify({ format: 'lark1', ...item, ...change })), /valid/);
  }
  const bad = structuredClone(item);
  bad.draft.lines[2].melody[2] = 0;
  assert.throws(() => readProject(JSON.stringify({ format: 'lark1', ...bad })), /valid/);
  assert.throws(() => readProject('null'), /valid/);
});
test('range test ignores short, unsteady or out-of-bounds tones', () => {
  assert.equal(stableNote([57, 57, 57]), null);
  assert.equal(stableNote(new Array(32).fill(null)), null);
  assert.equal(stableNote(Array.from({ length: 32 }, (_, i) => 55 + i / 4)), null);
  assert.equal(stableNote(Array.from({ length: 32 }, (_, i) => 57 + 0.16 * Math.sin(i))), 57);
});
