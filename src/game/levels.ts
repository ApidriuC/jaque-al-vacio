import { BOSSES, EASY, HARD, MEDIUM, type Puzzle } from './puzzles'

export interface Level extends Puzzle {
  goal: string
  altitude: number
}

const STAGES: { pool: Puzzle[]; altitudes: number[] }[] = [
  { pool: EASY, altitudes: [1180, 1460, 1790] },
  { pool: MEDIUM, altitudes: [2130, 2510, 2890, 3320] },
  { pool: HARD, altitudes: [3760, 4240] },
  { pool: BOSSES, altitudes: [4810] },
]

export const ALTITUDES = STAGES.flatMap((stage) => stage.altitudes)
const POOLS = STAGES.flatMap(({ pool, altitudes }) => altitudes.map(() => pool))

// La ruta de las partidas guardadas antes de que los acertijos se sortearan.
export const FIRST_ROUTE = ['pasillo', 'beso', 'coz', 'arabe', 'boden', 'anastasia', 'legal', 'philidor', 'damiano', 'opera']

function shuffled<T>(items: T[]) {
  const mixed = [...items]
  for (let i = mixed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[mixed[i], mixed[j]] = [mixed[j], mixed[i]]
  }
  return mixed
}

// Sortea los acertijos de cada tramo sin repetir los de la ruta anterior.
export const drawRoute = (previous: string[] = []) => STAGES.flatMap(({ pool, altitudes }) =>
  shuffled(pool.filter(({ id }) => !previous.includes(id))).slice(0, altitudes.length).map(({ id }) => id))

export const isRoute = (route: unknown): route is string[] =>
  Array.isArray(route) && route.length === POOLS.length && POOLS.every((pool, i) => pool.some(({ id }) => id === route[i]))

export function levelAt(route: string[], index: number): Level {
  const puzzle = POOLS[index].find(({ id }) => id === route[index])!
  return { goal: `Mate en ${puzzle.steps.length}`, ...puzzle, altitude: ALTITUDES[index] }
}
