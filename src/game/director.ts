import * as THREE from 'three'
import { Chess, type Square } from 'chess.js'
import { ease } from '../anim/animator'
import type { AudioEngine } from '../audio/engine'
import { paletteAt, SUMMIT } from '../scene/palette'
import { CYCLES, REST_CYCLE } from '../scene/route'
import type { PieceView } from '../scene/pieces'
import type { Stage } from '../scene/stage'
import type { Ui } from '../ui/ui'
import { Campaign, POWERS, type PowerId } from './campaign'
import { Duel, DUEL_HEIGHT } from './duel'
import { dissolveRival, toppleKing } from './finale'
import { Hand, type Table } from './hand'
import { ALTITUDES } from './levels'
import { createClock } from '../net/clock'
import { Match } from './match'
import { Online } from './online'
import { PuzzleSession } from './session'
import type { SettingsStore } from './settings'
import { listenZoom } from './zoom'

const WRONG_LINES = [
  'El rey encuentra una salida. La roca no perdona.',
  'Por ahí no. La cornisa cede bajo tus pies.',
  'Tu rival sonríe. Algo se quiebra debajo.',
]
const RAGE_COLOR = 0xff5030
const CALM_COLOR = 0x9fe0ff
const FALL_SECONDS = 2.95

export class Director {
  private session!: PuzzleSession
  private phase: 'title' | 'busy' | 'play' | 'panel' | 'duel' = 'title'
  private hand: Hand
  private duel: Duel
  readonly online: Online
  private table: Table = {
    isOpen: () => this.phase === 'play',
    side: () => 'w',
    marksMoves: () => this.campaign.rules.marks,
    targets: (square) => this.session.targets(square),
    play: (view, to) => void this.play(view, to),
  }
  private stormClock = 6
  private hawkActive = false
  private idle = 0
  private titleTime = 0
  private atSummit = false
  private resting = false

  constructor(
    private stage: Stage,
    private ui: Ui,
    private audio: AudioEngine,
    private campaign: Campaign,
    private settings: SettingsStore,
  ) {
    this.hand = new Hand(stage, ui, audio)
    this.duel = new Duel(stage, ui, audio, settings, this.hand)
    this.online = new Online(ui, this.duel, settings, () => void this.startOnline(), () => this.exit())
    this.duel.onAgain = () => (this.duel.remote ? this.online.askRematch() : void this.startDuel(false))
    this.duel.onExit = () => void this.exit()
    settings.values.difficulty = campaign.save.difficulty
    ui.menu.host = {
      place: () => (this.phase === 'duel' ? (this.duel.remote ? 'online' : 'duel') : this.phase === 'title' || this.atSummit ? 'title' : 'climb'),
      resume: () => {
        stage.paused = false
        if (this.phase === 'duel') this.duel.resume()
      },
      startNew: (difficulty) => this.switchTo(() => {
        settings.set('difficulty', difficulty)
        campaign.restart(difficulty)
      }),
      load: (slot) => this.switchTo(() => {
        campaign.restore(slot)
        settings.set('difficulty', campaign.save.difficulty)
      }),
      save: (slot) => campaign.store(slot),
      applyDifficulty: () => this.applyDifficulty(),
      exit: () => this.exit(),
      savedDuel: () => Match.savedMoves.length,
      startDuel: (resume) => this.startDuel(resume),
      canUndo: () => this.duel.canUndo,
      undo: () => {
        ui.menu.dismiss()
        stage.paused = false
        void this.duel.undo()
      },
      room: () => this.online.view,
      savedRoom: () => this.online.savedRoom,
      createRoom: () => this.online.create(),
      joinRoom: (code) => this.online.join(code),
      leaveRoom: () => this.online.close(),
      running: () => this.online.running,
      resign: () => {
        ui.menu.close()
        this.online.resign()
      },
    }
    ui.menu.onOpen = () => {
      this.hand.release()
      stage.paused = this.phase !== 'title' && !(this.phase === 'duel' && this.duel.remote)
      this.duel.pause()
    }
    ui.onLook = (ply) => this.duel.look(ply)
    ui.onDraw = () => (this.duel.remote ? this.online.offerDraw() : this.duel.agreeDraw())
    ui.onDecline = () => this.online.declineDraw()
    ui.onResign = () => (this.duel.remote ? this.online.resign() : this.duel.resign())
    listenZoom(stage.renderer.domElement, (factor) => {
      if (this.phase === 'duel') this.duel.zoom(factor)
      else if (this.phase === 'play') {
        stage.rig.zoomBy(factor)
        stage.rig.setGoal(stage.rig.playShot())
      }
    })
    stage.onResize = () => {
      if (this.phase === 'title') this.updateTitleShot(0, true)
      else if (this.phase === 'duel') this.duel.refreshView()
      else if (this.resting) this.frameSatchel()
      else if (this.phase === 'play' || (this.phase === 'panel' && !this.atSummit)) stage.rig.setGoal(stage.rig.playShot(), true)
    }
  }

