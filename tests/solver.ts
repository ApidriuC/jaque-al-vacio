import { Chess } from 'chess.js'

export function matingMoves(fen: string, n: number): string[] {
  const game = new Chess(fen)
  const moves = game.moves()
  if (n === 1) return moves.filter((san) => san.endsWith('#'))
  return moves.filter((san) => {
    if (san.endsWith('#')) return true
    game.move(san)
    const lost = defenderIsLost(game, n - 1)
    game.undo()
    return lost
  })
}

function defenderIsLost(game: Chess, n: number): boolean {
  const replies = game.moves()
  if (replies.length === 0) return game.isCheck()
  return replies.every((reply) => {
    game.move(reply)
    const lost = attackerWins(game, n)
    game.undo()
    return lost
  })
}

function attackerWins(game: Chess, n: number): boolean {
  const moves = game.moves()
  if (moves.some((san) => san.endsWith('#'))) return true
  if (n === 1) return false
  const checksFirst = moves.sort((a, b) => Number(b.endsWith('+')) - Number(a.endsWith('+')))
  return checksFirst.some((san) => {
    game.move(san)
    const lost = defenderIsLost(game, n - 1)
    game.undo()
    return lost
  })
}
