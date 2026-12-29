import * as THREE from 'three'

export interface Palette {
  zenith: THREE.Color
  horizon: THREE.Color
  cloudLight: THREE.Color
  cloudShade: THREE.Color
  sun: THREE.Color
  sunPower: number
  sunHeight: number
  ambient: number
  stars: number
  snow: number
}

const palette = (
  zenith: number, horizon: number, cloudLight: number, cloudShade: number, sun: number,
  sunPower: number, sunHeight: number, ambient: number, stars: number, snow: number,
): Palette => ({
  zenith: new THREE.Color(zenith),
  horizon: new THREE.Color(horizon),
  cloudLight: new THREE.Color(cloudLight),
  cloudShade: new THREE.Color(cloudShade),
  sun: new THREE.Color(sun),
  sunPower, sunHeight, ambient, stars, snow,
})

const ASCENT = [
  palette(0x34598c, 0xf0b48c, 0xffe0c4, 0x8d86a6, 0xffd0a0, 3.4, 0.34, 0.75, 0, 0.35),
  palette(0x1c55a3, 0x9cc4e2, 0xf4f8ff, 0x5f86b6, 0xffeccf, 3.7, 0.6, 0.7, 0, 0.45),
  palette(0x34386f, 0xff9458, 0xffb98a, 0x6a4f7d, 0xffa562, 3.6, 0.24, 0.7, 0.15, 0.6),
  palette(0x10173a, 0x7d5688, 0xa583b0, 0x2b2c54, 0xd9a9ff, 2.5, 0.3, 0.7, 0.8, 0.8),
  palette(0x060a18, 0x2f4460, 0x6d86a8, 0x141d33, 0xaec9ff, 2.6, 0.55, 0.65, 0.5, 1.6),
]

export const SUMMIT = palette(0x2f66ad, 0xffc98a, 0xfff0d8, 0x9a94bd, 0xffdba8, 4, 0.3, 0.9, 0.1, 0.25)

export function paletteAt(progress: number): Palette {
  const x = Math.min(0.9999, Math.max(0, progress)) * (ASCENT.length - 1)
  const a = ASCENT[Math.floor(x)], b = ASCENT[Math.floor(x) + 1]
  const t = x % 1
  const mix = (p: number, q: number) => p + (q - p) * t
  return {
    zenith: a.zenith.clone().lerp(b.zenith, t),
    horizon: a.horizon.clone().lerp(b.horizon, t),
    cloudLight: a.cloudLight.clone().lerp(b.cloudLight, t),
    cloudShade: a.cloudShade.clone().lerp(b.cloudShade, t),
    sun: a.sun.clone().lerp(b.sun, t),
    sunPower: mix(a.sunPower, b.sunPower),
    sunHeight: mix(a.sunHeight, b.sunHeight),
    ambient: mix(a.ambient, b.ambient),
    stars: mix(a.stars, b.stars),
    snow: mix(a.snow, b.snow),
  }
}
