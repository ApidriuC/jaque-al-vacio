import * as THREE from 'three'
import { ease } from '../anim/animator'
import { carved } from './carving'
import type { Climber } from './climber'
import type { Fx } from './fx'
import { createFabricMaterial, createRockMaterial } from './materials'
import { smooth, walk } from './walk'
import { CYCLES, HOLDS, LIMBS, meander, NICHE, REST_CYCLE, restingPoint, RISE, slope, type Limb } from './route'

const SECONDS_PER_CYCLE = 0.82
const START: Record<Limb, number> = { handR: 0, footL: 0.2, handL: 0.5, footR: 0.7 }
const SWING = 0.3
const BODY_GAP = 0.38
const BURIED = -15

// Aguja de roca que emerge junto a la cornisa, con agarres donde caen de verdad manos y pies.
export class Ascent {
  readonly group = new THREE.Group()
  readonly satchel: THREE.Mesh
  private forward = new THREE.Vector3(1, 0, 0)
  private foot = new THREE.Vector3()
  private holds!: Record<Limb, THREE.Vector3[]>
  private planted!: Record<Limb, THREE.Vector3>
  private reaching = 0
  private time = 0

  constructor(private fx: Fx) {
    const rock = new THREE.Mesh(carved('route'), createRockMaterial({ snow: 0.34, scale: 1.3, color: 0x736a63 }))
    rock.castShadow = rock.receiveShadow = true
    rock.renderOrder = 1
    this.satchel = new THREE.Mesh(carved('satchel'), createFabricMaterial())
    this.satchel.castShadow = this.satchel.receiveShadow = true
    this.group.add(rock, this.satchel)
    this.group.visible = false
  }

  hide() {
    this.group.visible = false
  }

  // Ubica la aguja pegada a lo que quede de la cornisa.
  place(ledge: THREE.Vector3, portrait: boolean, footholds: number, withSatchel: boolean) {
    if (portrait) this.forward.set(0.9, 0, 0.43).normalize()
    else this.forward.set(0.958, 0, -0.287).normalize()
    const gap = footholds >= 3 ? 1.62 : footholds === 2 ? 1.2 : 0.66
    this.foot.copy(ledge).addScaledVector(this.forward, gap)
    this.group.position.copy(this.foot).addScaledVector(this.forward, slope(0)).setY(ledge.y + BURIED)
    this.group.rotation.y = this.heading + Math.PI
    this.group.visible = true
    this.satchel.visible = withSatchel
    this.satchel.scale.setScalar(1)
    this.satchel.position.set(...restingPoint(NICHE, 0.55))
    this.satchel.rotation.set(-0.12, -0.35, 0.06)
    this.reaching = 0
  }

  get heading() {
    return Math.atan2(this.forward.x, this.forward.z)
  }

  async rise(ledge: THREE.Vector3) {
    const { anim, audio, dust, rig } = this.fx
    audio.rumble(1.9)
    await anim.run(1.9, (t) => {
      this.group.position.y = ledge.y + BURIED * (1 - t)
      if (t < 0.97) rig.shake(0.035)
      const a = (Math.random() - 0.5) * 2.4
      dust.emit(
        this.group.localToWorld(new THREE.Vector3(Math.sin(a) * 2.2, -this.group.position.y + ledge.y - 0.3, Math.cos(a) * 2.2)),
        new THREE.Vector3((Math.random() - 0.5) * 1.5, 0.7 + Math.random(), (Math.random() - 0.5) * 1.5),
        { color: 0xc9beb2, size: 0.55, grow: 1.5, life: 1.3, alpha: 0.3 },
      )
    }, ease.outQuint)
    this.group.position.y = ledge.y
    this.group.updateMatrixWorld(true)
    this.holds = Object.fromEntries(LIMBS.map((limb) => {
      const depth = limb.startsWith('hand') ? 0.62 : 0.3
      return [limb, HOLDS[limb].map((hold) => this.group.localToWorld(new THREE.Vector3(...restingPoint(hold, depth))).addScaledVector(this.forward, limb.startsWith('foot') ? -0.09 : 0))]
    })) as Record<Limb, THREE.Vector3[]>
  }

  // Gira hacia la pared y camina hasta su pie.
  async approach(climber: Climber, ledge: THREE.Vector3) {
    const [right, left] = await walk(this.fx, climber, this.foot.clone().addScaledVector(this.forward, -BODY_GAP).setY(ledge.y), this.heading)
    this.planted = {
      footR: right, footL: left,
      handR: climber.reach('handR'), handL: climber.reach('handL'),
    }
  }

  // Avanza la trepada hasta el ciclo pedido: cada mano y cada pie pasa de un agarre al siguiente.
  async climb(climber: Climber, from: number, to: number, onProgress: (cycle: number) => void) {
    const landed = new Set<string>()
    await this.fx.anim.run((to - from) * SECONDS_PER_CYCLE, (t) => {
      const cycle = from + (to - from) * t
      this.poseAt(climber, cycle)
      for (const limb of LIMBS) {
        const done = Math.floor(cycle - START[limb] - SWING + 1)
        const key = `${limb}${done}`
        if (done < 1 || done <= from || landed.has(key)) continue
        landed.add(key)
        this.touch(limb, this.holds[limb][Math.min(done, CYCLES) - 1])
      }
      onProgress(cycle)
    }, ease.linear)
  }