  async warmUp() {
    this.prepare()
    this.stage.pieces.load(new Chess())
    await this.stage.warmUp()
  }

  showTitle() {
    this.prepare()
    this.phase = 'title'
    this.stage.rig.stiffness = 1.6
    this.updateTitleShot(0, true)
    this.ui.veil(false, 1.4)
    this.ui.showTitle(this.campaign, {
      onStart: () => void this.begin(),
      onNew: () => this.ui.menu.open('new'),
      onLoad: () => this.ui.menu.open('load'),
      onDuel: () => this.ui.menu.open('duel'),
      onOptions: () => this.ui.menu.open('options'),
    })
  }

  // Corta la escena en curso, sea cual sea, y pasa a otra detrás de la niebla.
  private async leave() {
    const { stage, ui, audio } = this
    audio.unlock()
    audio.click()
    ui.menu.dismiss()
    ui.hideToast()
    stage.anim.cancel()
    stage.paused = false
    this.resting = false
    this.phase = 'busy'
    this.hand.table = null
    this.hand.deselect()
    this.duel.stop()
    ui.veil(true, 0.35)
    await stage.anim.wait(0.4)
    ui.setTraveling(false)
    ui.hidePanels()
  }

  private async switchTo(change: () => void) {
    await this.leave()
    change()
    this.prepare()
    await this.enterLevel(true)
  }

  private async exit() {
    if (this.online.active) this.online.close()
    await this.leave()
    this.showTitle()
  }

  private async startDuel(resume: boolean) {
    await this.leave()
    this.phase = 'duel'
    const { time } = this.settings.values
    this.ui.setScore(null)
    await this.duel.start(resume ? Match.savedMoves : [], null, resume ? Match.savedClock : time ? createClock(time) : null)
  }

  private async startOnline() {
    await this.leave()
    if (!this.online.active) return
    this.phase = 'duel'
    await this.duel.start(this.online.moves, this.online)
  }

  // Al cambiar la dificultad a mitad de un nivel, el nivel empieza de nuevo con las reglas nuevas.
  private applyDifficulty() {
    const { difficulty } = this.settings.values
    const { save } = this.campaign
    if (difficulty === save.difficulty) return
    if (this.campaign.isDifficultyFixed(this.ui.menu.host.place() === 'climb')) return this.settings.set('difficulty', save.difficulty)
    save.difficulty = difficulty
    this.campaign.persist()
    if (this.phase === 'title') this.campaign.beginLevel()
    else void this.switchTo(() => {})
  }

