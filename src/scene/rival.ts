import * as THREE from 'three'
import { ease } from '../anim/animator'
import type { Fx } from './fx'
import type { Side } from './materials'
import { NOISE_GLSL, noiseUniform } from './glsl'
import { createNoise } from './random'

const TALL = 6.1
const VANISH_SECONDS = 2.6
const RETURN_SECONDS = 1.5

const LOOKS = {
  b: { robe: 0x0d0c10, sheen: 0x3a4460, eyes: [1, 0.42, 0.1], light: 0xff7a2a, crown: 0x8a6a38, glare: 60, smoke: 0x08070c, haze: 0x15141c, ash: [0.004, 0.003, 0.007], ember: [0.029, 0.02, 0.048] },
  w: { robe: 0x8f8b9b, sheen: 0xcfdcff, eyes: [0.16, 0.62, 1], light: 0x5fb4ff, crown: 0xaebccb, glare: 22, smoke: 0x8b8797, haze: 0x9a97a8, ash: [0.32, 0.31, 0.37], ember: [0.05, 0.09, 0.14] },
} satisfies Record<Side, object>

// Deshace la figura desde los pies: una línea de ruido sube y lo que queda debajo se rasga hacia el viento.
function dissolving<T extends THREE.Material>(material: T, uniforms: Record<string, THREE.IUniform>) {
  const setup = (target: THREE.Material, lit: boolean) => {
    target.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vShade;\nuniform float uGone, uFloor, uTall, uClock;\nvarying float vHalf, vLine;\nuniform vec3 uTrail, uSlide;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 shade = modelMatrix * vec4(position, 1.0);
          vShade = vec3(shade.x, (shade.y - uFloor) / uTall, shade.z);
          float torn = smoothstep(0.3, 0.0, vShade.y * 0.7 + 0.2 - uGone * 1.12) * step(0.001, uGone);
          vec3 drift = vec3(0.75 + sin(shade.y * 3.1 + uClock * 2.0) * 0.5, 0.45 + sin(shade.x * 4.0 + uClock * 2.6) * 0.3, sin(shade.y * 2.3 - uClock * 1.7) * 0.5);
          vLine = shade.y - uFloor - uTall * 0.6 - shade.x * 0.24;
          vHalf = step(0.0, vLine);
          vec3 sway = uTrail * pow(1.0 - clamp(vShade.y, 0.0, 1.0), 1.5);
          transformed += inverse(mat3(modelMatrix)) * (drift * torn * torn * 0.8 + sway + uSlide * vHalf);`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vShade;\nuniform float uGone, uClock, uHeat;\nuniform vec3 uAsh, uEmber, uWound;\nvarying float vHalf, vLine;\n${NOISE_GLSL}`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          if (uHeat > 0.0 && vHalf > 0.01 && vHalf < 0.99) discard;
          float remains = 1.0;
          if (uGone > 0.001) {
            vec3 q = vec3(vShade.x * 1.5 - uClock * 0.5, vShade.y * 7.0 - uClock * 0.9, vShade.z * 1.5);
            remains = vShade.y * 0.7 + fbm(q) * 0.4 - uGone * 1.12;
            if (remains < 0.0) discard;
          }`)
      if (!lit) return
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        float edge = smoothstep(0.16, 0.0, remains) * step(0.001, uGone);
        outgoingLight = mix(outgoingLight, uAsh, smoothstep(0.0, 0.7, edge));
        outgoingLight += uEmber * pow(edge, 9.0);
        outgoingLight += uWound * uHeat * exp(-abs(vLine) * 9.0) * 5.0;
        #include <opaque_fragment>`)
    }
    target.customProgramCacheKey = () => `rival-${lit}-${target.type}`
  }
  setup(material, true)
  const depth = new THREE.MeshDepthMaterial()
  setup(depth, false)
  return { material, depth }
}

