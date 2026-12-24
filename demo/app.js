const $ = id => document.getElementById(id)
const node = (tag, text, cls) => {
  const el = document.createElement(tag)
  if (text != null) el.textContent = text
  if (cls) el.className = cls
  return el
}
const btn = (label, action, cls) => {
  const el = node('button', label, cls)
  el.type = 'button'
  el.onclick = action
  return el
}
const card = (title, text, cls = 'card') => {
  const el = node('section', null, cls)
  el.append(node('h3', title), node('p', text))
  return el
}
function color(el, rgba) {
  // Les couleurs de place du jeu sont linéaires. L’écran utilise sRGB.
  const rgb = rgba.slice(0, 3).map(n => Math.round(255 * Math.max(0, Math.min(1,
    n <= .0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - .055))))
  el.style.setProperty('--slot', 'rgb(' + rgb.join(',') + ')')
  return el
}
const meta = text => node('p', text, 'meta')
const heading = text => node('h2', text)
let ws, state, selected, tab = 'play', revealed = false, previous, noticeTimer, activePad, bookCategory, playSolo
const single = document.body.hasAttribute('data-single')
const key = single ? '' : location.hash.slice(1) || sessionStorage.getItem('table') || ''
if (!single && location.hash) {
  sessionStorage.setItem('table', key)
  history.replaceState(null, '', '/')
}
function notice(text, permanent = false) {
  clearTimeout(noticeTimer)
  $('notice').textContent = text
  $('notice').hidden = !text
  if (!permanent) noticeTimer = setTimeout(() => { $('notice').hidden = true }, 3400)
}
function send(action, data = {}) {
  if (single) return playSolo({ action, ...data })
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ action, ...data }))
  else notice('Connexion interrompue. Réessaie dans un instant.')
}
function connect() {
  ws = new WebSocket('ws://' + location.host + '/play')
  ws.onopen = () => send('open', { key, token: sessionStorage.getItem('seat') })
  ws.onmessage = ({ data }) => receive(JSON.parse(data))
  ws.onclose = disconnected
}
function receive(next) {
  if (next.error) return notice(next.error)
  if ('token' in next) { sessionStorage.setItem('seat', next.token); return }
  if (!state) notice('')
  const newCard = next.player?.agenda && !next.player.agenda.read &&
    state?.player?.agenda?.id !== next.player.agenda.id
  if (!next.player || state?.player?.agenda?.id !== next.player.agenda?.id) revealed = false
  const newChoice = next.player?.choices.some(c => !state?.player?.choices.some(
    old => old.round === c.round && old.type === c.type))
  const newTurn = next.player?.status.interaction && !state?.player?.status.interaction
  const result = next.player && objectiveFinished(next.player) && !objectiveFinished(state?.player)
  if (newTurn || newCard || newChoice || result || !next.player || !state?.player) {
    tab = 'play'
    revealed = false
    window.scrollTo(0, 0)
  }
  state = next
  render()
}

function disconnected({ code }) {
  revealed = false
  activePad?.()
  $('content').replaceChildren()
  $('joinButton').disabled = true
  $('mode').textContent = 'Hors ligne'
  state = null
  previous = null
  if (code === 4003) return notice('Invitation invalide. Scanne à nouveau le QR code de la table.', true)
  notice('Le relais ne répond plus. Reconnexion en cours…', true)
  setTimeout(connect, 1500)
}

