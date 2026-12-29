import { createNoise } from './random'
import { withNormals } from './terrain'
import type { MeshData } from './surfaceNets'

export const RISE = 0.5
export const CYCLES = 6
export const REST_CYCLE = 3
export const LIMBS = ['handR', 'footL', 'handL', 'footR'] as const
export type Limb = (typeof LIMBS)[number]

export interface Hold {
  u: number
  y: number
  out: number
  half: number
}

// La pared mira hacia +z local; la mano derecha del escalador cae del lado u positivo.
const PLAN: Record<Limb, { u: number; first: number; out: number }> = {
  handR: { u: 0.2, first: 1.5, out: 0.12 },
  handL: { u: -0.2, first: 1.75, out: 0.12 },
  footL: { u: -0.15, first: 0.28, out: 0.17 },
  footR: { u: 0.15, first: 0.53, out: 0.17 },
}

const { random, ridged, fbm } = createNoise(63)
export const meander = (y: number) => Math.sin(y * 1.15) * 0.16
const smooth = (x: number, from: number, to: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

export const HOLDS = Object.fromEntries(
  LIMBS.map((limb) => {
    const { u, first, out } = PLAN[limb]
    return [limb, Array.from({ length: CYCLES + 1 }, (_, i): Hold => {
      const y = first + i * RISE + (random() - 0.5) * 0.07
      return { u: u + meander(y) + (random() - 0.5) * 0.08, y, out: out + random() * 0.03, half: 0.1 }
    })]
  }),
) as Record<Limb, Hold[]>

export const NICHE: Hold = { u: 0.62, y: 2.05, out: 0.36, half: 0.21 }

const SHELVES = [...Object.values(HOLDS).flat(), NICHE]

export const slope = (y: number) => (y > 0 ? Math.max(0.25, 2.2 - 0.24 * y) : 2.2 - y * 0.1)

function bare(angle: number, y: number) {
  const nx = Math.sin(angle) * 1.6, nz = Math.cos(angle) * 1.6
  const route = 1 - smooth(Math.abs(angle), 0.3, 0.75)
  // Bancos de roca escalonados y grietas verticales, como en el resto de la montaña.
  const level = ridged(nx * 0.8, y * 0.5, nz * 0.8, 3) * 6
  const bank = (Math.floor(level) + smooth(level % 1, 0.62, 1)) / 6
  const cleft = smooth(Math.abs(fbm(nx * 2.2, y * 0.22, nz * 2.2, 2)), 0.07, 0) * 0.3
  const relief = (bank - 0.55) * 1.15 + fbm(nx * 4, y * 2.6, nz * 4, 4) * 0.3 - cleft
  return slope(y) + relief * (1 - route * 0.72)
}

export function face(angle: number, y: number) {
  const rock = bare(angle, y)
  let out = 0
  for (const shelf of SHELVES) {
    const dy = y - shelf.y
    if (dy > 0.05 || dy < -0.45) continue
    const du = (Math.sin(angle) * rock - shelf.u) / shelf.half
    if (Math.abs(du) > 1.6 || Math.cos(angle) < 0) continue
    const vertical = dy > 0 ? 1 - dy / 0.05 : 1 - smooth(-dy, 0.03, 0.42)
    out = Math.max(out, shelf.out * Math.exp(-(du ** 4)) * vertical)
  }
  return rock + out
}

// Punto de apoyo sobre la repisa, en coordenadas de la pared.
export function restingPoint({ u, y, out }: Hold, depth: number): [number, number, number] {
  const angle = Math.asin(Math.min(0.99, u / slope(y)))
  return [u, y + 0.012, Math.cos(angle) * bare(angle, y) + out * depth]
}

export function needle(): MeshData {
  const segments = 150, top = 7.4
  const rows: number[] = []
  for (let y = top; y > 5; y -= 0.12) rows.push(y)
  for (let y = 5; y > -0.4; y -= 0.045) rows.push(y)
  for (let y = -0.4, step = 0.08; y > -58; y -= step, step *= 1.09) rows.push(y)
  const positions = new Float32Array(((rows.length + 1) * (segments + 1)) * 3)
  const indices: number[] = []
  let i = 0
  const push = (x: number, y: number, z: number) => {
    positions[i++] = x
    positions[i++] = y
    positions[i++] = z
  }
  for (let s = 0; s <= segments; s++) push(0, top + 0.35, 0)
  for (const y of rows)
    for (let s = 0; s <= segments; s++) {
      const t = (s / segments) * 2 - 1
      const angle = Math.PI * (0.36 * t + 0.64 * t ** 3)
      const r = face(angle, y)
      push(Math.sin(angle) * r, y, Math.cos(angle) * r)
    }
  const stride = segments + 1
  for (let j = 0; j < rows.length; j++)
    for (let s = 0; s < segments; s++) {
      const a = j * stride + s, b = a + 1, c = a + stride, d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  return withNormals(positions, new Uint32Array(indices))
}
