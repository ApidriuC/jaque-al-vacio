import { createNoise } from './random'
import { ANKLE, boneIndex, ELBOW, HIP, KNEE, SHOULDER, WRIST, type BoneName } from './skeleton'
import { capsule, ellipsoid, length, meshFromSdf, smax, smin, type Corner, type MeshData, type Sdf } from './surfaceNets'

// Aquí se esculpe mirando hacia +x, con los costados en z; al final se gira para que mire hacia +z.
const turned = ([x, y, z]: Corner): Corner => [z, y, x]
const S = turned(SHOULDER), E = turned(ELBOW), W = turned(WRIST)
const H = turned(HIP), K = turned(KNEE), A = turned(ANKLE)

type Rgb = [number, number, number]

const rgb = (hex: number): Rgb => {
  const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return [linear((hex >> 16) / 255), linear(((hex >> 8) & 255) / 255), linear((hex & 255) / 255)]
}

const RED = rgb(0xb03218), CHARCOAL = rgb(0x2b2e36), TROUSER = rgb(0x4a4d55), PATCH = rgb(0x2c2f35), GAITER = rgb(0x1d2026)
const EMBER = rgb(0xe08a2c), TEAL = rgb(0x1f5a66), TEAL_DARK = rgb(0x153c45), STRAP = rgb(0x17191e), MAT = rgb(0x7c8458)
const LEATHER = rgb(0x6a4326), SOLE = rgb(0x101114), GLOVE = rgb(0xa8763f), SKIN = rgb(0xb97f5b), SCARF = rgb(0x27344f)
const HELMET = rgb(0xefb02a), ROPE = rgb(0xd9c08a), ROPE_MARK = rgb(0xb8431f), STEEL = rgb(0xaeb4bc), LENS = rgb(0xc9601a)
const CANVAS = rgb(0x8a6a3c), CANVAS_DARK = rgb(0x4e331c)

const { fbm } = createNoise(31)
const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v))
const ramp = (v: number, from: number, to: number) => {
  const t = clamp((v - from) / (to - from))
  return t * t * (3 - 2 * t)
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number, r: number) => {
  const dx = Math.abs(x) - hx + r, dy = Math.abs(y) - hy + r, dz = Math.abs(z) - hz + r
  return length(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dy, dz), 0) - r
}
const link = (x: number, y: number, z: number, a: Corner, ra: number, b: Corner, rb: number) =>
  capsule(x, y, z, a[0], a[1], a[2], ra, b[0], b[1], b[2], rb)

const armAxis: Corner = (() => {
  const l = length(W[0] - S[0], W[1] - S[1], W[2] - S[2])
  return [(W[0] - S[0]) / l, (W[1] - S[1]) / l, (W[2] - S[2]) / l]
})()
const alongArm = (x: number, y: number, z: number, from: Corner) =>
  (x - from[0]) * armAxis[0] + (y - from[1]) * armAxis[1] + (z - from[2]) * armAxis[2]

// Tubos de pluma entre costuras.
const quilt = (s: number, width: number) => Math.sqrt(Math.abs(Math.sin((Math.PI * s) / width)))

const torso: Sdf = (x, y, z) => {
  let d = ellipsoid(x, y, z, 0.004, 1.22, 0, 0.14, 0.2, 0.182)
  d = smin(d, ellipsoid(x, y, z, 0, 1.02, 0, 0.128, 0.17, 0.158), 0.1)
  return smin(d, capsule(x, y, z, -0.012, 1.375, 0.04, 0.07, -0.004, 1.352, 0.165, 0.08), 0.08)
}

const jacket: Sdf = (x, y, zs) => {
  const z = Math.abs(zs)
  let d = torso(x, y, z) - quilt(y - 0.89, 0.066) * 0.011 * (1 - ramp(z, 0.13, 0.2))
  const t = alongArm(x, y, z, S)
  const sleeve = smin(link(x, y, z, S, 0.077, E, 0.063), link(x, y, z, E, 0.063, W, 0.052), 0.03)
  d = smin(d, sleeve - quilt(t, 0.062) * 0.01, 0.04)
  d = smin(d, capsule(x, y, z, -0.012, 1.4, 0, 0.078, 0.004, 1.478, 0, 0.074) - quilt(y - 1.41, 0.045) * 0.006, 0.025)
  d = smin(d, ellipsoid(x, y, z, -0.095, 1.43, 0, 0.062, 0.07, 0.115), 0.035)
  d += fbm(x * 13, y * 9, z * 13, 2) * 0.008
  return smax(smax(d, 0.885 - y, 0.018), t - 0.545, 0.012)
}

