import { findRegions } from './regions'

self.onmessage = (e: MessageEvent<{ alpha: Uint8Array; w: number; h: number }>) => {
  const { alpha, w, h } = e.data
  self.postMessage(findRegions(alpha, w, h))
}
