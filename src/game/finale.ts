import * as THREE from 'three'
import type { Square } from 'chess.js'
import { ease } from '../anim/animator'
import type { AudioEngine } from '../audio/engine'
import type { Rival } from '../scene/rival'
import { Scythe } from '../scene/scythe'
import { EXPOSURE, type Stage } from '../scene/stage'

export async function toppleKing({ rig, anim, pieces }: Stage, audio: AudioEngine, square: Square) {
  const king = pieces.at(square)!.root.position.clone()
  const shot = rig.playShot()
  rig.stiffness = 1.7
  rig.setGoal({
    position: shot.position.clone().lerp(king, 0.48).add(new THREE.Vector3(0, 0.4, 0)),
    target: king.clone().add(new THREE.Vector3(0, 0.6, 0)),
  })
  audio.check()
  await anim.wait(0.5)
  await pieces.topple(square)
}

export async function dissolveRival({ rig, anim, rival }: Stage, audio: AudioEngine) {
  const farewell = rival.vanish()
  rig.stiffness = 2.1
  rig.setGoal(rig.portrait
    ? { position: new THREE.Vector3(1.4, 4.6, 6.5), target: new THREE.Vector3(0, 1.4, -8.7) }
    : { position: new THREE.Vector3(2.6, 3.6, 3), target: new THREE.Vector3(0.7, 1.9, -8.7) })
  await anim.wait(1.5)
  audio.victory()
  await farewell
  await anim.wait(0.25)
  rig.setGoal(rig.playShot())
  await anim.wait(0.7)
}

