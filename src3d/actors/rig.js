import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const outfits = {
  player: { skin: 0xc58255, shirt: 0x258c91, trousers: 0x283654, hair: 0x292038 },
  mali: { skin: 0xb96c45, shirt: 0xb53051, trousers: 0x403465, hair: 0x291a28 },
  barista: { skin: 0xd89462, shirt: 0xffebc2, trousers: 0x343336, hair: 0x392321 },
};

export const segment = 0.425;
export const ankleHeight = 0.10;
export const hipHeight = ankleHeight + 2 * segment;

function joint(parent, name, x, y, z) {
  const group = new Group();
  group.name = name;
  group.position.set(x, y, z);
  parent?.add(group);
  return group;
}

// Local forward is +Z. All dimensions are metres, relative to the nearest pivot.
export function buildRig(kind) {
  if (!Object.hasOwn(outfits, kind)) throw new RangeError('Unknown actor kind');
  const { skin, shirt, trousers, hair } = outfits[kind];
  const gold = 0xffbd45, cream = 0xffefce, leather = 0x683a2c, jade = 0x16504b;
  const round = new SphereGeometry(0.5, 16, 12);
  const block = new RoundedBoxGeometry(1, 1, 1, 2, 0.2);
  const materials = new Map();
  const geometries = new Set();

  function part(parent, name, geometry, color, x, y, z, w, h, d) {
    geometries.add(geometry);
    if (!materials.has(color)) materials.set(color, new MeshStandardMaterial({ color, roughness: 0.85 }));
    const mesh = new Mesh(geometry, materials.get(color));
    mesh.name = name;
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  const root = joint(null, kind, 0, 0, 0);
  const hips = joint(root, 'hips', 0, hipHeight, 0);
  const spine = joint(hips, 'spine', 0, 0, 0);
  const head = joint(spine, 'head', 0, 0.52, 0);
  const width = kind === 'barista' ? 0.47 : 0.40;
  part(hips, 'waist', round, trousers, 0, 0, 0, 0.39, 0.24, 0.29);
  part(spine, 'shirt', block, shirt, 0, 0.22, 0, width, 0.5, 0.29);
  part(spine, 'neck', round, skin, 0, 0.48, 0, 0.17, 0.22, 0.17);
  part(head, 'face', round, skin, 0, 0.16, 0, 0.35, 0.39, 0.34);
  part(head, 'hair', round, hair, 0, 0.235, -0.043, 0.38, 0.32, 0.33);
  part(head, 'fringe', round, hair, -0.045, 0.294, 0.092, 0.29, 0.115, 0.13).rotation.z = 0.24;
  part(head, 'nose', round, skin, 0, 0.124, 0.165, 0.042, 0.044, 0.041);
  const mouth = part(head, 'mouth', round, 0x622235, 0, 0.082, 0.155, 0.084, 0.014, 0.024);

  if (kind === 'mali') {
    part(head, 'bun', round, hair, 0, 0.405, -0.09, 0.21, 0.2, 0.21);
    part(head, 'ribbon', round, gold, 0, 0.355, -0.08, 0.23, 0.06, 0.23);
    part(hips, 'wrap skirt', new CylinderGeometry(0.39, 0.5, 1, 20), trousers, 0, -0.19, 0, 0.57, 0.46, 0.42);
    part(hips, 'woven hem', new CylinderGeometry(0.493, 0.5, 1, 20), gold, 0, -0.39, 0, 0.572, 0.027, 0.422);
    part(spine, 'sash', block, gold, 0, 0.24, 0.145, 0.10, 0.55, 0.025).rotation.z = -0.63;
    part(spine, 'belt', block, 0x761d41, 0, 0.025, 0, 0.43, 0.085, 0.33);
  } else if (kind === 'barista') {
    part(head, 'cap', round, jade, 0, 0.326, -0.014, 0.41, 0.225, 0.4);
    part(head, 'visor', round, jade, 0, 0.267, 0.147, 0.39, 0.041, 0.25);
    part(spine, 'apron', block, jade, 0, 0.16, 0.14, 0.36, 0.425, 0.04);
    part(hips, 'apron skirt', block, jade, 0, -0.14, 0.143, 0.395, 0.32, 0.045);
    part(spine, 'pocket', block, 0x32766a, 0, 0.065, 0.16, 0.24, 0.12, 0.02);
    part(spine, 'badge', block, gold, -0.075, 0.29, 0.16, 0.102, 0.045, 0.015);
  } else {
    part(head, 'nape', round, hair, 0, 0.174, -0.095, 0.349, 0.266, 0.204);
    part(spine, 'backpack', block, 0xe89033, 0, 0.225, -0.196, 0.35, 0.41, 0.19);
    part(spine, 'flap', block, 0xffc960, 0, 0.315, -0.286, 0.33, 0.14, 0.045);
    part(spine, 'clasp', block, leather, 0, 0.245, -0.31, 0.055, 0.09, 0.02);
  }

  const limbs = [-1, 1].map(side => {
    const label = side < 0 ? 'left' : 'right';
    part(head, 'ear', round, skin, side * 0.169, 0.14, 0, 0.061, 0.094, 0.057);
    part(head, 'eye', round, 0x241828, side * 0.065, 0.165, 0.158, 0.038, 0.055, 0.024);
    part(head, 'glint', round, cream, side * 0.065 - 0.005, 0.175, 0.169, 0.012, 0.013, 0.006);
    part(head, 'brow', round, hair, side * 0.066, 0.213, 0.151, 0.075, 0.015, 0.018);
    if (kind === 'mali') {
      part(head, 'earring', round, gold, side * 0.181, 0.081, 0.024, 0.04, 0.065, 0.04);
    } else {
      part(spine, 'strap', block, leather, side * 0.129, 0.324, 0.135, 0.046, 0.31, 0.036);
    }

    const arm = joint(spine, label + ' shoulder', side * (width / 2 + 0.039), 0.394, 0);
    const elbow = joint(arm, label + ' elbow', 0, -0.30, 0);
    part(arm, 'sleeve', block, shirt, 0, -0.09, 0, 0.146, 0.302, 0.155);
    part(arm, 'upper arm', round, skin, 0, -0.237, 0, 0.12, 0.218, 0.128);
    part(elbow, 'forearm', round, skin, 0, -0.113, 0, 0.107, 0.33, 0.114);
    part(elbow, label + ' hand', round, skin, 0, -0.303, 0, 0.105, 0.155, 0.103);

    const thigh = joint(hips, label + ' hip', side * 0.104, 0, 0);
    const knee = joint(thigh, label + ' knee', 0, -segment, 0);
    const foot = joint(knee, label + ' ankle', 0, -segment, 0);
    part(thigh, 'trousers', block, trousers, 0, -0.20, 0, 0.18, 0.52, 0.21);
    part(knee, 'calf', block, trousers, 0, -0.187, 0, 0.147, 0.46, 0.16);
    part(foot, 'shoe', block, leather, 0, -0.02, 0.045, 0.164, 0.128, 0.293);
    part(foot, label + ' sole', block, cream, 0, -0.08, 0.045, 0.168, 0.04, 0.3);
    return { side, arm, elbow, thigh, knee, foot };
  });

  function dispose() {
    root.removeFromParent();
    root.clear();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials.values()) material.dispose();
  }
  return { root, hips, spine, head, mouth, limbs, dispose };
}
