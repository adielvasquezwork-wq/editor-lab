import type { AudioClip, AudioClipRole } from "@/lib/editor/audio-clips"
import { createClip, type LayerClip } from "@/lib/editor/clip"
import type { EditorLayer } from "@/types/editor"

/**
 * Edit timeline model: lays clips out on tracks the way an NLE shows them.
 *
 * Every non-group layer is a video-track item (its clip, or the whole
 * timeline when it has none). Higher tracks stack on top, so a layer's track
 * and its place in the layer stack agree: `stackOrderForTracks` reorders the
 * layer list after a track change. Audio clips sit on audio tracks.
 *
 * Tracks are stored on the clips (`clip.track`); items without one are
 * placed automatically, consistent with the current stack order.
 */

export const MIN_VIDEO_TRACKS = 3
export const MIN_AUDIO_TRACKS = 3

/** Default audio track per role: A1 narration, A2 music, A3 ambience. */
export const ROLE_TRACK: Record<AudioClipRole, number> = {
  ambience: 2,
  dialogue: 0,
  music: 1,
}

export interface VideoItem {
  clip: LayerClip
  id: string
  kind: "video"
  layer: EditorLayer
  track: number
  /** No clip of its own: spans the whole timeline. */
  whole: boolean
}

export interface AudioItem {
  clip: AudioClip
  id: string
  kind: "audio"
  track: number
}

export type EditItem = AudioItem | VideoItem

const EPSILON = 1e-6

function overlaps(
  a: { end: number; start: number },
  b: { end: number; start: number }
): boolean {
  return a.start < b.end - EPSILON && b.start < a.end - EPSILON
}

/** Layers that appear on video tracks (groups are containers, not clips). */
export function isTrackLayer(layer: EditorLayer): boolean {
  return layer.kind !== "group"
}

/**
 * Video track layout. Layers are visited bottom of the stack first; a clip
 * without a stored track goes on the lowest free track above every clip it
 * overlaps in time, so the picture matches the stack. Layers without a clip
 * (always on: backgrounds, whole-timeline grades) are `globals`, shown in
 * their own lane and never cut by edits.
 */
export function layoutVideoItems(
  layers: readonly EditorLayer[],
  timelineDuration: number
): { globals: VideoItem[]; items: VideoItem[]; trackCount: number } {
  const items: VideoItem[] = []
  const globals: VideoItem[] = []
  const byTrack = new Map<number, VideoItem[]>()
  const duration = Math.max(timelineDuration, 0.001)

  for (let index = layers.length - 1; index >= 0; index -= 1) {
    const layer = layers[index]!

    if (!isTrackLayer(layer)) {
      continue
    }

    if (!layer.clip) {
      globals.push({
        clip: createClip(0, duration, 0),
        id: layer.id,
        kind: "video",
        layer,
        track: -1,
        whole: true,
      })
      continue
    }

    const clip = layer.clip
    let track = clip.track

    if (track === undefined) {
      let floor = 0

      for (const item of items) {
        if (overlaps(item.clip, clip)) {
          floor = Math.max(floor, item.track + 1)
        }
      }

      track = floor

      while (byTrack.get(track)?.some((item) => overlaps(item.clip, clip))) {
        track += 1
      }
    }

    const item: VideoItem = {
      clip,
      id: layer.id,
      kind: "video",
      layer,
      track,
      whole: false,
    }
    items.push(item)
    const lane = byTrack.get(track) ?? []
    lane.push(item)
    byTrack.set(track, lane)
  }

  const highest = items.reduce((max, item) => Math.max(max, item.track), -1)

  return {
    // Top of the stack first, like the layer list.
    globals: globals.reverse(),
    items,
    // One empty track above the highest used, to drop new clips on.
    trackCount: Math.max(MIN_VIDEO_TRACKS, highest + 2),
  }
}

/** Audio track layout: stored track, else the role's track, bumped up on overlap. */
export function layoutAudioItems(clips: readonly AudioClip[]): {
  items: AudioItem[]
  trackCount: number
} {
  const items: AudioItem[] = []

  for (const clip of clips) {
    let track = clip.track

    if (track === undefined) {
      track = ROLE_TRACK[clip.role] ?? 0

      while (
        items.some((item) => item.track === track && overlaps(item.clip, clip))
      ) {
        track += 1
      }
    }

    items.push({ clip, id: clip.id, kind: "audio", track })
  }

  const highest = items.reduce((max, item) => Math.max(max, item.track), -1)

  return { items, trackCount: Math.max(MIN_AUDIO_TRACKS, highest + 2) }
}

/**
 * The layer order that makes higher tracks render on top. Only top-level
 * layers move, and only among the slots top-level track layers already
 * occupy; groups and other layers keep their places. Within a track the
 * current order is kept. Returns null when the order is already right.
 */
export function stackOrderForTracks(
  layers: readonly EditorLayer[],
  trackOf: ReadonlyMap<string, number>
): EditorLayer[] | null {
  const slots: number[] = []
  const movable: { index: number; layer: EditorLayer; track: number }[] = []

  layers.forEach((layer, index) => {
    if (layer.parentId || !isTrackLayer(layer)) {
      return
    }

    const track = trackOf.get(layer.id)

    if (track === undefined) {
      return
    }

    slots.push(index)
    movable.push({ index, layer, track })
  })

  // Index 0 is the top of the stack: highest track first.
  const sorted = [...movable].sort(
    (a, b) => b.track - a.track || a.index - b.index
  )

  if (sorted.every((entry, position) => entry === movable[position])) {
    return null
  }

  const next = [...layers]
  slots.forEach((slot, position) => {
    next[slot] = sorted[position]!.layer
  })

  return next
}

/** Every clip boundary (sorted, unique), for jumping between edits. */
export function collectEditPoints(
  items: readonly EditItem[],
  extra: readonly number[] = []
): number[] {
  const points = new Set<number>(extra.map((time) => roundTime(time)))

  for (const item of items) {
    if (item.kind === "video" && item.whole) {
      continue
    }

    points.add(roundTime(item.clip.start))
    points.add(roundTime(item.clip.end))
  }

  return [...points].sort((a, b) => a - b)
}

function roundTime(time: number): number {
  return Math.round(time * 1e6) / 1e6
}

/** The parts of `clip` left after [start, end) is cut out of it. */
export function carveRange(
  clip: { end: number; start: number },
  start: number,
  end: number
): { end: number; start: number }[] {
  if (!overlaps(clip, { end, start })) {
    return [{ end: clip.end, start: clip.start }]
  }

  const parts: { end: number; start: number }[] = []

  if (clip.start < start - EPSILON) {
    parts.push({ end: start, start: clip.start })
  }

  if (clip.end > end + EPSILON) {
    parts.push({ end: clip.end, start: end })
  }

  return parts
}
