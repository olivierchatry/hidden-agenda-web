import { test } from 'node:test'
import assert from 'node:assert/strict'
import { T, Writer, Reader, connectPacket, decode } from '../lib/protocol.js'
import { Table } from '../lib/table.js'
import { Demo } from '../lib/demo.js'

const white = [1, 1, 1, 1]
function fixture() {
  let time = 0
  const sent = []
  const t = new Table((data, port) => sent.push({ r: new Reader(data), port }), () => time)
  t.receive({ type: T.ANNOUNCE, name: 'Salon', slots: Array.from({ length: 6 }, () => ({ color: white, free: true })) })
  function add(slot) {
    const p = t.join('Joueur ' + slot, slot)
    assert.equal(sent.at(-1).port, 8890)
    assert.equal(sent.at(-1).r.type, T.CONNECT)
    t.receive({ type: T.HELLO, port: 8891 + slot, slot, color: white }, 8900)
    assert.equal(sent.at(-1).port, 8891 + slot)
    assert.equal(sent.at(-1).r.type, T.PROFILE)
    t.receive(decode(new Writer(T.SETUP).finish()), 8891 + slot)
    return p
  }
  return { t, add, sent, advance(ms) { time += ms; t.tick() } }
}

test('vecteurs manuels, types décalés et taille totale', () => {
  assert.equal(new Writer(T.HEARTBEAT).finish().toString('hex'), 'e903000008000000')
  const sync = Buffer.from('ee0300000f00000003000000c3a921', 'hex')
  assert.deepEqual(decode(sync), { type: T.SYNC, key: 'é!' })
  assert.deepEqual(new Writer(T.SYNC).str('é!').finish(), sync)
  assert.deepEqual(decode(Buffer.from('eb0300002000000002000000bd22000000040000000200000000000000040000', 'hex')),
    { type: T.HELLO, slot: 2, port: 8893, color: [1, .5, 0, 1] })
  assert.equal(new Writer(T.MOVE).fixed(-.5).finish().toString('hex'), 'd00700000c00000000f8ffff')
})

test('demande de place, quatre mots LE, pseudo UTF-8 et identifiant', () => {
  const id = '112233445566778899AABBCCDDEEFF00'
  const buf = connectPacket({ id, name: 'Léa', slot: 5 })
  assert.equal(buf.subarray(8,24).toString('hex'), '4433221188776655ccbbaa9900ffeedd')
  assert.equal(buf.readUInt32LE(24), 4)
  assert.equal(buf[32], 5)
  assert.equal(buf.subarray(37).toString(), id)
  for (const slot of [6, -1, 2.5, '0']) assert.throws(() => connectPacket({ id, name:'a', slot }))
})

test('les messages incomplets ou non reconnus restent hors de l’état du jeu', () => {
  for (const invalid of [
    Buffer.alloc(0), Buffer.alloc(10), new Writer(T.SYNC).u32(8).byte(0).finish(),
    new Writer(T.ROLE).i32(1).u32(1000).finish(), new Writer(T.STATUS).i32(-1).finish(),
    new Writer(T.SYNC).u32(1).byte(0xff).finish(), new Writer(T.ANNOUNCE).u32(1011).finish(),
    new Writer(T.HELLO).i32(1).u32(8892).finish(), new Writer(5000).finish()
  ]) assert.throws(() => decode(invalid))
})

test('six places distinctes, aucun objectif sur un autre port', () => {
  const { t, add, sent } = fixture()
  const players = Array.from({ length: 6 }, (_, slot) => add(slot))
  assert.throws(() => t.join('Deux', 3))
  assert.throws(() => t.join('Plus', 6))
  const secret = decode(new Writer(T.AGENDA).u32(99).str('Indice').byte(1).i32(45).byte(4).str('Secret').finish())
  t.receive(secret, 8890)
  t.receive(secret, 8896)
  assert.ok(players.slice(0,5).every(p => p.view.agenda == null))
  assert.ok(!JSON.stringify(t.lobby()).includes('Secret'))
  assert.ok(!JSON.stringify(t.lobby()).includes(players[5].id))
  assert.equal(t.act(players[4], { action:'read', id:99 }), false)
  assert.equal(t.act(players[5], { action:'read', id:99 }), true)
  assert.equal(sent.at(-1).port, 8896)
  assert.equal(sent.at(-1).r.type, T.READ)
  assert.equal(sent.at(-1).r.u32(), 99)
  t.receive(secret, 8896)
  assert.equal(sent.at(-1).r.u32(), 99)
  t.receive({ ...secret, id:0 }, 8896)
  assert.equal(players[5].view.agenda, null)
})

test('glissement, arrêt et relâchement indépendants pour deux pointeurs', () => {
  const { t, add, sent } = fixture()
  const red = add(0), blue = add(1)
  function gesture(player, x, y, down, expected) {
    assert.equal(t.act(player, { action:'move', x, y, down }), true)
    const { r, port } = sent.at(-1)
    assert.equal(port, 8891 + player.slot)
    assert.equal(r.type, T.MOVE)
    assert.deepEqual([r.fixed(), r.u32(), r.fixed(), r.fixed(), r.fixed(), r.fixed(), r.i32()],
      [0, Number(down), ...expected])
    assert.equal(r.remaining, 0)
  }
  gesture(red, .2, .4, true, [0,0,0,0,-1])
  gesture(red, .5, .25, true, [360,320,.5,.25,0])
  gesture(blue, .8, .5, true, [0,0,0,0,-1])
  gesture(blue, .75, .5, true, [540,640,.75,.5,0])
  gesture(red, .5, .25, true, [360,320,.5,.25,-1])
  gesture(red, .2, .5, false, [360,320,.5,.25,-1])
  gesture(blue, .75, .5, false, [540,640,.75,.5,-1])
  for (const x of [-.01, 1.1, null, NaN, '0.5'])
    assert.equal(t.act(red, {action:'move', down:true, x, y:0}), false)
})

