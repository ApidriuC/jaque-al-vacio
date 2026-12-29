import type { Color } from 'chess.js'

export type Side = Color

export const ROOMS_PATH = '/salas'
export const ROOM_PARAMETER = 'sala'
export const PING = 'ping'
export const PONG = 'pong'
export const CODE_LENGTH = 5
// Minutos para cada uno y segundos que suma cada jugada.
export const TIMES = ['1+0', '3+0', '3+2', '5+0', '10+0', '15+10', '30+0']
// Sin letras ni números que se confundan al dictarlos.
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export type ClientMessage =
  | { type: 'create'; side?: Side; time?: string }
  | { type: 'join'; code: string; token?: string }
  | { type: 'resume'; code: string; token: string }
  | { type: 'move'; ply: number; san: string }
  | { type: 'resign' }
  | { type: 'draw' }
  | { type: 'decline' }
  | { type: 'rematch' }
  | { type: 'leave' }

export interface Ending {
  winner: Side | null
  cause: 'resign' | 'abandon' | 'time' | 'draw'
}

export interface Score {
  won: number
  lost: number
  drawn: number
}

export interface RoomState {
  type: 'state'
  code: string
  token: string
  side: Side
  game: number
  moves: string[]
  started: boolean
  ending: Ending | null
  time: string | null
  clock: { w: number; b: number; turn: Side | null; delay: number } | null
  score: Score
  offer: 'mine' | 'rival' | 'spent' | null
  swaps: boolean
  rival: { joined: boolean; here: boolean; gone: boolean; returnsIn: number | null; wantsRematch: boolean }
  wantsRematch: boolean
}

export type Refusal = 'missing' | 'full' | 'crowded' | 'elsewhere'

export type ServerMessage = RoomState | { type: 'refused'; reason: Refusal }

export const cleanCode = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH)