export class Rival {
  readonly group = new THREE.Group()
  private robe: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>
  private head = new THREE.Group()
  private eyes: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[] = []
  readonly tint = new THREE.Color()
  glow = 0
  private rage = 0
  readonly home = new THREE.Vector3()
  readonly looseCrown: THREE.Group
  private crown = new THREE.Group()
  private crownVelocity = new THREE.Vector3()
  private crownSpin = new THREE.Vector3()
  private previous = new THREE.Vector3()
  gone = 1
  lean = 0
  private shade: Record<string, THREE.IUniform> = {
    uGone: { value: 0 }, uFloor: { value: 0 }, uTall: { value: TALL }, uClock: { value: 0 }, uNoise: noiseUniform,
    uAsh: { value: new THREE.Vector3() }, uEmber: { value: new THREE.Vector3() }, uWound: { value: new THREE.Color() }, uHeat: { value: 0 },
    uTrail: { value: new THREE.Vector3() }, uSlide: { value: new THREE.Vector3() },
  }
  private look: (typeof LOOKS)[Side]
  private time = 0
  private smokeClock = 0
  private shedding = 0

  constructor(private fx: Fx, readonly side: Side) {
    this.look = LOOKS[side]
    const { robe, sheen, ash, ember, light, crown: metal } = this.look
    this.shade.uAsh.value.fromArray(ash)
    this.shade.uEmber.value.fromArray(ember)
    this.tint.set(light)
    const { material: dark, depth } = dissolving(new THREE.MeshPhysicalMaterial({
      color: robe, roughness: 0.82, sheen: 1, sheenRoughness: 0.42, sheenColor: new THREE.Color(sheen), side: THREE.DoubleSide,
    }), this.shade)
    this.robe = new THREE.Mesh(robeGeometry(), dark)
    this.robe.customDepthMaterial = depth
    this.robe.castShadow = true
    this.group.add(this.robe)

    const hood = new THREE.Mesh(hoodGeometry(), dark)
    hood.castShadow = true
    hood.customDepthMaterial = depth
    this.head.add(hood)
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.46, 20, 16), dissolving(new THREE.MeshBasicMaterial({ color: 0x010102, fog: false }), this.shade).material)
    face.position.set(0, 0, 0.1)
    face.scale.set(0.82, 1.05, 0.72)
    this.head.add(face)
    for (const x of [-0.15, 0.15]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffa040, fog: false }))
      eye.position.set(x, 0.05, 0.44)
      eye.scale.set(1.35, 0.55, 0.5)
      eye.rotation.z = x > 0 ? 0.32 : -0.32
      this.eyes.push(eye)
      this.head.add(eye)
    }

    const iron = dissolving(new THREE.MeshStandardMaterial({ color: metal, roughness: 0.32, metalness: 1 }), this.shade).material
    const { crown } = this
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.52, 0.17, 40, 1, true), iron)
    iron.side = THREE.DoubleSide
    crown.add(band)
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.075, i % 2 ? 0.42 : 0.68, 5), iron)
      spike.position.set(Math.sin(a) * 0.57, i % 2 ? 0.27 : 0.4, Math.cos(a) * 0.57)
      spike.rotation.set(Math.cos(a) * 0.14, 0, -Math.sin(a) * 0.14)
      crown.add(spike)
    }
    crown.position.set(0, 0.42, -0.06)
    crown.rotation.x = 0.08
    this.head.add(crown)
    this.looseCrown = crown.clone()
    const plain = new THREE.MeshStandardMaterial({ color: metal, roughness: 0.32, metalness: 1, side: THREE.DoubleSide })
    this.looseCrown.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return
      part.material = plain
      part.castShadow = true
    })
    this.looseCrown.visible = false

    this.head.position.set(0, 4.62, 0.3)
    this.group.add(this.head)
    this.group.position.set(0, -0.95, side === 'b' ? -8.7 : 8.7)
    this.home.copy(this.group.position)
    this.group.rotation.order = 'YXZ'
    if (side === 'w') this.group.rotation.y = Math.PI
  }

  appear(boss: boolean) {
    const scale = boss ? 1.28 : 1
    this.rest()
    this.group.scale.setScalar(scale)
    this.shade.uTall.value = TALL * scale
    if (this.gone === 0) return
    void this.fade(0, RETURN_SECONDS)
  }

  fade(gone: number, seconds: number) {
    const from = this.gone
    return this.fx.anim.run(seconds, (t) => (this.gone = from + (gone - from) * t), ease.out)
  }

  banish() {
    this.rest()
    this.gone = 1
  }

  private rest() {
    this.group.position.copy(this.home)
    this.previous.copy(this.home)
    this.lean = 0
    this.crown.visible = true
    this.looseCrown.visible = false
    this.shade.uHeat.value = 0
    this.shade.uSlide.value.setScalar(0)
    this.shade.uTrail.value.setScalar(0)
  }

  // Parte la figura en dos por una línea inclinada que queda al rojo.
  sever(tint: THREE.Color) {
    this.shade.uWound.value.copy(tint)
    this.shade.uHeat.value = 1
  }

  slide(offset: THREE.Vector3) {
    this.shade.uSlide.value.copy(offset)
  }

  burst() {
    const { dust, sparks } = this.fx
    for (const y of [1, 2.2, 3.4]) {
      dust.burst(this.group.position.clone().setY(this.home.y + y + 0.6), 26, 4.2, 1.6, { color: this.look.smoke, size: 0.7, grow: 2, life: 1.5, alpha: 0.7, drag: 1.7 })
    }
    sparks.burst(this.group.position.clone().setY(2.6), 50, 7, 3, { color: this.tint, size: 0.14, life: 1, gravity: 6, drag: 0.7 })
  }

  dropCrown(velocity: THREE.Vector3) {
    this.crown.updateWorldMatrix(true, false)
    this.crown.matrixWorld.decompose(this.looseCrown.position, this.looseCrown.quaternion, this.looseCrown.scale)
    this.crown.visible = false
    this.looseCrown.visible = true
    this.crownVelocity.copy(velocity)
    this.crownSpin.set(5.2, 1.4, 3.1)
  }

  private rollCrown(dt: number) {
    const { position, rotation } = this.looseCrown, { crownVelocity: velocity, crownSpin: spin } = this
    const floor = this.home.y + 0.14
    velocity.y -= 11 * dt
    position.addScaledVector(velocity, dt)
    rotation.x += spin.x * dt
    rotation.y += spin.y * dt
    rotation.z += spin.z * dt
    if (position.y > floor) return
    if (velocity.y < -0.9) this.fx.audio.clink(Math.min(1, -velocity.y / 6))
    position.y = floor
    velocity.y = velocity.y < -0.9 ? velocity.y * -0.42 : 0
    velocity.x *= 0.7
    velocity.z *= 0.7
    spin.multiplyScalar(0.55)
    const settle = 1 - Math.exp(-dt * 7)
    rotation.x += (Math.round(rotation.x / (Math.PI * 2)) * Math.PI * 2 + 0.12 - rotation.x) * settle
    rotation.z += (Math.round(rotation.z / (Math.PI * 2)) * Math.PI * 2 - 0.16 - rotation.z) * settle
  }

  // La tela se queda atrás cuando el ente se mueve.
  private dragRobe(dt: number) {
    if (dt === 0) return
    const { position } = this.group
    const pull = this.previous.clone().sub(position).multiplyScalar(0.085 / dt).clampLength(0, 2.4)
    this.previous.copy(position)
    this.shade.uTrail.value.lerp(pull, 1 - Math.exp(-dt * 9))
  }

  // Se deshace en sombras; los ojos son lo último que se apaga.
  async vanish() {
    this.rage = 1.6
    this.fx.audio.vanish(VANISH_SECONDS)
    await this.fx.anim.run(VANISH_SECONDS, (t) => (this.gone = t), (t) => t * (0.75 + 0.25 * t))
  }

  flare(amount = 1) {
    this.rage = Math.max(this.rage, amount)
  }

  update(dt: number) {
    this.time += dt
    this.rage *= Math.exp(-dt * 1.5)
    this.shade.uGone.value = this.gone
    this.shade.uClock.value = this.time
    this.shade.uFloor.value = this.group.position.y
    this.group.rotation.x = this.lean
    this.group.visible = this.gone < 1
    this.dragRobe(dt)
    if (this.looseCrown.visible) this.rollCrown(dt)
    if (!this.group.visible) {
      this.glow = 0
      return
    }

    const t = this.time, presence = 1 - this.gone
    if (this.gone > 0) this.shed(dt)
    this.head.rotation.set(0.24 + Math.sin(t * 0.6) * 0.03 + this.rage * 0.12, Math.sin(t * 0.33) * 0.16, Math.sin(t * 0.45) * 0.04)
    this.robe.scale.x = 1 + Math.sin(t * 0.9) * 0.012
    const flicker = 0.85 + Math.sin(t * 13) * 0.07 + Math.sin(t * 7.7) * 0.08
    const power = (1.6 + this.rage * 5) * flicker
    const lit = this.shade.uHeat.value ? 0 : THREE.MathUtils.smoothstep(presence, 0, 0.22)
    for (const eye of this.eyes) eye.material.color.fromArray(this.look.eyes).multiplyScalar(power * lit)
    for (const eye of this.eyes) eye.visible = lit > 0.02
    this.glow = (5 + this.rage * this.look.glare) * flicker * lit

    this.smokeClock -= dt
    if (this.smokeClock < 0) {
      this.smokeClock = 0.11
      const a = Math.random() * Math.PI * 2
      this.fx.dust.emit(
        this.group.localToWorld(new THREE.Vector3(Math.cos(a) * 1.5, 0.15, Math.sin(a) * 1.3)),
        new THREE.Vector3(0.7, 0.25 + Math.random() * 0.4, 0.4),
        { color: this.look.haze, size: 0.9, grow: 1.6, life: 2.2, alpha: 0.4 * presence, drag: 0.4 },
      )
    }
  }

  private shed(dt: number) {
    this.shedding += dt * 190
    const line = (this.gone * 1.12 - 0.2) / 0.7
    for (; this.shedding > 1; this.shedding--) {
      const height = THREE.MathUtils.clamp(line + (Math.random() - 0.5) * 0.16, 0, 1) * TALL
      const radius = THREE.MathUtils.lerp(1.6, 0.6, height / TALL) * (0.5 + Math.random() * 0.55)
      const a = Math.random() * Math.PI * 2
      this.fx.dust.emit(
        this.group.localToWorld(new THREE.Vector3(Math.cos(a) * radius, height, Math.sin(a) * radius * 0.85)),
        new THREE.Vector3(1.1 + Math.random() * 1.8, 0.5 + Math.random() * 1.5, (Math.random() - 0.4) * 0.9),
        { color: this.look.smoke, size: 0.5, grow: 1.5, life: 0.9 + Math.random() * 1.1, alpha: 0.62, drag: 0.7 },
      )
    }
  }
}

