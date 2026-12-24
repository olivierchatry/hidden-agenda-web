import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
import { Demo } from '../lib/demo.js'
import { start } from '../server.js'

// Même interface que sur la console, avec des états reproductibles, sans UDP.
const formats = [[448,875],[448,931],[360,640],[320,568],[375,667],[412,740],
  [568,320],[740,360],[875,393],[931,448],[768,1024],[1024,768],[1366,820]]
const table = new Demo()
table.info = undefined
const app = await start({ port:0, ps4:true, consoleLink:{ table, close() {} } })
const issues = []

function measure() {
  const rect = el => el.getBoundingClientRect()
  const box = selector => rect(document.querySelector(selector))
  const cx = r => r.x + r.width / 2
  const cy = r => r.y + r.height / 2
  const errors = []
  const check = (ok, field) => { if (!ok) errors.push(field) }
  const aligned = (a,b) => Math.abs(a-b) < 1
  const root = document.documentElement
  check(root.scrollWidth <= innerWidth + 1, 'débordement horizontal')
  const game = box('#game'), nav = box('nav')
  const identity = box('#identity')
  check(identity.right < box('#leave').left && identity.height <= 30, 'identité du joueur')
  if (document.querySelector('#pad')) {
    const pad = box('#pad'), marker = box('.marker'), text = box('.instruction')
    check(marker.width >= 60 && aligned(marker.width,marker.height), 'taille du pointeur')
    check(aligned(cx(pad),cx(marker)) && aligned(cy(pad),cy(marker)), 'centrage du pointeur')
    check(text.top >= marker.bottom + 4 && text.bottom <= pad.bottom, 'consigne')
    check(root.scrollHeight <= innerHeight + 1 && pad.bottom <= innerHeight, 'hauteur du pavé')
    check(innerHeight - pad.bottom <= 24, 'espace perdu')
    check((aligned(pad.left,nav.left) && aligned(pad.right,nav.right) && pad.top > nav.bottom) ||
      (pad.left > nav.right && pad.top >= 0), 'séparation des commandes')
  } else if (!document.querySelector('nav.touch')) {
    check(aligned(game.left,nav.left) && aligned(game.right,nav.right), 'largeur de navigation')
  }
  for (const bar of document.querySelectorAll('nav,.categories')) {
    const buttons = Array.from(bar.querySelectorAll('button:not([hidden])'))
    const rows = new Map()
    for (const b of buttons) {
      const area = rect(b), icon = rect(b.querySelector('svg'))
      const range = document.createRange()
      range.selectNodeContents(b.lastChild)
      const label = range.getBoundingClientRect()
      const row = Math.round(area.y)
      if (!rows.has(row)) rows.set(row, {icon,label})
      const ref = rows.get(row)
      check(area.width >= 44 && area.height >= 44, 'cible tactile')
      check(aligned(cx(area),cx(icon)) && aligned(cx(area),cx(label)), 'centrage des boutons')
      check(aligned(icon.y,ref.icon.y) && aligned(label.y,ref.label.y), 'rangée de boutons')
      check(label.height < parseFloat(getComputedStyle(b).fontSize)*1.7 && label.left >= area.left-1 &&
        label.right <= area.right+1, 'libellé ' + b.textContent)
    }
  }
  return [...new Set(errors)]
}

async function run(engine) {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const executablePath = engine === chromium && !existsSync(engine.executablePath()) && existsSync(chrome) ? chrome : undefined
  const browser = await engine.launch({executablePath})
  try {
    const page = await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:448,height:875}})
    page.setDefaultTimeout(5000)
    page.on('pageerror', e => issues.push(e.message))
    await page.goto('http://127.0.0.1:'+app.port)
    await page.fill('#name','Camille')
    await page.click('#joinButton')
    await page.locator('#pad').waitFor()
    const p = table.players.get(0).view
    const inspect = async (scene, selector) => {
      await page.locator(selector).first().waitFor()
      await page.evaluate(()=>document.fonts.ready)
      for (const [width,height] of formats) {
        await page.setViewportSize({width,height})
        const errors = await page.evaluate(measure)
        if (errors.length) issues.push([engine.name(),scene,width,height,...errors].join(' '))
        if (process.env.SHOTS && [320,568,448,875].includes(width))
          await page.screenshot({path:process.env.SHOTS+'/'+engine.name()+'-'+scene+'-'+width+'x'+height+'.png'})
      }
    }
    Object.assign(p.status,{interaction:false,credits:1,canTake:true,showPause:true,synopsis:'1|Le bateau a disparu.'})
    await inspect('attente','#take:enabled')
    Object.assign(p.status,{interaction:true,hintTitle:'Ton équipier demande',hint:'Quel chemin prendre ?'})
    await inspect('pave','.card')
    p.name = 'Maximilien Dupuy'
    p.status.pause = 1
    await inspect('pause','#pause.resume')
    await page.locator('[data-tab=book]').tap()
    await inspect('journal','.categories')
    await page.locator('[data-tab=play]').tap()
    p.agenda = { id:1, read:true }
    Object.assign(p.status,{interaction:false,agendaStatus:3,showScore:true,scores:[0,50],hintTitle:'',hint:'Regarde la TV',pause:0})
    await inspect('score','.score')
    await page.click('#leave')
    await page.click('#exit [value=leave]')
    await page.locator('#home').waitFor()
    console.log(engine.name(), formats.length, 'formats, 5 vues en partie')
  } finally { await browser.close() }
}

try {
  await run(chromium)
  await run(webkit)
  assert.deepEqual(issues, [])
} finally { await app.close() }
