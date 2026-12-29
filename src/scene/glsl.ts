import * as THREE from 'three'

const LATTICE = 32

// Cada texel guarda los valores de cuatro esquinas vecinas: con dos lecturas se arma la celda completa.
function noiseLattice() {
  const values = new Uint8Array(LATTICE ** 3).map(() => Math.random() * 256)
  const at = (x: number, y: number, z: number) => values[(x % LATTICE) + LATTICE * ((y % LATTICE) + LATTICE * z)]
  const data = new Uint8Array(LATTICE ** 3 * 4)
  let i = 0
  for (let z = 0; z < LATTICE; z++)
    for (let y = 0; y < LATTICE; y++)
      for (let x = 0; x < LATTICE; x++) {
        data[i++] = at(x, y, z)
        data[i++] = at(x + 1, y, z)
        data[i++] = at(x, y + 1, z)
        data[i++] = at(x + 1, y + 1, z)
      }
  const texture = new THREE.Data3DTexture(data, LATTICE, LATTICE, LATTICE)
  texture.needsUpdate = true
  return texture
}

export const noiseUniform = { value: noiseLattice() }

export const NOISE_GLSL = /* glsl */ `
uniform sampler3D uNoise;
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float noise3(vec3 p) {
  vec3 cell = floor(p), f = p - cell;
  f = f * f * (3.0 - 2.0 * f);
  ivec3 i = ivec3(cell) & ${LATTICE - 1};
  vec4 corners = mix(texelFetch(uNoise, i, 0), texelFetch(uNoise, ivec3(i.xy, (i.z + 1) & ${LATTICE - 1}), 0), f.z);
  vec2 row = mix(corners.xz, corners.yw, f.x);
  return mix(row.x, row.y, f.y);
}
float fbm(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise3(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v / 0.9375;
}
float vein(vec3 p, float sharpness) {
  vec3 warp = vec3(noise3(p * 1.7), noise3(p * 1.7 + 9.2), noise3(p * 1.7 + 23.7));
  float n = fbm(p + warp * 1.4);
  return pow(1.0 - abs(n * 2.0 - 1.0), sharpness);
}
`
