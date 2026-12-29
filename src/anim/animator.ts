export type Ease = (t: number) => number

export const ease = {
  linear: (t: number) => t,
  in: (t: number) => t * t * t,
  out: (t: number) => 1 - (1 - t) ** 3,
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2,
  outQuint: (t: number) => 1 - (1 - t) ** 5,
}

interface Track {
  elapsed: number
  duration: number
  onUpdate: (t: number) => void
  done: () => void
}

export class Animator {
  timeScale = 1
  private tracks: Track[] = []

  run(duration: number, onUpdate: (t: number) => void, curve: Ease = ease.inOut) {
    return new Promise<void>((done) => {
      this.tracks.push({ elapsed: 0, duration, onUpdate: (t) => onUpdate(curve(t)), done })
    })
  }

  wait(seconds: number) {
    return this.run(seconds, () => {})
  }

  // Olvida lo que estaba en marcha: quien esperaba esas animaciones ya no continúa.
  cancel() {
    this.tracks = []
    this.timeScale = 1
  }

  update(dt: number) {
    for (const track of [...this.tracks]) {
      track.elapsed += dt
      const t = track.duration <= 0 ? 1 : Math.min(1, track.elapsed / track.duration)
      track.onUpdate(t)
      if (t === 1) {
        const index = this.tracks.indexOf(track)
        if (index >= 0) this.tracks.splice(index, 1)
        track.done()
      }
    }
  }
}

export const damp = (current: number, target: number, lambda: number, dt: number) =>
  target + (current - target) * Math.exp(-lambda * dt)
