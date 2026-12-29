export interface MeshData {
  positions: Float32Array<ArrayBuffer>
  normals: Float32Array<ArrayBuffer>
  indices: Uint32Array<ArrayBuffer>
  colors?: Float32Array<ArrayBuffer>
  skinIndex?: Uint8Array<ArrayBuffer>
  skinWeight?: Float32Array<ArrayBuffer>
}

export type Corner = [x: number, y: number, z: number]

export type Sdf = (x: number, y: number, z: number) => number

// Math.hypot es mucho más lento y aquí se llama millones de veces.
export const length = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z)

export const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}

export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k)

export function capsule(
  x: number, y: number, z: number,
  ax: number, ay: number, az: number, ra: number,
  bx: number, by: number, bz: number, rb: number,
) {
  const dx = bx - ax, dy = by - ay, dz = bz - az
  const px = x - ax, py = y - ay, pz = z - az
  const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)))
  return length(px - dx * t, py - dy * t, pz - dz * t) - (ra + (rb - ra) * t)
}

export function ellipsoid(
  x: number, y: number, z: number,
  cx: number, cy: number, cz: number,
  rx: number, ry: number, rz: number,
) {
  const px = x - cx, py = y - cy, pz = z - cz
  const k0 = length(px / rx, py / ry, pz / rz)
  const k1 = length(px / (rx * rx), py / (ry * ry), pz / (rz * rz))
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1
}

const BLOCK = 4
const STEEPEST = 2.6

// Muestrea la distancia solo cerca de la superficie. Si la figura es simétrica en z, calcula media y la refleja.
function sampleField(sdf: Sdf, [minX, minY, minZ]: Corner, nx: number, ny: number, nz: number, cell: number, mirrored: boolean) {
  const field = new Float32Array(nx * ny * nz)
  const half = mirrored ? Math.ceil(nz / 2) : nz
  const reach = ((BLOCK - 1) / 2) * cell
  const margin = reach * Math.sqrt(3) * STEEPEST
  for (let k0 = 0; k0 < half; k0 += BLOCK)
    for (let j0 = 0; j0 < ny; j0 += BLOCK)
      for (let i0 = 0; i0 < nx; i0 += BLOCK) {
        const x0 = minX + i0 * cell, y0 = minY + j0 * cell, z0 = minZ + k0 * cell
        const middle = sdf(x0 + reach, y0 + reach, z0 + reach)
        const far = Math.abs(middle) > margin
        for (let k = k0; k < Math.min(k0 + BLOCK, half); k++)
          for (let j = j0; j < Math.min(j0 + BLOCK, ny); j++)
            for (let i = i0; i < Math.min(i0 + BLOCK, nx); i++) {
              const value = far ? middle : sdf(minX + i * cell, minY + j * cell, minZ + k * cell)
              field[i + nx * (j + ny * k)] = value
              if (mirrored) field[i + nx * (j + ny * (nz - 1 - k))] = value
            }
      }
  return field
}

// Convierte una función de distancia en malla: un vértice por celda que cruza la superficie.
export function meshFromSdf(sdf: Sdf, min: Corner, max: Corner, cell: number, mirrored = true): MeshData {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1
  const [minX, minY] = min, minZ = (-(nz - 1) * cell) / 2
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k)
  const field = sampleField(sdf, [minX, minY, minZ], nx, ny, nz, cell, mirrored)

  const step = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1]
  const vertexOf = new Int32Array(nx * ny * nz).fill(-1)
  const positions: number[] = []
  const indices: number[] = []

  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let sx = 0, sy = 0, sz = 0, crossings = 0
        const base = at(i, j, k)
        const inside = field[base] < 0
        let mixed = false
        for (let c = 1; c < 8 && !mixed; c++) mixed = field[base + step[c]] < 0 !== inside
        if (!mixed) continue
        for (let c = 0; c < 8; c++)
          for (let axis = 0; axis < 3; axis++) {
            if (c & (1 << axis)) continue
            const a = field[base + step[c]], b = field[base + step[c | (1 << axis)]]
            if (a < 0 === b < 0) continue
            const t = a / (a - b)
            sx += (c & 1) + (axis === 0 ? t : 0)
            sy += ((c >> 1) & 1) + (axis === 1 ? t : 0)
            sz += (c >> 2) + (axis === 2 ? t : 0)
            crossings++
          }
        vertexOf[base] = positions.length / 3
        positions.push(
          minX + (i + sx / crossings) * cell,
          minY + (j + sy / crossings) * cell,
          minZ + (k + sz / crossings) * cell,
        )
      }

  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    if (flip) indices.push(a, c, b, a, d, c)
    else indices.push(a, b, c, a, c, d)
  }
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const inside = field[at(i, j, k)] < 0
        const v = (di: number, dj: number, dk: number) => vertexOf[at(i - di, j - dj, k - dk)]
        if (inside !== field[at(i + 1, j, k)] < 0) quad(v(0, 1, 1), v(0, 0, 1), v(0, 0, 0), v(0, 1, 0), !inside)
        if (inside !== field[at(i, j + 1, k)] < 0) quad(v(1, 0, 1), v(1, 0, 0), v(0, 0, 0), v(0, 0, 1), !inside)
        if (inside !== field[at(i, j, k + 1)] < 0) quad(v(1, 1, 0), v(0, 1, 0), v(0, 0, 0), v(1, 0, 0), !inside)
      }

  const normals = new Float32Array(positions.length)
  const e = cell * 0.3
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2]
    const a = sdf(x + e, y - e, z - e), b = sdf(x - e, y - e, z + e)
    const c = sdf(x - e, y + e, z - e), d = sdf(x + e, y + e, z + e)
    const gx = a - b - c + d, gy = c + d - a - b, gz = b + d - a - c
    const scale = 1 / (length(gx, gy, gz) || 1)
    normals[i] = gx * scale
    normals[i + 1] = gy * scale
    normals[i + 2] = gz * scale
  }

  return { positions: new Float32Array(positions), normals, indices: new Uint32Array(indices) }
}