function home() {
  const { lobby, demo } = state
  $('title').classList.toggle('original', Boolean(state.titleArt))
  $('intro').textContent = demo
    ? 'Découvre ton objectif secret et influence le vote de l’équipe.'
    : 'Chaque joueur rejoint la partie depuis son téléphone.'
  $('server').textContent = lobby ? (demo ? 'Affaire · ' : 'Salon · ') + lobby.name : 'Recherche de la console…'
  const slots = lobby?.slots ?? []
  if (!slots[selected]?.free) selected = slots.findIndex(slot => slot.free)
  $('slots').replaceChildren(...slots.map((slot, i) => {
    const button = btn(String(i + 1), () => {
      selected = i
      home()
      $('slots').children[i].focus({ preventScroll: true })
    }, 'slot')
    button.disabled = !slot.free || lobby.closed
    button.setAttribute('aria-label', 'Place ' + (i + 1) + (slot.free ? '' : ' occupée'))
    button.setAttribute('aria-pressed', String(i === selected && !button.disabled))
    return color(button, slot.color)
  }))
  $('joinButton').disabled = !lobby || lobby.closed || selected < 0
  $('help').textContent = !lobby ? 'Vérifie que la console et le relais sont sur le même réseau et que le salon du jeu est ouvert.'
    : lobby.closed ? 'La partie a commencé. Attends la réouverture du salon.'
    : selected < 0 ? 'Toutes les places sont occupées.'
    : single ? 'Démo solo · Sans console · 1 minute'
    : demo ? '1 à 6 joueurs · Sans console · 1 minute'
    : 'Attends que tout le monde soit connecté avant de démarrer sur la TV.'
}

function roster() {
  const list = node('ul', null, 'roster')
  state.lobby.slots.forEach((s, i) => {
    if (s.free) return
    const li = node('li')
    li.append(color(node('span', null, 'dot'), s.color), s.name || 'Place ' + (i + 1))
    if (state.player.slot === i) li.append(' · toi')
    list.append(li)
  })
  return list
}

function showSecret(p) {
  const a = p.agenda
  const el = card('Objectif confidentiel', 'À lire à l’abri des regards.', 'sealed')
  if (revealed) {
    el.classList.add('revealed')
    el.replaceChildren(meta(a.assigned ? 'Objectif secret' : 'Message privé'),
      node('h3', a.text || a.hint || 'Aucun objectif attribué.'))
    if (a.text && a.hint && a.hint !== a.text) el.append(node('p', a.hint))
    if (a.assigned && a.value) el.append(meta(a.value + ' points'))
    el.append(btn(a.read ? 'Masquer' : 'J’ai lu · Masquer', () => {
      revealed = false
      if (!a.read) send('read', { id: a.id })
      render(true)
    }, 'primary'))
  } else el.append(btn('Révéler mon objectif', () => { revealed = true; render(true) }, 'primary'))
  return el
}

function choices(choice) {
  const label = { 1006: 'Ta prédiction', 1014: 'Choisis ton rôle', 1016: 'Ton vote secret' }
  const out = $('content')
  if (!state.demo) {
    out.append(heading(label[choice.type]))
    if (choice.type === 1016) out.append(node('p', 'Suis la consigne sur la TV. Choisis un joueur ou « Aucun ».'))
  }
  for (const o of choice.options) {
    const b = btn(o.title || o.text || 'Choix ' + o.id, () => {
      send('choose', { type: choice.type, round: choice.round, id: o.id })
    }, 'option')
    if (o.title && o.text) b.append(node('small', o.text))
    if (o.color) b.prepend(color(node('span', null, 'dot'), o.color))
    if (o.difficulty || o.value) b.append(meta([o.difficulty, o.value && o.value + ' pts'].filter(Boolean).join(' · ')))
    out.append(b)
  }
}

