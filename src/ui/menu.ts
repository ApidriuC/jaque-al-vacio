import { SLOT_COUNT, type Campaign, type Slot } from '../game/campaign'
import { levelAt } from '../game/levels'
import type { RoomView } from '../game/online'
import { CODE_LENGTH, cleanCode, TIMES } from '../net/protocol'
import { hasRooms } from '../net/room'
import { DIFFICULTIES, GRAPHICS, SEATS, type Difficulty, type Settings, type SettingsStore } from '../game/settings'
import { meters, timeLabel, timeName } from './format'
import { icon } from './icons'
import { SUPPORT_LINK } from './support'

export type Screen = 'main' | 'new' | 'save' | 'load' | 'options' | 'duel' | 'local' | 'invite' | 'create' | 'room'

export interface MenuHost {
  place(): 'title' | 'climb' | 'duel' | 'online'
  resume(): void
  startNew(difficulty: Difficulty): void
  load(slot: number): void
  save(slot: number): boolean
  applyDifficulty(): void
  exit(): void
  savedDuel(): number
  startDuel(resume: boolean): void
  canUndo(): boolean
  undo(): void
  room(): RoomView
  savedRoom(): string | null
  createRoom(): void
  joinRoom(code: string): void
  leaveRoom(): void
  running(): boolean
  resign(): void
}

const dateFormat = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const CLOCKS = Object.fromEntries(['', ...TIMES].map((time) => [time, { name: time ? timeLabel(time) : 'Sin tiempo' }]))
const percent = (value: number) => `${Math.round(value * 100)} %`

export class Menu {
  host!: MenuHost
  onOpen: () => void = () => {}
  notice = ''
  private root = document.createElement('section')
  private trail: Screen[] = []
  private returnFocus: HTMLElement | null = null
  private shownRoom = ''

  constructor(parent: HTMLElement, private settings: SettingsStore, private campaign: Campaign) {
    this.root.className = 'menu'
    this.root.hidden = true
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-modal', 'true')
    parent.append(this.root)
    addEventListener('keydown', (e) => this.onKey(e))
  }

  get isOpen() {
    return !this.root.hidden
  }

  open(screen: Screen) {
    if (!this.isOpen) {
      this.returnFocus = document.activeElement as HTMLElement | null
      this.trail = []
      this.root.hidden = false
      this.onOpen()
    }
    this.trail.push(screen)
    this.show()
  }

  close() {
    if (!this.isOpen) return
    this.root.hidden = true
    this.trail = []
    this.returnFocus?.focus({ preventScroll: true })
    this.host.applyDifficulty()
    this.host.resume()
  }

  // Cierra sin devolver el control: lo que sigue es otra escena.
  dismiss() {
    this.root.hidden = true
    this.trail = []
  }

  back() {
    const left = this.trail.pop()
    if (left === 'room' || left === 'invite') this.host.leaveRoom()
    if (this.trail.length) this.show()
    else this.close()
  }

  private onKey(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      if (this.isOpen) this.back()
      else if (this.host.place() !== 'title') this.open('main')
      return
    }
    if (!this.isOpen || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
    const focused = document.activeElement
    if (focused instanceof HTMLInputElement && ['range', 'radio'].includes(focused.type)) return
    event.preventDefault()
    const stops = this.stops()
    const step = event.key === 'ArrowDown' ? 1 : -1
    stops[(stops.indexOf(focused as HTMLElement) + step + stops.length) % stops.length]?.focus()
  }

  private stops() {
    return [...this.root.querySelectorAll<HTMLElement>('button:enabled, input:enabled, a')].filter((stop) =>
      stop.offsetParent && (!(stop instanceof HTMLInputElement) || stop.type !== 'radio' || stop.checked))
  }

  private show() {
    const screen = this.trail[this.trail.length - 1]
    const pages = { main: () => this.mainPage(), new: () => this.newPage(), save: () => this.slotsPage(true), load: () => this.slotsPage(false), options: () => this.optionsPage(), duel: () => (hasRooms ? this.duelPage() : this.localPage()), local: () => this.localPage(), invite: () => this.invitePage(), create: () => this.createPage(), room: () => this.roomPage() }
    this.root.dataset.screen = screen
    pages[screen]()
    this.root.scrollTop = 0
    const first = this.root.querySelector<HTMLElement>('[data-first]') ?? this.stops().find((stop) => !stop.matches('.back')) ?? this.stops()[0]
    first?.focus({ preventScroll: true })
  }

