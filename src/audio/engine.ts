import type { PieceType } from '../scene/pieceGeometry'

const MARBLE_MODES = [1, 2.76, 5.4, 8.93]
const PITCH: Record<PieceType, number> = { p: 940, n: 700, b: 820, r: 390, q: 580, k: 300 }
const SCALE = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22]
const ROOT = 146.83

export interface Levels {
  volume: number
  effects: number
  wind: number
  muted: boolean
}

const semitones = (n: number) => 2 ** (n / 12)

export class AudioEngine {
  private ctx!: BaseAudioContext
  private master!: GainNode
  private dry!: GainNode
  private wet!: GainNode
  private effects!: GainNode
  private air!: GainNode
  private noise!: AudioBuffer
  private breeze?: { body: GainNode; tone: BiquadFilterNode; whistle: GainNode; pitch: BiquadFilterNode }
  private gustClock = 0
  private combo = 0
  private heartTimer = 0
  private levels: Levels = { volume: 0.8, effects: 1, wind: 0.85, muted: false }
  private live?: AudioContext

  unlock() {
    this.prepare()
    void this.live!.resume()
  }

  // Abre el audio en pausa durante el título: abrirlo en el primer clic congelaría el botón.
  prepare() {
    if (this.live) return
    this.live = new AudioContext()
    document.addEventListener('visibilitychange', () => {
      void (document.hidden ? this.live?.suspend() : this.live?.resume())
    })
    this.build(this.live)
    this.startAmbience()
    this.setLevels(this.levels)
  }

  build(ctx: BaseAudioContext) {
    this.ctx = ctx
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -10
    limiter.ratio.value = 8
    limiter.attack.value = 0.002
    limiter.release.value = 0.18
    this.master = ctx.createGain()
    // El limitador compensa hacia arriba: sin este recorte los golpes fuertes pasan de 0 dB.
    const trim = ctx.createGain()
    trim.gain.value = 0.7
    this.master.connect(limiter).connect(trim).connect(ctx.destination)
    this.effects = ctx.createGain()
    this.effects.connect(this.master)
    this.air = ctx.createGain()
    this.air.connect(this.master)

    this.dry = ctx.createGain()
    this.dry.connect(this.effects)
    this.wet = ctx.createGain()
    this.wet.gain.value = 0.5
    const reverb = ctx.createConvolver()
    reverb.buffer = this.mountainEcho()
    this.wet.connect(reverb).connect(this.effects)

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = this.noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }

  setLevels(levels: Levels) {
    this.levels = levels
    if (!this.live) return
    const now = this.live.currentTime
    this.master.gain.setTargetAtTime(levels.muted ? 0 : levels.volume ** 1.5, now, 0.05)
    this.effects.gain.setTargetAtTime(levels.effects ** 1.5, now, 0.05)
    this.air.gain.setTargetAtTime(levels.wind ** 1.5, now, 0.05)
  }

  private get ready() {
    return !!this.ctx && !this.levels.muted
  }

