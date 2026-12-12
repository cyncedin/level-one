import * as T from 'three'

// Batch static scenery by shape. Colour and transform vary per instance.
export function geometry(root) {
  const shapes = {
    plane: new T.PlaneGeometry(),
    box: new T.BoxGeometry(),
    drum: new T.CylinderGeometry(0.5, 0.5, 1, 12),
    cone: new T.ConeGeometry(0.5, 1, 12),
    ball: new T.SphereGeometry(0.5, 10, 6),
    ring: new T.TorusGeometry(0.4, 0.1, 5, 16),
  }
  const batches = new Map()
  const matte = new T.MeshLambertMaterial()
  const lit = new T.MeshBasicMaterial()
  const route = new T.MeshBasicMaterial({ color: 0x524456 })
  const transform = new T.Object3D()

  /** @param {T.Material} [material] */
  function put(shape, color, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0, material = matte) {
    const key = shape + material.uuid
    if (!batches.has(key)) batches.set(key, { shape, material, items: [] })
    transform.position.set(x, y, z)
    transform.scale.set(w, h, d)
    transform.rotation.set(rx, ry, rz, 'YXZ')
    transform.updateMatrix()
    batches.get(key).items.push([transform.matrix.clone(), new T.Color(color)])
  }

  function finish() {
    for (const { shape, material, items } of batches.values()) {
      const mesh = new T.InstancedMesh(shapes[shape], material, items.length)
      items.forEach(([matrix, color], i) => {
        mesh.setMatrixAt(i, matrix)
        mesh.setColorAt(i, color)
      })
      root.add(mesh)
    }
    batches.clear()
  }

  function sign(label, x, y, z, width, height, background) {
    const material = new T.MeshBasicMaterial()
    const board = new T.Mesh(new T.PlaneGeometry(width, height), material)
    board.position.set(x, y, z)
    root.add(board)
    const canvas = globalThis.document?.createElement('canvas')
    if (canvas) {
      canvas.width = 1024
      canvas.height = Math.round((1024 * height) / width)
      material.map = new T.CanvasTexture(canvas)
      material.map.colorSpace = T.SRGBColorSpace
    }
    function paint(text, fill) {
      board.name = text
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = fill
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.strokeStyle = ctx.fillStyle = '#ffe8a4'
      ctx.lineWidth = 6
      ctx.strokeRect(10, 10, 1004, canvas.height - 20)
      ctx.font = 'bold 112px Georgia, serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(text, 512, canvas.height * 0.53, 930)
      material.map.needsUpdate = true
    }
    paint(label, background)
    return paint
  }

  function light(x, y, z, intensity) {
    const source = new T.PointLight(0xffb35e, intensity, 6, 2)
    source.position.set(x, y, z)
    root.add(source)
    return source
  }

  // Soft contact shadows and pools of lantern light without shadow maps.
  const pixels = new Uint8Array(64 * 64 * 4).fill(255)
  for (let i = 0; i < 64 * 64; i++) {
    const radius = Math.hypot((i % 64) - 31.5, Math.floor(i / 64) - 31.5) / 32
    pixels[i * 4 + 3] = 255 * Math.max(0, 1 - radius) ** 2
  }
  const map = new T.DataTexture(pixels, 64, 64)
  map.magFilter = T.LinearFilter
  map.needsUpdate = true
  const soft = { map, transparent: true, depthWrite: false }
  const amber = new T.MeshBasicMaterial({ ...soft, blending: T.AdditiveBlending })
  const dark = new T.MeshBasicMaterial({ ...soft, opacity: 0.75 })
  const pool = (x, z, w, d) => put('plane', 0xd06a22, x, 0.008, z, w, d, 1, -Math.PI / 2, 0, 0, amber)
  const shadow = (x, z, w, d) => put('plane', 0x1f0e25, x, 0.005, z, w, d, 1, -Math.PI / 2, 0, 0, dark)
  const glow = (x, y, z) => put('plane', 0xff9626, x, y, z, 1.5, 1.5, 1, 0, 0, 0, amber)

  const solid = (shape) => put.bind(null, shape)
  return {
    pool,
    shadow,
    glow,
    box: solid('box'),
    drum: solid('drum'),
    cone: solid('cone'),
    ball: solid('ball'),
    ring: solid('ring'),
    lit,
    route,
    finish,
    sign,
    light,
  }
}
