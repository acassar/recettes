import { onBeforeUnmount, onMounted } from 'vue'

/**
 * Garde l'écran allumé tant que le composant est affiché (là où le navigateur
 * le permet). Le verrou saute quand l'app passe en arrière-plan : on le reprend.
 */
export function useWakeLock(): void {
  let lock: WakeLockSentinel | undefined
  let active = false

  async function request() {
    if (!active || document.visibilityState !== 'visible') return
    try {
      const obtained = await navigator.wakeLock?.request('screen')
      // L'écran a été quitté pendant la demande.
      if (!active) void obtained?.release()
      else lock = obtained
    } catch {
      // Refusé (économie d'énergie…) : l'écran s'éteindra comme d'habitude.
    }
  }

  onMounted(() => {
    active = true
    void request()
    document.addEventListener('visibilitychange', request)
  })
  onBeforeUnmount(() => {
    active = false
    document.removeEventListener('visibilitychange', request)
    void lock?.release()
  })
}
