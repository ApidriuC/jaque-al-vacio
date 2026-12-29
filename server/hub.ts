import { cleanCode, type Refusal } from '../src/net/protocol.ts'
import { pickCode, readMessage, Room, type Choices, type Send } from './room.ts'

const MAX_ROOMS = 2000

export class Hub {
  private rooms = new Map<string, Room>()
  private timers = new Map<Room, ReturnType<typeof setTimeout>>()

  get size() {
    return this.rooms.size
  }

  connect(send: Send) {
    let room: Room | undefined
    let token: string | null = null
    // Cada conexión tiene su propia función: así se reconoce si otra ya tomó su puesto.
    const reply: Send = (message) => {
      if (message.type === 'refused') token = null
      send(message)
    }
    const refuse = (reason: Refusal) => reply({ type: 'refused', reason })

    return {
      receive: (text: string) => {
        const message = readMessage(text)
        if (!message) return
        if (room && token) {
          room.receive(token, message)
          if (message.type === 'leave') token = null
        } else {
          if (message.type === 'create') {
            if (this.rooms.size >= MAX_ROOMS) return refuse('crowded')
            room = this.open(message)
          } else if (message.type === 'join' || message.type === 'resume') {
            room = this.rooms.get(cleanCode(message.code))
            if (!room) return refuse('missing')
          } else return
          token = room.enter(message, reply)
        }
        this.settle(room)
      },
      close: () => {
        if (!room || !token) return
        room.drop(token)
        token = null
        this.settle(room)
      },
    }
  }

  private open(choices: Choices) {
    let code: string
    do code = pickCode()
    while (this.rooms.has(code))
    const room = new Room(code, choices)
    this.rooms.set(code, room)
    return room
  }

  private settle(room: Room) {
    const timer = this.timers.get(room)
    if (timer) clearTimeout(timer)
    this.timers.delete(room)
    if (room.closed) this.rooms.delete(room.data.code)
    else if (room.wakeAt) {
      this.timers.set(room, setTimeout(() => {
        room.wake()
        this.settle(room)
      }, room.wakeAt - Date.now()))
    }
  }
}
