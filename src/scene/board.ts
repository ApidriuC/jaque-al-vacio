import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Square } from 'chess.js'
import { createRockMaterial, createTileMaterial } from './materials'

export const squareToWorld = (square: Square, y = 0) =>
  new THREE.Vector3(square.charCodeAt(0) - 97 - 3.5, y, 4.5 - Number(square[1]))

export function worldToSquare(point: THREE.Vector3): Square | null {
  const file = Math.floor(point.x + 4), rank = Math.floor(4 - point.z)
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null
  return `${String.fromCharCode(97 + file)}${rank + 1}` as Square
}

type MarkKind = 'selected' | 'move' | 'capture' | 'last' | 'threat' | 'whisper' | 'hover' | 'premove'

const MARK_COLOR: Record<MarkKind, number> = {
  selected: 0xffc35c,
  move: 0xffd98a,
  capture: 0xff6a3d,
  last: 0xe8b65a,
  threat: 0xff3b30,
  whisper: 0x7fe3ff,
  hover: 0xffb040,
  premove: 0x5b8cff,
}

export class Board {
  readonly group = new THREE.Group()
  private textures = createMarkTextures()
  private marks: { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; kind: MarkKind; base: number }[] = []
  private plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  private time = 0
  private hovered: Square | null = null
  private farLabels = coordinates(true)

  constructor() {
    const tile = new RoundedBoxGeometry(0.985, 0.24, 0.985, 2, 0.022)
    for (const light of [true, false]) {
      const tiles = new THREE.InstancedMesh(tile, createTileMaterial(light), 32)
      let n = 0
      for (let x = 0; x < 8; x++)
        for (let z = 0; z < 8; z++) {
          if (((x + z) % 2 === 0) !== light) continue
          tiles.setMatrixAt(n++, new THREE.Matrix4().setPosition(x - 3.5, -0.12, z - 3.5))
        }
      tiles.receiveShadow = true
      this.group.add(tiles)
    }

    const frameMaterial = createRockMaterial({ snow: -0.1, scale: 1.9, color: 0x5d5650 })
    const rails = [0, 1, 2, 3].map((i) =>
      new RoundedBoxGeometry(i % 2 ? 8.02 : 9.34, 0.62, 0.66, 4, 0.06).translate(0, -0.27, 4.34).rotateY((i * Math.PI) / 2))
    const bed = new THREE.BoxGeometry(8.4, 0.5, 8.4).translate(0, -0.44, 0).toNonIndexed()
    const frame = new THREE.Mesh(mergeGeometries([...rails, bed])!, frameMaterial)
    frame.castShadow = frame.receiveShadow = true
    this.farLabels.visible = false
    this.group.add(frame, coordinates(false), this.farLabels)
  }

  mark(square: Square, kind: MarkKind) {
    const material = new THREE.MeshBasicMaterial({
      map: this.textures[kind === 'last' || kind === 'selected' || kind === 'hover' || kind === 'premove' ? 'fill' : kind === 'move' ? 'dot' : kind === 'threat' ? 'threat' : 'ring'],
      color: MARK_COLOR[kind],
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      opacity: 0,
    })
    const mesh = new THREE.Mesh(this.plane, material)
    mesh.position.copy(squareToWorld(square, 0.006 + this.marks.length * 0.0001))
    mesh.renderOrder = 5
    this.group.add(mesh)
    this.marks.push({ mesh, kind, base: { selected: 0.62, move: 0.95, capture: 1, last: 0.3, threat: 0.6, whisper: 1, hover: 0.95, premove: 0.72 }[kind] })
  }

  setDuel(duel: boolean) {
    this.farLabels.visible = duel
  }

  hover(square: Square | null) {
    if (this.hovered === square) return
    this.hovered = square
    this.clear('hover')
    if (square) this.mark(square, 'hover')
  }

  clear(...kinds: MarkKind[]) {
    this.marks = this.marks.filter((mark) => {
      if (kinds.length && !kinds.includes(mark.kind)) return true
      this.group.remove(mark.mesh)
      mark.mesh.material.dispose()
      return false
    })
  }

  update(dt: number) {
    this.time += dt
    for (const { mesh, kind, base } of this.marks) {
      const pulse = kind === 'whisper' || kind === 'capture' ? 0.75 + Math.sin(this.time * 4.5) * 0.25 : 1
      mesh.material.opacity += (base * pulse - mesh.material.opacity) * Math.min(1, dt * 12)
    }
  }
}

function canvasTexture(size: number, draw: (c: CanvasRenderingContext2D, size: number) => void, columns = 1) {
  const canvas = document.createElement('canvas')
  canvas.width = size * columns
  canvas.height = size
  draw(canvas.getContext('2d')!, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

function coordinates(fromBlack: boolean) {
  const symbols = [...'abcdefgh87654321']
  const texture = canvasTexture(128, (c, s) => {
    c.font = '600 84px "Barlow Condensed", sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    symbols.forEach((symbol, i) => {
      const x = s * (i + 0.5)
      c.fillStyle = 'rgba(12,8,6,0.8)'
      c.fillText(symbol, x - 2, s / 2 - 2)
      c.fillStyle = '#e6c58c'
      c.fillText(symbol, x, s / 2 + 2)
    })
  }, symbols.length)
  const labels = symbols.map((_, i) => {
    const label = new THREE.PlaneGeometry(0.4, 0.4).rotateX(-Math.PI / 2)
    const uv = label.attributes.uv
    for (let v = 0; v < uv.count; v++) uv.setX(v, (uv.getX(v) + i) / symbols.length)
    if (fromBlack) label.rotateY(Math.PI)
    const side = fromBlack ? -4.34 : 4.34
    return i < 8 ? label.translate(i - 3.5, 0.046, side) : label.translate(-side, 0.046, i - 11.5)
  })
  return new THREE.Mesh(
    mergeGeometries(labels)!,
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
  )
}

function createMarkTextures() {
  return {
    fill: canvasTexture(128, (c, s) => {
      const g = c.createRadialGradient(s / 2, s / 2, s * 0.1, s / 2, s / 2, s * 0.72)
      g.addColorStop(0, 'rgba(255,255,255,0.45)')
      g.addColorStop(1, 'rgba(255,255,255,1)')
      c.fillStyle = g
      c.beginPath()
      c.roundRect(5, 5, s - 10, s - 10, 8)
      c.fill()
    }),
    dot: canvasTexture(128, (c, s) => {
      const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s * 0.3)
      g.addColorStop(0, 'rgba(255,255,255,1)')
      g.addColorStop(0.42, 'rgba(255,255,255,0.95)')
      g.addColorStop(0.5, 'rgba(255,255,255,0.35)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      c.fillStyle = g
      c.fillRect(0, 0, s, s)
    }),
    ring: canvasTexture(128, (c, s) => {
      c.strokeStyle = '#fff'
      c.lineWidth = 8
      c.shadowColor = '#fff'
      c.shadowBlur = 9
      c.beginPath()
      c.arc(s / 2, s / 2, s * 0.4, 0, Math.PI * 2)
      c.stroke()
    }),
    threat: canvasTexture(128, (c, s) => {
      c.beginPath()
      c.roundRect(6, 6, s - 12, s - 12, 8)
      c.clip()
      c.fillStyle = 'rgba(255,255,255,0.3)'
      c.fillRect(0, 0, s, s)
      c.strokeStyle = 'rgba(255,255,255,0.9)'
      c.lineWidth = 7
      for (let i = -s; i < s; i += 24) {
        c.beginPath()
        c.moveTo(i, s)
        c.lineTo(i + s, 0)
        c.stroke()
      }
    }),
  }
}
