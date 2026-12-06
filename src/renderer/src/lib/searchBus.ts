import type { SearchEvent } from '@shared/types'

type Listener = (event: SearchEvent) => void

const listeners = new Set<Listener>()
let initialized = false

function ensureInitialized(): void {
  if (initialized) return
  initialized = true
  window.desktop.onSearchEvent((event) => {
    for (const listener of listeners) {
      try {
        listener(event)
      } catch (error) {
        console.error('Search event listener failed', error)
      }
    }
  })
}

export function subscribeSearchEvents(listener: Listener): () => void {
  ensureInitialized()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
