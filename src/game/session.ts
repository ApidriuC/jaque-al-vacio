import { Chess, type Move, type Square } from 'chess.js'
import type { Puzzle } from './puzzles'

export type Attempt =
  | { kind: 'illegal' }
  | { kind: 'wrong' }
  | { kind: 'tolerated' }
  | { kind: 'correct'; move: Move; reply: Move | null; finished: boolean }

export class PuzzleSession {
  readonly chess: Chess
  private index = 0

  constructor(readonly level: Puzzle) {
    this.chess = new Chess(level.fen)
  }

  get stepIndex() {
    return this.index
  }

  targets(square: Square) {
    return this.chess.moves({ square, verbose: true }).map((m) => ({ to: m.to, capture: m.isCapture() }))
  }

  attempt(from: Square, to: Square): Attempt {
    const candidate = this.chess
      .moves({ square: from, verbose: true })
      .find((m) => m.to === to && (!m.promotion || m.promotion === 'q'))
    if (!candidate) return { kind: 'illegal' }

    const step = this.level.steps[this.index]
    const isLast = this.index === this.level.steps.length - 1
    const accepted = step.accept.includes(candidate.san) || (isLast && candidate.san.endsWith('#'))
    if (!accepted) return { kind: step.tolerated?.includes(candidate.san) ? 'tolerated' : 'wrong' }

    const move = this.chess.move(candidate.san)
    const reply = step.reply ? this.chess.move(step.reply) : null
    this.index++
    return { kind: 'correct', move, reply, finished: this.index === this.level.steps.length }
  }

  expectedOrigin(): Square {
    const san = this.level.steps[this.index].accept[0]
    return this.chess.moves({ verbose: true }).find((m) => m.san === san)!.from
  }

  threatenedSquares(): Square[] {
    const squares: Square[] = []
    for (const file of 'abcdefgh') {
      for (let rank = 1; rank <= 8; rank++) {
        const square = `${file}${rank}` as Square
        if (this.chess.isAttacked(square, 'b')) squares.push(square)
      }
    }
    return squares
  }
}
