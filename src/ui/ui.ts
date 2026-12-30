import { POWERS, type Campaign, type PowerId } from '../game/campaign'
import { ALTITUDES, type Level } from '../game/levels'
import type { Outcome, Promotion } from '../game/match'
import type { SettingsStore } from '../game/settings'
import type { Side } from '../scene/materials'
import type { PieceType } from '../scene/pieceGeometry'
import type { RoomState, Score } from '../net/protocol'
import { clockFace, meters, spanishMove, stopwatch } from './format'
import { icon } from './icons'
import { Menu } from './menu'
import { SUPPORT_LINK } from './support'

export interface DuelStatus {
  me: Side | null
  turn: Side
  number: number
  check: boolean
  lost: Record<Side, PieceType[]>
  lead: number
  ply: number
  plies: number
  san: string | undefined
}

const SIDE_NAME: Record<Side, string> = { w: 'blancas', b: 'negras' }
const SURE_MS = 3000
const LOW_MS = 20_000
const PROMOTIONS: [Promotion, string][] = [['q', 'Dama'], ['r', 'Torre'], ['b', 'Alfil'], ['n', 'Caballo']]

export class Ui {
  onPower: (power: PowerId) => void = () => {}
  onView: () => boolean = () => false
  onLook: (ply: number) => void = () => {}
  onDraw: () => void = () => {}
  onDecline: () => void = () => {}
  onResign: () => void = () => {}
  readonly menu: Menu
  private root = document.querySelector<HTMLElement>('#ui')!
  private veilElement = document.querySelector<HTMLElement>('.veil')!
  private flashElement = document.querySelector<HTMLElement>('.flash')!
  private hud: HTMLElement
  private panel: HTMLElement
  private toastElement: HTMLElement
  private toastTimer = 0
  private ply = 0
  private plies = 0

  constructor(settings: SettingsStore, campaign: Campaign) {
    this.root.innerHTML = `
      <section class="hud" hidden>
        <header class="mission">
          <h1 class="mission-name"></h1>
          <p class="mission-goal"></p>
          <ol class="steps" aria-label="Jugadas"></ol>
          <div class="footholds" role="img"></div>
          <p class="stopwatch" role="timer" aria-label="Tiempo en este nivel">${icon('clock')}<span></span></p>
          <div class="players">
            ${(['b', 'w'] as const).map((side) => `
              <div class="player" data-side="${side}">
                <strong>${icon('p')}<span></span></strong><b class="lead"></b><time hidden></time>
                <div class="taken" role="img"></div>
              </div>`).join('')}
          </div>
          <p class="score"></p>
        </header>
        <div class="duel-tools">
          <div class="offer" role="status" hidden>
            <p>Tu rival te ofrece tablas.</p>
            <button type="button" data-accept>Aceptar</button>
            <button type="button" data-decline>Rechazar</button>
          </div>
          <nav class="history" aria-label="Jugadas anteriores">
            <button type="button" data-look="first" aria-label="Ir al comienzo">${icon('first')}</button>
            <button type="button" data-look="prev" aria-label="Jugada anterior" title="Jugada anterior (←)">${icon('prev')}</button>
            <output></output>
            <button type="button" data-look="next" aria-label="Jugada siguiente" title="Jugada siguiente (→)">${icon('next')}</button>
            <button type="button" data-look="last" aria-label="Volver a la partida">${icon('last')}</button>
          </nav>
          <div class="deal">
            <button type="button" data-draw>${icon('half')}<span>Tablas</span></button>
            <button type="button" data-resign>${icon('flag')}<span>Rendirse</span></button>
          </div>
        </div>
        <div class="altimeter" aria-hidden="true">
          <span class="peak">${meters(ALTITUDES.at(-1)!)}</span>
          <div class="track"><div class="fill"></div><ol></ol><div class="needle"><span></span></div></div>
        </div>
        <div class="powers"></div>
      </section>
      <div class="tools">
        <button class="view" type="button" hidden></button>
        <button class="sound" type="button"></button>
        <button class="open-menu" type="button" aria-label="Menú" title="Menú (Esc)" hidden>${icon('menu')}</button>
      </div>
      <p class="link-note" role="status"></p>
      <p class="toast" role="status" aria-live="polite"></p>
      <section class="panel" hidden></section>
    `
    this.hud = this.find('.hud')
    this.panel = this.find('.panel')
    this.toastElement = this.find('.toast')
    this.find('.altimeter ol').innerHTML = ALTITUDES.map(() => '<li></li>').join('')

    this.menu = new Menu(this.root, settings, campaign)
    this.find('.open-menu').addEventListener('click', () => this.menu.open('main'))

    const sound = this.find<HTMLButtonElement>('.sound')
    this.refreshSound(settings.values.muted)
    const toggle = () => settings.set('muted', !settings.values.muted)
    sound.addEventListener('click', toggle)

    const view = this.find<HTMLButtonElement>('.view')
    const paint = (overhead: boolean) => {
      view.innerHTML = icon(overhead ? 'front' : 'above')
      view.setAttribute('aria-label', overhead ? 'Vista de frente' : 'Vista desde arriba')
      view.title = overhead ? 'Vista de frente (V)' : 'Vista desde arriba (V)'
    }
    const flip = () => paint(this.onView())
    view.addEventListener('click', flip)
    paint(false)
    this.root.querySelectorAll<HTMLButtonElement>('[data-look]').forEach((button) =>
      button.addEventListener('click', () => this.look(button.dataset.look!)))
    this.find('[data-accept]').addEventListener('click', () => this.onDraw())
    this.find('[data-decline]').addEventListener('click', () => this.onDecline())
    this.twice('[data-draw]', () => this.onDraw())
    this.twice('[data-resign]', () => this.onResign())
    addEventListener('keydown', (e) => {
      if (this.menu.isOpen) return
      const key = e.key.toLowerCase()
      if (key === 'm') toggle()
      if (key === 'v' && !view.hidden) flip()
      const step = { arrowleft: 'prev', arrowright: 'next', home: 'first', end: 'last' }[key]
      if (step && this.panel.hidden && !this.hud.hidden && this.hud.classList.contains('duel')) this.look(step)
    })
  }

