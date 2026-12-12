import * as T from 'three'
import { geometry } from './scenery/geometry.js'
import { skyline, shop, table, palm, fern, lantern } from './scenery/landmarks.js'

const teak = 0x713833
const honey = 0xffbe57

function waterfront(g) {
  const { box, drum, lit } = g
  box(0x146080, 16, -0.32, 0, 11, 0.1, 30)
  for (let i = 0; i < 180; i++) {
    const x = 10.7 + ((i * 1.73) % 9)
    box(
      i % 9 === 0 ? honey : 0x4289a0,
      x,
      -0.26,
      13 * Math.sin(37 * i),
      0.22 + 0.55 * Math.abs(Math.cos(i)),
      0.01,
      0.05,
      0,
      0,
      0,
      lit,
    )
  }
  for (let i = -14; i <= 12; i += 2) {
    drum(teak, 10.52, 0.41, i, 0.19, 0.82, 0.19)
    drum(honey, 10.52, 0.84, i, 0.22, 0.08, 0.22, 0, 0, 0, lit)
  }
  box(teak, 10.52, 0.62, -1, 0.1, 0.1, 26)
}

function paving(g) {
  g.box(0x513d50, -0.75, -0.18, -1, 22.5, 0.32, 26)
  const stones = [0x846370, 0x986e71, 0x916871, 0x896770]
  for (let row = 0; row < 32; row++) {
    for (let col = 0; col < 18; col++) {
      const x = -11.375 + col * 1.25,
        z = -13.59375 + row * 0.8125
      const path = Math.abs(x) < 2 || (Math.abs(z - 1) < 1.3 && x > 0) || (x > 5 && z < 1)
      g.box(path ? stones[(col * 7 + row * 3 + col * row) % 4] : 0x625365, x, -0.03, z, 1.227, 0.06, 0.794)
    }
  }
}

function counter(g, x, z) {
  g.box(teak, x, 0.43, z, 3.66, 0.86, 0.54)
  for (let i = -7; i <= 7; i++) g.box(i % 2 ? 0xa74c38 : 0xb7643b, x + i * 0.24, 0.44, z + 0.28, 0.22, 0.76, 0.05)
  g.box(0xea9c57, x, 0.88, z, 3.8, 0.1, 0.65)
}

function market(g) {
  shop(g, 0, -1.35)
  counter(g, 0, -0.18)
  // Woven bags and noodle bowl leave a clear sightline to Mali.
  for (const x of [-1.37, -0.94]) {
    g.ring(honey, x, 1.33, -0.17, 0.3, 0.31, 0.22)
    g.box(0xe29143, x, 1.12, -0.17, 0.38, 0.38, 0.22)
    g.box(0xa63a42, x, 1.1, -0.05, 0.38, 0.11, 0.02)
  }
  g.ball(0xffedc1, 1.42, 1.02, -0.17, 0.41, 0.22, 0.41)
  g.drum(0xe48a3b, 1.42, 1.09, -0.17, 0.34, 0.03, 0.34)
  for (const x of [1.44, 1.49]) g.box(teak, x, 1.21, -0.17, 0.016, 0.39, 0.016, 0, 0, -0.42)
  g.light(0, 2.19, 0.74, 13)
  g.pool(0, 1, 5, 3)
}

function garland(g) {
  // Follow the open lane, with one suspended span turning towards the river.
  const posts = [
    [1.88, -0.35],
    [4.1, -0.35],
    [6.12, -5.6],
  ]
  g.drum(teak, 4.1, 1.55, -0.35, 0.13, 3.1, 0.13)
  for (let i = 1; i < posts.length; i++) {
    const [x, z] = posts[i - 1]
    const dx = posts[i][0] - x,
      dz = posts[i][1] - z
    const length = Math.hypot(dx, dz)
    const height = (t) => 3.08 - 1.6 * t * (1 - t)
    for (let j = 0; j < 12; j++) {
      const t = (j + 0.5) / 12,
        y = height(t)
      const rise = height((j + 1) / 12) - height(j / 12)
      g.box(
        teak,
        x + t * dx,
        y,
        z + t * dz,
        Math.hypot(length / 12, rise) + 0.01,
        0.023,
        0.023,
        0,
        -Math.atan2(dz, dx),
        Math.atan2(rise, length / 12),
      )
      g.ball(0xffda84, x + t * dx, y - 0.08, z + t * dz, 0.11, 0.15, 0.11, 0, 0, 0, g.lit)
    }
  }
  lantern(g, 4.1, 2.76, -0.35)
  for (let i = 0; i < 14; i++) {
    const x = Math.min(8, 1.6 + i * 0.8),
      z = 1.12 - Math.max(0, i - 8) * 0.92
    const angle = i < 8 ? 0 : i === 8 ? Math.PI / 4 : Math.PI / 2
    for (const side of [-1, 1]) {
      const offset = side * 0.085
      g.box(
        0xffffff,
        x + offset * Math.sin(angle),
        0.012,
        z + offset * Math.cos(angle),
        0.31,
        0.018,
        0.075,
        0,
        angle + side * 0.66,
        0,
        g.route,
      )
    }
  }
}