  private page(title: string, body: string) {
    this.root.setAttribute('aria-label', title)
    this.root.innerHTML = `
      <div class="menu-body">
        <header><button class="back" type="button" aria-label="Volver">${icon('back')}</button><h2>${title}</h2></header>
        ${body}
      </div>`
    this.on('.back', () => this.back())
  }

  private on(selector: string, handler: (element: HTMLElement) => void, event = 'click') {
    this.root.querySelectorAll<HTMLElement>(selector).forEach((element) => element.addEventListener(event, () => handler(element)))
  }

  private mainPage() {
    const { campaign, host } = this
    const place = host.place() as 'climb' | 'duel' | 'online'
    const running = place === 'online' && host.running()
    const about = {
      climb: `${campaign.level.name}, a ${meters(campaign.level.altitude)}. Dificultad ${campaign.rules.name.toLowerCase()}.`,
      duel: 'Partida de dos jugadores. Se guarda sola en cada jugada.',
      online: running ? 'La partida en línea sigue corriendo mientras miras el menú.' : 'La partida en línea ya terminó.',
    }
    const entries = {
      climb: `
        <button type="button" data-go="save">Guardar partida</button>
        <button type="button" data-go="load" ${campaign.hasSlots ? '' : 'disabled'}>Cargar partida</button>
        <button type="button" data-go="new">Nueva partida</button>`,
      duel: `
        <button type="button" data-go="undo" ${host.canUndo() ? '' : 'disabled'}>Deshacer la última jugada</button>
        <button type="button" data-go="again">Empezar otra</button>`,
      online: running ? '<button type="button" data-go="resign">Rendirse</button>' : '',
    }
    this.page(place === 'online' ? 'Menú' : 'Pausa', `
      <p>${about[place]}</p>
      <nav class="entries">
        <button type="button" data-go="resume" data-first>${place === 'online' ? 'Volver al tablero' : 'Seguir jugando'}</button>
        ${entries[place]}
        <button type="button" data-go="options">Opciones</button>
        <button type="button" data-go="exit">Salir al inicio</button>
        ${SUPPORT_LINK}
      </nav>`)
    this.on('[data-go]', (button) => {
      const { go } = button.dataset
      if (go === 'resume') this.close()
      else if (go === 'exit') {
        if (!running || this.confirmed(button, 'Toca otra vez: pierdes la partida')) host.exit()
      } else if (go === 'resign') {
        if (this.confirmed(button, 'Toca otra vez para rendirte')) host.resign()
      }
      else if (go === 'undo') host.undo()
      else if (go === 'again') {
        if (!host.canUndo() || this.confirmed(button, 'Toca otra vez para borrar esta')) host.startDuel(false)
      } else this.open(go as Screen)
    })
  }