  private look(step: string) {
    const target = { first: 0, prev: this.ply - 1, next: this.ply + 1, last: this.plies }[step]!
    if (target >= 0 && target <= this.plies && target !== this.ply) this.onLook(target)
  }

  // El primer toque pregunta y el segundo confirma; si no llega, el botón vuelve solo a como estaba.
  private twice(selector: string, act: () => void) {
    const button = this.find(selector), label = button.querySelector('span')!
    let timer = 0, text = ''
    const calm = () => {
      clearTimeout(timer)
      timer = 0
      label.textContent = text
      button.classList.remove('sure')
    }
    button.addEventListener('click', () => {
      if (timer) {
        calm()
        act()
        return
      }
      text = label.textContent!
      label.textContent = '¿Seguro?'
      button.classList.add('sure')
      timer = window.setTimeout(calm, SURE_MS)
    })
  }

  refreshSound(muted: boolean) {
    const sound = this.find<HTMLButtonElement>('.sound')
    sound.innerHTML = icon(muted ? 'mute' : 'sound')
    sound.setAttribute('aria-label', muted ? 'Activar sonido' : 'Silenciar')
    sound.title = muted ? 'Activar sonido (M)' : 'Silenciar (M)'
  }

  private find<T extends HTMLElement>(selector: string) {
    return this.root.querySelector<T>(selector)!
  }

  veil(visible: boolean, seconds: number) {
    this.veilElement.style.transitionDuration = `${seconds}s`
    this.veilElement.classList.toggle('open', !visible)
  }

  flash() {
    this.flashElement.animate([{ opacity: 0 }, { opacity: 0.85, offset: 0.25 }, { opacity: 0 }], { duration: 380, easing: 'ease-out' })
  }

  toast(text: string, seconds = 3.2) {
    clearTimeout(this.toastTimer)
    this.toastElement.textContent = text
    this.toastElement.classList.add('visible')
    this.toastTimer = window.setTimeout(() => this.toastElement.classList.remove('visible'), seconds * 1000)
  }

  setNote(text: string) {
    const note = this.find('.link-note')
    if (note.textContent !== text) note.textContent = text
  }

  hideToast() {
    this.toastElement.classList.remove('visible')
  }

  setTraveling(traveling: boolean) {
    this.hud.classList.toggle('traveling', traveling)
    if (traveling) this.hideToast()
  }

  private openHud(duel: boolean) {
    this.hud.hidden = false
    this.hud.classList.toggle('duel', duel)
    this.find('.view').hidden = this.find('.open-menu').hidden = false
    this.setTraveling(false)
  }

