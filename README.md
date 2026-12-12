# Level One

Choose a learning goal and walk through Chiang Mai. Practise with Mali at the night market, then try the skill again with a barista at the riverside café. Your answer to Mali changes the café challenge. The mountain temple is a landmark.

![Chiang Mai adventure map](assets/chiang-mai.png)

## Run locally

Use Node.js 22.16 or later and npm. Start from the repository root.

```sh
npm ci
npm run typecheck
npm test
PORT=3219 npm start
```

Open [Level One](http://127.0.0.1:3219/) in a WebGL2 browser. `npm start` builds the local scene before starting the loopback server. If you run `node server.mjs` directly, run `npm run build:3d` first. The scene, speech, saved progress and [credited café model](assets/cafe/CREDITS.md) use the same origin.

1. **3D walk** starts with “I'm trying to learn to say no” filled in. Click **Plan my route** once or edit the goal first. Read the example, check **Sources** on a researched lesson and choose **Got it**. Without provider keys you get a labelled sample.
2. Hold **W** to reach Mali at the red stall. Press **E** at the counter. Use **WASD** or the arrow keys to walk and drag to look around.
3. Try “I wish I could, but unfortunately I can’t.” **Coach** explains how the opening softens the answer and shows the lesson principle with its source when available. Reply “No, I cannot take the shift tonight.” The green **Why it worked** panel explains the result. The market lesson fills **Learn**, **Practise** and **Apply** to **3/3**. The journey moves from **0/2** to **1/2**.
4. Press **Esc** and follow the gold arrows right, then forward to the café. Press **E** and read **Your goal**. Say “No, I can’t help close tonight.” **Journey Complete!** shows **2/2** and the arrows disappear. Press **Esc** to walk or choose **New goal**.

Each character can push back once on a vague refusal. After three unresolved replies, read the coach’s example and choose **Try again**. Hints and failed requests do not use turns. See the [three-minute rehearsal guide](docs/3d-demo.md) for the live walkthrough.

The **2D map** option opens the illustrated route. If WebGL2 or the bundle is unavailable, the same adventure continues there. Choose **Meet Mali** to start the exchange. Without a confirmed save, keep the tab open.

## Optional services

Set variables in the server environment or in an untracked `.env.local` using [.env.example](.env.example). Restart after changes. Keep keys out of Git and browser code. Live requests can use provider credits.

| Variable | Purpose |
| --- | --- |
| `PORT` | Local game port, default 3219. |
| `XAI_API_KEY`, `XAI_MODEL` | Grok credentials and optional shared model override. Missing or failed planning starts the sample. |
| `XAI_PLANNER_MODEL` | Overrides the model for the Exa-informed lesson and roadmap. Defaults to `grok-4.7`. |
| `XAI_DIALOGUE_MODEL` | Overrides the model for Mali, coach hints and the barista. Defaults to `grok-4.5` with minimal reasoning effort for short spoken turns. |
| `EXA_API_KEY` | Researches an approved topic before live planning and supplies source links when available. The raw goal stays out of search. |
| `WHISPER_MODEL_PATH` | Absolute path to a local whisper.cpp model with English support, such as `ggml-base.en.bin`. Install `ffmpeg` and `whisper-cli` on the server’s `PATH`. |
| `WHISPER_SERVER_PORT` | Optional local whisper.cpp server port. When set, this takes priority over per-turn `whisper-cli`. Both paths use `ffmpeg`. |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Enables Scribe v2 and spoken NPC replies. Mali defaults to Sarah. |
| `STT_PROVIDER` | Set to `whisper` to keep transcription local while retaining ElevenLabs playback. |
| `ELEVENLABS_BARISTA_VOICE_ID` | Optional café voice. The barista defaults to Brian. A duplicate voice setting falls back to a distinct voice. |
| `CONVEX_URL` | Development deployment URL for saving and restoring the public map. |

Each route uses its specific override first, then `XAI_MODEL`, then its default. Blank values are ignored. For the live demo set `XAI_PLANNER_MODEL=grok-4.20-0309-non-reasoning` and `XAI_DIALOGUE_MODEL=grok-4.5`. Check the lesson examples and cited sources before presenting.

For voice, allow microphone access in a browser with WebM recording. Hold **Option (⌥)** on Mac or **Alt** on other keyboards, wait for **Listening**, speak, then release within 12 seconds to send. The shortcut works with the reply field focused. Space types normally. You can also hold the microphone button or type a reply. Server timings report event names and elapsed milliseconds only.

With an ElevenLabs key, the server sends the recorded turn to Scribe v2 for automatic language detection, including English and German. Standard provider processing may retain recordings. The game saves neither audio nor transcripts. If the key is absent, Scribe fails or the request takes over one second, the server uses local Whisper when configured. Set `STT_PROVIDER=whisper` before starting the server to bypass cloud transcription.

### Keep Whisper loaded for live voice

In a separate terminal, set `WHISPER_MODEL_PATH` to your local model. Start `whisper-server` on a free loopback port. This command keeps provider keys out of the child process and discards the server's transcript output.

```sh
env -i PATH="$PATH" HOME="$HOME" whisper-server -m "$WHISPER_MODEL_PATH" \
  --host 127.0.0.1 --port 3338 -l en -nt -sns -bs 5 -bo 5 >/dev/null 2>&1
```

Check `curl -fsS http://127.0.0.1:3338/health`, then start the game with `WHISPER_SERVER_PORT=3338 npm start`. The app sends bounded mono WAV data in memory to that loopback port, refuses redirects and gives inference three seconds. If the server is down, typing remains available. Stop it with Ctrl-C and unset `WHISPER_SERVER_PORT` to return to the CLI.

For persistence, run `npx convex dev` from this checkout in a second terminal. Choose a development deployment, wait for the functions in `convex/` and set `CONVEX_URL` on the server. Keep the backend running. Convex saves the market win and revised café objective without dialogue, audio or private criteria. The browser keeps the resume ID and a separate café completion marker for this tab. After a confirmed save, reload the same tab to restore **2/2**. A fresh tab with only the market save resumes at **1/2**.

## Classic

Choose [Classic](http://127.0.0.1:3219/#classic) and **Zum Markt** for the scripted German negotiation. After the deal, select **Was habe ich gelernt?** and then **Praxisfall mit Exa**. Only the explicit practice action requests a German case. The fixed query contains no player data, and the server caches the first successful case until restart.
