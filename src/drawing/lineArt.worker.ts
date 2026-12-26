import * as ort from 'onnxruntime-web/wasm'
import { findEdges } from './edges'

const MODEL_URL =
  'https://huggingface.co/rocca/informative-drawings-line-art-onnx/resolve/main/model.onnx'
const MODEL_SIDE = 768 // lower to 512 if phones are slow or crash

ort.env.wasm.numThreads = 1 // no cross-origin isolation headers needed

interface Request {
  id: number
  rgba: Uint8ClampedArray<ArrayBuffer>
  w: number
  h: number
  detail: number
}

// The page makes a new worker for each crop, so one result is enough to keep.
let grey: Promise<Uint8ClampedArray> | undefined

async function loadModel() {
  // The cache is missing on plain http (testing on a phone) and can fail when storage is full.
  const cache = await globalThis.caches?.open('lineart-v1').catch(() => undefined)
  let res = await cache?.match(MODEL_URL)
  if (!res) {
    res = await fetch(MODEL_URL)
    if (!res.ok) throw new Error(`Model download failed: ${res.status}`)
    await cache?.put(MODEL_URL, res.clone()).catch(() => {})
  }
  return ort.InferenceSession.create(await res.arrayBuffer())
}

function context(w: number, h: number) {
  return new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
}

/** Runs the model once and returns its grey drawing at page size. */
async function runModel({ rgba, w, h }: Request) {
  const page = context(w, h)
  page.putImageData(new ImageData(rgba, w, h), 0, 0)

  const k = Math.min(1, MODEL_SIDE / Math.max(w, h))
  const mw = Math.round((w * k) / 4) * 4
  const mh = Math.round((h * k) / 4) * 4
  const small = context(mw, mh)
  small.drawImage(page.canvas, 0, 0, mw, mh)
  const pixels = small.getImageData(0, 0, mw, mh).data

  const n = mw * mh
  const input = new Float32Array(n * 3)
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++) input[c * n + i] = pixels[i * 4 + c] / 255

  const model = await loadModel()
  const { output } = await model.run({ input: new ort.Tensor('float32', input, [1, 3, mh, mw]) })
  const values = output.data as Float32Array
  const [, , oh, ow] = output.dims

  const image = new ImageData(ow, oh)
  for (let i = 0; i < ow * oh; i++) image.data.set([values[i] * 255, values[i] * 255, values[i] * 255, 255], i * 4)
  await model.release()

  const drawn = context(ow, oh)
  drawn.putImageData(image, 0, 0)
  page.drawImage(drawn.canvas, 0, 0, w, h) // scale up before thresholding for smooth edges
  const full = page.getImageData(0, 0, w, h).data
  return Uint8ClampedArray.from({ length: w * h }, (_, i) => full[i * 4])
}

/** Same output format as findEdges: 2 = keep this pixel. */
function toLines(values: Uint8ClampedArray, w: number, h: number, detail: number) {
  const limit = 100 + detail * 120 // more detail keeps fainter lines
  const lines = Uint8Array.from(values, (v) => (v < limit ? 2 : 0))

  // Drop specks.
  const minSize = Math.round(60 - detail * 50)
  const seen = new Uint8Array(lines.length)
  const around = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]
  for (let start = 0; start < lines.length; start++) {
    if (!lines[start] || seen[start]) continue
    seen[start] = 1
    const blob = [start]
    for (let head = 0; head < blob.length; head++)
      for (const d of around) {
        const j = blob[head] + d
        if (lines[j] && !seen[j] && Math.abs((j % w) - (blob[head] % w)) <= 1) {
          seen[j] = 1
          blob.push(j)
        }
      }
    if (blob.length < minSize) for (const i of blob) lines[i] = 0
  }
  return lines
}

/**
 * Trims the sides of every line without breaking it (Zhang-Suen, stopped early),
 * so solid areas such as eyes and hair stay solid.
 */
function thin(lines: Uint8Array, w: number, h: number, rounds = 1) {
  const on = Uint8Array.from(lines, (v) => (v ? 1 : 0))
  for (let round = 0; round < rounds; round++) {
    for (const step of [0, 1]) {
      const remove: number[] = []
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x
          if (!on[i]) continue
          // The eight neighbours, clockwise from the top
          const a = on[i - w], b = on[i - w + 1], c = on[i + 1], d = on[i + w + 1]
          const e = on[i + w], f = on[i + w - 1], g = on[i - 1], k = on[i - w - 1]
          const count = a + b + c + d + e + f + g + k
          if (count < 2 || count > 6) continue
          const turns = +(!a && b) + +(!b && c) + +(!c && d) + +(!d && e) + +(!e && f) + +(!f && g) + +(!g && k) + +(!k && a)
          if (turns !== 1) continue
          if (step === 0 ? (a && c && e) || (c && e && g) : (a && c && g) || (a && e && g)) continue
          remove.push(i)
        }
      for (const i of remove) on[i] = 0
    }
  }
  return on.map((v) => v * 2)
}

self.onmessage = async (e: MessageEvent<Request>) => {
  console.log('lineArt worker running')
  const { id, rgba, w, h, detail } = e.data
  // A mostly white picture is already a drawing, so findEdges keeps its own lines.
  let white = 0
  for (let i = 0; i < w * h; i++)
    if (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2] > 225) white++

  let lines: Uint8Array
  try {
    if (white > w * h * 0.6) lines = thin(findEdges(rgba, w, h, detail), w, h)
    else {
      grey ??= runModel(e.data)
      lines = thin(toLines(await grey, w, h, detail), w, h, 1)
    }
  } catch (err) {
    console.warn('Line art model failed, using edge detection', err)
    lines = findEdges(rgba, w, h, detail)
  }
  self.postMessage({ id, lines })
}
