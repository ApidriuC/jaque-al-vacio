import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer, type WebSocket } from 'ws'
import { ROOMS_PATH } from '../src/net/protocol.ts'
import { Hub } from './hub.ts'

const HEARTBEAT_MS = 15_000
const MESSAGES_PER_BEAT = 60

interface UpgradableServer {
  on(event: 'upgrade', listener: (request: IncomingMessage, socket: Duplex, head: Buffer) => void): unknown
}

export const isRoomsRequest = (request: IncomingMessage) => request.url?.split('?')[0] === ROOMS_PATH

export function serveRooms(server: UpgradableServer) {
  const hub = new Hub()
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 })

  server.on('upgrade', (request, socket, head) => {
    if (isRoomsRequest(request)) sockets.handleUpgrade(request, socket, head, (client) => attend(hub, client))
  })
}

function attend(hub: Hub, socket: WebSocket) {
  const visitor = hub.connect((message) => socket.send(JSON.stringify(message)))
  let alive = true, received = 0

  // Un celular que pierde señal no avisa: si no responde al latido, se da por desconectado.
  const heartbeat = setInterval(() => {
    if (!alive) return socket.terminate()
    alive = false
    received = 0
    socket.ping()
  }, HEARTBEAT_MS)

  socket.on('pong', () => (alive = true))
  socket.on('error', () => socket.terminate())
  socket.on('message', (data) => {
    if (++received > MESSAGES_PER_BEAT) return socket.terminate()
    visitor.receive(String(data))
  })
  socket.on('close', () => {
    clearInterval(heartbeat)
    visitor.close()
  })
}
