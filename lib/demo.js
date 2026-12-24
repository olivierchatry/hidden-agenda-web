import { T, Reader, Writer, decode } from './protocol.js'
import { PORT, Table } from './table.js'

const colors = [
  [1, .32, .16], [.2, .75, .95], [.7, .45, 1], [.32, .95, .65], [1, .8, .15], [1, .28, .62]
]
const paths = [
  { id: 21, title: 'Suivre la vedette', text: 'Repérer son prochain arrêt sans se faire voir.' },
  { id: 37, title: 'Rester sur le quai', text: 'Interroger la personne qui a largué les amarres.' }
]

// Scène originale, commune à tous les navigateurs. Les trames sont construites
// en mémoire puis passent par le même décodeur que celles de la console.
export class Demo extends Table {
  constructor(clock, duration = 30000) {
    super((buf, port) => this.outbound(buf, port), clock)
    this.duration = duration
    this.round = 0
    this.reset()
  }

  emit(w, slot) { this.receive(decode(w.finish()), PORT.first + slot) }

  reset() {
    this.stage = 'lobby'
    this.votes = new Map()
    const w = new Writer(T.ANNOUNCE).u32(1012).str('Quai 17').str('DÉMO').byte(6)
    for (const color of colors) w.color([...color, 1]).byte(1).str('').str('')
    this.emit(w.byte(0), 0)
    for (const p of this.players.values()) {
      p.pending.clear()
      p.answers.clear()
      Object.assign(p.view, { agenda: null, choices: [], journal: [], prediction: null })
    }
  }

  outbound(buf, port) {
    const r = new Reader(buf)
    const slot = port - PORT.first
    if (r.type === T.CONNECT) {
      for (let i = 0; i < 4; i++) r.u32()
      r.str()
      const index = r.byte()
      this.emit(new Writer(T.HELLO).i32(index).u32(PORT.first + index).color([...colors[index], 1]), index)
    } else if (r.type === T.PROFILE) {
      this.emit(new Writer(T.SETUP), slot)
    } else if (r.type === T.PREDICT && this.stage === 'vote') {
      this.votes.set(slot, r.u32())
    }
  }

  start() {
    this.round++
    this.stage = 'brief'
    this.server.closed = true
    let i = 0
    for (const p of this.players.values()) {
      const follow = (i++ + this.round) % 2 === 1
      const task = follow ? 'Fais partir l’équipe en mer. Ton informateur est à bord.'
        : 'Garde l’équipe à terre. Un témoin t’attend sous la grue.'
      this.emit(new Writer(T.AGENDA).u32(this.round).str('Garde cet objectif secret.')
        .byte(1).i32(50).byte(0).str(task), p.slot)
      this.emit(new Writer(T.CLUE).u32(this.round).i32(0).byte(1)
        .u32(1).byte(0).str('Une corde sèche').str('Quai 17 · 23 h 42').i32(1)
        .i32(1).str('Il pleut depuis une heure. Pourtant, la corde retrouvée sur le quai est sèche. Quelqu’un vient de la déposer.'), p.slot)
    }
  }

  advance() {
    if (this.stage === 'brief' && [...this.players.values()].every(p => p.view.agenda.read)) {
      this.stage = 'vote'
      this.deadline = this.clock() + this.duration
      for (const p of this.players.values()) {
        const w = new Writer(T.PREDICTION).u32(paths.length)
        for (const o of paths) w.u32(o.id).str(o.text).str(o.title).str('').i32(0).byte(0)
        this.emit(w.i32(this.round), p.slot)
      }
    }
    if (this.stage === 'vote' && (this.clock() >= this.deadline || this.votes.size === this.players.size)) {
      this.stage = 'result'
      for (const p of this.players.values())
        this.emit(new Writer(T.PREDICTION).u32(0).i32(this.round), p.slot)
    }
  }

  tick() {
    this.seen = this.clock()
    this.advance()
  }

  act(p, a) {
    if (this.players.get(p.slot) !== p) return false
    this.advance()
    const host = this.players.values().next().value === p
    if (host && a.action === 'start' && this.stage === 'lobby') this.start()
    else if (host && a.action === 'reset' && this.stage === 'result') this.reset()
    else if (!['read', 'choose'].includes(a.action) || !super.act(p, a)) return false
    this.advance()
    return true
  }

  leave(p) {
    super.leave(p)
    this.votes.delete(p.slot)
    if (!this.players.size) this.reset()
    else this.advance()
  }

  info(p) {
    const all = [...this.players.values()]
    const info = { stage: this.stage, host: all[0] === p, count: all.length, round: this.round }
    if (this.stage === 'brief') info.ready = all.filter(x => x.view.agenda.read).length
    if (this.stage === 'vote') {
      info.left = Math.max(0, Math.ceil((this.deadline - this.clock()) / 1000))
      info.ready = this.votes.size
    }
    if (this.stage === 'result') {
      info.results = paths.map(o => ({ title: o.title, count: [...this.votes.values()].filter(id => id === o.id).length }))
    }
    return info
  }
}
