import { Demo } from '../lib/demo.js'

// Même scénario et même horloge que le mode partagé, dans cet onglet seulement.
export function solo(receive) {
  const table = new Demo()
  let player, last
  function update() {
    table.tick()
    const json = JSON.stringify({ mode:'demo', lobby:table.lobby(), player:player?.view, demo:table.info(player) })
    if (json !== last) {
      last = json
      receive(JSON.parse(json))
    }
  }
  update()
  setInterval(() => { if (table.stage === 'vote') update() }, 200)
  document.addEventListener('visibilitychange', update)
  return action => {
    try {
      if (action.action === 'join' && !player) player = table.join(action.name, action.slot)
      else if (action.action === 'leave' && player) {
        table.leave(player)
        player = undefined
      } else if (player) table.act(player, action)
      update()
    } catch (e) { receive({ error:e.message }) }
  }
}
