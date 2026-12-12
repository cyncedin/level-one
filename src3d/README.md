# Level One · 3D scene

## Walk the offline development scene

From the repository root with Node.js 22.16+ and npm, run

```sh
npm ci
node --test src3d/engine.test.mjs
node src3d/engine.test.mjs --demo > node_modules/level-one-engine.html
```

Open the generated HTML directly in a WebGL2 browser. It bundles Three.js,
the engine, district, actors, controls and interaction locally with esbuild.
After installation it needs no server, keys, network, GLBs or other checkout.
The file lives in an ignored directory and the next `npm ci` removes it.

1. Walk forward to Mali with **WASD** or the **arrow keys**. **Drag** to look
   around. Press **E** near the counter to focus and **Escape** to walk again.
2. Click **Preview café** to switch the lights, sign and focus target. Walk
   right along the stalls, then forward between the tables. Press **E** near
   the barista. The harness simulates the route change without running
   dialogue, evaluating a response or writing progress.
3. Resize the window, hide and restore the tab, then click **Restart** several
   times. Each restart returns to spawn on the same canvas.

The Node tests use real Three.js objects with a fake renderer, clock and
browser events. For the optional offline WebGL2 pixel and restart check, set
`ENGINE_CHROME` to the Chrome or Chromium executable before running the tests.
Run `npm test` for the repository suite, `npm run typecheck` for application
code and `npm run smoke:3d` to verify the local Three.js bundle dependencies.

## Engine lifecycle

Give the canvas a CSS width and height independent of its drawing buffer, for
example `display: block; width: 100%; height: 100%` in a sized container.
`createEngine(canvas)` throws if WebGL2 is unavailable so the world can offer
the 2D fallback. The district supplies lighting and scenery. Controls own the
camera after mount.

`start(frame)` sets the one callback that runs before each render. Starting
again replaces it. The first step is zero, then elapsed seconds are capped at
0.05. A hidden document, zero-sized canvas or lost context pauses the loop.
The first step after all three clear is zero. The drawing buffer uses at most
2× CSS resolution per axis.

On exit, stop input, audio, asynchronous work and component updates. Components
that dispose their own resources should detach them first. Call `dispose()`
last to cancel the frame, disconnect observers and release remaining scene
resources and the renderer. It is safe to call twice. To reuse the canvas,
create a new engine.

## Shared contract · [#26](https://github.com/cyncedin/level-one/issues/26)

Use ESM imports from `three` and `three/addons/`. One scene and one perspective
camera share one canvas. DOM controls, captions and objectives sit above it.
Distances are metres, Y is up, +X is east and −Z leads toward the temple.
Feet rest at y = 0. Bounds are x ∈ [−12, 12], z ∈ [−14, 12].

| Root or landmark | Position | Facing | Clear approach |
| --- | --- | --- | --- |
| Player spawn | `[0,0,8]` | −Z | |
| Mali behind a low counter | `[0,0,-1]` | +Z | `[0,0,1]` |
| Barista | `[8,0,-6]` | +Z | `[8,0,-4]` |
| Temple | `[-6,0,-12]` | | |

| Module | Browser interface |
| --- | --- |
| `engine.js` | `createEngine(canvas) → {scene,camera,start(frame),dispose}` |
| `district.js` | `buildDistrict(scene) → {colliders,anchors,update(dt),setMarketComplete(bool),dispose}` |
| `props.js` | `mountProps(scene,anchors) → cleanup` |
| `actor.js` | `createActor(kind) → {root,update(dt,{speed,state,target}),dispose}` |
| `controls.js` | `createControls({canvas,camera,player,colliders}) → {update(dt),focus(npcRootOrNull),dispose}` |
| `interaction.js` | `createInteraction({player,npcs,onPrompt,onFocus,onLeave}) → {update(),setCompleted(bool),leave(),dispose}` |
| `talk.js` | `mountTalk({root,api,voice,adventure,onState,onComplete,onExit,onEvaluated}) → {open(npcId),close(),dispose}` |
| `world.js` | `mountWorld({root,api,voice,adventure,onReset,onFallback}) → cleanup` |

- Colliders are axis-aligned `{minX,maxX,minZ,maxZ}`. Anchors are
  `{type,position:[x,y,z],yaw}` with yaw in radians.
- Actor kinds are `player`, `mali` and `barista`. States are `idle`, `walk`,
  `listen`, `think` and `speak`. Target is a world-space `Vector3` or null.
  Controls take the player root and return speed in m/s from `update(dt)`.
- NPC roots are `{mali,barista}`. Prompt takes an ID or null, focus takes
  the ID and leaving restores movement. Talk calls `onState(npcId,state)`.
  The integrated game uses WASD or arrows to walk, drag to turn, E to talk,
  Escape to leave, and hold-to-talk Space outside text input.
- **Learn** follows acknowledgement of the explanation and example.
  **Practise** follows the first evaluated market response. Optional
  `onEvaluated(turn)` receives each confirmed response before
  `onComplete(result)`. Only server-confirmed market success fills **Apply**
  and updates the route to 1/3. Café practice adds no score. A restored
  adventure may contain only public Progress. Rendering and movement never
  advance either measure.
