// Soft music made on the spot, so there is nothing to license: warm chords with a
// few quiet bell notes over them.

const CHORDS = [
  [261.63, 329.63, 392.0, 493.88], // C major 7
  [220.0, 261.63, 329.63, 392.0], // A minor 7
  [174.61, 220.0, 261.63, 329.63], // F major 7
  [196.0, 246.94, 293.66, 329.63], // G6
]
const BELLS = [523.25, 587.33, 659.25, 783.99, 880.0]
const BAR = 3.2 // seconds

/** Plays for `seconds` into every output given, fading in and out. Returns a stop. */
export function playMusic(audio: AudioContext, outputs: AudioNode[], seconds: number) {
  const begin = audio.currentTime + 0.05
  const master = audio.createGain()
  master.gain.setValueAtTime(0, begin)
  master.gain.linearRampToValueAtTime(0.8, begin + 1)
  master.gain.setValueAtTime(0.8, begin + Math.max(1, seconds - 2))
  master.gain.linearRampToValueAtTime(0, begin + seconds)
  outputs.forEach((o) => master.connect(o))

  const note = (frequency: number, at: number, length: number, loud: number, attack: number, type: OscillatorType) => {
    const tone = audio.createOscillator()
    const gain = audio.createGain()
    tone.type = type
    tone.frequency.value = frequency
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(loud, at + attack)
    gain.gain.exponentialRampToValueAtTime(0.001, at + length)
    tone.connect(gain).connect(master)
    tone.start(at)
    tone.stop(at + length)
  }
  for (let bar = 0; bar * BAR < seconds; bar++) {
    const at = begin + bar * BAR
    for (const frequency of CHORDS[bar % CHORDS.length]) note(frequency, at, BAR + 0.8, 0.07, 0.9, 'sine')
    note(CHORDS[bar % CHORDS.length][0] / 2, at, BAR + 0.4, 0.1, 0.3, 'sine')
    for (let beat = 0; beat < 4; beat++) note(BELLS[(bar * 3 + beat * 2) % BELLS.length], at + beat * 0.8 + 0.1, 1.2, beat % 2 ? 0.035 : 0.06, 0.01, 'triangle')
  }
  return () => master.disconnect()
}
