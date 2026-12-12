import { Box3, MathUtils, Ray, Raycaster, Vector3 } from 'three';

const radius = 0.32;
const pace = 1.6;
const directions = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

function turn(from, to, blend) {
  const delta = to - from;
  return from + Math.atan2(Math.sin(delta), Math.cos(delta)) * blend;
}

// Slice travel below the circle radius, then slide on the unblocked axis.
// At a box corner only the intersecting chord of the circle needs clearance.
function slide(value, delta, cross, boxes, axis, other, min, max) {
  let next = MathUtils.clamp(value + delta, min + radius, max - radius);
  for (const box of boxes) {
    const gap = cross - MathUtils.clamp(cross, box.min[other], box.max[other]);
    if (Math.abs(gap) >= radius) continue;
    const clearance = Math.sqrt(radius ** 2 - gap ** 2);
    if (delta > 0 && value <= box.min[axis]) {
      next = Math.min(next, box.min[axis] - clearance);
    } else if (delta < 0 && value >= box.max[axis]) {
      next = Math.max(next, box.max[axis] + clearance);
    }
  }
  return next;
}

function typing(target) {
  return target?.isContentEditable || target?.closest?.('input, textarea, select, [role="textbox"]');
}

export function createControls({ canvas, camera, player, colliders }) {
  const doc = canvas.ownerDocument;
  const win = doc.defaultView;
  const position = player.position;
  const boxes = colliders.map(({ minX, maxX, minZ, maxZ }) =>
    new Box3(new Vector3(minX, -Infinity, minZ), new Vector3(maxX, Infinity, maxZ)));
  const keys = new Set();
  const velocity = new Vector3();
  const wish = new Vector3();
  let drag = null;
  let npc = null;
  let yaw = 0;
  let lift = 1.45;
  let blend = 0;
  let subjectDistance = 0;
  let distance = Infinity;
  let disposed = false;
  player.rotation.y = Math.PI;

  function release() {
    const id = drag?.id;
    drag = null;
    if (id != null && canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
  }

  function stop() {
    keys.clear();
    velocity.set(0, 0, 0);
    release();
  }

  function down(event) {
    if (event.code === 'Escape' || typing(event.target)) return stop();
    if (npc || !Object.hasOwn(directions, event.code) || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!event.repeat) keys.add(event.code);
    if (keys.has(event.code)) event.preventDefault();
  }

  function startDrag(event) {
    if (npc || drag || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture?.(drag.id);
  }

  function rotate(event) {
    if (!drag || event.pointerId !== drag.id) return;
    yaw -= (event.clientX - drag.x) * 0.005;
    lift = MathUtils.clamp(lift + (event.clientY - drag.y) * 0.01, 0.4, 3);
    drag.x = event.clientX;
    drag.y = event.clientY;
  }

  const cleanup = [];
  function listen(target, type, handler) {
    target.addEventListener(type, handler);
    cleanup.push(() => target.removeEventListener(type, handler));
  }
  listen(win, 'keydown', down);
  listen(win, 'keyup', event => keys.delete(event.code));
  listen(win, 'blur', stop);
  listen(doc, 'visibilitychange', stop);
  listen(doc, 'focusin', event => { if (typing(event.target)) stop(); });
  listen(canvas, 'pointerdown', startDrag);
  listen(canvas, 'pointermove', rotate);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    listen(canvas, type, event => { if (event.pointerId === drag?.id) release(); });
  }

  function walk(dt) {
    wish.set(0, 0, 0);
    for (const code of keys) {
      const [x, z] = directions[code];
      wish.x += x;
      wish.z += z;
    }
    wish.normalize().multiplyScalar(pace).applyAxisAngle(up, yaw);
    let travelled = 0;
    const steps = Math.ceil(dt * 60);
    const step = dt / steps;
    for (let i = 0; i < steps; i++) {
      velocity.lerp(wish, 1 - Math.exp(-14 * step));
      if (velocity.lengthSq() < 0.0001) velocity.set(0, 0, 0);
      const { x, z } = position;
      position.x = slide(x, velocity.x * step, z, boxes, 'x', 'z', -12, 12);
      position.z = slide(z, velocity.z * step, position.x, boxes, 'z', 'x', -14, 12);
      travelled += Math.hypot(position.x - x, position.z - z);
    }
    if (wish.lengthSq()) {
      player.rotation.y = turn(player.rotation.y, Math.atan2(wish.x, wish.z), 1 - Math.exp(-12 * dt));
    }
    return travelled / dt;
  }

  const up = new Vector3(0, 1, 0);
  const pivot = new Vector3();
  const aim = new Vector3();
  const arm = new Vector3();
  const hit = new Vector3();
  const ray = new Ray();
  const caster = new Raycaster();
  const hits = [];

  function checkScenery(object) {
    if (!object.visible || object === player || object === npc) return;
    if (object.isMesh) {
      hits.length = 0;
      caster.intersectObject(object, false, hits);
      if (hits.length) caster.far = hits[0].distance;
    }
    for (const child of object.children) checkScenery(child);
  }

  // The district supplies footprints. Check rendered scenery too, including
  // overhangs and optional foliage that have no movement collider.
  function clearLength(length) {
    ray.set(pivot, arm);
    for (const box of boxes) {
      if (ray.intersectBox(box, hit)) length = Math.min(length, pivot.distanceTo(hit) - 0.22);
    }
    const scene = player.parent;
    if (scene) {
      caster.set(pivot, arm);
      caster.far = length + 0.22;
      checkScenery(scene);
      length = caster.far - 0.22;
    }
    return Math.max(0.05, length);
  }

  function follow(dt) {
    const ease = 1 - Math.exp(-8 * dt);
    blend = MathUtils.lerp(blend, npc ? 1 : 0, ease);
    pivot.copy(position);
    pivot.y += 1.4;
    aim.copy(pivot);
    if (npc) {
      const dx = npc.position.x - position.x;
      const dz = npc.position.z - position.z;
      subjectDistance = Math.hypot(dx, dz);
      yaw = turn(yaw, Math.atan2(-dx, -dz), ease);
      player.rotation.y = turn(player.rotation.y, Math.atan2(dx, dz), ease);
    }
    arm.set(0.72 * blend, MathUtils.lerp(lift, 0.32, blend), MathUtils.lerp(3.6, 1.55, blend));
    arm.applyAxisAngle(up, yaw);
    const length = arm.length();
    arm.normalize();
    const limit = clearLength(length);
    distance = distance > limit ? limit : MathUtils.lerp(distance, limit, ease);
    camera.position.copy(pivot).addScaledVector(arm, distance);
    aim.x -= Math.sin(yaw) * subjectDistance * blend;
    aim.z -= Math.cos(yaw) * subjectDistance * blend;
    aim.y += MathUtils.lerp(-0.28, 0.13, blend);
    camera.lookAt(aim);
  }

  player.parent?.updateMatrixWorld();
  follow(0);
  return {
    update(dt) {
      if (disposed || !Number.isFinite(dt) || dt <= 0) return 0;
      dt = Math.min(dt, 0.5);
      const speed = npc ? 0 : walk(dt);
      follow(dt);
      return speed;
    },
    focus(root) {
      stop();
      npc = root;
    },
    dispose() {
      disposed = true;
      stop();
      for (const remove of cleanup) remove();
    },
  };
}
