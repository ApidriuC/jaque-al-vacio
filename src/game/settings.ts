import { TIMES } from '../net/protocol'

export type Difficulty = 'calm' | 'normal' | 'extreme'
export type Graphics = 'auto' | 'high' | 'saver'

export const DIFFICULTIES: Record<Difficulty, { name: string; description: string; footholds: number; marks: boolean; freeHint: boolean }> = {
  calm: { name: 'Tranquila', description: 'Cinco errores antes de caer y un Susurro gratis en cada nivel.', footholds: 5, marks: true, freeHint: true },
  normal: { name: 'Normal', description: 'Tres errores y caes.', footholds: 3, marks: true, freeHint: false },
  extreme: { name: 'Extrema', description: 'El primer error te tumba y no se marcan las jugadas posibles. Una vez en partida, no se puede cambiar.', footholds: 1, marks: false, freeHint: false },
}

export const GRAPHICS: Record<Graphics, { name: string; description: string }> = {
  auto: { name: 'Automáticos', description: 'Baja la resolución solo si tu equipo no alcanza.' },
  high: { name: 'Altos', description: 'Siempre a la máxima resolución.' },
  saver: { name: 'Ahorro', description: 'Menos resolución y 30 cuadros por segundo. Cuida la batería.' },
}

export const SEATS = { random: { name: 'Al azar' }, w: { name: 'Blancas' }, b: { name: 'Negras' } }

export interface Settings {
  volume: number
  effects: number
  wind: number
  muted: boolean
  difficulty: Difficulty
  graphics: Graphics
  shake: boolean
  turnCamera: boolean
  seat: keyof typeof SEATS
  time: string
}

const STORAGE_KEY = 'jaque-al-vacio:ajustes'
const DEFAULTS: Settings = { volume: 0.8, effects: 1, wind: 0.85, muted: false, difficulty: 'normal', graphics: 'auto', shake: true, turnCamera: true, seat: 'random', time: '' }

export class SettingsStore {
  readonly values: Settings
  onChange: (values: Settings) => void = () => {}

  constructor() {
    this.values = { ...DEFAULTS, ...read(STORAGE_KEY) }
    if (!(this.values.difficulty in DIFFICULTIES)) this.values.difficulty = 'normal'
    if (!(this.values.graphics in GRAPHICS)) this.values.graphics = 'auto'
    if (!(this.values.seat in SEATS)) this.values.seat = 'random'
    if (!TIMES.includes(this.values.time)) this.values.time = ''
  }

  set<K extends keyof Settings>(key: K, value: Settings[K]) {
    this.values[key] = value
    write(STORAGE_KEY, this.values)
    this.onChange(this.values)
  }
}

export function read(key: string, storage?: Storage): any {
  try {
    return JSON.parse((storage ?? localStorage).getItem(key) ?? 'null')
  } catch {
    return null
  }
}

export function write(key: string, value: unknown, storage?: Storage) {
  try {
    ;(storage ?? localStorage).setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
