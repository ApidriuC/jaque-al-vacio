import { pickCode } from '../server/room.ts'
import { cleanCode, ROOM_PARAMETER, ROOMS_PATH } from '../src/net/protocol.ts'
import { networkOf } from './network.ts'
import { NEW_ROOM } from './sala.ts'

export { Portero } from './portero.ts'
export { Sala } from './sala.ts'

interface Env {
  SALAS: DurableObjectNamespace
  PORTERO: DurableObjectNamespace
}

export default {
  async fetch(request, { SALAS, PORTERO }) {
    const url = new URL(request.url)
    if (url.pathname !== ROOMS_PATH) return new Response('No encontrado', { status: 404 })
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('Solo WebSocket', { status: 426 })
    const network = networkOf(request.headers.get('cf-connecting-ip') ?? '')
    const entry = await PORTERO.getByName(network).fetch(url.origin)
    if (entry.status === 429) return entry

    const code = cleanCode(url.searchParams.get(ROOM_PARAMETER) ?? '')
    if (code) {
      url.search = ''
      return SALAS.getByName(code).fetch(new Request(url, request))
    }
    let answer: Response
    let tries = 0
    do {
      const newCode = pickCode()
      url.search = `?${NEW_ROOM}=${newCode}`
      answer = await SALAS.getByName(newCode).fetch(new Request(url, request))
    } while (answer.status === 409 && ++tries < 5)
    return answer
  },
} satisfies ExportedHandler<Env>
