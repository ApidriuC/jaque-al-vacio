import { Chess, type Move } from 'chess.js'
import { canMate, createClock, runClock, stopClock, timeLeft, type Clock } from '../src/net/clock.ts'
import { CODE_ALPHABET, CODE_LENGTH, TIMES, type ClientMessage, type Ending, type Refusal, type ServerMessage, type Side } from '../src/net/protocol.ts'

export const GRACE_MS = 120_000
export const EMPTY_MS = 15 * 60_000
export const MAX_MESSAGE = 1024
const PACE_MS = 15_000
const MESSAGES_PER_PACE = 60
const PLIES_BETWEEN_OFFERS = 4

export type Send = (message: ServerMessage) => void

interface Seat {
  token: string
  side: Side
  gone: boolean
  wantsRematch: boolean
  won: number
  offersDraw: boolean
  offersFrom: number
}

export interface Choices {
  side?: Side
  time?: string
}

export interface RoomData {
  code: string
  seats: Seat[]
  started: boolean
  game: number
  moves: string[]
  ending: Ending | null
  waiting: 'rival' | 'anyone' | null
  deadline: number
  hostSide: Side | null
  time: string | null
  clock: Clock | null
  drawn: number
  counted: number
}

const opposite = (side: Side): Side => (side === 'w' ? 'b' : 'w')

// Lo que tarda en verse cada jugada: ese rato no se le descuenta a quien sigue.
const showTime = (move: Move) => (move.captured ? 1500 : 1000) + (move.promotion ? 1500 : 0)

const freshSeat = { gone: false, wantsRematch: false, won: 0, offersDraw: false, offersFrom: 0 }

const emptyRoom = (code: string, { side, time }: Choices): RoomData => ({
  code, seats: [], started: false, game: 0, moves: [], ending: null, waiting: null, deadline: 0,
  hostSide: side ?? null, time: time ?? null, clock: time ? createClock(time) : null, drawn: 0, counted: -1,
})

export class Room {
  readonly data: RoomData
  closed = false
  private lines = new Map<string, Send>()
  private chess = new Chess()

  constructor(from: string | RoomData, choices: Choices = {}) {
    // Una sala guardada antes de una actualización puede no traer los datos nuevos.
    this.data = typeof from === 'string' ? emptyRoom(from, choices)
      : { ...emptyRoom(from.code, {}), ...from, seats: from.seats.map((seat) => ({ ...freshSeat, ...seat })) }
    for (const san of this.data.moves) this.chess.move(san)
  }

  get wakeAt() {
    const { waiting, deadline, clock } = this.data
    const flag = clock?.turn && !this.over ? clock.from + clock[clock.turn] : Infinity
    const next = Math.min(waiting ? deadline : Infinity, flag)
    return next === Infinity ? null : next
  }

  private get over() {
    return !!this.data.ending || this.chess.isGameOver()
  }

  reattach(token: string, send: Send) {
    this.lines.set(token, send)
  }

  enter(message: ClientMessage, send: Send): string | null {
    const { seats, started } = this.data
    const token = 'token' in message ? message.token : undefined
    const own = seats.find((seat) => seat.token === token && !seat.gone)
    const full = started || seats.length > 1
    const refuse = (reason: Refusal) => {
      send({ type: 'refused', reason })
      return null
    }
    if (message.type === 'resume' && !own) return refuse('missing')
    if (full && !own) return refuse('full')
    // Un puesto propio que sigue conectado es de otra pestaña: si hay lugar, esta entra como rival.
    const returns = own && (message.type === 'resume' || full || !this.lines.has(own.token))
    const seat = returns ? own : this.addSeat()
    this.lines.get(seat.token)?.({ type: 'refused', reason: 'elsewhere' })
    this.lines.set(seat.token, send)
    this.refresh()
    return seat.token
  }

