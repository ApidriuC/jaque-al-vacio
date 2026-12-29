import * as THREE from 'three'
import { ease } from '../anim/animator'
import { carved } from './carving'
import type { Climber } from './climber'
import type { Fx } from './fx'
import { createRockMaterial } from './materials'
import { smooth, walk } from './walk'

const POLE = 2.35
const CLOTH = { width: 1.08, height: 0.66, columns: 30, rows: 10 }
const GRIP = { x: 0.18, z: 0.34 }
const START = new THREE.Vector3(0.5, 0, -1.7)
const FACING = -0.15
const SNOW = { color: 0xf1f5fb, size: 0.22, grow: 0.7, life: 0.9, alpha: 0.6 }

function flagTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 312
  const g = canvas.getContext('2d')!
  g.fillStyle = '#b92b17'
  g.fillRect(0, 0, 512, 312)
  g.fillStyle = '#f0a238'
  g.fillRect(0, 0, 512, 34)
  g.fillRect(0, 278, 512, 34)
  g.translate(256 - 12 * 10.5, 156 - 12.4 * 10.5)
  g.scale(10.5, 10.5)
  g.fillStyle = '#fbf0dc'
  g.beginPath()
  g.arc(12, 7.3, 3.3, 0, Math.PI * 2)
  g.fill()
  g.fill(new Path2D('M8.6 10h6.8v1.500h-1.600c0 2.600 1 4.500 3 6H7.200c2-1.500 3-3.400 3-6H8.600ZM5.800 18.500h12.400v2.300H5.800Z'))
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

export class Peak {
  readonly group = new THREE.Group()
  private flag = new THREE.Group()
  private cloth: THREE.BufferGeometry
  private unfurled = 0
  private planted = false
  private time = 0

