import * as THREE from 'three'
import { carved } from './carving'
import { createFabricMaterial } from './materials'
import { ANKLE, BONES, ELBOW, HIP, KNEE, SHOULDER, WRIST, type BoneName, type Vec3 } from './skeleton'

export type Mood = 'calm' | 'think' | 'worry' | 'panic' | 'fall' | 'hang' | 'cheer' | 'guided'

const CHANNELS = [
  'hips', 'lean', 'chest', 'head',
  'handR', 'elbowR', 'handL', 'elbowL',
  'footR', 'kneeR', 'soleR', 'footL', 'kneeL', 'soleL',
] as const
type Channel = (typeof CHANNELS)[number]

// Manos y pies son puntos de apoyo relativos al escalador; codos y rodillas, hacia dónde se doblan.
export type Pose = Record<Channel, Vec3>

const FADE: Record<Mood, number> = { calm: 0.9, think: 0.7, worry: 0.45, panic: 0.2, fall: 0.3, hang: 0.35, cheer: 0.4, guided: 0.3 }
const SPIN_CENTER = 0.9
const GRIP = 0.09

export const restPose = (): Pose => ({
  hips: [0, -0.012, 0], lean: [0, 0, 0], chest: [0.02, 0, 0], head: [0.05, 0, 0],
  handR: [-0.27, 0.8, 0.08], elbowR: [-0.45, 0, -1], handL: [0.27, 0.8, 0.08], elbowL: [0.45, 0, -1],
  footR: [-0.12, 0, 0.05], kneeR: [-0.18, 0, 1], soleR: [0, -0.22, 0],
  footL: [0.13, 0, -0.06], kneeL: [0.22, 0, 1], soleL: [0, 0.28, 0],
})

const copyPose = (from: Pose, to: Pose) => {
  for (const key of CHANNELS) for (let i = 0; i < 3; i++) to[key][i] = from[key][i]
}

interface Segment {
  bone: BoneName
  length: number
  rest: THREE.Quaternion
}
interface LimbRig {
  root: Vec3
  parent: 'chest' | 'hips'
  upper: Segment
  lower: Segment
}

const vec = (v: Vec3) => new THREE.Vector3(...v)

function frame(direction: THREE.Vector3, bend: THREE.Vector3, out = new THREE.Quaternion()) {
  const x = direction.clone().normalize()
  const y = bend.clone().addScaledVector(x, -bend.dot(x)).normalize()
  return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)))
}

function limb(side: number, joints: Vec3[], bend: Vec3, parent: LimbRig['parent'], names: [BoneName, BoneName], extra: number): LimbRig {
  const [a, b, c] = joints.map(([x, y, z]) => new THREE.Vector3(x * side, y, z))
  const segment = (bone: BoneName, from: THREE.Vector3, to: THREE.Vector3, more: number): Segment => {
    const along = to.clone().sub(from)
    return { bone, length: along.length() + more, rest: frame(along, vec(bend)).invert() }
  }
  return { root: [a.x, a.y, a.z], parent, upper: segment(names[0], a, b, 0), lower: segment(names[1], b, c, extra) }
}

const ARMS = {
  R: limb(-1, [SHOULDER, ELBOW, WRIST], [0, 0, -1], 'chest', ['armR', 'foreR'], GRIP),
  L: limb(1, [SHOULDER, ELBOW, WRIST], [0, 0, -1], 'chest', ['armL', 'foreL'], GRIP),
}
const LEGS = {
  R: limb(-1, [HIP, KNEE, ANKLE], [0, 0, 1], 'hips', ['thighR', 'shinR'], 0),
  L: limb(1, [HIP, KNEE, ANKLE], [0, 0, 1], 'hips', ['thighL', 'shinL'], 0),
}

export class Climber {
  readonly root = new THREE.Group()
  readonly spin = new THREE.Group()
  readonly guide = restPose()
  heading = 0
  private body = new THREE.Group()
  private bones = {} as Record<BoneName, THREE.Bone>
  private restAt = {} as Record<BoneName, THREE.Vector3>
  private current: Mood = 'calm'
  private pose = restPose()
  private before = restPose()
  private fade = 1
  private time = Math.random() * 10

