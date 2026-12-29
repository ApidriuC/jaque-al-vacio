import * as THREE from 'three'
import { damp } from '../anim/animator'

export interface Shot {
  position: THREE.Vector3
  target: THREE.Vector3
}

interface Inset {
  top: number
  right: number
  bottom: number
  left: number
}

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(48, 1, 0.1, 1200)
  readonly goal: Shot = { position: new THREE.Vector3(), target: new THREE.Vector3() }
  readonly pointer = new THREE.Vector2()
  stiffness = 3.2
  portrait = false
  overhead = false
  compact = false
  duel = false
  yaw = 0
  private zoom = 1
  private width = 1
  private height = 1
  private target = new THREE.Vector3()
  private position = new THREE.Vector3()
  private trauma = 0
  private time = 0
  steadiness = 1
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1

  resize(width: number, height: number) {
    this.width = width
    this.height = height
    const aspect = width / height
    this.portrait = aspect < 0.95
    this.compact = !this.portrait && height < 500
    this.camera.aspect = aspect
    this.camera.fov = this.portrait ? 46 : 49
    this.camera.updateProjectionMatrix()
  }

  playShot(): Shot {
    const { position, target } = this.turned(this.frontShot())
    return { position: position.sub(target).multiplyScalar(this.zoom).add(target), target }
  }

  zoomBy(factor: number) {
    this.zoom = THREE.MathUtils.clamp(this.zoom * factor, 0.75, 1.7)
  }

  // Gira un plano alrededor del tablero hasta el lado desde el que se está jugando.
  turned({ position, target }: Shot): Shot {
    const up = new THREE.Vector3(0, 1, 0)
    return { position: position.clone().applyAxisAngle(up, this.yaw), target: target.clone().applyAxisAngle(up, this.yaw) }
  }

  private frontShot(): Shot {
    const boardCorners = [-1, 1].flatMap((x) => [
      new THREE.Vector3(x * 4.67, 0, 4.67),
      new THREE.Vector3(x * 4.67, 0, -4.67),
      new THREE.Vector3(x * 4, 1.9, -3.5),
    ])
    if (this.overhead) {
      if (this.portrait) return this.frame(boardCorners, 84, { top: 130, right: 8, bottom: this.duel ? 190 : 150, left: 8 })
      if (this.compact) return this.frame(boardCorners, 84, { top: 8, right: 8, bottom: 8, left: 150 })
      return this.frame([...boardCorners, new THREE.Vector3(this.duel ? 0 : 7.4, 0, 1.7)], 82, { top: 24, right: 24, bottom: 24, left: this.duel ? this.column() : 60 })
    }
    if (this.portrait) {
      const pitch = THREE.MathUtils.clamp(THREE.MathUtils.mapLinear(this.camera.aspect, 0.55, 0.9, 58, 42), 42, 58)
      const climber = this.duel ? [] : [new THREE.Vector3(0.4, -0.3, 7.6), new THREE.Vector3(0.4, 1.6, 6.75)]
      const points = pitch < 52 ? [...boardCorners, ...climber, new THREE.Vector3(0, 4.9, -8.7)] : [...boardCorners, ...climber]
      return this.frame(points, pitch, { top: pitch < 52 ? 24 : 150, right: 6, bottom: this.duel ? 190 : 96, left: 6 })
    }
    if (this.compact) {
      return this.frame([...boardCorners, new THREE.Vector3(this.duel ? 4.67 : 8.1, -0.25, 1.7)], 50, { top: 6, right: 10, bottom: 8, left: Math.min(168, this.width * 0.23) })
    }
    const points = [...boardCorners, new THREE.Vector3(this.duel ? 4.67 : 8.2, -0.25, 1.7), new THREE.Vector3(0, 5.1, -8.7)]
    return this.frame(points, 28, { top: 16, right: 24, bottom: 56, left: this.duel ? this.column() : 36 })
  }

  // Lo que ocupan los datos del duelo a la izquierda. En una pantalla ancha ya sobra ese espacio.
  private column() {
    return THREE.MathUtils.clamp(270 - (this.width - this.height * 1.5), 36, 270)
  }

  // Acerca y centra la cámara hasta que los puntos llenen el área libre de la pantalla.
  private frame(points: THREE.Vector3[], pitchDegrees: number, inset: Inset): Shot {
    const pitch = THREE.MathUtils.degToRad(pitchDegrees)
    const back = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch))
    const up = new THREE.Vector3(0, Math.cos(pitch), -Math.sin(pitch))
    const halfHeight = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    const probe = this.camera.clone()
    const target = new THREE.Vector3()
    let distance = 16
    const free = {
      width: 2 - (2 * (inset.left + inset.right)) / this.width,
      height: 2 - (2 * (inset.top + inset.bottom)) / this.height,
      x: (inset.left - inset.right) / this.width,
      y: (inset.bottom - inset.top) / this.height,
    }
    const box = new THREE.Box3()
    for (let i = 0; i < 24; i++) {
      probe.position.copy(target).addScaledVector(back, distance)
      probe.lookAt(target)
      probe.updateMatrixWorld()
      box.setFromPoints(points.map((p) => p.clone().project(probe)))
      const fill = Math.max((box.max.x - box.min.x) / free.width, (box.max.y - box.min.y) / free.height)
      target.x += ((box.min.x + box.max.x) / 2 - free.x) * distance * halfHeight * this.camera.aspect * 0.8
      target.addScaledVector(up, ((box.min.y + box.max.y) / 2 - free.y) * distance * halfHeight * 0.8)
      distance *= 1 + (fill - 1) * 0.7
    }
    return { position: target.clone().addScaledVector(back, distance), target }
  }

  setGoal(shot: Shot, snap = false) {
    this.goal.position.copy(shot.position)
    this.goal.target.copy(shot.target)
    if (snap) {
      this.position.copy(shot.position)
      this.target.copy(shot.target)
    }
  }

  shake(amount: number) {
    this.trauma = Math.min(1, this.trauma + amount * this.calm * this.steadiness)
  }

  update(dt: number) {
    this.time += dt
    const k = this.stiffness
    for (const axis of ['x', 'y', 'z'] as const) {
      this.position[axis] = damp(this.position[axis], this.goal.position[axis], k, dt)
      this.target[axis] = damp(this.target[axis], this.goal.target[axis], k, dt)
    }
    this.trauma = Math.max(0, this.trauma - dt * 1.5)
    const s = this.trauma ** 2, t = this.time * 38
    const { camera } = this
    camera.position.copy(this.position)
    camera.position.x += this.pointer.x * 0.35 * Math.cos(this.yaw) + Math.sin(t * 1.1) * s * 0.28
    camera.position.y += -this.pointer.y * 0.2 + Math.sin(t * 1.37 + 2) * s * 0.28
    camera.position.z += Math.sin(t * 0.93 + 4) * s * 0.18
    camera.lookAt(this.target)
    camera.rotateZ(Math.sin(t * 0.8 + 1) * s * 0.035)
  }
}