  private updateTitleShot(dt: number, snap = false) {
    this.titleTime += dt
    const { rig, ledgeHome } = this.stage
    const a = Math.sin(this.titleTime * 0.1) * 0.35
    const portrait = rig.portrait
    rig.setGoal({
      position: ledgeHome.clone().add(new THREE.Vector3(portrait ? 2.6 : 3.1 + a, 2.5, portrait ? 7.2 : 6.4 - a)),
      target: ledgeHome.clone().add(new THREE.Vector3(portrait ? -0.2 : -4.3, portrait ? -1.3 : 1.5, -3.4)),
    }, snap)
  }

  private prepare() {
    const { campaign, stage } = this
    const { level } = campaign
    campaign.beginLevel()
    this.session = new PuzzleSession(level)
    this.hawkActive = false
    this.atSummit = false
    this.audio.resetCombo()

    const progress = this.height
    this.hand.table = this.table
    stage.ascent.hide()
    stage.setDuel(false)
    stage.world.apply(paletteAt(progress), progress)
    stage.fx.debris.clear()
    stage.board.clear()
    stage.pieces.load(this.session.chess)
    stage.ledge.reset()
    stage.rope.visible = false
    this.seatClimber()
    stage.watchCost()
    stage.rival.appear(!!level.boss)
    stage.anim.timeScale = 1
  }

  private seatClimber() {
    const { climber, ledgeHome } = this.stage
    climber.root.position.copy(ledgeHome)
    climber.heading = this.stage.headingToBoard()
    climber.mood = 'think'
    climber.snap()
  }

  private async begin() {
    this.audio.unlock()
    this.audio.click()
    this.phase = 'busy'
    this.ui.hidePanels()
    await this.enterLevel(false)
  }

  private async enterLevel(swoop: boolean) {
    const { stage, ui, campaign } = this
    const { rig, anim } = stage
    this.phase = 'busy'
    if (swoop) {
      rig.setGoal({
        position: stage.ledgeHome.clone().add(new THREE.Vector3(5, -5, 9)),
        target: stage.ledgeHome.clone().add(new THREE.Vector3(-3, 2.4, -3)),
      }, true)
    }
    ui.veil(false, 0.9)
    rig.stiffness = 1.9
    rig.setGoal(rig.playShot())
    ui.showHud(campaign)
    await anim.wait(0.35)
    await stage.pieces.dropIn()
    rig.stiffness = 3.2
    ui.toast(campaign.level.boss ? 'El dueño de la montaña juega en persona.' : campaign.level.goal)
    this.phase = 'play'
    this.idle = 0
  }

  private async play(view: PieceView, to: Square) {
    const { stage, session, ui, campaign } = this
    const from = view.square
    const result = session.attempt(from, to)
    if (result.kind === 'illegal') return

    this.phase = 'busy'
    this.hand.deselect()
    view.glowTarget = 0

    if (result.kind === 'tolerated') {
      await stage.pieces.repel(view, to, CALM_COLOR)
      ui.toast('Buena jugada, pero hay una mejor. La roca aguanta.')
      this.phase = 'play'
      return
    }
    if (result.kind === 'wrong') {
      stage.rival.flare(1.4)
      await stage.pieces.repel(view, to, RAGE_COLOR)
      await this.loseFoothold()
      return
    }

    stage.board.clear()
    this.hawkActive = false
    const { move, reply, finished } = result
    stage.board.mark(move.from, 'last')
    stage.board.mark(move.to, 'last')
    await stage.pieces.move(move.from, move.to, move.isCapture() ? move.to : null)
    ui.setProgress(session.stepIndex, campaign.level.steps.length)

    if (finished) {
      await this.win()
      return
    }
    if (move.san.includes('+')) this.audio.check()
    await stage.anim.wait(0.45)
    if (reply) {
      stage.rival.flare(0.8)
      await stage.anim.wait(0.3)
      stage.board.clear('last')
      stage.board.mark(reply.from, 'last')
      stage.board.mark(reply.to, 'last')
      await stage.pieces.move(reply.from, reply.to, reply.isCapture() ? reply.to : null)
    }
    ui.setPowers(campaign, this.hawkActive)
    this.phase = 'play'
    this.idle = 0
  }