  showDuel({ me, turn, number, check, lost, lead, ply, plies, san }: DuelStatus) {
    this.openHud(true)
    this.ply = ply
    this.plies = plies
    const viewing = ply < plies
    this.find('.mission-name').textContent = !me ? `Juegan ${SIDE_NAME[turn]}` : turn === me ? 'Tu turno' : 'Juega tu rival'
    this.find('.mission-goal').textContent = viewing ? 'Estás viendo una jugada anterior.' : `Jugada ${number}${check ? ', en jaque' : ''}${me ? `. Llevas las ${SIDE_NAME[me]}.` : ''}`

    this.find('.players').classList.toggle('flipped', me === 'b')
    for (const side of ['w', 'b'] as const) {
      const card = this.find(`.player[data-side=${side}]`), won = lost[side === 'w' ? 'b' : 'w']
      const ahead = side === 'w' ? lead : -lead
      card.classList.toggle('playing', side === turn)
      card.querySelector('strong span')!.textContent = !me ? (side === 'w' ? 'Blancas' : 'Negras') : side === me ? 'Tú' : 'Tu rival'
      const points = card.querySelector<HTMLElement>('.lead')!
      points.textContent = ahead > 0 ? `+${ahead}` : ''
      points.title = 'Ventaja en puntos: la dama vale 9, la torre 5, el alfil y el caballo 3 y el peón 1'
      const taken = card.querySelector('.taken')!
      taken.setAttribute('aria-label', `Fichas capturadas: ${won.length}`)
      taken.innerHTML = won.map((type) => icon(type)).join('')
    }

    const history = this.find('.history')
    history.classList.toggle('viewing', viewing)
    history.querySelector('output')!.textContent = san ? `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'} ${spanishMove(san)}` : 'Comienzo'
    const enable = (step: string, on: boolean) => (history.querySelector<HTMLButtonElement>(`[data-look=${step}]`)!.disabled = !on)
    enable('first', ply > 0)
    enable('prev', ply > 0)
    enable('next', viewing)
    enable('last', viewing)
  }

  setClocks(clocks: { w: number; b: number; turn: Side | null } | null) {
    for (const side of ['w', 'b'] as const) {
      const face = this.find(`.player[data-side=${side}] time`)
      face.hidden = !clocks
      if (!clocks) continue
      const text = clockFace(clocks[side])
      if (face.textContent !== text) face.textContent = text
      face.classList.toggle('running', clocks.turn === side)
      face.classList.toggle('low', clocks[side] < LOW_MS)
    }
  }

  setDeal(offer: RoomState['offer'], enabled: boolean) {
    this.find('.offer').hidden = offer !== 'rival' || !enabled
    const draw = this.find<HTMLButtonElement>('[data-draw]')
    draw.hidden = offer === 'rival'
    draw.disabled = !enabled || offer === 'mine' || offer === 'spent'
    draw.title = offer === 'mine' ? 'Tu rival todavía no responde' : offer === 'spent' ? 'Podrás volver a ofrecerlas en un par de jugadas' : ''
    if (!draw.classList.contains('sure')) draw.querySelector('span')!.textContent = offer === 'mine' ? 'Ofrecidas' : 'Tablas'
    this.find<HTMLButtonElement>('[data-resign]').disabled = !enabled
  }

  setScore(score: Score | null) {
    const { won, lost, drawn } = score ?? { won: 0, lost: 0, drawn: 0 }
    const many = (count: number, one: string) => `<b>${count}</b> ${count === 1 ? one : `${one}s`}`
    const text = won + lost + drawn ? `${many(won, 'ganada')}, ${many(lost, 'perdida')}${drawn ? ` y <b>${drawn}</b> en tablas` : ''}` : ''
    this.find('.score').innerHTML = text
    const tally = this.panel.querySelector('.tally')
    if (tally) tally.innerHTML = text && `En esta sala: ${text}.`
  }

  showHud(campaign: Campaign) {
    const { level } = campaign
    this.openHud(false)
    this.find('.mission-name').textContent = level.name
    this.find('.mission-goal').textContent = `${level.goal}. Juegan blancas.`
    this.setProgress(0, level.steps.length)
    this.setTime(campaign.save.spent)
    this.setFootholds(campaign.footholds, campaign.rules.footholds)
    this.setPowers(campaign, false)
    this.setAltitude(level.altitude)
    this.find('.altimeter ol').querySelectorAll('li').forEach((li, i) => li.classList.toggle('done', i <= campaign.save.level))
  }

