import * as THREE from 'three'
import type { Chess, Square } from 'chess.js'
import { ease } from '../anim/animator'
import { squareToWorld } from './board'
import { createPieceMaterial, type Side } from './materials'
import { splitGeometry, type BreakStyle } from './debris'
import type { Detail } from './carvings'
import { PIECE_HEIGHT, PIECE_TYPES, pieceGeometry, type PieceType } from './pieceGeometry'
import type { Fx } from './fx'

const blob = (() => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const c = canvas.getContext('2d')!
  const g = c.createRadialGradient(32, 32, 6, 32, 32, 32)
  g.addColorStop(0, 'rgba(0,0,0,0.85)')
  g.addColorStop(0.6, 'rgba(0,0,0,0.35)')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  c.fillStyle = g
  c.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(canvas)
})()

const proxyMaterial = new THREE.MeshBasicMaterial({ visible: false })
const detailFor = (density: number): Detail => (density < 110 ? 'light' : 'full')
const idleMaterials: Record<Side, THREE.MeshPhysicalMaterial[]> = { w: [], b: [] }

// Las manchas de contacto bajo todas las fichas, en una sola llamada de dibujo.
class ContactShadows {
  readonly mesh: THREE.InstancedMesh
  private matrix = new THREE.Matrix4()
  private strength = new THREE.Color()

