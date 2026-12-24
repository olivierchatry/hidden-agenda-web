import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { unzipSync } from 'fflate'
import QRCode from 'qrcode'

const prod = process.env.PAGES_URL
const mobile = [[320,568],[375,812],[430,932],[768,1024],[820,1180],[1024,768],[844,390],[1366,820],[1920,1080]]
const prefix = '/hidden-agenda-web/'
const mimes = { css:'text/css',html:'text/html',js:'text/javascript',svg:'image/svg+xml',woff2:'font/woff2',webp:'image/webp',zip:'application/zip' }
const server = createServer(async(req,res) => {
  const name = req.url.slice(prefix.length) + (req.url.endsWith('/') ? 'index.html' : '')
  if (!req.url.startsWith(prefix) || !/^(demo\/)?[a-z0-9.-]+$/.test(name)) return res.writeHead(404).end()
  try {
    const data = await readFile('dist/'+name)
    res.writeHead(200,{'Content-Type':mimes[name.split('.').pop()]}).end(data)
  } catch { res.writeHead(404).end() }
})
if (!prod) {
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
}
const url = prod || 'http://127.0.0.1:'+server.address().port+prefix
const dir = await mkdtemp(join(tmpdir(),'agenda-check-'))
let browser,relay
try {
  const zip = await fetch(url+'hidden-agenda-relais.zip')
  assert.ok(zip.ok)
  const data = Buffer.from(await zip.arrayBuffer())
  assert.ok(data.equals(await readFile('dist/hidden-agenda-relais.zip')), 'Le fichier publié diffère de la version compilée')
  for (const [file,bytes] of Object.entries(unzipSync(data))) {
    assert.ok(/^Hidden-Agenda\/[\w@./-]+$/.test(file) && !file.includes('..') && !file.includes('local/'))
    await mkdir(join(dir,file,'..'),{recursive:true})
    await writeFile(join(dir,file),bytes)
  }
  relay = spawn(process.execPath,['relais.mjs','--demo'],{cwd:join(dir,'Hidden-Agenda'),env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit']})
  const [line] = await Promise.race([once(relay.stdout,'data'),once(relay,'exit').then(()=>{throw Error('Relais arrêté')})])
  const local = line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
  assert.ok(local)
  console.log('Relais extrait, démarrage indépendant vérifié')
  for (const engine of [chromium,webkit]) {
    if (engine === webkit && !existsSync(engine.executablePath())) {console.warn('WebKit absent'); continue}
    const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    const executablePath = engine === chromium && !existsSync(engine.executablePath()) && existsSync(chrome) ? chrome : undefined
    browser = await engine.launch({executablePath})
    const page = await browser.newPage({ viewport:{width:375,height:812},hasTouch:true, reducedMotion:'reduce' })
    const errors = []
    page.on('pageerror',e=>errors.push(e.message))
    page.on('response', r=>{if (r.status()>=400) errors.push(r.status()+' '+r.url())})
    page.setDefaultTimeout(5000)
    const check = async(name, w=375) => {
      await page.evaluate(()=>document.fonts.ready)
      const width = await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
      assert.ok(width<=1, name+' '+w+' dépasse de '+width)
      if (process.env.SHOTS && [320,375,768,844,1366].includes(w)) await page.screenshot({path:join(process.env.SHOTS,name+'-'+w+'.png'),fullPage:true})
    }
    await page.goto(local)
    await page.getByText('Affaire · Quai 17').waitFor()
    await page.click('#invite')
    await page.locator('#codes img').first().waitFor()
    await page.locator('#share button').click()
    await page.fill('#name','Test')
    await page.click('#joinButton')
    await page.getByText('L’équipe se forme').waitFor()
    await page.goto(url)
    for (const [width,height] of mobile) {
      await page.setViewportSize({width,height})
      await check('site',width)
      await page.click('#host')
      assert.ok(await page.locator('#setup').evaluate(d => d.scrollWidth <= d.clientWidth + 1))
      await page.locator('#setup .close').click()
    }
    await page.setViewportSize({width:375,height:812})
    await page.click('#guide')
    await page.locator('#helpDialog [data-host]').click()
    await page.locator('#setup .close').click()
    await page.click('#joinParty')
    await page.fill('#address','https://example.com/')
    await page.locator('#link button').click()
    await page.locator('#invalid').waitFor()
    if (engine===chromium) {
      const sample = 'http://192.168.10.2:4173/#'+'a'.repeat(32)
      await page.evaluate(async src=>{
        const i = new Image()
        i.src = src
        await i.decode()
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = i.width
        const ctx = canvas.getContext('2d')
        Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia: async()=>{
          const stream = canvas.captureStream(10)
          setTimeout(()=>ctx.drawImage(i,0,0),100)
          return stream
        }}})
      },await QRCode.toDataURL(sample,{width:360}))
      await page.click('#scan')
      await page.getByText(/Salon trouvé/).waitFor()
      assert.equal(await page.inputValue('#address'),sample)
      assert.equal(await page.locator('#camera').evaluate(v=>v.srcObject),null)
    }
    await page.locator('#connect .close').click()
    await page.click('a.demo')
    await page.getByText('Affaire · Quai 17').waitFor()
    for (const [width,height] of mobile) {
      await page.setViewportSize({width,height})
      await check('solo',width)
    }
    await page.setViewportSize({width:375,height:812})
    await page.fill('#name','Test')
    await page.click('#joinButton')
    await page.getByText('Lancer l’enquête').click()
    await page.getByText('Journal',{exact:true}).click()
    await page.getByText('Une corde sèche').waitFor()
    await page.getByText('Partie',{exact:true}).click()
    await page.getByText('Révéler mon objectif').click()
    await page.getByText('J’ai lu · Masquer').click()
    await page.locator('.option').first().click()
    await page.getByText('En mer',{exact:true}).waitFor()
    await page.getByText('Rejouer').click()
    await page.getByText('Lancer l’enquête').waitFor()
    await page.click('.back')
    await page.locator('#joinParty').waitFor()
    assert.deepEqual(errors,[])
    console.log(engine.name(), '9 formats, invitation, hébergement, démo et retour validés')
    await browser.close()
  }
} finally {
  await browser?.close()
  relay?.kill()
  server.close()
  await rm(dir,{recursive:true,force:true})
}
