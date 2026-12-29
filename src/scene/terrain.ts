import { createNoise } from './random'
import type { MeshData } from './surfaceNets'

const smoothstep = (x: number, min: number, max: number) => {
  const t = Math.min(1, Math.max(0, (x - min) / (max - min)))
  return t * t * (3 - 2 * t)
}

export function withNormals(positions: MeshData['positions'], indices: MeshData['indices']): MeshData {
  const normals = new Float32Array(positions.length)
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3
    const ux = positions[c] - positions[b], uy = positions[c + 1] - positions[b + 1], uz = positions[c + 2] - positions[b + 2]
    const vx = positions[a] - positions[b], vy = positions[a + 1] - positions[b + 1], vz = positions[a + 2] - positions[b + 2]
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    for (const v of [a, b, c]) {
      normals[v] += nx
      normals[v + 1] += ny
      normals[v + 2] += nz
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const scale = 1 / (Math.sqrt(normals[i] ** 2 + normals[i + 1] ** 2 + normals[i + 2] ** 2) || 1)
    normals[i] *= scale
    normals[i + 1] *= scale
    normals[i + 2] *= scale
  }
  return { positions, normals, indices }
}

interface CragOptions {
  seed: number
  top: number
  bottom: number
  radiusAt: (depth: number) => number
  squareness?: number
  roughness?: number
  segments?: number
  rows?: number
  gullies?: boolean
}

export function crag(options: CragOptions): MeshData {
  const { seed, top, bottom, radiusAt, squareness = 0, roughness = 1, segments = 120, rows = 110, gullies = false } = options
  const { fbm, ridged } = createNoise(seed)
  const positions: number[] = []
  const indices: number[] = []
  const capRows = 14

  const terrace = (nx: number, y: number, nz: number) => {
    const level = ridged(nx, y * 0.16, nz, 3) * 7
    const slab = (Math.floor(level) + smoothstep(level % 1, 0.55, 1)) / 7
    return slab * 1.5 + fbm(nx * 2.4, y * 0.5, nz * 2.4, 4) * 1.1 - 0.7
  }
  const gully = (nx: number, y: number, nz: number) => {
    const sway = fbm(nx * 0.7, y * 0.02, nz * 0.7, 2) * 0.9
    return ridged(nx * 0.9 + sway, y * 0.012, nz * 0.9 - sway, 5) * 2.6 - 1.2 + fbm(nx * 2.6, y * 0.09, nz * 2.6, 5) * 0.75
  }

  const push = (angle: number, radius: number, y: number, amount: number) => {
    const c = Math.cos(angle), s = Math.sin(angle)
    const boxy = 1 / Math.max(Math.abs(c), Math.abs(s))
    const shape = 1 + (Math.min(boxy, 1.32) - 1) * squareness
    const r = radius * shape
    const nx = c * 1.7, nz = s * 1.7
    const bump = (gullies ? gully(nx, y, nz) : terrace(nx, y, nz)) * roughness * amount
    positions.push(c * (r + bump), y + fbm(c * r * 0.6, 3.3, s * r * 0.6, 3) * 0.3 * amount, s * (r + bump))
  }

  for (let j = 0; j <= capRows; j++) {
    const t = j / capRows
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2
      push(a, radiusAt(0) * t, top - 0.06 * t, t ** 4)
    }
  }
  for (let j = 1; j <= rows; j++) {
    const t = (j / rows) ** 1.4
    const depth = (top - bottom) * t
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2
      push(a, radiusAt(depth), top - depth, 1)
    }
  }
  const stride = segments + 1
  for (let j = 0; j < capRows + rows; j++)
    for (let i = 0; i < segments; i++) {
      const a = j * stride + i, b = a + 1, c = a + stride, d = c + 1
      indices.push(a, b, c, b, d, c)
    }

  return withNormals(new Float32Array(positions), new Uint32Array(indices))
}

export function mountainRange(seed: number): MeshData {
  const { ridged, fbm } = createNoise(seed)
  const size = 620, segments = 210, stride = segments + 1
  const positions = new Float32Array(stride * stride * 3)
  const indices: number[] = []
  for (let j = 0, i = 0; j <= segments; j++)
    for (let k = 0; k <= segments; k++, i += 3) {
      const x = (k / segments - 0.5) * size, z = (j / segments - 0.5) * size
      const valley = smoothstep(Math.sqrt(x * x + z * z), 38, 125)
      const height = ridged(x * 0.0062, 0.5, z * 0.0062, 4) ** 1.5 * 112 + fbm(x * 0.035, 2, z * 0.035, 3) * 5
      positions[i] = x
      positions[i + 1] = -84 + height * valley
      positions[i + 2] = z
      if (j === segments || k === segments) continue
      const a = j * stride + k
      indices.push(a, a + stride, a + 1, a + stride, a + stride + 1, a + 1)
    }
  return withNormals(positions, new Uint32Array(indices))
}

// Cumbre angosta en forma de cuchilla: plana donde se para el escalador y cada vez más empinada hacia los lados.
export function summitPeak(seed: number): MeshData {
  const { ridged, fbm } = createNoise(seed)
  const segments = 220, rings = 170
  const positions = [0, 0, 0]
  const indices: number[] = []
  for (let j = 1; j <= rings; j++)
    for (let i = 0; i < segments; i++) {
      const angle = (i / segments) * Math.PI * 2, radius = 78 * (j / rings) ** 2.3
      const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius
      const out = Math.max(0, Math.hypot(x, z * 0.6) - 0.95)
      const rough = smoothstep(out, 0, 4.5)
      const steep = 0.85 + 0.75 * Math.abs(Math.cos(angle)) ** 1.5
      const height = -(out ** 1.06) * steep
        + (ridged(x * 0.15, 2, z * 0.15, 5) - 0.6) * 7 * rough * (1 + out * 0.05)
        + fbm(x * 0.9, 5, z * 0.9, 4) * (0.03 + 0.5 * rough)
      positions.push(x, height, z)
      const next = (i + 1) % segments, here = 1 + (j - 1) * segments, inner = here - segments
      if (j === 1) indices.push(0, here + next, here + i)
      else indices.push(inner + i, inner + next, here + i, inner + next, here + next, here + i)
    }
  return withNormals(new Float32Array(positions), new Uint32Array(indices))
}
