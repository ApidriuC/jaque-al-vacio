import * as THREE from 'three'
import { NOISE_GLSL, noiseUniform } from './glsl'

export type Side = 'w' | 'b'

interface StoneOptions extends THREE.MeshPhysicalMaterialParameters {
  key: string
  space: 'object' | 'instance' | 'world'
  surface: string
}

// La piedra se calcula por posición 3D: las vetas atraviesan el volumen y no hay costuras de UV.
function createStone({ key, space, surface, ...params }: StoneOptions) {
  const material = new THREE.MeshPhysicalMaterial(params)
  const seed = { value: Math.random() * 40 }
  const origin = {
    object: 'vSolid = position + uSeed;',
    instance: 'vSolid = position + instanceMatrix[3].xyz * 7.31;',
    world: 'vSolid = (modelMatrix * vec4(position, 1.0)).xyz;',
  }[space]

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSeed = seed
    shader.uniforms.uNoise = noiseUniform
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSolid;\nvarying vec3 vUpNormal;\nuniform float uSeed;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${origin}\nvUpNormal = mat3(modelMatrix) * objectNormal;`)
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSolid;
        varying vec3 vUpNormal;
        ${NOISE_GLSL}
        vec3 bumpNormal(vec3 n, vec3 pos, float height) {
          vec3 sx = dFdx(pos), sy = dFdy(pos);
          vec3 r1 = cross(sy, n), r2 = cross(n, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2);
          return normalize(abs(det) * n - grad);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float stoneRough = 0.0;
        float stoneHeight = 0.0;
        {
          vec3 p = vSolid;
          vec3 up = normalize(vUpNormal);
          vec3 tone = diffuseColor.rgb;
          ${surface}
          diffuseColor.rgb = tone;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + stoneRough, 0.05, 1.0);',
      )
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nnormal = bumpNormal(normal, -vViewPosition, stoneHeight);',
      )
  }
  material.customProgramCacheKey = () => `stone-${key}-${space}`
  return material
}

const IVORY = /* glsl */ `
  float cloud = fbm(p * 2.2);
  float thin = vein(p * 2.4, 26.0);
  float wide = vein(p * 1.3 + 5.0, 9.0);
  tone *= mix(0.86, 1.05, cloud);
  tone = mix(tone, vec3(0.50, 0.46, 0.42), wide * 0.28);
  tone = mix(tone, vec3(0.42, 0.32, 0.20), thin * 0.55);
  stoneRough = cloud * 0.12 - thin * 0.05;
`

const EBONY = /* glsl */ `
  float cloud = fbm(p * 3.0);
  float gold = vein(p * 1.7, 75.0);
  float grey = vein(p * 2.8 + 11.0, 22.0);
  tone *= mix(0.6, 1.5, cloud);
  tone = mix(tone, vec3(0.20, 0.20, 0.22), grey * 0.45);
  tone = mix(tone, vec3(0.95, 0.56, 0.18), gold * 0.62);
  stoneRough = cloud * 0.1;
`

export function createPieceMaterial(side: Side, broken = false) {
  return createStone({
    key: side === 'w' ? 'ivory' : 'ebony',
    space: 'object',
    surface: side === 'w' ? IVORY : EBONY,
    color: side === 'w' ? 0xe6d9c3 : 0x211f26,
    roughness: side === 'w' ? 0.3 : 0.2,
    clearcoat: side === 'w' ? 0.55 : 0.9,
    clearcoatRoughness: 0.16,
    envMapIntensity: side === 'w' ? 0.9 : 2.1,
    side: broken ? THREE.DoubleSide : THREE.FrontSide,
    shadowSide: THREE.BackSide,
  })
}

export function createFabricMaterial() {
  return createStone({
    key: 'fabric',
    space: 'object',
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.82,
    sheen: 0.35,
    sheenRoughness: 0.55,
    sheenColor: 0xb8c4d8,
    envMapIntensity: 0.55,
    surface: /* glsl */ `
      float crease = fbm(p * vec3(17.0, 11.0, 17.0));
      float weave = noise3(p * 210.0);
      float grime = fbm(p * 5.0 + 3.0);
      tone *= mix(0.78, 1.12, crease) * mix(0.8, 1.08, grime) * (0.93 + weave * 0.12);
      float frost = smoothstep(0.72, 1.05, up.y + (crease - 0.5) * 0.6) * 0.3;
      tone = mix(tone, vec3(0.8, 0.86, 0.95), frost);
      stoneRough = (crease - 0.5) * 0.12;
      stoneHeight = crease * 0.011 + weave * 0.0007;
    `,
  })
}

export function createTileMaterial(light: boolean) {
  return createStone({
    key: light ? 'tile-light' : 'tile-dark',
    space: 'instance',
    color: light ? 0xcdbb9c : 0x3d4650,
    roughness: 0.52,
    clearcoat: 0.18,
    clearcoatRoughness: 0.45,
    envMapIntensity: 0.8,
    surface: /* glsl */ `
      float cloud = fbm(p * 1.6);
      float line = vein(p * 1.1, 18.0);
      float grit = noise3(p * 46.0);
      tone *= mix(0.72, 1.18, cloud);
      tone = mix(tone, tone * ${light ? '0.55' : '2.1'}, line * 0.5);
      tone *= 0.94 + grit * 0.12;
      stoneRough = grit * 0.12 + cloud * 0.1;
      stoneHeight = (grit * 0.35 + cloud) * 0.012;
    `,
  })
}

export function createRockMaterial(options: { snow: number; scale?: number; color?: number }) {
  const scale = (options.scale ?? 1).toFixed(3)
  return createStone({
    key: `rock-${options.snow}-${scale}`,
    space: 'world',
    color: options.color ?? 0x6b6259,
    roughness: 0.92,
    clearcoat: 0,
    envMapIntensity: 0.7,
    surface: /* glsl */ `
      vec3 q = p * ${scale};
      float strata = noise3(vec3(q.x * 0.5, q.y * 3.2, q.z * 0.5) + fbm(q) * 1.6);
      float grain = fbm(q * 3.4);
      float crack = vein(q * 0.9, 14.0);
      tone *= mix(0.55, 1.25, strata) * mix(0.75, 1.2, grain);
      tone = mix(tone, tone * 0.28, crack * 0.7);
      float cover = smoothstep(${(1 - options.snow).toFixed(3)}, ${(1.18 - options.snow).toFixed(3)}, up.y + (grain - 0.5) * 0.5);
      tone = mix(tone, vec3(0.86, 0.90, 0.97), cover);
      stoneRough = -cover * 0.25;
      stoneHeight = (grain * 0.09 + strata * 0.06 - crack * 0.05) * (1.0 - cover * 0.8) / ${scale};
    `,
  })
}
