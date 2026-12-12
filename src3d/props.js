import { Box3, Group, LoadingManager, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// Only these self-contained GLBs belong to the walk. Cup credit in assets/cafe/CREDITS.md.
const routes = new Map([
  ['palm', ['/assets/district/palm.glb']],
  ['fern', ['/assets/district/fern.glb']],
  ['stall', ['/assets/district/stall.glb']],
  ['lamp', ['/assets/district/lamp.glb']],
  ['ramen', ['/assets/district/ramen.glb']],
  ['cafePair', ['/assets/cafe/cafe-pair.glb', '/assets/cafe/cup.glb']],
]);

function createLoader() {
  const allowed = new Set([...routes.values()].flat());
  const manager = new LoadingManager().setURLModifier(url => {
    if (allowed.has(url) || url.startsWith('blob:')) return url;
    throw new Error('Expected an embedded GLB resource');
  });
  return new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
}

// Fit once in local space. Clones share geometry, materials and textures.
function fit(model, type) {
  const box = new Box3().setFromObject(model, true);
  const { x, y, z } = box.getSize(new Vector3());
  if (!(x > 0 && y > 0 && z > 0 && Number.isFinite(x + y + z))) return null;

  const root = new Group();
  root.name = type;
  const center = box.getCenter(new Vector3());
  model.position.sub(center);
  model.position.y += y / 2;
  const fitted = new Group();
  fitted.add(model);
  root.add(fitted);

  // Relative to height, the streetlamp's narrow side is 0.21 and the paper shade's is 0.53.
  const standingLamp = type === 'lamp' && Math.min(x, z) < 0.35 * y;
  let scale;
  switch (type) {
    case 'palm': scale = 4.2 / y; break;
    case 'fern': scale = 0.92 / Math.max(x, z); break;
    case 'ramen': scale = 0.26 / Math.max(x, z); break;
    case 'cafePair': scale = 0.12 / y; break;
    case 'stall':
      // The travel stall opens along +X. A front-facing replacement is wider on X.
      if (z > x) fitted.rotation.y = -Math.PI / 2;
      scale = Math.min(2.75 / y, 3 / Math.max(x, z));
      break;
    case 'lamp': {
      if (standingLamp) {
        // Keep the two heads parallel to the garland and below its bulbs.
        scale = 2.4 / y;
        if (z > x) fitted.rotation.y = Math.PI / 2;
        break;
      }
      // The anchor is the wire. Suspend the painted lantern by its top loop.
      scale = 0.56 / y;
      fitted.position.y = -0.56;
      const shade = model.getObjectByProperty('isMesh', true)?.material;
      if (shade?.emissive) {
        shade.emissive.setHex(0xff963e);
        shade.emissiveIntensity = 0.18;
      }
      break;
    }
  }
  fitted.scale.setScalar(scale);
  return { root, standingLamp };
}

function release(root) {
  const resources = new Set();
  const images = new Set();
  root.traverse(node => {
    if (node.geometry) resources.add(node.geometry);
    if (!node.material) return;
    for (const material of [node.material].flat()) {
      if (resources.has(material)) continue;
      resources.add(material);
      for (const value of Object.values(material)) {
        if (!value?.isTexture) continue;
        resources.add(value);
        if (value.image?.close) images.add(value.image);
      }
    }
  });
  for (const resource of resources) resource.dispose();
  for (const image of images) image.close();
}

export function mountProps(scene, anchors, loader = createLoader()) {
  const placements = Map.groupBy(anchors, anchor => anchor.type);
  const mounted = new Group();
  let disposed = false;
  scene.add(mounted);

  async function place(type, locations) {
    for (const url of routes.get(type)) {
      let model;
      try {
        ({ scene: model } = await loader.loadAsync(url));
      } catch {
        if (disposed) return;
        continue;
      }
      if (disposed) {
        release(model);
        return;
      }
      const template = fit(model, type);
      if (!template) {
        release(model);
        continue;
      }
      for (const { position, yaw } of locations) {
        const prop = template.root.clone();
        prop.position.fromArray(position);
        if (template.standingLamp) prop.position.y = 0;
        prop.rotation.y = yaw;
        mounted.add(prop);
      }
      return;
    }
  }

  for (const [type, locations] of placements) {
    if (routes.has(type)) void place(type, locations);
  }
  return () => {
    if (disposed) return;
    disposed = true;
    mounted.removeFromParent();
    release(mounted);
    mounted.clear();
  };
}