  private touch(limb: Limb, at: THREE.Vector3) {
    const { audio, dust } = this.fx
    if (limb.startsWith('hand')) audio.grip()
    else audio.boot(1)
    dust.burst(at, limb.startsWith('hand') ? 3 : 6, 0.5, 0.3, { color: 0xded6cc, size: 0.14, grow: 0.4, life: 0.7, alpha: 0.35, gravity: 1.2 })
  }

  private limbAt(limb: Limb, cycle: number) {
    const local = cycle - START[limb]
    const index = Math.floor(local), u = Math.min(1, (local - index) / SWING)
    const hold = (i: number) => (i < 1 ? this.planted[limb] : this.holds[limb][Math.min(i, CYCLES + 1) - 1])
    if (local < 0) return { point: hold(0).clone(), air: 0 }
    const a = hold(index), b = hold(index + 1), air = Math.sin(u * Math.PI)
    const away = limb.startsWith('foot') ? 0.15 : 0.11
    return { point: a.clone().lerp(b, smooth(u)).addScaledVector(this.forward, -away * air).add(new THREE.Vector3(0, 0.05 * air, 0)), air }
  }

  private poseAt(climber: Climber, cycle: number) {
    const { guide, root } = climber
    const push = Math.sin(4 * Math.PI * (cycle - 0.08)) * 0.016
    const climbed = RISE * (cycle - 0.66) + 0.155
    const level = climbed > 0.12 ? climbed + push : 0.12 * Math.exp((climbed - 0.12) / 0.12) + push * Math.min(1, cycle * 2)
    const settle = smooth(cycle / 0.55)
    const phase = 2 * Math.PI * cycle

    const middle = level + 0.62
    const wall = new THREE.Vector3(meander(middle) * settle + Math.sin(phase + 0.7) * 0.035 * settle, level, slope(middle * settle) + BODY_GAP)
    root.position.copy(this.group.localToWorld(wall))
    root.rotation.y = climber.heading = this.heading
    root.updateMatrixWorld(true)

    const look = Math.sin(phase + 0.6)
    guide.hips = [0, -0.035 - 0.25 * settle, 0.02 * settle]
    guide.lean = [0.05 + 0.13 * settle, -look * 0.08 * settle, look * 0.05 * settle]
    guide.chest = [0.05 + 0.05 * settle, -look * 0.2 * settle, look * 0.07 * settle]
    guide.head = [-0.5 * settle, -look * 0.22 * settle, 0]
    for (const side of ['R', 'L'] as const) {
      const sign = side === 'R' ? -1 : 1
      const foot = this.limbAt(`foot${side}`, cycle), hand = this.limbAt(`hand${side}`, cycle)
      guide[`foot${side}`] = climber.toBody(foot.point)
      guide[`sole${side}`] = [-0.12 * settle + foot.air * 0.45, sign * 0.3, 0]
      guide[`knee${side}`] = [sign * (0.12 + 0.75 * settle), 0.15 * settle, 1]
      guide[`hand${side}`] = climber.toBody(hand.point)
      guide[`elbow${side}`] = [sign * 0.75, -1, -0.55]
    }
    if (this.reaching > 0) {
      const to = climber.toBody(this.satchel.localToWorld(new THREE.Vector3(0, 0.36, 0.05)))
      const k = smooth(this.reaching)
      guide.handR = guide.handR.map((v, i) => v + (to[i] - v) * k) as typeof guide.handR
      guide.elbowR = [-0.6, -1, -0.3]
      guide.head = [-0.5 + 0.42 * k, -look * 0.22 * (1 - k) - 0.75 * k, 0]
      guide.chest = [0.08, -0.22 * k, -0.08 * k]
      guide.hips = [-0.05 * k, -0.285, 0.02 - 0.08 * k]
    }
  }

  // Se queda colgado de una mano y estira la otra hacia el morral.
  async reachSatchel(climber: Climber) {
    await this.fx.anim.run(0.7, (t) => {
      this.reaching = t
      this.poseAt(climber, REST_CYCLE)
    })
  }

  breathe(climber: Climber, dt: number) {
    this.time += dt
    this.poseAt(climber, REST_CYCLE)
    const { guide } = climber, sway = Math.sin(this.time * 1.6)
    guide.hips[1] += sway * 0.008
    guide.hips[0] += Math.sin(this.time * 0.9) * 0.012
    guide.chest[0] += sway * 0.025
    guide.head[1] += Math.sin(this.time * 0.7) * 0.1
  }

  get satchelPoint() {
    return this.satchel.getWorldPosition(new THREE.Vector3())
  }

  async takeSatchel(climber: Climber) {
    const { anim, dust } = this.fx
    dust.burst(this.satchelPoint, 14, 0.9, 0.7, { color: 0xe8e2da, size: 0.2, grow: 0.6, life: 0.8, alpha: 0.4 })
    const start = this.satchel.position.clone()
    await anim.run(0.75, (t) => {
      const back = this.group.worldToLocal(climber.root.localToWorld(new THREE.Vector3(-0.05, 1.05, -0.2)))
      this.satchel.position.lerpVectors(start, back, t).add(new THREE.Vector3(0, Math.sin(t * Math.PI) * 0.22, Math.sin(t * Math.PI) * 0.3))
      this.satchel.scale.setScalar(1 - 0.75 * t ** 2)
      this.reaching = 1 - t
      this.poseAt(climber, REST_CYCLE)
    })
    this.satchel.visible = false
    this.reaching = 0
  }
}
