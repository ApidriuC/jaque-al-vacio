import { read, write } from '../game/settings'
import { PING, PONG, ROOM_PARAMETER, ROOMS_PATH, type ClientMessage, type Refusal, type RoomState, type ServerMessage, type Side } from './protocol'

const SEAT_KEY = 'jaque-al-vacio:sala'
const PULSE_MS = 20_000
const STALL_MS = 8000
const QUICK_RETRIES = 18

// Sin definir, las salas están en el mismo servidor que la página; vacía, no hay salas.
const SERVER = import.meta.env.VITE_SALAS as string | undefined
export const hasRooms = SERVER !== ''

interface Seat {
  code: string
  token: string
}

// El puesto es de cada pestaña; la copia compartida solo sirve para volver después de cerrarla.
const tabSeat = (): Seat | null => read(SEAT_KEY, sessionStorage)
const savedSeat = (): Seat | null => tabSeat() ?? read(SEAT_KEY)

export class RoomClient {
  onState: (state: RoomState) => void = () => {}
  onRefused: (reason: Refusal) => void = () => {}
  onConnection: (connected: boolean) => void = () => {}
  connected = false
  private socket: WebSocket | null = null
  private request: ClientMessage | null = null
  private attempts = 0
  private timer = 0
  private pulse = 0
  private unanswered = false
  private offSince = 0

  constructor() {
    const hurry = () => {
      if (!document.hidden && this.request && !this.socket) this.open()
    }
    addEventListener('online', hurry)
    document.addEventListener('visibilitychange', hurry)
  }

  get seat() {
    return savedSeat()?.code ?? null
  }

  get stalled() {
    return !!this.request && !this.connected && Date.now() - this.offSince > STALL_MS
  }

  get tabSeat(): string | null {
    return tabSeat()?.code ?? null
  }

  create(side?: Side, time?: string) {
    this.start({ type: 'create', side, time })
  }

  join(code: string) {
    const mine = tabSeat(), seat = savedSeat()
    if (mine?.code === code) this.start({ type: 'resume', ...mine })
    else this.start({ type: 'join', code, token: seat?.code === code ? seat.token : undefined })
  }

  send(message: ClientMessage) {
    if (this.connected) this.socket!.send(JSON.stringify(message))
  }

  leave() {
    if (!this.request) return
    // Sin conexión, la sala no se entera de la salida: el puesto queda guardado por si quiere volver.
    if (this.connected) this.forget()
    else write(SEAT_KEY, null, sessionStorage)
    this.send({ type: 'leave' })
    this.stop()
  }

  private start(request: ClientMessage) {
    this.stop()
    this.request = request
    this.offSince = Date.now()
    this.open()
  }

  private stop() {
    this.request = null
    this.attempts = 0
    this.connected = false
    clearTimeout(this.timer)
    clearInterval(this.pulse)
    const { socket } = this
    this.socket = null
    socket?.close()
  }

  private forget() {
    write(SEAT_KEY, null)
    write(SEAT_KEY, null, sessionStorage)
  }

  private open() {
    clearTimeout(this.timer)
    const { request } = this
    const query = request && 'code' in request ? `?${ROOM_PARAMETER}=${request.code}` : ''
    const socket = new WebSocket((SERVER ?? location.origin).replace(/^http/, 'ws').replace(/\/$/, '') + ROOMS_PATH + query)
    this.socket = socket
    socket.onopen = () => {
      if (socket !== this.socket) return
      socket.send(JSON.stringify(this.request))
      this.unanswered = false
      this.pulse = window.setInterval(() => this.beat(socket), PULSE_MS)
    }
    socket.onmessage = ({ data }) => {
      if (socket !== this.socket) return
      this.unanswered = false
      if (data !== PONG) this.receive(JSON.parse(data) as ServerMessage)
    }
    socket.onclose = () => this.lose(socket)
  }

  // Sin señal, el navegador puede tardar minutos en notar que la conexión murió.
  private beat(socket: WebSocket) {
    if (this.unanswered) return this.lose(socket)
    this.unanswered = true
    socket.send(PING)
  }

  private lose(socket: WebSocket) {
    if (socket !== this.socket) return
    clearInterval(this.pulse)
    this.socket = null
    if (this.connected) this.offSince = Date.now()
    this.connected = false
    socket.close()
    // Pasados unos dos minutos ya venció el plazo para volver: insistir seguido solo gastaría el cupo diario.
    const longest = this.attempts < QUICK_RETRIES ? 8000 : 60_000
    this.timer = window.setTimeout(() => this.open(), Math.min(longest, 600 * 2 ** this.attempts++))
    this.onConnection(false)
  }

  private receive(message: ServerMessage) {
    if (message.type === 'refused') {
      if (message.reason === 'missing') this.forget()
      if (message.reason === 'elsewhere') write(SEAT_KEY, null, sessionStorage)
      this.stop()
      this.onRefused(message.reason)
      return
    }
    const { code, token } = message
    if (this.request?.type !== 'resume') {
      this.request = { type: 'resume', code, token }
      write(SEAT_KEY, { code, token })
      write(SEAT_KEY, { code, token }, sessionStorage)
    }
    this.attempts = 0
    const returned = !this.connected
    this.connected = true
    if (returned) this.onConnection(true)
    this.onState(message)
  }
}
