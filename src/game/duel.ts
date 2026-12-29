import * as THREE from 'three'
import type { Square } from 'chess.js'
import type { AudioEngine } from '../audio/engine'
import type { Side } from '../scene/materials'
import { paletteAt } from '../scene/palette'
import type { PieceView } from '../scene/pieces'
import type { Stage } from '../scene/stage'
import { canMate, runClock, stopClock, timeLeft, type Clock } from '../net/clock'
import type { Ending } from '../net/protocol'
import type { Ui } from '../ui/ui'
import { execute, standOff, toppleKing, truceShot } from './finale'
import type { Hand, Table } from './hand'
import { Match, opposite, type Outcome, type Promotion } from './match'
import type { SettingsStore } from './settings'

export const DUEL_HEIGHT = 0.42
const HURRY_MS = 20_000
const SIDE_NAME: Record<Side, string> = { w: 'blancas', b: 'negras' }

// La otra punta de una partida en línea: lo que dice la sala y cómo contestarle.
export interface Remote {
  readonly side: Side
  readonly moves: string[]
  readonly ending: Ending | null
  readonly connected: boolean
  readonly clock: Clock | null
  play(ply: number, san: string): void
  finished(): void
}

export class Duel implements Table {
  onAgain: () => void = () => {}
  onExit: () => void = () => {}
  remote: Remote | null = null
  over = false
  private truce = false
  private match = new Match()
  private ready = false
  private live = false
  private framed = false
  private viewing: number | null = null
  private premove: { from: Square; to: Square } | null = null
  private explained = false
  private ownClock: Clock | null = null
  private cancelChoice: (() => void) | null = null

  constructor(private stage: Stage, private ui: Ui, private audio: AudioEngine, private settings: SettingsStore, private hand: Hand) {}

  // En línea también se puede tocar el tablero mientras juega el rival: lo que se elija queda anticipado.
  isOpen() {
    const { remote } = this
    if (!this.live || this.viewing !== null || this.cancelChoice) return false
    return remote ? remote.connected && !remote.ending : this.ready
  }

  private get mayMove() {
    return this.ready && (!this.remote || this.match.turn === this.remote.side)
  }

  side() {
    return this.remote?.side ?? this.match.turn
  }

  marksMoves() {
    return true
  }

  targets(square: Square) {
    return this.mayMove ? this.match.targets(square) : this.match.premoves(square)
  }

  get canUndo() {
    return !this.remote && this.match.moveCount > 0 && !this.match.outcome
  }

  private get clock() {
    return this.remote ? this.remote.clock : this.ownClock
  }

  get hurried() {
    const { clock, remote } = this
    return this.live && !!clock?.turn && (!remote || clock.turn === remote.side) && timeLeft(clock, clock.turn) < HURRY_MS
  }

  async start(moves: string[], remote: Remote | null, clock: Clock | null = null) {
    const { stage, ui } = this
    const { rig, anim, rivals } = stage
    this.stop()
    this.remote = remote
    this.ownClock = clock
    this.match = new Match(moves, !remote)
    if (!remote) {
      Match.saveClock(clock)
      ui.setDeal(null, true)
    }
    if (!this.clock) ui.setClocks(null)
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
    this.ready = this.live = this.framed = this.over = this.truce = false
    this.viewing = this.premove = this.cancelChoice = this.ownClock = null
    this.remote = null
  }

  pause() {
    if (this.ownClock) stopClock(this.ownClock)
  }

  resume() {
    if (this.cancelChoice) this.startClock()
    else void this.settleView()
  }

  // La primera jugada de cada uno no gasta tiempo, igual que en las salas.
  private startClock() {
    const { ownClock, match } = this
    if (ownClock && match.moveCount > 1) runClock(ownClock, match.turn)
  }

  update() {
    const { clock, match, ui } = this
    if (!clock) return
    ui.setClocks({ w: timeLeft(clock, 'w'), b: timeLeft(clock, 'b'), turn: clock.turn })
    const loser = clock.turn
    if (this.remote || !loser || timeLeft(clock, loser) > 0) return
    if (this.cancelChoice) this.cancelChoice()
    else if (this.ready) {
      const winner = opposite(loser)
      void this.finish(canMate(match.chess, winner)
        ? { winner, reason: `A las ${SIDE_NAME[loser]} se les acabó el tiempo.` }
        : { winner: null, reason: `A las ${SIDE_NAME[loser]} se les acabó el tiempo, pero al rival no le quedan fichas para dar mate.` })
    }
  }