  private async loseFoothold() {
    const { stage, campaign, ui } = this
    campaign.footholds--
    const left = campaign.footholds
    ui.setFootholds(left, campaign.rules.footholds)
    this.audio.crack(Math.min(2, left))
    stage.rig.shake(0.55 + Math.max(0, 3 - left) * 0.12)
    stage.rival.flare(2)

    if (left > 0) {
      stage.climber.mood = 'panic'
      this.focusClimber(4.6)
      ui.toast(WRONG_LINES[Math.floor(Math.random() * WRONG_LINES.length)])
      await stage.ledge.break(Math.min(3, left))
      await stage.anim.wait(1.15)
      stage.climber.mood = left === 1 ? 'worry' : 'think'
      stage.rig.setGoal(stage.rig.playShot())
      await stage.anim.wait(0.3)
      if (left === 1) ui.toast('Último apoyo. Un error más y caes.')
      this.phase = 'play'
      return
    }
    if (campaign.spend('rope')) await this.hangFromRope()
    else await this.fallToTheVoid()
  }

  private focusClimber(distance: number) {
    const { rig, ledgeHome } = this.stage
    rig.stiffness = 4.6
    rig.setGoal({
      position: ledgeHome.clone().add(new THREE.Vector3(0.45, 0.5, 0.85).multiplyScalar(distance)),
      target: ledgeHome.clone().add(new THREE.Vector3(-0.5, 0.75, -0.5)),
    })
  }

  private outward() {
    return this.stage.rig.portrait ? new THREE.Vector3(0.45, 0, 0.9) : new THREE.Vector3(0.9, 0, 0.45)
  }

  private async teeter() {
    const { stage } = this
    stage.climber.mood = 'panic'
    this.focusClimber(4.2)
    await stage.anim.wait(0.8)
    void stage.ledge.break(0)
    stage.rig.shake(0.7)
  }

  private async fallToTheVoid() {
    const { stage, ui, campaign } = this
    const { climber, rig, anim, world, ledgeHome } = stage
    campaign.save.falls++
    campaign.persist()
    await this.teeter()

    ui.setTraveling(true)
    climber.mood = 'fall'
    this.audio.fall(FALL_SECONDS)
    anim.timeScale = 0.3
    const outward = this.outward()
    const side = new THREE.Vector3(outward.z, 0, -outward.x)
    let crossed = 0

    await anim.run(FALL_SECONDS, (t) => {
      const s = t * FALL_SECONDS
      if (s > 0.42) anim.timeScale = 1
      const depth = 5.6 * s * s
      climber.root.position.copy(ledgeHome).addScaledVector(outward, s * 1.7).setY(ledgeHome.y - depth)
      climber.spin.rotation.x = -1.15 * Math.min(1, s * 1.4) - Math.max(0, s - 0.8) * 1.5
      climber.spin.rotation.z = Math.sin(s * 2.3) * 0.5
      world.snow.velocity.y = Math.min(34, s * 15)
      ui.setAltitude(Math.max(0, campaign.level.altitude - depth * 14))

      if (s > 0.5 && s < 1.95) {
        rig.stiffness = 5 + s * 6
        rig.setGoal({
          position: climber.root.position.clone().addScaledVector(outward, 2.7).addScaledVector(side, 1.6).add(new THREE.Vector3(0, 3.1, 0)),
          target: climber.root.position.clone().add(new THREE.Vector3(0, 0.4, 0)),
        })
        rig.shake(0.035)
      } else if (s >= 1.95) {
        rig.stiffness = 2.6
        rig.goal.target.copy(climber.root.position)
      }
      const layers = [-17, -24, -33].filter((y) => climber.root.position.y < y).length
      if (layers > crossed) {
        crossed = layers
        ui.flash()
      }
    }, ease.linear)

    ui.veil(true, 0.45)
    await anim.wait(1.15)
    this.phase = 'panel'
    ui.showFall(campaign.level.altitude, campaign.save.falls, () => void this.retry())
  }