const trousers: Sdf = (x, y, zs) => {
  const z = Math.abs(zs)
  let d = ellipsoid(x, y, z, 0, 0.885, 0, 0.122, 0.12, 0.155)
  d = smin(d, link(x, y, z, [H[0], H[1] - 0.02, H[2]], 0.097, K, 0.072), 0.05)
  const gaiter = ramp(y, 0.37, 0.355)
  d = smin(d, link(x, y, z, K, 0.071, [A[0], A[1] + 0.045, A[2]], 0.064) - gaiter * 0.007, 0.03)
  const slack = 1 - gaiter * 0.7
  d += fbm(x * 9, y * 21, z * 9, 2) * 0.017 * slack
  return smax(d, 0.105 - y, 0.01)
}

const boots: Sdf = (x, y, zs) => {
  const z = Math.abs(zs) - A[2]
  const waist = 0.037 + ramp(x, -0.02, 0.07) * 0.009 - ramp(x, 0.08, 0.15) * 0.012
  const sole = box(x - 0.034, y - 0.017, z, 0.122, 0.017, waist, 0.009) - (y < 0.02 ? Math.max(0, Math.sin(x * 210)) * 0.004 : 0)
  let upper = capsule(x, y, z, A[0] - 0.004, 0.1, 0, 0.055, A[0], 0.175, 0, 0.058)
  upper = smin(upper, ellipsoid(x, y, z, -0.036, 0.062, 0, 0.055, 0.05, 0.043), 0.03)
  upper = smin(upper, capsule(x, y, z, 0.01, 0.082, 0, 0.047, 0.105, 0.05, 0, 0.037), 0.035)
  const laces = Math.abs(z) < 0.02 && x > 0 ? Math.max(0, Math.sin(x * 190 + y * 120)) * 0.004 : 0
  return smin(smax(upper - laces, 0.022 - y, 0.01), sole, 0.008)
}

const gloves: Sdf = (x, y, zs) => {
  const zAbs = Math.abs(zs)
  const t = alongArm(x, y, zAbs, W)
  const s = (y - W[1]) * -armAxis[2] * -1 + (zAbs - W[2]) * -armAxis[1]
  const p = x - W[0]
  let d = capsule(t, p, s, -0.018, 0, 0, 0.05, 0.02, 0, 0, 0.04)
  d = smin(d, ellipsoid(t, p, s, 0.055, 0.004, 0, 0.05, 0.028, 0.043), 0.02)
  for (let i = 0; i < 4; i++) {
    const side = -0.032 + i * 0.0205, reach = 0.012 * (i === 1 || i === 2 ? 1 : 0)
    d = smin(d, capsule(t, p, s, 0.088, 0.008, side, 0.0145, 0.125 + reach, 0.02, side, 0.0135), 0.008)
    d = smin(d, capsule(t, p, s, 0.125 + reach, 0.02, side, 0.0135, 0.128 + reach, 0.055, side, 0.012), 0.006)
  }
  d = smin(d, capsule(t, p, s, 0.03, 0.014, 0.036, 0.018, 0.078, 0.042, 0.05, 0.0135), 0.014)
  return d
}

const skull: Sdf = (x, y, z) => {
  let d = ellipsoid(x, y, z, 0.01, 1.57, 0, 0.098, 0.118, 0.08)
  d = smin(d, ellipsoid(x, y, z, 0.036, 1.505, 0, 0.068, 0.062, 0.056), 0.04)
  d = smin(d, capsule(x, y, z, 0.098, 1.572, 0, 0.01, 0.119, 1.538, 0, 0.0155), 0.018)
  return smin(d, ellipsoid(x, y, Math.abs(z), 0.062, 1.535, 0.04, 0.03, 0.026, 0.026), 0.02)
}

