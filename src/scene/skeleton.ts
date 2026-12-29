import type { Corner } from './surfaceNets'

export type Vec3 = Corner

// El escalador mira hacia +z y su lado derecho queda en -x. Alturas medidas desde la suela.
export const SHOULDER: Vec3 = [0.18, 1.36, 0]
export const ELBOW: Vec3 = [0.366, 1.138, -0.005]
export const WRIST: Vec3 = [0.533, 0.939, 0]
export const HIP: Vec3 = [0.095, 0.87, 0]
export const KNEE: Vec3 = [0.105, 0.47, 0.008]
export const ANKLE: Vec3 = [0.11, 0.085, -0.015]

export type BoneName =
  | 'hips' | 'spine' | 'chest' | 'head'
  | 'armR' | 'foreR' | 'handR' | 'armL' | 'foreL' | 'handL'
  | 'thighR' | 'shinR' | 'footR' | 'thighL' | 'shinL' | 'footL'

interface BoneSpec {
  name: BoneName
  parent: BoneName | null
  at: Vec3
}

const right = ([x, y, z]: Vec3): Vec3 => [-x, y, z]

export const BONES: BoneSpec[] = [
  { name: 'hips', parent: null, at: [0, 0.9, 0] },
  { name: 'spine', parent: 'hips', at: [0, 1, 0] },
  { name: 'chest', parent: 'spine', at: [0, 1.16, 0] },
  { name: 'head', parent: 'chest', at: [0, 1.45, 0] },
  { name: 'armR', parent: 'chest', at: right(SHOULDER) },
  { name: 'foreR', parent: 'armR', at: right(ELBOW) },
  { name: 'handR', parent: 'foreR', at: right(WRIST) },
  { name: 'armL', parent: 'chest', at: SHOULDER },
  { name: 'foreL', parent: 'armL', at: ELBOW },
  { name: 'handL', parent: 'foreL', at: WRIST },
  { name: 'thighR', parent: 'hips', at: right(HIP) },
  { name: 'shinR', parent: 'thighR', at: right(KNEE) },
  { name: 'footR', parent: 'shinR', at: right(ANKLE) },
  { name: 'thighL', parent: 'hips', at: HIP },
  { name: 'shinL', parent: 'thighL', at: KNEE },
  { name: 'footL', parent: 'shinL', at: ANKLE },
]

export const boneIndex = (name: BoneName) => BONES.findIndex((b) => b.name === name)