  setTime(seconds: number) {
    const face = this.find('.stopwatch span'), text = stopwatch(seconds)
    if (face.textContent !== text) face.textContent = text
  }

  setProgress(done: number, total: number) {
    this.find('.steps').innerHTML = Array.from({ length: total }, (_, i) => `<li class="${i < done ? 'done' : ''}"></li>`).join('')
  }

  setFootholds(left: number, limit: number) {
    const element = this.find('.footholds')
    element.setAttribute('aria-label', `Apoyos: ${left} de ${limit}`)
    element.classList.toggle('critical', left === 1 && limit > 1)
    element.innerHTML = Array.from({ length: limit }, (_, i) => `<span class="${i < left ? '' : 'lost'}">${icon('rock')}</span>`).join('')
  }

  setAltitude(value: number) {
    const top = ALTITUDES.at(-1)!, bottom = ALTITUDES[0]
    const ratio = Math.min(1.03, Math.max(-0.04, (value - bottom) / (top - bottom)))
    this.find('.altimeter').style.setProperty('--level', ratio.toFixed(4))
    this.find('.needle span').textContent = meters(value)
  }

  setPowers(campaign: Campaign, hawkActive: boolean) {
    const container = this.find('.powers')
    container.innerHTML = ''
    for (const id of Object.keys(POWERS) as PowerId[]) {
      if (campaign.carried[id] === 0) continue
      const charges = campaign.charges[id]
      const element = document.createElement(id === 'rope' ? 'div' : 'button')
      element.className = `power${charges === 0 ? ' spent' : ''}${id === 'hawk' && hawkActive ? ' active' : ''}`
      element.title = POWERS[id].description
      element.innerHTML = `${icon(id)}<span>${POWERS[id].name}</span><b>${charges}</b>`
      if (element instanceof HTMLButtonElement) {
        element.type = 'button'
        element.disabled = charges === 0
        element.addEventListener('click', () => this.onPower(id))
      }
      container.append(element)
    }
  }

  hidePanels() {
    this.panel.hidden = true
    this.panel.innerHTML = ''
    this.panel.className = 'panel'
    this.hud.classList.remove('quiet')
  }

  private openPanel(kind: string, html: string) {
    this.hideToast()
    this.panel.className = `panel ${kind}`
    this.panel.innerHTML = html
    this.panel.hidden = false
    this.find('.view').hidden = true
    this.hud.classList.add('quiet')
    this.panel.querySelector('button')?.focus({ preventScroll: true })
  }

  private onClick(selector: string, handler: () => void) {
    this.panel.querySelector(selector)?.addEventListener('click', handler, { once: true })
  }

  showTitle(campaign: Campaign, handlers: Record<'onStart' | 'onNew' | 'onLoad' | 'onDuel' | 'onOptions', () => void>) {
    this.hud.hidden = true
    this.find('.open-menu').hidden = true
    this.openPanel('title', `
      <h1>Jaque<br />al Vacío</h1>
      <p>Resuelve jugadas históricas para subir la montaña. Cada error rompe un pedazo de la roca que te sostiene.</p>
      <div class="actions">
        <button class="primary" type="button">${campaign.hasProgress ? `Continuar a ${meters(campaign.level.altitude)}` : 'Empezar la subida'}</button>
      </div>
      <nav class="entries">
        ${campaign.hasProgress ? '<button type="button" data-new>Nueva partida</button>' : ''}
        ${campaign.hasSlots ? '<button type="button" data-load>Cargar partida</button>' : ''}
        <button type="button" data-duel>Dos jugadores</button>
        <button type="button" data-options>Opciones</button>
        ${SUPPORT_LINK}
      </nav>
    `)
    this.onClick('.primary', handlers.onStart)
    for (const [selector, handler] of [['[data-duel]', handlers.onDuel], ['[data-new]', handlers.onNew], ['[data-load]', handlers.onLoad], ['[data-options]', handlers.onOptions]] as const)
      this.panel.querySelector(selector)?.addEventListener('click', handler)
  }