const head: Sdf = (x, y, z) => {
  const covered = ramp(y, 1.534, 1.526)
  const folds = Math.sin(y * 150 + Math.sin(z * 34) * 1.6) * 0.0022
  const neck = capsule(x, y, z, -0.008, 1.4, 0, 0.068, 0.004, 1.5, 0, 0.066)
  return smin(skull(x, y, z) - covered * (0.008 + folds), neck, 0.03)
}

const helmet: Sdf = (x, y, zs) => {
  const z = Math.abs(zs)
  let d = ellipsoid(x, y, z, -0.006, 1.612, 0, 0.139, 0.112, 0.114)
  d -= (0.5 + 0.5 * Math.cos(z * 118)) ** 2 * 0.007 * ramp(y, 1.64, 1.7) * ramp(x, 0.11, 0.05)
  const brim = 1.602 + x * 0.17
  d = smin(d, smax(ellipsoid(x, y, z, 0.004, brim, 0, 0.146, 0.03, 0.119), Math.abs(y - brim) - 0.007, 0.006), 0.012)
  d = smax(d, brim - 0.012 - y, 0.007)
  const chin = Math.min(
    capsule(x, y, z, 0.05, 1.59, 0.092, 0.005, 0.018, 1.49, 0.07, 0.005),
    capsule(x, y, z, -0.05, 1.59, 0.092, 0.005, 0.018, 1.49, 0.07, 0.005),
  )
  const lamp = box(x - 0.137, y - 1.655, z, 0.017, 0.017, 0.027, 0.008)
  return Math.min(d, chin, lamp)
}

const visor = (grow: number, height: number): Sdf => (x, y, z) =>
  smax(smax(ellipsoid(x, y, z, 0.008, 1.57, 0, 0.108 + grow, 0.135, 0.091 + grow), Math.abs(y - 1.576 + Math.abs(z) * 0.05) - height, 0.008), 0.03 - x, 0.006)

const pack: Sdf = (x, y, zs) => {
  const z = Math.abs(zs)
  const lean = (y - 1.17) * 0.06
  let d = box(x + 0.252 + lean, y - 1.165, z, 0.098, 0.225, 0.142 - ramp(y, 1.1, 0.95) * 0.016, 0.055)
  d = smin(d, box(x + 0.35 + lean, y - 1.1, z, 0.032, 0.115, 0.084, 0.026), 0.012)
  d = smin(d, box(x + 0.255, y - 1.05, z - 0.148, 0.05, 0.085, 0.022, 0.02), 0.012)
  d = smin(d, box(x + 0.262 + lean, y - 1.418 - (x + 0.26) * 0.12, z, 0.112, 0.036, 0.138, 0.03), 0.008)
  return d + fbm(x * 11, y * 8, z * 11, 2) * 0.01
}

const mat: Sdf = (x, y, z) => {
  const r = Math.sqrt((x + 0.275) ** 2 + (y - 0.9) ** 2)
  const roll = smax(r - 0.063 - Math.sin(Math.atan2(y - 0.9, x + 0.275) + r * 330) * 0.002, Math.abs(z) - 0.19, 0.01)
  return roll + Math.exp(-(((Math.abs(z) - 0.1) / 0.012) ** 2)) * 0.006
}

// Acerca la mochila y lo que cuelga de ella a la espalda.
const SNUG = 0.034

// Solo mide las prendas que pueden quedar cerca de esa altura.
const body: Sdf = (x, y, z) => {
  const side = Math.abs(z)
  let d = 1
  if (y < 1.18) d = Math.min(d, trousers(x, y, z))
  if (y < 0.36) return Math.min(d, boots(x, y, z))
  d = Math.min(d, torso(x, y, side), link(x, y, side, S, 0.08, E, 0.066), link(x, y, side, E, 0.066, W, 0.055))
  if (x < 0.06 && y > 0.76) d = Math.min(d, pack(x - SNUG, y, z))
  if (y > 1.27) d = Math.min(d, head(x, y, z), helmet(x, y, z))
  return d
}

interface Part {
  mesh: MeshData
  bones: BoneName[]
  snug?: boolean
  paint: (x: number, y: number, z: number) => Rgb
}

