import * as THREE from 'three'
import type { Square } from 'chess.js'
import { ease } from '../anim/animator'
import type { AudioEngine } from '../audio/engine'
import type { Rival } from '../scene/rival'
import type { CameraRig, Shot } from '../scene/rig'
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

// Entre más cuadrada la pantalla, más lejos la cámara: así caben los dos entes de lado a lado.
function stepBack({ portrait, camera }: CameraRig, { position, target }: Shot): Shot {
  const distance = portrait ? 1 : Math.max(1, 1.7 / camera.aspect)
  return { position: position.clone().sub(target).multiplyScalar(distance).add(target), target }
}

function directing({ rig, anim, renderer }: Stage, framed = (shot: Shot) => shot) {
  const cut = (from: THREE.Vector3, to: THREE.Vector3) => rig.setGoal(framed({ position: from, target: to }), true)
  const drift = (from: THREE.Vector3, to: THREE.Vector3, stiffness: number) => {
    rig.stiffness = stiffness
    rig.setGoal(framed({ position: from, target: to }))
  }
  const expose = (value: number, seconds: number) => {
    const from = renderer.toneMappingExposure
    return anim.run(seconds, (t) => (renderer.toneMappingExposure = from + (value - from) * t))
  }
  return { cut, drift, expose }
}

// Coordenadas vistas por un ente: su puesto queda en +z y el del otro en -z, sea cual sea su bando.
function seenBy(rival: Rival) {
  const facing = Math.sign(rival.home.z)
  return (x: number, y: number, z: number) => new THREE.Vector3(x * facing, y, z * facing)
}

async function summonScythe(stage: Stage, rival: Rival, seconds: number) {
  const { rig, anim, scythes, fx } = stage
  const { cut, drift } = directing(stage)
  const at = seenBy(rival), scythe = scythes[rival.side]
  scythe.summon(rival.group, rival.tint)
  rival.flare(1.6)
  if (rig.portrait) {
    cut(at(1.6, 2.4, -2.5), at(0.5, 2.7, 8.7))
    drift(at(1, 1.9, -0.6), at(0.5, 3.1, 8.7), 0.9)
  } else {
    cut(at(3.4, 2.4, -0.6), at(0.9, 2.4, 8.7))
    drift(at(2.2, 2.1, 0.9), at(0.9, 2.9, 8.7), 0.9)
  }
  await anim.run(seconds, (t) => {
    scythe.grow(t)
    rival.group.position.y = rival.home.y + 0.7 * t
    const tip = scythe.group.localToWorld(new THREE.Vector3(0, 0.4 + t * 3.2, 0))
    fx.sparks.emit(tip, new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.9, (Math.random() - 0.5) * 1.4), { color: rival.tint, size: 0.16, life: 0.6, drag: 1 })
  })
}

