import { ALTITUDES, drawRoute, FIRST_ROUTE, isRoute, levelAt } from './levels'
import { DIFFICULTIES, read, write, type Difficulty } from './settings'

export type PowerId = 'rope' | 'hawk' | 'whisper'
type Counts = Record<PowerId, number>

export const POWERS: Record<PowerId, { name: string; description: string }> = {
  rope: { name: 'Cuerda', description: 'Si la cornisa se rompe, te sostiene. Al salvarte se gasta.' },
  hawk: { name: 'Ojo de halcón', description: 'Muestra las casillas que ataca el rival. Se recarga en cada nivel.' },
  whisper: { name: 'Susurro', description: 'Señala qué pieza debes mover y te da una pista. Se recarga en cada nivel.' },
}

const CURRENT_KEY = 'jaque-al-vacio'
const SLOTS_KEY = 'jaque-al-vacio:partidas'
export const SLOT_COUNT = 3

export interface Save {
  level: number
  route: string[]
  powers: Counts
  falls: number
  seconds: number
  spent: number
  times: number[]
  difficulty: Difficulty
}
export interface Slot extends Save {
  savedAt: number
}

const emptySave = (difficulty: Difficulty, previous?: string[]): Save => ({ level: 0, route: drawRoute(previous), powers: { rope: 0, hawk: 0, whisper: 0 }, falls: 0, seconds: 0, spent: 0, times: [], difficulty })

function sane(raw: Partial<Save> | null, difficulty: Difficulty): Save {
  const save = { ...emptySave(difficulty), ...raw }
  if (!ALTITUDES[save.level]) save.level = 0
  if (!isRoute(raw?.route)) save.route = save.level ? FIRST_ROUTE : drawRoute()
  if (!(save.difficulty in DIFFICULTIES)) save.difficulty = difficulty
  save.powers = { ...emptySave(difficulty).powers, ...save.powers }
  save.times = Array.isArray(save.times) ? [...save.times] : []
  return save
}

export class Campaign {
  save: Save
  slots: (Slot | null)[]
  charges: Counts = { rope: 0, hawk: 0, whisper: 0 }
  carried: Counts = { rope: 0, hawk: 0, whisper: 0 }
  footholds = 3
  private atLevelStart: Counts = { rope: 0, hawk: 0, whisper: 0 }

  constructor(difficulty: Difficulty) {
    this.save = sane(read(CURRENT_KEY), difficulty)
    this.persist()
    const slots: unknown = read(SLOTS_KEY)
    this.slots = Array.from({ length: SLOT_COUNT }, (_, i) => {
      const slot = Array.isArray(slots) ? (slots[i] as Slot | null) : null
      return slot ? { ...sane(slot, difficulty), savedAt: slot.savedAt || 0 } : null
    })
  }

  get level() {
    return levelAt(this.save.route, this.save.level)
  }

  get rules() {
    return DIFFICULTIES[this.save.difficulty]
  }

  get hasProgress() {
    return this.save.level > 0
  }

  isDifficultyFixed(climbing: boolean) {
    return this.save.difficulty === 'extreme' && (climbing || this.hasProgress)
  }

  get hasSlots() {
    return this.slots.some(Boolean)
  }

  beginLevel() {
    this.footholds = this.rules.footholds
    this.atLevelStart = { ...this.save.powers }
    this.carried = { ...this.save.powers }
    if (this.rules.freeHint) this.carried.whisper++
    this.charges = { ...this.carried }
  }

  spend(power: PowerId) {
    if (this.charges[power] === 0) return false
    this.charges[power]--
    if (power === 'rope') {
      for (const counts of [this.save.powers, this.atLevelStart, this.carried]) counts.rope--
      this.persist()
    }
    return true
  }

  grant(power: PowerId) {
    this.save.powers[power]++
  }

  givesReward() {
    return [2, 5, 8].includes(this.save.level)
  }

  solve() {
    this.save.times[this.save.level] = this.save.spent
  }

  // Las partidas guardadas con una versión anterior no traen el tiempo de los niveles ya subidos.
  get solved() {
    const { times, route } = this.save
    return times.flatMap((seconds, level) => (seconds === null ? [] : [{ name: levelAt(route, level).name, seconds }]))
  }

  advance() {
    if (this.save.level === ALTITUDES.length - 1) return false
    this.save.level++
    this.save.spent = 0
    this.persist()
    return true
  }

  restart(difficulty: Difficulty) {
    this.save = emptySave(difficulty, this.save.route)
    this.persist()
  }

  // Se guarda el comienzo del nivel: lo ganado a mitad de una subida todavía no cuenta.
  store(index: number) {
    this.slots[index] = { ...this.save, powers: { ...this.atLevelStart }, times: [...this.save.times], savedAt: Date.now() }
    return write(SLOTS_KEY, this.slots)
  }

  restore(index: number) {
    const slot = this.slots[index]
    if (!slot) return false
    const { savedAt: _, ...save } = structuredClone(slot)
    this.save = save
    this.persist()
    return true
  }

  erase(index: number) {
    this.slots[index] = null
    write(SLOTS_KEY, this.slots)
  }

  persist() {
    write(CURRENT_KEY, this.save)
  }
}
