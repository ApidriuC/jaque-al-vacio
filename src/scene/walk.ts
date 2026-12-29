import * as THREE from 'three'
import { ease } from '../anim/animator'
import type { Climber } from './climber'
import type { Fx } from './fx'

const STEP_SECONDS = 0.3

export const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t))
  return k * k * (3 - 2 * k)
}

// Gira y camina hasta el punto pedido, apoyando un pie a la vez. Devuelve dónde quedaron los pies.
export async function walk(fx: Fx, climber: Climber, endAt: THREE.Vector3, heading: number, onMove?: () => void) {
  const { anim, audio } = fx
  const startAt = climber.root.position.clone(), startTurn = climber.root.rotation.y
  const swing = Math.atan2(Math.sin(heading - startTurn), Math.cos(heading - startTurn))
  const turns = Math.max(1, Math.round(Math.abs(swing) / 1.05))
  const walks = Math.max(1, Math.round(startAt.distanceTo(endAt) / 0.4))
  const steps = turns + walks
  const at = (s: number) => {
    const travel = Math.min(1, Math.max(0, (s - turns * 0.7) / (steps - turns * 0.7)))
    return { position: startAt.clone().lerp(endAt, travel), turn: startTurn + swing * smooth(s / (turns + 0.6)) }
  }
  const plant = (s: number, side: number, ahead = 0) => {
    const { position, turn } = at(Math.min(steps, s))
    const across = new THREE.Vector3(Math.cos(turn), 0, -Math.sin(turn)), along = new THREE.Vector3(Math.sin(turn), 0, Math.cos(turn))
    return { point: position.addScaledVector(across, side * 0.105).addScaledVector(along, ahead), turn }
  }
  const feet = [
    { point: climber.reach('footR'), turn: startTurn },
    { point: climber.reach('footL'), turn: startTurn },
  ]
  climber.mood = 'guided'
  for (let step = 0; step < steps; step++) {
    const moving = step % 2, side = moving === 0 ? -1 : 1
    const from = feet[moving], to = plant(step + 1, side, step + 1 < steps ? 0.13 : 0)
    await anim.run(STEP_SECONDS, (t) => {
      const { position, turn } = at(step + t)
      climber.root.position.copy(position)
      climber.root.rotation.y = climber.heading = turn
      climber.root.updateMatrixWorld(true)
      const { guide } = climber
      const lift = Math.sin(t * Math.PI)
      const walking = step >= turns ? 1 : 0.35
      guide.hips = [-side * 0.03 * lift, -0.035 - 0.02 * Math.cos(t * Math.PI * 2), 0.02]
      guide.lean = [0.05 * walking, 0, side * 0.03 * lift]
      guide.chest = [0.05, side * 0.12 * walking * Math.cos(t * Math.PI), 0]
      guide.head = [-0.18 * walking, 0, 0]
      const pace = -side * Math.cos(t * Math.PI) * 0.17 * walking
      guide.handR = [-0.27, 0.86 + Math.abs(pace) * 0.25, 0.08 + pace]
      guide.handL = [0.27, 0.86 + Math.abs(pace) * 0.25, 0.08 - pace]
      guide.elbowR = [-0.35, 0, -1]
      guide.elbowL = [0.35, 0, -1]
      const place = (foot: 'R' | 'L', point: THREE.Vector3, facing: number, pitch: number) => {
        guide[`foot${foot}`] = climber.toBody(point)
        guide[`sole${foot}`] = [pitch, facing - turn + (foot === 'R' ? -0.12 : 0.12), 0]
        guide[`knee${foot}`] = [foot === 'R' ? -0.12 : 0.12, 0, 1]
      }
      const air = from.point.clone().lerp(to.point, smooth(t)).add(new THREE.Vector3(0, 0.11 * lift, 0))
      const turning = from.turn + (to.turn - from.turn) * smooth(t)
      place(moving === 0 ? 'R' : 'L', air, turning, 0.5 * Math.sin(t * Math.PI) * (1 - t) - 0.22 * Math.sin(t * Math.PI) * t)
      const still = feet[1 - moving]
      place(moving === 0 ? 'L' : 'R', still.point, still.turn, 0)
      onMove?.()
    }, ease.linear)
    feet[moving] = to
    audio.boot(0.7)
  }
  return feet.map(({ point }) => point)
}
