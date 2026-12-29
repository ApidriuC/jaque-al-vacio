const WHEEL_LINE = 33

export function listenZoom(canvas: HTMLElement, zoom: (factor: number) => void) {
  const fingers = new Map<number, { x: number; y: number }>()
  let spread = 0
  const measure = () => {
    const [a, b] = [...fingers.values()]
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
  }

  canvas.addEventListener('wheel', (event) => {
    event.preventDefault()
    // El pellizco del panel táctil llega como una rueda con Ctrl y avances muy pequeños.
    const speed = event.ctrlKey ? 0.01 : 0.0011
    zoom(Math.exp(event.deltaY * (event.deltaMode ? WHEEL_LINE : 1) * speed))
  }, { passive: false })

  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse') return
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (fingers.size === 2) spread = measure()
  })
  addEventListener('pointermove', (event) => {
    if (!fingers.has(event.pointerId)) return
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (fingers.size !== 2) return
    const now = measure()
    zoom(spread / now)
    spread = now
  })
  for (const end of ['pointerup', 'pointercancel'] as const) addEventListener(end, (event) => fingers.delete(event.pointerId))

  addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.target instanceof HTMLInputElement) return
    if (event.key === '+' || event.key === '=') zoom(1 / 1.12)
    else if (event.key === '-') zoom(1.12)
  })
}
