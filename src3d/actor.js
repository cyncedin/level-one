import { MathUtils, Vector3 } from 'three';
import { buildRig, hipHeight, segment } from './actors/rig.js';

const reach = 0.32;
const range = 2.5;

// The stance ankle moves backwards at travel speed. The other foot swings
// forward, easing into contact. Solve both legs from their ankle positions.
function step({ thigh, knee, foot }, phase, weight, drop) {
  const swing = phase >= 0.5;
  const t = (phase % 0.5) * 2;
  const z = reach * weight * (swing ? -Math.cos(Math.PI * t) : 1 - 2 * t);
  const lift = swing ? 0.135 * weight * Math.sin(Math.PI * t) ** 2 : 0;
  const down = 2 * segment - drop - lift;
  const bend = Math.acos(Math.min(1, Math.hypot(z, down) / (2 * segment)));
  thigh.rotation.x = -Math.atan2(z, down) - bend;
  knee.rotation.x = 2 * bend;
  foot.rotation.x = -thigh.rotation.x - knee.rotation.x;
}

export function createActor(kind) {
  const rig = buildRig(kind);
  const { root, hips, spine, head, mouth, limbs } = rig;
  if (kind === 'player') root.rotation.y = Math.PI;
  const local = new Vector3();
  let time = 0, phase = 0, walk = 0, listen = 0, think = 0, speak = 0, yaw = 0;
  let disposed = false;

  function update(dt, { speed = 0, state = 'idle', target = null } = {}) {
    if (disposed) return;
    dt = MathUtils.clamp(dt, 0, 0.1);
    time += dt;
    const blend = 1 - Math.exp(-12 * dt);
    const moving = state === 'walk' && speed > 0;
    walk += (Number(moving) - walk) * blend;
    listen += (Number(state === 'listen') - listen) * blend;
    think += (Number(state === 'think') - think) * blend;
    speak += (Number(state === 'speak') - speak) * blend;
    if (moving) phase = (phase + speed * dt / (4 * reach)) % 1;

    // Leave the world anchor and control heading alone. Split gaze between
    // torso and neck, returning to neutral as the player leaves the counter.
    let angle = 0;
    if (kind !== 'player' && target) {
      root.worldToLocal(local.copy(target));
      if (local.z >= 0 && Math.hypot(local.x, local.z) <= range) {
        angle = MathUtils.clamp(Math.atan2(local.x, local.z), -1.35, 1.35);
      }
    }
    yaw += (angle - yaw) * blend;

    const cycle = phase * 2 * Math.PI;
    const stride = Math.cos(cycle) * walk;
    const drop = walk * (0.035 + 0.036 * Math.cos(cycle) ** 2);
    hips.position.y = hipHeight - drop;
    const breath = Math.sin(time * 2.8);
    const beat = Math.sin(time * 6.4);
    spine.scale.y = 1 + 0.022 * breath;
    spine.rotation.x = 0.11 * walk + 0.19 * listen + 0.035 * speak * beat;
    spine.rotation.y = yaw * 0.58 - 0.105 * stride;
    head.rotation.y = yaw * 0.42 + 0.105 * stride - 0.16 * think;
    head.rotation.z = 0.18 * listen - 0.12 * think;
    head.rotation.x = -0.08 * walk - 0.13 * listen - 0.14 * think + 0.09 * speak * beat;
    // Playback owns 'speak'. Close immediately even as the pose eases out.
    mouth.scale.y = state === 'speak'
      ? 0.016 + 0.048 * Math.abs(Math.sin(time * 15 + beat))
      : 0.014;

    for (const limb of limbs) {
      const { arm, elbow, side } = limb;
      step(limb, (phase + (side > 0 ? 0.5 : 0)) % 1, walk, drop);
      const pondering = side > 0 ? think : 0;
      const gesture = side < 0 ? speak : 0;
      arm.rotation.z = side * (0.10 + 0.08 * listen + 0.28 * gesture - 0.08 * pondering);
      arm.rotation.x = -side * 0.53 * stride - 1.16 * pondering - gesture * (0.42 + 0.24 * beat);
      elbow.rotation.x = -0.17 - 0.23 * walk - 0.42 * listen - 2.18 * pondering - 0.95 * gesture;
      elbow.rotation.z = -0.63 * pondering;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    rig.dispose();
  }

  update(0);
  return { root, update, dispose };
}
