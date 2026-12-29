export const MAX_ENTRIES = 20
export const WINDOW_MS = 60_000
const BLOCKED = 'bloqueada'

// Hay uno por red. Cuenta en memoria y solo guarda el bloqueo: Cloudflare lo saca de la memoria
// tras unos segundos quieto, y así una pausa corta no lo hace olvidar que la red se pasó.
export class Portero {
  private ctx: DurableObjectState
  private from = 0
  private count = 0

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx
  }

  async fetch() {
    const { storage } = this.ctx
    const now = Date.now()
    if (now - this.from > WINDOW_MS) {
      this.from = now
      this.count = 0
    }
    if (!storage.kv.get(BLOCKED)) {
      if (++this.count <= MAX_ENTRIES) return new Response(null, { status: 204 })
      storage.kv.put(BLOCKED, true)
      await storage.setAlarm(now + WINDOW_MS)
    }
    return new Response('Demasiadas conexiones', { status: 429 })
  }

  alarm() {
    return this.ctx.storage.deleteAll()
  }
}
