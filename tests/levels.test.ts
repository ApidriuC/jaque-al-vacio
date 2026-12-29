import { describe, expect, it } from 'vitest'
import { ALTITUDES } from '../src/game/levels'
import { BOSSES, EASY, HARD, MEDIUM } from '../src/game/puzzles'
import { PuzzleSession } from '../src/game/session'
import { playExpected, verifyAll } from './verifyLevel'

describe('acertijos fáciles', () => verifyAll(EASY, 1))
describe('acertijos medios', () => verifyAll(MEDIUM, 2))

describe('jefes', () => {
  it.each(BOSSES.map((boss) => [boss.name, boss] as const))('%s: la línea histórica es legal y termina en mate', (_, boss) => {
    const session = new PuzzleSession(boss)
    boss.steps.forEach(() => playExpected(session))
    expect(session.chess.isCheckmate()).toBe(true)
  })

  it('una buena jugada alternativa no castiga', () => {
    expect(new PuzzleSession(BOSSES[0]).attempt('b5', 'c4').kind).toBe('tolerated')
  })
})

describe('sesión', () => {
  it('distingue jugadas ilegales, erradas y correctas', () => {
    const session = new PuzzleSession(EASY[0])
    expect(session.attempt('d1', 'e3').kind).toBe('illegal')
    expect(session.attempt('d1', 'd7').kind).toBe('wrong')
    expect(session.attempt('d1', 'd8')).toMatchObject({ kind: 'correct', finished: true, reply: null })
  })

  it('no hay acertijos repetidos', () => {
    const all = [...EASY, ...MEDIUM, ...HARD, ...BOSSES]
    for (const key of ['id', 'name', 'fen'] as const) expect(new Set(all.map((puzzle) => puzzle[key])).size).toBe(all.length)
  })

  it('todos los niveles suben de altura', () => {
    ALTITUDES.slice(1).forEach((altitude, i) => expect(altitude).toBeGreaterThan(ALTITUDES[i]))
  })
})