  receive(token: string, message: ClientMessage) {
    const seat = this.data.seats.find((other) => other.token === token)
    if (!seat) return
    if (message.type === 'move') this.move(seat, message.ply, message.san)
    else if (message.type === 'resign') this.resign(seat)
    else if (message.type === 'draw') this.draw(seat)
    else if (message.type === 'decline') this.decline(seat)
    else if (message.type === 'rematch') this.rematch(seat)
    else if (message.type === 'leave') this.leave(seat)
  }

  drop(token: string) {
    this.lines.delete(token)
    this.refresh()
  }

  wake() {
    const { data, lines } = this
    // Si el servidor se reinició pudo irse gente sin avisar: primero se vuelve a contar.
    const changed = this.recount()
    if (this.outOfTime()) return this.refresh()
    if (changed) return this.announce()
    if (!data.waiting || Date.now() < data.deadline) return
    if (data.waiting === 'anyone') {
      this.closed = true
      return
    }
    const winner = data.seats.find((seat) => lines.has(seat.token))!.side
    data.ending = { winner, cause: 'abandon' }
    this.refresh()
  }

  private addSeat() {
    const { seats } = this.data
    const [host] = seats
    const side = host ? opposite(host.side) : this.data.hostSide ?? (Math.random() < 0.5 ? 'w' : 'b')
    const seat: Seat = { ...freshSeat, token: crypto.randomUUID(), side }
    seats.push(seat)
    return seat
  }

  private leave(seat: Seat) {
    const { data } = this
    if (data.started) {
      if (!this.over) data.ending = { winner: opposite(seat.side), cause: 'abandon' }
      seat.gone = true
    } else data.seats.splice(data.seats.indexOf(seat), 1)
    this.closed = data.seats.every((other) => other.gone)
    this.drop(seat.token)
  }

  private move(seat: Seat, ply: number, san: string) {
    const { data, chess } = this
    if (this.outOfTime()) return this.refresh()
    const expected = data.started && !this.over && chess.turn() === seat.side && ply === data.moves.length
    try {
      if (!expected) throw new Error('fuera de turno')
      const move = chess.move(san)
      data.moves.push(move.san)
      this.pressClock(showTime(move))
    } catch {
      this.tell(seat)
      return
    }
    // Seguir jugando es rechazar las tablas que ofreció el rival.
    for (const other of data.seats) if (other !== seat) other.offersDraw = false
    this.refresh()
  }

  // La primera jugada de cada uno no gasta tiempo: el rival puede estar todavía entrando.
  private pressClock(delay: number) {
    const { clock, moves } = this.data
    if (!clock) return
    stopClock(clock, true)
    if (moves.length > 1) runClock(clock, this.chess.turn(), delay)
  }

  private outOfTime() {
    const { data, chess } = this
    const { clock } = data
    if (!clock?.turn || this.over || timeLeft(clock, clock.turn) > 0) return false
    const winner = opposite(clock.turn)
    data.ending = { winner: canMate(chess, winner) ? winner : null, cause: 'time' }
    return true
  }

  private draw(seat: Seat) {
    const { data } = this
    if (!data.started || this.over) return
    if (data.seats.some((other) => other !== seat && other.offersDraw)) data.ending = { winner: null, cause: 'draw' }
    else if (data.moves.length >= seat.offersFrom) {
      seat.offersDraw = true
      seat.offersFrom = data.moves.length + PLIES_BETWEEN_OFFERS
    }
    this.refresh()
  }

  private decline(seat: Seat) {
    for (const other of this.data.seats) if (other !== seat) other.offersDraw = false
    this.refresh()
  }

  private resign(seat: Seat) {
    if (!this.data.started || this.over) return
    this.data.ending = { winner: opposite(seat.side), cause: 'resign' }
    this.refresh()
  }

