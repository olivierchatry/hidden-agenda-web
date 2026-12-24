import { T, Writer, connectPacket, replies } from './protocol.js'

const now = () => performance.now()
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
  n => n.toString(16).padStart(2, '0')).join('').toUpperCase()
export const PORT = { announcement: 8889, client: 8890, first: 8891, hello: 8900 }
const MAX_ATTEMPTS = 6

// Une table correspond à une seule PS4. On n'envoie jamais une trame privée
// à plusieurs places, même si les six sessions partagent la même IP.
export class Table {
  players = new Map()
  server = null
  seen = 0

  constructor(send, clock = now) {
    this.send = send
    this.clock = clock
  }

  join(name, slot) {
    name = typeof name === 'string' ? name.trim().normalize('NFC') : ''
    if (!name || name.length > 16 || /[\p{Cc}\p{Cf}]/u.test(name)) throw new Error('Choisis un pseudo de 1 à 16 caractères.')
    if (!this.server || this.server.closed) throw new Error('La partie est fermée.')
    if (!Number.isInteger(slot) || slot < 0 || slot > 5 || !this.server.slots[slot]?.free || this.players.has(slot))
      throw new Error('Cette place est indisponible.')
    const player = {
      token: randomId(), id: randomId(), slot, name, attempts: 0, lastSend: -Infinity,
      started: this.clock(), port: null, answers: new Map(), pending: new Map(), closed: new Map(),
      view: { slot, name, phase: 'connecting', color: this.server.slots[slot].color,
        status: {}, choices: [], journal: [], agenda: null }
    }
    this.players.set(slot, player)
    this.tickPlayer(player)
    return player
  }

  leave(p) {
    if (this.players.get(p.slot) === p) this.players.delete(p.slot)
  }

  lobby() {
    const server = this.server
    if (!server) return null
    return {
      name: server.name, closed: server.closed,
      slots: server.slots.map(({ free, color, name }, index) => {
        const p = this.players.get(index)
        return { free: free && !p, color, name: p?.name ?? (free ? '' : name) }
      })
    }
  }

  tick() {
    if (this.clock() - this.seen > 5000 && !this.players.size) this.server = null
    for (const p of this.players.values()) this.tickPlayer(p)
  }

  tickPlayer(p) {
    const time = this.clock()
    if (p.view.phase === 'lost') return
    if (p.port && time - p.lastReceived > (p.view.loading ? 30000 : 5500)) {
      p.view.phase = 'lost'
      return
    }
    if (time - p.lastSend < 1000) return
    p.lastSend = time
    if (!p.port) {
      if (++p.attempts > MAX_ATTEMPTS) p.view.phase = 'lost'
      else this.send(connectPacket(p), PORT.client)
      return
    }
    this.send(new Writer(T.HEARTBEAT).finish(), p.port)
    if (p.view.phase === 'syncing') {
      if (++p.attempts > MAX_ATTEMPTS) p.view.phase = 'lost'
      else this.profile(p)
    }
    if (p.requestPause != null) this.pause(p)
  }

  profile(p) { this.send(new Writer(T.PROFILE).u32(0).str(p.name).finish(), p.port) }
  pause(p) { this.send(new Writer(T.PAUSE).byte(Number(p.requestPause)).finish(), p.port) }

