import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { carved } from './carving'
import type { Detail } from './carvings'

export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k'

interface Grain {
  detail: Detail
  radial: number
  maxTurn: number
  segments: number
}

const GRAIN: Record<Detail, Grain> = {
  full: { detail: 'full', radial: 56, maxTurn: 0.17, segments: 3 },
  light: { detail: 'light', radial: 28, maxTurn: 0.32, segments: 1 },
}
const SCALE = 1.13

class Profile {
  private points: THREE.Vector2[]
  private edges = new Set<THREE.Vector2>()

  constructor(private grain: Grain, r: number, y: number) {
    this.points = [new THREE.Vector2(r, y)]
  }

  private get last() {
    return this.points[this.points.length - 1]
  }

  to(r: number, y: number) {
    this.points.push(new THREE.Vector2(r, y))
    return this
  }

  curve(cr: number, cy: number, r: number, y: number, steps = 14) {
    const a = this.last
    const c = new THREE.QuadraticBezierCurve(a.clone(), new THREE.Vector2(cr, cy), new THREE.Vector2(r, y))
    this.points.push(...c.getPoints(steps).slice(1))
    return this
  }

  bead(y: number, bulge: number, steps = 10) {
    const { x: r, y: y0 } = this.last
    for (let i = 1; i <= steps; i++) {
      const a = (i / steps) * Math.PI
      this.to(r + Math.sin(a) * bulge, (y0 + y) / 2 - (Math.cos(a) * (y - y0)) / 2)
    }
    return this
  }

  ball(cy: number, radius: number, steps = 22) {
    const from = -Math.acos(Math.min(1, this.last.x / radius))
    for (let i = 1; i <= steps; i++) {
      const a = from + ((Math.PI / 2 - from) * i) / steps
      this.to(Math.max(0, radius * Math.cos(a)), cy + radius * Math.sin(a))
    }
    return this
  }

  build(radial = this.grain.radial) {
    this.simplify()
    return strip(new THREE.LatheGeometry(this.withSupportLoops(), radial))
  }

  // Quita puntos de las curvas mientras el giro entre los que quedan no se alcance a notar.
  private simplify() {
    const { points } = this
    const heading = (a: THREE.Vector2, b: THREE.Vector2) => Math.atan2(b.y - a.y, b.x - a.x)
    const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))
    const out = [points[0]]
    let from = heading(points[0], points[1])
    for (let i = 1; i < points.length - 1; i++) {
      const next = heading(points[i], points[i + 1])
      const edge = turn(heading(points[i - 1], points[i]), next) >= 0.35
      if (edge) this.edges.add(points[i])
      else if (turn(from, next) < this.grain.maxTurn && points[i + 1].distanceTo(out[out.length - 1]) < 0.12) continue
      out.push(points[i])
      from = next
    }
    out.push(points[points.length - 1])
    this.points = out
  }

  // Redondea cada arista y la rodea de puntos cercanos para que el brillo no se difumine por toda la cara.
  private withSupportLoops() {
    const out = [this.points[0]]
    for (let i = 1; i < this.points.length - 1; i++) {
      const [a, b, c] = [this.points[i - 1], this.points[i], this.points[i + 1]]
      const back = a.clone().sub(b), next = c.clone().sub(b)
      const d = Math.min(0.007, back.length() / 4, next.length() / 4)
      if (!this.edges.has(b) || d < 0.0008) {
        out.push(b)
        continue
      }
      back.setLength(d)
      next.setLength(d)
      const p0 = b.clone().add(back), p1 = b.clone().add(next)
      out.push(p0.clone().add(back), p0, p0.clone().add(p1).add(b).add(b).divideScalar(4), p1, p1.clone().add(next))
    }
    out.push(this.points[this.points.length - 1])
    return out
  }
}

