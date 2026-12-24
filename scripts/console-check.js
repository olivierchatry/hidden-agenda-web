import assert from 'node:assert/strict'
import { createSocket } from 'node:dgram'
import { once } from 'node:events'
import { start } from '../server.js'
import { openUdp } from '../lib/udp.js'
import { T, Reader, Writer } from '../lib/protocol.js'

// Miniature du dialogue réseau. Les deux côtés restent sur la boucle locale.
export async function checkConsole(browser) {
  const local = '127.0.0.1'
  const sockets = []
  const loopbackPorts = new Map()
  const received = []
  const errors = []
  let app, link
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true })
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(3500)
  async function socket(port) {
    const s = createSocket('udp4')
    sockets.push(s)
    s.bind(0, local)
    await once(s, 'listening')
    loopbackPorts.set(port, s.address().port)
    return s
  }
  try {
    const server = await socket(8890)
    const hello = await socket(8900)
    const player = await socket(8891)
    link = await openUdp({ bind: local, loopbackPorts, listenPorts: { first:0, client:0, announcement:0 } })
    app = await start({ ps4:true, consoleLink:link, port:0 })
    const color = [1, .2, .5, 1]
    const emit = w => player.send(w.finish(), link.clientPort, local)
    const status = ({ interaction = false, hint = '', title = '', pause = 0, taken = false, score } = {}) =>
      emit(new Writer(T.STATUS).i32(4).i32(0).i32(0).i32(score ?? 0).i32(0)
        .u32(taken ? 0 : 1).fixed(0).byte(Number(interaction)).str(hint)
        .byte(Number(interaction)).byte(Number(taken)).byte(score == null ? 0 : 3).byte(0).byte(pause)
        .str('1|Résumé de test').str(title).byte(0).byte(Number(score != null)).byte(1))
    server.on('message', data => {
      if (new Reader(data).type === T.CONNECT)
        hello.send(new Writer(T.HELLO).i32(0).u32(8891).color(color).finish(), link.clientPort, local)
    })
    player.on('message', data => {
      const r = new Reader(data)
      received.push(r)
      if (r.type === T.PROFILE) emit(new Writer(T.SETUP))
      if (r.type === T.PAUSE) {
        emit(new Writer(T.PAUSED))
        status({ pause:r.byte() })
      }
      if (r.type === T.TAKEOVER) status({ interaction:true, taken:true })
      if (r.type === T.CHOOSE_ROLE) emit(new Writer(T.AGENDA).u32(5).str('').byte(1).i32(100).byte(0).str('Objectif de test'))
      if (r.type === T.READ) emit(new Writer(T.CLUE).u32(41).i32(1).byte(1).u32(31).byte(0)
        .str('Carnet').str('').i32(0).i32(1).str('Indice de test'))
    })
    await page.goto('http://127.0.0.1:' + app.port)
    await page.getByText('Recherche de la console…').waitFor()
    const ad = new Writer(T.ANNOUNCE).u32(1012).str('Console fictive').str('Test').byte(6)
    for (let i=0; i<6; i++) ad.color(color).byte(1).str('').str('')
    hello.send(ad.byte(0).finish(), link.announcementPort, local)
    await page.getByText('Salon · Console fictive').waitFor()
    await page.fill('#name', 'Nora')
    await page.click('#joinButton')
    await page.locator('#pad').waitFor()
    await page.locator('#pad').tap()
    status({ pause:2, title:'BLEU a mis la partie en pause.' })
    await page.getByText('BLEU a mis la partie en pause.').waitFor()
    assert.ok(await page.locator('#pause').isDisabled())
    status()
    await page.getByText('Regarde la TV').waitFor()
    await page.click('#pause')
    await page.getByText('Reprendre', {exact:true}).click()
    await page.getByText('Regarde la TV').waitFor()
    // Écran « Continuer » observé en mode Rivalité avec interaction=false.
    status({ hint:'Regarder le téléviseur' })
    await page.getByText('Regarder le téléviseur').waitFor()
    await page.locator('#pad').press('ArrowUp')
    for (let i=0; i<50 && received.filter(r => r.type === T.MOVE && !r.data.readUInt32LE(12)).length < 2; i++)
      await new Promise(resolve => setTimeout(resolve, 20))
    assert.ok(received.some(r => r.type === T.MOVE && r.data.readInt32LE(32) === 0))
    const dragStart = received.length
    await page.getByRole('button', {name:'Journal'}).click()
    await page.getByText('Résumé de test').waitFor()
    status({ interaction:true, title:'Ton équipier demande', hint:'Quel chemin prendre ?' })
    await page.getByText('Quel chemin prendre ?').waitFor()
    await page.locator('#pad').waitFor()
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS + '/pave.png',fullPage:true})
    await page.click('#take')
    await page.getByText('Tu as le contrôle').waitFor()
    assert.ok(await page.locator('#take').isDisabled())
    const box = await page.locator('#pad').boundingBox()
    await page.mouse.move(box.x + 100, box.y + 165)
    await page.mouse.down()
    const x = Math.round(box.x + 160), y = Math.round(box.y + 65)
    await page.mouse.move(x, y, {steps:10})
    const marker = await page.locator('#pad.active .marker').boundingBox()
    assert.ok(Math.abs(marker.x + marker.width / 2 - x) < .1)
    assert.ok(Math.abs(marker.y + marker.height / 2 - y) < .1)
    await page.mouse.up()
    emit(new Writer(T.ROLE).i32(8).u32(1).u32(912).str('Description').str('Observateur'))
    await page.getByRole('button', { name:/Observateur/ }).click()
    await page.getByText('Révéler mon objectif').click()
    await page.getByText('Objectif de test').waitFor()
    await page.getByText('J’ai lu · Masquer').click()
    await page.getByText('Journal', { exact:true }).click()
    await page.getByRole('button', { name:'Indices' }).click()
    await page.getByText('Indice de test').waitFor()
    emit(new Writer(T.TRUST).i32(1).u32(2)
      .u32(0xffffffff).str('AUCUN').color([1,1,1,1])
      .u32(1).str('BLEU').color([0,.34,.93,1]))
    await page.getByText('Ton vote secret').waitFor()
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS + '/vote-prive.png',fullPage:true})
    await page.getByRole('button', { name:'AUCUN', exact:true }).click()
    await page.getByText('Tu as le contrôle').waitFor()
    await page.getByRole('button', {name:'Privé', exact:true}).click()
    await page.getByText('AUCUN', { exact:true }).waitFor()
    assert.equal(received.find(r => r.type === T.TRUST_PLAYER).u32(), 0xffffffff)
    for (const score of [0,50]) {
      status({ score, hint:'Regarder le téléviseur', taken:true })
      await page.getByText('Objectif terminé').waitFor()
      await page.getByText(score + ' points',{ exact:true }).waitFor()
      await page.locator('#pad').waitFor()
    }
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS + '/score.png',fullPage:true})
    await page.getByRole('button', {name:'Privé', exact:true}).click()
    await page.getByText('Ton dossier privé').waitFor()
    assert.equal(await page.getByText('Révéler mon objectif').count(), 0)
    assert.equal(received.find(r => r.type === T.CHOOSE_ROLE).u32(), 912)
    assert.equal(received.find(r => r.type === T.READ).u32(), 5)
    assert.equal(received.find(r => r.type === T.CLUE + 1).u32(), 41)
    const touches = received.slice(dragStart).filter(r => r.type === T.MOVE).map(r => {
      r.fixed()
      const down = r.u32()
      r.fixed(); r.fixed()
      return { down, x:r.fixed(), y:r.fixed(), finger:r.i32() }
    })
    assert.equal(touches[0].down, 1)
    assert.equal(touches.at(-1).down, 0)
    const path = touches.filter(m => m.finger === 0)
    assert.ok(path.length >= 2 && path[0].x < path.at(-1).x && path[0].y > path.at(-1).y)
    assert.equal(received.filter(r => r.type === T.TAKEOVER).length, 1)
    assert.deepEqual(errors, [])
    console.log('Navigateur → WebSocket → UDP et retour vérifiés avec console simulée.')
  } finally {
    await page.close()
    if (app) await app.close()
    else link?.close()
    for (const s of sockets) s.close()
  }
}
