import type { Chess } from 'chess.js'
import type { Side } from './protocol.ts'

// El reloj no se actualiza: guarda lo que le queda a cada uno y desde cuándo le corre al del turno.
export interface Clock {
  w: number
  b: number
  step: number
  turn: Side | null
  from: number
}

export function parseTime(time: string) {
  const [minutes, seconds] = time.split('+').map(Number)
  return { minutes, seconds }
}

export function createClock(time: string): Clock {
  const { minutes, seconds } = parseTime(time)
  return { w: minutes * 60_000, b: minutes * 60_000, step: seconds * 1000, turn: null, from: 0 }
}

export const timeLeft = (clock: Clock, side: Side, now = Date.now()) =>
  Math.max(0, clock[side] - (clock.turn === side ? Math.max(0, now - clock.from) : 0))

export function stopClock(clock: Clock, played = false) {
  const { turn } = clock
  if (!turn) return
  clock[turn] = timeLeft(clock, turn) + (played ? clock.step : 0)
  clock.turn = null
}

// Si a uno se le acaba el tiempo, el otro solo gana si le quedan fichas con las que se pueda dar mate.
export function canMate(chess: Chess, side: Side) {
  const pieces = chess.board().flat().filter((cell) => cell?.color === side).map((cell) => cell!.type)
  return pieces.some((type) => 'pqr'.includes(type)) || pieces.length > 2
}

export function runClock(clock: Clock, side: Side, delay = 0) {
  clock.turn = side
  clock.from = Date.now() + delay
}
