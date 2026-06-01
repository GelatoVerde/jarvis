/**
 * Jarvis — Procedural sound effects using Web Audio API
 * No external files needed — all synthesized.
 */

let ctx = null

function getCtx() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)()
  return ctx
}

/** Boot ignition — subtle low thud + soft whoosh */
export function playIgnition() {
  const c = getCtx()
  const now = c.currentTime

  // Soft low thud
  const thud = c.createOscillator()
  const thudGain = c.createGain()
  thud.type = 'sine'
  thud.frequency.setValueAtTime(45, now)
  thud.frequency.exponentialRampToValueAtTime(20, now + 0.4)
  thudGain.gain.setValueAtTime(0.15, now)
  thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.5)
  thud.connect(thudGain).connect(c.destination)
  thud.start(now)
  thud.stop(now + 0.5)
}

/** Subtle notification chime when Jarvis starts speaking */
export function playChime() {
  const c = getCtx()
  const now = c.currentTime

  // Single soft tone
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(880, now)
  gain.gain.setValueAtTime(0.04, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25)
  osc.connect(gain).connect(c.destination)
  osc.start(now)
  osc.stop(now + 0.3)
}

/** Boot startup — barely audible low hum */
export function playBootHum() {
  const c = getCtx()
  const now = c.currentTime

  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(50, now)
  gain.gain.setValueAtTime(0, now)
  gain.gain.linearRampToValueAtTime(0.03, now + 2)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 3.5)
  osc.connect(gain).connect(c.destination)
  osc.start(now)
  osc.stop(now + 3.5)
}

/** Wake word activation ping */
export function playWakeActivation() {
  const c = getCtx()
  const now = c.currentTime

  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(660, now)
  osc.frequency.setValueAtTime(880, now + 0.1)
  gain.gain.setValueAtTime(0.12, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3)
  osc.connect(gain).connect(c.destination)
  osc.start(now)
  osc.stop(now + 0.35)
}
