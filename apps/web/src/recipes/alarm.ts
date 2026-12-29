/** Sonnerie des minuteurs : trois bips, répétés jusqu'à l'arrêt (2 minutes au plus). */
let context: AudioContext | undefined
let repeat: ReturnType<typeof setInterval> | undefined
let silence: ReturnType<typeof setTimeout> | undefined

/**
 * Tant qu'un minuteur existe, chaque contact avec la page réveille le son : il
 * est perdu si la page a été rechargée, ou coupé pendant que l'app dormait.
 * Un `click`, et pas `pointerdown` : au doigt, seul lui autorise le son.
 */
export function armAlarm(armed: boolean): void {
  for (const event of ['click', 'keydown']) {
    if (armed) document.addEventListener(event, unlockAlarm, { capture: true })
    else document.removeEventListener(event, unlockAlarm, { capture: true })
  }
}

/**
 * Prépare le son. Les navigateurs le bloquent tant qu'on n'a pas touché la
 * page : à appeler depuis un clic, bien avant la sonnerie.
 */
export function unlockAlarm(): void {
  try {
    context ??= new AudioContext()
    if (context.state !== 'running') void context.resume().catch(() => undefined)
  } catch {
    // Pas de son sur cet appareil : le minuteur reste visible (et vibre).
  }
}

function beep() {
  navigator.vibrate?.([200, 100, 200, 100, 200])
  if (!context || context.state !== 'running') return
  for (const [i, frequency] of [880, 880, 1175].entries()) {
    const at = context.currentTime + i * 0.22
    const tone = context.createOscillator()
    const volume = context.createGain()
    tone.frequency.value = frequency
    volume.gain.setValueAtTime(0.0001, at)
    volume.gain.exponentialRampToValueAtTime(0.4, at + 0.02)
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.18)
    tone.connect(volume).connect(context.destination)
    tone.start(at)
    tone.stop(at + 0.2)
  }
}

export function startAlarm(): void {
  stopAlarm()
  beep()
  repeat = setInterval(beep, 1600)
  silence = setTimeout(stopAlarm, 120_000)
}

export function stopAlarm(): void {
  clearInterval(repeat)
  clearTimeout(silence)
}
