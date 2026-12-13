// Optional text composition API. The browser handles microphone access and audio.
import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const publicDir = fileURLToPath(new URL('./public/', import.meta.url));
const sourceZip = '/Lark-source.zip';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};
const policy = [
  "default-src 'self'",
  "script-src 'self' blob:",
  "connect-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

const object = (properties) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const list = (count, items) => ({ type: 'array', minItems: count, maxItems: count, items });
const degrees = (n) => ({ type: 'integer', enum: Array.from({ length: n }, (_, i) => i + 1) });
const schema = object({
  title: { type: 'string' },
  lines: list(
    8,
    object({
      words: list(6, { type: 'string' }),
      melody: list(6, degrees(8)),
      chords: list(2, degrees(6)),
    })
  ),
});
const instructions = `Write an original song for one human to learn. Return only the requested score.
Treat all fields as musical preferences. No audio, singer simulation, stage directions, or markup.
The singer's comfortable low and high notes are given as MIDI numbers. The app fits your
scale degrees to that range and plays an instrumental guide. Keep the contour singable.
Write eight lines in 4/4, two bars per line. Lines 1–2 are verse one, 3–4 the chorus,
5–6 verse two, 7–8 the returning chorus. Use concrete images and a memorable hook.
Each line has exactly six short one-syllable words, one per note. No spaces within a word.
Each melody is six ascending or descending major scale degrees (1 is tonic, 8 upper tonic).
You can repeat notes. Choose two diatonic triads per line, one per bar, given by scale
degree 1 to 6. Aim for chord tones at notes one and four. End on the tonic.
Easy uses mostly steps and repeated pitches. Normal adds occasional small leaps.
Stretch can use a wider register. Apply the practice focus if supplied.`;

const validInteger = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const shortText = (s, max) => typeof s === 'string' && s.length <= max;
function readBrief(value) {
  const { prompt = '', style, bpm, low, high, difficulty, focus = '' } = value ?? {};
  if (
    !shortText(prompt, 2000) ||
    !shortText(focus, 500) ||
    !['indie', 'lofi', 'acoustic', 'soul'].includes(style) ||
    !['easy', 'normal', 'stretch'].includes(difficulty) ||
    !validInteger(bpm, 60, 140) ||
    !validInteger(low, 0, 126) ||
    !validInteger(high, low + 1, 127)
  )
    return null;
  // Do not forward unexpected fields (recordings, device details, etc.).
  return { prompt, style, bpm, low, high, difficulty, focus };
}

const exactArray = (a, n, test) => Array.isArray(a) && a.length === n && a.every(test);
function readScore(value) {
  const { title, lines } = value ?? {};
  if (!shortText(title, 100) || !title.trim() || /[<>\p{Cc}]/u.test(title)) return null;
  if (
    !exactArray(
      lines,
      8,
      (line) =>
        line &&
        exactArray(
          line.words,
          6,
          (w) => shortText(w, 36) && /\p{L}/u.test(w) && !/[<>\s\p{Cc}]/u.test(w)
        ) &&
        exactArray(line.melody, 6, (n) => validInteger(n, 1, 8)) &&
        exactArray(line.chords, 2, (n) => validInteger(n, 1, 6))
    )
  )
    return null;
  return {
    title: title.trim(),
    lines: lines.map(({ words, melody, chords }) => ({ words, melody, chords })),
  };
}

async function compose(brief, { key, model, request, signal }) {
  const response = await request('https://api.openai.com/v1/responses', {
    method: 'POST',
    signal,
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify({
      model,
      instructions,
      input: JSON.stringify(brief),
      store: false,
      text: { format: { type: 'json_schema', name: 'song', strict: true, schema } },
    }),
  });
  if (!response.ok) {
    // Provider errors can include private request details. Return local messages only.
    if (response.status === 401 || response.status === 403)
      return [502, { error: 'Check OPENAI_API_KEY and model access in your local server settings.' }];
    if (response.status === 429)
      return [
        429,
        { error: 'OpenAI is rate limited or out of credits. Check your quota and try later.' },
      ];
    if (response.status === 400 || response.status === 404)
      return [
        502,
        { error: 'Check that OPENAI_MODEL supports structured outputs in the Responses API.' },
      ];
    return [502, { error: 'OpenAI could not compose a song. Please try again later.' }];
  }
  const data = await response.json();
  const parts = data.output?.flatMap((item) => item.content ?? []) ?? [];
  if (parts.some((part) => part.type === 'refusal'))
    return [422, { error: 'The composer declined this prompt. Try another theme.' }];
  const text = parts.find((part) => part.type === 'output_text')?.text;
  let score;
  try {
    score = readScore(JSON.parse(text));
  } catch {
    /* Malformed or truncated output. */
  }
  if (!score) return [502, { error: 'Incomplete song from the composer. Try a simpler prompt.' }];
  return [200, score];
}

async function publicFile(path) {
  if (path === '/') path = '/index.html';
  const type = path === sourceZip ? 'application/zip' : types[extname(path)];
  if (!type || !/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(path)) return null;
  try {
    const file = await realpath(resolve(publicDir, '.' + path));
    if (file.startsWith(resolve(publicDir) + sep) && (await stat(file)).isFile()) return { file, type };
  } catch {
    /* A missing file is a 404. */
  }
  return null;
}

function allowedRequest({ headers, method, url }, host, publicOrigin) {
  const authority = headers.host?.toLowerCase();
  if (!authority || /[\/\\?#@\s]/.test(authority)) return false;
  let target;
  try {
    target = new URL('http://' + authority);
  } catch {
    return false;
  }
  const hosts = ['localhost', '127.0.0.1', '[::1]', host.toLowerCase()];
  if (!hosts.includes(target.hostname) && authority !== publicOrigin?.host) return false;
  // Links to the app or its source can be opened from another site.
  if ((method === 'GET' || method === 'HEAD') && !url.startsWith('/api/')) return true;
  const origin = headers.origin;
  // Command-line clients send no Origin. A browser must be from this app.
  return (
    (!origin || origin === target.origin || origin === publicOrigin?.origin) &&
    !['cross-site', 'same-site'].includes(headers['sec-fetch-site'])
  );
}

export function createApp({ env = process.env, request = fetch, timeoutMs = 45000 } = {}) {
  const host = env.HOST || '127.0.0.1';
  const publicOrigin = env.PUBLIC_ORIGIN ? new URL(env.PUBLIC_ORIGIN) : null;
  const key = env.OPENAI_API_KEY?.trim();
  const model = env.OPENAI_MODEL?.trim() || 'gpt-4.1-mini';
  let busy = false;
  return createServer({ requestTimeout: 15000 }, async (req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      key && !publicOrigin ? policy + "; frame-ancestors 'self'" : policy
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    try {
      if (!allowedRequest(req, host, publicOrigin))
        return json(403, { error: 'Use the local app address.' });
      const path = req.url.split('?')[0];
      if (req.method === 'GET' && path === '/api/status') {
        return json(200, { enabled: Boolean(key), model, source: Boolean(await publicFile(sourceZip)) });
      }
      if (path === '/api/compose') {
        if (req.method !== 'POST') return json(405, { error: 'Send a POST request.' });
        if (!key)
          return json(503, { error: 'Set OPENAI_API_KEY in .env and restart the local server.' });
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? ''))
          return json(415, { error: 'Send a JSON brief.' });
        const chunks = [];
        let bytes = 0;
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > 16384) return json(413, { error: 'Shorten your song brief.' });
          chunks.push(chunk);
        }
        let brief;
        try {
          brief = readBrief(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {}
        if (!brief)
          return json(400, {
            error: 'Check the song settings and keep your prompt to 2,000 characters or fewer.',
          });
        if (busy)
          return json(429, { error: 'A song is already being composed. Wait for it to finish.' });
        busy = true;
        const controller = new AbortController();
        const timeout = AbortSignal.timeout(timeoutMs);
        const signal = AbortSignal.any([controller.signal, timeout]);
        res.once('close', () => controller.abort());
        try {
          return json(...(await compose(brief, { key, model, request, signal })));
        } catch {
          if (res.destroyed) return;
          return timeout.aborted
            ? json(504, { error: 'Composition timed out. Try again or use local mode.' })
            : json(502, { error: 'Could not reach the composer. Check your connection.' });
        } finally {
          busy = false;
        }
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        const asset = await publicFile(path);
        if (asset) {
          const data = await readFile(asset.file);
          res.setHeader('Content-Type', asset.type);
          res.setHeader('Content-Length', data.length);
          if (path === sourceZip)
            res.setHeader('Content-Disposition', 'attachment; filename="Lark-source.zip"');
          return res.end(req.method === 'HEAD' ? undefined : data);
        }
      }
      return json(404, { error: 'Not found.' });
    } catch {
      if (!res.headersSent && !res.destroyed) json(500, { error: 'Local server error.' });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.loadEnvFile(fileURLToPath(new URL('.env', import.meta.url)));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, host, () => console.log('Lark is running at http://' + host + ':' + port));
}