  // Cola difusa más tres rebotes tardíos, como el eco entre paredes de roca.
  private mountainEcho() {
    const { sampleRate } = this.ctx
    const length = Math.floor(sampleRate * 3.4)
    const buffer = this.ctx.createBuffer(2, length, sampleRate)
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel)
      let low = 0
      for (let i = 0; i < length; i++) {
        const t = i / sampleRate
        const softness = 0.55 - Math.min(0.42, t * 0.2)
        low += (Math.random() * 2 - 1 - low) * softness
        data[i] = low * Math.exp(-t * 2.3) * 0.5
      }
      for (const [delay, gain] of [[0.31, 0.5], [0.58, 0.32], [0.97, 0.18]]) {
        const start = Math.floor((delay + channel * 0.023) * sampleRate)
        for (let i = 0; i < sampleRate * 0.05; i++) data[start + i] += (Math.random() * 2 - 1) * gain * Math.exp(-i / (sampleRate * 0.012))
      }
    }
    return buffer
  }

  private envelope(peak: number, at: number, attack: number, decay: number, wet = 0.35) {
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.linearRampToValueAtTime(peak, at + attack)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay)
    gain.connect(this.dry)
    if (wet > 0) {
      const send = this.ctx.createGain()
      send.gain.value = wet
      gain.connect(send).connect(this.wet)
    }
    return gain
  }

  private tone(options: {
    from: number; to?: number; at: number; peak: number; decay: number
    attack?: number; type?: OscillatorType; wet?: number; glide?: number
  }) {
    const { from, to = from, at, peak, decay, attack = 0.002, type = 'sine', wet, glide = decay } = options
    const osc = this.ctx.createOscillator()
    osc.type = type
    osc.frequency.setValueAtTime(from, at)
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + glide)
    osc.connect(this.envelope(peak, at, attack, decay, wet))
    osc.start(at)
    osc.stop(at + attack + decay + 0.05)
    return osc
  }

  private hiss(options: {
    at: number; peak: number; decay: number; from: number; to?: number
    attack?: number; q?: number; type?: BiquadFilterType; wet?: number
  }) {
    const { at, peak, decay, from, to = from, attack = 0.001, q = 0.8, type = 'bandpass', wet } = options
    const source = this.ctx.createBufferSource()
    source.buffer = this.noise
    source.loop = true
    const filter = this.ctx.createBiquadFilter()
    filter.type = type
    filter.Q.value = q
    filter.frequency.setValueAtTime(from, at)
    if (to !== from) filter.frequency.exponentialRampToValueAtTime(to, at + attack + decay)
    source.connect(filter).connect(this.envelope(peak, at, attack, decay, wet))
    source.start(at, Math.random() * 1.5)
    source.stop(at + attack + decay + 0.05)
  }

  private marble(pitch: number, at: number, gain: number, ring = 1) {
    MARBLE_MODES.forEach((mode, i) => {
      this.tone({
        from: pitch * mode * (0.985 + Math.random() * 0.03),
        at, peak: (gain * 0.24) / (i + 1), decay: (0.16 / (1 + i * 0.7)) * ring, wet: 0.3,
      })
    })
    this.hiss({ at, peak: gain * 0.5, decay: 0.018, from: 3800, q: 0.6 })
  }

  private thud(at: number, gain: number, from = 130, to = 42, decay = 0.2) {
    this.tone({ from, to, at, peak: gain, decay, attack: 0.003, wet: 0.2 })
  }

  private bell(frequency: number, at: number, gain: number, decay = 1.6) {
    for (const [ratio, level] of [[1, 1], [2, 0.5], [2.99, 0.28], [4.2, 0.13]]) {
      this.tone({ from: frequency * ratio, at, peak: gain * level * 0.3, decay: decay / Math.sqrt(ratio), wet: 0.8 })
    }
  }

  private rubble(at: number, gain: number, spread: number, grains: number, low = 700, high = 5200) {
    for (let i = 0; i < grains; i++) {
      const t = at + spread * Math.random() ** 1.9
      const pitch = low * (high / low) ** Math.random()
      const level = gain * (0.35 + Math.random() * 0.65) * (1 - (t - at) / spread * 0.75)
      this.tone({ from: pitch, to: pitch * 0.86, at: t, peak: level * 0.13, decay: 0.03 + Math.random() * 0.07, wet: 0.35 })
      if (i % 2) this.hiss({ at: t, peak: level * 0.24, decay: 0.02 + Math.random() * 0.04, from: pitch * 1.4, q: 2.5 })
    }
  }

  lift(type: PieceType) {
    if (!this.ready) return
    const at = this.ctx.currentTime
    this.tone({ from: PITCH[type] * 0.75, to: PITCH[type] * 1.5, at, peak: 0.34, decay: 0.1, wet: 0.5 })
    this.hiss({ at, peak: 0.28, decay: 0.07, from: 2400, to: 5200 })
  }

  place(type: PieceType, gain = 1) {
    if (!this.ready) return
    const at = this.ctx.currentTime
    const weight = { p: 0.35, n: 0.55, b: 0.5, r: 0.85, q: 0.75, k: 0.95 }[type]
    this.marble(PITCH[type] * (0.97 + Math.random() * 0.06), at, 1.35 * gain, 0.9 + weight * 0.6)
    this.thud(at, 0.75 * weight * gain)
    if (type === 'k') this.bell(ROOT / 2, at, 0.3 * gain, 2.4)
  }

  // Apoyo con base de fieltro: grave, corto y casi sin brillo, para que veinte fichas seguidas no se amontonen.
  arrive(type: PieceType) {
    if (!this.ready) return
    const at = this.ctx.currentTime
    const pitch = PITCH[type] * (0.36 + Math.random() * 0.03)
    this.tone({ from: pitch, to: pitch * 0.82, at, peak: 0.075, decay: 0.1, attack: 0.007, wet: 0.12 })
    this.hiss({ at, peak: 0.05, decay: 0.045, attack: 0.005, from: 620, q: 0.4, type: 'lowpass', wet: 0.08 })
  }

  travel(type: PieceType, duration: number) {
    if (!this.ready) return
    const at = this.ctx.currentTime
    if (type === 'p') {
      this.marble(1250, at, 0.8)
    } else if (type === 'n') {
      ;[0, 0.11, 0.2].forEach((t, i) => this.hoof(at + t * (duration / 0.5), 0.32 + i * 0.12, i))
    } else if (type === 'b') {
      this.tone({ from: 660, to: 1320, at, peak: 0.16, decay: duration, attack: 0.08, wet: 0.9 })
      this.tone({ from: 994, to: 1984, at, peak: 0.09, decay: duration, attack: 0.1, wet: 0.9 })
      this.hiss({ at, peak: 0.14, decay: duration, attack: 0.08, from: 1800, to: 6200, q: 3, wet: 0.6 })
    } else if (type === 'r') {
      this.hiss({ at, peak: 1.3, decay: duration, attack: 0.06, from: 260, to: 420, q: 1.6 })
      const steps = Math.floor(duration * 34)
      for (let i = 0; i < steps; i++) {
        this.hiss({ at: at + (i / steps) * duration, peak: 0.4 + Math.random() * 0.5, decay: 0.03, from: 500 + Math.random() * 900, q: 4 })
      }
    } else if (type === 'q') {
      ;[0, 7, 12, 15, 19].forEach((n, i) =>
        this.tone({ from: ROOT * 2 * semitones(n - 5), to: ROOT * 2 * semitones(n), at: at + i * 0.045, peak: 0.06, decay: duration + 0.25, attack: 0.12, type: 'triangle', wet: 0.9, glide: duration }))
      this.hiss({ at, peak: 0.07, decay: duration, attack: duration * 0.7, from: 700, to: 7000, q: 1.2, wet: 0.7 })
    } else {
      this.tone({ from: 73.4, at, peak: 0.32, decay: duration + 0.8, attack: 0.05, wet: 0.7 })
      this.tone({ from: 110, at, peak: 0.14, decay: duration + 0.6, attack: 0.05, wet: 0.7 })
    }
  }

  private hoof(at: number, gain: number, i: number) {
    const pitch = [430, 560, 390][i % 3]
    this.tone({ from: pitch, to: pitch * 0.72, at, peak: gain * 0.55, decay: 0.05, wet: 0.3 })
    this.hiss({ at, peak: gain * 0.5, decay: 0.022, from: 1400, q: 1.6 })
  }

  capture(type: PieceType) {
    if (!this.ready) return
    const at = this.ctx.currentTime
    const note = ROOT * 2 * semitones(SCALE[Math.min(this.combo, SCALE.length - 1)])
    this.combo++

    if (type === 'b') {
      this.hiss({ at, peak: 0.24, decay: 0.2, attack: 0.05, from: 2600, to: 9500, q: 1.4, wet: 0.7 })
      for (const f of [2093, 3322, 4978, 6644]) this.tone({ from: f, to: f * 1.01, at: at + 0.14, peak: 0.075, decay: 0.9, wet: 0.9 })
      this.rubble(at + 0.42, 0.7, 0.5, 14, 900)
      this.thud(at + 0.42, 0.4)
      this.bell(note, at + 0.42, 0.55)
      return
    }

    if (type === 'r') {
      this.thud(at, 1, 170, 34, 0.42)
      this.hiss({ at, peak: 0.8, decay: 0.11, from: 900, to: 220, q: 0.7 })
      this.marble(330, at, 0.9, 1.5)
      this.tone({ from: 1500, to: 240, at: at + 0.16, peak: 0.13, decay: 1.7, attack: 0.18, glide: 1.8, wet: 1 })
      this.rubble(at, 0.6, 0.35, 12)
    } else if (type === 'n') {
      this.thud(at, 1, 190, 30, 0.5)
      this.hiss({ at, peak: 0.75, decay: 0.2, from: 1600, to: 180, type: 'lowpass', q: 0.4 })
      this.rubble(at, 1, 0.75, 34)
    } else if (type === 'q') {
      this.thud(at, 1, 230, 26, 0.85)
      this.hiss({ at, peak: 0.85, decay: 0.5, from: 5200, to: 160, type: 'lowpass', q: 0.4, wet: 0.6 })
      this.rubble(at + 0.02, 1, 1.15, 46, 600, 6800)
      ;[0, 7, 12].forEach((n) => this.bell(note * semitones(n), at, 0.5, 2.6))
      return
    } else if (type === 'k') {
      this.thud(at, 1, 120, 24, 0.7)
      this.rubble(at, 0.8, 0.6, 24, 400, 2800)
      this.bell(ROOT / 2, at, 0.9, 3)
    } else {
      this.thud(at, 0.6, 210, 60, 0.14)
      this.marble(1080, at, 0.8)
      this.rubble(at, 0.7, 0.4, 18, 1100)
      this.tone({ from: 880, to: 1760, at: at + 0.12, peak: 0.07, decay: 0.11, type: 'triangle', wet: 0.6 })
    }
    this.bell(note, at + 0.02, 0.65)
  }

  resetCombo() {
    this.combo = 0
  }

  check() {
    if (!this.ready) return
    const at = this.ctx.currentTime + 0.05
    for (const n of [0, 1, 7]) {
      this.tone({ from: ROOT * semitones(n), at, peak: 0.11, decay: 0.7, attack: 0.02, type: 'sawtooth', wet: 0.6 })
    }
    this.thud(at, 0.55, 90, 44, 0.3)
    this.thud(at + 0.19, 0.4, 80, 40, 0.3)
  }

  repel() {
    if (!this.ready) return
    const at = this.ctx.currentTime
    for (const f of [196, 207.6, 293.7]) this.tone({ from: f, to: f * 0.7, at, peak: 0.24, decay: 0.5, type: 'sawtooth', wet: 0.5 })
    this.marble(420, at, 1.8)
    this.thud(at, 1)
  }

  denied() {
    if (!this.ready) return
    const at = this.ctx.currentTime
    this.tone({ from: 220, to: 165, at, peak: 0.26, decay: 0.14, type: 'triangle' })
  }

  crack(footholds: number) {
    if (!this.ready) return
    const at = this.ctx.currentTime
    const power = 2.5 - footholds * 0.4
    for (let i = 0; i < 9; i++) {
      const t = at + i * 0.055 * Math.random() + i * 0.02
      this.hiss({ at: t, peak: 0.6 * power * Math.random() + 0.15, decay: 0.03, from: 1200 + Math.random() * 2600, q: 1.2 })
    }
    this.hiss({ at: at + 0.05, peak: 0.75 * power, decay: 1.7, attack: 0.09, from: 170, to: 60, type: 'lowpass', q: 0.8 })
    this.rubble(at + 0.1, 0.7 * power, 1.7, 30, 260, 2200)
  }

  kingFall() {
    if (!this.ready) return
    const at = this.ctx.currentTime
    this.thud(at, 1, 160, 22, 1.2)
    this.hiss({ at, peak: 0.8, decay: 0.7, from: 4200, to: 120, type: 'lowpass', q: 0.4, wet: 0.7 })
    this.rubble(at, 1, 1.6, 54, 420, 6000)
    this.bell(ROOT, at, 0.8, 3.6)
  }

  victory() {
    if (!this.ready) return
    const at = this.ctx.currentTime + 0.1
    ;[0, 7, 12, 16, 19, 24].forEach((n, i) => {
      for (const detune of [-5, 6]) {
        const osc = this.tone({ from: ROOT * semitones(n), at: at + i * 0.07, peak: 0.045, decay: 3.2, attack: 0.5, type: 'sawtooth', wet: 0.9 })
        osc.detune.value = detune
      }
      this.bell(ROOT * 2 * semitones(n), at + i * 0.13, 0.42, 2.2)
    })
  }

  boot(gain: number) {
    if (!this.ready) return
    const at = this.ctx.currentTime
    this.thud(at, 0.16 * gain, 104, 58, 0.07)
    for (let i = 0; i < 3; i++) {
      this.hiss({ at: at + i * 0.022, peak: (0.1 + Math.random() * 0.07) * gain, decay: 0.045, attack: 0.006, from: 650 + Math.random() * 900, q: 0.9, wet: 0.15 })
    }
  }

  grip() {
    if (!this.ready) return
    const at = this.ctx.currentTime
    this.tone({ from: 250 + Math.random() * 60, to: 170, at, peak: 0.07, decay: 0.05, wet: 0.1 })
    this.hiss({ at, peak: 0.12, decay: 0.09, attack: 0.02, from: 1500, to: 2600, q: 0.8, wet: 0.15 })
  }

  rumble(seconds: number) {
    if (!this.ready) return
    const at = this.ctx.currentTime
    this.hiss({ at, peak: 0.55, decay: seconds * 0.6, attack: seconds * 0.45, from: 190, to: 75, type: 'lowpass', q: 0.5, wet: 0.4 })
    this.rubble(at + 0.1, 0.35, seconds, 26, 240, 1500)
  }

  // Exhalación larga que se apaga mientras el rival se deshace.
  vanish(seconds: number) {
    if (!this.ready) return
    const at = this.ctx.currentTime
    this.hiss({ at, peak: 0.2, decay: seconds * 0.75, attack: seconds * 0.3, from: 1300, to: 210, q: 0.9, wet: 0.9 })
    this.hiss({ at: at + 0.15, peak: 0.07, decay: seconds * 0.7, attack: seconds * 0.4, from: 3400, to: 900, q: 2.2, wet: 1 })
    this.tone({ from: 98, to: 49, at, peak: 0.2, decay: seconds * 0.8, attack: seconds * 0.25, wet: 0.6 })
  }

  // Una quinta grave que crece junto con un silbido al revés.
  summon(seconds: number) {
    if (!this.ready) return
    const at = this.ctx.currentTime
    this.tone({ from: 41, to: 73, at, peak: 0.36, decay: 0.5, attack: seconds, glide: seconds, wet: 0.5 })
    this.tone({ from: 61.5, to: 110, at, peak: 0.16, decay: 0.5, attack: seconds, glide: seconds, type: 'triangle', wet: 0.7 })
    this.hiss({ at, peak: 0.14, decay: 0.25, attack: seconds, from: 500, to: 5200, q: 2.2, wet: 0.9 })
    this.tone({ from: 1760, at: at + seconds * 0.7, peak: 0.05, decay: 1.2, attack: 0.3, wet: 1 })
  }

  dash() {
    if (!this.ready) return
    const at = this.ctx.currentTime + 0.22
    this.hiss({ at, peak: 0.5, decay: 0.28, attack: 0.34, from: 240, to: 3400, q: 0.9, wet: 0.5 })
    this.tone({ from: 52, to: 128, at, peak: 0.4, decay: 0.2, attack: 0.36, glide: 0.5, wet: 0.3 })
    this.rubble(at + 0.2, 0.5, 0.6, 26, 700, 4200)
  }

  slash() {
    if (!this.ready) return
    const at = this.ctx.currentTime + 0.18
    this.hiss({ at, peak: 1.1, decay: 0.34, attack: 0.16, from: 900, to: 6800, q: 1.1, wet: 0.8 })
    for (const f of [1864, 2793, 4187, 5588]) this.tone({ from: f, to: f * 0.985, at: at + 0.26, peak: 0.12, decay: 1.5, wet: 1 })
  }

  doom() {
    if (!this.ready) return
    const at = this.ctx.currentTime
    this.thud(at, 0.95, 120, 24, 1.5)
    this.hiss({ at, peak: 0.6, decay: 1.3, from: 2600, to: 90, type: 'lowpass', q: 0.4, wet: 0.8 })
    this.bell(ROOT / 2, at + 0.02, 0.6, 4)
    this.tone({ from: 98, to: 49, at, peak: 0.2, decay: 2, attack: 0.1, wet: 0.7 })
  }

  clash() {
    if (!this.ready) return
    const at = this.ctx.currentTime
    this.thud(at, 0.9, 160, 36, 0.5)
    this.hiss({ at, peak: 0.9, decay: 0.09, from: 5400, to: 2600, q: 0.6, wet: 0.6 })
    for (const f of [932, 1397, 2217, 3136, 4699]) this.tone({ from: f, to: f * 0.988, at, peak: 0.11, decay: 1.9, wet: 1 })
  }

  // Dos filos que se raspan cada vez más fuerte sobre un grave que sube.
  strain(seconds: number) {
    if (!this.ready) return
    const at = this.ctx.currentTime, scrapes = Math.floor(seconds * 24)
    for (let i = 0; i < scrapes; i++) {
      const t = i / scrapes
      this.hiss({ at: at + (t + Math.random() / scrapes) * seconds, peak: 0.12 + 0.3 * t, decay: 0.05, from: 2100 + Math.random() * 2600, q: 8, wet: 0.5 })
    }
    this.tone({ from: 55, to: 116, at, peak: 0.26, decay: 0.12, attack: seconds, glide: seconds, type: 'triangle', wet: 0.5 })
    this.hiss({ at, peak: 0.16, decay: 0.12, attack: seconds, from: 420, to: 3800, q: 1.6, wet: 0.7 })
  }

  burst() {
    if (!this.ready) return
    const at = this.ctx.currentTime
    this.thud(at, 1, 150, 22, 1.5)
    this.hiss({ at, peak: 0.85, decay: 1.2, from: 5200, to: 110, type: 'lowpass', q: 0.4, wet: 0.8 })
    this.rubble(at + 0.03, 0.9, 1.3, 44, 480, 5600)
    for (const f of [1397, 2217, 3729]) this.tone({ from: f, to: f * 0.6, at, peak: 0.07, decay: 1.4, wet: 1 })
  }

  // Dos campanas que se responden, una por bando, y un acorde abierto que no se resuelve hacia ninguno.
  truce() {
    if (!this.ready) return
    const at = this.ctx.currentTime + 0.05
    this.bell(ROOT, at, 0.5, 3)
    this.bell(ROOT * semitones(19), at + 0.45, 0.42, 2.8)
    ;[0, 7, 14, 19].forEach((n) => this.tone({ from: ROOT * semitones(n), at: at + 0.8, peak: 0.075, decay: 3.2, attack: 0.7, type: 'triangle', wet: 0.9 }))
    this.bell(ROOT * 2, at + 1, 0.3, 3.4)
    this.bell(ROOT * semitones(26), at + 1, 0.24, 3)
  }

  clink(force: number) {
    if (!this.ready) return
    const at = this.ctx.currentTime
    for (const f of [1318, 2217, 3520, 4699]) this.tone({ from: f * (0.98 + Math.random() * 0.04), at, peak: 0.09 * force, decay: 0.5, wet: 0.6 })
    this.hiss({ at, peak: 0.12 * force, decay: 0.03, from: 5200, q: 0.8 })
  }

  // Caída: viento que ruge, un tono que se hunde sin fin y el golpe lejano al final.
  fall(seconds: number) {
    if (!this.ready) return
    const at = this.ctx.currentTime
    this.hiss({ at, peak: 0.7, decay: 0.5, attack: seconds, from: 300, to: 2300, q: 0.5, wet: 0.25 })
    this.hiss({ at, peak: 0.3, decay: 0.4, attack: seconds, from: 900, to: 5200, q: 2.4, wet: 0.2 })
    for (let i = 0; i < 4; i++) {
      this.tone({ from: 880 / (i + 1), to: 70 / (i + 1), at: at + i * 0.08, peak: 0.1, attack: 0.4, decay: seconds, glide: seconds, type: 'triangle', wet: 0.7 })
    }
    this.thud(at + seconds + 0.5, 0.9, 70, 24, 1.1)
    this.rubble(at + seconds + 0.55, 0.35, 0.9, 12, 200, 900)
  }

  rope() {
    if (!this.ready) return
    const at = this.ctx.currentTime
    this.tone({ from: 260, to: 92, at, peak: 0.45, decay: 0.7, glide: 0.09, type: 'triangle', wet: 0.5 })
    this.hiss({ at, peak: 0.5, decay: 0.08, from: 2400, q: 1 })
    this.thud(at, 0.7, 110, 45, 0.3)
    for (let i = 0; i < 5; i++) this.hiss({ at: at + 0.25 + i * 0.28, peak: 0.1, decay: 0.16, attack: 0.05, from: 700 + i * 60, q: 9 })
  }

  power() {
    if (!this.ready) return
    const at = this.ctx.currentTime
    ;[0, 5, 12, 17].forEach((n, i) => this.bell(ROOT * 4 * semitones(n), at + i * 0.06, 0.24, 1.2))
    this.hiss({ at, peak: 0.08, decay: 0.7, attack: 0.15, from: 900, to: 6500, q: 1.5, wet: 0.9 })
  }

  click() {
    if (!this.ready) return
    this.marble(1050, this.ctx.currentTime, 1.3)
  }

  thunder() {
    if (!this.ready) return
    const at = this.ctx.currentTime + 0.25
    this.hiss({ at, peak: 1.8, decay: 2.8, attack: 0.05, from: 420, to: 45, type: 'lowpass', q: 0.3, wet: 0.9 })
    this.hiss({ at: at + 0.4, peak: 1.1, decay: 2.4, attack: 0.3, from: 160, to: 40, type: 'lowpass', q: 0.3, wet: 0.9 })
  }

  // Viento de altura: ruido rosa filtrado, con ráfagas lentas al azar y un silbido muy tenue encima.
  private startAmbience() {
    const ctx = this.live!
    const buffer = this.softNoise(9)
    const layer = (rate: number, type: BiquadFilterType, frequency: number, q: number) => {
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = true
      source.playbackRate.value = rate
      const filter = ctx.createBiquadFilter()
      filter.type = type
      filter.frequency.value = frequency
      filter.Q.value = q
      const gain = ctx.createGain()
      gain.gain.value = 0
      source.connect(filter).connect(gain).connect(this.air)
      source.start(0, rate * 3)
      return { filter, gain }
    }
    const low = layer(0.8, 'lowpass', 380, 0.2), high = layer(1.07, 'bandpass', 820, 2.4)
    this.breeze = { body: low.gain, tone: low.filter, whistle: high.gain, pitch: high.filter }
  }

  private softNoise(seconds: number) {
    const { sampleRate } = this.ctx
    const length = Math.floor(sampleRate * seconds), seam = Math.floor(sampleRate * 0.4)
    const buffer = this.ctx.createBuffer(2, length, sampleRate)
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel)
      const raw = new Float32Array(length + seam)
      let a = 0, b = 0, c = 0
      for (let i = 0; i < raw.length; i++) {
        const white = Math.random() * 2 - 1
        a = 0.99765 * a + white * 0.099046
        b = 0.963 * b + white * 0.2965164
        c = 0.57 * c + white * 1.0526913
        raw[i] = (a + b + c + white * 0.1848) * 0.11
      }
      for (let i = 0; i < length; i++) {
        const t = i < seam ? i / seam : 1
        data[i] = t < 1 ? raw[i] * Math.sqrt(t) + raw[length + i] * Math.sqrt(1 - t) : raw[i]
      }
    }
    return buffer
  }

  private gust(altitude: number) {
    const { body, tone, whistle, pitch } = this.breeze!
    const now = this.live!.currentTime, force = Math.random()
    const base = 0.52 + altitude * 0.18
    body.gain.setTargetAtTime(base * (0.55 + force * 0.6), now, 1.8)
    tone.frequency.setTargetAtTime(340 + force * 340 + altitude * 120, now, 2.2)
    whistle.gain.setTargetAtTime(base * 0.2 * force, now, 2.4)
    pitch.frequency.setTargetAtTime(620 + Math.random() * 480, now, 3)
    this.gustClock = 3 + Math.random() * 4
  }

  update(dt: number, heartbeat: number, altitude: number) {
    if (!this.live) return
    this.gustClock -= dt
    if (this.gustClock < 0) this.gust(altitude)

    if (!heartbeat) return
    this.heartTimer -= dt
    if (this.heartTimer < 0 && this.ready) {
      const now = this.live.currentTime
      this.heartTimer = 0.86
      this.thud(now, 0.5, 68, 38, 0.16)
      this.thud(now + 0.2, 0.34, 60, 36, 0.16)
    }
  }
}
