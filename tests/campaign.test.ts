import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Campaign } from '../src/game/campaign'
import { FIRST_ROUTE, isRoute } from '../src/game/levels'

const storage = new Map<string, string>()
beforeEach(() => {
  storage.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  })
})

describe('partidas guardadas', () => {
  it('guarda el comienzo del nivel y lo recupera', () => {
    const campaign = new Campaign('extreme')
    campaign.save.level = 4
    campaign.save.powers.rope = 1
    campaign.beginLevel()
    campaign.grant('hawk')
    campaign.store(1)

    const later = new Campaign('normal')
    later.restart('calm')
    expect(later.restore(1)).toBe(true)
    expect(later.save).toMatchObject({ level: 4, difficulty: 'extreme', powers: { rope: 1, hawk: 0, whisper: 0 } })
  })

  it('cargar un espacio vacío no toca la partida actual', () => {
    const campaign = new Campaign('normal')
    campaign.save.level = 3
    expect(campaign.restore(0)).toBe(false)
    expect(campaign.save.level).toBe(3)
  })

  it('jugar después de cargar no cambia lo guardado', () => {
    const campaign = new Campaign('normal')
    campaign.beginLevel()
    campaign.store(0)
    campaign.restore(0)
    campaign.save.powers.rope = 9
    expect(campaign.slots[0]!.powers.rope).toBe(0)
  })

  it('la cuerda usada desaparece, también al cambiar de nivel, reintentar o cargar', () => {
    const campaign = new Campaign('normal')
    campaign.save.powers = { rope: 1, hawk: 1, whisper: 0 }
    campaign.beginLevel()
    expect([campaign.spend('rope'), campaign.spend('rope'), campaign.spend('hawk')]).toEqual([true, false, true])
    expect(campaign.carried).toMatchObject({ rope: 0, hawk: 1 })
    campaign.store(0)
    campaign.beginLevel()
    expect(campaign.charges).toMatchObject({ rope: 0, hawk: 1 })
    expect(new Campaign('normal').save.powers.rope).toBe(0)
    campaign.restore(0)
    expect(campaign.save.powers).toMatchObject({ rope: 0, hawk: 1 })
  })

  it('la dificultad extrema queda fija durante la partida y se libera con una nueva', () => {
    const campaign = new Campaign('extreme')
    expect([campaign.isDifficultyFixed(false), campaign.isDifficultyFixed(true)]).toEqual([false, true])
    campaign.advance()
    expect(campaign.isDifficultyFixed(false)).toBe(true)
    campaign.restart('normal')
    campaign.advance()
    expect(campaign.isDifficultyFixed(true)).toBe(false)
  })

  it('acepta partidas guardadas con el formato anterior', () => {
    storage.set('jaque-al-vacio', JSON.stringify({ level: 5, powers: { rope: 2, hawk: 0, whisper: 0 }, falls: 3, seconds: 80 }))
    expect(new Campaign('normal').save).toMatchObject({ level: 5, falls: 3, difficulty: 'normal', route: FIRST_ROUTE })
  })

  it('cada partida nueva sortea acertijos distintos a los de la anterior', () => {
    const campaign = new Campaign('normal')
    const seen = new Set<string>()
    for (let i = 0; i < 40; i++) {
      const before = campaign.save.route
      campaign.restart('normal')
      const { route } = campaign.save
      expect(isRoute(route)).toBe(true)
      expect(new Set([...before, ...route]).size).toBe(20)
      route.forEach((id) => seen.add(id))
    }
    expect(seen.size).toBeGreaterThan(28)
  })

  it('la partida conserva sus acertijos al cerrar el juego, cambiar de nivel y cargar', () => {
    const campaign = new Campaign('normal')
    const { route } = campaign.save
    campaign.advance()
    campaign.store(0)
    expect(new Campaign('normal').save.route).toEqual(route)
    campaign.restart('calm')
    campaign.restore(0)
    expect(campaign.save.route).toEqual(route)
  })

  it('guarda el tiempo de cada nivel resuelto y empieza de cero en el siguiente', () => {
    const campaign = new Campaign('normal')
    campaign.save.spent = 42
    campaign.solve()
    campaign.advance()
    expect(campaign.save.spent).toBe(0)
    campaign.save.spent = 10
    campaign.store(0)
    campaign.solve()
    campaign.advance()
    expect(campaign.solved.map(({ seconds }) => seconds)).toEqual([42, 10])
    campaign.restore(0)
    expect(campaign.solved.map(({ seconds }) => seconds)).toEqual([42])
    campaign.restart('normal')
    expect(campaign.solved).toEqual([])
  })

  it('no inventa el tiempo de los niveles subidos con una versión anterior', () => {
    storage.set('jaque-al-vacio', JSON.stringify({ level: 3, route: FIRST_ROUTE, falls: 0, seconds: 80 }))
    const campaign = new Campaign('normal')
    campaign.save.spent = 7
    campaign.solve()
    campaign.persist()
    expect(new Campaign('normal').solved.map(({ seconds }) => seconds)).toEqual([7])
  })

  it('una ruta dañada se vuelve a sortear', () => {
    storage.set('jaque-al-vacio', JSON.stringify({ level: 0, route: ['opera', 'otra'] }))
    expect(isRoute(new Campaign('normal').save.route)).toBe(true)
  })

  it('cada dificultad reparte sus apoyos y ayudas', () => {
    const campaign = new Campaign('calm')
    campaign.beginLevel()
    expect([campaign.footholds, campaign.charges.whisper]).toEqual([5, 1])
    campaign.restart('extreme')
    campaign.beginLevel()
    expect([campaign.footholds, campaign.charges.whisper]).toEqual([1, 0])
  })
})
