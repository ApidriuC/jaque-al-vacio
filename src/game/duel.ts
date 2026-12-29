import * as THREE from 'three'
import type { Square } from 'chess.js'
import type { AudioEngine } from '../audio/engine'
import type { Side } from '../scene/materials'
import { paletteAt } from '../scene/palette'
import type { PieceView } from '../scene/pieces'
import type { Stage } from '../scene/stage'
import type { Ending } from '../net/protocol'
import type { Ui } from '../ui/ui'
import { execute, toppleKing } from './finale'
import type { Hand, Table } from './hand'
import { Match, opposite, type Outcome, type Promotion } from './match'
import type { SettingsStore } from './settings'

export const DUEL_HEIGHT = 0.42

// La otra punta de una partida en línea: lo que dice la sala y cómo contestarle.
export interface Remote {
  readonly side: Side
  readonly moves: string[]
  readonly ending: Ending | null
  readonly connected: boolean
  play(ply: number, san: string): void
  finished(): void
}

export class Duel implements Table {
  onAgain: () => void = () => {}
  onExit: () => void = () => {}
  remote: Remote | null = null
  over = false
  private match = new Match()
  private ready = false

  constructor(private stage: Stage, private ui: Ui, private audio: AudioEngine, private settings: SettingsStore, private hand: Hand) {}

  isOpen() {
    const { remote } = this
    return this.ready && (!remote || (remote.connected && this.match.turn === remote.side))
  }

  side() {
    return this.match.turn
  }

  marksMoves() {
    return true
  }

  targets(square: Square) {
    return this.match.targets(square)
  }

  get canUndo() {
    return !this.remote && this.match.moveCount > 0 && !this.match.outcome
  }

  async start(moves: string[], remote: Remote | null) {
    const { stage, ui } = this
    const { rig, anim, rivals } = stage
    this.remote = remote
    this.match = new Match(moves, !remote)
    this.ready = this.over = false
    stage.setDuel(true)
    stage.world.apply(paletteAt(DUEL_HEIGHT), DUEL_HEIGHT)
    stage.fx.debris.clear()
    stage.board.clear()
    stage.pieces.load(this.match.chess)
    stage.watchCost()
    this.audio.resetCombo()
    this.hand.table = this
    for (const rival of Object.values(rivals)) {
      rival.banish()
      rival.appear(false)
    }
    rig.setGoal(this.sideShot(1.25), true)
    rig.stiffness = 1.1
    rig.setGoal(this.sideShot(1))
    ui.veil(false, 0.9)
    this.refresh()
    await anim.wait(1.1)
    await stage.pieces.dropIn()
    await anim.wait(0.3)
    await this.seat(this.match.turn)
    this.open()
  }

  stop() {
    this.ready = this.over = false
    this.remote = null
  }

  // Desde aquí se ven los dos entes frente a frente: de lado, o en diagonal si la pantalla es angosta.
  private sideShot(distance: number) {
    const { portrait } = this.stage.rig
    const position = portrait ? new THREE.Vector3(11, 17, 22) : new THREE.Vector3(17, 5.4, 2.4)
    return { position: position.multiplyScalar(distance), target: new THREE.Vector3(0, portrait ? 0.5 : 1.3, 0) }
  }

  private open() {
    this.refresh()
    const { match, remote } = this
    if (match.chess.isCheck()) {
      if (!remote) this.ui.toast(`Jaque. Las ${match.turn === 'w' ? 'blancas' : 'negras'} deben salvar a su rey.`)
      else this.ui.toast(match.turn === remote.side ? 'Estás en jaque.' : 'Tu rival está en jaque.')
    }
    this.ready = true
    this.follow()
  }

  // Pone el tablero al día con la sala: juega lo que falta, o lo rearma si quedó más de una jugada atrás.
  follow() {
    const { remote, match } = this
    if (!remote || !this.ready) return
    const { moves } = match, { ending } = remote
    const shared = Math.min(moves.length, remote.moves.length)
    const agree = moves.slice(0, shared).every((san, i) => san === remote.moves[i])
    const next = agree && remote.moves.length === shared + 1 ? match.find(remote.moves[shared]) : undefined
    const sending = agree && moves.length === shared + 1 && match.turn !== remote.side
    if (next && moves.length === shared) {
      const view = this.stage.pieces.at(next.from)!
      void this.perform(view.square, next.to, next.promotion as Promotion | undefined)
    } else if (ending) void this.finish(this.verdict(ending))
    else if (!agree || moves.length !== remote.moves.length) {
      if (!sending) void this.rearrange(new Match(remote.moves, false))
    }
  }

  private verdict({ winner, cause }: Ending): Outcome {
    const mine = winner === this.remote!.side
    if (cause === 'resign') return { winner, reason: mine ? 'Tu rival se rindió.' : 'Te rendiste.' }
    return { winner, reason: mine ? 'Tu rival abandonó la partida.' : 'Pasaste mucho tiempo sin conexión.' }
  }

  private refresh() {
    const { match } = this
    this.ui.showDuel({
      me: this.remote?.side ?? null,
      turn: match.turn,
      number: Math.floor(match.moveCount / 2) + 1,
      check: match.chess.isCheck(),
      lost: { w: match.lost('w'), b: match.lost('b') },
    })
  }