function strip(source: THREE.BufferGeometry) {
  const geometry = source.index ? source : source.clone()
  geometry.deleteAttribute('uv')
  if (!geometry.index) {
    geometry.setIndex([...Array(geometry.attributes.position.count).keys()])
  }
  return geometry
}

const merge = (...parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map(strip))!

function pedestal(grain: Grain, radius: number) {
  return new Profile(grain, 0, 0)
    .to(radius * 0.94, 0)
    .curve(radius, 0, radius, 0.022)
    .to(radius, 0.07)
    .curve(radius, 0.105, radius * 0.9, 0.115)
    .to(radius * 0.86, 0.12)
    .bead(0.165, 0.022)
    .to(radius * 0.8, 0.17)
}

function pawn(grain: Grain) {
  return pedestal(grain, 0.29)
    .curve(0.125, 0.23, 0.102, 0.5)
    .to(0.102, 0.52)
    .to(0.15, 0.525)
    .curve(0.205, 0.545, 0.205, 0.558)
    .curve(0.2, 0.58, 0.115, 0.605)
    .to(0.095, 0.61)
    .ball(0.75, 0.165)
    .build()
}

function rook(grain: Grain) {
  const body = pedestal(grain, 0.33)
    .curve(0.2, 0.25, 0.185, 0.66)
    .to(0.185, 0.68)
    .to(0.215, 0.685)
    .bead(0.72, 0.018)
    .curve(0.22, 0.77, 0.262, 0.795)
    .to(0.268, 0.8)
    .to(0.268, 0.93)
    .to(0.185, 0.93)
    .to(0.18, 0.88)
    .curve(0.1, 0.87, 0, 0.87)
    .build()

  const merlons = Array.from({ length: 6 }, (_, i) => {
    const half = 0.36
    const shape = new THREE.Shape()
    shape.absarc(0, 0, 0.26, -half, half, false)
    shape.absarc(0, 0, 0.192, half * 0.96, -half * 0.96, true)
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: 0.13, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: grain.segments, curveSegments: 4 + grain.segments * 2,
    })
    geometry.rotateX(-Math.PI / 2)
    geometry.translate(0, 0.925, 0)
    geometry.rotateY((i / 6) * Math.PI * 2)
    return geometry
  })
  return merge(body, ...merlons)
}

function bishop(grain: Grain) {
  const body = pedestal(grain, 0.33)
    .curve(0.135, 0.25, 0.1, 0.68)
    .to(0.1, 0.72)
    .to(0.14, 0.725)
    .curve(0.2, 0.745, 0.2, 0.76)
    .curve(0.195, 0.785, 0.125, 0.8)
    .bead(0.835, 0.026)
    .to(0.1, 0.84)
    .to(0.1, 0.9)
    .build()

  const mitre = carved(`mitre-${grain.detail}`)
  mitre.rotateY(-Math.PI / 2 + 0.5)
  return merge(body, mitre)
}

function queen(grain: Grain) {
  const radial = grain.segments > 1 ? 72 : 36
  const geometry = pedestal(grain, 0.37)
    .bead(0.21, 0.018)
    .curve(0.16, 0.3, 0.115, 0.95)
    .to(0.115, 0.98)
    .to(0.16, 0.985)
    .curve(0.225, 1.005, 0.225, 1.022)
    .curve(0.22, 1.05, 0.145, 1.062)
    .bead(1.098, 0.026)
    .to(0.118, 1.102)
    .curve(0.125, 1.28, 0.238, 1.43)
    .to(0.246, 1.436)
    .to(0.212, 1.436)
    .to(0.19, 1.4)
    .curve(0.16, 1.47, 0.045, 1.5)
    .to(0.03, 1.505)
    .ball(1.56, 0.062)
    .build(radial)

  const position = geometry.attributes.position
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
    const r = Math.hypot(x, z)
    const lift = THREE.MathUtils.smoothstep(r, 0.185, 0.225) * THREE.MathUtils.smoothstep(y, 1.36, 1.43)
    if (lift === 0) continue
    position.setY(i, y + lift * (Math.abs(Math.cos(Math.atan2(z, x) * 4.5)) * 0.085 - 0.02))
  }
  smoothSeam(geometry, radial)
  return geometry
}

