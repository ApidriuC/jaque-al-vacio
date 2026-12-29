import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Hub } from '../server/hub'
import { EMPTY_MS, GRACE_MS } from '../server/room'
import app from '../worker/index'
import { networkOf } from '../worker/network'
import { MAX_ENTRIES, Portero, WINDOW_MS } from '../worker/portero'
import { CHECK_MS, MAX_STRANGERS, SILENCE_MS } from '../worker/sala'
import { Cloud, stubCloud } from './cloud'
import type { ClientMessage, RoomState, ServerMessage } from '../src/net/protocol'

let hub: Hub | Cloud
beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function visitor(first?: ClientMessage) {
  const inbox: ServerMessage[] = []
  const line = hub.connect((message) => inbox.push(message))
  const client = {
    inbox,
    say: (message: ClientMessage) => line.receive(JSON.stringify(message)),
    raw: line.receive,
    drop: line.close,
    get last() {
      return inbox.at(-1)
    },
    get state() {
      return inbox.filter((m): m is RoomState => m.type === 'state').at(-1)!
    },
  }
  if (first) client.say(first)
  return client
}

function duel() {
  const host = visitor({ type: 'create' })
  const guest = visitor({ type: 'join', code: host.state.code })
  const [white, black] = host.state.side === 'w' ? [host, guest] : [guest, host]
  return { host, guest, white, black }
}

const play = (players: ReturnType<typeof duel>, ...moves: string[]) =>
  moves.forEach((san, ply) => (ply % 2 ? players.black : players.white).say({ type: 'move', ply, san }))

const hosts = [
  ['en Node', () => new Hub()],
  ['en Cloudflare', () => new Cloud(false)],
  ['en Cloudflare, dormidas entre mensajes', () => new Cloud(true)],
] as const

