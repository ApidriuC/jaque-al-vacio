import { vi } from 'vitest'
import { pickCode, type Send } from '../server/room'
import { cleanCode } from '../src/net/protocol'
import { NEW_ROOM, Sala } from '../worker/sala'

class FakeSocket {
  static OPEN = 1
  readyState = 1
  peer!: FakeSocket
  heard: Send = () => {}
  silent = false
  private badge: unknown = null

  serializeAttachment = (badge: unknown) => (this.badge = structuredClone(badge))
  deserializeAttachment = () => this.badge
  send = (text: string) => this.peer.heard(JSON.parse(text))
  close = () => {
    this.readyState = 3
  }
}

function fakePair() {
  const pair = [new FakeSocket(), new FakeSocket()]
  pair[0].peer = pair[1]
  pair[1].peer = pair[0]
  return pair
}

class FakeResponse {
  webSocket?: FakeSocket
  status: number
  constructor(_body: null, { status, webSocket }: { status: number; webSocket?: FakeSocket }) {
    this.status = status
    this.webSocket = webSocket
  }
}

export function stubCloud() {
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.stubGlobal('WebSocketPair', function () {
    return fakePair()
  })
  vi.stubGlobal('WebSocketRequestResponsePair', class {})
  vi.stubGlobal('Response', FakeResponse)
}

class Table {
  stored = new Map<string, string>()
  sockets: FakeSocket[] = []
  private sala?: Sala
  private timer?: ReturnType<typeof setTimeout>
  private sleeps: boolean

  constructor(sleeps: boolean) {
    this.sleeps = sleeps
  }

  get awake() {
    if (this.sleeps || !this.sala) this.sala = new Sala(this.context as unknown as DurableObjectState)
    return this.sala
  }

  restart() {
    this.sala = undefined
    for (const socket of this.sockets) socket.readyState = 3
  }

  private context = {
    setWebSocketAutoResponse: () => {},
    getWebSocketAutoResponseTimestamp: (socket: FakeSocket) => (socket.silent ? null : new Date()),
    acceptWebSocket: (socket: FakeSocket) => this.sockets.push(socket),
    getWebSockets: () => this.sockets.filter((socket) => socket.readyState === 1),
    storage: {
      kv: {
        get: (key: string) => this.stored.get(key),
        put: (key: string, value: string) => this.stored.set(key, value),
      },
      setAlarm: async (at: number) => {
        if (this.timer) clearTimeout(this.timer)
        this.timer = setTimeout(() => void this.awake.alarm(), at - Date.now())
      },
      deleteAll: async () => {
        if (this.timer) clearTimeout(this.timer)
        this.stored.clear()
      },
    },
  }
}

export class Cloud {
  tables = new Map<string, Table>()
  private sleeps: boolean

  constructor(sleeps: boolean) {
    this.sleeps = sleeps
  }

  get size() {
    return [...this.tables.values()].filter((table) => table.stored.size).length
  }

  visit(code: string) {
    const table = this.tables.get(code)!
    table.awake.fetch(new Request('https://salas/salas'))
    return table.sockets.at(-1)!
  }

  connect(send: Send) {
    let table: Table, socket: FakeSocket | undefined
    return {
      receive: (text: string) => {
        if (!socket) {
          const { type, code } = JSON.parse(text)
          const name = type === 'create' ? pickCode() : cleanCode(code)
          table = this.tables.get(name) ?? new Table(this.sleeps)
          this.tables.set(name, table)
          const url = `https://salas/salas${type === 'create' ? `?${NEW_ROOM}=${name}` : ''}`
          const { webSocket } = table.awake.fetch(new Request(url)) as unknown as FakeResponse
          socket = webSocket!.peer
          webSocket!.heard = send
        }
        void table.awake.webSocketMessage(socket as unknown as WebSocket, text)
      },
      close: () => {
        if (!socket) return
        socket.readyState = 3
        void table.awake.webSocketClose(socket as unknown as WebSocket)
      },
      silence: () => (socket!.silent = true),
      get open() {
        return socket?.readyState === FakeSocket.OPEN
      },
    }
  }
}
