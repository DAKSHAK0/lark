# Lark

*Software is dead? I still have to hit that high note.*

A personal singing studio for experimenting with songs that fit the person holding the microphone. Lark can write and play the music. Every sung note comes from you.

![Lark showing the Afterglow pitch guide and vocal range check](docs/studio.png)

## Start locally

Install [Node.js](https://nodejs.org/) 22.13 or newer. From the project folder run the following command.

```sh
node server.js
```

Open [127.0.0.1:3000](http://127.0.0.1:3000) in a recent Chromium browser. There are no packages to install. Use this server instead of opening index.html directly so the browser can load modules and request microphone access. Press Ctrl+C in the terminal to stop the server.

## First session

1. Put on wired headphones. Open **My voice → Start range check**. Hold an easy low note, accept it, then do the same with an easy high note. Stay comfortable. You can enter the notes manually. Save the range to fit the current melody and the songs in your library.
2. Play **Afterglow**. The pale bars show the notes to sing. Tap one to hear the note for a single word. Listen to the instrumental guide and hum along. Choose **Lyrics** to jump to a line. Turn on **Loop line** and change the speed to 0.75× for a slower pass.
3. Choose **Record** and sing after four clicks. The peach trace shows your microphone pitch. In loop mode, recording captures the selected line once. With looping off, recording starts at the beginning of the displayed line and runs to the end of the song or until you stop.
4. Try the suggested line again. Turn off **Guide melody** when ready to sing against just the backing. In **Progress → Review**, compare your voice alone with the mix. Download the mono voice WAV or stereo mix WAV.
5. Try **… → Rework song** to create a new version while keeping the previous one. Local mode keeps your words and varies the music. Use **Edit song** for precise changes. Each line has six sung words, six scale degrees and two chords. Short, single-syllable words work best.

**An experiment.** Record the same chorus twice, first with the guide and then without. Wait a day, sing it again without the guide and listen to both dry recordings. Use the same key, speed and line for a useful comparison.

## Two ways to write music

**Local.** Eight built-in lyric sets, twelve starting patterns, seeded melodic variations, four instrumental styles and three difficulty settings. The browser fits the melody into your range. Each song has two verses and a repeated chorus over 16 bars. At 88 BPM that's about 44 seconds. Local composition uses musical rules.

**Optional OpenAI API.** Copy `.env.example` to `.env` next to `server.js`. Set `OPENAI_API_KEY` in that private file, then restart the server. Choose **New song → OpenAI** to describe an idea. API usage is billed separately by the provider. The default model is `gpt-4.1-mini`. A replacement must support the Responses API with structured JSON output.

Try a prompt like this one.

> A quiet indie song about missing the last bus after a date. Keep the verse low, give the chorus a three-note rise, repeat the hook, and leave space to breathe.

After a take, you can include the coach's suggestion in your next prompt. Use **… → Rework song → OpenAI** to request a variation, for example “Keep the lyrics and chorus chords. Make the first two lines easier to sing.” The model returns structured music and words. The app validates the result, fits the notes to your range and plays the instruments locally. The voice track is never generated, cloned or tuned.

## Privacy and portability

- No login, analytics or cloud storage. Range checks discard the captured audio. Songs and settings live in browser local storage. Recordings and pitch details live in IndexedDB. Storage is tied to the site, browser and device. Clearing site data can remove all of it.
- To move a song from the preview to your computer, choose **… → Save song file** and then **Library → Import song** at the new address. The JSON file contains the musical score and settings. It omits recordings and the voice profile. Set the same range on both devices to reproduce the same key. Export takes separately as WAV files.
- In OpenAI mode the server sends the prompt, style, tempo, difficulty, low and high MIDI notes, and the practice tip if selected. Rework also sends the lyrics, notes and chords. No microphone audio or raw pitch trace is sent. API requests set `store: false`. Provider data policies still apply.
- Use the default loopback host with an API key. The server is designed for private use and has no account system. Never expose a keyed server directly to the internet.
- For GitHub, keep `.env` and any personal recordings out of commits. The included ignore rules cover secrets, audio and archives. Check staged files and remove personal scores or screenshots before publishing. Anyone running a copy supplies their own key.

## How the coach works

A local pitch detector estimates the fundamental frequency using a YIN-style difference function. The coach compares stable parts of each sung note with its target, counts missed passages and suggests a line to retry. It estimates how closely you followed this particular melody in the displayed octave. It cannot judge artistic quality, lyrics, technique or vocal health. Loud speakers, Bluetooth delays, background noise and harmonies can confuse the detector. If a take sounds late, increase delay compensation in Settings.

## Development

```sh
node --test
```

The tests use synthetic pitch signals and simulated API responses. No key or microphone is required. To verify the live API, set your own key and create a song with a short prompt.

| File | Purpose |
| --- | --- |
| `server.js` | Static server, server-side key, validation and OpenAI request |
| `public/songs.js` | Local motifs, rhythm, chord voicings and melody range fitting |
| `public/synth.js` | Keyboards, plucks, bass, percussion and instrumental guide |
| `public/player.js`, `public/voice.js` | Playback clock, microphone capture, pitch detection and scoring |
| `public/export.js` | WAV rendering and mixing |
| `public/project.js`, `public/storage.js` | Score files and local persistence |
| `public/app.js`, `public/visuals.js`, `public/art.js` | Studio controls, visual feedback and procedural cover art |

### Local API example

With a key configured, this request generates a score and may incur an API charge.

```sh
curl http://127.0.0.1:3000/api/compose \
  -H 'Content-Type: application/json' \
  -d '{"prompt":"A late train home, short phrases and a gentle hook","style":"soul","bpm":84,"low":55,"high":67,"difficulty":"easy"}'
```

The response is a title and eight lines. Each line has six words, six melody degrees from 1 to 8 and two diatonic chord degrees from 1 to 6. Try a different rhythm in `public/songs.js` or change the synth parts to create a different sound from the same score.

Manrope is bundled under the [SIL Open Font License](public/OFL.txt).