describe.each(hosts)('salas %s', (_, host) => {
  beforeEach(() => {
    stubCloud()
    hub = host()
  })

  it('empieza cuando están los dos, con bandos opuestos', () => {
    const host = visitor({ type: 'create' })
    expect(host.state).toMatchObject({ started: false, rival: { here: false } })
    const guest = visitor({ type: 'join', code: host.state.code.toLowerCase() })
    expect(host.state).toMatchObject({ started: true, rival: { here: true } })
    expect(guest.state.side).not.toBe(host.state.side)
    expect(guest.state.token).not.toBe(host.state.token)
  })

  it('rechaza salas que no existen o ya están llenas', () => {
    const { host } = duel()
    expect(visitor({ type: 'join', code: 'ZZZZZ' }).last).toEqual({ type: 'refused', reason: 'missing' })
    expect(visitor({ type: 'join', code: host.state.code }).last).toEqual({ type: 'refused', reason: 'full' })
  })

  it('reparte las jugadas y rechaza las ilegales, repetidas o fuera de turno', () => {
    const game = duel()
    game.black.say({ type: 'move', ply: 0, san: 'e5' })
    game.white.say({ type: 'move', ply: 0, san: 'Ke2' })
    expect(game.white.state.moves).toEqual([])
    game.white.say({ type: 'move', ply: 0, san: 'e4' })
    game.white.say({ type: 'move', ply: 0, san: 'e4' })
    game.white.say({ type: 'move', ply: 1, san: 'd4' })
    expect(game.black.state.moves).toEqual(['e4'])
  })

  it('termina al dar mate y no acepta más jugadas ni rendiciones', () => {
    const game = duel()
    play(game, 'f3', 'e5', 'g4', 'Qh4#')
    game.white.say({ type: 'move', ply: 4, san: 'a3' })
    game.white.say({ type: 'resign' })
    expect(game.white.state).toMatchObject({ moves: ['f3', 'e5', 'g4', 'Qh4#'], ending: null })
  })

  it('da la victoria al rival de quien se rinde', () => {
    const game = duel()
    game.white.say({ type: 'resign' })
    expect(game.black.state.ending).toEqual({ winner: 'b', cause: 'resign' })
  })

  it('la revancha empieza cuando ambos la piden y cambia los bandos', () => {
    const game = duel()
    const before = game.host.state.side
    game.host.say({ type: 'rematch' })
    expect(game.host.state.wantsRematch).toBe(false)
    game.white.say({ type: 'resign' })
    game.host.say({ type: 'rematch' })
    expect(game.guest.state).toMatchObject({ game: 0, rival: { wantsRematch: true } })
    game.guest.say({ type: 'rematch' })
    expect(game.host.state).toMatchObject({ game: 1, moves: [], ending: null, wantsRematch: false })
    expect(game.host.state.side).not.toBe(before)
  })

  it('permite volver a la partida con el mismo puesto', () => {
    const game = duel()
    play(game, 'e4')
    const { code, token, side } = game.guest.state
    game.guest.drop()
    expect(game.host.state.rival).toMatchObject({ here: false, returnsIn: GRACE_MS / 1000 })
    vi.advanceTimersByTime(GRACE_MS / 2)
    expect(visitor({ type: 'resume', code, token: 'otro' }).last).toEqual({ type: 'refused', reason: 'missing' })
    const back = visitor({ type: 'resume', code, token })
    expect(back.state).toMatchObject({ side, moves: ['e4'] })
    vi.advanceTimersByTime(GRACE_MS)
    expect(game.host.state).toMatchObject({ ending: null, rival: { here: true, returnsIn: null } })
  })

  it('pierde quien no vuelve a tiempo, pero el reloj no corre si faltan los dos', () => {
    const game = duel()
    const { code, token, side } = game.host.state
    game.guest.drop()
    game.host.drop()
    vi.advanceTimersByTime(GRACE_MS * 2)
    const back = visitor({ type: 'resume', code, token })
    expect(back.state.ending).toBeNull()
    vi.advanceTimersByTime(GRACE_MS)
    expect(back.state.ending).toEqual({ winner: side, cause: 'abandon' })
  })

  it('si alguien abre su puesto en otra ventana, la anterior queda por fuera', () => {
    const game = duel()
    const { code, token } = game.guest.state
    const second = visitor({ type: 'resume', code, token })
    expect(game.guest.last).toEqual({ type: 'refused', reason: 'elsewhere' })
    game.guest.drop()
    expect(game.host.state.rival.here).toBe(true)
    expect(second.state.started).toBe(true)
  })

  it('el enlace propio abierto en otra pestaña entra como rival, y sin nadie conectado recupera el puesto', () => {
    const host = visitor({ type: 'create' })
    const { code, token, side } = host.state
    host.drop()
    const back = visitor({ type: 'join', code, token })
    expect(back.state).toMatchObject({ side, token, started: false, rival: { joined: false } })
    const other = visitor({ type: 'join', code, token })
    expect(other.state).toMatchObject({ started: true, rival: { joined: true } })
    expect(other.state.side).not.toBe(side)
    other.drop()
    expect(visitor({ type: 'join', code, token: other.state.token }).state.side).toBe(other.state.side)
  })

  it('salir a mitad de partida la entrega y cierra la revancha', () => {
    const game = duel()
    game.white.say({ type: 'leave' })
    expect(game.black.state).toMatchObject({ ending: { winner: 'b', cause: 'abandon' }, rival: { gone: true } })
    game.black.say({ type: 'rematch' })
    expect(game.black.state.wantsRematch).toBe(false)
    game.black.say({ type: 'leave' })
    expect(hub.size).toBe(0)
  })

  it('borra las salas que nadie usa', () => {
    const host = visitor({ type: 'create' })
    host.drop()
    vi.advanceTimersByTime(EMPTY_MS - 1)
    expect(hub.size).toBe(1)
    vi.advanceTimersByTime(1)
    expect(hub.size).toBe(0)
    visitor({ type: 'create' }).say({ type: 'leave' })
    expect(hub.size).toBe(0)
  })

  it('ignora mensajes que no entiende', () => {
    const host = visitor({ type: 'create' })
    for (const text of ['', 'null', '[]', '{"type":"move"}', '{"type":"move","ply":"0","san":{}}', '{"type":"otro"}']) host.raw(text)
    expect(host.inbox).toHaveLength(1)
  })
})

describe('conexiones que Cloudflare pierde sin avisar', () => {
  let cloud: Cloud
  beforeEach(() => {
    stubCloud()
    hub = cloud = new Cloud(true)
  })

  it('da por ausente a quien deja de responder, sin tocar a los demás', () => {
    const inbox: ServerMessage[] = []
    const host = cloud.connect((message) => inbox.push(message))
    host.receive('{"type":"create"}')
    const guest = visitor({ type: 'join', code: (inbox[0] as RoomState).code })
    vi.advanceTimersByTime(SILENCE_MS * 3)
    expect(guest.state.rival.here).toBe(true)
    host.silence()
    vi.advanceTimersByTime(CHECK_MS)
    expect(guest.state).toMatchObject({ ending: null, rival: { here: false, returnsIn: GRACE_MS / 1000 } })
    vi.advanceTimersByTime(GRACE_MS)
    expect(guest.state.ending).toEqual({ winner: guest.state.side, cause: 'abandon' })
  })

  it('conserva la partida si el servicio se reinicia, y la borra si nadie vuelve', () => {
    const game = duel()
    play(game, 'e4', 'e5')
    const { code, token } = game.host.state
    const [table] = cloud.tables.values()
    table.restart()
    const back = visitor({ type: 'resume', code, token })
    expect(back.state).toMatchObject({ moves: ['e4', 'e5'], ending: null, rival: { here: false } })
    table.restart()
    vi.advanceTimersByTime(CHECK_MS + EMPTY_MS)
    expect(cloud.size).toBe(0)
  })
})

