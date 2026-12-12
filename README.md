# Level One

Turn a learning goal into a three-stop route through Chiang Mai. Roleplay, explain an idea or solve a problem with Mali at the night market. Your words change the café preview. The temple is a preview too.

![Chiang Mai adventure map](assets/chiang-mai.png)

## Run locally

Use Node.js 22.16 or later and npm. Start from the repository root.

```sh
npm ci
npm test
PORT=3219 node --env-file-if-exists=.env.local server.mjs
```

Open [Level One](http://127.0.0.1:3219/). You can also use `PORT=3219 npm start`. The server binds to loopback and serves the UI, audio routes, progress, illustrated map and [credited café model](assets/cafe/CREDITS.md) from one origin. Port 3218 stays free for the original demo. Tests use local HTTP and fake providers.

No keys are needed to play. Choose **I want to get better at saying no**, **Plan my route**, then **Meet Mali**. In the labelled **Sample adventure**, try “Maybe”, **Ask coach**, then “I can’t take the shift tonight”. The result shows your words, the consequence and a revised café mission. Without a confirmed save, keep the tab open.

## Optional services

Set variables in the server environment or in an untracked `.env.local` using [.env.example](.env.example). Restart after changes. Keep keys out of Git and browser code. Live requests can use provider credits.

| Variable | Purpose |
| --- | --- |
| `PORT` | Local game port, default 3219. |
| `XAI_API_KEY`, `XAI_MODEL` | Grok credentials and optional shared model override. Missing or failed planning starts the sample. |
| `XAI_PLANNER_MODEL` | Overrides the model for the Exa-informed lesson and roadmap. Defaults to `grok-4.7`. |
| `XAI_DIALOGUE_MODEL` | Overrides the model for Mali, coach hints and the barista. Defaults to `grok-4.20-0309-non-reasoning`. |
| `EXA_API_KEY` | Researches an approved topic before live planning and supplies source links when available. The raw goal stays out of search. |
| `WHISPER_MODEL_PATH` | Absolute path to a local whisper.cpp model with English support, such as `ggml-base.en.bin`. Install `ffmpeg` and `whisper-cli` on the server’s `PATH`. |
| `WHISPER_SERVER_PORT` | Optional local whisper.cpp server port. When set, this takes priority over per-turn `whisper-cli`. Both paths use `ffmpeg`. |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Plays Mali’s approved lines. The voice override is optional. Sarah is the default English voice. |
| `CONVEX_URL` | Development deployment URL for saving and restoring the public map. |

Each route uses its specific override first, then `XAI_MODEL`, then its default. Blank values are ignored. To try the faster model for roadmap generation too, set `XAI_PLANNER_MODEL=grok-4.20-0309-non-reasoning` and check the lesson examples and cited sources before presenting.

For voice, use a browser with WebM recording and allow microphone access. Press and hold the microphone button or Space outside the text field, then release within 12 seconds. Typing and captions work without audio. Server timings report event names and elapsed milliseconds only.

### Keep Whisper loaded for live voice

In a separate terminal, set `WHISPER_MODEL_PATH` to your local model. Start `whisper-server` on a free loopback port. This command keeps provider keys out of the child process and discards the server's transcript output.

```sh
env -i PATH="$PATH" HOME="$HOME" whisper-server -m "$WHISPER_MODEL_PATH" \
  --host 127.0.0.1 --port 3338 -l en -nt -sns -bs 5 -bo 5 >/dev/null 2>&1
```

Check `curl -fsS http://127.0.0.1:3338/health`, then start the game with `WHISPER_SERVER_PORT=3338 npm start`. The app sends bounded mono WAV data in memory to that loopback port, refuses redirects and gives inference three seconds. If the server is down, typing remains available. Stop it with Ctrl-C and unset `WHISPER_SERVER_PORT` to return to the CLI.

For persistence, run `npx convex dev` in a second terminal from this checkout. Choose a development deployment and wait for the functions in `convex/` to be ready. Use the resulting `CONVEX_URL` in the server environment and keep a local backend running. After a confirmed save, refresh the same origin to restore the revised map. The browser stores only the adventure ID. Convex receives the public map without dialogue, audio or private criteria.

## Classic

Choose [Classic](http://127.0.0.1:3219/#classic) and **Zum Markt** for the scripted German negotiation. After the deal, select **Was habe ich gelernt?** and then **Praxisfall mit Exa**. Only the explicit practice action requests a German case. The fixed query contains no player data, and the server caches the first successful case until restart.
