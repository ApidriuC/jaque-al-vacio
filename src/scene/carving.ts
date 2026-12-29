import * as THREE from 'three'
import CarvingWorker from './carving.worker?worker'
import { CARVINGS, type CarvingName } from './carvings'
import type { MeshData } from './surfaceNets'

const ready = new Map<CarvingName, MeshData>()

const SHIFTS: CarvingName[][] = [
  ['wall', 'range', 'needle'],
  ['summit', 'spire', 'throne'],
  ['climber-coat', 'climber-shell'],
  ['climber-gear', 'climber-gleam', 'satchel', 'peak'],
  ['bust-full', 'mitre-full'],
  ['bust-light', 'mitre-light', 'route'],
]

const carveShift = (names: CarvingName[], onCarved: () => void) =>
  new Promise<void>((done) => {
    const worker = new CarvingWorker()
    let left = names.length
    const finish = () => {
      worker.terminate()
      done()
    }
    worker.onerror = finish
    worker.onmessage = ({ data }: MessageEvent<{ name: CarvingName; mesh: MeshData }>) => {
      ready.set(data.name, data.mesh)
      onCarved()
      if (--left === 0) finish()
    }
    worker.postMessage(names)
  })

export function carveEverything(onProgress: (share: number) => void) {
  const total = SHIFTS.flat().length
  let done = 0
  return Promise.all(SHIFTS.map((names) => carveShift(names, () => onProgress(++done / total)))).catch(() => {})
}

// Si los hilos fallaron, la malla que falte se talla aquí mismo.
export function carved(name: CarvingName) {
  const { positions, normals, indices, colors, skinIndex, skinWeight }: MeshData = ready.get(name) ?? CARVINGS[name]()
  ready.delete(name)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  if (colors) geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  if (skinIndex) geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4))
  if (skinWeight) geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  return geometry
}