export async function execute(stage: Stage, audio: AudioEngine, winner: Rival, loser: Rival) {
  const { rig, anim, pieces, renderer, scythe, fx } = stage
  const { portrait } = rig
  const facing = Math.sign(winner.home.z)
  // Coordenadas vistas por el ganador: su puesto queda en +z y el del vencido en -z, sea cual sea su bando.
  const at = (x: number, y: number, z: number) => new THREE.Vector3(x * facing, y, z * facing)
  const cut = (from: THREE.Vector3, to: THREE.Vector3) => rig.setGoal({ position: from, target: to }, true)
  const drift = (from: THREE.Vector3, to: THREE.Vector3, stiffness: number) => {
    rig.stiffness = stiffness
    rig.setGoal({ position: from, target: to })
  }
  const expose = (value: number, seconds: number) => {
    const from = renderer.toneMappingExposure
    return anim.run(seconds, (t) => (renderer.toneMappingExposure = from + (value - from) * t))
  }

  // Invoca la guadaña mientras el cielo se apaga.
  winner.gone = 0
  loser.gone = 0
  scythe.summon(winner.group, winner.tint)
  winner.flare(1.6)
  audio.summon(1.7)
  void expose(0.42, 1.2)
  if (portrait) {
    cut(at(1.6, 2.4, -2.5), at(0.5, 2.7, 8.7))
    drift(at(1, 1.9, -0.6), at(0.5, 3.1, 8.7), 0.9)
  } else {
    cut(at(3.4, 2.4, -0.6), at(0.9, 2.4, 8.7))
    drift(at(2.2, 2.1, 0.9), at(0.9, 2.9, 8.7), 0.9)
  }
  await anim.run(1.5, (t) => {
    scythe.grow(t)
    winner.group.position.y = winner.home.y + 0.7 * t
    const tip = scythe.group.localToWorld(new THREE.Vector3(0, 0.4 + t * 3.2, 0))
    fx.sparks.emit(tip, new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.9, (Math.random() - 0.5) * 1.4), { color: winner.tint, size: 0.16, life: 0.6, drag: 1 })
  })
  await anim.wait(0.25)

  // Cruza el tablero hecho sombra y barre las fichas que quedaban del vencido.
  if (portrait) cut(at(4.2, 6.4, -17), at(0, 1.2, -2))
  else cut(at(14.5, 4.6, -4.4), at(0, 1.5, -1.6))
  audio.dash()
  const start = winner.group.position.clone()
  const strike = at(0, 0.55, -4.7)
  await anim.run(0.3, (t) => {
    scythe.raise(t)
    winner.lean = -0.16 * t
    winner.group.position.copy(start).add(at(0, 0.1 * t, 0.7 * t))
  }, ease.out)
  const coiled = winner.group.position.clone()
  const doomed = pieces.all.filter((view) => view.side === loser.side)
  await anim.run(0.46, (t) => {
    winner.group.position.lerpVectors(coiled, strike, t)
    winner.lean = 0.55 * t - 0.16
    winner.gone = 0.44 * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5)
    const front = winner.group.position.z * facing - 1.2
    for (const view of [...doomed]) {
      if (view.root.position.z * facing < front) continue
      doomed.splice(doomed.indexOf(view), 1)
      const { x } = view.root.position
      pieces.sweepOff(view, new THREE.Vector3((Math.sign(x) || 1) * (3 + Math.random() * 5), 4 + Math.random() * 5, -facing * (3 + Math.random() * 5)))
    }
  }, ease.in)
  rig.shake(0.5)

  // El tajo, casi detenido en el tiempo.
  if (portrait) cut(at(8.5, 9.5, 1.5), at(0, 1.9, -7))
  else cut(at(7.6, 6.2, -0.6), at(0.1, 2.1, -6.9))
  drift(portrait ? at(7.8, 8.6, 0.4) : at(6.6, 5.3, -1.8), at(-0.1, 2.3, -7.4), 1.1)
  anim.timeScale = 0.34
  audio.slash()
  let struck = false
  await anim.run(0.26, (t) => {
    scythe.swing(t)
    winner.lean = 0.39 - 0.25 * t
    winner.gone = 0.44 - 0.24 * t
    if (struck || t < Scythe.contact) return
    struck = true
    loser.sever(winner.tint)
    renderer.toneMappingExposure = 1.5
    rig.shake(0.8)
    fx.sparks.burst(loser.group.position.clone().setY(2.6), 60, 6, 3, { color: winner.tint, size: 0.16, life: 0.8, gravity: 5, drag: 0.8 })
  }, (t) => t * t * (1.6 - 0.6 * t))
  void expose(0.5, 0.16)
  anim.timeScale = 0.16
  void anim.run(0.3, (t) => scythe.fadeTrail(t), ease.linear)
  await anim.run(0.13, (t) => loser.slide(at(0.55 * t, -0.2 * t, -0.1 * t)), ease.linear)
  anim.timeScale = 1

  // El cuerpo revienta en sombras y la corona cae sola.
  audio.doom()
  rig.shake(1)
  loser.dropCrown(at(-0.35, 3.1, -0.3))
  loser.burst()
  void anim.run(0.8, (t) => loser.slide(at(0.55 + 0.9 * t, -0.2 - 0.9 * t * t, -0.1 - 0.4 * t)), ease.linear)
  void loser.fade(1, 0.8)
  void expose(EXPOSURE, 1.8)
  await anim.wait(0.34)
  if (portrait) cut(at(-1.6, 1.8, -17.5), at(0, 2.1, -4.7))
  else cut(at(-3.1, 0.5, -14.2), at(0.3, 1.9, -4.7))
  drift(portrait ? at(-1.2, 1.4, -16.5) : at(-2.6, 0.3, -13.2), at(0.2, 2.1, -4.7), 0.7)
  void winner.fade(0, 0.9)
  winner.flare(1.6)
  const lean = winner.lean
  await anim.run(1.1, (t) => (winner.lean = lean * (1 - t)))
  audio.victory()
  await anim.wait(0.7)

  // Vuelve a su puesto de frente al vencido.
  rig.yaw = facing > 0 ? Math.PI : 0
  drift(rig.playShot().position, rig.playShot().target, 1.3)
  const from = winner.group.position.clone()
  void anim.run(1.4, (t) => scythe.grow(1 - t))
  await anim.run(1.9, (t) => winner.group.position.lerpVectors(from, winner.home, t))
  scythe.hide()
}