const normalize = (v: Corner): Corner => {
  const l = length(...v) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
const cross = (a: Corner, b: Corner): Corner => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

function gradient(sdf: Sdf, [x, y, z]: Corner): Corner {
  const e = 0.004
  return normalize([sdf(x + e, y, z) - sdf(x - e, y, z), sdf(x, y + e, z) - sdf(x, y - e, z), sdf(x, y, z + e) - sdf(x, y, z - e)])
}

function smoothPath(points: Corner[], samples: number, closed = false): Corner[] {
  const n = points.length, spans = closed ? n : n - 1
  const at = (i: number) => (closed ? points[(i + n) % n] : points[clamp(i, 0, n - 1)])
  return Array.from({ length: closed ? samples : samples + 1 }, (_, i) => {
    const f = (i / samples) * spans, k = Math.min(Math.floor(f), spans - 1), t = f - k
    const [a, b, c, d] = [at(k - 1), at(k), at(k + 1), at(k + 2)]
    return [0, 1, 2].map((m) =>
      0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t ** 3)) as Corner
  })
}

// Barre una sección plana o redonda a lo largo de un camino: correas, cuerda y piolet.
function sweep(path: Corner[], wide: number, thick: number, up: (p: Corner) => Corner, closed = false, sides = 8): MeshData {
  const positions: number[] = [], normals: number[] = [], indices: number[] = []
  const n = path.length
  path.forEach((p, i) => {
    const next = path[closed ? (i + 1) % n : Math.min(i + 1, n - 1)], before = path[closed ? (i - 1 + n) % n : Math.max(i - 1, 0)]
    const tangent = normalize([next[0] - before[0], next[1] - before[1], next[2] - before[2]])
    const across = normalize(cross(tangent, up(p))), over = cross(across, tangent)
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a)
      const flat = wide === thick ? 1 : 1.25
      const u = clamp(c * flat, -1, 1) * wide, v = clamp(q * flat, -1, 1) * thick
      const normal = normalize([0, 1, 2].map((m) => across[m] * c * thick + over[m] * q * wide) as Corner)
      for (let m = 0; m < 3; m++) {
        positions.push(p[m] + across[m] * u + over[m] * v)
        normals.push(normal[m])
      }
    }
  })
  for (let i = 0; i < (closed ? n : n - 1); i++)
    for (let s = 0; s < sides; s++) {
      const a = i * sides + s, b = i * sides + ((s + 1) % sides)
      const c = ((i + 1) % n) * sides + s, d = ((i + 1) % n) * sides + ((s + 1) % sides)
      indices.push(a, c, b, b, c, d)
    }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices) }
}

// Pega cada punto de la correa a la superficie de la ropa.
const drape = (points: Corner[], sdf: Sdf, lift: number, samples: number) =>
  smoothPath(points, samples).map((p): Corner => {
    for (let i = 0; i < 4; i++) {
      const g = gradient(sdf, p), d = sdf(...p) - lift
      p = [p[0] - g[0] * d, p[1] - g[1] * d, p[2] - g[2] * d]
    }
    return p
  })

function straps(): Part[] {
  const coat: Sdf = (x, y, z) => torso(x, y, Math.abs(z)) - 0.012
  const outward = (p: Corner) => gradient(coat, p)
  const parts: Part[] = []
  const add = (mesh: MeshData, color: Rgb, bones: BoneName[], snug = false) => parts.push({ mesh, bones, snug, paint: () => color })
  for (const side of [-1, 1]) {
    const m = (p: Corner): Corner => [p[0], p[1], p[2] * side]
    const shoulder = drape([[-0.14, 1.4, 0.085], [-0.03, 1.47, 0.09], [0.09, 1.4, 0.098], [0.15, 1.27, 0.104], [0.14, 1.14, 0.125], [0.05, 1.05, 0.17], [-0.1, 1.02, 0.15]].map((p) => m(p as Corner)), coat, 0.007, 34)
    add(sweep(shoulder, 0.026, 0.009, outward), CHARCOAL, ['chest', 'spine'])
    const lid: Corner[] = [[-0.36, 1.42, 0.06], [-0.392, 1.36, 0.062], [-0.4, 1.25, 0.062], [-0.405, 1.16, 0.062]].map((p) => m(p as Corner))
    add(sweep(smoothPath(lid, 10), 0.011, 0.004, () => [-1, 0.1, 0]), STRAP, ['chest'], true)
  }
  add(sweep(drape([[0.15, 1.275, -0.1], [0.17, 1.27, 0], [0.15, 1.275, 0.1]], coat, 0.014, 10), 0.009, 0.004, outward), EMBER, ['chest'])
  return parts
}