  showVictory(level: Level, spent: number, total: number, onContinue: () => void) {
    this.openPanel('victory', `
      <h2>${level.name}</h2>
      <p>${level.lesson}</p>
      <p class="spent">${icon('clock')}<span>Lo resolviste en <b>${stopwatch(spent)}</b>${total > spent + 1 ? `. Llevas <b>${stopwatch(total)}</b> en toda la subida` : ''}.</span></p>
      <div class="actions"><button class="primary" type="button">${level.boss ? 'Subir a la cima' : 'Seguir subiendo'}</button></div>
    `)
    this.onClick('.primary', onContinue)
  }

  showFall(altitude: number, falls: number, onRetry: () => void) {
    this.hud.hidden = true
    this.openPanel('fall', `
      <h2>Caíste ${meters(altitude)}</h2>
      <p>${falls === 1 ? 'Es tu primera caída.' : `Ya son ${falls} caídas.`} La montaña sigue ahí, y el rey también.</p>
      <div class="actions"><button class="primary" type="button">Volver a intentarlo</button></div>
    `)
    this.onClick('.primary', onRetry)
  }

  showReward(campaign: Campaign, onPick: (power: PowerId) => void) {
    const options = (Object.keys(POWERS) as PowerId[]).map((id) => {
      const owned = campaign.save.powers[id]
      return `<li><button type="button" data-power="${id}">
        ${icon(id)}<strong>${POWERS[id].name}</strong><span>${POWERS[id].description}</span>
        ${owned ? `<em>Ya tienes ${owned}. Suma otra.</em>` : ''}
      </button></li>`
    })
    this.openPanel('reward', `<h2>Un morral abandonado</h2><p>Solo te cabe una cosa más.</p><ul>${options.join('')}</ul>`)
    this.panel.querySelectorAll<HTMLButtonElement>('[data-power]').forEach((button) =>
      button.addEventListener('click', () => {
        this.panel.querySelectorAll('button').forEach((b) => (b.disabled = true))
        onPick(button.dataset.power as PowerId)
      }))
  }

  askPromotion(onPick: (piece: Promotion | null) => void) {
    this.openPanel('promotion', `
      <h2>El peón llegó al final</h2>
      <ul>${PROMOTIONS.map(([id, name]) => `<li><button type="button" data-piece="${id}">${icon(id)}<strong>${name}</strong></button></li>`).join('')}</ul>
      <div class="actions"><button class="link" type="button">Mejor otra jugada</button></div>
    `)
    this.panel.querySelectorAll<HTMLButtonElement>('[data-piece]').forEach((button) =>
      button.addEventListener('click', () => onPick(button.dataset.piece as Promotion), { once: true }))
    this.onClick('.link', () => onPick(null))
  }

  showDuelEnd({ winner, reason }: Outcome, me: Side | null, onAgain: () => void, onExit: () => void) {
    const title = !winner ? 'Tablas' : !me ? `Ganan las ${SIDE_NAME[winner]}` : winner === me ? 'Ganaste' : 'Perdiste'
    this.openPanel('victory', `
      <h2>${title}</h2>
      <p>${reason}<span class="rematch"></span></p>
      <p class="tally"></p>
      <div class="actions">
        <button class="primary" type="button">Jugar otra</button>
        <button class="link" type="button">Volver al inicio</button>
      </div>
    `)
    this.panel.querySelector('.primary')!.addEventListener('click', onAgain)
    this.onClick('.link', onExit)
  }

  // Sin texto para el botón, ya no hay con quién jugar la revancha.
  setRematch(label: string | null, note: string, enabled = true) {
    const button = this.panel.querySelector<HTMLButtonElement>('.primary'), text = this.panel.querySelector('.rematch')
    if (!button || !text) return
    button.hidden = !label
    button.disabled = !enabled
    button.textContent = label
    text.textContent = note && ` ${note}`
  }

  showSummit(falls: number, seconds: number, solved: { name: string; seconds: number }[], onAgain: () => void) {
    this.hud.hidden = true
    this.openPanel('summit', `
      <h2>Llegaste a la cima</h2>
      <p>Diez mates clásicos, <b>${stopwatch(seconds)}</b> pensando y ${falls === 0 ? 'ninguna caída' : falls === 1 ? 'una caída' : `${falls} caídas`}.</p>
      <ol class="times">${solved.map(({ name, seconds }) => `<li><span>${name}</span><b>${stopwatch(seconds)}</b></li>`).join('')}</ol>
      <div class="actions"><button class="primary" type="button">Volver al inicio</button></div>
    `)
    this.onClick('.primary', onAgain)
  }
}
