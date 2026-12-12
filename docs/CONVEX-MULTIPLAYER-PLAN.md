# Level One · Convex co-op in two windows

**Decision for Saturday, 12 December 2026, ICT.** Keep the rehearsed solo game open. Ship co-op only if two windows show one real route, independent results and a live partner before **15:15**. Reserve **15:15–15:30** for [#39 rehearsal](https://github.com/cyncedin/level-one/issues/39) and critical fixes. Freeze at **15:30**. No optional work during that interval.

**Status.** Planning only. The appendix is a single extractable patch against [`origin/main` at `1efa769`](https://github.com/cyncedin/level-one/tree/1efa769). [#36 walking](https://github.com/cyncedin/level-one/issues/36) merged in `76002f5`, [#37 entry](https://github.com/cyncedin/level-one/issues/37) in `f3b21ac` and [#38 world composition](https://github.com/cyncedin/level-one/issues/38) in `1efa769`. This branch contributes only this document.

## What the judges see

The [event listing](https://luma.com/exh101mk) calls this track **best use of Convex**. It gives general judging criteria and an event-only creation rule, with no published API checklist or guaranteed qualification. Keep the team’s earlier deadlines.

> “Exa and Grok built this lesson once. Convex lets my partner watch me practise in the same market, without seeing my answer. I passed. They still have to earn their own café challenge.”

Two visible windows on one laptop, each on `/?room=demo`, choose the same **I want to get better at saying no** chip within two minutes. Use **Plan my route** in both. A warm researched lesson is ideal. Keep Sample and Unverified labels truthful. The server binds to loopback, checks Host and Origin and guards local assets. A second device would require a separate deployment design. Keep those protections.

| On screen | What actually happens |
| --- | --- |
| Same lesson and sources, independent games | Node pairs the first two distinct tabs by code and exact goal digest. Both await one `prepare(goal)` promise. Each clones the complete plan **before** `create` assigns its own adventure ID and opening line ID. Private facts, histories, voice, hints, evidence and café adaptation stay separate. A new pair gets a random run UUID. |
| An orange-shirt partner walks and turns | A [ConvexClient subscription](https://docs.convex.dev/client/javascript) streams `multiplayer:watch`. `pulse` atomically updates a two-seat Convex room and its last six milestones. While paired, send changed poses at most once every 180 ms. Allow one outstanding write and send a heartbeat every 4 s. The existing frame eases positions and takes the shortest yaw arc. Walk apart by half a metre to clear the shared spawn. |
| Partner badge, recent feed and applause | The peer HUD mirrors Learn, Practise and Apply. The newest partner milestone triggers applause. Old events stay quiet on the first snapshot. No goal, answer, quote or audio enters the co-op table. Stages are informational. Only the existing assessed turn unlocks that player’s café and changes their route to 1/3. |
| Refresh after a confirmed save | Existing `progress:save/load` persists only that player’s public map and revised café card. Room windows use per-window `sessionStorage`. Refresh restores a saved map solo. Re-pair with a fresh code for another live run. The ephemeral room is never the recovery record. |

## Go / no-go and timing

**Prerequisite before starting the clock.** The owner confirms how to deploy to the already running isolated Convex at `127.0.0.1:3226`, and how to serve an approved candidate without displacing the game at `127.0.0.1:3219`. The main checkout’s `.env` and `.env.local` symlink had no Convex variables. No active CLI login was detected here. That does not rule out local anonymous or self-hosted Convex. A public `CONVEX_URL` alone cannot push functions. No confirmed owner workflow means **stay solo**.

| Elapsed | Executor action and gate |
| --- | --- |
| 00–02 | Fresh worktree, confirm #38, extract and check the patch. Keep a separate known-good solo window. |
| 02–05 | Apply once, install from lock if needed, inspect seven paths. Check types and build the candidate away from the live checkout. |
| 05–08 | Owner pushes the additive schema and functions to the verified development target. Run the two-client probe. Abort on auth prompts, a target mismatch or missing events. |
| 08–12 | Open two fresh, visible windows, confirm identical route and independent play, move apart, turn and approach Mali. |
| 12–15 | Run the stage sequence and solo, stale-peer and save checks below. Capture the result and confirm the fallback window. |
| 15–20 | Buffer for the full suite, review, integration and handoff. Only compress to 15 minutes with dependencies and approvals ready and checks already green. |

Start by **14:55** for 20 minutes, **15:00** at the latest for 15. If the live path is unproven by **15:12**, cut it. Complete integration by **15:15**. **Stretch (+10 minutes, deferred)** only if the MVP is accepted by 15:05 and there is a full extra window. Spend 3 minutes on an invite link using a fresh random code, 4 on a one-click clap with a server-side two-second cooldown and a separate event kind, 3 on replay and focus tests. No new assets.

## Candidate commands for the implementing branch only

Do not run these in the planning branch or any live checkout. No command below requires taking over a listener. The game owner controls promotion, enabling `LEVEL_ONE_COOP=1` alongside `CONVEX_URL=http://127.0.0.1:3226` in the candidate process only. Keep provider credentials in the owner’s existing environment. The patch deliberately accepts just that exact local endpoint.

```sh
set -eu
git fetch origin main plan/convex-multiplayer
git worktree add -b feat/convex-two-windows ../level-one-convex-two-windows origin/main
cd ../level-one-convex-two-windows
test -f src3d/world.js && test -f src3d/walk.js || exit 1
git status --short
p=$(mktemp)
git show origin/plan/convex-multiplayer:docs/CONVEX-MULTIPLAYER-PLAN.md |
  sed -n '/^```diff$/,/^```$/p' | sed '1d;$d' > "$p"
git apply --check --whitespace=error "$p"
git apply "$p"
rm "$p"
git status --short
npm ci
npm run typecheck
npm run build:3d
npm run smoke:3d
npm test
```

Run the suite only in the authorized implementation environment. It uses temporary test listeners. Never change tests for the patch. `build:3d` deletes previous outputs before building. Never point it at the live checkout. A failed patch check or a failed gate leaves the candidate isolated.

**Deployment owner only.** Choose one path. With an existing local `convex dev` watcher, use its owner’s source-sync workflow for the two `convex/` changes and wait for functions ready. Do not start another watcher. With a separately managed backend and an existing owner-supplied private env file, use the guarded one-shot path below. Keep `COOP_ENV` outside Git. Never copy the main checkout’s symlink, print credentials or pass an admin key on the command line.

```sh
set -eu
npx convex --version                          # expect 1.51.2
npx convex dev --help
npx convex deploy --help
# Only for an existing self-hosted target with an authorized private env file
test -n "$COOP_ENV" && test -f "$COOP_ENV" || exit 1
node --input-type=module - "$COOP_ENV" <<'JS'
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
const e = parseEnv(readFileSync(process.argv[2], 'utf8'));
if (e.CONVEX_SELF_HOSTED_URL !== 'http://127.0.0.1:3226' ||
    !e.CONVEX_SELF_HOSTED_ADMIN_KEY?.trim() || e.CONVEX_DEPLOYMENT || e.CONVEX_DEPLOY_KEY ||
    Object.keys(process.env).some(k => /^CONVEX_(DEPLOY|SELF_HOSTED)/.test(k))) process.exit(1);
JS
npx convex dev --once --env-file "$COOP_ENV" --codegen disable --typecheck try
```

The root typecheck matters because this checkout lacks `convex/tsconfig.json`. [`dev --once`](https://docs.convex.dev/cli/reference/dev) pushes once. [`deploy --dry-run`](https://docs.convex.dev/cli/reference/deploy) checks a separately selected deployment and can target a project’s production configuration. For the verified self-hosted path only, the optional check is `npx convex deploy --dry-run --env-file "$COOP_ENV" --codegen disable`. Skip bare `deploy`, login, project creation, port changes and cloud migration during this window.

**Game owner only.** On a separately approved, unused candidate port, after the build and deployment, the launch form is below. Do not substitute 3219, 3226, a running listener or a guessed port. If no isolated candidate is available, stay on the original demo. Keep the same process for both windows.

```sh
: "${CANDIDATE_PORT:?owner-assigned unused port required}"
: "${GAME_ENV:?owner-managed game env file required}"
case "$CANDIDATE_PORT" in 3219|3226|0|*[!0-9]*) exit 1 ;; esac
LEVEL_ONE_COOP=1 CONVEX_URL=http://127.0.0.1:3226 PORT="$CANDIDATE_PORT" \
  node --env-file="$GAME_ENV" server.mjs
```

### Proof before promotion

**Checked offline on the planning snapshot.** A disposable Git index accepted the patch. In-memory TypeScript reported zero diagnostics. esbuild produced `mountWorld` plus CSS with zero external imports. A sample game with injected planning prepared once, returned distinct adventure and opening IDs, and let B keep playing after A won. Direct handlers with simulated storage, scheduler and time passed the seat limit, cross-room isolation, hidden token, invalid position, duplicate and backwards stage, leave and expiry checks. These checks did not exercise a live deployment, browser, real providers or the full test suite.

**Owner-side live probe after deployment.** This writes one synthetic room and observes a partner’s subscription. It requires no secrets. Do not run it against the rehearsal instance without the owner’s go-ahead.

```sh
node --input-type=module <<'JS'
import { ConvexClient } from 'convex/browser';
import { anyApi } from 'convex/server';
const api = anyApi.multiplayer, url = 'http://127.0.0.1:3226';
const [a,b] = [1,2].map(() => new ConvexClient(url, {logger:false}));
const run = crypto.randomUUID(), member = () => ({run, token:crypto.randomUUID()});
const A = member(), B = member(), pose = {x:0,z:8,yaw:3.14,speed:0,npc:null,stage:0};
let off, timer;
async function proof() {
  await Promise.all([a.mutation(api.pulse,{...A,...pose}), b.mutation(api.pulse,{...B,...pose})]);
  const seen = Promise.withResolvers(), updated = Promise.withResolvers();
  off = b.onUpdate(api.watch,B,v => {
    if (v?.peer.stage === 0) seen.resolve();
    if (v?.peer.x === 1 && v.peer.stage === 3 && v.feed.length === 1 &&
        !('token' in v.peer)) updated.resolve();
  }, () => seen.reject(new Error('Subscription failed')));
  await seen.promise;
  await a.mutation(api.pulse,{...A,...pose,x:1,stage:3});
  await updated.promise;
  await Promise.all([a.mutation(api.leave,A), b.mutation(api.leave,B)]);
  console.log('PASS · two clients, partner movement and one Apply milestone');
}
try {
  await Promise.race([proof(),new Promise((_,reject) => {
    timer = setTimeout(() => reject(new Error('No proof within 8s')),8000);
  })]);
} finally { clearTimeout(timer); off?.(); await Promise.all([a.close(), b.close()]); }
JS
```

| Rehearsal evidence to record | Pass condition |
| --- | --- |
| Solo and fallback | Plain `/` issues no co-op request or WebSocket. Classic and 2D still work. With only one room member there is no badge, toast or second actor. Simulate a blocked Convex WebSocket in one candidate window. Movement, typed turns and local results continue. Never stop the backend. |
| Shared route | Two independent windows, same host, port, room and exact chip within 120 s. Same lesson, sources and opening text. Compare IDs for inequality without printing them. Distinct codes or goals stay isolated. Open fresh windows without an opener to avoid copied session storage. |
| Live movement and learning | B sees A walk, rotate, stop, talk and earn a single toast per change. Hints, retries of an identical response and café chat grant no additional credit. B stays at 0/3 when A reaches 1/3. Confirm both independently reach the café. |
| Lifecycle and persistence | Reset or enter 2D and the actor disappears. Abrupt loss expires after 15 s plus scheduler latency. A confirmed save restores only the owner’s revised café card. Verify the corresponding `progress` row through the owner’s dashboard or a fresh progress-store read, since a warm Node cache alone can satisfy refresh. |
| Handoff to #39 | Record candidate SHA, live vs sample, probe result, observed movement latency, frame rate and a short redacted two-window capture. Require the existing 30 fps and <2.5 s speech targets in the core rehearsal. Never record private answers, keys or bearer IDs. |

### 25 seconds on stage

Preload the saying-no route in both windows. Keep B slightly left and behind A with a clear view of the red stall. Leave A a few steps from Mali. Keep A focused throughout the conversation because blur closes it. Use typing for this segment.

- **0–5 s** Point to the matching lesson, click **Got it** in A and show Learn on B.
- **5–10 s** Walk and turn A into range. B sees the orange partner. Press **E** in A. The partner badge changes to “Talking to Mali”.
- **10–16 s** Enter “Maybe”. Point to Practise on B. Leave B’s own score visible.
- **16–25 s** Enter “I can’t take the shift tonight.” B sees Apply and applause. A alone gets 1/3 and the café route. If the model stalls, show the live movement and the last confirmed stage, then resume solo.

**Instant rollback.** Switch to the untouched, already-open solo window. Keep both existing processes running. Plain `/` has no room ticket. For later launches omit `LEVEL_ONE_COOP`. No database rollback, credential edits, browser data purge or branch deletion. If the candidate has already merged, coordinate a revert of the isolated feature commit before the cutoff only if needed.

## Touch points and patch

- Keep `convex/schema.js` as the single schema. `convex/progress.js` and `test/progress.test.mjs` import it explicitly. A second `schema.ts` would introduce competing schemas. Retain `progress.by_adventure_id` and add `coopRooms.by_run`. One indexed document holds two players and six events. A [transactionally scheduled expiry](https://docs.convex.dev/scheduling/scheduled-functions) rereads timestamps, removes stale members and schedules only the next deadline. No scan, permanent cron or clock-only query.
- `server.mjs` accepts only the exact root room query. It preserves the same-origin POST gate and strict `{goal}` body. `lib/game.mjs` shares only planning. `public/main.js` forwards two headers solely when creating an opted-in adventure. It clears room metadata on exit. No change to `public/api.js`, `public/adventure.js`, `world.html` or the 2D fallback contract.
- `src3d/walk.js` mounts, ticks and disposes one helper. It reads the numeric `.lesson-hud [role="progressbar"]` value set by `lesson.js`, never captions. `talk.js` already forwards evaluated turns to the lesson through `world.js`. If the selector changes, fix the adapter before promotion. No new renderer, camera, collisions, input listeners or generated assets. Disable peer mesh raycasts because `controls.js` tests scene meshes for camera clearance.
- `convex@1.51.2`, `esbuild@0.27.0` and `three@0.183.2` are locked. Bundle the lazy client inside the existing self-contained world build. No CDN, React, generated API requirement or new static asset route. The existing `ConvexHttpClient` remains responsible for saves. This is a trusted loopback demonstration. Room tokens and cosmetic milestones provide no public multiplayer authentication or anti-cheat.

<details>
<summary>Exact MVP patch · 5 edits and 2 new files</summary>

```diff
diff --git a/convex/multiplayer.ts b/convex/multiplayer.ts
new file mode 100644
--- /dev/null
+++ b/convex/multiplayer.ts
@@ -0,0 +1,87 @@
+import { internalMutationGeneric, makeFunctionReference, mutationGeneric, queryGeneric } from 'convex/server';
+import type { DataModelFromSchemaDefinition, GenericDatabaseReader } from 'convex/server';
+import { v } from 'convex/values';
+import schema, { alias, event, pose } from './schema.js';
+
+type DB = GenericDatabaseReader<DataModelFromSchemaDefinition<typeof schema>>;
+const find = (db: DB, run: string) =>
+  db.query('coopRooms').withIndex('by_run', q => q.eq('run', run)).unique();
+const member = { run: v.string(), token: v.string() };
+const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
+const ttl = 15_000;
+const expiry = makeFunctionReference<'mutation'>('multiplayer:expire');
+
+export const pulse = mutationGeneric({
+  args: { ...member, ...pose }, returns: v.boolean(),
+  handler: async (ctx, { run, token, ...p }) => {
+    if (!uuid.test(run) || !uuid.test(token) || ![p.x,p.z,p.yaw,p.speed].every(Number.isFinite)
+        || Math.abs(p.x) > 12 || p.z < -14 || p.z > 12
+        || Math.abs(p.yaw) > 3.15 || p.speed < 0 || p.speed > 2) return false;
+    const now = Date.now();
+    const room = await find(ctx.db, run);
+    const live = (room?.peers ?? []).filter(a => a.seen + ttl > now);
+    const me = live.find(a => a.token === token);
+    const peers = live.filter(a => a.token !== token);
+    if (peers.length >= 2) return false;
+    const name = me?.name ?? (peers[0]?.name === 'Nok' ? 'Dao' : 'Nok');
+    if (me && me.stage > p.stage) p.stage = me.stage;
+    peers.push({ ...p, token, name, seen: now });
+    const feed = (room?.feed ?? []).slice();
+    if (p.stage > (me?.stage ?? 0)) {
+      feed.unshift({ seq: (feed[0]?.seq ?? 0) + 1, name, stage: p.stage });
+      if (feed.length > 6) feed.pop();
+    }
+    if (room) await ctx.db.patch('coopRooms', room._id, { peers, feed });
+    else {
+      const id = await ctx.db.insert('coopRooms', { run, peers, feed });
+      await ctx.scheduler.runAfter(ttl, expiry, { id });
+    }
+    return true;
+  },
+});
+
+export const watch = queryGeneric({
+  args: member,
+  returns: v.union(v.null(), v.object({ mine: alias, peer: v.object({ ...pose, name: alias }),
+    feed: v.array(event) })),
+  handler: async ({ db }, { run, token }) => {
+    if (!uuid.test(run) || !uuid.test(token)) return null;
+    const room = await find(db, run);
+    const me = room?.peers.find(a => a.token === token);
+    const other = room?.peers.find(a => a.token !== token);
+    if (!room || !me || !other) return null;
+    const { name, x, z, yaw, speed, npc, stage } = other;
+    return { mine: me.name, peer: { name, x, z, yaw, speed, npc, stage }, feed: room.feed };
+  },
+});
+
+export const leave = mutationGeneric({
+  args: member, returns: v.null(),
+  handler: async ({ db }, { run, token }) => {
+    if (!uuid.test(run) || !uuid.test(token)) return null;
+    const room = await find(db, run);
+    if (room?.peers.some(a => a.token === token)) {
+      const peers = room.peers.filter(a => a.token !== token);
+      await db.patch('coopRooms', room._id, { peers });
+    }
+    return null;
+  },
+});
+
+export const expire = internalMutationGeneric({
+  args: { id: v.id('coopRooms') }, returns: v.null(),
+  handler: async (ctx, { id }) => {
+    const db: DB = ctx.db;
+    const room = await db.get('coopRooms', id);
+    if (!room) return null;
+    const now = Date.now();
+    const peers = room.peers.filter(a => a.seen + ttl > now);
+    if (!peers.length) await ctx.db.delete('coopRooms', id);
+    else {
+      if (peers.length !== room.peers.length) await ctx.db.patch('coopRooms', id, { peers });
+      const delay = Math.min(...peers.map(a => a.seen + ttl - now));
+      await ctx.scheduler.runAfter(delay, expiry, { id });
+    }
+    return null;
+  },
+});
diff --git a/convex/schema.js b/convex/schema.js
--- a/convex/schema.js
+++ b/convex/schema.js
@@ -13,5 +13,18 @@
 };

+export const stage = v.union(v.literal(0), v.literal(1), v.literal(2), v.literal(3));
+export const pose = {
+  x: v.number(), z: v.number(), yaw: v.number(), speed: v.number(), stage,
+  npc: v.union(v.null(), v.literal('mali'), v.literal('barista')),
+};
+export const alias = v.union(v.literal('Nok'), v.literal('Dao'));
+export const event = v.object({ seq: v.number(), name: alias, stage });
+
 export default defineSchema({
+  coopRooms: defineTable({
+    run: v.string(),
+    peers: v.array(v.object({ ...pose, token: v.string(), name: alias, seen: v.number() })),
+    feed: v.array(event),
+  }).index('by_run', ['run']),
   progress: defineTable(fields).index('by_adventure_id', ['id']),
 });
diff --git a/lib/game.mjs b/lib/game.mjs
--- a/lib/game.mjs
+++ b/lib/game.mjs
@@ -71,7 +71,7 @@
   }

-  async function create(goal) {
+  async function create(goal, pair = undefined) {
     check(requests.adventures, { goal });
-    const plan = await prepare(goal);
+    const plan = pair ? structuredClone(await (pair.plan ??= prepare(goal))) : await prepare(goal);
     const { adventure } = plan;
     const id = randomUUID();
diff --git a/public/main.js b/public/main.js
--- a/public/main.js
+++ b/public/main.js
@@ -4,5 +4,4 @@
 import { createVoice } from './voice.js';

-const resumeKey = 'level-one.resume';
 const worldBundle = '/build/world.js';
 // Match the progress store's UUID and URL-safe token format.
@@ -38,8 +37,13 @@
   const notice = doc.getElementById('notice');
   let unmount, classicMode;
+  const room = /^\?room=([a-z0-9-]{4,32})$/.exec(win.location.search)?.[1];
+  const tab = room ? win.crypto.randomUUID() : '';
+  const resumeKey = room ? 'level-one.coop.' + room : 'level-one.resume';
+  const storage = () => room ? win.sessionStorage : win.localStorage;
+  const request = win.fetch.bind(win);

   function resumeId() {
     try {
-      const id = win.localStorage.getItem(resumeKey);
+      const id = storage().getItem(resumeKey);
       if (resumable(id)) return id;
       if (id != null) forget();
@@ -48,13 +52,24 @@

   function forget() {
-    try { win.localStorage.removeItem(resumeKey); } catch { /* No storage access. */ }
+    try { storage().removeItem(resumeKey); } catch { /* No storage access. */ }
   }

   const api = createApi({
-    fetch: win.fetch.bind(win),
+    fetch: !room ? request : async (url, init) => {
+      if (url !== '/api/adventures') return request(url, init);
+      const headers = new Headers(init?.headers);
+      headers.set('X-Level-One-Room', room);
+      headers.set('X-Level-One-Tab', tab);
+      const res = await request(url, { ...init, headers });
+      if (res.ok && !init?.signal?.aborted) {
+        root.dataset.coopRun = res.headers.get('X-Level-One-Run') || '';
+        root.dataset.coopUrl = res.headers.get('X-Level-One-Convex') || '';
+      }
+      return res;
+    },
     onSaved(id) {
       if (resumable(id)) {
         try {
-          win.localStorage.setItem(resumeKey, id);
+          storage().setItem(resumeKey, id);
           return;
         } catch { /* Keep the completed map visible. */ }
@@ -105,4 +120,5 @@

   function leave() {
+    if (room) { delete root.dataset.coopRun; delete root.dataset.coopUrl; }
     unmount?.();
     unmount = undefined;
diff --git a/server.mjs b/server.mjs
--- a/server.mjs
+++ b/server.mjs
@@ -1,3 +1,4 @@
 import { createServer } from 'node:http';
+import { createHash, randomUUID } from 'node:crypto';
 import { constants } from 'node:fs';
 import { readFile } from 'node:fs/promises';
@@ -62,5 +63,5 @@

 async function serveFile(req, res) {
-  const file = files.get(req.url);
+  const file = files.get(/^\/\?room=[a-z0-9-]{4,32}$/.test(req.url) ? '/' : req.url);
   const pair = req.url === '/assets/cafe/cafe-pair.glb' && sameOrigin(req);
   if (req.method !== 'GET' || (!file && !pair)) return fail(res, 404);
@@ -141,5 +142,25 @@
 }

-async function gameRequest(req, res, game, transcribe, stream) {
+function matchPair(req, goal, waiting) {
+  const code = req.headers['x-level-one-room'];
+  const tab = req.headers['x-level-one-tab'];
+  const url = process.env.CONVEX_URL;
+  if (process.env.LEVEL_ONE_COOP !== '1' || url !== 'http://127.0.0.1:3226'
+      || typeof code !== 'string' || !/^[a-z0-9-]{4,32}$/.test(code)
+      || typeof tab !== 'string' || !/^[0-9a-f-]{36}$/.test(tab)) return;
+  const key = code + ':' + createHash('sha256').update(goal).digest('hex');
+  const first = waiting.get(key);
+  if (first && first.tab !== tab) {
+    waiting.delete(key);
+    return first;
+  }
+  if (!first && waiting.size >= 8) return;
+  const pair = { run: randomUUID(), tab, url };
+  waiting.set(key, pair);
+  setTimeout(() => { if (waiting.get(key) === pair) waiting.delete(key); }, 120_000).unref();
+  return pair;
+}
+
+async function gameRequest(req, res, game, transcribe, stream, waiting) {
   const route = req.url.slice('/api/'.length);
   const audio = route === 'transcribe';
@@ -183,6 +204,12 @@
   const { id, lineId, requestId, text } = input;
   switch (route) {
-    case 'adventures':
-      return json(res, 200, validateAdventure(await game.create(input.goal)));
+    case 'adventures': {
+      const pair = matchPair(req, input.goal, waiting);
+      if (!pair) return json(res, 200, validateAdventure(await game.create(input.goal)));
+      const adventure = validateAdventure(await game.create(input.goal, pair));
+      res.setHeader('X-Level-One-Run', pair.run);
+      res.setHeader('X-Level-One-Convex', pair.url);
+      return json(res, 200, adventure);
+    }
     case 'turn': {
       const turn = await game.turn(id, requestId, text);
@@ -249,4 +276,5 @@
  *  @param {Partial<ReturnType<typeof createServices>>} [services] */
 export function gameServer(exa, { game, transcribe, speak } = {}) {
+  const waiting = new Map();
   const stream = speak && speechBridge(speak);
   // Everyone in this session gets the same case, even on concurrent requests.
@@ -275,5 +303,5 @@
     }
     try {
-      await gameRequest(req, res, game, transcribe, stream);
+      await gameRequest(req, res, game, transcribe, stream, waiting);
     } catch (error) {
       if (!res.destroyed) fail(res, [400, 404, 409, 413].includes(error?.status) ? error.status : 503);
diff --git a/src3d/multiplayer.js b/src3d/multiplayer.js
new file mode 100644
--- /dev/null
+++ b/src3d/multiplayer.js
@@ -0,0 +1,127 @@
+import { Mesh } from 'three';
+import { createActor } from './actor.js';
+
+const steps = ['Ready', 'Learn ✓', 'Practise ✓', 'Apply ✓ · Passed Stop 1'];
+const round = n => Math.round(n * 100) / 100;
+
+export function joinPeers(canvas, scene, local) {
+  const host = canvas.closest?.('#adventure');
+  const run = host?.dataset?.coopRun, url = host?.dataset?.coopUrl;
+  if (!run || !url) return;
+  let client, api, member, off, actor, target, hud, badge, log, toast, timer, lastSeq;
+  let disposed = false, sending = false, connected = false;
+  let next = 0, sent = '', beat = 0, ack = performance.now();
+
+  function hide() {
+    clearTimeout(timer);
+    hud?.remove();
+    actor?.dispose();
+    hud = actor = target = lastSeq = undefined;
+  }
+  function dispose() {
+    if (disposed) return;
+    disposed = true;
+    try { off?.(); } catch {}
+    try { hide(); } catch {}
+    if (!client) return;
+    const close = () => { void client.close().catch(() => {}); };
+    try {
+      if (!client.connectionState().isWebSocketConnected) return close();
+      const timeout = new Promise(resolve => setTimeout(resolve, 250));
+      void Promise.race([client.mutation(api.leave, member), timeout]).then(close, close);
+    } catch { close(); }
+  }
+  function render(value) {
+    if (disposed) return;
+    try {
+      if (!value) return hide();
+      const { mine, peer, feed } = value;
+      target = peer;
+      if (!actor) {
+        actor = createActor('player');
+        actor.root.name = 'coop-guest';
+        actor.root.traverse(o => {
+          if (!(o instanceof Mesh)) return;
+          o.raycast = () => {};
+          if (o.name === 'shirt') o.material.color.setHex(0xd47737);
+        });
+        actor.root.position.set(peer.x, 0, peer.z);
+        actor.root.rotation.y = peer.yaw;
+        scene.add(actor.root);
+        hud = canvas.ownerDocument.createElement('aside');
+        hud.style.cssText = 'position:absolute;right:12px;top:74px;max-width:40%;pointer-events:none;' +
+          'background:#10252ff2;color:#fff9ed;padding:8px 12px;border-radius:12px;font:14px/1.5 system-ui';
+        badge = canvas.ownerDocument.createElement('div');
+        log = canvas.ownerDocument.createElement('small');
+        log.style.display = 'block';
+        toast = canvas.ownerDocument.createElement('strong');
+        toast.setAttribute('role', 'status');
+        toast.style.color = '#ffda89';
+        hud.append(badge, log, toast);
+        canvas.parentElement.append(hud);
+      }
+      const status = peer.npc === 'mali' ? 'Talking to Mali' :
+        peer.npc === 'barista' ? 'At the café' : peer.speed > .05 ? 'Walking' : 'Here';
+      const label = e => e.name + ' · ' + steps[e.stage];
+      const line = 'You · ' + mine + '   |   ' + label(peer) + ' · ' + status;
+      if (badge.textContent !== line) badge.textContent = line;
+      const recent = feed.slice(0, 2).map(label).join('  /  ');
+      if (log.textContent !== recent) log.textContent = recent;
+      const event = feed.find(e => e.name !== mine);
+      if (event && lastSeq !== undefined && event.seq > lastSeq) {
+        toast.textContent = '👏 ' + label(event);
+        clearTimeout(timer);
+        timer = setTimeout(() => { toast.textContent = ''; }, 2800);
+      }
+      lastSeq = feed[0]?.seq ?? 0;
+    } catch { dispose(); }
+  }
+  async function open() {
+    const [{ ConvexClient }, { anyApi }] = await Promise.all([import('convex/browser'), import('convex/server')]);
+    if (disposed) return;
+    member = { run, token: crypto.randomUUID() };
+    api = anyApi.multiplayer;
+    client = new ConvexClient(url, { logger: false, unsavedChangesWarning: false });
+    off = client.onUpdate(api.watch, member, render, dispose);
+  }
+  void open().catch(dispose);
+  function frame(dt, speed, npc) {
+    if (disposed || !client) return;
+    try {
+      const now = performance.now();
+      if (now - ack > 9000) return dispose();
+      if (!client.connectionState().isWebSocketConnected) {
+        if (connected) dispose();
+        return;
+      }
+      connected = true;
+      if (target && actor) {
+        const r = actor.root, t = 1 - Math.exp(-14 * dt);
+        r.position.x += (target.x - r.position.x) * t;
+        r.position.z += (target.z - r.position.z) * t;
+        const a = target.yaw - r.rotation.y;
+        r.rotation.y += Math.atan2(Math.sin(a), Math.cos(a)) * t;
+        r.visible = r.position.distanceToSquared(local.position) > .20;
+        actor.update(dt, { speed: target.speed, state: target.speed > .05 ? 'walk' : 'idle' });
+      }
+      if (sending || now < next) return;
+      next = now + 180;
+      const bar = host.querySelector('.lesson-hud [role="progressbar"]');
+      const stage = Number(bar?.getAttribute('aria-valuenow') ?? 0);
+      const y = local.rotation.y;
+      const pose = { x: round(local.position.x), z: round(local.position.z),
+        yaw: round(Math.atan2(Math.sin(y), Math.cos(y))), speed: round(speed), npc, stage };
+      const key = JSON.stringify(pose);
+      if (now < beat && (!target || key === sent)) return;
+      sent = key;
+      beat = now + 4000;
+      sending = true;
+      void client.mutation(api.pulse, { ...member, ...pose }).then(ok => {
+        sending = false;
+        ack = performance.now();
+        if (!ok) dispose();
+      }).catch(dispose);
+    } catch { dispose(); }
+  }
+  return { frame, dispose };
+}
diff --git a/src3d/walk.js b/src3d/walk.js
--- a/src3d/walk.js
+++ b/src3d/walk.js
@@ -1,3 +1,4 @@
 import { createActor } from './actor.js';
+import { joinPeers } from './multiplayer.js';
 import { createControls } from './controls.js';
 import { buildDistrict } from './district.js';
@@ -40,4 +41,5 @@
   });

+  const peers = joinPeers(canvas, scene, player.root);
   engine.start(dt => {
     const speed = controls.update(dt);
@@ -48,4 +50,5 @@
     barista.update(dt, { target, state: active === 'barista' ? state : 'idle' });
     district.update(dt);
+    peers?.frame(dt, speed, active);
   });

@@ -65,4 +68,5 @@
       if (disposed) return;
       disposed = true;
+      peers?.dispose();
       for (const part of [interaction, controls, player, mali, barista, district, engine]) part.dispose();
     },
```

</details>
