const nextPaint = () =>
  new Promise<void>((done) => {
    requestAnimationFrame(() => setTimeout(done))
    setTimeout(done, 60)
  })

export class LoadingScreen {
  private root = document.querySelector<HTMLElement>('.loading')!
  private trail = this.root.querySelector<SVGPathElement>('.trail')!
  private pawn = this.root.querySelector<SVGGElement>('.pawn')!
  private label = this.root.querySelector<HTMLElement>('.label')!
  private percent = this.root.querySelector<HTMLElement>('.percent')!
  private length = this.trail.getTotalLength()
  private goal = 0
  private shown = 0
  private moving = false

  async reach(goal: number, label?: string) {
    if (label) this.label.textContent = label
    this.goal = Math.max(this.goal, goal)
    this.walk()
    await nextPaint()
  }

  async finish() {
    await this.reach(1)
    const limit = performance.now() + 500
    while (this.shown < 1 && performance.now() < limit) await nextPaint()
    this.root.classList.add('done')
    setTimeout(() => this.root.remove(), 1000)
  }

  fail(message: string) {
    this.root.classList.add('failed')
    this.label.textContent = message
  }

  private walk() {
    if (this.moving) return
    this.moving = true
    const step = () => {
      const left = this.goal - this.shown
      this.shown = left < 0.004 ? this.goal : this.shown + left * 0.24
      this.draw()
      this.moving = this.shown < this.goal
      if (this.moving) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }

  private draw() {
    const { x, y } = this.trail.getPointAtLength(this.length * this.shown)
    this.trail.style.strokeDashoffset = `${1 - this.shown}`
    this.pawn.setAttribute('transform', `translate(${x} ${y})`)
    const percent = Math.round(this.shown * 100)
    this.percent.textContent = `${percent} %`
    this.root.setAttribute('aria-valuenow', `${percent}`)
  }
}