function demoPlay(p, d) {
  const out = $('content')
  out.append(meta('Quai 17 · ' + (d.stage === 'lobby' ? 'Salon' : 'Dossier ' + String(d.round).padStart(2, '0'))))
  if (d.stage === 'lobby') {
    out.append(heading(single ? 'Au bord du quai' : 'L’équipe se forme'),
      node('p', single ? 'Un bateau quitte le port en pleine nuit. Consulte ton objectif et cherche un indice dans le journal.'
        : 'Un bateau quitte le port en pleine nuit. Rassemble ton équipe avant de lancer l’enquête.'), roster())
    if (d.host) out.append(btn('Lancer l’enquête', () => send('start'), 'primary'))
    else out.append(node('p', 'La première personne arrivée lance la partie.'))
  } else if (d.stage === 'brief') {
    out.append(heading('Chacun son objectif'))
    if (!p.agenda.read) out.append(showSecret(p))
    else out.append(card('Objectif reçu', 'Tu peux le relire dans Privé. Un indice t’attend dans le journal.'))
    out.append(node('p', single ? 'Une fois ta lecture confirmée, tu auras 30 secondes pour te décider.' :
      'Confirmations · ' + d.ready + '/' + d.count + '\nLe vote s’ouvrira quand tout le monde aura lu son objectif.'))
  } else if (d.stage === 'vote') {
    const time = node('span', d.left + ' s')
    time.id = 'countdown'
    const row = node('div', null, 'row')
    row.append(meta('Décision collective'), time)
    out.append(row, heading('La vedette s’éloigne. Que fait l’équipe ?'))
    if (p.choices.length) choices(p.choices[0])
    else out.append(card('Décision enregistrée', 'En attente des autres joueurs.'))
    out.append(node('p', 'Votes · ' + d.ready + '/' + d.count + '\nLe premier choix est définitif.'))
  } else {
    const [a, b] = d.results
    out.append(heading(a.count === b.count ? 'Aucune majorité' : a.count > b.count ? 'En mer' : 'Sur le quai'),
      node('p', a.count === b.count ? 'Le temps de trancher, la vedette disparaît dans le brouillard.'
        : a.count > b.count ? 'La vedette file vers un ancien chantier naval. L’équipe la suit à distance.'
        : 'Sous la grue, une silhouette vous tend une enveloppe et s’éloigne.'))
    for (const result of d.results) out.append(card(result.title, result.count + ' voix'))
    if (d.host) out.append(btn(single ? 'Rejouer' : 'Rouvrir le salon', () => send('reset'), 'primary'))
    else out.append(node('p', 'En attente de la réouverture du salon.'))
  }
}

