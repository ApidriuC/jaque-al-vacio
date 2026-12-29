import * as THREE from 'three'
import { Animator } from '../anim/animator'
import type { AudioEngine } from '../audio/engine'
import type { Graphics } from '../game/settings'
import type { Side } from './materials'
import { Ascent } from './ascent'
import { Board } from './board'
import { Climber } from './climber'
import { Debris } from './debris'
import type { Fx } from './fx'
import { Ledge } from './ledge'
import { Lens } from './lens'
import { Particles } from './particles'
import { Peak } from './peak'
import { PieceSet } from './pieces'
import { CameraRig } from './rig'
import { Rival } from './rival'
import { Scythe } from './scythe'
import { World } from './world'

const BOARD_REACH = 4.5
export const EXPOSURE = 0.92
const SNOW_EXPOSURE = 0.74

export class Stage {
  readonly scene = new THREE.Scene()
  readonly renderer: THREE.WebGLRenderer
  readonly rig = new CameraRig()
  readonly anim = new Animator()
  readonly fx: Fx
  readonly world: World
  readonly board = new Board()
  readonly pieces: PieceSet
  readonly ledge: Ledge
  readonly climber = new Climber()
  readonly rivals: Record<Side, Rival>
  private gaze = new THREE.PointLight(0xffffff, 0, 14, 1.6)
  readonly scythes: Record<Side, Scythe> = { w: new Scythe(), b: new Scythe() }
  readonly rope: THREE.Mesh
  readonly ascent: Ascent
  readonly peak: Peak
  readonly ledgeHome = new THREE.Vector3()
  private lens: Lens
  private readonly touch = matchMedia('(pointer: coarse)').matches
  private pixelRatio = Math.min(devicePixelRatio, 2)
  private graphics: Graphics = 'auto'
  paused = false
  private framesToProbe = 40
  private probeInterval = 90
  private slowProbes = 0
  private playDistance = 1
  private pixel = new Uint8Array(4)

  constructor(canvas: HTMLCanvasElement, audio: AudioEngine) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = EXPOSURE
    this.renderer.shadowMap.enabled = true

    this.fx = {
      anim: this.anim,
      audio,
      rig: this.rig,
      debris: new Debris(),
      dust: new Particles(false),
      sparks: new Particles(true),
    }
    this.world = new World(this.scene, this.renderer)
    this.pieces = new PieceSet(this.fx)
    this.ledge = new Ledge(this.fx)
    this.rivals = { b: new Rival(this.fx, 'b'), w: new Rival(this.fx, 'w') }
    this.ascent = new Ascent(this.fx)
    this.peak = new Peak(this.fx)