  receive(m, sourcePort) {
    if (m.type === T.ANNOUNCE) {
      this.server = m
      this.seen = this.clock()
      return
    }
    if (m.type === T.HELLO) {
      const p = this.players.get(m.slot)
      if (!p || p.view.phase !== 'connecting' || m.port !== PORT.first + p.slot) return
      p.port = m.port
      p.attempts = 1
      p.lastReceived = p.lastSend = this.clock()
      p.view.phase = 'syncing'
      p.view.color = m.color
      this.profile(p)
      return
    }
    if (m.type === T.HEARTBEAT && sourcePort === PORT.client) {
      for (const p of this.players.values()) if (p.port) this.alive(p)
      return
    }
    const p = this.players.get(sourcePort - PORT.first)
    if (!p || p.port !== sourcePort || p.view.phase === 'lost') return
    this.alive(p)
    const v = p.view
    const reply = (w) => this.send(w.finish(), p.port)
    switch (m.type) {
      case T.HEARTBEAT: break
      case T.LOADING: v.loading = true; break
      case T.DIAGNOSTIC:
        if (m.seq >= 0 && m.seq < 100)
          reply(new Writer(T.DIAGNOSTIC).i32(m.seq + 1).fixed(m.time).fixed(0))
        break
      case T.SETUP:
        if (v.phase !== 'syncing') break
        v.phase = 'connected'
        if (m.language !== undefined) {
          v.language = m.language
          v.status = { hint: m.hint, hintTitle: m.hintTitle, credits: m.credits, synopsis: m.synopsis, ...v.status }
          if (m.hasAgenda && !v.agenda) v.agenda = { id: m.agendaId, text: m.agendaText, assigned: true, read: true }
          if (m.role.index >= 0) v.role = m.role
          if (m.prediction.index >= 0) v.prediction = m.prediction
        }
        break
      case T.STATUS:
        if (m.goalStatus === 3 && v.status.goalStatus !== 3) delete v.prediction
        v.status = m
        if (Boolean(m.pause) === p.requestPause) p.requestPause = null
        break
      case T.PAUSED:
        if (m.paused !== null) v.status.pause = m.paused
        p.requestPause = null
        break
      case T.SYNC:
        if (m.key.length <= 128) reply(new Writer(T.SYNC).str(m.key))
        break
      case T.AGENDA:
        if (m.id === 0) {
          v.agenda = null
          reply(new Writer(T.READ).u32(0))
          break
        }
        if (v.agenda?.id !== m.id) v.agenda = { ...m, read: false }
        if (v.agenda.read) reply(new Writer(T.READ).u32(m.id))
        break
      case T.ROLE: case T.TRUST: case T.PREDICTION: {
        const last = p.answers.get(m.type)
        if (p.closed.get(m.type) === m.round) break
        if (!m.options.length) {
          if (p.pending.has(m.type) && p.pending.get(m.type).round !== m.round) break
          if (!p.pending.has(m.type) && last?.round !== m.round)
            reply(new Writer(replies.get(m.type)).u32(0xffffffff))
          p.closed.set(m.type, m.round)
          p.pending.delete(m.type)
        } else if (last?.round === m.round) {
          reply(new Writer(replies.get(m.type)).u32(last.id))
        } else {
          p.pending.set(m.type, m)
        }
        v.choices = [...p.pending.values()]
        break
      }
      case T.BIO: case T.CLUE: case T.RIPPLE:
        for (const entry of m.entries) {
          const index = v.journal.findIndex(e => e.id === entry.id && e.type === m.type)
          const data = { ...entry, type: m.type }
          if (index >= 0) v.journal[index] = data
          else if (v.journal.length < 512) v.journal.push(data)
        }
        v.journal.sort((a, b) => a.order - b.order)
        reply(new Writer(m.type + 1).u32(m.id))
        break
      case T.LANGUAGE:
        v.language = m.language
        v.status.synopsis = m.synopsis
        reply(new Writer(T.LANGUAGE_ACK).str(m.language))
        break
      case T.CLEAR:
        v.journal = []
        v.status.synopsis = ''
        reply(new Writer(T.CLEARED))
        break
      case T.GAME: v.game = m.game; v.ended = false; break
      case T.END:
        p.pending.clear()
        p.answers.clear()
        p.closed.clear()
        Object.assign(v, { ended: true, choices: [], agenda: null, role: null, prediction: null, trust: null })
        break
    }
  }

  alive(p) {
    p.lastReceived = this.clock()
    p.view.loading = false
  }

  act(p, a) {
    if (this.players.get(p.slot) !== p) return false
    const v = p.view
    if (a.action === 'retry' && v.phase === 'lost') {
      p.port = null
      p.attempts = 0
      p.lastSend = -Infinity
      v.phase = 'connecting'
      this.tickPlayer(p)
      return true
    }
    if (v.phase !== 'connected' || v.loading) return false
    let w
    if (a.action === 'read' && v.agenda && v.agenda.id === a.id && !v.agenda.read) {
      v.agenda.read = true
      w = new Writer(T.READ).u32(a.id)
    } else if (a.action === 'choose') {
      const choice = p.pending.get(a.type)
      if (!choice || choice.round !== a.round) return false
      const option = choice.options.find(o => o.id === a.id)
      if (!option) return false
      p.answers.set(a.type, { round: a.round, id: a.id })
      p.pending.delete(a.type)
      v.choices = [...p.pending.values()]
      v[a.type === T.ROLE ? 'role' : a.type === T.TRUST ? 'trust' : 'prediction'] = option
      w = new Writer(replies.get(a.type)).u32(option.id)
    } else if (a.action === 'pause' && v.status.showPause && v.status.pause !== 2) {
      p.requestPause = !v.status.pause
      this.pause(p)
      return true
    } else if (a.action === 'take' && v.status.canTake && v.status.credits > 0) {
      w = new Writer(T.TAKEOVER)
    } else if (a.action === 'move' && !v.status.pause && typeof a.down === 'boolean' &&
      [a.x, a.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) {
      // ATouchInputInterpreter::Tick transmet une position, pas un déplacement.
      // Au repos le client conserve le dernier point et indique le doigt -1.
      const last = p.touch ?? { down:false, x:0, y:0 }
      const moving = a.down && last.down && (last.x !== a.x || last.y !== a.y)
      p.touch = { x:a.x, y:a.y, down:a.down }
      if (moving) p.point = { x:a.x, y:a.y }
      const {x, y} = p.point ?? {x:0, y:0}
      const elapsed = (this.clock() - p.started) / 1000
      w = new Writer(T.MOVE).fixed(elapsed).u32(Number(a.down))
        .fixed(x * 720).fixed(y * 1280).fixed(x).fixed(y).i32(moving ? 0 : -1)
    } else return false
    this.send(w.finish(), p.port)
    return true
  }
}
