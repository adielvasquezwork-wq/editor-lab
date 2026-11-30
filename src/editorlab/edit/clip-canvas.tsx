"use client"

import { memo, useEffect, useRef, useState } from "react"
import {
  type Filmstrip,
  filmstripFrameAt,
  getFilmstrip,
  getWaveform,
  type WaveformPeaks,
} from "@/editorlab/edit/media-cache"

/**
 * Draws a clip's filmstrip and/or waveform for its visible part only (wide
 * clips at high zoom would exceed canvas limits otherwise).
 */
export const ClipCanvas = memo(function ClipCanvas({
  assetKey,
  filmstrip,
  height,
  pixelsPerSecond,
  rate,
  sourceStart,
  url,
  visibleLeft,
  visibleWidth,
  waveform,
  waveformColor,
}: {
  assetKey: string
  filmstrip: boolean
  height: number
  pixelsPerSecond: number
  rate: number
  /** Source second at the clip's left edge. */
  sourceStart: number
  url: string
  /** Visible part of the clip, in px from its left edge. */
  visibleLeft: number
  visibleWidth: number
  waveform: "full" | "strip" | null
  waveformColor: string
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [strip, setStrip] = useState<Filmstrip | null>(null)
  const [peaks, setPeaks] = useState<WaveformPeaks | null>(null)

  useEffect(() => {
    let alive = true

    if (filmstrip) {
      void getFilmstrip(assetKey, url).then((result) => {
        if (alive) setStrip(result)
      })
    }

    if (waveform) {
      void getWaveform(assetKey, url).then((result) => {
        if (alive) setPeaks(result)
      })
    }

    return () => {
      alive = false
    }
  }, [assetKey, filmstrip, url, waveform])

  useEffect(() => {
    const canvas = canvasRef.current

    if (!canvas || visibleWidth <= 0) {
      return
    }

    const ratio = Math.min(2, window.devicePixelRatio || 1)
    const width = Math.max(1, Math.round(visibleWidth))
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    const context = canvas.getContext("2d")

    if (!context) {
      return
    }

    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, width, height)
    const sourceAt = (x: number) =>
      sourceStart + ((visibleLeft + x) / pixelsPerSecond) * rate

    if (filmstrip && strip && strip.frames.length > 0) {
      const tileHeight = waveform === "strip" ? height - 10 : height
      const tileWidth = Math.max(8, tileHeight / Math.max(0.1, strip.aspect))
      // Tiles sit on a grid anchored to the clip start, so they don't swim
      // while scrolling.
      const firstTile = Math.floor(visibleLeft / tileWidth)

      for (
        let tile = firstTile;
        tile * tileWidth < visibleLeft + width;
        tile += 1
      ) {
        const x = tile * tileWidth - visibleLeft
        const frame = filmstripFrameAt(strip, sourceAt(x + tileWidth / 2))

        if (frame) {
          context.globalAlpha = 0.92
          context.drawImage(frame, x, 0, tileWidth, tileHeight)
        }
      }

      context.globalAlpha = 1
    }

    if (waveform && peaks) {
      const top = waveform === "strip" ? height - 10 : 0
      const bandHeight = waveform === "strip" ? 10 : height
      const middle = top + bandHeight / 2
      // A custom property name resolves against the current theme.
      context.fillStyle = waveformColor.startsWith("--")
        ? getComputedStyle(canvas).getPropertyValue(waveformColor).trim() ||
          "rgb(128 128 128 / 0.6)"
        : waveformColor

      for (let x = 0; x < width; x += 1) {
        const from = Math.floor(sourceAt(x) * peaks.rate)
        const to = Math.max(from + 1, Math.floor(sourceAt(x + 1) * peaks.rate))
        let peak = 0

        for (let bucket = from; bucket < to; bucket += 1) {
          const value = peaks.peaks[bucket]
          if (value !== undefined && value > peak) peak = value
        }

        // Perceptual scaling so quiet narration still reads.
        const amplitude = Math.min(1, Math.sqrt(peak)) * (bandHeight / 2 - 1)

        if (amplitude > 0.3) {
          context.fillRect(x, middle - amplitude, 1, amplitude * 2)
        }
      }
    }
  }, [
    filmstrip,
    height,
    peaks,
    pixelsPerSecond,
    rate,
    sourceStart,
    strip,
    visibleLeft,
    visibleWidth,
    waveform,
    waveformColor,
  ])

  return (
    <canvas
      className="pointer-events-none absolute top-0"
      ref={canvasRef}
      style={{ height, left: visibleLeft, width: visibleWidth }}
    />
  )
})
