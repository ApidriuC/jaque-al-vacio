import { Chess, type Move, type Square } from 'chess.js'
import type { PieceType } from '../scene/pieceGeometry'
import type { Side } from '../scene/materials'
import { read, write } from './settings'

const STORAGE_KEY = 'jaque-al-vacio:duelo'

export type Promotion = 'q' | 'r' | 'b' | 'n'
export type Outcome = { winner: Side; reason: string } | { winner: null; reason: string }

export const opposite = (side: Side): Side => (side === 'w' ? 'b' : 'w')

export class Match {
  readonly chess = new Chess()

  static get savedMoves() {
    const moves: unknown = read(STORAGE_KEY)
    return Array.isArray(moves) ? (moves as string[]) : []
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
