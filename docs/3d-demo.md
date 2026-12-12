# Level One · Three-minute 3D rehearsal

Open [Level One](http://127.0.0.1:3219/) in Chrome. If a saved journey opens, select **New goal**. Keep **3D walk** selected. Mali’s default voice is Sarah. The barista’s is Brian.

## Stage cues

| Clock | Action | What to show |
| --- | --- | --- |
| 0:00–0:20 | Click **Plan my route** once. The goal is already “I'm trying to learn to say no”. | Open **Sources** under **Researched**. Sample and Unverified lessons cannot demonstrate live research. |
| 0:20–0:45 | Explain how a definite answer lets a friend book a ride. Choose **Got it**. Hold **W** to the red stall and press **E**. | The worked example is about a ride. Mali asks for shift cover. **Learn** fills to **1/3**. The journey starts at **0/2**. |
| 0:45–1:15 | Hold **Option (⌥)** until **Listening…**. Say “I wish I could, but unfortunately I can’t.” Release to send. | Mali can push back once. **Coach** identifies how “I wish I could” and “unfortunately” bury the decision. Show the cited principle beside the feedback. **Practise** fills to **2/3**. **Ask coach** adds no credit. |
| 1:15–1:40 | Hold Option again for “No, I cannot take the shift tonight.” | The green **Why it worked** panel shows why Mali can arrange cover. Show the quote, consequence and revised café challenge. **Apply** completes the market lesson at **3/3**. The journey reaches **1/2**. |
| 1:40–2:20 | Press **Esc**. Follow the gold arrows with **D** for about five seconds, then **W** between the tables. Press **E**. Read **Your goal** and say “No, I can’t help close tonight.” | The barista accepts the decision. Coach updates for this reply. **Practice complete** and **Journey Complete!** appear, the gold arrows disappear and the journey reaches **2/2**. |
| 2:20–2:40 | Press **Esc**. After a confirmed save, reload the same tab. | Convex restores the market win and revised café objective. This tab’s café marker restores **2/2**. The quote and conversation stay out of the save. |
| 2:40–3:00 | Leave time for network delays or choose **New goal**. | A new goal resets both counters. If the game says **Not saved**, keep the current session open. |

**Recovery.** Option (Alt) works with the cursor in the reply field. Space types normally. Wait through **Transcribing…** and **Thinking…** before recording again. You can hold the mic button or type. Captions remain available if playback fails. With WebGL2 unavailable, choose **Meet Mali** in the 2D fallback.

Each character can push back once on a vague refusal. After two unsuccessful replies, **Final try** appears. A third unresolved reply pauses the conversation without awarding credit. Read the specific Coach example, such as “No, I can’t close tonight.” Choose **Try again** to restart that conversation. Hints, failed requests and greetings do not count.

## Rehearsal evidence · 12 December 2026

**Physical audio and finish.** Both NPCs heard English and answered through the laptop speakers on `1efa769` at 14:22 ICT. On `02eed93`, Space entered text in the focused field and the barista kept asking questions. Panagiotis confirmed Option worked after the hotkey fix. At 15:06 ICT he confirmed distinct voices and a clear **2/2** finish after the barista challenged a hesitant reply once and accepted a firm refusal.

**Production rehearsal.** Chrome 159 used synthetic English speech through MediaRecorder, live Exa, Grok 4.20 planning, Grok 4.5 dialogue, Scribe v2, ElevenLabs playback and local Convex. The automated first reply was “Maybe.” The researched lesson cited [Mayo Clinic on assertiveness](https://www.mayoclinic.org/healthy-lifestyle/stress-management/in-depth/assertive/art-20044644). The original targets are at least 30 fps, under 2.5 seconds to speech and at most 160 seconds through a cold restore.

| Build | Automated checks | Walking | Option release to audio, ms (Mali attempt / refusal / café turns) | Start through cold restore | Outcome |
| --- | --- | --- | --- | --- | --- |
| `69c6f6b` | 309 passed including Chrome | 30 fps | 3,531 / 4,165 / 5,032 / 5,430 | 72.062 s | The barista pushed back once on “I wish I could” and accepted the next direct answer. The cited Coach panel updated on all four turns. Both stops and restore passed. Speech exceeded 2.5 s. Rust stayed open on the first answer. |
| `471cf54` | 307 passed including Chrome | 30 fps | 4,249 / 4,130 / 4,764 | 59.462 s | Both stops and same-tab restore succeeded. All three replies missed the speech target. The fresh rust lesson stayed in `playing` after the first typed answer. |

**Live courtesy check on `8cfb8fe`.** A separate synthetic text run on port 3219 used the cited principle of direct, respectful communication. Both characters pushed back once on “Oh I wish I could, but unfortunately I can't.” Mali accepted “Thanks, but no.” The barista accepted “Danke, aber nein.” Both stopped without another question. No sample lines appeared on this run.

**Known limits.** An earlier courtesy check reached the café’s 4.5-second provider limit and used labelled sample lines. The four spoken turns in the `69c6f6b` walkthrough used live dialogue. The live rehearsal keeps the original speech and secondary rust checks. Either can fail after a successful two-stop walk and save.

### Historical baselines

These earlier builds used different speech settings or route counters. Times below follow the same three-reply order.

| Build | Configuration and result |
| --- | --- |
| `6c4ac4c` | Non-reasoning Grok 4.20 for planning and dialogue, local Whisper and Chris at the café. 242 tests passed. Walking held 60 fps. Replies took 1.631 / 1.714 / 1.497 s, with a cold restore at 51.348 s. |
| `02eed93` | Grok 4.5 dialogue and Scribe. 262 tests passed. Walking held 60 fps. Replies took 5.566 / 7.214 / 4.731 s. Cold restore took 66.766 s. The rust answer earned a first-try win at 78.952 s. |
| `24f75d0` | 264 tests passed. The browser showed the café objective and disabled input on completion. English and German refusals and a worked discount comparison ended the café exercise. |

Earlier Chrome checks covered blocked movement at the counter, missing models, a denied mic, speech outages, a delayed hint, unavailable WebGL2 and retry after a planning timeout. A local-only win displayed a warning. Only a confirmed market save could restore the revised map after a server restart.

## Repeat the checks

Run from the repository root with Node 22.16+, `ffmpeg` and a WebGL2-capable Chrome. Build before the browser suite. These tests use the real entry and keyboard input. They run without provider keys.

```sh
npm ci
npm run build:3d
npm run typecheck
npm run smoke:3d
export DEMO_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
ENGINE_CHROME="$DEMO_CHROME" LESSON_CHROME="$DEMO_CHROME" \
  WALK_CHROME="$DEMO_CHROME" WORLD_CHROME="$DEMO_CHROME" npm test
```

For a live rehearsal use macOS with Samantha installed, local Whisper and Convex services running and an untracked server file with the provider credentials. Mali defaults to Sarah and the barista to Brian. This consumes provider credits and saves anonymous demo progress. The driver gives the file only to the game server. It starts on a free loopback port, restarts its own process on that port and closes it on exit.

```sh
unset XAI_MODEL STT_PROVIDER
CONVEX_URL=http://127.0.0.1:3226 WHISPER_SERVER_PORT=3348 \
  XAI_DIALOGUE_MODEL=grok-4.5 \
  XAI_PLANNER_MODEL=grok-4.20-0309-non-reasoning \
  node scripts/check-3d.mjs --live .env.local
```

The script starts with “Maybe” and a direct refusal at the market. At the café it now checks “Oh, I wish I could, but unfortunately I can’t” before the direct answer. It also walks back to Mali for a typed, first-try rust explanation after the timed portion. Timing starts before loading the game. The walk counts animation-frame intervals while movement keys are held. Speech timing starts at Option release and stops on the first animation frame where a decoded playback sample exceeds 0.01 in absolute amplitude. It includes WebM capture finalization, transcription, dialogue, synthesis, buffering and decoding. The meter runs before physical speaker output, with about one frame of sampling uncertainty. No player recordings, browser trace or transcript is written to the repository.