export async function execute(stage: Stage, audio: AudioEngine, winner: Rival, loser: Rival) {
  const { rig, anim, pieces, renderer, scythes, fx } = stage
  const { portrait } = rig
  const { cut, drift, expose } = directing(stage)
  const facing = Math.sign(winner.home.z), at = seenBy(winner), scythe = scythes[winner.side]

  // Invoca la guadaña mientras el cielo se apaga.
  winner.gone = 0
  loser.gone = 0
  audio.summon(1.7)
  void expose(0.42, 1.2)
  await summonScythe(stage, winner, 1.5)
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

export function truceShot(rig: CameraRig): Shot {
  return stepBack(rig, rig.portrait
    ? { position: new THREE.Vector3(6.6, 13, 24.5), target: new THREE.Vector3(0, -1.6, 0) }
    : { position: new THREE.Vector3(14, 3.4, 0.5), target: new THREE.Vector3(0, 1.9, 0) })
}

// Los dos embisten a la vez, las guadañas se traban y ninguno logra pasar.
export async function standOff(stage: Stage, audio: AudioEngine) {
  const { rig, anim, pieces, renderer, scythes, rivals, fx } = stage
  const { portrait } = rig
  const { cut, drift, expose } = directing(stage, (shot) => stepBack(rig, shot))
  const both = [rivals.b, rivals.w]
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
  const spray = (at: THREE.Vector3, count: number, speed: number) => {
    for (const { tint } of both) fx.sparks.burst(at, count, speed, speed * 0.7, { color: tint, size: 0.15, life: 0.6, gravity: 6, drag: 0.8 })
  }

  for (const rival of both) rival.gone = 0
  void expose(0.42, 1.2)
  for (const rival of both) {
    audio.summon(0.85)
    await summonScythe(stage, rival, 0.85)
  }
  await anim.wait(0.1)

  if (portrait) cut(v(7.4, 14, 26), v(0, 1.4, 0))
  else cut(v(16.5, 4.6, 1), v(0, 2.4, 0))
  audio.dash()
  const from = both.map((rival) => rival.group.position.clone())
  const coiled = both.map((rival) => seenBy(rival)(0, 1.5, 9.8))
  const locked = both.map((rival) => seenBy(rival)(0, 1.8, 4.9))
  await anim.run(0.36, (t) => both.forEach((rival, i) => {
    scythes[rival.side].raise(t)
    rival.lean = -0.2 * t
    rival.group.position.lerpVectors(from[i], coiled[i], t)
  }), ease.out)
  await anim.run(0.4, (t) => both.forEach((rival, i) => {
    rival.group.position.lerpVectors(coiled[i], locked[i], t)
    rival.lean = 0.5 * t - 0.2
    rival.gone = 0.4 * Math.sin(t * Math.PI)
  }), ease.in)

  const crossing = () => scythes.w.hook().add(scythes.b.hook()).multiplyScalar(0.5)
  const focus = v(0, portrait ? 3.4 : 3.9, 0)
  if (portrait) cut(v(17.5, 11.5, 14.5), focus)
  else cut(v(11, 6.6, 3.8), focus)
  drift(portrait ? v(15.4, 9.6, 14) : v(9.8, 5.2, -3), focus, 0.8)
  anim.timeScale = 0.4
  await anim.run(0.16, (t) => both.forEach(({ side }) => scythes[side].swing(Scythe.bind * t)), ease.in)
  audio.clash()
  rig.shake(0.9)
  renderer.toneMappingExposure = 1.2
  void expose(0.5, 0.05)
  spray(crossing(), 45, 6)
  anim.timeScale = 0.14
  await anim.run(0.08, (t) => both.forEach(({ side }) => scythes[side].fadeTrail(t)), ease.linear)
  anim.timeScale = 1

  // El forcejeo: primero gana terreno uno, después el otro.
  for (const rival of both) rival.flare(1.4)
  audio.strain(1.7)
  await anim.run(1.7, (t) => {
    const push = Math.sin(t * Math.PI * 3) * 0.75 * Math.sin(t * Math.PI), tremble = 0.02 + 0.05 * t
    both.forEach((rival, i) => {
      rival.group.position.copy(locked[i]).add(v((Math.random() - 0.5) * tremble, (Math.random() - 0.5) * tremble, push))
      rival.lean = 0.3 - push * Math.sign(rival.home.z) * 0.06
      scythes[rival.side].press(Scythe.bind + (Math.random() - 0.5) * tremble * 0.3)
    })
    spray(crossing(), Math.random() < 0.25 + 0.5 * t ? 2 : 1, 3 + 4 * t)
    rig.shake(0.03 + 0.03 * t)
  }, ease.linear)

  // Estalla: el tablero queda limpio y solo resisten los reyes.
  const contact = crossing()
  audio.burst()
  rig.shake(1)
  renderer.toneMappingExposure = 1.9
  void expose(EXPOSURE, 1.5)
  if (portrait) cut(v(7, 14, 25), v(0, 0.6, 0))
  else cut(v(15, 6.2, 4.6), v(0, 1.7, 0))
  drift(portrait ? v(6.6, 13.4, 26) : v(16, 6, 3.6), v(0, 1.4, 0), 1.2)
  spray(contact, 70, 9)
  fx.dust.burst(v(0, 0.3, 0), 70, 13, 1, { color: 0xd8ccbd, size: 0.7, grow: 2.4, life: 1, alpha: 0.42, drag: 2 })
  for (const view of pieces.all.filter(({ type }) => type !== 'k')) {
    const { x, z } = view.root.position
    const away = v(x, 0, z).normalize().multiplyScalar(5 + Math.random() * 5)
    pieces.sweepOff(view, away.setY(4 + Math.random() * 5))
  }
  const thrown = both.map((rival) => rival.group.position.clone())
  await anim.run(1.1, (t) => both.forEach((rival, i) => {
    rival.group.position.lerpVectors(thrown[i], rival.home, t)
    rival.lean = 0.3 * (1 - t) - 0.5 * Math.sin(t * Math.PI)
    scythes[rival.side].grow(1 - t * 1.4)
  }), ease.out)
  for (const { side } of both) scythes[side].hide()

  drift(portrait ? v(4.6, 5.2, 6.4) : v(6.4, 2.1, 1.5), v(0.4, 0.9, 0), 2.2)
  await anim.wait(0.25)
  await pieces.parley()
  audio.truce()
  await anim.wait(0.35)

  rig.stiffness = 1.5
  rig.setGoal(truceShot(rig))
  await anim.wait(0.45)
  await anim.run(0.8, (t) => both.forEach((rival) => (rival.lean = 0.3 * t)))
  await anim.wait(0.35)
  await anim.run(0.9, (t) => both.forEach((rival) => (rival.lean = 0.3 * (1 - t))))
}
