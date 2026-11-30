import { getBlankSceneConfig } from "@/lib/editor/blank-project"
import * as stillExport from "@/lib/editor/export"
import { createLayer } from "@/lib/editor/layers"

// Browser side of still-export.mjs: exports stills through the real export
// path, optionally with the timers and frame callbacks a background tab gets.

const nativeSetTimeout = window.setTimeout.bind(window)
const nativeRaf = window.requestAnimationFrame.bind(window)

function setBackgroundTab(background) {
  if (background) {
    // Chrome: hidden tabs clamp timers to >= 1 s and never run rAF.
    window.setTimeout = (fn, ms = 0, ...args) =>
      nativeSetTimeout(fn, Math.max(1000, ms), ...args)
    window.requestAnimationFrame = () => 0
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => true,
    })
  } else {
    window.setTimeout = nativeSetTimeout
    window.requestAnimationFrame = nativeRaf
    delete document.hidden
  }
}

function project(types) {
  const layers = types.map((type) => createLayer(type))
  return {
    assets: [],
    audio: null,
    compositionSize: { height: 270, width: 480 },
    layers,
    sceneConfig: getBlankSceneConfig("dark"),
    timeline: {
      currentTime: 0,
      duration: 4,
      frameRate: 24,
      isPlaying: false,
      loop: true,
      markers: [],
      selectedKeyframeId: null,
      selectedKeyframeIds: [],
      selectedTrackId: null,
      tracks: [],
    },
  }
}

window.exportStill = async ({ background, cold, types }) => {
  if (cold) await stillExport.releaseCachedStillRenderer?.()
  setBackgroundTab(background)
  const startedAt = performance.now()
  try {
    const blob = await stillExport.exportStillImage(project(types), {
      aspectPreset: "original",
      qualityPreset: "standard",
      time: 1,
      width: 480,
      height: 270,
    })
    const bitmap = await createImageBitmap(blob)
    return {
      bytes: blob.size,
      height: bitmap.height,
      ms: Math.round(performance.now() - startedAt),
      type: blob.type,
      width: bitmap.width,
    }
  } finally {
    setBackgroundTab(false)
  }
}

window.ready = true