  private async retry() {
    this.audio.click()
    this.ui.hidePanels()
    const { velocity, restVelocity } = this.stage.world.snow
    velocity.copy(restVelocity)
    this.prepare()
    await this.enterLevel(true)
  }

  private async hangFromRope() {
    const { stage, ui, campaign } = this
    const { climber, rig, anim, fx, ledge, ledgeHome } = stage
    await this.teeter()
    climber.mood = 'fall'
    anim.timeScale = 0.45
    const outward = this.outward()
    const anchor = ledgeHome.clone().multiplyScalar(0.68).setY(0.05)
    const drop = 4.6
    const waist = new THREE.Vector3()
    const tie = () => stage.stretchRope(anchor, climber.waist(waist))

    await anim.run(0.9, (t) => {
      climber.root.position.copy(ledgeHome).addScaledVector(outward, t * 0.9).setY(ledgeHome.y - drop * t)
      climber.spin.rotation.x = -0.9 * t
      rig.goal.target.copy(climber.root.position).y += 1
      tie()
    }, (t) => t * t)

    anim.timeScale = 1
    this.audio.rope()
    rig.shake(0.7)
    climber.mood = 'hang'
    ui.setPowers(campaign, this.hawkActive)
    ui.toast(`La cuerda te sostuvo y se gastó. ${campaign.charges.rope ? 'Todavía te queda otra.' : 'Ya no queda otra oportunidad.'}`)
    const low = climber.root.position.clone()
    rig.stiffness = 2.4
    this.followRescue(low, 0)
    await anim.run(1.9, (t) => {
      const swing = Math.sin(t * 9) * (1 - t) * 0.9
      climber.root.position.copy(low).addScaledVector(outward, swing).setY(low.y + Math.sin(t * 16) * (1 - t) ** 2 * 0.5)
      climber.spin.rotation.x = -0.9 * (1 - t)
      climber.spin.rotation.z = swing * 0.35
      tie()
    }, ease.linear)

    // La roca llega primero hasta los pies y después suben juntos.
    const lift = (t: number) => {
      ledge.group.position.copy(low).y -= 8 * (1 - t) ** 2
      tie()
    }
    lift(0)
    ledge.restore(1)
    this.audio.crack(2)
    await anim.run(1.05, lift, ease.linear)
    this.audio.place('r', 0.8)
    rig.shake(0.3)
    fx.dust.burst(low, 12, 1.1, 0.7, { color: 0xa89a8a, size: 0.4, grow: 1.3, life: 1, alpha: 0.4 })
    climber.spin.rotation.set(0, 0, 0)
    climber.mood = 'worry'
    await anim.wait(0.3)

    rig.stiffness = 9
    await anim.run(2, (t) => {
      climber.root.position.lerpVectors(low, ledgeHome, t)
      ledge.group.position.copy(climber.root.position)
      this.followRescue(climber.root.position, t)
      tie()
    }, (t) => (1 - Math.cos(t * Math.PI)) / 2)
    ledge.group.position.copy(ledgeHome)
    stage.rope.visible = false
    campaign.footholds = 1
    ui.setFootholds(1, campaign.rules.footholds)
    await anim.wait(0.45)
    rig.stiffness = 3.2
    rig.setGoal(rig.playShot())
    await anim.wait(0.4)
    this.phase = 'play'
  }

  private followRescue(climber: THREE.Vector3, risen: number) {
    const { rig } = this.stage
    const outward = this.outward(), side = new THREE.Vector3(outward.z, 0, -outward.x)
    const reach = rig.portrait ? 4.6 : 2.9
    rig.setGoal({
      position: climber.clone().addScaledVector(outward, reach).addScaledVector(side, reach * 1.1).add(new THREE.Vector3(0, 1.5 + risen * 0.9, 0)),
      target: climber.clone().add(new THREE.Vector3(0, 0.55, 0)),
    })
  }