function robeGeometry() {
  const { fbm } = createNoise(77)
  const profile: [number, number][] = [
    [1.75, 0], [1.42, 0.5], [1.15, 1.5], [1.0, 2.6], [0.98, 3.4], [1.02, 3.8], [0.86, 4.12], [0.5, 4.36], [0.34, 4.55],
  ]
  const curve = new THREE.CatmullRomCurve3(profile.map(([r, y]) => new THREE.Vector3(r, y, 0)))
  const segments = 120, rows = 60
  const positions: number[] = [], indices: number[] = []
  for (let j = 0; j <= rows; j++) {
    const p = curve.getPoint(j / rows)
    const loose = 1 - (j / rows) ** 1.6
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a)
      const pleats = Math.sin(a * 17 + fbm(c * 1.5, p.y * 0.25, s * 1.5) * 9) * 0.055 + fbm(c * 3, p.y * 0.5, s * 3) * 0.2
      const r = p.x * (1 + pleats * loose)
      const tatter = j === 0 ? Math.abs(Math.sin(a * 23)) * 0.22 : 0
      positions.push(c * r * 1.1, p.y - tatter, s * r * 0.85)
    }
  }
  const stride = segments + 1
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < segments; i++) {
      const a = j * stride + i
      indices.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1)
    }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function hoodGeometry() {
  const geometry = new THREE.SphereGeometry(0.66, 48, 32, Math.PI * 0.5 + 0.72, Math.PI * 2 - 1.44)
  const position = geometry.attributes.position
  for (let i = 0; i < position.count; i++) {
    let x = position.getX(i), y = position.getY(i), z = position.getZ(i)
    const top = Math.max(0, y / 0.66)
    z -= top ** 2 * 0.16
    y += top ** 3 * 0.16
    if (y < -0.2) {
      x *= 1 + (-y - 0.2) * 0.7
      y *= 1.25
    }
    position.setXYZ(i, x * 0.95, y, z * 1.06)
  }
  geometry.computeVertexNormals()
  return geometry
}