  private rematch(seat: Seat) {
    const { data } = this
    if (!data.started || !this.over || data.seats.some((other) => other.gone)) return
    seat.wantsRematch = true
    if (data.seats.every((other) => other.wantsRematch)) {
      this.chess = new Chess()
      data.moves = []
      data.ending = null
      data.game++
      data.clock = data.time ? createClock(data.time) : null
      for (const other of data.seats) {
        if (!data.hostSide) other.side = opposite(other.side)
        other.wantsRematch = false
        other.offersFrom = 0
      }
    }
    this.refresh()
  }

  private refresh() {
    if (this.lines.size === 2) this.data.started = true
    this.keepScore()
    this.recount()
    this.announce()
  }

  private keepScore() {
    const { data, chess } = this
    if (!this.over || data.counted === data.game) return
    data.counted = data.game
    if (data.clock) stopClock(data.clock)
    const winner = data.ending ? data.ending.winner : chess.isCheckmate() ? opposite(chess.turn()) : null
    if (!winner) data.drawn++
    for (const seat of data.seats) {
      if (seat.side === winner) seat.won++
      seat.offersDraw = false
    }
  }

  // Si falta uno solo, tiene un plazo para volver; si faltan los dos, solo corre el de la sala vacía.
  private recount() {
    const { data, lines } = this
    const waiting = !lines.size ? 'anyone' : lines.size === 1 && data.started && !this.over ? 'rival' : null
    if (waiting === data.waiting) return false
    data.waiting = waiting
    data.deadline = waiting ? Date.now() + (waiting === 'rival' ? GRACE_MS : EMPTY_MS) : 0
    return true
  }

  private announce() {
    for (const seat of this.data.seats) this.tell(seat)
  }

  private tell(seat: Seat) {
    const { data, lines } = this
    const { clock } = data
    const rival = data.seats.find((other) => other !== seat)
    lines.get(seat.token)?.({
      type: 'state',
      code: data.code,
      token: seat.token,
      side: seat.side,
      game: data.game,
      moves: data.moves,
      started: data.started,
      ending: data.ending,
      time: data.time,
      clock: clock && { w: timeLeft(clock, 'w'), b: timeLeft(clock, 'b'), turn: clock.turn, delay: Math.max(0, clock.from - Date.now()) },
      score: { won: seat.won, lost: rival?.won ?? 0, drawn: data.drawn },
      offer: seat.offersDraw ? 'mine' : rival?.offersDraw ? 'rival' : data.moves.length < seat.offersFrom ? 'spent' : null,
      swaps: !data.hostSide,
      rival: {
        joined: !!rival,
        here: !!rival && lines.has(rival.token),
        gone: !!rival?.gone,
        returnsIn: data.waiting === 'rival' ? Math.max(0, Math.ceil((data.deadline - Date.now()) / 1000)) : null,
        wantsRematch: !!rival?.wantsRematch,
      },
      wantsRematch: seat.wantsRematch,
    })
  }
}

export class Pace {
  private from = 0
  private count = 0

  exceeded() {
    const now = Date.now()
    if (now - this.from > PACE_MS) {
      this.from = now
      this.count = 0
    }
    return ++this.count > MESSAGES_PER_PACE
  }
}

export function pickCode() {
  const picks = crypto.getRandomValues(new Uint32Array(CODE_LENGTH))
  return [...picks].map((n) => CODE_ALPHABET[n % CODE_ALPHABET.length]).join('')
}

export function readMessage(text: string): ClientMessage | null {
  let data: Record<string, unknown>
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  const { type, code, token, ply, san, side, time } = data ?? {}
  if (type === 'create') return { type, side: side === 'w' || side === 'b' ? side : undefined, time: TIMES.find((known) => known === time) }
  if (type === 'resign' || type === 'draw' || type === 'decline' || type === 'rematch' || type === 'leave') return { type }
  if (type === 'join' && typeof code === 'string') return { type, code, token: typeof token === 'string' ? token : undefined }
  if (type === 'resume' && typeof code === 'string' && typeof token === 'string') return { type, code, token }
  if (type === 'move' && typeof ply === 'number' && typeof san === 'string') return { type, ply, san }
  return null
}
