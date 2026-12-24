import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { start } from '../server.js'
import { Table, PORT } from '../lib/table.js'
import { T } from '../lib/protocol.js'

async function waitFor(condition) {
  for (let i=0; i<150; i++) {
    if (condition()) return
    await sleep(15)
  }
  assert.fail('État attendu sur les connexions web')
}

test('six sessions WebSocket, distribution individuelle et reprise de la bonne place', async t => {
  const color = [1,0,0,1]
  const table = new Table(() => {})
  const announcement = { type:T.ANNOUNCE, name:'Test', slots:Array.from({ length:6 }, () => ({ color, free:true })) }
  table.receive(announcement)
  const app = await start({ port:0, ps4:true, consoleLink:{ table, close() {} } })
  t.after(() => app.close())
  async function connect(token) {
    const host = '127.0.0.1:' + app.port
    const ws = new WebSocket('ws://' + host + '/play', { origin:'http://' + host })
    const session = { ws, messages:[], send: (action, data={}) => ws.send(JSON.stringify({ action, ...data })) }
    ws.on('message', data => {
      const o = JSON.parse(data)
      session.messages.push(o)
      if ('token' in o) session.token = o.token
      else if (o.error) session.error = o.error
      else session.state = o
    })
    await once(ws,'open')
    session.send('open', { token })
    await waitFor(() => session.state)
    return session
  }
  const clients = await Promise.all(Array.from({ length:6 }, () => connect()))
  clients.forEach((c, i) => c.send('join', { slot:i, name:'Test' + i }))
  await waitFor(() => clients.every(c => c.token))
  assert.equal(new Set(clients.map(c => c.token)).size, 6)
  table.receive({ ...announcement, closed:true })
  const secrets = clients.map((_, i) => 'Message privé ' + i)
  for (let i=0; i<6; i++) {
    const port = PORT.first + i
    table.receive({ type:T.HELLO, slot:i, port, color }, PORT.hello)
    table.receive({ type:T.SETUP }, port)
    table.receive({ type:T.AGENDA, id:7, text:secrets[i], assigned:i===3 }, port)
  }
  await waitFor(() => clients.every(c => c.state.player?.agenda))
  clients.forEach((c, i) => {
    assert.equal(c.state.player.agenda.text, secrets[i])
    const all = JSON.stringify(c.messages)
    for (let j=0; j<6; j++) if (i !== j) {
      assert.equal(all.includes(secrets[j]), false)
      assert.equal(all.includes(clients[j].token), false)
    }
  })
  const guest = await connect()
  assert.equal(guest.state.player, undefined)
  guest.send('join', { name:'Invité', slot:3 })
  await waitFor(() => guest.error)
  assert.match(guest.error, /fermée/)
  clients[3].send('read', { id:7 })
  await waitFor(() => clients[3].state.player.agenda.read)
  clients[3].ws.close()
  await waitFor(() => !table.players.get(3).socket)
  const back = await connect(clients[3].token)
  assert.equal(back.state.player.slot, 3)
  assert.equal(back.state.player.agenda.text, secrets[3])
  assert.equal(back.state.player.agenda.read, true)
  assert.equal(clients[2].state.player.agenda.read, false)
})