    this.rope = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 1, 8).translate(0, 0.5, 0),
      new THREE.MeshStandardMaterial({ color: 0xe0b04c, roughness: 0.8 }),
    )
    this.rope.visible = false

    this.scene.add(
      this.board.group, this.pieces.group, this.ledge.group, this.rivals.b.group, this.rivals.w.group, this.rivals.b.looseCrown, this.rivals.w.looseCrown, this.gaze,
      this.fx.debris.group, this.fx.dust.points, this.fx.sparks.points, this.rope, this.ascent.group, this.peak.group, ...this.fx.debris.createKeepers(),
    )
    this.climber.attachTo(this.scene)
    this.scene.add(this.scythes.w.group, this.scythes.b.group)

    if (this.touch) this.world.sun.shadow.mapSize.set(1024, 1024)
    this.lens = new Lens(this.renderer, this.touch ? 2 : 4)
    this.resize()
    new ResizeObserver(() => {
      this.resize()
      this.onResize()
    }).observe(canvas)
    canvas.addEventListener('webglcontextrestored', () => location.reload())
  }

  onResize: () => void = () => {}

  get rival() {
    return this.rivals.b
  }

  setDuel(duel: boolean) {
    this.setPeak(false)
    this.climber.root.visible = this.ledge.group.visible = !duel
    this.rope.visible = false
    this.world.setDuel(duel)
    this.board.setDuel(duel)
    this.rig.duel = duel
    this.rig.yaw = 0
    this.rivals.w.banish()
    this.scythes.w.hide()
    this.scythes.b.hide()
    this.placeLedge()
  }

  setPeak(peak: boolean) {
    this.peak.group.visible = peak
    this.board.group.visible = this.ledge.group.visible = !peak
    this.world.showArena(!peak)
    this.renderer.toneMappingExposure = peak ? SNOW_EXPOSURE : EXPOSURE
    if (peak) this.rival.banish()
  }

  get viewport() {
    return this.renderer.domElement.getBoundingClientRect()
  }

  resize() {
    const width = this.viewport.width || 1, height = this.viewport.height || 1
    this.renderer.setPixelRatio(this.pixelRatio)
    this.renderer.setSize(width, height, false)
    const buffer = this.renderer.getDrawingBufferSize(new THREE.Vector2())
    this.lens.setSize(buffer.x, buffer.y)
    this.rig.resize(width, height)
    const pixels = height * this.pixelRatio
    this.world.snow.setPixelHeight(pixels)
    this.fx.dust.setPixelHeight(pixels)
    this.fx.sparks.setPixelHeight(pixels)
    this.placeLedge()
    this.playDistance = this.rig.playShot().position.length() - BOARD_REACH
    this.chooseDetail()
  }

  // A mitad de una trepada no se mueve: los agarres de la pared ya quedaron fijos.
  private placeLedge() {
    if (this.ascent.group.visible) return
    const before = this.ledgeHome.clone()
    if (this.rig.portrait) this.ledgeHome.set(0.4, -0.3, 6.75)
    else this.ledgeHome.set(6.72, -0.25, 1.7)
    this.ledge.group.position.copy(this.ledgeHome)
    if (before.equals(this.ledgeHome) || this.peak.group.visible) return
    this.climber.root.position.add(this.ledgeHome).sub(before)
    this.climber.heading = this.headingToBoard()
  }

  headingToBoard() {
    return Math.atan2(-this.ledgeHome.x, -this.ledgeHome.z - 1.5)
  }

  stretchRope(from: THREE.Vector3, to: THREE.Vector3) {
    const along = to.clone().sub(from)
    this.rope.visible = true
    this.rope.position.copy(from)
    this.rope.scale.y = along.length()
    this.rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize())
  }

  setGraphics(graphics: Graphics) {
    if (graphics === this.graphics) return
    this.graphics = graphics
    this.pixelRatio = Math.min(devicePixelRatio, graphics === 'saver' ? 1 : 2)
    this.lens.glow = true
    this.slowProbes = 0
    this.resize()
    this.watchCost()
  }

  update(realDt: number) {
    if (this.paused) {
      this.world.update(realDt, this.rig.camera)
      return
    }
    this.anim.update(realDt * this.anim.timeScale)
    const dt = realDt * this.anim.timeScale
    this.pieces.update(dt)
    this.ledge.update(dt)
    this.peak.update(dt, this.climber)
    this.climber.update(dt)
    this.updateRivals(dt)
    this.fx.debris.update(dt)
    this.fx.dust.update(dt)
    this.fx.sparks.update(dt)
    this.board.update(realDt)
    this.rig.update(realDt)
    this.world.update(dt, this.rig.camera)
    this.chooseDetail()
  }

  // Una sola luz para los dos entes: alumbra desde los ojos del que más se nota.
  private updateRivals(dt: number) {
    const { w, b } = this.rivals
    w.update(dt)
    b.update(dt)
    const bright = w.glow > b.glow ? w : b
    this.gaze.color.copy(bright.tint)
    this.gaze.intensity = bright.glow
    const { x, y, z } = bright.group.position
    this.gaze.position.set(x, y + 4.55, z - Math.sign(bright.home.z) * 1.6)
  }

  private chooseDetail() {
    const { camera } = this.rig
    const focal = this.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
    const nearest = Math.max(1, camera.position.length() - BOARD_REACH)
    this.pieces.setDensity(focal / nearest, focal / this.playDistance)
  }

  // Dibuja una vez todo lo que puede aparecer, para que nada se suba a la tarjeta gráfica a mitad de partida.
  async warmUp() {
    await this.lens.warmUp(this.scene, this.rig.camera)
    const shapes = this.pieces.everyShape()
    this.scene.add(shapes)
    const hidden: THREE.Object3D[] = [], culled: THREE.Object3D[] = []
    this.scene.traverse((object) => {
      if (!object.visible) hidden.push(object)
      if (object.frustumCulled) culled.push(object)
      object.visible = true
      object.frustumCulled = false
    })
    this.lens.render(this.scene, this.rig.camera)
    this.flushGpu()
    for (const object of hidden) object.visible = false
    for (const object of culled) object.frustumCulled = true
    this.scene.remove(shapes)
  }

  watchCost() {
    this.framesToProbe = 40
    this.probeInterval = 90
  }

  // Mide lo que cuesta un cuadro en la GPU y baja la resolución si no alcanza. Si va sobrado, mide cada vez menos.
  render() {
    const probing = this.graphics === 'auto' && --this.framesToProbe === 0
    if (!probing) {
      this.lens.render(this.scene, this.rig.camera)
      return
    }
    this.flushGpu()
    const start = performance.now()
    this.lens.render(this.scene, this.rig.camera)
    this.flushGpu()
    const slow = performance.now() - start > 19
    this.slowProbes = slow ? this.slowProbes + 1 : 0
    this.probeInterval = slow ? 90 : Math.min(1800, this.probeInterval * 2)
    this.framesToProbe = slow ? 12 : this.probeInterval
    if (this.slowProbes >= 3 && this.pixelRatio > 0.7) {
      this.slowProbes = 0
      this.pixelRatio = Math.max(0.7, this.pixelRatio * 0.82)
      this.lens.glow = this.pixelRatio > 0.75
      this.resize()
    }
  }

  private flushGpu() {
    const gl = this.renderer.getContext()
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pixel)
  }
}
