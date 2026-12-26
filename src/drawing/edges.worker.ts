import { findEdges } from './edges'

self.onmessage = (e: MessageEvent<{ rgba: Uint8ClampedArray; w: number; h: number; detail: number }>) => {
  const { rgba, w, h, detail } = e.data
  self.postMessage(findEdges(rgba, w, h, detail))
}
