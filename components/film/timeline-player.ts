/**
 * Lecteur de la timeline : une seule horloge pilote la vidéo du moniteur et tous les clips audio,
 * comme la tête de lecture d'After Effects. Le temps est publié via subscribe/getTime pour que
 * seuls la tête de lecture et le timecode se redessinent pendant la lecture.
 */

export type PlayerShot = { shotId: string; start: number; duration: number; src: string }
export type PlayerClip = {
  id: string
  src: string
  start: number
  trimIn: number
  length: number
  gain: number
  fadeIn: number
  fadeOut: number
}

type Voice = { el: HTMLAudioElement; src: string; node?: MediaElementAudioSourceNode; gain?: GainNode }

const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))

export class TimelinePlayer {
  time = 0
  playing = false
  total = 0
  private shots: PlayerShot[] = []
  private clips: PlayerClip[] = []
  private originalGain = 1
  private listeners = new Set<() => void>()
  private video: HTMLVideoElement | null = null
  private videoShot: string | null = null
  private voices = new Map<string, Voice>()
  private ac: AudioContext | null = null
  private raf = 0
  private wallStart = 0
  private timeStart = 0

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  getTime = () => this.time
  getPlaying = () => this.playing
  getShotIndex = () => this.shotIndexAt(this.time)

  shotIndexAt(t: number): number {
    if (this.shots.length === 0) return -1
    const i = this.shots.findIndex((s) => t >= s.start && t < s.start + s.duration)
    return i >= 0 ? i : t <= 0 ? 0 : this.shots.length - 1
  }

  private emit() {
    for (const fn of this.listeners) fn()
  }

  setData(shots: PlayerShot[], clips: PlayerClip[], total: number, originalGain: number) {
    this.shots = shots
    this.clips = clips
    this.total = total
    this.originalGain = originalGain
    const ids = new Set(clips.map((c) => c.id))
    for (const [id, v] of this.voices) {
      const clip = clips.find((c) => c.id === id)
      if (!ids.has(id) || clip?.src !== v.src) {
        v.el.pause()
        v.node?.disconnect()
        v.gain?.disconnect()
        this.voices.delete(id)
      }
    }
    for (const c of clips) {
      if (this.voices.has(c.id)) continue
      const el = new Audio()
      el.preload = "auto"
      el.src = c.src
      const voice: Voice = { el, src: c.src }
      this.voices.set(c.id, voice)
      if (this.ac) this.connect(voice)
    }
    if (this.time > total) this.time = total
    this.sync(false)
    this.emit()
  }

  private connect(v: Voice) {
    if (!this.ac || v.node) return
    try {
      v.node = this.ac.createMediaElementSource(v.el)
      v.gain = this.ac.createGain()
      v.node.connect(v.gain).connect(this.ac.destination)
    } catch {
      /* sans Web Audio : volume de l'élément (plafonné à 100 %) */
    }
  }

  attachVideo(el: HTMLVideoElement | null, shotId: string | null) {
    this.video = el
    this.videoShot = shotId
    if (el) {
      const ready = () => this.syncVideo(true)
      el.addEventListener("loadedmetadata", ready, { once: true })
      if (el.readyState >= 1) ready()
    }
  }

  play() {
    if (this.total <= 0) return
    if (this.time >= this.total - 0.02) this.time = 0
    if (!this.ac && typeof window !== "undefined" && "AudioContext" in window) {
      try {
        this.ac = new AudioContext()
        for (const v of this.voices.values()) this.connect(v)
      } catch {
        this.ac = null
      }
    }
    void this.ac?.resume().catch(() => undefined)
    this.playing = true
    this.wallStart = performance.now()
    this.timeStart = this.time
    cancelAnimationFrame(this.raf)
    this.sync(true)
    this.raf = requestAnimationFrame(this.tick)
    this.emit()
  }

  pause() {
    this.playing = false
    cancelAnimationFrame(this.raf)
    for (const v of this.voices.values()) if (!v.el.paused) v.el.pause()
    this.syncVideo(true)
    this.emit()
  }

  toggle() {
    if (this.playing) this.pause()
    else this.play()
  }

  seek(t: number) {
    this.time = clamp(t, 0, this.total)
    if (this.playing) {
      this.wallStart = performance.now()
      this.timeStart = this.time
    }
    this.sync(true)
    this.emit()
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    for (const v of this.voices.values()) {
      v.el.pause()
      v.el.removeAttribute("src")
    }
    this.voices.clear()
    void this.ac?.close().catch(() => undefined)
    this.ac = null
  }

  private tick = () => {
    if (!this.playing) return
    const t = this.timeStart + (performance.now() - this.wallStart) / 1000
    if (t >= this.total) {
      this.time = this.total
      this.pause()
      return
    }
    this.time = t
    this.sync(false)
    this.emit()
    this.raf = requestAnimationFrame(this.tick)
  }

  private sync(force: boolean) {
    this.syncVideo(force)
    this.syncAudio(force)
  }

  private syncVideo(force: boolean) {
    const v = this.video
    if (!v) return
    const shot = this.shots.find((s) => s.shotId === this.videoShot)
    if (!shot) return
    const local = this.time - shot.start
    v.volume = clamp(this.originalGain, 0, 1)
    v.muted = this.originalGain <= 0.0001
    if (local < -0.01 || local > shot.duration + 0.05) {
      if (!v.paused) v.pause()
      return
    }
    if (v.readyState >= 1 && !v.seeking) {
      const target = clamp(local, 0, Number.isFinite(v.duration) ? Math.max(0, v.duration - 0.02) : local)
      if (force || Math.abs(v.currentTime - target) > (this.playing ? 0.3 : 0.02)) v.currentTime = target
    }
    if (this.playing && v.paused) void v.play().catch(() => undefined)
    if (!this.playing && !v.paused) v.pause()
  }

  private syncAudio(force: boolean) {
    for (const c of this.clips) {
      const v = this.voices.get(c.id)
      if (!v) continue
      const local = this.time - c.start
      const active = this.playing && local >= 0 && local < c.length
      if (!active) {
        if (!v.el.paused) v.el.pause()
        continue
      }
      const pos = c.trimIn + local
      if (v.el.readyState >= 1 && !v.el.seeking && (force || v.el.paused || Math.abs(v.el.currentTime - pos) > 0.35)) v.el.currentTime = pos
      let env = 1
      if (c.fadeIn > 0 && local < c.fadeIn) env = local / c.fadeIn
      if (c.fadeOut > 0 && local > c.length - c.fadeOut) env = Math.min(env, (c.length - local) / c.fadeOut)
      const g = Math.max(0, c.gain * env)
      if (v.gain) {
        v.gain.gain.value = g
        v.el.volume = 1
      } else v.el.volume = clamp(g, 0, 1)
      if (v.el.paused) void v.el.play().catch(() => undefined)
    }
  }
}
