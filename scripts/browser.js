import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import { start } from '../server.js'
import { checkConsole } from './console-check.js'

const app = await start({ port: 0 })
const url = 'http://127.0.0.1:' + app.port
let browser
try {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const executablePath = process.env.CHROMIUM || (!existsSync(chromium.executablePath()) && existsSync(chrome) ? chrome : undefined)
  browser = await chromium.launch({ executablePath })
  const errors = []
  async function visit(width, height) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: true })
    page.setDefaultTimeout(4000)
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    await page.goto(url)
    await page.getByText('Affaire · Quai 17').waitFor()
    await page.evaluate(() => document.fonts.ready)
    return page
  }
  async function check(page, name) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(overflow <= 0, name + ' déborde de ' + overflow)
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png', fullPage: true })
  }
  async function click(page, name) { await page.getByRole('button', { name, exact: true }).click() }
  async function join(page, name) {
    await page.fill('#name', name)
    await page.click('#joinButton')
    await page.getByText('L’équipe se forme').waitFor()
  }
  const a = await visit(375, 812)
  await check(a, 'accueil')
  const b = await visit(1280, 820)
  await check(b, 'bureau')
  for (const [width, height] of [[320, 568],[812,375],[768,1024],[430,932]]) {
    await b.setViewportSize({ width, height })
    await check(b, 'accueil-' + width)
  }
  await b.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  await check(b, 'texte')
  await b.evaluate(() => { document.documentElement.style.fontSize = '' })
  await join(a, 'Camille')
  await join(b, 'Jo')
  await a.getByText('Jo', { exact: true }).waitFor()
  await check(a, 'salon')
  await click(a, 'Lancer l’enquête')
  await click(b, 'Révéler mon objectif')
  await b.getByText(/Garde l’équipe à terre/).waitFor()
  assert.equal(await a.getByText(/Garde l’équipe à terre/).count(), 0)
  await click(b, 'J’ai lu · Masquer')
  await click(a, 'Révéler mon objectif')
  await a.getByText(/Fais partir/).waitFor()
  await click(a, 'Journal')
  await a.getByText('Une corde sèche').waitFor()
  await check(a, 'journal')
  await click(a, 'Partie')
  await check(a, 'confidentiel')
  assert.equal(await a.getByText(/Fais partir/).count(), 0)
  await click(a, 'Révéler mon objectif')
  await click(a, 'J’ai lu · Masquer')
  await a.getByText('Suivre la vedette', { exact: false }).first().waitFor()
  await check(a, 'vote')
  await a.getByRole('button', { name: /Suivre la vedette/ }).click()
  await a.getByText('Décision enregistrée').waitFor()
  await a.reload()
  await a.getByText('Décision enregistrée').waitFor()
  await b.getByRole('button', { name: /Rester sur le quai/ }).click()
  for (const page of [a,b]) await page.getByText('Aucune majorité').waitFor()
  await check(a, 'resultat')
  await click(a, 'Rouvrir le salon')
  await b.getByText('L’équipe se forme').waitFor()
  await click(b, 'Quitter')
  await click(b, 'Quitter ma place')
  await b.locator('#name').waitFor()
  assert.deepEqual(errors, [])
  console.log('Parcours complet à deux joueurs, reprise et tailles d’écran vérifiés.')
  await checkConsole(browser)
} finally {
  await browser?.close()
  await app.close()
}