  private async win() {
    const { stage, session, ui, campaign } = this
    stage.climber.mood = 'cheer'
    await toppleKing(stage, this.audio, session.chess.findPiece({ type: 'k', color: 'b' })[0])
    await dissolveRival(stage, this.audio)
    this.phase = 'panel'
    campaign.solve()
    ui.showVictory(campaign.level, campaign.save.spent, campaign.save.seconds, () => void this.afterVictory())
  }

  private async afterVictory() {
    this.audio.click()
    await this.climb()
  }

  // La cámara va al costado derecho del escalador, donde se le ven brazos y piernas.
  private followClimb(distance: number, drop = 0, rise = 0.7) {
    const { rig, climber, ascent } = this.stage
    const forward = new THREE.Vector3(Math.sin(ascent.heading), 0, Math.cos(ascent.heading))
    const right = new THREE.Vector3(-forward.z, 0, forward.x)
    const focus = climber.root.position.clone().add(new THREE.Vector3(0, 1 - drop, 0)).addScaledVector(forward, 0.2)
    rig.setGoal({
      position: focus.clone().addScaledVector(right, distance * 0.86).addScaledVector(forward, -distance * 0.5).add(new THREE.Vector3(0, rise + drop * 0.6, 0)),
      target: focus,
    })
  }

  private async climb() {
    const { stage, ui, campaign } = this
    const { climber, ascent, ledge, rig, anim, ledgeHome } = stage
    const reward = campaign.givesReward()
    const distance = rig.portrait ? 5.2 : 3.9
    this.phase = 'busy'
    ui.hidePanels()
    ui.setTraveling(true)
    stage.board.clear()

    ascent.place(ledgeHome, rig.portrait, ledge.remaining, reward)
    climber.mood = 'calm'
    rig.stiffness = 1.9
    this.followClimb(distance + 2.8, -0.6, 1.4)
    const risen = ascent.rise(ledgeHome)
    await anim.wait(0.85)
    await Promise.all([risen, ascent.approach(climber, ledgeHome)])

    const start = campaign.level.altitude
    const end = ALTITUDES[campaign.save.level + 1] ?? start + 190
    let veiled = false
    const follow = (cycle: number) => {
      ui.setAltitude(start + ((end - start) * cycle) / CYCLES)
      this.followClimb(distance)
      if (cycle < CYCLES - 1.15 || veiled) return
      veiled = true
      ui.veil(true, 0.85)
    }
    rig.stiffness = 3
    await ascent.climb(climber, 0, REST_CYCLE, follow)
    if (reward) await this.pickFromSatchel()
    await ascent.climb(climber, REST_CYCLE, CYCLES, follow)
    await anim.wait(0.1)

    if (!campaign.advance()) {
      await this.summit()
      return
    }
    this.prepare()
    await this.enterLevel(true)
  }

  private frameSatchel() {
    const { portrait } = this.stage.rig
    this.followClimb(portrait ? 5.6 : 4.1, portrait ? 1.2 : 0.7)
  }

  private async pickFromSatchel() {
    const { stage, ui, campaign } = this
    const { ascent, climber, rig, anim } = stage
    rig.stiffness = 2.2
    this.frameSatchel()
    await ascent.reachSatchel(climber)
    this.resting = true
    await anim.wait(0.5)
    this.phase = 'panel'
    const power = await new Promise<PowerId>((pick) => ui.showReward(campaign, pick))
    this.phase = 'busy'
    this.resting = false
    this.audio.power()
    campaign.grant(power)
    ui.hidePanels()
    ui.toast(`${POWERS[power].name}: ahora la llevas contigo.`)
    await ascent.takeSatchel(climber)
  }