function pad() {
  const el = node('div')
  const marker = node('span', null, 'marker')
  marker.setAttribute('aria-hidden', 'true')
  el.append(marker, node('span', 'Fais glisser ton doigt pour déplacer le pointeur sur la TV.', 'instruction'))
  el.id = 'pad'
  el.tabIndex = 0
  el.setAttribute('aria-label', 'Zone tactile. Glisse ou utilise les flèches du clavier.')
  let x, y, id, timer, changed = false
  function point(e) {
    const rect = el.getBoundingClientRect()
    x = Math.min(1, Math.max(0, e.clientX / window.innerWidth))
    y = Math.min(1, Math.max(0, e.clientY / window.innerHeight))
    changed = true
    marker.style.left = (e.clientX - rect.left - el.clientLeft) + 'px'
    marker.style.top = (e.clientY - rect.top - el.clientTop) + 'px'
  }
  function move(down) {
    send('move', { down, x, y })
    changed = false
  }
  function stop() {
    if (id == null) return
    clearInterval(timer)
    id = null
    if (changed) move(true)
    move(false)
    el.classList.remove('active')
    activePad = null
  }
  el.onpointerdown = e => {
    if (id != null || e.button !== 0) return
    id = e.pointerId
    el.setPointerCapture(id)
    el.classList.add('active')
    point(e)
    activePad = stop
    move(true)
    timer = setInterval(() => move(true), 1000 / 30)
  }
  el.onpointermove = e => {
    if (e.pointerId !== id) return
    point(e)
  }
  el.onpointerup = el.onpointercancel = el.onlostpointercapture = e => {
    if (e.pointerId === id) { stop(); render(true) }
  }
  el.onkeydown = e => {
    const arrow = { ArrowRight: [12, 0], ArrowLeft: [-12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key]
    if (arrow && id == null && !e.repeat) {
      e.preventDefault()
      x = y = .5
      move(true)
      let step = 0
      id = -1
      activePad = stop
      timer = setInterval(() => {
        x += arrow[0] / 1080
        y += arrow[1] / 1920
        move(true)
        if (++step === 4) stop()
      }, 33)
    }
  }
  return el
}

function objectiveFinished(p) {
  return p?.status.agendaStatus === 3 && p.agenda?.read === true
}

function livePlay(p) {
  const out = $('content'), s = p.status
  if (p.ended) { out.append(heading('Fin de partie')); return }
  if (p.loading) { out.append(heading('Changement de scène…')); return }
  if (p.agenda && !p.agenda.read) { out.append(showSecret(p)); return }
  if (p.choices.length) { choices(p.choices[0]); return }
  if (s.showScore) {
    const score = s.scores.reduce((a,b) => a + b, 0)
    if (objectiveFinished(p)) {
      const line = node('div', null, 'score')
      line.append(meta('Objectif terminé'), heading(score + (score === 1 ? ' point' : ' points')))
      out.append(line)
    } else out.append(meta('Score · ' + score))
  }
  if (s.pause) out.append(heading('Partie en pause'), node('p', s.pause === 2 ? s.hintTitle || 'Un autre joueur a mis la partie en pause.' : 'Appuie sur Reprendre pour continuer.'))
  else {
    if (s.interaction) out.append(meta(s.taken ? 'Tu as le contrôle' : 'À toi de jouer'))
    if (s.hintTitle) out.append(card(s.hintTitle, s.hint))
    else if (s.hint) out.append(node('p', s.hint))
    if (s.interaction === false && !s.hint && !s.hintTitle) out.append(meta('Regarde la TV'))
    // « Continuer » peut être actif à la TV alors que le jeu indique interaction=false.
    out.append(pad())
  }
}

function controls(p, demo) {
  const s = p.status
  const touch = !demo && tab === 'play' && p.phase === 'connected' && !p.ended &&
    !p.loading && !p.choices.length && (!p.agenda || p.agenda.read)
  $('controls').classList.toggle('touch', touch)
  $('pause').hidden = !touch
  $('pause').disabled = (!s.showPause && !s.pause) || s.pause === 2
  $('pause').lastElementChild.textContent = s.pause === 1 ? 'Reprendre' : 'Pause'
  $('pause').classList.toggle('resume', s.pause === 1)
  $('take').hidden = !touch
  $('take').disabled = !s.canTake || !s.credits || Boolean(s.pause)
  $('take').dataset.credits = s.credits ?? 0
  $('take').setAttribute('aria-label', 'Prendre le contrôle, ' + (s.credits ?? 0) + ' crédits')
  for (const b of document.querySelectorAll('nav [data-tab]')) {
    b.hidden = touch && b.dataset.tab === 'play'
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page')
    else b.removeAttribute('aria-current')
    b.classList.toggle('new', b.dataset.tab === 'private' && p.agenda && !p.agenda.read)
  }
}

const categories = [
  [0, 'Résumé', 'M5 3h14v18H5zM8 8h8M8 12h8M8 16h6'],
  [1018, 'Portraits', 'M8 8a4 4 0 1 0 8 0 4 4 0 0 0-8 0M4 21q0-7 8-7t8 7'],
  [1020, 'Effets', 'M12 2Q5 10 12 11Q19 10 12 2ZM7 11Q1 15 12 15Q23 15 17 11M4 14Q-3 20 12 20Q27 20 20 14'],
  [1022, 'Indices', 'M3 10a7 7 0 1 0 14 0 7 7 0 0 0-14 0M15 15l6 6']
]

function journal(p) {
  const out = $('content')
  out.append(heading('Journal d’enquête'))
  const available = new Set(p.journal.map(entry => entry.type))
  if (p.status.synopsis) available.add(0)
  if (!available.has(bookCategory)) bookCategory = categories.find(([id]) => available.has(id))?.[0]
  const tabs = node('div', null, 'categories')
  for (const [id, label, shape] of categories) {
    const b = btn(label, () => { bookCategory = id; render(true) })
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    const path = document.createElementNS(svg.namespaceURI, 'path')
    path.setAttribute('d', shape)
    svg.append(path)
    b.prepend(svg)
    b.disabled = !available.has(id)
    b.setAttribute('aria-pressed', String(bookCategory === id))
    tabs.append(b)
  }
  out.append(tabs)
  if (bookCategory === 0) {
    const fields = p.status.synopsis.split('|')
    const lines = fields.length === 1 ? fields : fields.filter((_, i) => i % 2)
    out.append(card('Résumé', lines.join('\n')))
  }
  if (!p.status.synopsis && !p.journal.length) out.append(node('p', 'Les indices et les événements apparaîtront ici au fil de l’enquête.'))
  for (const entry of p.journal) {
    if (entry.type !== bookCategory) continue
    const item = card(entry.title, [entry.subtitle, ...entry.paragraphs].filter(Boolean).join('\n\n'))
    item.prepend(meta({ 1018: 'Portrait', 1020: 'Conséquence', 1022: 'Indice' }[entry.type]))
    out.append(item)
  }
}

function privateView(p) {
  const out = $('content')
  out.append(heading('Ton dossier privé'))
  if (objectiveFinished(p)) out.append(meta('Objectif terminé'))
  else if (p.agenda) out.append(showSecret(p))
  else if (!p.role && !p.prediction && !p.trust) out.append(node('p', 'Tes informations privées apparaîtront ici.'))
  for (const [o, title] of [[p.role,'Rôle'], [p.prediction, state.demo ? 'Décision' : 'Prédiction'], [p.trust,'Vote secret']]) {
    if (o) out.append(card(title, [o.title, o.text].filter(Boolean).join('\n')))
  }
}

function render(force = false) {
  if (!state) return
  const { player: p, demo } = state
  $('home').hidden = Boolean(p)
  $('game').hidden = !p
  $('brand').hidden = !p
  $('mode').textContent = single ? 'Démo solo' : demo ? 'Démo locale' : state.lobby ? 'Mode console' : 'Recherche'
  document.body.classList.toggle('playing', Boolean(p))
  document.body.classList.toggle('cinema', !p && (single || state.cover))
  if (!p) {
    bookCategory = undefined
    activePad?.()
    $('content').replaceChildren()
    $('identity').textContent = ''
    previous = null
    home()
    return
  }
  if ($('countdown') && demo) $('countdown').textContent = demo.left + ' s'
  const signature = JSON.stringify([tab, p, demo && { ...demo, left: 0 }, demo?.stage === 'lobby' && state.lobby])
  if (!force && previous === signature) return
  if (activePad && tab === 'play' && !p.choices.length && !p.loading && !p.status.pause &&
      p.phase === 'connected' && !p.ended && (!p.agenda || p.agenda.read)) return
  activePad?.()
  previous = signature
  $('identity').replaceChildren(node('span', p.name), '· ' + (p.slot + 1))
  color($('identity'), p.color)
  color($('game'), p.color)
  const out = $('content')
  out.replaceChildren()
  controls(p, demo)
  if (p.phase === 'lost') out.append(heading('Console injoignable'), node('p', 'Vérifie le Wi-Fi et le salon sur la TV.'), btn('Réessayer', () => send('retry'), 'primary'))
  else if (p.phase !== 'connected') out.append(heading(p.phase === 'connecting' ? 'Connexion à la console…' : 'Synchronisation…'))
  else if (tab === 'book') journal(p)
  else if (tab === 'private') privateView(p)
  else if (demo) demoPlay(p, demo)
  else livePlay(p)
}

$('join').onsubmit = e => {
  e.preventDefault()
  send('join', { slot: selected, name: $('name').value })
}
$('leave').onclick = () => { $('exit').returnValue = ''; $('exit').showModal() }
$('exit').onclose = () => { if ($('exit').returnValue === 'leave') send('leave') }
$('pause').onclick = () => send('pause')
$('take').onclick = () => send('take')
for (const b of document.querySelectorAll('nav [data-tab]')) {
  b.onclick = () => { tab = b.dataset.tab; revealed = false; render(true); window.scrollTo(0, 0) }
}
function conceal() {
  activePad?.()
  if (revealed || tab === 'private') {
    tab = 'play'
    revealed = false
    render(true)
  }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) conceal() })
window.addEventListener('pagehide', conceal)
$('invite').onclick = () => { conceal(); $('share').showModal() }
if (!single && ['127.0.0.1','localhost'].includes(location.hostname)) {
  fetch('/invite').then(r => r.json()).then(links => {
    for (const link of links) {
      const img = new Image()
      img.src = link.qr
      img.alt = 'QR code pour rejoindre la table'
      $('codes').append(img, node('small', link.url))
      $('invite').hidden = false
    }
  }).catch(() => notice('Invitations indisponibles.'))
}
if (single) {
  const { solo } = await import('./solo.js')
  playSolo = solo(receive)
} else connect()
