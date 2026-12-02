import * as THREE from 'three'

/**
 * World layout (units ≈ metres). The network campus runs along x behind the "data wall": the latency series
 * standing in the field as one pillar per measurement.
 */
export const SITE = {
  client: new THREE.Vector3(-170, 0, -70),
  router: new THREE.Vector3(0, 0, -70),
  server: new THREE.Vector3(175, 0, -70),
} as const

/** Lane heights / offsets of the fibre links (request out on one lane, reply back on the other). */
export const LINK = { height: 24, lanes: { out: -4.5, back: 4.5 } } as const

export const WALL = { z: 70, spacing: 7.4, msToHeight: 1.25, width: 3.6 } as const

/** x of pillar i in a series of n. */
export const pillarX = (i: number, n: number): number => (i - (n - 1) / 2) * WALL.spacing
export const pillarHeight = (ms: number): number => Math.max(0.5, ms * WALL.msToHeight)

/* ---------- terrain: value noise, flattened around the campus ---------- */
const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
function noise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y)
  const xf = x - xi, yf = y - yi
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf)
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
export function fbm(x: number, y: number, octaves = 5): number {
  let sum = 0, amp = 0.5, f = 1
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x * f, y * f)
    f *= 2
    amp *= 0.5
  }
  return sum
}

/** Ground height: flat pad under the campus and the wall, rolling dunes and ridges further out. */
export function surfaceHeight(x: number, z: number): number {
  const r = Math.hypot(x / 1.35, z)
  const rise = Math.min(1, Math.max(0, (r - 330) / 900))
  const dunes = (fbm(x / 260 + 11, z / 260 - 4) - 0.45) * 150
  const ridge = Math.max(0, fbm(x / 700 - 3, z / 700 + 9) - 0.5) * 900
  return (dunes + ridge) * rise * rise
}
