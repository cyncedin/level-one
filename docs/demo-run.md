# Three-minute pitch rehearsal

12 December 2026 · [Issue #16](https://github.com/cyncedin/level-one/issues/16) · [Integrated origin/main `35c20cf3a8731e93209b4f4eebebb9ba49f02d7c`](https://github.com/cyncedin/level-one/commit/35c20cf3a8731e93209b4f4eebebb9ba49f02d7c)

**Use the refusal route with captions on and the typed sample ready.** All three live runs finished within 160 seconds. Four of six replies beat the 2.5-second audio target. A human still needs to confirm microphone pickup, room audio and pacing.

## Before the pitch

1. Follow [Run locally](../README.md#run-locally). Start local Convex and set its development URL. Use the private server environment, local Whisper, `PORT=3219` and **`XAI_MODEL=grok-4.20-0309-non-reasoning`**. The default model timed out in preflight.
2. If 3218 is free, run a standby with `PORT=3218 node server.mjs` in a clean shell with only the local Convex URL configured. Within 30 minutes of the pitch, plan the saying-no sample in a spare tab and leave **Meet Mali** visible. Idle adventures expire. If there is no spare port and preflight fails, start keyless on 3219 instead.
3. Test mic permission and hold Space outside the input. Listen from the back of the room, check projector readability, confirm a saved reload and time one human delivery. Start with **New goal** to clear old resume state.

## English stage cues

| By | Action and speaking cue |
| --- | --- |
| 0:35 | Enter “I want to get better at saying no” → **Plan my route**. Show Market, Café and Temple. Only the market is playable. Say when this is a **Sample adventure**. Choose **Meet Mali**. |
| 1:25 | You have dinner plans. Try “Maybe”. Mali still needs an answer. Use **Ask coach** once, then “I can’t take the shift tonight”. Release within 12 seconds each time. |
| 1:50 | Show **You said** and **What changed** before refreshing. Mali can call her sister. Point to the revised café objective. A hint or retry gives more guidance. |
| 2:20 | After a confirmed save, refresh on the same origin. Show **1 / 3**, the cup and the revised café. Only the map comes back. Explain that a clear first refusal adds pressure. |
| 2:40 | Choose **New goal**. Leave the empty field visible and ask “What would you like to practice?” Reserve the remaining 20 seconds. |

### Fallback decisions

- **Route or dialogue** — If there is no usable map by 0:20, switch to the prepared sample and identify it. For a failed turn or hint, try **Retry** once. If still stuck by 1:05, switch to the sample, choose **Meet Mali**, type “Maybe”, use **Ask coach**, then type the refusal. Skip Classic and extra goals during the pitch.
- **Mic or sound** — On denial or failed transcription, type the line once. If a caption is visible but sound is late at 2.5 s, select **Mute** and read it aloud. Do not resend a turn for sound.
- **Save or asset** — A fresh completion sets the browser resume ID only after `saved: true`. There is no positive save badge. On “Progress not saved”, a storage warning or any doubt, keep the result open and skip refresh. If the 3D cup is missing, point to the café text and ☕.

## Measured runs

These automated runs used Node 24.22.3 and Chromium 152 at 1280 × 800 on `http://localhost:3219`. The clock ran from goal entry through the closing question, including muted synthetic English narration played in real time, requests, a Node restart and a browser refresh. Times below are elapsed **seconds**. The three stops appeared by 8.39 s in every run. “Evidence” includes showing the quote, consequence and changed café. “Alternative” marks the end of the harder-branch explanation.

| Path | Market | Hint | Refusal accepted | Evidence | Restored | Cup | Alternative | Finish |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Live 1 | 20.49 | 48.07 | 60.72 | 80.03 | 87.78 | 88.24 | 104.78 | 115.25 |
| Live 2 | 20.49 | 48.27 | 60.77 | 79.39 | 87.12 | 87.57 | 104.11 | 114.58 |
| Live 3 | 20.50 | 48.65 | 61.60 | 80.28 | 87.98 | 88.42 | 104.97 | 115.43 |
| Typed | 21.18 | 39.23 | 52.44 | 69.23 | 76.95 | 77.40 | 95.69 | 106.16 |
| Mic denied | 21.18 | 39.59 | 52.79 | 69.59 | 77.33 | 77.75 | 96.05 | 106.51 |
| No transcription | 21.18 | 40.39 | 53.60 | 70.39 | 78.11 | 78.53 | 96.83 | 107.30 |

**Live 1–3** each used Exa research (one source), Grok planning, dialogue and coaching, local ffmpeg and Whisper large-v3-turbo, ElevenLabs and local Convex. **The three offline runs** used the keyless built-in sample, typed replies, captions and real local Convex. The second keyless run simulated permission denial. The third sent synthetic WebM to an unconfigured transcriber. No speech played on the keyless runs, so release-to-audio is unavailable for all three.

Before each refresh the app returned `saved: true`, the browser retained the corresponding ID, and an independent Convex read found exactly one public record for that adventure, with only the market complete. Restarting Node cleared the in-memory copies. Reload restored the same ID, title and three cards without dialogue or evidence. The local cup and pastry rendered with credit. Hosted Convex was not exercised.

### Live audio

A simulated mic fed synthetic English speech to the browser’s real WebM recorder. Timing ran from Space release to the first non-silent audio block from the app’s player (256 samples, absolute amplitude above 0.001, measured before the muted output). It includes capture finalization, upload, Whisper, Grok, the Convex write on the final turn, ElevenLabs, the full MP3 download and playback startup. Exa runs earlier during planning.

All values are **milliseconds**. Pairs give the vague reply / clear refusal. Request columns use browser durations. Parentheses give the server’s wait for Exa response headers within route planning. **Bold** marks a miss against the strict 2,500 ms target.

| Live run | Route (Exa) | Hint | Transcription | Turn | Speech | Release to audio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 4847 (415) | 666 | 684 / 743 | 1385 / 1017 | 319 / 1252 | 2444 / **3061** |
| 2 | 3920 (472) | 1289 | 674 / 714 | 1030 / 895 | 280 / 336 | 2046 / 1975 |
| 3 | 4503 (870) | 750 | 737 / 1054 | 1632 / 1001 | 309 / 299 | **2736** / 2443 |

On the slowest reply the result appeared 1.77 s after release, before the audio at 3.061 s. The speech request took 1,252 ms on that turn. In run 3 the vague reply spent 1,632 ms on the turn request alone.

### Preflight with the default model

`grok-4.7` hit the 15-second planning timeout despite Exa HTTP 200 ([#4](https://github.com/cyncedin/level-one/issues/4)). A separate **mixed** run took 132.77 s with sample dialogue, live Whisper, ElevenLabs and local Convex. Opening speech returned 429, leaving the caption visible. Subsequent release-to-audio times were about 1.05 and 1.06 s. That run included a pause to account for the missing opening in the timing probe and is excluded from the live table.

## Branches and failure checks

| Path | What happened |
| --- | --- |
| **Live and sample** · café | An immediate live refusal produced a higher-pressure request. The sample gave **The last bus** (resist a second ask) on the first try and **One more hour?** (clear no, short reason) after the hint and retry. Both paths stopped at 1 / 3. |
| **Live, then cached** · Classic | **Classic** → **Zum Markt** → ask what matters → offer 600 baht with pickup at eight → **Was habe ich gelernt?** → **Praxisfall mit Exa**. Only the last click sent `POST /api/negotiation-case` with `X-Level-One: practice`. The first request took 1,562 ms and showed the conflict. **Einigung aufdecken** revealed the agreement and one HTTPS source. Replaying returned the identical case in 2 ms with one upstream search total. |
| **Unavailable or mocked** · Classic | No key returned 503. An injected Exa error returned 502 with **Erneut versuchen**. The message stayed visible and **Karte** returned to 1 / 3 in both cases. |
| **Live planning, failed turns** · [#5](https://github.com/cyncedin/level-one/issues/5) | “Calculate a 25% discount” produced `solve` and “Explain how rain forms” produced `explain`, both with sources. Grok returned 200 but the game returned 503 on turns. Two diagnostic attempts failed at [line validation](../lib/dialogue.mjs#L47), including the [success reply](../lib/dialogue.mjs#L96) on an ice-melting explanation. A separate `grok-4.3` discount attempt planned in 11.94 s and returned 503 on the turn after 12.41 s. The scene and **Retry** remained, with no saved progress. Avoid promising live completion of these goals. |
| **Mocked** · research and solve | A rejected Exa search passed zero notes to an injected planner. The solve route had no sources. A bare price kept it open. Explaining that 25% of 800 saves 200 and leaves 600 due completed it once, saving **A quarter off** to local Convex. With both research and planning forced to fail, the labelled refusal sample still played. With no Grok key, even a discount goal opened that sample. |
| **Mocked mic, unavailable audio** · [#8](https://github.com/cyncedin/level-one/issues/8), [#9](https://github.com/cyncedin/level-one/issues/9) | Releasing before permission resolved returned to idle without a notice. Holding through the denial offered typing. Unconfigured transcription and speech each returned 503. Captions and typing remained available. The failed mic attempts sent no turn. Physical input, speaker delay and room acoustics remain unmeasured. |
| **Unavailable save, simulated lost response** | An unreachable local Convex endpoint left the result and warning visible with no resume ID or database row. Dropping a completion response and clicking **Retry** returned the identical result with and without a working store. With storage there was one record. Concurrent duplicate requests also matched on the 3218 standby. A new request after completion returned 409. |
| **Mocked asset failures** | Blocking the local pair loaded the credited standalone cup. Blocking both GLBs removed the viewer, leaving the ☕, objective, evidence and **New goal** usable at 1 / 3. |

No failure drill produced a blank scene or a second completed stop. The temporary game servers, Convex backend and dashboard were stopped after rehearsal. No store submission or public deployment was made.
