import { MAX_MESSAGE, Pace, readMessage, Room, type RoomData, type Send } from '../server/room.ts'
import { PING, PONG, type ClientMessage } from '../src/net/protocol.ts'

export const CHECK_MS = 30_000
export const SILENCE_MS = 75_000
export const MAX_STRANGERS = 4
export const PATIENCE_MS = 10_000
export const NEW_ROOM = 'nueva'
const STORED = 'sala'

interface Badge {
  since: number
  newCode: string | null
  token: string | null
}

const badgeOf = (socket: WebSocket) => socket.deserializeAttachment() as Badge
const setToken = (socket: WebSocket, token: string | null) => socket.serializeAttachment({ ...badgeOf(socket), token })

// Cloudflare saca la sala de la memoria entre mensajes sin cortar las conexiones:
// el estado se guarda tras cada cambio y el puesto de cada quien viaja en su conexión.
export class Sala {
  private ctx: DurableObjectState
  private room: Room | null = null
  private saved = ''
  private paces = new WeakMap<WebSocket, Pace>()

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))
    this.saved = ctx.storage.kv.get<string>(STORED) ?? ''
    if (!this.saved) return
    this.room = new Room(JSON.parse(this.saved) as RoomData)
    for (const [socket, token] of this.seated()) this.room.reattach(token, this.lineTo(socket))
  }

  fetch(request: Request) {
    const newCode = new URL(request.url).searchParams.get(NEW_ROOM)
    if (newCode && this.room) return new Response(null, { status: 409 })
    // Entra el recién llegado y sale el más viejo sin puesto: así nadie bloquea la sala llenándola.
    const strangers = this.strangers()
    if (strangers.length >= MAX_STRANGERS) strangers[0].close(1013)
    const { 0: client, 1: socket } = new WebSocketPair()
    this.ctx.acceptWebSocket(socket)
    socket.serializeAttachment({ since: Date.now(), newCode, token: null } satisfies Badge)
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(socket: WebSocket, text: string | ArrayBuffer) {
    if (typeof text !== 'string' || text.length > MAX_MESSAGE || this.paceOf(socket).exceeded()) {
      socket.close(1008)
      return this.webSocketClose(socket)
    }
    const message = readMessage(text)
    if (!message) return
    const { token } = badgeOf(socket)
    if (this.room && token) {
      this.room.receive(token, message)
      if (message.type === 'leave') setToken(socket, null)
    } else this.enter(socket, message)
    await this.settle()
  }

  async webSocketClose(socket: WebSocket) {
    const { token } = badgeOf(socket)
    if (!token) return
    setToken(socket, null)
    this.room?.drop(token)
    await this.settle()
  }

  webSocketError(socket: WebSocket) {
    return this.webSocketClose(socket)
  }

  async alarm() {
    for (const [socket, token] of this.seated()) {
      const heard = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? badgeOf(socket).since
      if (Date.now() - heard < SILENCE_MS) continue
      setToken(socket, null)
      socket.close(1001)
      this.room?.drop(token)
    }
    for (const socket of this.strangers()) if (Date.now() - badgeOf(socket).since > PATIENCE_MS) socket.close(1008)
    this.room?.wake()
    await this.settle()
  }

  private enter(socket: WebSocket, message: ClientMessage) {
    const line = this.lineTo(socket)
    if (message.type === 'create') {
      const { newCode } = badgeOf(socket)
      if (!newCode || this.room) return line({ type: 'refused', reason: 'crowded' })
      this.room = new Room(newCode, message)
    } else if (message.type !== 'join' && message.type !== 'resume') return
    if (!this.room) return line({ type: 'refused', reason: 'missing' })
    const token = this.room.enter(message, line)
    if (token) setToken(socket, token)
  }

  private lineTo(socket: WebSocket): Send {
    return (message) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
      if (message.type !== 'refused') return
      setToken(socket, null)
      socket.close(1000)
    }
  }

  private seated() {
    return this.ctx.getWebSockets().flatMap((socket): [WebSocket, string][] => {
      const { token } = badgeOf(socket)
      return token ? [[socket, token]] : []
    })
  }

  private strangers() {
    return this.ctx.getWebSockets()
      .filter((socket) => socket.readyState === WebSocket.OPEN && !badgeOf(socket).token)
      .sort((a, b) => badgeOf(a).since - badgeOf(b).since)
  }

  private paceOf(socket: WebSocket) {
    const pace = this.paces.get(socket) ?? new Pace()
    this.paces.set(socket, pace)
    return pace
  }

  private async settle() {
    const { room } = this
    const { storage } = this.ctx
    if (!room) return
    if (room.closed) {
      this.room = null
      this.saved = ''
      return storage.deleteAll()
    }
    const data = JSON.stringify(room.data)
    if (data !== this.saved) storage.kv.put(STORED, (this.saved = data))
    // Mientras haya alguien, se revisa cada tanto que siga ahí: quien pierde la señal no avisa.
    const check = this.seated().length ? Date.now() + CHECK_MS : Infinity
    await storage.setAlarm(Math.min(check, room.wakeAt ?? Infinity))
  }
}
