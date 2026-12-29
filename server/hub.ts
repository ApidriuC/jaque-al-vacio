import { Chess } from 'chess.js'
import { cleanCode, CODE_ALPHABET, CODE_LENGTH, type ClientMessage, type Ending, type Refusal, type ServerMessage, type Side } from '../src/net/protocol.ts'

export const GRACE_MS = 120_000
export const EMPTY_MS = 15 * 60_000
const MAX_ROOMS = 2000

type Send = (message: ServerMessage) => void

interface Player {
  token: string
  side: Side
  send: Send | null
  gone: boolean
  wantsRematch: boolean
}

const opposite = (side: Side): Side => (side === 'w' ? 'b' : 'w')

class Room {
  readonly code: string
  readonly players: Player[] = []
  started = false
  private chess = new Chess()
  private game = 0
  private ending: Ending | null = null
  private grace?: ReturnType<typeof setTimeout>
  private expiry?: ReturnType<typeof setTimeout>
  private deadline = 0
  private onEmpty: () => void

  constructor(code: string, onEmpty: () => void) {
    this.code = code
    this.onEmpty = onEmpty
  }

  private get over() {
    return !!this.ending || this.chess.isGameOver()
  }

  private rivalOf(player: Player) {
    return this.players.find((other) => other !== player)
  }

  owner(token?: string) {
    return this.players.find((player) => player.token === token && !player.gone)
  }

  seat(send: Send) {
    const [host] = this.players
    const side = host ? opposite(host.side) : Math.random() < 0.5 ? 'w' : 'b'
    const player: Player = { token: crypto.randomUUID(), side, send, gone: false, wantsRematch: false }
    this.players.push(player)
    this.refresh()
    return player
  }

  arrive(player: Player, send: Send) {
    player.send?.({ type: 'refused', reason: 'elsewhere' })
    player.send = send
    this.refresh()
  }

  drop(player: Player) {
    player.send = null
    this.refresh()
  }

  leave(player: Player) {
    if (this.started) {
      if (!this.over) this.ending = { winner: opposite(player.side), cause: 'abandon' }
      player.gone = true
    } else this.players.splice(this.players.indexOf(player), 1)
    this.drop(player)
    if (this.players.every((other) => other.gone)) this.close()
  }

  move(player: Player, ply: number, san: string) {
    const expected = this.started && !this.over && this.chess.turn() === player.side && ply === this.chess.history().length
    try {
      if (!expected) throw new Error('fuera de turno')
      this.chess.move(san)
    } catch {
      this.tell(player)
      return
    }
    this.refresh()
  }

  resign(player: Player) {
    if (!this.started || this.over) return
    this.ending = { winner: opposite(player.side), cause: 'resign' }
    this.refresh()
  }

  rematch(player: Player) {
    if (!this.started || !this.over || this.players.some((other) => other.gone)) return
    player.wantsRematch = true
    if (this.players.every((other) => other.wantsRematch)) {
      this.chess = new Chess()
      this.ending = null
      this.game++
      for (const other of this.players) {
        other.side = opposite(other.side)
        other.wantsRematch = false
      }
    }
    this.refresh()
  }

  private refresh() {
    const present = this.players.filter((player) => player.send)
    if (present.length === 2) this.started = true
    this.watchAbsence(present)
    clearTimeout(this.expiry)
    if (!present.length) this.expiry = setTimeout(() => this.close(), EMPTY_MS)
    for (const player of present) this.tell(player)
  }

  // Si falta uno solo, tiene un plazo para volver; si faltan los dos, el reloj no corre.
  private watchAbsence(present: Player[]) {
    if (!this.started || this.over || present.length !== 1) {
      clearTimeout(this.grace)
      this.grace = undefined
      return
    }
    if (this.grace) return
    this.deadline = Date.now() + GRACE_MS
    this.grace = setTimeout(() => {
      this.ending = { winner: present[0].side, cause: 'abandon' }
      this.refresh()
    }, GRACE_MS)
  }

  private tell(player: Player) {
    const rival = this.rivalOf(player)
    player.send?.({
      type: 'state',
      code: this.code,
      token: player.token,
      side: player.side,
      game: this.game,
      moves: this.chess.history(),
      started: this.started,
      ending: this.ending,
      rival: {
        joined: !!rival,
        here: !!rival?.send,
        gone: !!rival?.gone,
        returnsIn: this.grace ? Math.max(0, Math.ceil((this.deadline - Date.now()) / 1000)) : null,
        wantsRematch: !!rival?.wantsRematch,
      },
      wantsRematch: player.wantsRematch,
    })
  }

  private close() {
    clearTimeout(this.grace)
    clearTimeout(this.expiry)
    this.onEmpty()
  }
}

export class Hub {
  private rooms = new Map<string, Room>()

  get size() {
    return this.rooms.size
  }

  connect(send: Send) {
    let room: Room | undefined
    let player: Player | undefined
    // Cada conexión tiene su propia función: así se reconoce si otra ya tomó su puesto.
    const reply: Send = (message) => {
      if (message.type === 'refused' && message.reason === 'elsewhere') room = player = undefined
      send(message)
    }
    const refuse = (reason: Refusal) => reply({ type: 'refused', reason })

    const enter = (message: ClientMessage) => {
      if (message.type === 'create') {
        if (this.rooms.size >= MAX_ROOMS) return refuse('crowded')
        room = this.open()
        player = room.seat(reply)
      } else if (message.type === 'join') {
        const found = this.rooms.get(cleanCode(message.code))
        if (!found) return refuse('missing')
        const own = found.owner(message.token)
        const full = found.started || found.players.length > 1
        if (full && !own) return refuse('full')
        room = found
        // Un puesto propio que sigue conectado es de otra pestaña: si hay lugar, esta entra como rival.
        if (own && (full || !own.send)) room.arrive((player = own), reply)
        else player = room.seat(reply)
      } else if (message.type === 'resume') {
        const found = this.rooms.get(cleanCode(message.code))
        const own = found?.owner(message.token)
        if (!found || !own) return refuse('missing')
        room = found
        room.arrive((player = own), reply)
      }
    }

    return {
      receive: (text: string) => {
        const message = parse(text)
        if (!message) return
        if (!room || !player) return enter(message)
        if (message.type === 'move') room.move(player, message.ply, message.san)
        else if (message.type === 'resign') room.resign(player)
        else if (message.type === 'rematch') room.rematch(player)
        else if (message.type === 'leave') {
          room.leave(player)
          room = player = undefined
        }
      },
      close: () => {
        if (room && player) room.drop(player)
        room = player = undefined
      },
    }
  }

  private open() {
    let code: string
    do {
      const picks = crypto.getRandomValues(new Uint32Array(CODE_LENGTH))
      code = [...picks].map((n) => CODE_ALPHABET[n % CODE_ALPHABET.length]).join('')
    } while (this.rooms.has(code))
    const room = new Room(code, () => this.rooms.delete(code))
    this.rooms.set(code, room)
    return room
  }
}

function parse(text: string): ClientMessage | null {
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
