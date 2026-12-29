import { expect, it } from 'vitest'
import type { Square } from 'chess.js'
import type { Puzzle } from '../src/game/puzzles'
import { PuzzleSession } from '../src/game/session'
import { matingMoves } from './solver'

export function verifyForcedMate(level: Puzzle) {
  const session = new PuzzleSession(level)
  level.steps.forEach((step, i) => {
    const movesLeft = level.steps.length - i
    const fen = session.chess.fen()
    expect(matingMoves(fen, movesLeft).sort()).toEqual([...step.accept, ...(step.tolerated ?? [])].sort())
    if (movesLeft > 1) expect(matingMoves(fen, movesLeft - 1)).toEqual([])
    playExpected(session)
  })
  expect(session.chess.isCheckmate()).toBe(true)
}

export function verifyAll(puzzles: Puzzle[], length: number) {
  it.each(puzzles.map((puzzle) => [puzzle.name, puzzle] as const))('%s', (_, puzzle) => {
    expect(puzzle.steps).toHaveLength(length)
    verifyForcedMate(puzzle)
  }, 60_000)
}

export function playExpected(session: PuzzleSession) {
  const san = session.level.steps[session.stepIndex].accept[0]
  const move = session.chess.moves({ verbose: true }).find((m) => m.san === san)
  expect(move, `${session.level.name}: ${san} no es legal`).toBeDefined()
  const result = session.attempt(move!.from as Square, move!.to as Square)
  expect(result.kind).toBe('correct')
  return result
}
