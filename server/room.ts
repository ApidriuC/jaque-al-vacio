import { Chess } from 'chess.js'
import { CODE_ALPHABET, CODE_LENGTH, type ClientMessage, type Ending, type Refusal, type ServerMessage, type Side } from '../src/net/protocol.ts'

export const GRACE_MS = 120_000
export const EMPTY_MS = 15 * 60_000
export const MAX_MESSAGE = 1024
const PACE_MS = 15_000
const MESSAGES_PER_PACE = 60

export type Send = (message: ServerMessage) => void

interface Seat {
  token: string
  side: Side
  gone: boolean
  wantsRematch: boolean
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
}

const opposite = (side: Side): Side => (side === 'w' ? 'b' : 'w')

export class Room {
  readonly data: RoomData
  closed = false
  private lines = new Map<string, Send>()
  private chess = new Chess()

  constructor(from: string | RoomData) {
    this.data = typeof from === 'string'
      ? { code: from, seats: [], started: false, game: 0, moves: [], ending: null, waiting: null, deadline: 0 }
      : from
    for (const san of this.data.moves) this.chess.move(san)
  }

  get wakeAt() {
    return this.data.waiting ? this.data.deadline : null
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
    if (this.recount()) return this.announce()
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
    const side = host ? opposite(host.side) : Math.random() < 0.5 ? 'w' : 'b'
    const seat: Seat = { token: crypto.randomUUID(), side, gone: false, wantsRematch: false }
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
    const expected = data.started && !this.over && chess.turn() === seat.side && ply === data.moves.length
    try {
      if (!expected) throw new Error('fuera de turno')
      data.moves.push(chess.move(san).san)
    } catch {
      this.tell(seat)
      return
    }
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
      for (const other of data.seats) {
        other.side = opposite(other.side)
        other.wantsRematch = false
      }
    }
    this.refresh()
  }

  private refresh() {
    if (this.lines.size === 2) this.data.started = true
    this.recount()
    this.announce()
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
  const { type, code, token, ply, san } = data ?? {}
  if (type === 'create' || type === 'resign' || type === 'rematch' || type === 'leave') return { type }
  if (type === 'join' && typeof code === 'string') return { type, code, token: typeof token === 'string' ? token : undefined }
  if (type === 'resume' && typeof code === 'string' && typeof token === 'string') return { type, code, token }
  if (type === 'move' && typeof ply === 'number' && typeof san === 'string') return { type, ply, san }
  return null
}