  constructor() {
    this.mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1.08, 1.08).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { tBlob: { value: blob } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying float vStrength;
          void main() {
            vUv = uv;
            vStrength = instanceColor.r;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D tBlob;
          varying vec2 vUv;
          varying float vStrength;
          void main() { gl_FragColor = vec4(vec3(0.0), texture2D(tBlob, vUv).a * vStrength); }
        `,
      }),
      32,
    )
    this.mesh.setColorAt(0, this.strength)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 6
  }

  update(views: readonly PieceView[]) {
    let count = 0
    for (const { root, grounded } of views) {
      if (!grounded || !root.visible || root.position.y < -0.01) continue
      const lift = Math.max(0, root.position.y), size = 1 + lift * 0.35
      this.matrix.makeScale(size, 1, size).setPosition(root.position.x, 0.012, root.position.z)
      this.mesh.setMatrixAt(count, this.matrix)
      this.mesh.setColorAt(count++, this.strength.setScalar(0.75 / (1 + lift * 2.6)))
    }
    this.mesh.count = count
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true
  }
}

export class PieceView {
  readonly root = new THREE.Group()
  readonly body = new THREE.Group()
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>
  readonly proxy: THREE.Mesh
  private lean = new THREE.Vector2()
  private leanVelocity = new THREE.Vector2()
  private previous = new THREE.Vector3()
  private glow = 0
  glowTarget = 0
  grounded = true
  moving = false
  trip = 0
  detail: Detail

  constructor(readonly type: PieceType, readonly side: Side, public square: Square, detail: Detail) {
    this.detail = detail
    this.mesh = new THREE.Mesh(pieceGeometry(type, detail), idleMaterials[side].pop() ?? createPieceMaterial(side))
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.rotation.y = type === 'n' ? (side === 'w' ? Math.PI / 2 - 1.15 : -Math.PI / 2 + 0.8) : type === 'k' ? 0.12 : 0
    this.proxy = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, PIECE_HEIGHT[type], 8), proxyMaterial)
    this.proxy.position.y = PIECE_HEIGHT[type] / 2
    this.proxy.userData.view = this
    this.body.add(this.mesh)
    this.root.add(this.body, this.proxy)
    this.place(square)
  }

  setDetail(detail: Detail) {
    if (detail === this.detail) return
    this.detail = detail
    this.mesh.geometry = pieceGeometry(this.type, detail)
  }

  dispose() {
    this.mesh.material.emissive.setScalar(0)
    idleMaterials[this.side].push(this.mesh.material)
    this.proxy.geometry.dispose()
  }

  place(square: Square) {
    this.square = square
    this.root.position.copy(squareToWorld(square))
    this.previous.copy(this.root.position)
  }

  update(dt: number) {
    if (dt === 0) return
    const { position } = this.root
    const vx = (position.x - this.previous.x) / dt, vz = (position.z - this.previous.z) / dt
    this.previous.copy(position)
    const limit = (v: number) => THREE.MathUtils.clamp(-v * 0.03, -0.3, 0.3)
    const step = Math.min(dt, 1 / 40)
    this.leanVelocity.x += ((limit(vx) - this.lean.x) * 190 - this.leanVelocity.x * 13) * step
    this.leanVelocity.y += ((limit(vz) - this.lean.y) * 190 - this.leanVelocity.y * 13) * step
    this.lean.addScaledVector(this.leanVelocity, step)
    this.body.rotation.x = this.lean.y
    this.body.rotation.z = -this.lean.x

    this.glow += (this.glowTarget - this.glow) * Math.min(1, dt * 10)
    this.mesh.material.emissive.setRGB(1, 0.62, 0.22).multiplyScalar(this.glow * 0.22)
  }
}

export class PieceSet {
  readonly group = new THREE.Group()
  private views: PieceView[] = []
  private created: PieceView[] = []
  private contacts = new ContactShadows()
  private detail: Detail = 'full'
  private breakDetail: Detail = 'full'

  constructor(private fx: Fx) {}

  load(chess: Chess) {
    this.clear()
    for (const row of chess.board())
      for (const cell of row) {
        if (!cell) continue
        const view = new PieceView(cell.type, cell.color, cell.square, this.detail)
        this.views.push(view)
        this.created.push(view)
        this.group.add(view.root)
      }
    this.group.add(this.contacts.mesh)
    this.prepareBreaks()
  }

  // Pasa de una posición a otra moviendo solo lo que cambia.
  arrange(chess: Chess) {
    const spare = [...this.views]
    const take = (fits: (view: PieceView) => boolean) => {
      const index = spare.findIndex(fits)
      return index < 0 ? undefined : spare.splice(index, 1)[0]
    }
    const cells = chess.board().flat().filter((cell) => cell !== null)
    const kept = cells.map((cell) => take((view) => view.square === cell.square && view.type === cell.type && view.side === cell.color))
    this.views = cells.map((cell, i) => {
      const view = kept[i] ?? take((other) => other.type === cell.type && other.side === cell.color)
      if (view) {
        view.square = cell.square
        void this.slide(view)
        return view
      }
      const added = new PieceView(cell.type, cell.color, cell.square, this.detail)
      this.created.push(added)
      this.group.add(added.root)
      return added
    })
    for (const view of spare) {
      this.group.remove(view.root)
      this.created.splice(this.created.indexOf(view), 1)
      view.dispose()
    }
  }

  private async slide(view: PieceView) {
    const start = view.root.position.clone(), home = squareToWorld(view.square), trip = ++view.trip
    if (start.distanceTo(home) < 0.001) return
    await this.fx.anim.run(0.2, (t) => {
      if (view.trip === trip) view.root.position.lerpVectors(start, home, t)
    }, ease.out)
  }

  prepareShape(type: PieceType) {
    pieceGeometry(type, 'full')
    pieceGeometry(type, 'light')
    splitGeometry(type, this.breakDetail, 'shatter')
    splitGeometry(type, this.breakDetail, 'slice')
  }

  private prepareBreaks() {
    for (const type of PIECE_TYPES) this.prepareShape(type)
  }

  everyShape() {
    return this.fx.debris.everyShape(this.breakDetail)
  }

  // Densidad = píxeles por casilla en la ficha más cercana. Bajo el umbral ambas mallas se ven idénticas.
  setDensity(now: number, whilePlaying: number) {
    const breakDetail = detailFor(whilePlaying)
    if (breakDetail !== this.breakDetail) {
      this.breakDetail = breakDetail
      if (this.created.length) this.prepareBreaks()
    }
    const detail = detailFor(now)
    if (detail === this.detail) return
    this.detail = detail
    for (const view of this.created) view.setDetail(detail)
  }

  private break(victim: PieceView, push: (local: THREE.Vector3) => THREE.Vector3, style?: BreakStyle) {
    this.fx.debris.shatter({ type: victim.type, side: victim.side, detail: this.breakDetail }, victim.mesh, push, style)
  }

  get all(): readonly PieceView[] {
    return this.views
  }

  get proxies() {
    return this.views.map((v) => v.proxy)
  }

  at(square: Square) {
    return this.views.find((v) => v.square === square)
  }

  async dropIn() {
    const { anim, audio } = this.fx
    const order = [...this.views].sort((a, b) => a.root.position.z - b.root.position.z)
    await Promise.all(
      order.map(async (view, i) => {
        view.root.position.y = 16
        await anim.wait((1.5 * i) / order.length)
        void anim.wait(0.58).then(() => audio.arrive(view.type))
        await anim.run(0.72, (t) => (view.root.position.y = 16 * (1 - t) ** 3.4), ease.linear)
        this.puff(view.root.position, 2)
      }),
    )
  }

  async move(from: Square, to: Square, captureSquare: Square | null) {
    const mover = this.at(from)!
    const victim = captureSquare ? this.at(captureSquare) : undefined
    mover.square = to
    mover.moving = true
    if (victim) {
      this.views.splice(this.views.indexOf(victim), 1)
      await this.captureWith[mover.type](mover, victim, squareToWorld(to))
      this.group.remove(victim.root)
    } else {
      await this.travel(mover, squareToWorld(to))
    }
    mover.root.position.copy(squareToWorld(to))
    mover.moving = false
  }

  async castle(kingFrom: Square, kingTo: Square, rookFrom: Square, rookTo: Square) {
    const rook = this.at(rookFrom)!
    rook.square = rookTo
    rook.moving = true
    const king = this.move(kingFrom, kingTo, null)
    await this.fx.anim.wait(0.3)
    await Promise.all([king, this.travel(rook, squareToWorld(rookTo), 2.1)])
    rook.root.position.copy(squareToWorld(rookTo))
    rook.moving = false
  }

  async captureInPassing(from: Square, to: Square, victimSquare: Square) {
    const { audio, rig, anim } = this.fx
    const victim = this.at(victimSquare)!
    await this.move(from, to, null)
    this.views.splice(this.views.indexOf(victim), 1)
    audio.capture('p')
    rig.shake(0.3)
    this.explode(victim, victim.root.position.clone().sub(squareToWorld(to)).setY(0).normalize(), 2.2, 3)
    this.shockwave(victim.root.position, 0.45)
    this.group.remove(victim.root)
    await anim.wait(0.3)
  }

  async promote(square: Square, type: PieceType) {
    const { anim, audio, sparks } = this.fx
    const pawn = this.at(square)!, home = squareToWorld(square), rise = 1.7
    audio.power()
    await anim.run(0.8, (t) => {
      pawn.root.position.y = rise * t
      pawn.mesh.rotation.y = t * t * Math.PI * 5
      const a = t * 24
      sparks.emit(home.clone().add(new THREE.Vector3(Math.cos(a) * 0.7, 0.2 + t * 2.4, Math.sin(a) * 0.7)), new THREE.Vector3(0, 0.8, 0), { color: 0xffc46a, size: 0.17, life: 0.7 })
    })
    const crowned = new PieceView(type, pawn.side, square, this.detail)
    crowned.root.position.y = rise
    this.views[this.views.indexOf(pawn)] = crowned
    this.created.push(crowned)
    this.group.add(crowned.root)
    this.group.remove(pawn.root)
    pawn.root.visible = false
    sparks.burst(home.clone().setY(rise + 0.6), 40, 3.4, 2.4, { color: 0xffd58a, size: 0.13, life: 0.8, gravity: 5, drag: 1 })
    await anim.run(0.34, (t) => (crowned.root.position.y = rise * (1 - t)), ease.in)
    this.shockwave(home, 0.6)
    this.land(crowned, home, 0.3)
    await anim.wait(0.3)
  }

  private async travel(mover: PieceView, end: THREE.Vector3, arc?: number) {
    const { anim, audio } = this.fx
    const start = mover.root.position.clone()
    const distance = Math.hypot(end.x - start.x, end.z - start.z)
    const duration = 0.42 + distance * 0.045
    audio.travel(arc ? 'p' : mover.type, duration)

    if (mover.type === 'r' && !arc) {
      await anim.run(duration * 1.15, (t) => {
        mover.root.position.lerpVectors(start, end, t)
        if (Math.random() < 0.5) this.puff(mover.root.position, 1)
      })
    } else {
      const height = arc ?? (mover.type === 'n' ? 1.5 : 0.42)
      const facing = mover.mesh.rotation.y
      await anim.run(duration, (t) => {
        mover.root.position.lerpVectors(start, end, t)
        mover.root.position.y = THREE.MathUtils.lerp(start.y, 0, t) + Math.sin(t * Math.PI) * height
        if (mover.type === 'n') mover.mesh.rotation.z = Math.sin(t * Math.PI * 2) * 0.28
      })
      mover.mesh.rotation.set(0, facing, 0)
    }
    this.land(mover, end, 0.12)
  }

  private land(mover: PieceView, at: THREE.Vector3, shake: number) {
    const { anim, audio, rig } = this.fx
    audio.place(mover.type)
    rig.shake(shake)
    this.puff(at, 9)
    void anim.run(0.28, (t) => {
      const squash = Math.sin(t * Math.PI) * (1 - t) * 0.13
      mover.body.scale.set(1 + squash * 0.6, 1 - squash, 1 + squash * 0.6)
    }, ease.linear)
  }

  private puff(at: THREE.Vector3, count: number) {
    this.fx.dust.burst(at.clone().setY(0.06), count, 1.5, 0.35, {
      color: 0xcfc3b4, size: 0.28, grow: 0.7, life: 0.7, alpha: 0.26, drag: 3.4,
    })
  }

  private shockwave(at: THREE.Vector3, power: number) {
    const { dust, sparks } = this.fx
    dust.burst(at.clone().setY(0.1), 34 * power, 5.5 * power, 0.8, {
      color: 0xd8ccbd, size: 0.4, grow: 1.5, life: 0.7, alpha: 0.34, drag: 3,
    })
    sparks.burst(at.clone().setY(0.5), 26 * power, 4 * power, 5, {
      color: 0xffa040, size: 0.09, life: 0.55, gravity: 9, drag: 0.6,
    })
  }

  private explode(victim: PieceView, direction: THREE.Vector3, force: number, lift: number, swirl = 0) {
    this.break(victim, (local) => {
      const outward = new THREE.Vector3(local.x, 0, local.z).multiplyScalar(6 * force)
      const around = new THREE.Vector3(-local.z, 0, local.x).multiplyScalar(26 * swirl)
      return outward
        .add(around)
        .addScaledVector(direction, force * (1.4 + local.y * 1.8) * (0.6 + Math.random() * 0.8))
        .add(new THREE.Vector3((Math.random() - 0.5) * 2, lift * (0.35 + Math.random() * 0.8) + local.y, (Math.random() - 0.5) * 2))
    })
    victim.root.visible = false
  }

  private captureWith: Record<PieceType, (m: PieceView, v: PieceView, end: THREE.Vector3) => Promise<void>> = {
    p: async (mover, victim, end) => {
      const { anim, audio, rig } = this.fx
      const start = mover.root.position.clone()
      const direction = end.clone().sub(start).setY(0).normalize()
      await anim.run(0.2, (t) => mover.root.position.copy(start).addScaledVector(direction, -0.22 * t), ease.out)
      const crouch = mover.root.position.clone(), hit = end.clone().addScaledVector(direction, -0.42)
      await anim.run(0.17, (t) => {
        mover.root.position.lerpVectors(crouch, hit, t)
        mover.root.position.y = Math.sin(t * Math.PI * 0.6) * 0.42
      }, ease.in)
      audio.capture('p')
      rig.shake(0.3)
      this.explode(victim, direction, 2.2, 3)
      this.shockwave(end, 0.45)
      await anim.run(0.3, (t) => {
        mover.root.position.lerpVectors(hit, end, t)
        mover.root.position.y = Math.sin((0.6 + t * 0.4) * Math.PI) * 0.42
      }, ease.out)
      this.land(mover, end, 0.08)
    },

    n: async (mover, victim, end) => {
      const { anim, audio, rig } = this.fx
      const start = mover.root.position.clone()
      const facing = mover.mesh.rotation.y
      audio.travel('n', 0.5)
      await anim.run(0.16, (t) => mover.body.scale.set(1 + t * 0.1, 1 - t * 0.16, 1 + t * 0.1), ease.out)
      mover.body.scale.setScalar(1)
      await anim.run(0.55, (t) => {
        mover.root.position.lerpVectors(start, end, t)
        mover.root.position.y = Math.sin(t * Math.PI * 0.62) * 3.4
        mover.mesh.rotation.y = facing + t * Math.PI * 2
        mover.mesh.rotation.z = t * 0.35
      }, ease.out)
      const apex = mover.root.position.y
      await anim.run(0.13, (t) => {
        mover.root.position.y = apex * (1 - t)
        mover.mesh.rotation.z = 0.35 * (1 - t)
        if (mover.root.position.y < PIECE_HEIGHT[victim.type]) {
          victim.body.scale.y = Math.max(0.12, mover.root.position.y / PIECE_HEIGHT[victim.type])
        }
      }, ease.in)
      mover.mesh.rotation.set(0, facing, 0)
      audio.capture('n')
      rig.shake(0.75)
      this.explode(victim, new THREE.Vector3(), 2.6, 3.4)
      this.shockwave(end, 1.2)
      this.land(mover, end, 0)
      await anim.wait(0.25)
    },

    b: async (mover, victim, end) => {
      const { anim, audio, rig, sparks } = this.fx
      const start = mover.root.position.clone()
      const direction = end.clone().sub(start).setY(0).normalize()
      await anim.run(0.22, (t) => mover.root.position.copy(start).addScaledVector(direction, -0.3 * t), ease.out)
      const ready = mover.root.position.clone()
      audio.capture('b')
      await anim.run(0.17, (t) => {
        mover.root.position.lerpVectors(ready, end, t)
        for (let i = 0; i < 4; i++) {
          const height = 0.2 + Math.random() * 1.1
          sparks.emit(mover.root.position.clone().setY(height), direction.clone().multiplyScalar(-0.8), {
            color: 0xffe2a8, size: 0.16, life: 0.5, drag: 2,
          })
        }
      }, ease.in)
      anim.timeScale = 0.22
      rig.shake(0.35)
      const sideways = new THREE.Vector3(-direction.z, 0, direction.x)
      this.break(victim, (local) =>
        local.y > PIECE_HEIGHT[victim.type] * 0.5
          ? sideways.clone().multiplyScalar(2.6).addScaledVector(direction, 1.6).setY(3.6)
          : sideways.clone().multiplyScalar(-2.4).addScaledVector(direction, 1.2).setY(1.6), 'slice')
      victim.root.visible = false
      await anim.wait(0.075)
      anim.timeScale = 1
      this.land(mover, end, 0.1)
      await anim.wait(0.25)
    },

    r: async (mover, victim, end) => {
      const { anim, audio, rig, debris } = this.fx
      const start = mover.root.position.clone()
      const direction = end.clone().sub(start).setY(0).normalize()
      audio.travel('r', 0.7)
      await anim.run(0.34, (t) => {
        mover.root.position.copy(start).addScaledVector(direction, -0.34 * t)
        mover.root.position.x += (Math.random() - 0.5) * 0.03
      }, ease.out)
      const ready = mover.root.position.clone(), hit = end.clone().addScaledVector(direction, -0.6)
      await anim.run(0.24 + start.distanceTo(end) * 0.02, (t) => {
        mover.root.position.lerpVectors(ready, hit, t)
        this.puff(mover.root.position, 2)
      }, ease.in)
      audio.capture('r')
      rig.shake(0.6)
      this.shockwave(end, 0.7)
      victim.grounded = false
      debris.launch(victim.root, direction.clone().multiplyScalar(8.5).add(new THREE.Vector3(1.5, 8.5, 0)), 11)
      await anim.run(0.34, (t) => mover.root.position.lerpVectors(hit, end, t), ease.out)
      this.land(mover, end, 0.08)
      await anim.wait(0.3)
    },

    q: async (mover, victim, end) => {
      const { anim, audio, rig, sparks } = this.fx
      const start = mover.root.position.clone()
      const facing = mover.mesh.rotation.y
      const grip = victim.root.position.clone()
      audio.travel('q', 0.75)
      await anim.run(0.62, (t) => {
        mover.root.position.y = start.y + (1.5 - start.y) * t
        mover.mesh.rotation.y = facing + t * t * Math.PI * 4
        victim.root.position.copy(grip).add(new THREE.Vector3((Math.random() - 0.5) * 0.06 * t, 0.55 * t, (Math.random() - 0.5) * 0.06 * t))
        const a = t * 22
        sparks.emit(
          grip.clone().add(new THREE.Vector3(Math.cos(a) * (1.1 - t * 0.6), 0.2 + t * 1.4, Math.sin(a) * (1.1 - t * 0.6))),
          new THREE.Vector3(0, 0.6, 0),
          { color: 0xffb45a, size: 0.17, life: 0.6 },
        )
      })
      const high = mover.root.position.clone(), hit = end.clone()
      await anim.run(0.18, (t) => mover.root.position.lerpVectors(high, hit, t), ease.in)
      mover.mesh.rotation.y = facing
      audio.capture('q')
      rig.shake(0.8)
      this.explode(victim, high.clone().sub(end).setY(0).normalize().negate(), 1.8, 6.5, 1)
      this.shockwave(end, 1.4)
      this.land(mover, end, 0)
      await anim.wait(0.3)
    },

    k: async (mover, victim, end) => {
      const { anim, audio, rig } = this.fx
      const start = mover.root.position.clone()
      audio.travel('k', 0.7)
      await anim.run(0.55, (t) => {
        mover.root.position.lerpVectors(start, end, t)
        mover.root.position.y = Math.sin(t * Math.PI * 0.55) * 1.9
      }, ease.inOut)
      const top = mover.root.position.y
      await anim.run(0.2, (t) => {
        mover.root.position.y = top * (1 - t)
        victim.body.scale.set(1 + t * 0.3, Math.max(0.1, 1 - t), 1 + t * 0.3)
      }, ease.in)
      audio.capture('k')
      rig.shake(0.55)
      this.explode(victim, new THREE.Vector3(), 2, 2)
      this.shockwave(end, 0.9)
      this.land(mover, end, 0)
      await anim.wait(0.25)
    },
  }

  async settle(view: PieceView) {
    const start = view.root.position.clone(), home = squareToWorld(view.square)
    await this.fx.anim.run(0.22, (t) => view.root.position.lerpVectors(start, home, t), ease.out)
    this.land(view, home, 0)
  }

  async repel(view: PieceView, to: Square, color: number) {
    const { anim, audio, sparks, rig } = this.fx
    const start = view.root.position.clone()
    const home = squareToWorld(view.square), end = squareToWorld(to)
    const wall = home.clone().lerp(end, 0.72)
    await anim.run(0.26, (t) => {
      view.root.position.lerpVectors(start, wall, t)
      view.root.position.y = THREE.MathUtils.lerp(start.y, 0.5, t)
    }, ease.in)
    audio.repel()
    rig.shake(0.3)
    sparks.burst(wall.clone().setY(0.8), 26, 3.4, 3, { color, size: 0.12, life: 0.7, gravity: 6, drag: 1 })
    await anim.run(0.5, (t) => {
      view.root.position.lerpVectors(wall, home, t)
      view.root.position.y = 0.5 * (1 - t) + Math.sin(t * Math.PI) * 0.5
    }, ease.out)
    this.land(view, home, 0.05)
  }

  // Los reyes se encuentran en el centro. Cada uno toma la casilla que le queda de su lado: así no se atraviesan.
  async parley() {
    const kings = this.views.filter((view) => view.type === 'k')
    kings.sort((a, b) => b.root.position.z - a.root.position.z || (a.side === 'w' ? -1 : 1))
    await Promise.all(kings.map(async (king, i) => {
      const start = king.root.position.clone(), end = squareToWorld(i ? 'e5' : 'e4')
      await this.fx.anim.run(1, (t) => king.root.position.lerpVectors(start, end, t).setY(Math.sin(t * Math.PI) * 0.35))
      this.land(king, end, 0.12)
    }))
  }

  async topple(square: Square) {
    const { anim, audio, rig } = this.fx
    const king = this.at(square)!
    const fall = Math.PI / 2 + 0.09
    const pivot = new THREE.Group()
    pivot.position.copy(king.root.position).add(new THREE.Vector3(0.3, 0, 0.26))
    pivot.rotation.order = 'YXZ'
    const heading = Math.atan2(0.3, 0.26)
    pivot.rotation.y = heading
    this.group.add(pivot)
    pivot.attach(king.mesh)
    king.grounded = false

    await anim.run(0.5, (t) => (pivot.rotation.x = Math.sin(t * Math.PI * 3) * 0.05 * t), ease.linear)
    await anim.run(0.95, (t) => (pivot.rotation.x = fall * t), ease.in)
    audio.place('k')
    audio.place('r')
    rig.shake(0.35)
    this.puff(pivot.position, 14)
    await anim.run(0.4, (t) => (pivot.rotation.x = fall - Math.abs(Math.sin(t * Math.PI * 2)) * 0.12 * (1 - t)), ease.linear)
    await anim.wait(0.18)
    audio.kingFall()
    rig.shake(0.9)
    const heart = king.mesh.getWorldPosition(new THREE.Vector3())
    this.views.splice(this.views.indexOf(king), 1)
    this.break(king, (local) =>
      new THREE.Vector3(local.x * 9 + (Math.random() - 0.5) * 3, 2.5 + Math.random() * 4.5, local.z * 9 + (Math.random() - 0.5) * 3))
    this.shockwave(heart, 1.5)
    this.group.remove(king.root, pivot)
  }

  sweepOff(view: PieceView, velocity: THREE.Vector3) {
    view.grounded = false
    this.views.splice(this.views.indexOf(view), 1)
    this.fx.debris.launch(view.root, velocity, 9)
  }

  clear() {
    this.created.splice(0).forEach((view) => view.dispose())
    this.views = []
    this.group.clear()
  }

  update(dt: number) {
    for (const view of this.views) view.update(dt)
    this.contacts.update(this.created)
  }
}
