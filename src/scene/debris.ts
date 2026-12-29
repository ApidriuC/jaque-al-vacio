import * as THREE from 'three'
import { createPieceMaterial, type Side } from './materials'
import type { Detail } from './carvings'
import { PIECE_TYPES, pieceGeometry, type PieceType } from './pieceGeometry'

export type BreakStyle = 'shatter' | 'slice'

interface Shard {
  center: THREE.Vector3
  geometry: THREE.BufferGeometry
}

const cache = new Map<string, Shard[]>()

export function splitGeometry(type: PieceType, detail: Detail, style: BreakStyle): Shard[] {
  const key = `${type}-${detail}-${style}`
  const cached = cache.get(key)
  if (cached) return cached

  const source = pieceGeometry(type, detail)
  source.computeBoundingBox()
  const box = source.boundingBox!
  const position = source.attributes.position.array, normal = source.attributes.normal.array, index = source.index!.array
  const height = box.max.y

  const seeds: THREE.Vector3[] = []
  for (let i = 0; i < 20; i++) {
    seeds.push(new THREE.Vector3(
      THREE.MathUtils.lerp(box.min.x, box.max.x, Math.random()),
      height * ((i + Math.random()) / 20),
      THREE.MathUtils.lerp(box.min.z, box.max.z, Math.random()),
    ))
  }

  const buckets = new Map<number, { positions: number[]; normals: number[] }>()
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3
    const x = (position[a] + position[b] + position[c]) / 3
    const y = (position[a + 1] + position[b + 1] + position[c + 1]) / 3
    const z = (position[a + 2] + position[b + 2] + position[c + 2]) / 3
    let id = 0
    if (style === 'slice') id = y - height * 0.5 + x * 0.75 > 0 ? 1 : 0
    else {
      let best = Infinity
      for (let s = 0; s < seeds.length; s++) {
        const dx = seeds[s].x - x, dy = seeds[s].y - y, dz = seeds[s].z - z
        const d = dx * dx + dy * dy + dz * dz
        if (d < best) {
          best = d
          id = s
        }
      }
    }
    let bucket = buckets.get(id)
    if (!bucket) buckets.set(id, (bucket = { positions: [], normals: [] }))
    for (const v of [a, b, c]) {
      bucket.positions.push(position[v], position[v + 1], position[v + 2])
      bucket.normals.push(normal[v], normal[v + 1], normal[v + 2])
    }
  }

  const shards = [...buckets.values()].map(({ positions, normals }) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geometry.computeBoundingBox()
    return { geometry, center: geometry.boundingBox!.getCenter(new THREE.Vector3()) }
  })
  cache.set(key, shards)
  return shards
}

interface Body {
  pivot: THREE.Object3D
  velocity: THREE.Vector3
  axis: THREE.Vector3
  spin: number
  radius: number
  age: number
  gustAt: number
  life: number
  scale: number
}

const SHRINK_SECONDS = 0.35
const SHARD_SECONDS = 1
const LAUNCH_SECONDS = 2.4

const chunkGeometry = new THREE.DodecahedronGeometry(0.06, 0)

export class Debris {
  readonly group = new THREE.Group()
  private bodies: Body[] = []
  private materials = { w: createPieceMaterial('w', true), b: createPieceMaterial('b', true) }

  // Mallas ocultas: con ellas el mármol roto se compila durante la carga y no en la primera captura.
  createKeepers() {
    return Object.values(this.materials).map((material) => {
      const keeper = new THREE.Mesh(chunkGeometry, material)
      keeper.visible = false
      return keeper
    })
  }

  everyShape(detail: Detail) {
    const shapes = PIECE_TYPES.flatMap((type) => [
      pieceGeometry(type, 'full'),
      pieceGeometry(type, 'light'),
      ...splitGeometry(type, detail, 'shatter').map((shard) => shard.geometry),
      ...splitGeometry(type, detail, 'slice').map((shard) => shard.geometry),
    ])
    return new THREE.Group().add(...shapes.map((shape) => new THREE.Mesh(shape, this.materials.w)))
  }

  shatter(
    { type, side, detail }: { type: PieceType; side: Side; detail: Detail },
    origin: THREE.Object3D,
    push: (local: THREE.Vector3, index: number) => THREE.Vector3,
    style: BreakStyle = 'shatter',
  ) {
    const material = this.materials[side]
    origin.updateWorldMatrix(true, false)
    const rotation = new THREE.Quaternion().setFromRotationMatrix(origin.matrixWorld)
    splitGeometry(type, detail, style).forEach(({ geometry, center }, i) => {
      const pivot = new THREE.Object3D()
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.copy(center).negate()
      mesh.castShadow = true
      pivot.add(mesh)
      pivot.position.copy(center).applyMatrix4(origin.matrixWorld)
      pivot.quaternion.copy(rotation)
      const size = geometry.boundingBox!.getSize(new THREE.Vector3())
      this.add(pivot, push(center, i), Math.min(size.x, size.y, size.z) * 0.4, style === 'slice' ? 2.5 : 9)
    })
    if (style === 'slice') return
    for (let i = 0; i < 14; i++) {
      const chunk = new THREE.Mesh(chunkGeometry, material)
      chunk.scale.setScalar(0.5 + Math.random())
      chunk.castShadow = true
      const local = new THREE.Vector3((Math.random() - 0.5) * 0.3, Math.random() * 0.9, (Math.random() - 0.5) * 0.3)
      chunk.position.copy(local).applyMatrix4(origin.matrixWorld)
      this.add(chunk, push(local, 20 + i), 0.05, 14)
    }
  }

  launch(object: THREE.Object3D, velocity: THREE.Vector3, spin: number) {
    this.group.attach(object)
    this.add(object, velocity, 0.3, spin, LAUNCH_SECONDS, Infinity)
  }

  private add(pivot: THREE.Object3D, velocity: THREE.Vector3, radius: number, spin: number, life = SHARD_SECONDS + Math.random() * 0.4, gustAt = 0.4 + Math.random() * 0.25) {
    this.group.add(pivot)
    this.bodies.push({
      pivot, velocity, radius,
      axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
      spin: spin * (0.4 + Math.random() * 0.6),
      age: 0,
      gustAt,
      life,
      scale: pivot.scale.x,
    })
  }

  update(dt: number) {
    const turn = new THREE.Quaternion()
    this.bodies = this.bodies.filter((body) => {
      const { pivot, velocity } = body
      const p = pivot.position
      body.age += dt
      velocity.y -= 15 * dt
      if (body.age > body.gustAt) {
        velocity.x += 17 * dt
        velocity.z += 3 * dt
        velocity.y += 7 * dt
        body.spin = Math.max(body.spin, 5)
      }
      p.addScaledVector(velocity, dt)
      const overBoard = Math.abs(p.x) < 4.7 && Math.abs(p.z) < 4.7
      if (overBoard && p.y < body.radius && p.y > -0.7) {
        p.y = body.radius
        velocity.y = Math.abs(velocity.y) * 0.32
        velocity.x *= 0.72
        velocity.z *= 0.72
        body.spin *= 0.6
      }
      pivot.quaternion.premultiply(turn.setFromAxisAngle(body.axis, body.spin * dt))
      const left = body.life - body.age
      if (left < SHRINK_SECONDS) pivot.scale.setScalar(body.scale * Math.max(0.01, left / SHRINK_SECONDS))
      if (p.y > -45 && left > 0) return true
      this.group.remove(pivot)
      return false
    })
  }

  clear() {
    this.group.clear()
    this.bodies = []
  }
}
