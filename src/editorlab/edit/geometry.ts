/** Layout constants and time/pixel helpers for the edit timeline. */

export const HEADER_WIDTH = 92
export const RULER_HEIGHT = 26
export const SCRIPT_HEIGHT = 34
export const GLOBAL_HEIGHT = 22
export const VIDEO_TRACK_HEIGHT = 48
export const AUDIO_TRACK_HEIGHT = 38
export const TRACK_GAP = 6
export const EDGE_HANDLE_PX = 7
export const SNAP_PX = 8
export const DRAG_THRESHOLD_PX = 3
/** Content past the last clip, so there is room to drop and extend. */
export const TAIL_SECONDS = 20

export function fitPixelsPerSecond(viewportWidth: number, duration: number) {
  const usable = Math.max(120, viewportWidth - HEADER_WIDTH - 32)
  return usable / Math.max(1, duration)
}

/** Rounds to the nearest frame. */
export function toFrame(time: number, frameRate: number): number {
  const rate = frameRate > 0 ? frameRate : 24
  return Math.max(0, Math.round(time * rate) / rate)
}

/** Nearest snap target within `thresholdSeconds`, else null. */
export function findSnap(
  time: number,
  targets: readonly number[],
  thresholdSeconds: number
): number | null {
  let best: number | null = null
  let distance = thresholdSeconds

  for (const target of targets) {
    const gap = Math.abs(target - time)

    if (gap <= distance) {
      best = target
      distance = gap
    }
  }

  return best
}

/** Ruler tick spacing (seconds) for a zoom level: ~90 px between labels. */
export function rulerStep(pixelsPerSecond: number, frameRate: number): number {
  const frame = 1 / (frameRate > 0 ? frameRate : 24)
  const candidates = [
    frame,
    frame * 2,
    frame * 5,
    0.5,
    1,
    2,
    5,
    10,
    15,
    30,
    60,
    120,
    300,
    600,
    900,
    1800,
  ]

  return (
    candidates.find((step) => step * pixelsPerSecond >= 90) ??
    candidates[candidates.length - 1]!
  )
}

/** h:mm:ss or m:ss, with :ff frames when zoomed in below a second. */
export function formatRulerTime(
  time: number,
  step: number,
  frameRate: number
): string {
  const rate = frameRate > 0 ? frameRate : 24
  const total = Math.max(0, time)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = Math.floor(total % 60)
  const pad = (value: number) => String(value).padStart(2, "0")
  const base =
    hours > 0
      ? `${hours}:${pad(minutes)}:${pad(seconds)}`
      : `${minutes}:${pad(seconds)}`

  if (step < 1) {
    return `${base}:${pad(Math.round((total % 1) * rate) % rate)}`
  }

  return base
}
