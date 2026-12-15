import type { Map as MlMap } from 'maplibre-gl'
import type { LonLat } from '../map/types'

export interface Padding { left: number; right: number; top: number; bottom: number }
interface Opts { target: () => LonLat; padding: () => Padding; degPerSec: number; loop: () => boolean; reduced: boolean; onPause: () => void; onComplete: () => void }

const ease = (t: number) => 1 - Math.pow(1 - t, 3)

/**
 * Turns the camera around a fixed point. Zoom and pitch are left alone, so the distance and the slightly raised angle stay
 * whatever the viewer last chose. Any hand on the map (drag, wheel, touch) pauses it; start() resumes from where the view is.
 */
export class OrbitCameraController {
  private raf = 0
  private timer = 0
  private running = false
  private swept = 0
  private last = 0
  private settleFrom: LonLat | null = null
  private settleStart = 0
  private readonly stop = (e: { originalEvent?: unknown }) => { if (e.originalEvent && this.running) { this.pause(); this.o.onPause() } }

  constructor(private m: MlMap, private o: Opts) {
    for (const ev of ['mousedown', 'touchstart', 'wheel'] as const) m.on(ev, this.stop)
  }
  get isRunning() { return this.running }

  start() {
    if (this.running) return
    this.running = true; this.swept = 0
    if (this.o.reduced) { this.stepped(); return }
    this.last = performance.now(); this.settleStart = this.last
    const c = this.m.getCenter(); this.settleFrom = [c.lng, c.lat]
    this.raf = requestAnimationFrame(this.tick)
  }
  pause() { this.running = false; cancelAnimationFrame(this.raf); clearInterval(this.timer) }
  dispose() { this.pause(); for (const ev of ['mousedown', 'touchstart', 'wheel'] as const) this.m.off(ev, this.stop) }

  private tick = (now: number) => {
    if (!this.running) return
    const dt = Math.min(0.25, (now - this.last) / 1000); this.last = now
    const t = this.o.target(), d = this.o.degPerSec * dt
    // if the viewer dragged the map away, glide back to the selection before circling it
    let c: LonLat = t
    if (this.settleFrom) {
      const k = Math.min(1, (now - this.settleStart) / 600)
      c = [this.settleFrom[0] + (t[0] - this.settleFrom[0]) * ease(k), this.settleFrom[1] + (t[1] - this.settleFrom[1]) * ease(k)]
      if (k >= 1) this.settleFrom = null
    }
    this.swept += d
    this.m.jumpTo({ center: c, bearing: this.m.getBearing() + d, padding: this.o.padding() })
    if (!this.o.loop() && this.swept >= 360) { this.pause(); this.o.onComplete(); return }
    this.raf = requestAnimationFrame(this.tick)
  }

  /** reduced motion: a quarter turn every few seconds instead of continuous movement */
  private stepped() {
    const step = () => {
      this.swept += 90
      this.m.jumpTo({ center: this.o.target(), bearing: this.m.getBearing() + 90, padding: this.o.padding() })
      if (!this.o.loop() && this.swept >= 360) { this.pause(); this.o.onComplete() }
    }
    this.timer = window.setInterval(step, 2800)
    step()
  }
}