  private async summit() {
    const { stage, ui, campaign } = this
    const { rig, climber, peak } = stage
    const { falls, seconds } = campaign.save, { solved } = campaign
    campaign.restart(campaign.save.difficulty)
    this.atSummit = true
    stage.world.apply(SUMMIT, 0.4, true)
    stage.pieces.clear()
    stage.ascent.hide()
    stage.setPeak(true)
    peak.arrive(climber)
    rig.setGoal({ position: new THREE.Vector3(-1.2, 0.6, rig.portrait ? 5.8 : 4.4), target: new THREE.Vector3(0.25, 1.15, -0.5) }, true)
    rig.stiffness = 0.6
    rig.setGoal({ position: new THREE.Vector3(-1.9, 0.9, rig.portrait ? 4.9 : 3.5), target: new THREE.Vector3(0.25, 1.3, 0) })
    ui.veil(false, 1.6)
    await peak.climbUp(climber)
    await peak.plant(climber)
    this.audio.victory()
    rig.stiffness = 0.5
    rig.setGoal(rig.portrait
      ? { position: new THREE.Vector3(-6, 1.6, 9.2), target: new THREE.Vector3(0.3, -0.6, 0) }
      : { position: new THREE.Vector3(-5.4, 1.3, 6.2), target: new THREE.Vector3(-1.7, 0.55, -1.5) })
    await stage.anim.wait(1.5)
    this.phase = 'panel'
    ui.showSummit(falls, seconds, solved, () => {
      this.audio.click()
      ui.hidePanels()
      this.showTitle()
    })
  }

  usePower(power: PowerId) {
    const { campaign, stage, ui, session } = this
    if (this.phase !== 'play' || power === 'rope') return
    if (power === 'hawk' && this.hawkActive) return
    if (!campaign.spend(power)) {
      this.audio.denied()
      return
    }
    this.audio.power()
    if (power === 'hawk') {
      this.hawkActive = true
      for (const square of session.threatenedSquares()) stage.board.mark(square, 'threat')
    } else {
      stage.board.clear('whisper')
      stage.board.mark(session.expectedOrigin(), 'whisper')
      ui.toast(campaign.level.hint, 6)
    }
    ui.setPowers(campaign, this.hawkActive)
  }

  toggleView() {
    const { rig } = this.stage
    rig.overhead = !rig.overhead
    if (this.phase === 'play') rig.setGoal(rig.playShot())
    else if (this.phase === 'duel') this.duel.refreshView()
    return rig.overhead
  }

  private get height() {
    return this.campaign.save.level / (ALTITUDES.length - 1)
  }

  update(dt: number) {
    const { stage, campaign } = this
    if (!stage.paused) this.hand.update(dt)
    if (this.phase === 'duel') {
      this.duel.update()
      this.audio.update(dt, this.duel.hurried ? 1 : 0, DUEL_HEIGHT)
      return
    }
    if (stage.paused) {
      this.audio.update(dt, 0, this.height)
      return
    }
    if (this.phase === 'title') this.updateTitleShot(dt)
    if (this.resting) stage.ascent.breathe(stage.climber, dt)
    if (this.phase === 'play') {
      campaign.save.seconds += dt
      campaign.save.spent += dt
      this.ui.setTime(campaign.save.spent)
      this.idle += dt
      if (this.idle > 9 && campaign.footholds === campaign.rules.footholds) stage.climber.mood = Math.sin(this.idle * 0.3) > 0 ? 'calm' : 'think'
    }
    if (campaign.level.boss && this.phase !== 'title') {
      this.stormClock -= dt
      if (this.stormClock < 0) {
        this.stormClock = 5 + Math.random() * 8
        stage.world.strike(0.9)
        this.audio.thunder()
      }
    }
    const lastChance = this.phase === 'play' && campaign.footholds === 1 && campaign.rules.footholds > 1
    this.audio.update(dt, lastChance ? 1 : 0, this.height)
  }
}