function harness(): Part[] {
  const cloth: Sdf = (x, y, z) => Math.min(trousers(x, y, z), jacket(x, y, z))
  const band = (center: Corner, rx: number, rz: number, tilt: number, bones: BoneName[]): Part[] => {
    const ring = Array.from({ length: 30 }, (_, i): Corner => {
      const a = (i / 30) * Math.PI * 2
      let p: Corner = [center[0] + Math.cos(a) * rx, center[1] + Math.cos(a) * tilt, center[2] + Math.sin(a) * rz]
      for (let k = 0; k < 4; k++) {
        const g = gradient(cloth, p), d = cloth(...p) - 0.008
        p = [p[0] - g[0] * d, p[1], p[2] - g[2] * d]
      }
      return p
    })
    const outward = (p: Corner): Corner => normalize([p[0] - center[0], 0, p[2] - center[2]])
    return [
      { mesh: sweep(ring, 0.021, 0.008, outward, true), bones, paint: () => STRAP },
      { mesh: sweep(ring, 0.006, 0.0105, outward, true), bones, paint: () => EMBER },
    ]
  }
  return [
    ...band([0, 0.925, 0], 0.15, 0.18, 0, ['hips']),
    ...band([0, 0.735, 0.105], 0.12, 0.085, 0.03, ['hips', 'thighR']),
    ...band([0, 0.735, -0.105], 0.12, 0.085, 0.03, ['hips', 'thighL']),
  ]
}

function ropeCoil(): Part {
  const loops: Corner[] = []
  const turns = 7, steps = 26
  for (let i = 0; i < turns * steps; i++) {
    const a = (i / steps) * Math.PI * 2, turn = i / steps
    const wobble = Math.sin(turn * 2.4) * 0.012
    loops.push([-0.262 + Math.cos(a) * (0.066 + wobble), 1.235 + Math.sin(a) * (0.128 + wobble), 0.178 + (turn % 3.5) * 0.0105 + Math.sin(a * 2 + turn) * 0.004])
  }
  const mesh = sweep(loops, 0.0085, 0.0085, () => [0.1, 0.05, 1], false, 6)
  return { mesh, bones: ['chest'], snug: true, paint: (x, y) => (Math.sin((Math.atan2(y - 1.235, x + 0.262)) * 9) > 0.72 ? ROPE_MARK : ROPE) }
}

function ropeTies(): Part[] {
  return [1.29, 1.18].map((y): Part => {
    const ring = Array.from({ length: 16 }, (_, i): Corner => {
      const a = (i / 16) * Math.PI * 2
      return [-0.262 + Math.cos(a) * 0.082, y + Math.sin(a * 2) * 0.004, 0.194 + Math.sin(a) * 0.032]
    })
    return { mesh: sweep(ring, 0.009, 0.004, () => [0, 0, 1], true), bones: ['chest'], snug: true, paint: () => STRAP }
  })
}

const AXE_Z = -0.108
const iceAxeShaft = (): Part => ({
  mesh: sweep([[-0.366, 0.98, AXE_Z], [-0.366, 1.2, AXE_Z], [-0.372, 1.4, AXE_Z], [-0.376, 1.56, AXE_Z]], 0.0125, 0.0095, () => [1, 0, 0]),
  bones: ['chest'],
  snug: true,
  paint: (_x, y) => (y > 1.44 || (y > 1.06 && y < 1.09) ? STRAP : EMBER),
})
const iceAxeHead: Sdf = (x, y, z) => {
  const bend = 0.96 - (z - AXE_Z) ** 2 * 1.5
  const pick = Math.max(Math.abs(y - bend) - Math.max(0.003, 0.017 - Math.abs(z - AXE_Z) * 0.09), Math.abs(x + 0.366) - 0.005, z - AXE_Z - 0.15, AXE_Z - 0.085 - z)
  const adze = box(x + 0.366, y - 0.95, z - AXE_Z + 0.08, 0.03, 0.005, 0.02, 0.004)
  return Math.min(pick, adze) - 0.002
}

