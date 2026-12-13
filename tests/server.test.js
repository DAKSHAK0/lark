import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../server.js';

const env = { OPENAI_API_KEY: 'mock-private-key', OPENAI_MODEL: 'mock-model' };
const brief = { style: 'indie', prompt: 'Blue sky', bpm: 98, low: 50, high: 60, difficulty: 'normal' };
const line = {
  words: ['Rain', 'will', 'come', 'back', 'in', 'time'],
  melody: [3, 2, 1, 3, 4, 5],
  chords: [1, 4],
};
const score = { title: 'Rain', lines: Array(8).fill(line) };
const provider = (value) =>
  Response.json({
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] }],
  });

async function local(t, opts = {}) {
  // The API tests always use a private fake key and mock network transport.
  const app = createApp({
    env,
    request: () => {
      throw Error('Unexpected provider request');
    },
    ...opts,
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  const base = 'http://127.0.0.1:' + app.address().port;
  return {
    get: (path, headers) => fetch(base + path, { headers }),
    send: (body, headers) =>
      fetch(base + '/api/compose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: base, ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
  };
}

test('offline mode and static allowlist keep keys and source settings private', async (t) => {
  const { get, send } = await local(t, { env: {} });
  const status = await (await get('/api/status')).json();
  assert.equal(status.enabled, false);
  assert.equal(typeof status.source, 'boolean');
  assert.equal((await send(brief)).status, 503);
  for (const path of ['/.env', '/.env.example', '/server.js', '/%2e%2e%2fserver.js', '/package.json']) {
    assert.equal((await get(path)).status, 404);
  }
  const archive = await get('/Lark-source.zip');
  assert.equal(archive.status, status.source ? 200 : 404);
  if (status.source) assert.match(archive.headers.get('content-disposition'), /attachment/);
  await archive.body.cancel();
});

test('allow cross-site links to the studio while restricting API access', async (t) => {
  const { get, send } = await local(t);
  const headers = { Origin: 'https://chatgpt.com', 'Sec-Fetch-Site': 'cross-site' };
  const result = await get('/voice.js', headers);
  assert.equal(result.status, 200);
  assert.match(result.headers.get('content-type'), /javascript/);
  await result.body.cancel();
  assert.notEqual((await get('/Lark-source.zip', headers)).status, 403);
  assert.equal((await get('/api/status', headers)).status, 403);
  assert.equal((await send(brief, headers)).status, 403);
});

test('send only musical fields to structured Responses API and accept a valid score', async (t) => {
  let calls = 0;
  const { get, send } = await local(t, {
    request: async (url, options) => {
      calls++;
      assert.equal(url, 'https://api.openai.com/v1/responses');
      const payload = JSON.parse(options.body);
      assert.equal(options.headers.Authorization, 'Bearer ' + env.OPENAI_API_KEY);
      assert.equal(payload.model, 'mock-model');
      assert.equal(payload.store, false);
      assert.deepEqual(JSON.parse(payload.input), { ...brief, focus: '' });
      assert.equal(payload.text.format.type, 'json_schema');
      assert.equal(payload.text.format.strict, true);
      assert.equal(payload.text.format.schema.properties.lines.minItems, 8);
      return provider(score);
    },
  });
  const status = await (await get('/api/status')).json();
  assert.equal(status.enabled, true);
  assert.equal(status.model, 'mock-model');
  assert.ok(!JSON.stringify(status).includes(env.OPENAI_API_KEY));
  const response = await send({ ...brief, recording: 'do not send' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), score);
  assert.equal(calls, 1);
});

test('block foreign origins and malformed briefs before calling the provider', async (t) => {
  let called = false;
  const { send } = await local(t, {
    request: () => {
      called = true;
    },
  });
  for (const change of [
    { high: 4 },
    { low: -1 },
    { difficulty: 'other' },
    { bpm: 141 },
    { style: 'bad' },
    { prompt: 123 },
    { focus: ['test'] },
    { prompt: 'x'.repeat(2001) },
  ])
    assert.equal((await send({ ...brief, ...change })).status, 400);
  assert.equal((await send('{')).status, 400);
  assert.equal((await send('x'.repeat(20000))).status, 413);
  assert.equal((await send(brief, { Origin: 'https://example.org' })).status, 403);
  assert.equal((await send(brief, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal(called, false);
});

test('invalid scores, refusal and upstream errors stay private', async (t) => {
  const replies = [
    provider({ ...score, lines: Array(8).fill({ ...line, melody: [1, 2, 3, 4, 5, 99] }) }),
    provider({ ...score, title: '<img>' }),
    provider({ ...score, lines: [line] }),
    Response.json({ output: [{ content: [{ type: 'refusal', refusal: env.OPENAI_API_KEY }] }] }),
    new Response(env.OPENAI_API_KEY, { status: 401 }),
    new Response(env.OPENAI_API_KEY, { status: 429 }),
  ];
  const { send } = await local(t, { request: () => replies.shift() });
  for (const status of [502, 502, 502, 422, 502, 429]) {
    const response = await send(brief);
    assert.equal(response.status, status);
    assert.ok(!(await response.json()).error.includes(env.OPENAI_API_KEY));
  }
});

test('a timed-out composition releases the busy flag', async (t) => {
  let calls = 0;
  const { send } = await local(t, {
    timeoutMs: 30,
    request: async (_, { signal }) => {
      if (++calls > 1) return provider(score);
      await once(signal, 'abort');
      throw signal.reason;
    },
  });
  assert.equal((await send(brief)).status, 504);
  assert.equal((await send(brief)).status, 200);
});
