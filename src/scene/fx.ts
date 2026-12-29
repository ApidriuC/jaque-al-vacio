import type { Animator } from '../anim/animator'
import type { AudioEngine } from '../audio/engine'
import type { CameraRig } from './rig'
import type { Debris } from './debris'
import type { Particles } from './particles'

export interface Fx {
  anim: Animator
  audio: AudioEngine
  rig: CameraRig
  debris: Debris
  dust: Particles
  sparks: Particles
}
