import { createSocket } from 'node:dgram'
import { isIPv4 } from 'node:net'
import { once } from 'node:events'
import { T, Writer, decode, labels } from './protocol.js'
import { PORT, Table } from './table.js'

export function localIPv4(address) {
  return isIPv4(address) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/.test(address)
}

export async function openUdp({ target, trace = false, bind = '0.0.0.0', listenPorts = PORT, loopbackPorts } = {}) {
  if (target && !localIPv4(target)) throw new Error('Adresse IPv4 locale de PS4 attendue.')
  // En simulation, les deux extrémités peuvent cohabiter avec une vraie partie.
  if (loopbackPorts && bind !== '127.0.0.1') throw new Error('La simulation exige la boucle locale.')
  const logicalPorts = loopbackPorts && new Map([...loopbackPorts].map(([port, actual]) => [actual, port]))
  let consoleIP = target
  const sockets = []
  function log(dir, data, port) {
    if (!trace) return
    const type = data.length >= 4 ? data.readUInt32LE(0) - 1000 : '?'
    if (type !== T.HEARTBEAT && type !== T.MOVE)
      console.log(dir, port, labels[type] ?? type, data.length, 'octets')
  }
  const table = new Table((data, port) => {
    if (!consoleIP) return
    log('→', data, port)
    sender.send(data, loopbackPorts ? loopbackPorts.get(port) : port, consoleIP)
  })
  function receive(data, remote, discovery) {
    if (!localIPv4(remote.address) || (consoleIP && remote.address !== consoleIP)) return
    const port = logicalPorts ? logicalPorts.get(remote.port) : remote.port
    if (port == null) return
    try {
      const m = decode(data)
      if (discovery !== (m.type === T.ANNOUNCE)) return
      if (discovery) {
        if (!m.slots.length) return
        consoleIP = remote.address
      } else if (!consoleIP) return
      if (m.type === T.HELLO && port !== PORT.hello) return
      log('←', data, port)
      table.receive(m, port)
    } catch (error) {
      if (trace) log('Ignoré (' + error.message + ')', data, port)
    }
  }
  async function listen(port, discovery = false) {
    const s = createSocket('udp4')
    sockets.push(s)
    s.on('error', e => console.error('UDP', port, e.message))
    s.on('message', (data, remote) => receive(data, remote, discovery))
    s.bind(port, bind)
    await once(s, 'listening')
    return s
  }
  function close() {
    clearInterval(timer)
    for (const s of sockets) s.close()
  }
  let sender, timer
  try {
    sender = await listen(listenPorts.first)
    await listen(listenPorts.client)
    await listen(listenPorts.announcement, true)
  } catch (error) {
    close()
    throw error
  }
  function discover() {
    if (table.server || table.players.size) return
    consoleIP = target
    if (target) table.send(new Writer(T.PING).finish(), PORT.client)
  }
  timer = setInterval(discover, 3000)
  discover()
  return { table, close, clientPort: sockets[1].address().port, announcementPort: sockets[2].address().port }
}
