import { createActor } from './actor.js';
import { createControls } from './controls.js';
import { buildDistrict } from './district.js';
import { createEngine } from './engine.js';
import { createInteraction } from './interaction.js';

export function createWalk({ canvas, onPrompt, onFocus, onLeave }, makeEngine = createEngine) {
  const engine = makeEngine(canvas);
  const { scene, camera } = engine;
  const district = buildDistrict(scene);

  function place(kind, x, z) {
    const actor = createActor(kind);
    actor.root.position.set(x, 0, z);
    scene.add(actor.root);
    return actor;
  }
  const player = place('player', 0, 8);
  const mali = place('mali', 0, -1);
  const barista = place('barista', 8, -6);
  const npcs = { mali: mali.root, barista: barista.root };
  const controls = createControls({ canvas, camera, player: player.root, colliders: district.colliders });
  let active = null;
  let state = 'idle';
  let disposed = false;

  const interaction = createInteraction({
    player: player.root, npcs, onPrompt,
    onFocus(id) {
      active = id;
      controls.focus(npcs[id]);
      onFocus(id);
    },
    onLeave() {
      active = null;
      state = 'idle';
      controls.focus(null);
      onLeave();
    },
  });

  engine.start(dt => {
    const speed = controls.update(dt);
    interaction.update();
    player.update(dt, { speed, state: speed > 0 ? 'walk' : 'idle' });
    const target = player.root.position;
    mali.update(dt, { target, state: active === 'mali' ? state : 'idle' });
    barista.update(dt, { target, state: active === 'barista' ? state : 'idle' });
    district.update(dt);
  });

  return {
    scene, anchors: district.anchors,
    setActorState(id, next) {
      if (id === active) state = next;
    },
    setMarketComplete(complete, cafeComplete = false) {
      if (disposed) return;
      // A confirmed result may arrive while Mali is still speaking or after leaving.
      district.setMarketComplete(complete, cafeComplete);
      interaction.setCompleted(complete);
    },
    leave: interaction.leave,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const part of [interaction, controls, player, mali, barista, district, engine]) part.dispose();
    },
  };
}
