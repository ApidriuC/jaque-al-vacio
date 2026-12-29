import { Chess, type Move, type Square } from 'chess.js'
import type { PieceType } from '../scene/pieceGeometry'
import type { Side } from '../scene/materials'
import type { Clock } from '../net/clock'
import { read, write } from './settings'

const STORAGE_KEY = 'jaque-al-vacio:duelo'
const CLOCK_KEY = 'jaque-al-vacio:duelo-reloj'
const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

export type Promotion = 'q' | 'r' | 'b' | 'n'
export type Outcome = { winner: Side; reason: string } | { winner: null; reason: string }

export const opposite = (side: Side): Side => (side === 'w' ? 'b' : 'w')

export class Match {
  readonly chess = new Chess()

  static get savedMoves() {
    const moves: unknown = read(STORAGE_KEY)
    return Array.isArray(moves) ? (moves as string[]) : []
  }

  static get savedClock(): Clock | null {
    const clock = read(CLOCK_KEY)
    return typeof clock?.w === 'number' && typeof clock.b === 'number' ? clock : null
  }

  static saveClock(clock: Clock | null) {
    write(CLOCK_KEY, clock)
  }

  constructor(moves: string[] = [], private saves = true) {
    try {
      moves.forEach((san) => this.chess.move(san))
    } catch {
      this.chess.reset()
    }
  }

  get turn(): Side {
    return this.chess.turn()
  }

  get moves() {
    return this.chess.history()
  }

  get moveCount() {
    return this.chess.history().length
  }

  get lastMove(): Move | undefined {
    return this.chess.history({ verbose: true }).at(-1)
  }

  targets(square: Square) {
    const moves = this.chess.moves({ square, verbose: true }).filter((m) => !m.promotion || m.promotion === 'q')
    return moves.map((m) => ({ to: m.to, capture: !!m.captured }))
  }

  // Hasta dónde podría ir la ficha cuando le toque: no mira qué hay en medio, porque el rival puede cambiarlo.
  premoves(square: Square) {
    const piece = this.chess.get(square)
    if (!piece) return []
    const { type, color } = piece
    const forward = color === 'w' ? 1 : -1, file = square.charCodeAt(0), rank = Number(square[1])
    const rights = this.chess.getCastlingRights(color)
    return [...'abcdefgh'].flatMap((letter) => [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `${letter}${n}` as Square)).filter((to) => {
      const dx = to.charCodeAt(0) - file, dy = Number(to[1]) - rank
      const wide = Math.abs(dx), tall = Math.abs(dy)
      if (!wide && !tall) return false
      if (type === 'p') return wide ? wide === 1 && dy === forward : dy === forward || (dy === forward * 2 && rank === (color === 'w' ? 2 : 7))
      if (type === 'n') return wide * tall === 2
      if (type === 'k') return Math.max(wide, tall) === 1 || (!tall && wide === 2 && rights[dx > 0 ? 'k' : 'q'])
      return (type !== 'r' && wide === tall) || (type !== 'b' && !(wide && tall))
    }).map((to) => ({ to, capture: false }))
  }

  promotes(from: Square, to: Square) {
    return this.chess.moves({ square: from, verbose: true }).some((m) => m.to === to && m.promotion)
  }

  play(from: Square, to: Square, promotion?: Promotion) {
    const move = this.chess.move({ from, to, promotion })
    if (this.saves) write(STORAGE_KEY, this.outcome ? [] : this.chess.history())
    return move
  }

  find(san: string) {
    return this.chess.moves({ verbose: true }).find((move) => move.san === san)
  }

  undo() {
    this.chess.undo()
    write(STORAGE_KEY, this.chess.history())
  }

  lost(side: Side): PieceType[] {
    const order = 'qrbnp'
    return this.chess
      .history({ verbose: true })
      .flatMap((m) => (m.captured && m.color !== side ? [m.captured] : []))
      .sort((a, b) => order.indexOf(a) - order.indexOf(b))
  }

  // Puntos de ventaja de las blancas; negativo si van ganando las negras.
  get lead() {
    return this.chess.board().flat().reduce((sum, cell) => sum + (cell ? VALUE[cell.type] * (cell.color === 'w' ? 1 : -1) : 0), 0)
  }

  forget() {
    if (this.saves) write(STORAGE_KEY, [])
  }

  get outcome(): Outcome | null {
    const { chess } = this
    if (chess.isCheckmate()) return { winner: opposite(this.turn), reason: `Jaque mate en ${Math.ceil(this.moveCount / 2)} jugadas.` }
    if (chess.isStalemate()) return { winner: null, reason: `Las ${this.turn === 'w' ? 'blancas' : 'negras'} no tienen jugadas y su rey no está en jaque: es ahogado.` }
    if (chess.isInsufficientMaterial()) return { winner: null, reason: 'No quedan fichas suficientes para dar mate.' }
    if (chess.isThreefoldRepetition()) return { winner: null, reason: 'La misma posición se repitió tres veces.' }
    if (chess.isDraw()) return { winner: null, reason: 'Pasaron cincuenta jugadas sin capturas ni avances de peón.' }
    return null
  }
}
