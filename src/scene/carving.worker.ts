import { CARVINGS, type CarvingName } from './carvings'

self.onmessage = ({ data }: MessageEvent<CarvingName[]>) => {
  for (const name of data) {
    const mesh = CARVINGS[name]()
    self.postMessage({ name, mesh }, { transfer: Object.values(mesh).map((list) => list.buffer) })
  }
}
