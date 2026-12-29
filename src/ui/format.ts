import { parseTime } from '../net/clock'

export const meters = (value: number) => `${Math.round(value).toLocaleString('es-CO')} m`

export function stopwatch(seconds: number) {
  const whole = Math.floor(seconds), minutes = Math.floor(whole / 60)
  const rest = String(whole % 60).padStart(2, '0')
  return minutes < 60 ? `${minutes}:${rest}` : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${rest}`
}

// En los últimos segundos se muestran las décimas.
export const clockFace = (ms: number) =>
  ms < 20_000 ? (Math.ceil(ms / 100) / 10).toFixed(1).replace('.', ',') : stopwatch(Math.ceil(ms / 1000))

const PIECE_LETTER: Record<string, string> = { K: 'R', Q: 'D', R: 'T', B: 'A', N: 'C' }
export const spanishMove = (san: string) => san.replace(/[KQRBN]/g, (letter) => PIECE_LETTER[letter])

export function timeLabel(time: string) {
  const { minutes, seconds } = parseTime(time)
  return seconds ? `${minutes} + ${seconds}` : `${minutes} min`
}

export function timeName(time: string | null) {
  if (!time) return 'Sin tiempo'
  const { minutes, seconds } = parseTime(time)
  return `${minutes === 1 ? 'Un minuto' : `${minutes} minutos`} para cada uno${seconds ? ` y ${seconds} segundos más por jugada` : ''}`
}
