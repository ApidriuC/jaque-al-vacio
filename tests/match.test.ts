import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Match } from '../src/game/match'
import { createClock } from '../src/net/clock'
import { clockFace, spanishMove, stopwatch } from '../src/ui/format'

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

  it('calcula la ventaja en puntos, también al coronar', () => {
    expect(played('e4', 'd5', 'exd5').lead).toBe(1)
    expect(played('e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qxg2', 'Bxg2').lead).toBe(8)
    const match = played('a4', 'h5', 'a5', 'h4', 'a6', 'h3', 'axb7', 'hxg2')
    match.play('b7', 'a8', 'q')
    expect(match.lead).toBe(13)
  })

  it('las jugadas anticipadas llegan a donde la ficha podría ir si el rival despeja', () => {
    const match = played('e4')
    const from = (square: Parameters<Match['premoves']>[0]) => match.premoves(square).map(({ to }) => to).sort()
    expect(from('d7')).toEqual(['c6', 'd5', 'd6', 'e6'])
    expect(from('g8')).toEqual(['e7', 'f6', 'h6'])
    expect(from('a8')).toHaveLength(14)
    expect(from('e8')).toEqual(['c8', 'd7', 'd8', 'e7', 'f7', 'f8', 'g8'])
    expect(from('e5')).toEqual([])
  })

  it('toda jugada legal se puede anticipar', () => {
    const match = played('e4', 'c5', 'Nf3', 'd6', 'Bb5+', 'Nc6', 'O-O', 'a6', 'Bxc6+', 'bxc6', 'd4', 'cxd4', 'e5', 'f5')
    for (const move of match.chess.moves({ verbose: true }))
      expect(match.premoves(move.from).map(({ to }) => to)).toContain(move.to)
  })

  it('guarda los relojes de la partida local', () => {
    expect(Match.savedClock).toBeNull()
    const clock = createClock('3+2')
    Match.saveClock(clock)
    expect(Match.savedClock).toEqual(clock)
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

describe('textos del reloj y las jugadas', () => {
  it('muestra minutos, horas y décimas al final', () => {
    expect([stopwatch(9.8), stopwatch(75), stopwatch(3725)]).toEqual(['0:09', '1:15', '1:02:05'])
    expect([clockFace(180_000), clockFace(59_001), clockFace(9_840), clockFace(0)]).toEqual(['3:00', '1:00', '9,9', '0,0'])
  })

  it('escribe las jugadas con las letras en español', () => {
    expect(['Nf3', 'Qxd5+', 'O-O', 'exd8=Q#', 'e4'].map(spanishMove)).toEqual(['Cf3', 'Dxd5+', 'O-O', 'exd8=D#', 'e4'])
  })
})