test('répétition UDP, réponses par identifiant et fermeture des tours', () => {
  const { t, add, sent } = fixture()
  const p = add(0)
  for (const type of [T.ROLE, T.TRUST, T.PREDICTION]) {
    const w = new Writer(type)
    if (type !== T.PREDICTION) w.i32(42)
    w.u32(1).u32(137).str('Piste')
    if (type === T.TRUST) w.color(white)
    else w.str('Titre')
    if (type === T.PREDICTION) w.str('Facile').i32(80).byte(1).i32(42)
    const m = decode(w.finish())
    t.receive(m, 8891)
    const action = { action:'choose', type, round:42, id:137 }
    assert.equal(t.act(p, { ...action, id:0 }), false)
    assert.equal(t.act(p, { ...action, round:1 }), false)
    assert.equal(t.act(p, action), true)
    assert.equal(t.act(p, action), false)
    for (let i=0; i<2; i++) {
      if (i) t.receive(m, 8891)
      assert.equal(sent.at(-1).r.type, type + 1)
      assert.equal(sent.at(-1).r.u32(), 137)
    }
    t.receive({ ...m, options:[] }, 8891)
    t.receive(m, 8891)
    assert.deepEqual(p.view.choices, [])
  }
})

test('profil complet, score, pause et prise de contrôle selon la console', () => {
  const { t, add, sent } = fixture()
  const p = add(2)
  const setup = decode(new Writer(T.SETUP).byte(1).str('Indice').u32(7).str('Objectif')
    .i32(-1).str('').str('').str('').i32(0).i32(0).str('Observer').str('Témoin')
    .byte(1).u32(2).str('Résumé').str('Piste').byte(2).byte(3).str('fr').finish())
  p.view.phase = 'syncing'
  t.receive(setup, 8893)
  assert.equal(p.view.role.title, 'Témoin')
  assert.equal(p.view.agenda.text, 'Objectif')
  assert.equal(t.act(p, { action:'take' }), false)
  const status = decode(new Writer(T.STATUS).i32(2).i32(11).i32(-4).u32(3).fixed(.125)
    .byte(1).str('Indice').byte(1).byte(0).byte(2).byte(1).byte(0)
    .str('Résumé').str('Titre').byte(1).byte(1).byte(1).finish())
  t.receive(status, 8893)
  assert.deepEqual(p.view.status.scores, [11,-4])
  assert.equal(t.act(p, { action:'take' }), true)
  assert.equal(sent.at(-1).r.type, T.TAKEOVER)
  assert.equal(t.act(p, { action:'pause' }), true)
  assert.equal(sent.at(-1).r.type, T.PAUSE)
  assert.equal(sent.at(-1).r.byte(), 1)
})

test('journal dédupliqué et accusés de réception', () => {
  const { t, add, sent } = fixture()
  const p = add(3)
  for (const type of [T.BIO,T.CLUE,T.RIPPLE]) {
    const m = decode(new Writer(type).u32(101).i32(-1).byte(1).u32(100).byte(0)
      .str('Fiche').str('Heure').i32(2).i32(2).str('Début').str('Fin').finish())
    t.receive(m, 8894)
    t.receive(m, 8894)
    assert.equal(sent.at(-1).r.type, type + 1)
    assert.equal(sent.at(-1).r.u32(), 101)
  }
  assert.equal(p.view.journal.length, 3)
  assert.deepEqual(p.view.journal[0].paragraphs, ['Début','Fin'])
  t.receive({ type:T.CLEAR }, 8894)
  assert.equal(sent.at(-1).r.type, T.CLEARED)
  assert.deepEqual(p.view.journal, [])
})

test('maintenance, perte de connexion et reconnexion', () => {
  const { t, add, sent, advance } = fixture()
  const p = add(0)
  advance(1000)
  assert.equal(sent.at(-1).r.type, T.HEARTBEAT)
  t.receive({ type:T.SYNC, key:'test' }, 8891)
  assert.equal(sent.at(-1).r.str(), 'test')
  advance(5600)
  assert.equal(p.view.phase, 'lost')
  assert.equal(t.act(p, { action:'retry' }), true)
  assert.equal(sent.at(-1).r.type, T.CONNECT)
  t.receive({ type:T.HELLO, port:8892, slot:0 }, 8900)
  assert.equal(p.port, null)
})

test('minuteur de démo partagé, abstention et refus après la clôture', () => {
  let time = 0
  const d = new Demo(() => time, 500)
  const a = d.join('A',1), b = d.join('B',2)
  assert.equal(d.act(b, { action:'start' }),false)
  d.act(a, { action:'start' })
  assert.throws(() => d.join('C',0))
  d.act(a, { action:'read', id:1 })
  assert.equal(d.stage,'brief')
  d.act(b, { action:'read', id:1 })
  assert.equal(d.stage,'vote')
  const vote = { action:'choose', type:T.PREDICTION, id:37, round:1 }
  assert.equal(d.act(a,vote),true)
  assert.equal(d.info(b).results,undefined)
  time += 501
  assert.equal(d.act(b,vote),false)
  assert.deepEqual(d.info(a).results.map(x=>x.count), [0,1])
  d.act(a, { action:'reset' })
  assert.equal(b.view.agenda,null)
})