describe('topes contra el abuso', () => {
  let cloud: Cloud
  beforeEach(() => {
    stubCloud()
    hub = cloud = new Cloud(true)
  })

  it('cierra la conexión de quien no puede entrar', () => {
    const { code } = visitor({ type: 'create' }).state
    visitor({ type: 'join', code })
    const inbox: ServerMessage[] = []
    const third = cloud.connect((message) => inbox.push(message))
    third.receive(JSON.stringify({ type: 'join', code }))
    expect(inbox).toEqual([{ type: 'refused', reason: 'full' }])
    expect(third.open).toBe(false)
  })

  it('una avalancha de curiosos no saca a los jugadores ni impide volver', () => {
    const game = duel()
    const { code, token } = game.guest.state
    const curious = Array.from({ length: MAX_STRANGERS + 6 }, () => {
      vi.advanceTimersByTime(1)
      return cloud.visit(code)
    })
    expect(curious.map((socket) => socket.readyState === 1)).toEqual(curious.map((_, i) => i >= curious.length - MAX_STRANGERS))
    expect(game.host.state.rival.here).toBe(true)
    game.guest.drop()
    expect(visitor({ type: 'resume', code, token }).state.rival.here).toBe(true)
  })

  it('despide a quien se conecta y no dice nada', () => {
    const { code } = visitor({ type: 'create' }).state
    const silent = cloud.visit(code)
    vi.advanceTimersByTime(CHECK_MS)
    expect(silent.readyState).toBe(3)
    expect(cloud.size).toBe(1)
  })

  it('bloquea un minuto a la red que se pasa del tope, sin tocar a las demás ni a las salas', async () => {
    const reached: string[] = [], stores = new Map<string, Map<string, unknown>>(), porters = new Map<string, Portero>()
    const porterOf = (network: string) => {
      const stored = stores.get(network) ?? new Map<string, unknown>()
      stores.set(network, stored)
      const porter: Portero = porters.get(network) ?? new Portero({
        storage: {
          kv: { get: (key: string) => stored.get(key), put: (key: string, value: unknown) => stored.set(key, value) },
          setAlarm: async (at: number) => void setTimeout(() => void porter.alarm(), at - Date.now()),
          deleteAll: async () => stored.clear(),
        },
      } as unknown as DurableObjectState)
      porters.set(network, porter)
      return porter
    }
    const env = {
      SALAS: { getByName: (code: string) => ({ fetch: async () => (reached.push(code), new Response(null, { status: 200 })) }) },
      PORTERO: { getByName: porterOf },
    }
    const knock = async (address: string) => {
      const request = new Request('https://salas/salas?sala=ABCDE', { headers: { upgrade: 'websocket', 'cf-connecting-ip': address } })
      return (await app.fetch!(request as never, env as never)).status
    }
    for (let i = 0; i < MAX_ENTRIES; i++) expect(await knock(`2800:e2:1:2::${i + 1}`)).toBe(200)
    expect(await knock('2800:e2:1:2:9:9:9:9')).toBe(429)
    expect(await knock('190.1.2.3')).toBe(200)
    expect(reached).toHaveLength(MAX_ENTRIES + 1)
    expect(stores.get('190.1.2.3')!.size).toBe(0)

    vi.advanceTimersByTime(WINDOW_MS / 2)
    porters.clear()
    expect(await knock('2800:e2:1:2::1')).toBe(429)
    vi.advanceTimersByTime(WINDOW_MS / 2)
    expect(await knock('2800:e2:1:2::1')).toBe(200)
  })

  it.each([
    ['190.85.1.7', '190.85.1.7'],
    ['2800:e2:1:2:3:4:5:6', '2800:e2:1:2'],
    ['2800:e2::1', '2800:e2:0:0'],
    ['2800::5:6:7:8:9', '2800:0:0:5'],
  ])('reconoce la red de %s', (address, network) => expect(networkOf(address)).toBe(network))
})
