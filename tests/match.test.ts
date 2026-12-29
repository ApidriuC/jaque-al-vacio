import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Match } from '../src/game/match'

const storage = new Map<string, string>()
beforeEach(() => {
  storage.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  })
})

const played = (...moves: string[]) => new Match(moves)

describe('partida de dos jugadores', () => {
  it('ofrece cada destino de coronación una sola vez', () => {
    const match = played('a4', 'h5', 'a5', 'h4', 'a6', 'h3', 'axb7', 'hxg2')
    expect(match.promotes('b7', 'a8')).toBe(true)
    expect(match.targets('b7')).toEqual([{ to: 'a8', capture: true }, { to: 'c8', capture: true }])
    expect(match.play('b7', 'a8', 'n').promotion).toBe('n')
    expect(match.chess.get('a8')).toEqual({ type: 'n', color: 'w' })
  })

  it('marca la captura al paso como captura', () => {
    expect(played('e4', 'a6', 'e5', 'd5').targets('e5')).toContainEqual({ to: 'd6', capture: true })
  })

  it('cuenta las fichas perdidas de cada bando', () => {
    const match = played('e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qxg2', 'Bxg2')
    expect(match.lost('b')).toEqual(['q', 'p'])
    expect(match.lost('w')).toEqual(['p', 'p'])
  })

  it('declara ganador al dar mate y borra la partida guardada', () => {
    const match = played('f3', 'e5', 'g4')
    match.play('d8', 'h4')
    expect(match.outcome).toEqual({ winner: 'b', reason: expect.stringContaining('Jaque mate') })
    expect(Match.savedMoves).toEqual([])
  })

  it('reconoce el ahogado y la triple repetición', () => {
    const stalemate = 'e3 a5 Qh5 Ra6 Qxa5 h5 h4 Rah6 Qxc7 f6 Qxd7+ Kf7 Qxb7 Qd3 Qxb8 Qh7 Qxc8 Kg6 Qe6'.split(' ')
    expect(played(...stalemate).outcome).toMatchObject({ winner: null, reason: expect.stringContaining('ahogado') })
    const shuffle = ['Nf3', 'Nf6', 'Ng1', 'Ng8']
    expect(played(...shuffle, ...shuffle).outcome).toMatchObject({ winner: null, reason: expect.stringContaining('tres veces') })
  })

  it('retoma la partida guardada y deshace jugadas', () => {
    const match = played()
    match.play('e2', 'e4')
    match.play('e7', 'e5')
    const resumed = new Match(Match.savedMoves)
    expect(resumed.chess.fen()).toBe(match.chess.fen())
    resumed.undo()
    expect(Match.savedMoves).toEqual(['e4'])
  })

  it('empieza de cero si lo guardado no se puede leer', () => {
    expect(played('e4', 'Kxz9').moveCount).toBe(0)
  })
})
