import * as T from 'three'

const teak = 0x713833
const gold = 0xffb94b
const cream = 0xffdd91

export function skyline(root, { box, ball, cone, drum, lit }) {
  const sky = new T.Mesh(
    new T.SphereGeometry(52, 32, 20),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying float elevation;
      void main(){ elevation=position.y/52.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying float elevation;
      void main(){
        vec3 dusk=mix(vec3(1.,.37,.21),vec3(.19,.11,.36),smoothstep(.03,.31,elevation));
        gl_FragColor=vec4(mix(dusk,vec3(.012,.023,.11),smoothstep(.24,.61,elevation)),1.);
        #include <colorspace_fragment>
      }`,
    }),
  )
  sky.renderOrder = -1
  root.add(sky)
  for (let i = 0; i < 48; i++) {
    const a = (i * Math.PI) / 24
    const x = Math.sin(a),
      z = Math.cos(a)
    ball(0x514678, 32 * x, -2, 32 * z, 19, 17 + 5 * Math.sin(i * 7), 17, 0, 0, 0, lit)
    ball(0x193858, 24 * x, -1, 24 * z, 12, 9 + 4 * Math.cos(i * 2), 12, 0, 0, 0, lit)
    for (let j = 0; j < 4; j++) {
      const r = 16 + j
      ball([0x154449, 0x195957, 0x276658, 0x133748][j], x * r, 1 + Math.sin(i + j), z * r, 4, 4, 4)
    }
    if (i % 3 === 0) drum(cream, 26 * x, 7 + 5 * Math.sin(i * 13), 26 * z, 0.26, 0.43, 0.26, 0, 0, 0, lit)
  }

  // Stepped chedi flanked by paired gables.
  for (let i = 0; i < 4; i++) box(0xba6551, -6, 0.15 + i * 0.3, -12, 8 - i * 0.5, 0.3, 4 - i * 0.35)
  drum(gold, -6, 2.3, -12, 2.2, 2.3, 2.2)
  ball(gold, -6, 3.6, -12, 2.6, 3, 2.6)
  cone(gold, -6, 5.7, -12, 1.65, 4.2, 1.65, 0, 0, 0, lit)
  for (let i = 0; i < 8; i++) drum(cream, -6, 3 + i * 0.4, -12, 2.8 - i * 0.31, 0.09, 2.8 - i * 0.31, 0, 0, 0, lit)
  for (const x of [-8.5, -3.5]) {
    box(teak, x, 2, -12, 1.8, 2, 2)
    box(cream, x, 2, -10.98, 0.8, 1.6, 0.06, 0, 0, 0, lit)
    for (const side of [-1, 1])
      for (let i = 0; i < 3; i++) {
        const dx = side * (0.75 - i * 0.12),
          y = 3 + i * 0.54
        box(0xac3841, x + dx, y, -12, 2 - i * 0.3, 0.2, 2.8, 0, 0, -side * 0.7)
        box(gold, x + dx, y, -10.57, 2 - i * 0.3, 0.12, 0.1, 0, 0, -side * 0.7, lit)
        cone(gold, x + dx * 2, y - 0.32, -10.57, 0.19, 0.72, 0.19, 0, 0, -side * 0.35, lit)
      }
  }
}

export function lantern(g, x, y, z) {
  g.ball(0xff9837, x, y, z, 0.38, 0.52, 0.38, 0, 0, 0, g.lit)
  for (const dy of [-0.23, 0.23]) g.drum(teak, x, y + dy, z, 0.21, 0.06, 0.21)
  g.glow(x, y, z + 0.05)
  for (const dy of [-0.14, 0, 0.14])
    g.drum(0xffcb51, x, y + dy, z, dy ? 0.33 : 0.39, 0.024, dy ? 0.33 : 0.39, 0, 0, 0, g.lit)
  g.drum(gold, x, y - 0.35, z, 0.05, 0.2, 0.05)
}

export function shop(g, x, z, cafe = false, label = 'Night Market') {
  const { box, ball, lit, sign } = g
  const cloth = cafe ? [0x147677, 0x20928e] : [0xb82f50, 0xe14c59]
  box(teak, x, 1.45, z - 1, 4, 2.9, 0.18)
  for (let i = -4; i <= 4; i++) {
    box(i % 2 ? 0x9e5040 : 0x844032, x + i * 0.44, 1.38, z - 0.89, 0.42, 2.76, 0.08)
    if (cafe) box(cream, x + i * 0.44, 1.67, z - 0.83, 0.35, 1.06, 0.04, 0, 0, 0, lit)
  }
  for (const s of [-1, 1]) {
    box(teak, x + s * 1.88, 1.5, z + 1, 0.14, 3, 0.14)
    box(teak, x + s * 1.88, 1.48, z, 0.13, 0.14, 2)
    lantern(g, x + s * 1.59, 2.16, z + 1.24)
  }
  for (let i = 0; i < 16; i++) {
    const px = x + (i - 7.5) * 0.28,
      color = cloth[i % 2]
    box(color, px, 3.06, z, 0.282, 0.11, 2.86, 0.29)
    ball(color, px, 2.6, z + 1.36, 0.29, 0.43, 0.11)
    box(gold, px, 2.66, z + 1.41, 0.28, 0.045, 0.04)
  }
  box(teak, x, 2.97, z + 1.39, 3.24, 0.69, 0.13)
  return sign(cafe ? 'Riverside Café' : label, x, 2.97, z + 1.46, 3.12, 0.58, cafe ? '#103c4c' : '#65243b')
}

export function table(g, x, z) {
  g.drum(teak, x, 0.39, z, 0.18, 0.78, 0.18)
  g.drum(teak, x, 0.06, z, 0.71, 0.12, 0.71)
  g.drum(0xc47b48, x, 0.77, z, 1.26, 0.1, 1.26)
  for (const side of [-1, 1]) {
    g.drum(teak, x, 0.24, z + side * 0.86, 0.24, 0.48, 0.24)
    g.drum(0x2c9089, x, 0.49, z + side * 0.86, 0.5, 0.1, 0.5)
  }
}

export function palm(g, x, z) {
  g.drum(0x834535, x, 1.9, z, 0.31, 3.8, 0.31)
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4
    g.ball(
      i % 2 ? 0x206b56 : 0x36915c,
      x + Math.sin(a),
      3.8 + 0.35 * Math.cos(i * 4),
      z + Math.cos(a),
      0.63,
      0.22,
      2.8,
      0.24 * Math.sin(i),
      a,
    )
  }
}

export function fern(g, x, z) {
  g.drum(0xb14d35, x, 0.26, z, 0.7, 0.52, 0.7)
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4
    g.ball(
      i % 2 ? 0x329665 : 0x196149,
      x + 0.23 * Math.sin(a),
      0.64,
      z + 0.23 * Math.cos(a),
      0.24,
      0.88,
      0.16,
      0.9,
      a,
    )
    if (i % 3 === 0) g.ball(0xe33477, x + 0.32 * Math.sin(a), 0.92, z + 0.32 * Math.cos(a), 0.19, 0.17, 0.19)
  }
}