  constructor() {
    this.root.rotation.order = 'YXZ'
    this.root.add(this.spin)
    this.spin.position.y = SPIN_CENTER
    this.spin.add(this.body)
    this.body.position.y = -SPIN_CENTER

    for (const { name, parent, at } of BONES) {
      const bone = new THREE.Bone()
      this.restAt[name] = vec(at)
      bone.position.copy(this.restAt[name])
      if (parent) bone.position.sub(this.restAt[parent])
      this.bones[name] = bone
      if (parent) this.bones[parent].add(bone)
    }
    this.body.add(this.bones.hips)
    this.body.updateMatrixWorld(true)
    const skeleton = new THREE.Skeleton(BONES.map(({ name }) => this.bones[name]))

    const dress = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.SkinnedMesh(geometry, material)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.frustumCulled = false
      this.body.add(mesh)
      mesh.updateMatrixWorld(true)
      mesh.bind(skeleton)
    }
    const fabric = createFabricMaterial()
    dress(carved('climber-coat'), fabric)
    dress(carved('climber-gear'), fabric)
    dress(carved('climber-shell'), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 0.8 }))
    dress(carved('climber-gleam'), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.14, metalness: 0.85, clearcoat: 1, envMapIntensity: 1.6 }))
  }

  attachTo(scene: THREE.Object3D) {
    scene.add(this.root)
  }

  get mood() {
    return this.current
  }

  set mood(mood: Mood) {
    if (mood === this.current) return
    this.current = mood
    copyPose(this.pose, this.before)
    this.fade = 0
  }

  snap() {
    this.root.rotation.y = this.heading
    this.spin.rotation.set(0, 0, 0)
    this.fade = 1
    copyPose(this.poseFor(this.time), this.pose)
    this.settle()
  }

  waist(out = new THREE.Vector3()) {
    return this.bones.hips.getWorldPosition(out).add(new THREE.Vector3(0, 0.02, 0))
  }

  // Dónde está ahora mismo una mano o un pie, en coordenadas del mundo.
  reach(channel: Channel, out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true)
    return this.body.localToWorld(out.set(...this.pose[channel]))
  }

  toBody(point: THREE.Vector3): Vec3 {
    const p = this.body.worldToLocal(point.clone())
    return [p.x, p.y, p.z]
  }

  private poseFor(t: number): Pose {
    const s = Math.sin
    const pose = restPose()
    const breath = s(t * 1.7)
    pose.chest[0] += breath * 0.018
    switch (this.current) {
      case 'guided':
        copyPose(this.guide, pose)
        return pose
      case 'think':
        return {
          ...pose,
          hips: [0.028 + s(t * 0.5) * 0.008, -0.018, 0], lean: [0, 0.04, -0.035],
          chest: [0.09 + breath * 0.018, 0.05, 0.03], head: [0.2 + s(t * 0.7) * 0.05, s(t * 0.43) * 0.22, 0.07],
          handR: [-0.035, 1.4 + breath * 0.004, 0.17], elbowR: [-0.3, -1, 0.1],
          handL: [-0.12, 1.13 + breath * 0.004, 0.2], elbowL: [0.5, -1, -0.1],
        }
      case 'worry': {
        const w = s(t * 4.6) * 0.03
        return {
          ...pose,
          hips: [w, -0.13 + s(t * 2.3) * 0.012, -0.03], lean: [0.16, 0, w * 2], chest: [0.12, s(t * 1.4) * 0.12, -w * 3],
          head: [0.42 + s(t * 2) * 0.08, s(t * 1.5) * 0.35, 0],
          handR: [-0.52, 0.93 + w, 0.2], elbowR: [-0.6, -0.5, -1], handL: [0.52, 0.93 - w, 0.2], elbowL: [0.6, -0.5, -1],
          footR: [-0.2, 0, 0.1], footL: [0.2, 0, -0.1],
        }
      }
      case 'panic': {
        const w = s(t * 9), r = s(t * 7.3 + 1)
        return {
          ...pose,
          hips: [w * 0.06, -0.15 + Math.abs(r) * 0.04, -0.05 + r * 0.04], lean: [-0.12 + r * 0.14, w * 0.1, w * 0.12],
          chest: [-0.1, -w * 0.2, w * 0.16], head: [-0.05 + r * 0.1, w * 0.25, 0],
          handR: [-0.55 + r * 0.06, 1.4 + s(t * 11) * 0.3, 0.1 + s(t * 11 + 1.5) * 0.26], elbowR: [-0.5, -1, -0.6],
          handL: [0.55 + r * 0.06, 1.4 + s(t * 11 + 2.6) * 0.3, 0.1 + s(t * 11 + 4.1) * 0.26], elbowL: [0.5, -1, -0.6],
          footR: [-0.19, 0, 0.12], footL: [0.2, 0, -0.1],
        }
      }
      case 'fall': {
        const a = t * 7.5
        return {
          ...pose,
          hips: [0, 0, 0], lean: [-0.1, 0, s(t * 5) * 0.12], chest: [-0.22, s(t * 4) * 0.2, 0], head: [-0.3, s(t * 5) * 0.25, 0],
          handR: [-0.52 + s(a) * 0.08, 1.62 + s(a) * 0.24, 0.16 + Math.cos(a) * 0.26], elbowR: [-0.7, -0.6, -0.6],
          handL: [0.52 + s(a + 2) * 0.08, 1.62 + s(a + 2.4) * 0.24, 0.16 + Math.cos(a + 2.4) * 0.26], elbowL: [0.7, -0.6, -0.6],
          footR: [-0.22, 0.24 + s(a * 0.9) * 0.14, 0.18 + Math.cos(a * 0.9) * 0.28], soleR: [0.6, -0.2, 0],
          footL: [0.22, 0.24 + s(a * 0.9 + 3) * 0.14, 0.18 + Math.cos(a * 0.9 + 3) * 0.28], soleL: [0.6, 0.2, 0],
        }
      }
      case 'hang': {
        const k = s(t * 2.6)
        return {
          ...pose,
          hips: [0, 0, 0], lean: [-0.32, 0, k * 0.05], chest: [0.12, k * 0.08, 0], head: [-0.32, s(t) * 0.25, 0],
          handR: [-0.05, 1.58, 0.42], elbowR: [-0.8, -1, 0], handL: [0.05, 1.38, 0.44], elbowL: [0.8, -1, 0],
          footR: [-0.14, 0.22 + k * 0.06, 0.34], soleR: [0.5, -0.1, 0], footL: [0.16, 0.12 - k * 0.07, 0.2], soleL: [0.6, 0.1, 0],
        }
      }
      case 'cheer': {
        const w = s(t * 5.2), up = Math.max(0, w)
        return {
          ...pose,
          hips: [0, -0.03 - (1 - up) * 0.03, 0], lean: [-0.05, 0, 0], chest: [-0.12, w * 0.06, 0], head: [-0.24, w * 0.08, 0],
          handR: [-0.27, 1.72 + up * 0.13, 0.12], elbowR: [-1, -0.4, 0.3], handL: [0.24, 1.6 + up * 0.18, 0.14], elbowL: [1, -0.4, 0.3],
          footR: [-0.17, 0, 0.04], footL: [0.17, 0, -0.04],
        }
      }
      default:
        return {
          ...pose,
          hips: [s(t * 0.42) * 0.03, -0.014, 0], lean: [0, s(t * 0.3) * 0.04, -s(t * 0.42) * 0.03],
          chest: [0.03 + breath * 0.018, s(t * 0.5) * 0.05, s(t * 0.42) * 0.03], head: [0.06 + s(t * 0.6) * 0.06, s(t * 0.37) * 0.32, 0],
          handR: [-0.118, 1.24 + breath * 0.005, 0.172], elbowR: [-0.35, -1, -0.35], handL: [0.118, 1.23 + breath * 0.005, 0.172], elbowL: [0.35, -1, -0.35],
        }
    }
  }

  update(dt: number) {
    if (dt === 0) return
    this.time += dt
    const goal = this.poseFor(this.time)
    this.fade = Math.min(1, this.fade + dt / FADE[this.current])
    const k = this.fade * this.fade * (3 - 2 * this.fade)
    for (const key of CHANNELS)
      for (let i = 0; i < 3; i++) this.pose[key][i] = this.before[key][i] + (goal[key][i] - this.before[key][i]) * k

    const turn = Math.atan2(Math.sin(this.heading - this.root.rotation.y), Math.cos(this.heading - this.root.rotation.y))
    this.root.rotation.y += turn * Math.min(1, dt * 9)
    this.settle()
  }

  private settle() {
    const { bones, pose, restAt } = this
    bones.hips.position.copy(restAt.hips).add(vec(pose.hips))
    bones.hips.rotation.set(...pose.lean)
    bones.spine.rotation.set(pose.chest[0] * 0.45, pose.chest[1] * 0.45, pose.chest[2] * 0.45)
    bones.chest.rotation.set(pose.chest[0] * 0.55, pose.chest[1] * 0.55, pose.chest[2] * 0.55)
    bones.head.rotation.set(...pose.head)

    const hipsAt = bones.hips.position, hipsTurn = bones.hips.quaternion
    const spineTurn = hipsTurn.clone().multiply(bones.spine.quaternion)
    const spineAt = bones.spine.position.clone().applyQuaternion(hipsTurn).add(hipsAt)
    const chestTurn = spineTurn.clone().multiply(bones.chest.quaternion)
    const chestAt = bones.chest.position.clone().applyQuaternion(spineTurn).add(spineAt)

    for (const side of ['R', 'L'] as const) {
      this.bend(ARMS[side], chestAt, chestTurn, vec(pose[`hand${side}`]), vec(pose[`elbow${side}`]))
      const sole = new THREE.Quaternion().setFromEuler(new THREE.Euler(...pose[`sole${side}`], 'YXZ'))
      const ankle = new THREE.Vector3(0, ANKLE[1], ANKLE[2]).applyQuaternion(sole).add(vec(pose[`foot${side}`]))
      const shin = this.bend(LEGS[side], hipsAt, hipsTurn, ankle, vec(pose[`knee${side}`]))
      bones[`foot${side}`].quaternion.copy(shin.invert().multiply(sole))
    }
  }

  // Dobla codo o rodilla para que la punta llegue justo al apoyo (cinemática inversa de dos huesos).
  private bend(rig: LimbRig, parentAt: THREE.Vector3, parentTurn: THREE.Quaternion, target: THREE.Vector3, pole: THREE.Vector3) {
    const root = vec(rig.root).sub(this.restAt[rig.parent]).applyQuaternion(parentTurn).add(parentAt)
    const a = rig.upper.length, b = rig.lower.length
    const line = target.sub(root)
    const distance = THREE.MathUtils.clamp(line.length(), Math.abs(a - b) + 0.02, (a + b) * 0.998)
    line.normalize()
    const side = pole.addScaledVector(line, -pole.dot(line)).normalize()
    const cos = THREE.MathUtils.clamp((a * a + distance * distance - b * b) / (2 * a * distance), -1, 1)
    const upper = line.clone().multiplyScalar(cos).addScaledVector(side, Math.sqrt(1 - cos * cos))
    const lower = line.clone().multiplyScalar(distance).addScaledVector(upper, -a)

    const upperTurn = frame(upper, side).multiply(rig.upper.rest)
    const lowerTurn = frame(lower, side).multiply(rig.lower.rest)
    this.bones[rig.upper.bone].quaternion.copy(parentTurn).invert().multiply(upperTurn)
    this.bones[rig.lower.bone].quaternion.copy(upperTurn).invert().multiply(lowerTurn)
    return lowerTurn
  }
}
