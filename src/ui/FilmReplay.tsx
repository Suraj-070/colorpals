import { useEffect, useRef, useState } from 'react'
import { createEngine, type Options } from '../canvas/engine'
import { createMovie, type Credit, type Film, type Studio } from '../drawing/movie'
import { playMusic } from '../drawing/music'
import { toast } from './feedback'

const TYPES = ['video/mp4;codecs=avc1.64002a,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm']
const BITRATE = 16_000_000

/** Borrows a hidden painting engine, for when the page is not open (the gallery). */
function borrow(film: Film, ready: (studio: Studio) => void) {
  const blank = () => document.createElement('canvas')
  const options = { current: {} as Options }
  const engine = createEngine(blank(), blank(), blank(), film.page, options, () => {}, () => {}, undefined, () => ready(engine.studio()))
  return () => engine.destroy()
}

/** Plays a painting stroke by stroke, and records it as a video for sharing. */
export function FilmReplay({ film, credit, studio: open, onClose }: { film: Film; credit: Credit; studio?: Studio; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [studio, setStudio] = useState(open)
  const [run, setRun] = useState(0)
  const [recording, setRecording] = useState(false)
  const [video, setVideo] = useState<File>()
  const [music, setMusic] = useState(true)
  const [labels, setLabels] = useState(false) // title, names and logo on the video
  const [done, setDone] = useState(0) // how much of a recording is made, in percent
  const audio = useRef<AudioContext>(null)
  const recorded = useRef(false) // just recorded: rest on the finished page
  const canRecord = typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream

  useEffect(() => (open ? undefined : borrow(film, setStudio)), [film, open])
  useEffect(() => () => void audio.current?.close(), [])
  // Made on a tap, or browsers keep it silent.
  const sound = () => {
    if (typeof AudioContext === 'undefined') return
    audio.current ??= new AudioContext()
    audio.current.resume()
  }

  useEffect(() => {
    if (!studio) return
    let stopped = false
    let tick = 0
    let recorder: MediaRecorder | undefined
    let silence: (() => void) | undefined
    createMovie(studio, film, credit, canvas.current!, labels).then((movie) => {
      if (stopped) return
      if (recorded.current) {
        recorded.current = false
        return movie.draw(movie.duration)
      }
      movie.draw(0)
      const context = audio.current
      const outputs: AudioNode[] = context ? [context.destination] : []
      if (recording) {
        const stream = canvas.current!.captureStream(60)
        if (context && music) {
          const tap = context.createMediaStreamDestination()
          outputs.push(tap)
          stream.addTrack(tap.stream.getAudioTracks()[0])
        }
        const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t))
        recorder = new MediaRecorder(stream, { ...(type && { mimeType: type }), videoBitsPerSecond: BITRATE })
        const parts: Blob[] = []
        recorder.ondataavailable = (e) => parts.push(e.data)
        recorder.onstop = () => {
          if (stopped) return
          const kind = recorder!.mimeType.includes('mp4') ? 'mp4' : 'webm'
          setVideo(new File(parts, `colorpals-timelapse.${kind}`, { type: `video/${kind}` }))
          recorded.current = true
          setRecording(false)
        }
        recorder.start()
      }
      if (context && music) silence = playMusic(context, outputs, movie.duration / 1000)
      const began = performance.now()
      const step = () => {
        if (stopped) return
        const time = Math.min(movie.duration, performance.now() - began)
        movie.draw(time)
        if (recording) setDone(Math.floor((time / movie.duration) * 100))
        if (time < movie.duration) tick = requestAnimationFrame(step)
        else recorder?.stop()
      }
      tick = requestAnimationFrame(step)
    }).catch((error) => {
      console.warn('Time-lapse failed', error)
      toast(recording ? 'Could not record on this device.' : 'Could not play the replay.')
      setRecording(false)
    })
    return () => {
      stopped = true
      cancelAnimationFrame(tick)
      silence?.()
      if (recorder?.state === 'recording') recorder.stop()
    }
  }, [studio, film, run, recording, music, labels]) // eslint-disable-line react-hooks/exhaustive-deps

  // Phones get the share sheet (Instagram, TikTok, Photos); elsewhere it downloads.
  const share = async () => {
    if (!video) return
    if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [video] })) {
      try {
        return await navigator.share({ files: [video] })
      } catch (error) {
        if ((error as Error).name === 'AbortError') return
      }
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(video)
    link.download = video.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 5000)
    toast('Video saved to your downloads')
  }

  const button = 'h-11 rounded-full bg-white px-5 text-sm font-medium text-neutral-900 disabled:opacity-50'
  return (
    <div role="dialog" aria-modal="true" aria-label="Time-lapse replay" className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-black/85 p-4">
      <canvas ref={canvas} className="min-h-0 max-w-full flex-1 rounded-2xl object-contain" />
      {recording && <p className="text-sm text-white">Recording {done}%. Keep this screen open.</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <button className={button} disabled={recording || !studio} onClick={() => { sound(); setRun(run + 1) }}>Play again</button>
        <button className={button} disabled={recording} aria-pressed={music} onClick={() => { sound(); setMusic(!music); setVideo(undefined) }}>{music ? 'Music on' : 'Music off'}</button>
        <button className={button} disabled={recording} aria-pressed={labels} onClick={() => { sound(); setLabels(!labels); setVideo(undefined) }}>{labels ? 'Name & logo on' : 'Name & logo off'}</button>
        {video ? (
          <button className={button} onClick={share}>Share video</button>
        ) : (
          canRecord && <button className={button} disabled={recording || !studio} onClick={() => { sound(); setDone(0); setRecording(true) }}>Make video</button>
        )}
        <button className={button} onClick={onClose}>Close</button>
      </div>
    </div>
  )
}