function carabiners(): Part[] {
  const make = (x: number, y: number, z: number, tilt: number): Part => {
    const ring = Array.from({ length: 18 }, (_, i): Corner => {
      const a = (i / 18) * Math.PI * 2, r = 0.019 + Math.cos(a) * 0.004
      return [x + Math.cos(a) * r * Math.cos(tilt), y + Math.sin(a) * 0.034, z + Math.cos(a) * r * Math.sin(tilt)]
    })
    return { mesh: sweep(ring, 0.0045, 0.0045, () => [Math.sin(tilt), 0, -Math.cos(tilt)], true, 6), bones: ['hips'], paint: () => STEEL }
  }
  return [make(0.05, 0.86, 0.172, 0.2), make(0.01, 0.85, 0.182, 0), make(-0.035, 0.865, 0.178, -0.2), make(0.045, 0.86, -0.174, -0.2), make(0, 0.852, -0.183, 0), make(0.158, 0.9, 0, 1.4)]
}

function slings(): Part[] {
  return [[0.05, 0.172, EMBER], [0.01, 0.182, TEAL], [-0.035, 0.178, RED], [0.045, -0.174, TEAL], [0, -0.183, EMBER]].map(([x, z, color]): Part => {
    const px = x as number, pz = z as number
    return {
      mesh: sweep([[px, 0.84, pz], [px + 0.004, 0.78, pz * 1.03], [px, 0.72, pz * 1.02]], 0.008, 0.003, () => [0, 0, Math.sign(pz)]),
      bones: ['hips'], paint: () => color as Rgb,
    }
  })
}

const legPaint: Part['paint'] = (x, y, z) => {
  if (y < 0.362) return y > 0.338 ? EMBER : GAITER
  const knee = ramp(y, 0.4, 0.42) * ramp(y, 0.585, 0.565) * ramp(x, 0.012, 0.03)
  const seat = ramp(y, 0.74, 0.76) * ramp(-x, 0.03, 0.05)
  return mix(TROUSER, PATCH, Math.max(knee, seat, ramp(Math.abs(z), 0.187, 0.192) * 0.6))
}

const jacketPaint: Part['paint'] = (x, y, zs) => {
  const z = Math.abs(zs), t = alongArm(x, y, z, S)
  if (y < 0.905 || (t > 0.515 && z > 0.4)) return CHARCOAL
  const seam = z < 0.16 && y < 1.36 ? quilt(y - 0.89, 0.066) : quilt(t, 0.062)
  const yoke = ramp(y, 1.33, 1.342) * ramp(z, 0.07, 0.08) * ramp(t, 0.13, 0.12)
  const zip = Math.abs(z) < 0.006 && x > 0.05 ? 1 : 0
  return mix(mix(mix(RED, CHARCOAL, yoke), rgb(0x3b0f08), (1 - ramp(seam, 0, 0.45)) * 0.6), STRAP, zip)
}

const coat = (): Part[] => [
  { mesh: meshFromSdf(jacket, [-0.2, 0.86, -0.62], [0.2, 1.58, 0.62], 0.0122), bones: ['hips', 'spine', 'chest', 'armR', 'foreR', 'armL', 'foreL'], paint: jacketPaint },
]

const gear = (): Part[] => [
  { mesh: meshFromSdf(trousers, [-0.16, 0.08, -0.24], [0.16, 1.03, 0.24], 0.0122), bones: ['hips', 'thighR', 'shinR', 'thighL', 'shinL'], paint: legPaint },
  { mesh: meshFromSdf(pack, [-0.43, 0.9, -0.21], [-0.1, 1.49, 0.21], 0.0132), bones: ['chest'], snug: true, paint: (x, y, z) => {
    if (y > 1.374 + (x + 0.26) * 0.12) return mix(TEAL_DARK, STRAP, Math.abs(Math.abs(z) - 0.062) < 0.011 ? 1 : 0)
    if (x < -0.352) return y > 1.185 ? STRAP : TEAL_DARK
    return y < 0.985 ? TEAL_DARK : TEAL
  } },
  { mesh: meshFromSdf(mat, [-0.36, 0.82, -0.21], [-0.19, 0.98, 0.21], 0.0125), bones: ['chest'], snug: true, paint: (_x, _y, z) => (Math.abs(Math.abs(z) - 0.1) < 0.013 ? STRAP : MAT) },
  { mesh: meshFromSdf(head, [-0.12, 1.42, -0.12], [0.16, 1.7, 0.12], 0.0088), bones: ['head'], paint: (x, y, z) => (y < 1.531 ? mix(SCARF, EMBER, Math.sin(y * 210 + Math.sin(z * 60)) > 0.9 ? 0.7 : 0) : mix(SKIN, rgb(0xa84f3a), ramp(x, 0.09, 0.125) * 0.55)) },
  { mesh: meshFromSdf(gloves, [-0.08, 0.77, -0.7], [0.09, 0.99, 0.7], 0.0074), bones: ['handR', 'handL'], paint: (x, y, z) => mix(CHARCOAL, GLOVE, ramp(alongArm(x, y, Math.abs(z), W), 0.018, 0.024)) },
  ...straps(), ...harness(), ropeCoil(), ...ropeTies(), ...slings(),
]

