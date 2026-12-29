import * as THREE from 'three'
import type { Square } from 'chess.js'
import type { AudioEngine } from '../audio/engine'
import { squareToWorld, worldToSquare } from '../scene/board'
import type { Side } from '../scene/materials'
import type { PieceView } from '../scene/pieces'
import type { Stage } from '../scene/stage'
import type { Ui } from '../ui/ui'

export interface Table {
  isOpen(): boolean
  side(): Side
  marksMoves(): boolean
  targets(square: Square): { to: Square; capture: boolean }[]
  play(view: PieceView, to: Square): void
}

export class Hand {
  table: Table | null = null
  private selected: PieceView | null = null
  private drag: { view: PieceView; moved: boolean; x: number; y: number; target: THREE.Vector3 } | null = null
  private raycaster = new THREE.Raycaster()
  private boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

  constructor(private stage: Stage, private ui: Ui, private audio: AudioEngine) {
    stage.renderer.domElement.addEventListener('pointerdown', (e) => this.onPointerDown(e))
    addEventListener('pointermove', (e) => this.onPointerMove(e))
    addEventListener('pointerup', (e) => this.onPointerUp(e))
    addEventListener('pointercancel', () => this.release())
  }

  private get active() {
    return this.table?.isOpen() ? this.table : null
  }

  private setPointer(event: PointerEvent) {
    const { left, top, width, height } = this.stage.viewport
    const p = new THREE.Vector2(((event.clientX - left) / width) * 2 - 1, -((event.clientY - top) / height) * 2 + 1)
    if (event.pointerType === 'mouse') this.stage.rig.pointer.copy(p)
    this.raycaster.setFromCamera(p, this.stage.rig.camera)
  }

  private pick(ignored?: PieceView): { view: PieceView | null; square: Square | null } {
    const hit = this.raycaster
      .intersectObjects(this.stage.pieces.proxies, false)
      .find((h) => h.object.userData.view !== ignored)
    const point = this.raycaster.ray.intersectPlane(this.boardPlane, new THREE.Vector3())
    return {
      view: (hit?.object.userData.view as PieceView | undefined) ?? null,
      square: point ? worldToSquare(point) : null,
    }
  }

  // Perdona toques imprecisos: busca la casilla candidata más cercana al dedo en píxeles.
  private nearest(event: PointerEvent, squares: Square[], height: number) {
    const { left, top, width, height: viewHeight } = this.stage.viewport
    let best: Square | undefined
    let bestDistance = event.pointerType === 'mouse' ? 10 : 26
    for (const square of squares) {
      const p = squareToWorld(square, height).project(this.stage.rig.camera)
      const distance = Math.hypot(left + ((p.x + 1) / 2) * width - event.clientX, top + ((1 - p.y) / 2) * viewHeight - event.clientY)
      if (distance < bestDistance) [best, bestDistance] = [square, distance]
    }
    return best
  }

  private onPointerDown(event: PointerEvent) {
    const table = this.active
    if (!table || event.button !== 0 || !event.isPrimary) return
    this.setPointer(event)
    const side = table.side()
    const picked = this.pick()
    let { view } = picked

    if (this.selected) {
      const targets = table.targets(this.selected.square).map((t) => t.to)
      const chosen =
        [view?.square, picked.square].find((s) => s && targets.includes(s)) ??
        (view?.side === side ? undefined : this.nearest(event, targets, 0))
      if (chosen && view !== this.selected) {
        table.play(this.selected, chosen)
        return
      }
    }
    if (view?.side !== side) {
      const mine = this.stage.pieces.all.filter((p) => p.side === side).map((p) => p.square)
      const close = this.nearest(event, mine, 0.45)
      if (close) view = this.stage.pieces.at(close)!
    }
    if (view?.side === side) {
      if (view !== this.selected) this.select(table, view)
      if (this.selected) {
        this.drag = { view, moved: false, x: event.clientX, y: event.clientY, target: view.root.position.clone() }
      }
      return
    }
    this.deselect()
  }

  private onPointerMove(event: PointerEvent) {
    if (!event.isPrimary || (event.target !== this.stage.renderer.domElement && !this.drag)) return
    this.setPointer(event)
    const table = this.active
    if (!table) return
    if (this.drag) {
      const distance = Math.hypot(event.clientX - this.drag.x, event.clientY - this.drag.y)
      if (distance > 9) this.drag.moved = true
      this.raycaster.ray.intersectPlane(this.boardPlane, this.drag.target)
      this.drag.target.setY(0.4).clamp(new THREE.Vector3(-4.4, 0.4, -4.4), new THREE.Vector3(4.4, 0.4, 4.4))
      if (!this.drag.moved) return
      this.setCursor('grabbing')
      this.stage.board.hover(this.dropSquare(table, event, this.drag.view) ?? null)
      return
    }
    const { view } = this.pick()
    const hovering = view?.side === table.side()
    this.setCursor(hovering ? 'grab' : '')
    for (const piece of this.stage.pieces.all) {
      piece.glowTarget = piece === this.selected ? 1 : piece === view && hovering ? 0.45 : 0
    }
  }

  private onPointerUp(event: PointerEvent) {
    const { drag, active: table } = this
    this.drag = null
    if (!drag?.moved || !table) return
    this.setCursor('')
    this.setPointer(event)
    this.stage.board.hover(null)
    const chosen = this.dropSquare(table, event, drag.view)
    if (chosen) table.play(drag.view, chosen)
    else void this.stage.pieces.settle(drag.view)
  }

  private dropSquare(table: Table, event: PointerEvent, carried: PieceView) {
    const { view, square } = this.pick(carried)
    const targets = table.targets(carried.square).map((t) => t.to)
    if (square === carried.square) return undefined
    return [square, view?.square].find((s): s is Square => !!s && targets.includes(s)) ?? this.nearest(event, targets, 0)
  }

  private setCursor(cursor: '' | 'grab' | 'grabbing') {
    this.stage.renderer.domElement.dataset.cursor = cursor
  }

  private select(table: Table, view: PieceView) {
    const targets = table.targets(view.square)
    this.deselect()
    if (!targets.length) {
      this.audio.denied()
      this.ui.toast('Esa pieza no se puede mover.')
      return
    }
    this.selected = view
    view.glowTarget = 1
    this.audio.lift(view.type)
    this.stage.board.mark(view.square, 'selected')
    if (!table.marksMoves()) return
    for (const { to, capture } of targets) this.stage.board.mark(to, capture ? 'capture' : 'move')
  }

  deselect() {
    if (this.selected) this.selected.glowTarget = 0
    this.selected = null
    this.drag = null
    this.stage.board.clear('selected', 'move', 'capture')
  }

  // Suelta lo que haya en la mano y devuelve la ficha a su casilla.
  release() {
    this.setCursor('')
    this.stage.board.hover(null)
    if (this.drag?.moved) void this.stage.pieces.settle(this.drag.view)
    this.deselect()
  }

  update(dt: number) {
    if (this.drag?.moved && this.active) this.drag.view.root.position.lerp(this.drag.target, 1 - Math.exp(-dt * 20))
  }
}
