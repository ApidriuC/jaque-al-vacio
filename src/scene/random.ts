export function seeded(seed: number) {
  let state = seed >>> 0 || 1
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const GRADIENTS = new Int8Array([
  1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1,
])

// Ruido simplex 3D sobre tablas planas: las montañas lo evalúan más de un millón de veces al cargar.
function simplex3(random: () => number) {
  const hash = new Uint8Array(512)
  for (let i = 0; i < 256; i++) hash[i] = hash[i + 256] = Math.floor(random() * 256)

  const corner = (h: number, x: number, y: number, z: number) => {
    const t = 0.6 - x * x - y * y - z * z
    if (t < 0) return 0
    const g = (h % 12) * 3
    return t * t * t * t * (GRADIENTS[g] * x + GRADIENTS[g + 1] * y + GRADIENTS[g + 2] * z)
  }

  return (x: number, y: number, z: number) => {
    const skew = (x + y + z) / 3
    const i = Math.floor(x + skew), j = Math.floor(y + skew), k = Math.floor(z + skew)
    const unskew = (i + j + k) / 6
    const x0 = x - i + unskew, y0 = y - j + unskew, z0 = z - k + unskew

    const xy = x0 >= y0, xz = x0 >= z0, yz = y0 >= z0
    const i1 = xy && xz ? 1 : 0, j1 = !xy && yz ? 1 : 0, k1 = i1 + j1 ? 0 : 1
    const i2 = xy || xz ? 1 : 0, j2 = !xy || yz ? 1 : 0, k2 = i2 + j2 === 2 ? 0 : 1

    const a = i & 255, b = j & 255, c = k & 255
    return 32 * (
      corner(hash[a + hash[b + hash[c]]], x0, y0, z0) +
      corner(hash[a + i1 + hash[b + j1 + hash[c + k1]]], x0 - i1 + 1 / 6, y0 - j1 + 1 / 6, z0 - k1 + 1 / 6) +
      corner(hash[a + i2 + hash[b + j2 + hash[c + k2]]], x0 - i2 + 1 / 3, y0 - j2 + 1 / 3, z0 - k2 + 1 / 3) +
      corner(hash[a + 1 + hash[b + 1 + hash[c + 1]]], x0 - 0.5, y0 - 0.5, z0 - 0.5)
    )
  }
}

export function createNoise(seed: number) {
  const random = seeded(seed)
  const simplex = simplex3(random)
  const fbm = (x: number, y: number, z: number, octaves = 4) => {
    let value = 0, amplitude = 0.5, frequency = 1
    for (let i = 0; i < octaves; i++) {
      value += amplitude * simplex(x * frequency, y * frequency, z * frequency)
      amplitude *= 0.5
      frequency *= 2.07
    }
    return value
  }
  const ridged = (x: number, y: number, z: number, octaves = 5) => {
    let value = 0, amplitude = 0.5, frequency = 1
    for (let i = 0; i < octaves; i++) {
      value += amplitude * (1 - Math.abs(simplex(x * frequency, y * frequency, z * frequency))) ** 2
      amplitude *= 0.5
      frequency *= 2.1
    }
    return value
  }
  return { random, fbm, ridged }
}
