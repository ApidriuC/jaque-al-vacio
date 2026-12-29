import { capsule, ellipsoid, meshFromSdf, smax, smin } from './surfaceNets'

export function mitre(coarseness: number) {
  const tilt = 0.72
  return meshFromSdf(
    (x, y, z) => {
      const r = Math.sqrt(x * x + z * z)
      let d = ellipsoid(r, y, 0, 0, 1.02, 0, 0.168, 0.2, 0.168)
      d = smin(d, ellipsoid(r, y, 0, 0, 1.12, 0, 0.105, 0.2, 0.105), 0.09)
      d = smin(d, ellipsoid(r, y, 0, 0, 1.355, 0, 0.046, 0.046, 0.046), 0.02)
      const across = Math.cos(tilt) * (y - 1.14) - Math.sin(tilt) * (x - 0.06)
      const slit = Math.max(Math.abs(across) - 0.017, 0.035 - x)
      return smax(d, -slit, 0.012)
    },
    [-0.2, 0.8, -0.2],
    [0.2, 1.43, 0.2],
    0.0095 * coarseness,
  )
}

export function bust(coarseness: number) {
  const crest: [number, number][] = [
    [-0.265, 0.36], [-0.29, 0.5], [-0.285, 0.64], [-0.255, 0.77], [-0.205, 0.89], [-0.135, 0.99], [-0.05, 1.06],
  ]

  return meshFromSdf(
    (x, y, zSigned) => {
      const z = Math.abs(zSigned)
      const wide = z * 1.18

      let d = capsule(x, y, wide, -0.02, 0.24, 0, 0.225, -0.03, 0.4, 0, 0.215)
      d = smin(d, capsule(x, y, wide, -0.05, 0.4, 0, 0.21, -0.1, 0.62, 0, 0.172), 0.08)
      d = smin(d, capsule(x, y, wide, -0.1, 0.62, 0, 0.172, -0.06, 0.86, 0, 0.132), 0.06)
      d = smin(d, ellipsoid(x, y, z, 0.1, 0.38, 0, 0.13, 0.16, 0.13), 0.12)

      let head = capsule(x, y, z * 1.1, -0.02, 0.945, 0, 0.112, 0.2, 0.8, 0, 0.077)
      head = smin(head, ellipsoid(x, y, z, 0.05, 0.865, 0.022, 0.125, 0.118, 0.082), 0.05)
      head = smin(head, ellipsoid(x, y, z, 0.27, 0.735, 0, 0.078, 0.082, 0.064), 0.07)
      head = smin(head, ellipsoid(x, y, z, 0.235, 0.67, 0, 0.055, 0.04, 0.045), 0.04)
      head = smin(head, capsule(x, y, z, 0.03, 0.985, 0.062, 0.03, 0.13, 0.905, 0.058, 0.02), 0.04)
      d = smin(d, head, 0.045)

      const ear = capsule(x, y, z, -0.055, 1.03, 0.058, 0.04, -0.03, 1.175, 0.07, 0.008)
      const earHollow = capsule(x, y, z, -0.012, 1.05, 0.072, 0.02, -0.005, 1.14, 0.08, 0.006)
      d = smin(d, smax(ear, -earHollow, 0.012), 0.025)

      let mane = 1
      for (let i = 0; i < crest.length - 1; i++) {
        const [ax, ay] = crest[i], [bx, by] = crest[i + 1]
        mane = Math.min(mane, capsule(x, y, z * 0.95, ax, ay, 0, 0.05, bx, by, 0, 0.05))
      }
      const along = Math.atan2(y - 0.62, x - 0.12)
      const strands = Math.sin(along * 34 + z * 26) * 0.012
      d = smin(d, mane + strands, 0.035)
      d = smin(d, capsule(x, y, z, 0.0, 1.07, 0, 0.034, 0.075, 1.0, 0, 0.016) + Math.sin(z * 150) * 0.003, 0.02)

      d = smax(d, -ellipsoid(x, y, z, 0.095, 0.93, 0.108, 0.036, 0.024, 0.026), 0.018)
      d = smin(d, ellipsoid(x, y, z, 0.094, 0.927, 0.081, 0.021, 0.018, 0.018), 0.006)
      d = smax(d, -ellipsoid(x, y, z, 0.318, 0.748, 0.05, 0.019, 0.013, 0.02), 0.012)
      const mouth = Math.max(Math.abs(y - 0.697 + (x - 0.27) * 0.28) - 0.006, 0.19 - x)
      d = smax(d, -mouth, 0.012)

      return smax(d, 0.225 - y, 0.015)
    },
    [-0.38, 0.2, -0.28],
    [0.4, 1.22, 0.28],
    0.0105 * coarseness,
  )
}