function smoothSeam(geometry: THREE.BufferGeometry, radial: number) {
  geometry.computeVertexNormals()
  const normal = geometry.attributes.normal
  const rows = normal.count / (radial + 1)
  const a = new THREE.Vector3(), b = new THREE.Vector3()
  for (let j = 0; j < rows; j++) {
    const end = radial * rows + j
    a.fromBufferAttribute(normal, j).add(b.fromBufferAttribute(normal, end)).normalize()
    normal.setXYZ(j, a.x, a.y, a.z)
    normal.setXYZ(end, a.x, a.y, a.z)
  }
}

function king(grain: Grain) {
  const body = pedestal(grain, 0.39)
    .bead(0.215, 0.02)
    .curve(0.175, 0.32, 0.128, 1.04)
    .to(0.128, 1.07)
    .to(0.17, 1.075)
    .curve(0.24, 1.097, 0.24, 1.115)
    .curve(0.235, 1.145, 0.155, 1.158)
    .bead(1.197, 0.028)
    .to(0.13, 1.2)
    .curve(0.14, 1.38, 0.232, 1.5)
    .curve(0.243, 1.515, 0.226, 1.53)
    .curve(0.16, 1.585, 0.06, 1.6)
    .to(0.055, 1.605)
    .bead(1.645, 0.02)
    .to(0, 1.65)
    .build()

  const shape = new THREE.Shape()
  const arm = (angle: number, start: boolean) => {
    const rot = (x: number, y: number): [number, number] => [
      x * Math.cos(angle) - y * Math.sin(angle),
      x * Math.sin(angle) + y * Math.cos(angle),
    ]
    const [x0, y0] = rot(0.024, 0.024)
    if (start) shape.moveTo(x0, y0)
    else shape.lineTo(x0, y0)
    shape.quadraticCurveTo(...rot(0.03, 0.07), ...rot(0.058, 0.108))
    shape.lineTo(...rot(-0.058, 0.108))
    shape.quadraticCurveTo(...rot(-0.03, 0.07), ...rot(-0.024, 0.024))
  }
  for (let i = 0; i < 4; i++) arm((i * Math.PI) / 2, i === 0)
  shape.closePath()
  const cross = new THREE.ExtrudeGeometry(shape, {
    depth: 0.03, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.012, bevelSegments: grain.segments, curveSegments: 2 + grain.segments * 2,
  })
  cross.translate(0, 1.755, -0.015)
  return merge(body, cross)
}

function knight(grain: Grain) {
  const base = pedestal(grain, 0.34).bead(0.215, 0.02).to(0.24, 0.225).curve(0.16, 0.25, 0, 0.25).build()

  const bust = carved(`bust-${grain.detail}`)
  bust.translate(0.02, 0, 0)
  bust.scale(1.06, 1.06, 1.06)
  bust.translate(0, -0.014, 0)
  return merge(base, bust)
}

export const PIECE_TYPES: PieceType[] = ['p', 'n', 'b', 'r', 'q', 'k']

const builders: Record<PieceType, (grain: Grain) => THREE.BufferGeometry> = { p: pawn, r: rook, b: bishop, q: queen, k: king, n: knight }
const cache = new Map<string, THREE.BufferGeometry>()

export function pieceGeometry(type: PieceType, detail: Detail) {
  const key = `${type}-${detail}`
  let geometry = cache.get(key)
  if (!geometry) {
    geometry = builders[type](GRAIN[detail]).scale(SCALE, SCALE, SCALE)
    cache.set(key, geometry)
  }
  return geometry
}

export const PIECE_HEIGHT: Record<PieceType, number> = { p: 1.04, n: 1.4, b: 1.58, r: 1.2, q: 1.83, k: 2.1 }