  // Quien juega toma el lugar de su ente: el suyo se vuelve sombra y el otro aparece enfrente.
  private async seat(side: Side, forced = false) {
    const { rig, anim, rivals } = this.stage
    const viewer = this.remote?.side ?? (forced || this.settings.values.turnCamera ? side : 'w')
    void rivals[viewer].fade(1, 0.75)
    const goal = viewer === 'w' ? 0 : Math.PI
    const from = rig.yaw, turning = Math.abs(from - goal) > 0.01
    void anim.wait(turning ? 0.55 : 0).then(() => rivals[opposite(viewer)].fade(0, 1.1))
    rig.stiffness = 7
    if (turning) {
      rig.yaw = 0
      const base = rig.playShot()
      await anim.run(1.5, (t) => {
        rig.yaw = from + (goal - from) * t
        const shot = rig.turned(base), swing = Math.sin(t * Math.PI)
        shot.position.multiplyScalar(1 + swing * 0.1)
        rig.setGoal(shot)
      })
    }
    rig.stiffness = 3.2
    rig.setGoal(rig.playShot())
    await anim.wait(0.15)
  }

  refreshView() {
    const { rig } = this.stage
    if (this.ready || this.over) rig.setGoal(rig.playShot())
  }

  // La opción de girar la cámara puede cambiar en el menú a mitad de un turno.
  async settleView() {
    if (!this.ready || this.remote) return
    this.ready = false
    await this.seat(this.match.turn)
    this.open()
  }

  undo() {
    this.stage.anim.cancel()
    this.match.undo()
    return this.rearrange(this.match)
  }

  private async rearrange(match: Match) {
    const { stage } = this
    this.ready = false
    this.match = match
    this.hand.deselect()
    this.ui.hidePanels()
    stage.fx.debris.clear()
    stage.board.clear()
    stage.pieces.load(match.chess)
    this.audio.place(match.lastMove?.piece ?? 'p', 0.6)
    this.markLast()
    this.refresh()
    await this.seat(match.turn)
    this.open()
  }

  private markLast() {
    const last = this.match.lastMove
    if (!last) return
    this.stage.board.mark(last.from, 'last')
    this.stage.board.mark(last.to, 'last')
  }

  play(view: PieceView, to: Square) {
    void this.resolve(view, to)
  }

  private async resolve(view: PieceView, to: Square) {
    const { match, hand, ui } = this
    const from = view.square
    this.ready = false
    hand.deselect()
    view.glowTarget = 0

    let promotion: Promotion | undefined
    if (match.promotes(from, to)) {
      const chosen = await new Promise<Promotion | null>((pick) => ui.askPromotion(pick))
      ui.hidePanels()
      this.refresh()
      if (!chosen) {
        await this.stage.pieces.settle(view)
        this.ready = true
        this.follow()
        return
      }
      promotion = chosen
    }
    await this.perform(from, to, promotion)
  }

  private async perform(from: Square, to: Square, promotion?: Promotion) {
    const { stage, match, audio, remote } = this
    const { pieces, board, rivals } = stage
    this.ready = false
    const side = match.turn, ply = match.moveCount
    const move = match.play(from, to, promotion)
    if (side === remote?.side) remote.play(ply, move.san)
    board.clear()
    this.markLast()
    if (move.captured) rivals[opposite(side)].flare(1.2)
    const rank = from[1]
    if (move.isKingsideCastle()) await pieces.castle(from, to, `h${rank}` as Square, `f${rank}` as Square)
    else if (move.isQueensideCastle()) await pieces.castle(from, to, `a${rank}` as Square, `d${rank}` as Square)
    else if (move.isEnPassant()) await pieces.captureInPassing(from, to, `${to[0]}${rank}` as Square)
    else await pieces.move(from, to, move.captured ? to : null)
    if (promotion) await pieces.promote(to, promotion)

    const { outcome } = match
    if (outcome) {
      await this.finish(outcome)
      return
    }
    if (match.chess.isCheck()) audio.check()
    this.refresh()
    await stage.anim.wait(0.4)
    await this.seat(match.turn)
    this.open()
  }

  private async finish(outcome: Outcome) {
    const { stage, match, ui, audio, remote } = this
    const { rig, anim, rivals } = stage
    this.ready = false
    this.hand.release()
    if (remote) ui.menu.dismiss()
    ui.setTraveling(true)
    if (outcome.winner) {
      const { winner } = outcome, loser = opposite(winner)
      if (!remote && !this.settings.values.turnCamera) await this.seat(winner, true)
      const king = match.chess.findPiece({ type: 'k', color: loser })[0]
      await toppleKing(stage, audio, king)
      stage.board.clear()
      await execute(stage, audio, rivals[winner], rivals[loser])
    } else {
      void rivals.w.fade(0, 1.2)
      void rivals.b.fade(0, 1.2)
      rig.stiffness = 1.6
      rig.setGoal(this.sideShot(1))
      await anim.wait(1.8)
    }
    this.over = true
    ui.showDuelEnd(outcome, remote?.side ?? null, this.onAgain, this.onExit)
    remote?.finished()
  }
}
