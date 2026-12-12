# Level One · Three-minute 3D rehearsal

Rehearsed on 12 December 2026 in Chrome 159 on the demo laptop. This check starts at `/` with **3D walk** selected. Keep the earlier illustrated-map rehearsal separate.

## Stage cues

| Clock | Action | What to show |
| --- | --- | --- |
| 0:00–0:20 | Choose **I want to get better at saying no** and **Plan my route**. | Wait for the avatar. Open **Sources** under **Researched**. A sample or unverified lesson cannot demonstrate live research. |
| 0:20–0:45 | Explain how a clear answer lets someone make plans. Contrast a vague offer of a ride with a definite refusal that lets a friend book a taxi. Choose **Got it** and hold **W** until Mali’s prompt. Press **E**. | The example is about transport. Mali needs someone to cover a shift. Learn fills to **1/3**, with **0/3 stops**. |
| 0:45–1:40 | Hold **Option (⌥)** or the mic button. Wait for **Listening**, say “Maybe”, release and listen. Select **Ask coach**. Hold again for “No, I cannot take the shift tonight.” | Mali still needs to know whether to call her sister. Practise fills to **2/3**. The coach adds no credit. Show the confirmed quote, consequence and revised objective. Apply fills to **3/3**, with **1/3 stops**. |
| 1:40–2:20 | **Escape**, then follow the gold arrows. Hold **D** for about five seconds and **W** between the tables. Press **E** at the barista. Read **Your goal**, decline the closing request and check who will close. | The barista confirms the decision and the panel shows **Practice complete**. After three unresolved attempts practice ends without a win. The route stays at **1/3**. |
| 2:20–2:40 | **Escape** and move away. Reload the same tab only after a confirmed save. | The completed lesson, **1/3 stops** and revised café objective return without the old quote. |
| 2:40–3:00 | Reserve for speech or network delays. | Keep the tab open if the HUD says **Not saved**. |

Option (Alt) works even with the reply field focused. Space types normally. If the browser blocks microphone access, allow it and hold again, or type the reply. If speech fails, keep using the captions. When WebGL2 is unavailable, choose **Meet Mali** in the automatic 2D fallback.

## Evidence and open issue

**Physical check.** At 14:22 ICT on `1efa769`, the operator confirmed that both NPCs heard spoken English and answered through the laptop speakers. On `02eed93` the operator found that Space typed into the focused reply field and that the barista kept asking questions. Recheck by focusing the field, holding Option and declining the closing shift. The barista should acknowledge the decision and end practice. A synthetic input run cannot confirm a physical microphone or speaker.

**Reasoning and Scribe on `02eed93`.** Chrome recorded synthetic English audio. The live services were Exa, Grok 4.20 for planning, Grok 4.5 with minimal reasoning for dialogue, Scribe v2, ElevenLabs playback and local Convex. The researched lesson appeared in 4.326 s. All three walks held 60 fps. Audio started 5.566 s after “Maybe”, 7.214 s after the refusal and 4.731 s after the café reply. The cold restore took 66.766 s from the start. A fresh rust lesson reset both counters and the typed explanation earned a saved first-try win at 78.952 s. The separate live latency check failed the original 2.5 s target. All 262 automated tests passed.

**Café finish on `24f75d0`.** The browser check verified a visible objective, disabled input after completion, one saved market stop and no second request on returning to the barista. Live Grok checks with fixed scenarios ended after an English refusal with a check-back, a German refusal and a worked discount comparison. The barista asked about the missing step on an uncertain answer. All 264 tests passed with Chrome enabled.

**Previous model baseline on `6c4ac4cec0075438165ca493f059d39ad3615375`**, including the updated café instructions and #38 HUD. Fresh production bundle, headless Chrome 159, WebGL2, 1280 × 800 at 1×. Live Exa, `grok-4.20-0309-non-reasoning` for both planning and dialogue, local Whisper, ElevenLabs with Chris at the café, and isolated local Convex. These timings predate the switch to `grok-4.5` with minimal reasoning for dialogue. Synthetic English input replaced the microphone track. Chrome recorded and sent each turn normally. The server chose the approved boundary lines after evaluating the turn. The automated run includes playback through the end of each line and excludes presenter narration.

| Measurement | Observed | Target |
| --- | --- | --- |
| Goal through researched lesson | 4.161 s | ≤20 s |
| Walk to Mali | 247 intervals in 4.117 s, 60.0 fps | ≥30 fps |
| East, then forward to the café | 298 in 4.966 s and 191 in 3.183 s, both 60.0 fps | ≥30 fps |
| Release to Mali after ambiguity | 1.631 s | <2.5 s |
| Release to Mali after refusal | 1.714 s | <2.5 s |
| Release to barista after refusal | 1.497 s | <2.5 s |
| Start through confirmed cold restore | 51.348 s | ≤160 s, leaving 20 s spare |

- **Research** — The HUD’s source matched the market step’s index. The earlier `9ad0597` check also matched the live Exa result to the [Mayo Clinic article on assertiveness](https://www.mayoclinic.org/healthy-lifestyle/stress-management/in-depth/assertive/art-20044644). Respect appeared in both the retrieved evidence and the principle. The example used a ride, separate from the shift.
- **Outcome** — The HUD advanced 0 → 1 → 2 → 3. The hint held at 2. Only the verified refusal changed the route from 0 to 1, with a quote and consequence. The barista asked about closing and gave a different reply without a sample label. The route stayed at one stop.
- **Persistence** — The browser received a confirmed save. After replacing the game server on the same origin, reload returned the identical revised café objective, lesson 3/3 and route 1/3. Both memory caches were gone. **New goal** cleared the resume ID. At 55.064 s, “Explain why iron rusts” produced a distinct live **Unverified** lesson with no invented sources and both counters at zero. A separate walk on `9ad0597` earned a saved first-try win by explaining the role of water and oxygen.
- **Visual check without optional models** — The backpacked player stopped at the counter. Holding W another 2.65 s preserved the Mali prompt. E moved the camera over the shoulder toward Mali in red. After Escape the gold arrows led past the tables to the open café and the barista in a green cap. Both conversations used the same canvas.
- **Simulated failures** — With all GLBs returning 404, sample planning, speech returning 503 and mic permission denied, typed replies worked through both encounters. Two hints held at 2/3. Double Escape during a delayed hint freed movement. Returning to Mali preserved the attempt. The local-only debrief warned about the missing save. A fresh first-try refusal unlocked the favour challenge. In a separate Chrome session with WebGL disabled, a stalled plan hit the 30 s timeout using an accelerated page clock. Retry submitted the same goal and opened the playable 2D route.

The full suite on the baseline passed all 242 tests, including the six opt-in Chrome checks. The production build, typecheck and in-memory 3D smoke also passed.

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

The script also walks back to Mali for a typed, first-try rust explanation after the timed portion. Timing starts before loading the game. The walk counts animation-frame intervals while movement keys are held. Speech timing starts at Option release and stops on the first animation frame where a decoded playback sample exceeds 0.01 in absolute amplitude. It includes WebM capture finalization, transcription, dialogue, synthesis, buffering and decoding. The meter runs before physical speaker output, with about one frame of sampling uncertainty. No player recordings, browser trace or transcript is written to the repository.