export function buildDistrict(scene) {
  const root = new T.Group()
  root.name = 'Chiang Mai'
  scene.add(root)
  const g = geometry(root)
  const colliders = []
  function block(x, z, w, d) {
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 })
  }
  // Permanent furnishings sit beside the optional models. Each slot stays
  // empty for its loader, including a second place setting on the terrace.
  const anchors = [
    { type: 'stall', position: [-6, 0, 2], yaw: Math.PI / 2 },
    { type: 'palm', position: [9.5, 0, 5], yaw: 0 },
    { type: 'fern', position: [-2.6, 0, -0.42], yaw: 0 },
    { type: 'lamp', position: [2.99, 2.68, -0.35], yaw: 0 },
    { type: 'ramen', position: [0.83, 0.93, -0.18], yaw: 0 },
    { type: 'cafePair', position: [6, 0.82, -3.6], yaw: 0 },
  ]
  root.add(new T.HemisphereLight(0xffe3ec, 0xc591ab, 1.36))
  skyline(root, g)
  paving(g)
  waterfront(g)
  block(11.25, -1, 1.5, 26)
  block(-6, -12, 8, 4)
  // Mark reserved footprints even on a cold start with no optional files.
  for (const [x, z, w, d] of [
    [-6, 2, 2.6, 3.8],
    [9.5, 5, 0.65, 0.65],
    [-2.6, -0.42, 0.72, 0.72],
  ]) {
    g.box(teak, x, -0.018, z, w, 0.04, d)
    for (const side of [-1, 1]) {
      g.box(honey, x + (side * w) / 2, 0.026, z, 0.035, 0.05, d)
      g.box(honey, x, 0.026, z + (side * d) / 2, w, 0.05, 0.035)
    }
    block(x, z, w, d)
  }

  market(g)
  block(0, -1.28, 4, 2.35)
  block(0, -0.18, 3.8, 0.65)
  for (const [x, z] of [
    [-6, -3.9],
    [-9, 7.2],
  ]) {
    shop(g, x, z, false, z < 0 ? 'Fresh Fruit' : 'Spices')
    counter(g, x, z + 1.16)
    block(x, z + 0.18, 4, 2.65)
    for (let i = 0; i < 12; i++)
      g.ball(i % 3 ? honey : 0xda4933, x - 1.48 + i * 0.27, 1.06, z + 1.16, 0.28, 0.27, 0.28)
  }

  const paintCafe = shop(g, 8, -6.65, true)
  // A second, higher roof above the riverside veranda.
  for (const side of [-1, 1]) {
    g.box(0x12616a, 8 + side * 1.11, 3.84, -6.85, 2.71, 0.17, 3, 0, 0, -side * 0.53)
    g.box(honey, 8 + side * 1.11, 3.84, -5.33, 2.71, 0.1, 0.08, 0, 0, -side * 0.53)
    g.cone(honey, 8 + side * 2.26, 3.48, -5.33, 0.16, 0.62, 0.16, 0, 0, -side * 0.47)
    g.box(teak, 8 + side * 0.53, 3.53, -5.5, 1.06, 0.56, 0.12)
  }
  g.ball(honey, 8, 4.49, -5.33, 0.23, 0.23, 0.23, 0, 0, 0, g.lit)
  counter(g, 8, -7.08)
  block(8, -6.63, 4, 2.31)
  g.light(8, 2.23, -5.07, 5)
  for (const x of [6, 9.54]) {
    table(g, x, -3.6)
    block(x, -3.6, 1.26, 2.24)
  }
  g.drum(0xfff1d2, 9.36, 0.96, -3.6, 0.23, 0.28, 0.23)
  g.ring(0xfff1d2, 9.5, 0.97, -3.6, 0.14, 0.16, 0.14)
  g.drum(0x512626, 9.36, 1.105, -3.6, 0.19, 0.01, 0.19)
  g.drum(0xffefcb, 9.8, 0.84, -3.6, 0.39, 0.04, 0.39)
  g.ball(0xc87934, 9.8, 0.93, -3.6, 0.29, 0.17, 0.29)
  g.ring(0xffd58a, 9.8, 1, -3.6, 0.18, 0.18, 0.09, Math.PI / 2)
  for (const [x, z] of [
    [-5, 4.5],
    [4, -8],
    [9, -11],
    [-10, -6],
  ]) {
    palm(g, x, z)
    block(x, z, 0.45, 0.45)
  }
  for (const [x, z] of [
    [2.47, -0.66],
    [-3.5, 4],
    [5, -6.2],
    [9.7, 1],
    [-8, 5],
  ]) {
    fern(g, x, z)
    block(x, z, 0.76, 0.76)
  }
  garland(g)
  block(4.1, -0.35, 0.2, 0.2)
  const guide = g.light(4.12, 1.85, 1, 0)
  g.pool(8, -4.4, 4, 4)
  for (const x of [6, 9.54]) g.shadow(x, -3.6, 2.4, 3)
  for (const [x, z] of [
    [0, -1.35],
    [8, -6.65],
    [-6, -3.9],
    [-9, 7.2],
  ])
    g.shadow(x, z, 7, 5)
  g.finish()

  let marketComplete = false
  function setMarketComplete(value, cafeComplete = false) {
    // The café stays open for revisits, but only an unfinished stop needs directions.
    const guiding = value && !cafeComplete
    guide.intensity = guiding ? 8 : 0
    g.route.visible = guiding
    g.route.color.setHex(guiding ? 0xffd16a : 0x524456)
    if (marketComplete === value) return
    marketComplete = value
    paintCafe(value ? 'Café • Open' : 'Riverside Café', value ? '#9b391c' : '#103c4c')
  }
  setMarketComplete(false)

  let disposed = false
  function dispose() {
    if (disposed) return
    disposed = true
    root.removeFromParent()
    const resources = new Set()
    root.traverse((node) => {
      if (node instanceof T.InstancedMesh || node instanceof T.Light) resources.add(node)
      if (node instanceof T.Mesh) {
        resources.add(node.geometry)
        for (const material of [node.material].flat()) {
          resources.add(material)
          if (material.map) resources.add(material.map)
        }
      }
    })
    for (const resource of resources) resource.dispose()
  }
  // The district is static between progress events.
  return { colliders, anchors, update(_dt) {}, setMarketComplete, dispose }
}
