import { Buffer } from 'buffer'

// Types internes de la version Android 1.07. Le décalage n'est appliqué qu'à la frontière UDP.
export const T = Object.freeze({
  ANNOUNCE: 0, HEARTBEAT: 1, CONNECT: 2, HELLO: 3, DIAGNOSTIC: 4, LOADING: 5,
  SYNC: 6, WAIT: 7, READY: 8, PING: 9,
  MOVE: 1000, TAKEOVER: 1002, STATUS: 1003, AGENDA: 1004, READ: 1005,
  PREDICTION: 1006, PREDICT: 1007, PROFILE: 1008, SETUP: 1009,
  PAUSE: 1010, PAUSED: 1011, QUIT: 1012, QUIT_ACK: 1013,
  ROLE: 1014, CHOOSE_ROLE: 1015, TRUST: 1016, TRUST_PLAYER: 1017,
  BIO: 1018, RIPPLE: 1020, CLUE: 1022, LANGUAGE: 1024, LANGUAGE_ACK: 1025,
  CLEAR: 1026, CLEARED: 1027, GAME: 2000, END: 2001
})
export const labels = Object.fromEntries(Object.entries(T).map(([k, v]) => [v, k]))
export const replies = new Map([
  [T.ROLE, T.CHOOSE_ROLE], [T.PREDICTION, T.PREDICT], [T.TRUST, T.TRUST_PLAYER]
])
const utf8 = new TextDecoder('utf-8', { fatal: true })

export class Writer {
  constructor(type) {
    this.parts = []
    this.u32(1000 + type).u32(0)
  }
  put(data) { this.parts.push(data); return this }
  u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n); return this.put(b) }
  i32(n) { const b = Buffer.alloc(4); b.writeInt32LE(n); return this.put(b) }
  byte(n) { const b = Buffer.alloc(1); b.writeUInt8(n); return this.put(b) }
  fixed(n) { return this.i32(Math.trunc(n * 4096)) }
  color(rgba) {
    if (rgba.length !== 4) throw new RangeError('Couleur RGBA requise')
    for (const n of rgba) this.i32(Math.trunc(n * 1024))
    return this
  }
  str(s) {
    const data = Buffer.from(s, 'utf8')
    return this.u32(data.length).put(data)
  }
  finish() {
    const b = Buffer.concat(this.parts)
    b.writeUInt32LE(b.length, 4)
    return b
  }
}

export class Reader {
  constructor(data) {
    if (data.length < 8 || data.length > 65507 || data.readUInt32LE(4) !== data.length)
      throw new RangeError('Longueur de datagramme invalide')
    this.data = data
    this.type = data.readUInt32LE(0) - 1000
    this.pos = 8
  }
  get remaining() { return this.data.length - this.pos }
  byte() { return this.data.readUInt8(this.pos++) }
  i32() { const n = this.data.readInt32LE(this.pos); this.pos += 4; return n }
  u32() { const n = this.data.readUInt32LE(this.pos); this.pos += 4; return n }
  fixed() { return this.i32() / 4096 }
  color() { return Array.from({ length: 4 }, () => this.i32() / 1024) }
  str() {
    const length = this.u32()
    if (length > this.remaining) throw new RangeError('Chaîne tronquée')
    const start = this.pos
    this.pos += length
    return utf8.decode(this.data.subarray(start, this.pos)).replace(/\0$/, '')
  }
  list(length, max, read) {
    if (length < 0 || length > max) throw new RangeError('Nombre d’éléments invalide')
    return Array.from({ length }, read)
  }
}

export function connectPacket({ id, name, slot }) {
  if (!Number.isInteger(slot) || slot < 0 || slot > 5 || !/^[0-9A-F]{32}$/.test(id))
    throw new RangeError('Identité ou place invalide')
  const w = new Writer(T.CONNECT)
  for (const word of id.match(/.{8}/g)) w.u32(parseInt(word, 16))
  return w.str(name).byte(slot).str(id).finish()
}