const shell = (): Part[] => [
  { mesh: meshFromSdf(helmet, [-0.17, 1.47, -0.14], [0.17, 1.74, 0.14], 0.0064), bones: ['head'], paint: (x, y, z) => {
    if (x > 0.128 && Math.abs(z) < 0.03 && y > 1.63) return STRAP
    if (y < 1.588 + x * 0.17) return STRAP
    return mix(HELMET, STRAP, ramp(Math.abs(y - 1.634 - x * 0.13), 0.013, 0.0075))
  } },
  { mesh: meshFromSdf(visor(0, 0.036), [0, 1.5, -0.13], [0.15, 1.65, 0.13], 0.0065), bones: ['head'], paint: () => STRAP },
  { mesh: meshFromSdf(boots, [-0.11, -0.01, -0.19], [0.17, 0.25, 0.19], 0.009), bones: ['footR', 'footL'], paint: (x, y) => {
    if (y < 0.038) return SOLE
    if (y > 0.165) return STRAP
    return mix(LEATHER, SOLE, Math.max(ramp(y, 0.062, 0.05) * 0.8, ramp(x, 0.1, 0.12) * 0.7))
  } },
  iceAxeShaft(),
]

const gleam = (): Part[] => [
  { mesh: meshFromSdf(visor(0.007, 0.027), [0.02, 1.5, -0.13], [0.15, 1.65, 0.13], 0.0065), bones: ['head'], paint: () => LENS },
  { mesh: meshFromSdf((x, y, z) => ellipsoid(x, y, z, 0.152, 1.655, 0, 0.008, 0.013, 0.02), [0.13, 1.63, -0.03], [0.17, 1.68, 0.03], 0.004), bones: ['head'], paint: () => rgb(0xfff2d8) },
  { mesh: meshFromSdf(iceAxeHead, [-0.45, 0.88, -0.27], [-0.32, 1, 0.27], 0.0045, false), bones: ['chest'], snug: true, paint: () => STEEL },
  ...carabiners(),
]

const volumes: Record<BoneName, Sdf> = (() => {
  const limb = (a: Corner, ra: number, b: Corner, rb: number, side: number): Sdf => (x, y, z) => link(x, y, z * side, a, ra, b, rb)
  const pair = (side: number) => ({
    arm: limb(S, 0.077, E, 0.063, side), fore: limb(E, 0.063, W, 0.052, side), hand: limb(W, 0.05, [W[0], W[1] - 0.08, W[2] + 0.07], 0.05, side),
    thigh: limb(H, 0.097, K, 0.072, side), shin: limb(K, 0.071, A, 0.064, side), foot: limb(A, 0.06, [0.1, 0.05, A[2]], 0.05, side),
  })
  const r = pair(1), l = pair(-1)
  return {
    hips: (x, y, z) => ellipsoid(x, y, z, 0, 0.92, 0, 0.13, 0.11, 0.165),
    spine: (x, y, z) => ellipsoid(x, y, z, 0, 1.06, 0, 0.135, 0.12, 0.165),
    chest: (x, y, z) => ellipsoid(x, y, z, 0, 1.28, 0, 0.15, 0.17, 0.185),
    head: (x, y, z) => ellipsoid(x, y, z, 0, 1.57, 0, 0.12, 0.13, 0.1),
    armR: r.arm, foreR: r.fore, handR: r.hand, thighR: r.thigh, shinR: r.shin, footR: r.foot,
    armL: l.arm, foreL: l.fore, handL: l.hand, thighL: l.thigh, shinL: l.shin, footL: l.foot,
  }
})()

