import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { once } from 'node:events'
import { networkInterfaces } from 'node:os'
import { randomBytes } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'
import { WebSocketServer, WebSocket } from 'ws'
import QRCode from 'qrcode'
import { Demo } from './lib/demo.js'
import { localIPv4, openUdp } from './lib/udp.js'

const files = new Map([
  ['/', ['index.html', 'text/html']], ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']], ['/night.svg', ['night.svg', 'image/svg+xml']],
  ['/quai.webp', ['quai.webp', 'image/webp']],
  ['/texture.svg', ['texture.svg', 'image/svg+xml']], ['/cursor.svg', ['cursor.svg', 'image/svg+xml']],
  ['/title.woff2', ['../node_modules/@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff2', 'font/woff2']],
  ['/body.woff2', ['../node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-400-normal.woff2', 'font/woff2']],
  ['/bold.woff2', ['../node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff2', 'font/woff2']]
])
// Seul l’écran de démarrage optionnel est servi, jamais le contenu de l’APK.
if (existsSync(new URL('./local/splashscreen_portrait.png', import.meta.url)))
  files.set('/title.png', ['../local/splashscreen_portrait.png', 'image/png'])

export async function start({ lan = false, ps4 = false, target, trace = false, port = 4173, consoleLink } = {}) {
  const addresses = Object.values(networkInterfaces()).flat()
    .filter(x => !x.internal && localIPv4(x.address)).map(x => x.address)
  const hosts = new Set(['localhost', '127.0.0.1', ...(lan ? addresses : [])])
  const key = randomBytes(16).toString('hex')
  const link = ps4 ? consoleLink ?? await openUdp({ target, trace }) : null
  const table = link?.table ?? new Demo()
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 2048 })
  let invites = []
  const isHost = req => req.socket.remoteAddress === '127.0.0.1'
  const valid = req => hosts.has(req.headers.host?.split(':')[0]) &&
    (isHost(req) || (lan && localIPv4(req.socket.remoteAddress)))
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")
    if (!valid(req) || req.method !== 'GET') return res.writeHead(403).end()
    if (req.url === '/invite' && isHost(req)) {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(invites))
      return
    }
    const file = files.get(req.url)
    if (!file) return res.writeHead(404).end()
    try {
      const data = await readFile(new URL('./public/' + file[0], import.meta.url))
      res.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8' }).end(data)
    } catch { res.writeHead(500).end() }
  })

  server.on('upgrade', (req, socket, head) => {
    if (!valid(req) || req.url !== '/play' || req.headers.origin !== 'http://' + req.headers.host ||
        sockets.clients.size >= 32) return socket.destroy()
    sockets.handleUpgrade(req, socket, head, ws => sockets.emit('connection', ws, req))
  })

  function update(ws) {
    if (!ws.auth || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > 64000) return
    const state = JSON.stringify({ mode: ps4 ? 'ps4' : 'demo', cover:true, titleArt: files.has('/title.png'), lobby: table.lobby(),
      player: ws.player?.view, demo: table.info?.(ws.player) })
    if (state !== ws.last) {
      ws.last = state
      ws.send(state)
    }
  }
  function refresh() { for (const ws of sockets.clients) update(ws) }

  sockets.on('connection', (ws, req) => {
    ws.on('error', () => ws.terminate())
    ws.alive = true
    ws.on('pong', () => { ws.alive = true })
    let startTime = 0, count = 0
    const report = error => ws.send(JSON.stringify({ error }))
    ws.on('message', (msg, binary) => {
      if (Date.now() - startTime >= 1000) { startTime = Date.now(); count = 0 }
      if (++count > 120 || binary) return ws.close(1008)
      let a
      try { a = JSON.parse(msg) } catch { return ws.close(1007) }
      if (!a || typeof a.action !== 'string') return ws.close(1008)
      if (!ws.auth) {
        if (a.action !== 'open' || (!isHost(req) && a.key !== key)) return ws.close(4003)
        ws.auth = true
        const resumed = [...table.players.values()].find(p => p.token === a.token)
        if (resumed && !resumed.socket) {
          resumed.socket = ws
          resumed.expires = null
          ws.player = resumed
        }
        return update(ws)
      }
      const p = ws.player
      if (a.action === 'join' && !p) {
        try { ws.player = table.join(a.name, a.slot) }
        catch (e) { return report(e.message) }
        ws.player.socket = ws
        ws.send(JSON.stringify({ token: ws.player.token }))
      } else if (p && a.action === 'leave') {
        table.leave(p)
        ws.player = null
        ws.send(JSON.stringify({ token: '' }))
      } else if (p) {
        if (!table.act(p, a) && a.action !== 'move') report('Cette action n’est plus disponible.')
        if (a.action === 'move') return
      }
      refresh()
    })
    ws.on('close', () => {
      if (ws.player) {
        ws.player.socket = null
        ws.player.expires = Date.now() + 20000
      }
    })
  })

  server.listen(port, lan ? '0.0.0.0' : '127.0.0.1')
  try { await once(server, 'listening') } catch (e) { link?.close(); throw e }
  port = server.address().port
  if (lan) for (const ip of addresses) {
    const url = 'http://' + ip + ':' + port + '/#' + key
    invites.push({ url, qr: await QRCode.toDataURL(url, { margin: 3, width: 256 }) })
  }
  const tick = setInterval(() => {
    for (const p of table.players.values()) if (p.expires && Date.now() >= p.expires) table.leave(p)
    table.tick()
    refresh()
  }, 200)
  const keepAlive = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!ws.alive || !ws.auth) { ws.terminate(); continue }
      ws.alive = false
      ws.ping()
    }
  }, 15000)

  return {
    port,
    async close() {
      clearInterval(tick)
      clearInterval(keepAlive)
      for (const ws of sockets.clients) ws.terminate()
      sockets.close()
      link?.close()
      server.close()
      await once(server, 'close')
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const packaged = import.meta.url.endsWith('/relais.mjs')
  const ps4 = (packaged && !args.includes('--demo')) || args.some(a => a === '--ps4' || a.startsWith('--ps4='))
  const lan = packaged || args.includes('--lan')
  const target = args.find(a => a.startsWith('--ps4='))?.slice(6)
  try {
    const app = await start({ lan, ps4, target, trace: args.includes('--trace'), port: Number(process.env.PORT ?? 4173) })
    console.log('Hidden Agenda · ' + (ps4 ? 'Mode console' : 'Démo locale') + ' · http://127.0.0.1:' + app.port)
    if (lan) console.log('Ouvre cette adresse sur cet ordinateur pour afficher le QR code des invités.')
    if (args.includes('--open')) {
      const url = 'http://127.0.0.1:' + app.port + '/'
      const [program,...params] = process.platform === 'win32' ? ['rundll32.exe','url.dll,FileProtocolHandler',url]
        : [process.platform === 'darwin' ? 'open' : 'xdg-open', url]
      const proc = spawn(program, params, { detached:true, stdio:'ignore' })
      proc.on('error', () => console.log('Ouvre manuellement ' + url))
      proc.unref()
    }
  } catch (error) {
    console.error('Démarrage impossible.', error.message)
    process.exitCode = 1
  }
}
