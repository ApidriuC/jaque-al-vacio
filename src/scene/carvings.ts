import { FIGURE } from './mountaineer'
import { needle } from './route'
import { bust, mitre } from './sculptures'
import { crag, mountainRange, summitPeak } from './terrain'

export type Detail = 'full' | 'light'

const LIGHT = 1.6

export const CARVINGS = {
  ...FIGURE,
  route: needle,
  'bust-full': () => bust(1),
  'bust-light': () => bust(LIGHT),
  'mitre-full': () => mitre(1),
  'mitre-light': () => mitre(LIGHT),
  range: () => mountainRange(11),
  peak: () => summitPeak(27),
  spire: () => crag({
    seed: 4, top: -0.36, bottom: -78, squareness: 1, roughness: 0.6,
    radiusAt: (depth) => (depth < 5 ? 5.25 - depth * 0.37 : 3.4 + ((depth - 5) / 60) ** 1.25 * 11),
  }),
  throne: () => crag({
    seed: 9, top: -0.9, bottom: -70, roughness: 0.8,
    radiusAt: (depth) => 2.7 + Math.min(depth, 6) * 0.12 + Math.max(0, depth - 6) * 0.16,
  }),
  wall: () => crag({
    seed: 21, top: 44, bottom: -85, roughness: 6.5, segments: 220, rows: 200, gullies: true,
    radiusAt: (depth) => 1.5 + depth ** 0.92 * 0.52,
  }),
  summit: () => crag({
    seed: 33, top: 78, bottom: -90, roughness: 17, segments: 240, rows: 190, gullies: true,
    radiusAt: (depth) => 0.5 + depth ** 1.04 * 0.66,
  }),
  needle: () => crag({
    seed: 51, top: -0.7, bottom: -72, roughness: 0.16, segments: 40, rows: 90,
    radiusAt: (depth) => 0.36 + depth * 0.018 + Math.max(0, depth - 14) * 0.045,
  }),
}

export type CarvingName = keyof typeof CARVINGS