const BLEND = 0.028

function assemble(parts: Part[], crevices: Sdf | null): Required<MeshData> {
  const vertices = parts.reduce((n, p) => n + p.mesh.positions.length / 3, 0)
  const triangles = parts.reduce((n, p) => n + p.mesh.indices.length, 0)
  const out: Required<MeshData> = {
    positions: new Float32Array(vertices * 3), normals: new Float32Array(vertices * 3), indices: new Uint32Array(triangles),
    colors: new Float32Array(vertices * 3), skinIndex: new Uint8Array(vertices * 4), skinWeight: new Float32Array(vertices * 4),
  }
  let v = 0, i = 0
  for (const { mesh, bones, paint, snug } of parts) {
    const { positions, normals, indices } = mesh
    for (const index of indices) out.indices[i++] = index + v
    for (let p = 0; p < positions.length; p += 3, v++) {
      const x0 = positions[p], x = x0 + (snug ? SNUG : 0), y = positions[p + 1], z = positions[p + 2]
      const nx = normals[p], ny = normals[p + 1], nz = normals[p + 2]
      out.positions.set([-z, y, x], v * 3)
      out.normals.set([-nz, ny, nx], v * 3)
      const open = crevices ? clamp(crevices(x + nx * 0.045, y + ny * 0.045, z + nz * 0.045) / 0.045) * 0.6 + clamp(crevices(x + nx * 0.12, y + ny * 0.12, z + nz * 0.12) / 0.12) * 0.4 : 1
      const shade = 0.34 + 0.66 * open
      const [r, g, b] = paint(x0, y, z)
      out.colors.set([r * shade, g * shade, b * shade], v * 3)

      const near = bones.map((name) => ({ name, d: bones.length === 1 ? 0 : volumes[name](x, y, z) })).sort((a, b) => a.d - b.d).slice(0, 4)
      const pull = near.map(({ d }) => Math.exp((near[0].d - d) / BLEND))
      const total = pull.reduce((s, w) => s + w, 0)
      near.forEach(({ name }, k) => {
        out.skinIndex[v * 4 + k] = boneIndex(name)
        out.skinWeight[v * 4 + k] = pull[k] / total
      })
    }
  }
  return out
}

const satchel: Sdf = (x, y, zs) => {
  const z = Math.abs(zs)
  let d = box(x, y - 0.17, z, 0.085, 0.17, 0.125 + (0.17 - y) * 0.08, 0.06)
  d = smin(d, box(x - 0.085, y - 0.11, z, 0.03, 0.075, 0.08, 0.025), 0.015)
  d = smin(d, smax(box(x - 0.012, y - 0.305, z, 0.105, 0.05, 0.13, 0.04), 0.25 - y + ramp(x, 0.02, 0.1) * 0.06, 0.02), 0.01)
  d = Math.min(d, capsule(x, y, z, -0.06, 0.33, 0.03, 0.009, -0.07, 0.4, 0, 0.009))
  d = Math.min(d, capsule(x, y, z, -0.1, 0.3, 0.06, 0.014, -0.115, 0.04, 0.09, 0.014))
  return d + fbm(x * 12, y * 10, z * 12, 2) * 0.016
}

export const FIGURE = {
  'climber-coat': () => assemble(coat(), body),
  'climber-gear': () => assemble(gear(), body),
  'climber-shell': () => assemble(shell(), null),
  'climber-gleam': () => assemble(gleam(), null),
  satchel: () => assemble([{
    mesh: meshFromSdf(satchel, [-0.15, -0.02, -0.18], [0.16, 0.43, 0.18], 0.0125),
    bones: ['chest'],
    paint: (x, y, z) => (Math.abs(Math.abs(z) - 0.062) < 0.012 && x > 0.03 ? CANVAS_DARK : mix(CANVAS, CANVAS_DARK, Math.max(ramp(y, 0.08, 0.02), ramp(y, 0.27, 0.29) * 0.6))),
  }], satchel),
}
