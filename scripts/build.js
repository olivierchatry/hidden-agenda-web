import { build } from 'esbuild'
import { zipSync } from 'fflate'
import { readFile, writeFile, mkdir, readdir, cp, mkdtemp, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'

const stage = await mkdtemp('dist-stage-')
const single = join(stage,'demo')
await mkdir(single)
const files = ['app.js','style.css','texture.svg','night.svg','cursor.svg','quai.webp']
const fonts = {
  'title.woff2':'bebas-neue/files/bebas-neue-latin-400-normal.woff2',
  'body.woff2':'barlow-condensed/files/barlow-condensed-latin-400-normal.woff2',
  'bold.woff2':'barlow-condensed/files/barlow-condensed-latin-600-normal.woff2'
}
const bundle = async (entry, options) => {
  const result = await build({entryPoints:[entry], bundle:true, write:false, format:'esm',
    legalComments:'inline', metafile:true, ...options})
  return result
}
const browser = { platform:'browser', minify:true, target:['safari15.4','chrome100','firefox100'] }
const portal = await bundle('pages/portal.js', browser)
const demo = await bundle('pages/solo.js', browser)
const relay = await bundle('server.js',{platform:'node',target:'node22',
  banner:{js:"import {createRequire} from 'node:module'; const require=createRequire(import.meta.url)"}})
const html = await readFile('public/index.html','utf8')
const zip = {}
const put = (path, data, executable = false) => {
  const attrs = (executable ? 0o100755 : 0o100644) << 16
  zip['Hidden-Agenda/'+path] = [Buffer.from(data),{os:3,attrs:attrs >>> 0}]
}
for (const file of files) {
  const data = await readFile('public/'+file)
  put('public/'+file,data)
  if (file !== 'app.js') await writeFile(join(stage,file),data)
  else await writeFile(join(single,file),data)
}
for (const [file,source] of Object.entries(fonts)) {
  const path = 'node_modules/@fontsource/'+source
  const data = await readFile(path)
  await writeFile(join(stage,file),data)
  put(path,data)
}
const licenses = new Set(['@fontsource/bebas-neue','@fontsource/barlow-condensed'])
for (const result of [portal, demo, relay]) {
  for (const input of Object.keys(result.metafile.inputs)) {
    const m = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(input)
    if (m) licenses.add(m[1])
  }
}
let notices = ''
for (const name of [...licenses].sort()) {
  const dir = 'node_modules/'+name
  const license = (await readdir(dir)).find(n => /^licen[cs]e(\.\w+)?$/i.test(n))
  if (!license) throw new Error('Licence introuvable pour '+name)
  notices += name+'\n'+await readFile(join(dir,license),'utf8')+'\n\n'
}
await writeFile(join(stage,'licences.txt'),notices)
put('licences.txt',notices)
put('public/index.html',html)
put('relais.mjs',relay.outputFiles[0].contents)
put('Lancer.command',`#!/bin/bash
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node > /dev/null; then echo "Installe Node.js 22 ou plus récent depuis nodejs.org"; read -r; exit 1; fi
node relais.mjs --open
read -r -p "Entrée pour fermer"
`,true)
put('Lancer.cmd', ['@echo off','cd /d "%~dp0"','where node >nul 2>nul',
 'if errorlevel 1 (echo Installe Node.js 22 ou plus recent depuis nodejs.org & pause & exit /b 1)',
 'node relais.mjs --open','pause',''].join('\r\n'))
put('LIRE-MOI.txt',`Hidden Agenda · Compagnon non officiel

Un seul relais par partie. Connecter tous les appareils au même réseau privé.
Sur l’ordinateur hôte, installer Node.js 22 ou plus récent depuis https://nodejs.org/
Extraire tout le dossier. Ouvrir Lancer.cmd (Windows) ou Lancer.command (macOS).
Sur Linux ou dans un terminal ouvert dans ce dossier, utiliser node relais.mjs
Une fois le serveur démarré, ouvrir http://127.0.0.1:4173/ sur cet ordinateur.
Cliquer sur Inviter et scanner le QR code avec chaque téléphone ou tablette.
Garder cette fenêtre ouverte pendant la partie. Ctrl+C arrête le relais.
Pour essayer à plusieurs sans console, utiliser node relais.mjs --demo
Ne pas partager les invitations en dehors du groupe ni exposer le relais sur Internet.
Code source et aide sur https://github.com/olivierchatry/hidden-agenda-web
`)
await writeFile(join(stage,'hidden-agenda-relais.zip'),zipSync(zip,{mtime:new Date(2026,0,1)}))
await writeFile(join(stage,'style.css'),(await readFile('public/style.css','utf8')).replaceAll('url(/','url(./'))
await writeFile(join(stage,'portal.js'),portal.outputFiles[0].contents)
await writeFile(join(single,'solo.js'),demo.outputFiles[0].contents)
await writeFile(join(single,'index.html'),html
  .replace('<body>','<body data-single>')
  .replaceAll('href="/','href="../').replace('src="/app.js"','src="./app.js"')
  .replace('<header>','<header><a class="back" href="../">‹ Accueil</a>')
  .replace('Quitter la table ?', 'Quitter la démo ?')
  .replace('Ta place sera libérée sur le relais. Une fois la partie lancée, tu risques de ne plus pouvoir la rejoindre.', 'Ta progression dans la démo sera perdue.'))
for (const file of ['index.html','portal.css']) await cp('pages/'+file,join(stage,file))
await writeFile(join(stage,'.nojekyll'),'')
await rm('dist',{recursive:true,force:true})
await rename(stage,'dist')
console.log('Site et relais autonome disponibles dans dist/')