function announcement(r) {
  const version = r.u32()
  if (version !== 1012) throw new Error('Version de protocole différente')
  const name = r.str(), game = r.str()
  const slots = r.list(r.byte(), 6, () => {
    const color = r.color(), free = r.byte() === 1, name = r.str()
    r.str() // L'identifiant de reconnexion reste hors de l'interface web.
    return { color, free, name }
  })
  return { version, name, game, slots, closed: Boolean(r.byte() & 1) }
}

function choice(r) {
  const prediction = r.type === T.PREDICTION
  let round = prediction ? null : r.i32()
  const options = r.list(r.u32(), 64, () => {
    const id = r.u32(), text = r.str()
    if (r.type === T.TRUST) return { id, title: text, color: r.color() }
    const option = { id, text, title: r.str() }
    if (prediction) Object.assign(option, { difficulty: r.str(), value: r.i32(), icon: r.byte() })
    return option
  })
  if (prediction) round = r.i32()
  return { round, options }
}

function status(r) {
  const scores = r.list(r.i32(), 4, () => r.i32())
  return {
    scores, credits: r.u32(), fraction: r.fixed(), interaction: r.byte() === 1,
    hint: r.str(), canTake: r.byte() === 1, taken: r.byte() === 1,
    agendaStatus: r.byte(), goalStatus: r.byte(), pause: r.byte(),
    synopsis: r.str(), hintTitle: r.str(), hintIcon: r.byte(),
    showScore: r.byte() === 1, showPause: r.byte() === 1
  }
}

function setup(r) {
  if (!r.remaining || !r.byte()) return {}
  return {
    hint: r.str(), agendaId: r.u32(), agendaText: r.str(),
    prediction: { index: r.i32(), text: r.str(), title: r.str(), difficulty: r.str(), value: r.i32() },
    role: { index: r.i32(), text: r.str(), title: r.str() },
    hasAgenda: r.byte() === 1, credits: r.u32(), synopsis: r.str(),
    hintTitle: r.str(), hintIcon: r.byte(), predictionIcon: r.byte(), language: r.str()
  }
}

function fields(r) {
  switch (r.type) {
    case T.ANNOUNCE: return announcement(r)
    case T.HELLO: return { slot: r.i32(), port: r.u32(), color: r.color() }
    case T.SYNC: return { key: r.str() }
    case T.WAIT: case T.READY: return { key: r.str(), index: r.i32() }
    case T.DIAGNOSTIC: return { seq: r.i32(), time: r.fixed(), metric: r.fixed() }
    case T.STATUS: return status(r)
    case T.SETUP: return setup(r)
    case T.AGENDA: return {
      id: r.u32(), hint: r.str(), assigned: r.byte() === 1,
      value: r.i32(), icon: r.byte(), text: r.str()
    }
    case T.PREDICTION: case T.ROLE: case T.TRUST: return choice(r)
    case T.BIO: case T.RIPPLE: case T.CLUE: return {
      id: r.u32(), index: r.i32(),
      entries: r.list(r.byte(), 255, () => ({
        id: r.u32(), icon: r.byte(), title: r.str(), subtitle: r.str(), order: r.i32(),
        paragraphs: r.list(r.i32(), 256, () => r.str())
      }))
    }
    case T.LANGUAGE: return { language: r.str(), synopsis: r.str() }
    case T.GAME: return { game: r.str() }
    case T.PAUSED: return { paused: r.remaining ? r.byte() : null }
    case T.QUIT_ACK: return { id: r.i32() }
    case T.HEARTBEAT: case T.LOADING: case T.CLEAR: case T.END: return {}
    default: throw new Error('Type de message inconnu')
  }
}

export function decode(data) {
  const r = new Reader(data)
  const result = { type: r.type, ...fields(r) }
  if (r.remaining) throw new RangeError('Données supplémentaires dans le message')
  return result
}