  private duelPage() {
    const { host, notice } = this
    const saved = host.savedRoom()
    this.notice = ''
    this.page('Dos jugadores', `
      <p>Una partida de ajedrez por internet, cada quien desde su propio dispositivo. Los dos son entes de la montaña.</p>
      ${notice ? `<p class="warning" role="alert">${notice}</p>` : ''}
      <button type="button" class="primary" data-create data-first>Crear una sala</button>
      <form class="join">
        <label for="room-code">¿Te dieron un código?</label>
        <div>
          <input id="room-code" type="text" maxlength="${CODE_LENGTH}" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" />
          <button type="submit" disabled>Entrar</button>
        </div>
      </form>
      <nav class="entries">
        ${saved ? `<button type="button" data-saved>Volver a la sala ${saved}</button>` : ''}
        <button type="button" data-local>Jugar los dos en este dispositivo</button>
      </nav>`)
    this.on('[data-create]', () => this.open('create'))
    this.on('[data-saved]', () => host.joinRoom(saved!))
    this.on('[data-local]', () => this.open('local'))
    const input = this.root.querySelector<HTMLInputElement>('#room-code')!
    const enter = this.root.querySelector<HTMLButtonElement>('.join button')!
    input.addEventListener('input', () => {
      input.value = cleanCode(input.value)
      enter.disabled = input.value.length < CODE_LENGTH
    })
    this.root.querySelector('.join')!.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!enter.disabled) host.joinRoom(input.value)
    })
  }

  private timePicker(legend: string) {
    const { time } = this.settings.values
    return `
      <fieldset class="field wide">
        <legend>${legend}</legend>
        <div class="segments grid">${this.choices('time', CLOCKS, time)}</div>
        <p class="note" data-note="time">${this.describeTime(time)}</p>
      </fieldset>`
  }

  private describeTime(time: string) {
    return time ? `${timeName(time)}. A quien se le acabe, pierde.` : 'Cada quien piensa lo que quiera.'
  }

  private watchTime() {
    this.on('input[name=time]', (input) => {
      const { value } = input as HTMLInputElement
      this.settings.set('time', value)
      this.root.querySelector('[data-note=time]')!.textContent = this.describeTime(value)
    }, 'change')
  }

  private createPage() {
    const { settings, host } = this
    const notes = {
      random: 'Se sortean al empezar y se cambian en cada revancha.',
      w: 'Empiezas tú. Las conservas en las revanchas.',
      b: 'Empieza tu rival. Las conservas en las revanchas.',
    }
    this.page('Crear una sala', `
      <fieldset class="field wide">
        <legend>Tus fichas</legend>
        <div class="segments">${this.choices('seat', SEATS, settings.values.seat)}</div>
        <p class="note" data-note="seat">${notes[settings.values.seat]}</p>
      </fieldset>
      ${this.timePicker('Tiempo')}
      <button type="button" class="primary" data-open data-first>Crear la sala</button>`)
    this.on('input[name=seat]', (input) => {
      const value = (input as HTMLInputElement).value as Settings['seat']
      settings.set('seat', value)
      this.root.querySelector('[data-note=seat]')!.textContent = notes[value]
    }, 'change')
    this.watchTime()
    this.on('[data-open]', () => host.createRoom())
  }

  private invitePage() {
    const { host } = this
    const { code } = host.room()
    this.page('Te retaron a un duelo', `
      <p>Una partida de ajedrez en la sala <strong>${code}</strong>. Tú serás uno de los entes de la montaña y tu rival estará al otro lado del tablero.</p>
      <button type="button" class="primary" data-accept data-first>Aceptar el reto</button>`)
    this.on('[data-accept]', () => host.joinRoom(code))
  }

  refreshRoom() {
    if (this.isOpen && this.trail.at(-1) === 'room' && JSON.stringify(this.host.room()) !== this.shownRoom) this.show()
  }

  private roomPage() {
    const room = this.host.room()
    this.shownRoom = JSON.stringify(room)
    const { code, link, invited, stalled, status, rules } = room
    const local = ['localhost', '127.0.0.1'].includes(location.hostname)
    this.page(invited ? `Sala ${code}` : 'Tu sala', `
      ${invited || !code ? '' : `
        <p>Mándale este enlace a tu rival o díctale el código.</p>
        <p class="code" aria-label="Código ${[...code].join(' ')}">${code}</p>
        <input class="invite" type="text" readonly value="${link}" aria-label="Enlace de la sala" />
        ${local ? '<p class="warning">Este enlace solo abre en este computador, porque el juego está corriendo aquí y no en internet.</p>' : ''}
        <button type="button" class="primary" data-share data-first>${'share' in navigator ? 'Compartir el enlace' : 'Copiar el enlace'}</button>`}
      <p class="status" role="status">${status}</p>
      ${rules ? `<p>${rules}</p>` : ''}
      ${stalled ? '<nav class="entries"><button type="button" data-local>Jugar los dos en este dispositivo</button></nav>' : ''}`)
    this.on('[data-local]', () => {
      this.host.leaveRoom()
      this.trail = ['duel']
      this.open('local')
    })
    this.on('.invite', (input) => (input as HTMLInputElement).select())
    this.on('[data-share]', (button) => void this.share(button, link))
  }

  private async share(button: HTMLElement, link: string) {
    if ('share' in navigator) {
      await navigator.share({ title: 'Jaque al Vacío', text: 'Te reto a un duelo de ajedrez en la montaña.', url: link }).catch(() => {})
      return
    }
    const input = this.root.querySelector<HTMLInputElement>('.invite')!
    input.select()
    // El portapapeles moderno solo existe en páginas seguras; por Wi-Fi local toca a la antigua.
    const copied = await (navigator as Navigator).clipboard?.writeText(link).then(() => true, () => false) || document.execCommand('copy')
    button.textContent = copied ? 'Enlace copiado' : 'Cópialo desde el recuadro'
    button.focus({ preventScroll: true })
  }

  private localPage() {
    const { settings, host } = this
    const moves = host.savedDuel()
    this.page(hasRooms ? 'En este dispositivo' : 'Dos jugadores', `
      <p>Los dos juegan aquí mismo y se turnan. La partida se guarda sola en cada jugada.</p>
      ${this.toggle('turnCamera', 'Girar la cámara en cada turno', settings.values.turnCamera)}
      ${moves ? `<button type="button" class="primary" data-start data-first>Seguir en la jugada ${Math.floor(moves / 2) + 1}</button>` : ''}
      ${this.timePicker(moves ? 'Tiempo para una nueva' : 'Tiempo')}
      <button type="button" class="${moves ? 'link' : 'primary'}" ${moves ? 'data-fresh' : 'data-start data-first'}>${moves ? 'Empezar otra' : 'Empezar la partida'}</button>`)
    this.watchToggles()
    this.watchTime()
    this.on('[data-start]', () => host.startDuel(moves > 0))
    this.on('[data-fresh]', () => host.startDuel(false))
  }

  private toggle(key: string, label: string, on: boolean) {
    return `<label class="field switch"><span>${label}</span><input type="checkbox" role="switch" data-toggle="${key}" ${on ? 'checked' : ''} /></label>`
  }

  private watchToggles() {
    this.on('[data-toggle]', (element) => {
      const input = element as HTMLInputElement
      const { checked } = input, key = input.dataset.toggle
      if (key === 'sound') this.settings.set('muted', !checked)
      else if (key === 'shake' || key === 'turnCamera') this.settings.set(key, checked)
      else void (checked ? document.documentElement.requestFullscreen() : document.exitFullscreen()).catch(() => (input.checked = !checked))
    }, 'change')
  }

  private choices<T extends string>(name: string, options: Record<T, { name: string }>, current: T, fixed = false) {
    return (Object.keys(options) as T[]).map((key) => `
      <label><input type="radio" name="${name}" value="${key}" ${key === current ? 'checked' : ''} ${fixed ? 'disabled' : ''} /><span>${options[key].name}</span></label>`).join('')
  }

  private newPage() {
    const { campaign, settings } = this
    let chosen = settings.values.difficulty
    this.page('Nueva partida', `
      <fieldset class="field wide">
        <legend>Dificultad</legend>
        <div class="segments">${this.choices('start', DIFFICULTIES, chosen)}</div>
        <p class="note" data-note>${DIFFICULTIES[chosen].description}</p>
      </fieldset>
      ${campaign.hasProgress ? `<p class="warning">Reemplaza tu subida actual, que va por ${meters(campaign.level.altitude)}. <button type="button" class="link" data-save>Guardarla antes</button></p>` : ''}
      <button type="button" class="primary" data-start data-first>Empezar desde abajo</button>`)
    this.on('input[name=start]', (input) => {
      chosen = (input as HTMLInputElement).value as Difficulty
      this.root.querySelector('[data-note]')!.textContent = DIFFICULTIES[chosen].description
    }, 'change')
    this.on('[data-save]', () => this.open('save'))
    this.on('[data-start]', () => this.host.startNew(chosen))
  }

  private describeSlot(slot: Slot) {
    const { name, altitude } = levelAt(slot.route, slot.level)
    return `<strong>${name}, ${meters(altitude)}</strong><span>${DIFFICULTIES[slot.difficulty].name}, ${dateFormat.format(slot.savedAt).replace(/ (?=[ap]\.)|(?<=[ap]\.) /g, '\u00a0')}</span>`
  }

  private slotsPage(saving: boolean, saved = -1) {
    const { campaign, host } = this
    const busy = !saving && campaign.hasProgress
    this.page(saving ? 'Guardar partida' : 'Cargar partida', `
      <p>${saving
        ? `Vas en ${campaign.level.name}, a ${meters(campaign.level.altitude)}. Al cargarla, el nivel empieza desde la primera jugada.`
        : busy ? `Reemplaza tu subida actual, que va por ${meters(campaign.level.altitude)}.` : 'Elige una partida guardada.'}</p>
      <ul class="slots">${Array.from({ length: SLOT_COUNT }, (_, i) => {
        const slot = campaign.slots[i]
        return `<li>
          <button type="button" data-slot="${i}" ${slot || saving ? '' : 'disabled'}>
            <b>${i + 1}</b><div>${slot ? this.describeSlot(slot) : '<strong>Vacía</strong>'}</div>${i === saved ? '<em>Guardada</em>' : ''}
          </button>
          ${slot && !saving ? `<button type="button" class="link" data-erase="${i}">Borrar</button>` : ''}
        </li>`
      }).join('')}</ul>`)

    this.on('[data-slot]', (button) => {
      const index = Number(button.dataset.slot)
      if (!saving) {
        host.load(index)
        return
      }
      if (campaign.slots[index] && !this.confirmed(button, 'Toca otra vez para reemplazarla')) return
      if (host.save(index)) {
        this.slotsPage(true, index)
        this.root.querySelector<HTMLElement>(`[data-slot="${index}"]`)?.focus({ preventScroll: true })
      } else {
        button.querySelector('div')!.innerHTML = '<strong>No se pudo guardar</strong><span>El navegador bloquea el almacenamiento de esta página.</span>'
      }
    })
    this.on('[data-erase]', (button) => {
      if (!this.confirmed(button, '¿Seguro?')) return
      campaign.erase(Number(button.dataset.erase))
      this.slotsPage(false)
      this.root.querySelector<HTMLElement>('.back')?.focus({ preventScroll: true })
    })
  }

  private confirmed(button: HTMLElement, question: string) {
    if (button.dataset.sure) return true
    button.dataset.sure = 'yes'
    const label = button.querySelector('span') ?? button
    label.textContent = question
    return false
  }

  private optionsPage() {
    const { settings, host, campaign } = this
    const { values } = settings
    const fixed = campaign.isDifficultyFixed(host.place() === 'climb')
    const slider = (key: 'volume' | 'effects' | 'wind', label: string) => `
      <label class="field"><span>${label}</span><input type="range" min="0" max="1" step="0.05" value="${values[key]}" data-level="${key}" /><output>${percent(values[key])}</output></label>`
    this.page('Opciones', `
      <h3>Sonido</h3>
      ${this.toggle('sound', 'Sonido', !values.muted)}
      ${slider('volume', 'Volumen general')}
      ${slider('effects', 'Fichas y golpes')}
      ${slider('wind', 'Viento')}
      ${host.place() === 'duel' || host.place() === 'online' ? '' : `<h3>Dificultad</h3>
      <div class="field wide">
        <div class="segments" role="radiogroup" aria-label="Dificultad">${this.choices('difficulty', DIFFICULTIES, values.difficulty, fixed)}</div>
        <p class="note" data-note="difficulty"></p>
      </div>`}
      <h3>Imagen</h3>
      <div class="field wide">
        <div class="segments" role="radiogroup" aria-label="Gráficos">${this.choices('graphics', GRAPHICS, values.graphics)}</div>
        <p class="note" data-note="graphics"></p>
      </div>
      ${this.toggle('shake', 'Sacudidas de cámara', values.shake)}
      ${host.place() === 'duel' ? this.toggle('turnCamera', 'Girar la cámara en cada turno', values.turnCamera) : ''}
      ${document.fullscreenEnabled ? this.toggle('fullscreen', 'Pantalla completa', !!document.fullscreenElement) : ''}`)

    const note = (key: string, text: string) => {
      const element = this.root.querySelector(`[data-note=${key}]`)
      if (element) element.textContent = text
    }
    const describe = () => {
      const pending = host.place() === 'climb' && values.difficulty !== campaign.save.difficulty
      note('difficulty', fixed ? 'Esta partida es en Extrema y ya no se puede cambiar. Para jugar en otra dificultad, empieza una partida nueva.' : `${DIFFICULTIES[values.difficulty].description}${pending ? ' El nivel vuelve a empezar al cerrar el menú.' : ''}`)
      note('graphics', GRAPHICS[values.graphics].description)
    }
    describe()
    this.on('[data-level]', (element) => {
      const input = element as HTMLInputElement
      settings.set(input.dataset.level as 'volume', Number(input.value))
      input.nextElementSibling!.textContent = percent(Number(input.value))
    }, 'input')
    this.watchToggles()
    this.on('.segments input', (element) => {
      const input = element as HTMLInputElement
      settings.set(input.name as keyof Settings, input.value as never)
      describe()
    }, 'change')
  }
}
