import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene, Object3D } from 'three'
import { buildDistrict } from './district.js'

function setup(t) {
  const scene = new Scene()
  const district = buildDistrict(scene)
  t.after(() => district.dispose())
  return { scene, ...district }
}

function intersects(colliders, x, z, radius = 0) {
  return colliders.some(
    ({ minX, maxX, minZ, maxZ }) =>
      Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minZ - z, 0, z - maxZ)) <= radius,
  )
}

test('a walker can follow the lane from spawn to Mali and between the café tables', (t) => {
  const { colliders, setMarketComplete } = setup(t)
  const path = [
    [0, 8],
    [0, 1],
    [8, 1],
    [8, -4],
  ]
  for (const done of [false, true]) {
    setMarketComplete(done)
    for (let i = 1; i < path.length; i++) {
      const [x, z] = path[i - 1]
      const [endX, endZ] = path[i]
      for (let step = 0; step <= 100; step++) {
        const px = x + ((endX - x) * step) / 100,
          pz = z + ((endZ - z) * step) / 100
        assert.ok(!intersects(colliders, px, pz, 0.4), `blocked at ${px},${pz}`)
      }
    }
  }
})

test('stalls, counter lip, terrace seats and entire riverbank block movement', (t) => {
  const { colliders } = setup(t)
  for (const box of colliders) {
    assert.deepEqual(Object.keys(box).sort(), ['maxX', 'maxZ', 'minX', 'minZ'])
    assert.ok(box.maxX > box.minX && box.maxZ > box.minZ)
  }
  for (const [x, z] of [
    [0, 0.1],
    [1.8, -1],
    [-6, -4],
    [8, -7],
    [6, -3.6],
    [9.54, -3.6],
    [6, -2.74],
  ]) {
    assert.ok(intersects(colliders, x, z), `missing solid at ${x},${z}`)
  }
  for (let z = -14; z <= 12; z += 0.25) assert.ok(intersects(colliders, 10.55, z))
  assert.ok(!intersects(colliders, 9.6, 3, 0.4))
})

test('optional models have distinct slots at ground, tabletop, counter and garland heights', (t) => {
  const { anchors, scene } = setup(t)
  assert.deepEqual(anchors.map((a) => a.type).sort(), ['cafePair', 'fern', 'lamp', 'palm', 'ramen', 'stall'])
  for (const { position, yaw } of anchors) {
    assert.equal(position.length, 3)
    assert.ok([...position, yaw].every(Number.isFinite))
  }
  const height = (type) => anchors.find((a) => a.type === type).position[1]
  assert.equal(height('cafePair'), 0.82)
  assert.equal(height('ramen'), 0.93)
  assert.ok(height('lamp') > 2.5)
  assert.ok(scene.getObjectByName('Night Market'))
  assert.ok(scene.getObjectByName('Riverside Café'))
})

test('the route lights only between winning the market and completing the café', (t) => {
  const { scene, setMarketComplete, update } = setup(t)
  function snapshot() {
    const lights = [],
      colors = [],
      visible = [],
      signs = []
    scene.traverse((o) => {
      if (o.isPointLight) lights.push(o.intensity)
      if (o.isInstancedMesh) {
        colors.push(o.material.color.getHex())
        visible.push(o.material.visible)
      }
      if (o.name) signs.push(o.name)
    })
    return { lights, colors, visible, signs }
  }
  const initial = snapshot()
  setMarketComplete(true)
  const win = snapshot()
  assert.ok(win.signs.includes('Café • Open'))
  assert.ok(win.lights.some((n, i) => n > initial.lights[i]))
  assert.notDeepEqual(win.colors, initial.colors)
  const arrows = win.colors.findIndex((color, i) => color !== initial.colors[i])
  assert.equal(initial.visible[arrows], false)
  assert.equal(win.visible[arrows], true)
  setMarketComplete(true)
  update(1 / 60)
  assert.deepEqual(snapshot(), win)
  setMarketComplete(true, true)
  const finished = { ...initial, signs: win.signs }
  assert.deepEqual(snapshot(), finished)
  setMarketComplete(false)
  assert.deepEqual(snapshot(), initial)
  // A completed session can restore directly without showing the route.
  setMarketComplete(true, true)
  assert.deepEqual(snapshot(), finished)
  setMarketComplete(true)
  assert.deepEqual(snapshot(), win)
  setMarketComplete(false)
  assert.deepEqual(snapshot(), initial)
})

test('teardown releases shared resources once and leaves other lanes intact', () => {
  const scene = new Scene()
  const player = new Object3D()
  scene.add(player)
  const district = buildDistrict(scene)
  const releases = new Map()
  scene.traverse((o) => {
    for (const item of [o.geometry, o.material, o.material?.map, o.isInstancedMesh && o]) {
      if (!item || releases.has(item)) continue
      releases.set(item, 0)
      item.addEventListener('dispose', () => releases.set(item, releases.get(item) + 1))
    }
  })
  district.dispose()
  district.dispose()
  assert.deepEqual(scene.children, [player])
  assert.ok(releases.size > 0)
  for (const count of releases.values()) assert.equal(count, 1)
})
