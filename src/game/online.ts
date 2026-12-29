import { cleanCode, ROOM_PARAMETER, type ClientMessage, type Refusal, type RoomState } from '../net/protocol'
import { hasRooms, RoomClient } from '../net/room'
import type { Ui } from '../ui/ui'
import type { Duel, Remote } from './duel'
import { Match } from './match'

export interface RoomView {
  code: string
  link: string
  invited: boolean
  stalled: boolean
  status: string
}

const PAGE_TITLE = document.title

const isOver = ({ ending, moves }: RoomState) => !!ending || !!new Match(moves, false).outcome
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

export class Online implements Remote {
  private room = new RoomClient()
  private state: RoomState | null = null
  private code = ''
  private game = -1
  private invited = false
  private returning = false
  private deadline = 0
  private sent: { game: number; message: ClientMessage } | null = null
  private reconnected = false

  constructor(private ui: Ui, private duel: Duel, private enter: () => void, private exit: () => Promise<void>) {
    this.room.onState = (state) => this.receive(state)
    this.room.onRefused = (reason) => void this.refused(reason)
    this.room.onConnection = (connected) => {
      this.reconnected = connected
      this.refresh()
    }
    setInterval(() => {
      if (this.deadline) this.showNote()
      this.ui.menu.refreshRoom()
    }, 1000)
    document.addEventListener('visibilitychange', () => this.showTurn())
  }

  get side() {
    return this.state!.side
  }

  get moves() {
    return this.state!.moves
  }

  get ending() {
    return this.state!.ending
  }

  get connected() {
    return this.room.connected
  }

  get active() {
    return !!this.state?.started
  }

  get running() {
    return this.active && !isOver(this.state!)
  }

  get savedRoom() {
    return this.room.seat
  }

  get view(): RoomView {
    const { state, code } = this
    const invited = state ? state.rival.joined : this.invited
    const { stalled } = this.room
    const status = stalled ? 'Las salas no responden. Puede ser tu internet, o que haya demasiada gente jugando ahora. Sigo intentando.' : !this.connected
      ? state ? 'Se perdió la conexión con la sala. Reintentando…' : 'Conectando con la sala…'
      : invited ? 'Tu rival no está conectado ahora. La partida empieza sola cuando vuelva.' : 'Esperando a tu rival. La partida empieza sola cuando entre.'
    return { code, invited, stalled, status, link: `${location.origin}${location.pathname}?${ROOM_PARAMETER}=${code}` }
  }

  // Al abrir la página: vuelve a la partida de esta pestaña o atiende la invitación del enlace.
  arrive() {
    if (!hasRooms) return
    const invitation = cleanCode(new URLSearchParams(location.search).get(ROOM_PARAMETER) ?? '')
    const { tabSeat } = this.room
    if (tabSeat && (!invitation || invitation === tabSeat)) {
      this.returning = true
      this.code = tabSeat
      this.room.join(tabSeat)
    } else if (invitation) {
      this.code = invitation
      this.ui.menu.open('invite')
    }
  }

  create() {
    this.code = ''
    this.invited = false
    this.room.create()
    this.ui.menu.open('room')
  }

  join(code: string) {
    this.code = code
    this.invited = true
    this.room.join(code)
    this.ui.menu.open('room')
  }

  play(ply: number, san: string) {
    this.tell({ type: 'move', ply, san })
  }

  resign() {
    this.tell({ type: 'resign' })
  }

  askRematch() {
    this.tell({ type: 'rematch' })
  }

  private tell(message: ClientMessage) {
    this.sent = { game: this.game, message }
    this.room.send(message)
  }

  finished() {
    this.showRematch()
  }

  close() {
    this.room.leave()
    this.reset()
  }

  private reset() {
    this.state = null
    this.sent = null
    this.game = -1
    this.returning = false
    this.code = ''
    this.deadline = 0
    this.ui.setNote('')
    document.title = PAGE_TITLE
    history.replaceState(null, '', location.pathname)
  }

  private receive(state: RoomState) {
    const { returning } = this
    this.state = state
    this.code = state.code
    this.returning = false
    this.deadline = state.rival.returnsIn === null ? 0 : Date.now() + state.rival.returnsIn * 1000
    history.replaceState(null, '', `?${ROOM_PARAMETER}=${state.code}`)

    if (returning && isOver(state)) return this.close()
    if (returning && !state.started) this.ui.menu.open('room')
    this.refresh()
    if (!state.started) return
    // Lo último que dije pudo perderse con la conexión; si ya había llegado, la sala lo ignora.
    if (this.reconnected && this.sent?.game === state.game) this.room.send(this.sent.message)
    this.reconnected = false
    if (state.game === this.game) return this.duel.follow()
    this.game = state.game
    this.enter()
  }

  private async refused(reason: Refusal) {
    const { code, returning, active } = this
    this.reset()
    if (returning) return
    const messages: Record<Refusal, string> = {
      missing: active ? 'La sala se cerró y la partida no se pudo recuperar.' : `La sala ${code} no existe o ya se cerró. Revisa el código.`,
      full: `La sala ${code} ya tiene dos jugadores.`,
      crowded: 'Hay demasiadas salas abiertas. Intenta de nuevo en un rato.',
      elsewhere: 'Abriste esta partida en otra ventana. Síguela allá.',
    }
    this.ui.menu.dismiss()
    if (active) await this.exit()
    this.ui.menu.notice = messages[reason]
    this.ui.menu.open('duel')
  }

  private refresh() {
    this.ui.menu.refreshRoom()
    this.showNote()
    this.showTurn()
    if (this.duel.over) this.showRematch()
  }

  private showNote() {
    const { state, deadline } = this
    if (!state?.started) return this.ui.setNote('')
    if (!this.connected) return this.ui.setNote('Sin conexión. Reintentando…')
    const left = Math.max(0, Math.round((deadline - Date.now()) / 1000))
    this.ui.setNote(deadline && !isOver(state) ? `Tu rival se desconectó. Si no vuelve en ${clock(left)}, ganas.` : '')
  }

  private showTurn() {
    const mine = this.running && (this.moves.length % 2 ? 'b' : 'w') === this.side
    document.title = mine && document.hidden ? `Tu turno | ${PAGE_TITLE}` : PAGE_TITLE
  }

  private showRematch() {
    const { rival, wantsRematch, ending } = this.state!
    if (rival.gone) this.ui.setRematch(null, ending?.cause === 'abandon' ? '' : 'Tu rival se fue.')
    else if (wantsRematch) this.ui.setRematch('Esperando a tu rival…', '', false)
    else if (rival.wantsRematch) this.ui.setRematch('Aceptar la revancha', 'Tu rival quiere la revancha, con los bandos cambiados.')
    else this.ui.setRematch('Pedir la revancha', '')
  }
}
