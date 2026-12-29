import * as THREE from 'three'
import { createNoise } from './random'

type Point = [number, number]

function clipByBisector(polygon: Point[], site: Point, other: Point): Point[] {
  const mx = (site[0] + other[0]) / 2, mz = (site[1] + other[1]) / 2
  const nx = other[0] - site[0], nz = other[1] - site[1]
  const side = (p: Point) => (p[0] - mx) * nx + (p[1] - mz) * nz
  const out: Point[] = []
  polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length]
    const a = side(p), b = side(q)
    if (a <= 0) out.push(p)
    if (a < 0 !== b < 0) {
      const t = a / (a - b)
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
    }
  })
  return out
}

export interface SlabCell {
  center: THREE.Vector3
  geometry: THREE.BufferGeometry
}

// Parte una losa en celdas de Voronoi; cada celda es un bloque de roca independiente que puede caer.
export function crackedSlab(seed: number, radius: number, coreDepth: number): SlabCell[] {
  const { random, fbm } = createNoise(seed)
  const sites: Point[] = [[0, 0]]
  const rings: [number, number][] = [[5, 0.52], [9, 0.86]]
  for (const [count, distance] of rings)
    for (let i = 0; i < count; i++) {
      const a = ((i + random() * 0.55) / count) * Math.PI * 2
      const r = radius * distance * (0.9 + random() * 0.2)
      sites.push([Math.cos(a) * r, Math.sin(a) * r])
    }

  const rim: Point[] = Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * Math.PI * 2
    const r = radius * (1 + fbm(Math.cos(a) * 1.3, 1, Math.sin(a) * 1.3) * 0.32)
    return [Math.cos(a) * r, Math.sin(a) * r]
  })

  return sites.map((site, index) => {
    let polygon = rim
    sites.forEach((other, j) => {
      if (j !== index) polygon = clipByBisector(polygon, site, other)
    })
    const cx = polygon.reduce((s, p) => s + p[0], 0) / polygon.length
    const cz = polygon.reduce((s, p) => s + p[1], 0) / polygon.length
    const local = polygon.map(([x, z]): Point => [x - cx, z - cz])
    const depth = index === 0 ? coreDepth : 0.7 + random() * 1.3
    return { center: new THREE.Vector3(cx, 0, cz), geometry: blockGeometry(local, depth, random) }
  })
}

function blockGeometry(outline: Point[], depth: number, random: () => number) {
  const fine: Point[] = []
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length]
    const steps = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.18))
    for (let s = 0; s < steps; s++) {
      fine.push([p[0] + ((q[0] - p[0]) * s) / steps, p[1] + ((q[1] - p[1]) * s) / steps])
    }
  })

  const layers = [
    { y: 0, scale: 0.93 },
    { y: -0.05, scale: 0.985 },
    ...Array.from({ length: 6 }, (_, i) => {
      const t = (i + 1) / 6
      return { y: -0.05 - depth * t, scale: 0.98 - t * (0.3 + random() * 0.16) }
    }),
  ]
  const ring = layers.map(({ y, scale }, layer) =>
    fine.map(([x, z]) => {
      const jitter = layer < 2 ? 0.012 : 0.09
      return new THREE.Vector3(
        x * scale + (random() - 0.5) * jitter,
        y + (random() - 0.5) * (layer < 2 ? 0.012 : 0.16),
        z * scale + (random() - 0.5) * jitter,
      )
    }),
  )

  const triangles: THREE.Vector3[] = []
  const n = fine.length
  const topCenter = new THREE.Vector3(0, 0.012, 0)
  const bottomCenter = new THREE.Vector3(0, -depth - 0.3, 0)
  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n
    triangles.push(topCenter, ring[0][k], ring[0][i])
    for (let l = 0; l < ring.length - 1; l++) {
      triangles.push(ring[l][i], ring[l][k], ring[l + 1][i], ring[l][k], ring[l + 1][k], ring[l + 1][i])
    }
    triangles.push(bottomCenter, ring[ring.length - 1][i], ring[ring.length - 1][k])
  }
  const geometry = new THREE.BufferGeometry().setFromPoints(triangles)
  geometry.computeVertexNormals()
  return geometry
}
