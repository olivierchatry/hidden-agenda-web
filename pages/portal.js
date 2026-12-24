import jsQR from 'jsqr'

const $ = id => document.getElementById(id)
function show(id) {
  document.querySelector('dialog[open]')?.close()
  $(id).showModal()
}
$('guide').onclick = () => show('helpDialog')
$('host').onclick = () => show('setup')
$('joinParty').onclick = () => show('connect')
for (const el of document.querySelectorAll('[data-host]')) el.onclick = () => show('setup')

function invitation(value) {
  const match = /^http:\/\/((?:\d{1,3}\.){3}\d{1,3})(?::([1-9]\d{0,4}))?\/#([a-f\d]{32})$/i.exec(value.trim())
  if (!match) return null
  const octets = match[1].split('.').map(Number)
  const [a,b] = octets
  if (octets.some(n => n > 255) || octets.join('.') !== match[1] || Number(match[2]) > 65535) return null
  if (a !== 10 && !(a === 192 && b === 168) && !(a === 172 && b >= 16 && b <= 31)) return null
  return match[0]
}

function message(id, text = '') {
  $(id).textContent = text
  $(id).hidden = !text
}
$('link').onsubmit = e => {
  e.preventDefault()
  const url = invitation($('address').value)
  if (!url) return message('invalid', 'Lien incomplet. Copie toute l’invitation affichée par le relais, y compris le code après le signe #.')
  stop()
  location.assign(url)
}

let stream, timer, request = 0
function stop() {
  request++
  clearTimeout(timer)
  stream?.getTracks().forEach(t => t.stop())
  stream = null
  $('camera').srcObject = null
  $('camera').hidden = true
  $('scan').textContent = 'Scanner le QR code'
  message('cameraStatus')
}
$('connect').onclose = () => {
  stop()
  $('address').value = ''
  message('invalid')
}
window.addEventListener('pagehide', stop)
document.addEventListener('visibilitychange', () => { if (document.hidden) stop() })
$('scan').onclick = async () => {
  if (stream) return stop()
  const epoch = ++request
  const video = $('camera')
  message('invalid')
  try {
    const current = await navigator.mediaDevices.getUserMedia({video:{ facingMode:'environment' }, audio:false})
    if (epoch !== request) { current.getTracks().forEach(t => t.stop()); return }
    stream = current
    video.srcObject = current
    video.hidden = false
    $('scan').textContent = 'Arrêter la caméra'
    await video.play()
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d',{ willReadFrequently:true })
    function scan() {
      if (epoch !== request) return
      if (video.readyState >= 2 && video.videoWidth) {
        const ratio = Math.min(1,800/Math.max(video.videoWidth,video.videoHeight))
        const w = canvas.width = Math.round(video.videoWidth*ratio)
        const h = canvas.height = Math.round(video.videoHeight*ratio)
        ctx.drawImage(video,0,0,w,h)
        const code = jsQR(ctx.getImageData(0,0,w,h).data,w,h)
        if (code) {
          const url = invitation(code.data)
          if (url) {
            stop()
            $('address').value = url
            message('cameraStatus', 'Salon trouvé sur ' + new URL(url).host + '. Vérifie cette adresse avant de l’ouvrir.')
            $('link').querySelector('button').focus()
            return
          }
          message('cameraStatus', 'Ce code ne correspond pas à une invitation du relais.')
        }
      }
      timer = setTimeout(scan,160)
    }
    scan()
  } catch {
    if (epoch !== request) return
    stop()
    message('cameraStatus','Caméra indisponible. Utilise l’appareil photo du téléphone ou colle le lien ci-dessous.')
  }
}