  resign() {
    const { turn } = this.match
    if (this.ready) void this.finish({ winner: opposite(turn), reason: `Las ${SIDE_NAME[turn]} se rindieron.` })
  }

  agreeDraw() {
    if (this.ready) void this.finish({ winner: null, reason: 'Los dos acordaron las tablas.' })
  }

  // Desde aquí se ven los dos entes frente a frente: de lado, o en diagonal si la pantalla es angosta.
  private sideShot(distance: number) {
    const { portrait } = this.stage.rig
    const position = portrait ? new THREE.Vector3(11, 17, 22) : new THREE.Vector3(17, 5.4, 2.4)
    return { position: position.multiplyScalar(distance), target: new THREE.Vector3(0, portrait ? 0.5 : 1.3, 0) }
  }

  private open() {
    const { match, remote } = this
    this.ready = this.live = true
    this.refresh()
    this.startClock()
    this.hand.refresh()
    if (match.chess.isCheck()) {
      if (!remote) this.ui.toast(`Jaque. Las ${SIDE_NAME[match.turn]} deben salvar a su rey.`)
      else this.ui.toast(match.turn === remote.side ? 'Estás en jaque.' : 'Tu rival está en jaque.')
    }
    this.follow()
  }

  // Pone el tablero al día con la sala: juega lo que falta, o lo rearma si quedó más de una jugada atrás.
  follow() {
    const { remote, match } = this
    if (!remote) return
    if (remote.ending) this.cancelChoice?.()
    if (!this.ready) return
    const { moves } = match, { ending } = remote
    const shared = Math.min(moves.length, remote.moves.length)
    const agree = moves.slice(0, shared).every((san, i) => san === remote.moves[i])
    const next = agree && remote.moves.length === shared + 1 ? match.find(remote.moves[shared]) : undefined
    const sending = agree && moves.length === shared + 1 && match.turn !== remote.side
    if (next && moves.length === shared) void this.perform(next.from, next.to, next.promotion as Promotion | undefined)
    else if (ending) void this.finish(this.verdict(ending))
    else if (!agree || moves.length !== remote.moves.length) {
      if (!sending) void this.rearrange(new Match(remote.moves, false))
    } else this.playPremove()
  }

  private playPremove() {
    const { premove, match, remote } = this
    if (!premove || !this.mayMove || !remote!.connected) return
    const { from, to } = premove
    this.cancel()
    if (match.targets(from).some((target) => target.to === to)) void this.perform(from, to, match.promotes(from, to) ? 'q' : undefined)
    else this.ui.toast('Con esa jugada del rival, la tuya anticipada ya no se podía.')
  }

  cancel() {
    this.premove = null
    this.stage.board.clear('premove')
  }

  private plan(view: PieceView, to: Square) {
    this.hand.deselect()
    this.cancel()
    this.premove = { from: view.square, to }
    this.markPremove()
    if (view.root.position.y > 0.01) void this.stage.pieces.settle(view)
    if (!this.explained) this.ui.toast('Jugada anticipada: sale sola cuando te toque. Para cancelarla, toca una casilla vacía.', 5)
    this.explained = true
  }

  private markPremove() {
    const { premove } = this
    if (!premove) return
    this.stage.board.mark(premove.from, 'premove')
    this.stage.board.mark(premove.to, 'premove')
  }

  look(ply: number) {
    const { match } = this
    if (!this.ready) return
    const wanted = ply >= match.moveCount ? null : Math.max(0, ply)
    if (wanted === this.viewing) return
    this.show(wanted)
    this.audio.place('p', 0.35)
  }

  private get shown() {
    return this.viewing === null ? this.match : new Match(this.match.moves.slice(0, this.viewing), false)
  }

  private show(ply: number | null) {
    const { stage, hand } = this
    hand.deselect()
    this.viewing = ply
    stage.pieces.arrange(this.shown.chess)
    this.markLast()
    stage.board.clear('premove')
    if (ply === null) this.markPremove()
    this.refresh()
  }