  constructor(private fx: Fx) {
    const rock = new THREE.Mesh(carved('peak'), createRockMaterial({ snow: 0.6, scale: 0.5, color: 0x625a5a }))
    rock.receiveShadow = true
    rock.renderOrder = 1

    const metal = new THREE.MeshStandardMaterial({ color: 0xc9ccd2, roughness: 0.35, metalness: 0.8 })
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.017, POLE, 10).translate(0, POLE / 2, 0), metal)
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 10).translate(0, POLE + 0.015, 0), metal)
    this.cloth = new THREE.PlaneGeometry(CLOTH.width, CLOTH.height, CLOTH.columns, CLOTH.rows)
    const cloth = new THREE.Mesh(this.cloth, new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide, roughness: 0.85 }))
    cloth.position.y = POLE - 0.05
    cloth.frustumCulled = false
    for (const part of [pole, tip, cloth]) part.castShadow = true
    this.flag.add(pole, tip, cloth)
    this.flag.rotation.y = -0.42
    this.group.add(rock, this.flag)
    this.group.visible = false
    this.wave()
  }

  arrive(climber: Climber) {
    this.planted = false
    this.unfurled = 0
    climber.root.position.copy(START)
    climber.heading = Math.atan2(-START.x, -START.z)
    climber.mood = 'guided'
    climber.snap()
    this.carry(climber)
  }

  // Lleva la bandera enrollada en la mano derecha, como un bastón.
  private carry(climber: Climber) {
    const { guide, root } = climber
    const step = Math.max(0, Math.sin(root.position.z * 7.5)) * 0.07
    guide.handR = [-0.33, 1.12 + step, 0.24]
    guide.elbowR = [-0.7, -0.5, -0.6]
    this.hold(climber, -0.33, step, 0.24)
  }

  private hold(climber: Climber, x: number, y: number, z: number) {
    climber.root.updateMatrixWorld(true)
    this.flag.position.copy(climber.root.localToWorld(new THREE.Vector3(x, y, z)))
  }

  async climbUp(climber: Climber) {
    await walk(this.fx, climber, new THREE.Vector3(), FACING, () => this.carry(climber))
  }

  async plant(climber: Climber) {
    const { anim, audio, dust, rig } = this.fx
    const { guide } = climber
    const before = structuredClone(guide)
    const mix = (a: number, b: number, t: number) => a + (b - a) * t

    // Las dos manos van pegadas al asta; solo cambia la altura y cuánto se dobla el cuerpo.
    const pose = (base: number, bend: number, blend = 1) => {
      const target = {
        hips: [0, -0.03 - bend * 0.17, -bend * 0.09], lean: [-0.06 + bend * 0.42, 0, 0], chest: [-0.05 + bend * 0.3, 0, 0], head: [mix(-0.25, 0.3, bend), 0, 0],
        handR: [GRIP.x, base + 1.13, GRIP.z], elbowR: [-0.8, -0.7, 0.1], handL: [GRIP.x, base + 0.86, GRIP.z], elbowL: [0.8, -0.8, 0.1],
      }
      for (const [part, values] of Object.entries(target) as [keyof typeof target, number[]][])
        values.forEach((value, i) => (guide[part][i] = mix(before[part][i], value, blend)))
      this.hold(climber, mix(-0.33, GRIP.x, blend), base, mix(0.24, GRIP.z, blend))
    }

    await anim.run(0.75, (t) => pose(0.42 * t, 0, t))
    await anim.wait(0.12)
    await anim.run(0.2, (t) => pose(mix(0.42, -0.2, t), t), (t) => t * t)
    dust.burst(this.flag.position.clone().setY(0.03), 26, 1.5, 1.5, SNOW)
    audio.place('r', 1.1)
    audio.boot(1)
    rig.shake(0.4)
    void anim.run(1.5, (t) => (this.unfurled = t), ease.outQuint)
    await anim.wait(0.16)
    await anim.run(0.22, (t) => pose(-0.2 - 0.07 * t, 1 - 0.25 * Math.sin(t * Math.PI)))
    dust.burst(this.flag.position.clone().setY(0.03), 10, 0.9, 0.8, SNOW)
    audio.boot(0.8)

    Object.assign(before, structuredClone(guide))
    this.time = 0
    await anim.run(0.8, (t) => this.celebrate(climber, before, t))
    this.planted = true
  }

  // Una mano en el asta y el otro puño en alto.
  private celebrate(climber: Climber, from = climber.guide, blend = 1) {
    const { guide } = climber
    const pump = Math.sin(this.time * 4.4), breath = Math.sin(this.time * 1.7)
    const target = {
      hips: [0.02, -0.025 - (1 - Math.max(0, pump)) * 0.018, 0], lean: [-0.03, 0, -0.03], chest: [-0.08 + breath * 0.02, 0.12, 0.05], head: [-0.2, 0.18 + breath * 0.05, 0],
      handR: [-0.33, 1.85 + pump * 0.06, 0.06], elbowR: [-1, -0.2, 0.5], handL: [GRIP.x, 1.22, GRIP.z], elbowL: [0.9, -0.7, -0.1],
    }
    for (const [part, values] of Object.entries(target) as [keyof typeof target, number[]][])
      values.forEach((value, i) => (guide[part][i] = from[part][i] + (value - from[part][i]) * smooth(blend)))
  }

  update(dt: number, climber: Climber) {
    if (!this.group.visible) return
    this.time += dt
    if (this.planted) this.celebrate(climber)
    this.wave()
  }

  // Enrollada cuelga del asta; al abrirse, la onda viaja hacia la punta y crece con la distancia.
  private wave() {
    const { width, height, columns, rows } = CLOTH
    const positions = this.cloth.attributes.position as THREE.BufferAttribute
    const open = this.unfurled, t = this.time * 7
    for (let j = 0, i = 0; j <= rows; j++)
      for (let k = 0; k <= columns; k++, i++) {
        const u = k / columns, v = j / rows
        const ripple = Math.sin(u * 8.5 - t + v * 0.9) * 0.085 + Math.sin(u * 15 - t * 1.6 - v * 2) * 0.026
        const furl = Math.sin(u * 40) * 0.02 * (1 - open)
        positions.setXYZ(
          i,
          0.014 + u * width * (0.05 + 0.9 * open),
          -v * height * (0.75 + 0.25 * open) - u * (0.5 * (1 - open) + 0.05) + Math.sin(u * 5 - t * 0.8) * 0.02 * u * open,
          ripple * u ** 0.7 * open + furl,
        )
      }
    positions.needsUpdate = true
    this.cloth.computeVertexNormals()
  }
}
