import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createSocket } from 'node:dgram'
import { setTimeout as sleep } from 'node:timers/promises'
import { T, Writer, Reader } from '../lib/protocol.js'
import { openUdp } from '../lib/udp.js'

const localhost = '127.0.0.1'
async function listen(t) {
  const s = createSocket('udp4')
  s.bind(0, localhost)
  await once(s, 'listening')
  t.after(() => s.close())
  return s
}
async function waitFor(fn) {
  for (let n = 0; n < 100; n++) {
    if (fn()) return
    await sleep(10)
  }
  assert.fail('Message UDP attendu')
}
async function packet(s, type) {
  const [buf] = await once(s, 'message', { signal: AbortSignal.timeout(1500) })
  const r = new Reader(buf)
  assert.equal(r.type, type)
  return r
}

test('UDP en boucle locale, arrivée de deux joueurs et choix privés sur deux ports', async t => {
  const discovery = await listen(t)
  const hello = await listen(t)
  const channels = [await listen(t), await listen(t)]
  const loopbackPorts = new Map([8890, 8900, 8891, 8892].map((port, i) =>
    [port, [discovery, hello, ...channels][i].address().port]))
  const link = await openUdp({ bind: localhost, loopbackPorts, listenPorts: { first:0, client:0, announcement:0 } })
  t.after(link.close)
  const { table, clientPort, announcementPort } = link
  const ad = new Writer(T.ANNOUNCE).u32(1012).str('Essai').str('Local').byte(6)
  const rgba = [1, .5, 0, 1]
  for (let i=0; i<6; i++) ad.color(rgba).byte(1).str('').str('')
  hello.send(ad.byte(0).finish(), announcementPort, localhost)
  await waitFor(() => table.server)
  assert.equal(table.lobby().slots.length, 6)
  const players = []
  for (const [i, channel] of channels.entries()) {
    const connect = packet(discovery, T.CONNECT)
    const p = table.join('Test' + i, i)
    players.push(p)
    const r = await connect
    r.pos += 16
    assert.equal(r.str(), p.name)
    assert.equal(r.byte(), i)
    assert.equal(r.str(), p.id)
    const profile = packet(channel, T.PROFILE)
    hello.send(new Writer(T.HELLO).i32(i).u32(8891 + i).color(rgba).finish(), clientPort, localhost)
    const init = await profile
    assert.equal(init.u32(), 0)
    assert.equal(init.str(), p.name)
    channel.send(new Writer(T.SETUP).finish(), clientPort, localhost)
    await waitFor(() => p.view.phase === 'connected')
  }
  channels[1].send(new Writer(T.ROLE).i32(17).u32(1).u32(73).str('Texte').str('Nom').finish(), clientPort, localhost)
  channels[0].send(new Writer(T.AGENDA).u32(35).str('').byte(1).i32(20).byte(0).str('Secret').finish(), clientPort, localhost)
  await waitFor(() => players[1].view.choices.length && players[0].view.agenda)
  assert.equal(players[1].view.agenda, null)
  assert.equal(players[0].view.choices.length, 0)
  const role = packet(channels[1], T.CHOOSE_ROLE)
  const agenda = packet(channels[0], T.READ)
  table.act(players[1], { action:'choose', type:T.ROLE, id:73, round:17 })
  table.act(players[0], { action:'read', id:35 })
  assert.equal((await role).u32(), 73)
  assert.equal((await agenda).u32(), 35)
})