  private async returnToLive() {
    if (this.viewing === null) return
    this.show(null)
    await this.stage.anim.wait(0.22)
  }

  private verdict({ winner, cause }: Ending): Outcome {
    const mine = winner === this.remote!.side
    if (cause === 'draw') return { winner, reason: 'Los dos acordaron las tablas.' }
    if (cause === 'time') {
      if (!winner) return { winner, reason: 'A uno se le acabó el tiempo, pero al otro no le quedan fichas para dar mate.' }
      return { winner, reason: mine ? 'A tu rival se le acabó el tiempo.' : 'Se te acabó el tiempo.' }
    }
    if (cause === 'resign') return { winner, reason: mine ? 'Tu rival se rindió.' : 'Te rendiste.' }
    return { winner, reason: mine ? 'Tu rival abandonó la partida.' : 'Pasaste mucho tiempo sin conexión.' }
  }

  private refresh() {
    const { match, shown } = this
    this.ui.showDuel({
      me: this.remote?.side ?? null,
      turn: match.turn,
      number: Math.floor(match.moveCount / 2) + 1,
      check: match.chess.isCheck(),
      lost: { w: shown.lost('w'), b: shown.lost('b') },
      lead: shown.lead,
      ply: shown.moveCount,
      plies: match.moveCount,
      san: shown.lastMove?.san,
    })
  }

  // Quien juega toma el lugar de su ente: el suyo se vuelve sombra y el otro aparece enfrente.
  private async seat(side: Side, forced = false) {
    const { rig, anim, rivals } = this.stage
    this.framed = false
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
    this.framed = !forced
    await anim.wait(0.15)
  }

  refreshView() {
    const { rig } = this.stage
    if (this.framed || this.over) rig.setGoal(this.truce ? truceShot(rig) : rig.playShot())
  }

  zoom(factor: number) {
    const { rig } = this.stage
    if (!this.framed) return
    rig.zoomBy(factor)
    rig.setGoal(rig.playShot())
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
    this.pause()
    this.match.undo()
    return this.rearrange(this.match)
  }

  private async rearrange(match: Match) {
    const { stage } = this
    this.ready = this.live = false
    this.viewing = this.premove = this.cancelChoice = null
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
    const { board } = this.stage, last = this.shown.lastMove
    board.clear('last')
    if (!last) return
    board.mark(last.from, 'last')
    board.mark(last.to, 'last')
  }

  play(view: PieceView, to: Square) {
    if (this.mayMove) void this.resolve(view, to)
    else this.plan(view, to)
  }

  private async resolve(view: PieceView, to: Square) {
    const { match, hand, ui } = this
    const from = view.square
    this.ready = false
    hand.deselect()
    view.glowTarget = 0

    let promotion: Promotion | undefined
    if (match.promotes(from, to)) {
      const chosen = await new Promise<Promotion | null>((pick) => {
        this.cancelChoice = () => pick(null)
        ui.askPromotion(pick)
      })
      this.cancelChoice = null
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
    const { stage, match, audio, remote, hand, ownClock } = this
    const { pieces, rivals } = stage
    this.ready = false
    if (this.viewing !== null) await this.returnToLive()
    const side = match.turn, ply = match.moveCount, rank = from[1]
    const move = match.play(from, to, promotion)
    if (ownClock) {
      stopClock(ownClock, true)
      Match.saveClock(ownClock)
    }
    if (remote && side !== remote.side) hand.drop(move.isEnPassant() ? `${to[0]}${rank}` as Square : to)
    else {
      hand.release()
      this.cancel()
      remote?.play(ply, move.san)
    }
    this.markLast()
    if (move.captured) rivals[opposite(side)].flare(1.2)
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
    await stage.anim.wait(remote ? 0.1 : 0.4)
    await this.seat(match.turn)
    this.open()
  }

  private async finish(outcome: Outcome) {
    const { stage, match, ui, audio, remote } = this
    const { rivals } = stage
    this.ready = this.live = this.framed = false
    this.pause()
    match.forget()
    this.hand.release()
    this.cancel()
    await this.returnToLive()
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
      this.truce = true
      stage.board.clear()
      await standOff(stage, audio)
    }
    this.over = true
    ui.showDuelEnd(outcome, remote?.side ?? null, this.onAgain, this.onExit)
    remote?.finished()
  }
}
