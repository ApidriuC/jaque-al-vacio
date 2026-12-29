import '@fontsource/barlow-condensed/latin-500.css'
import '@fontsource/barlow-condensed/latin-600.css'
import './ui/style.css'
import './ui/menu.css'
import './ui/cursors.css'
import { AudioEngine } from './audio/engine'
import { Campaign } from './game/campaign'
import { Director } from './game/director'
import { SettingsStore } from './game/settings'
import { carveEverything } from './scene/carving'
import { PIECE_TYPES } from './scene/pieceGeometry'
import { Stage } from './scene/stage'
import { LoadingScreen } from './ui/loading'
import { Ui } from './ui/ui'

const loading = new LoadingScreen()

async function start() {
  await Promise.all([
    carveEverything((share) => void loading.reach(share * 0.5)),
    document.fonts.load('600 84px "Barlow Condensed"'),
    document.fonts.load('800 80px "Alegreya Variable"'),
  ])

  await loading.reach(0.52, 'Afinando el viento')
  const audio = new AudioEngine()
  audio.prepare()

  await loading.reach(0.58, 'Levantando la cordillera')
  const settings = new SettingsStore()
  const campaign = new Campaign(settings.values.difficulty)
  const stage = new Stage(document.querySelector('canvas')!, audio)
  const ui = new Ui(settings, campaign)
  const director = new Director(stage, ui, audio, campaign, settings)
  ui.onPower = (power) => director.usePower(power)
  ui.onView = () => director.toggleView()

  settings.onChange = (values) => {
    audio.setLevels(values)
    stage.setGraphics(values.graphics)
    stage.rig.steadiness = values.shake ? 1 : 0
    ui.refreshSound(values.muted)
  }
  settings.onChange(settings.values)

  await loading.reach(0.66, 'Puliendo las piezas')
  for (const [i, type] of PIECE_TYPES.entries()) {
    stage.pieces.prepareShape(type)
    await loading.reach(0.66 + ((i + 1) / PIECE_TYPES.length) * 0.18)
  }

  await loading.reach(0.86, 'Encendiendo el cielo')
  await director.warmUp()
  director.showTitle()
  void loading.finish()
  director.online.arrive()
  // Quien vuelve a su partida al recargar no pasa por ningún botón que encienda el sonido.
  addEventListener('pointerdown', () => audio.unlock(), { once: true })

  addEventListener('contextmenu', (event) => {
    if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
  })

  let last = performance.now()
  const frame = (now: number) => {
    requestAnimationFrame(frame)
    const elapsed = (now - last) / 1000
    if (settings.values.graphics === 'saver' && elapsed < 0.03) return
    last = now
    const dt = Math.min(elapsed, 0.05)
    director.update(dt)
    stage.update(dt)
    stage.render()
  }
  requestAnimationFrame(frame)

  if (import.meta.env.DEV) {
    const advance = async (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        director.update(1 / 60)
        stage.update(1 / 60)
        for (let i = 0; i < 12; i++) await null
      }
      stage.render()
    }
    Object.assign(window, { stage, director, campaign, audio, ui, settings, advance })
  }
}

start().catch((error) => {
  console.error(error)
  loading.fail('Tu navegador no pudo iniciar el 3D. Actívale la aceleración gráfica o prueba con otro.')
})
