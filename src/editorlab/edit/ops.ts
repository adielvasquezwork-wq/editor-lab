"use client"

/**
 * Edit timeline operations (NLE behaviour) over the layer, audio and
 * timeline stores. Each runs synchronously, so the debounced history makes
 * one undo step of it.
 */

import {
  carveRange,
  collectEditPoints,
  type EditItem,
  layoutAudioItems,
  layoutVideoItems,
  ROLE_TRACK,
  stackOrderForTracks,
} from "@/editorlab/edit/model"
import type { AudioClip, AudioClipRole } from "@/lib/editor/audio-clips"
import {
  createClip,
  getClipDuration,
  type LayerClip,
  MAX_EDIT_TRACKS,
  MIN_CLIP_DURATION,
  moveClip,
  trimClipEnd,
  trimClipStart,
} from "@/lib/editor/clip"
import {
  ensureTimelineCoversClips,
  getLayerSourceDuration,
  splitLayersAt,
} from "@/lib/editor/clip-editing"
import { MAX_DURATION } from "@/lib/editor/timeline-duration"
import { useAssetStore } from "@/store/asset-store"
import { useAudioStore } from "@/store/audio-store"
import { useLayerStore } from "@/store/layer-store"
import { useTimelineStore } from "@/store/timeline-store"
import type { EditorAsset, EditorLayer } from "@/types/editor"

/** Seconds a still image gets when placed on the timeline. */
export const STILL_CLIP_SECONDS = 5
const EPSILON = 1e-6

export function getEditLayout() {
  const { layers } = useLayerStore.getState()
  const { duration } = useTimelineStore.getState()
  const video = layoutVideoItems(layers, duration)
  const audio = layoutAudioItems(useAudioStore.getState().clips)
  return { audio, video }
}

function rateOf(layer: EditorLayer): number {
  const rate = layer.params.playbackRate
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0
    ? rate
    : 1
}

function clampTrack(track: number): number {
  return Math.min(MAX_EDIT_TRACKS - 1, Math.max(0, Math.round(track)))
}

function setClip(layerId: string, clip: LayerClip): void {
  useLayerStore.getState().setLayerClip(layerId, clip)
}

/**
 * Stores every visible layout track on its clip and reorders the layer
 * stack so higher tracks render on top.
 */
function commitVideoTracks(overrides: ReadonlyMap<string, number> = new Map()) {
  const { video } = getEditLayout()
  const trackOf = new Map<string, number>()

  for (const item of video.items) {
    const track = overrides.get(item.id) ?? item.track
    trackOf.set(item.id, track)

    if (!item.whole && item.clip.track !== track) {
      setClip(item.id, { ...item.clip, track })
    }
  }

  const reordered = stackOrderForTracks(
    useLayerStore.getState().layers,
    trackOf
  )

  if (reordered) {
    const state = useLayerStore.getState()
    state.replaceState(
      reordered,
      state.selectedLayerId,
      state.hoveredLayerId,
      state.selectedLayerIds
    )
  }
}

function growTimelineTo(end: number): void {
  const timeline = useTimelineStore.getState()

  if (end > timeline.duration) {
    timeline.setDuration(Math.min(MAX_DURATION, end))
  }
}

function growTimeline(): void {
  ensureTimelineCoversClips()
  growTimelineTo(
    Math.max(0, ...useAudioStore.getState().clips.map((clip) => clip.end))
  )
}

// ---------------------------------------------------------------- carving

/**
 * Overwrite: cuts [start, end) out of every video clip on `track` (except
 * `keep`), trimming, splitting or removing them.
 */
function carveVideoTrack(
  track: number,
  start: number,
  end: number,
  keep: ReadonlySet<string>
): void {
  const { video } = getEditLayout()

  for (const item of video.items) {
    if (item.track !== track || keep.has(item.id) || item.layer.locked) {
      continue
    }

    const parts = carveRange(item.clip, start, end)

    if (parts.length === 1 && parts[0]!.start === item.clip.start) {
      if (parts[0]!.end === item.clip.end) {
        continue
      }
    }

    const rate = rateOf(item.layer)
    const source = getLayerSourceDuration(item.layer)
    const base = { ...item.clip, track }

    if (parts.length === 0) {
      useLayerStore.getState().removeLayers([item.id])
    } else if (parts.length === 2) {
      const [rightId] = splitLayersAt([item.id], start)
      setClip(item.id, trimClipEnd(base, start, source, rate))

      if (rightId) {
        const right = useLayerStore.getState().getLayerById(rightId)?.clip

        if (right) {
          setClip(rightId, { ...trimClipStart(right, end, rate), track })
        }
      }
    } else if (parts[0]!.start === item.clip.start) {
      setClip(item.id, trimClipEnd(base, start, source, rate))
    } else {
      setClip(item.id, trimClipStart(base, end, rate))
    }
  }
}

function audioSourceDuration(clip: AudioClip): number | null {
  const duration = useAssetStore.getState().getAssetById(clip.assetId)?.duration
  return typeof duration === "number" && duration > 0 ? duration : null
}

function carveAudioTrack(
  track: number,
  start: number,
  end: number,
  keep: ReadonlySet<string>
): void {
  const { audio } = getEditLayout()
  const store = useAudioStore.getState()

  for (const item of audio.items) {
    if (item.track !== track || keep.has(item.id)) {
      continue
    }

    const parts = carveRange(item.clip, start, end)
    const clip = { ...item.clip, track }

    if (parts.length === 0) {
      store.removeAudioClips([item.id])
    } else if (parts.length === 2) {
      store.updateAudioClip(item.id, audioTrimEnd(clip, start))
      store.addAudioClip({
        ...audioTrimStart(clip, end),
        fadeIn: 0,
        id: crypto.randomUUID(),
      } as AudioClip)
    } else if (parts[0]!.start === item.clip.start) {
      if (parts[0]!.end !== item.clip.end) {
        store.updateAudioClip(item.id, audioTrimEnd(clip, start))
      }
    } else {
      store.updateAudioClip(item.id, audioTrimStart(clip, end))
    }
  }
}

function audioTrimStart(clip: AudioClip, start: number): AudioClip {
  const trimmed = trimClipStart(clip, start, 1)
  return { ...clip, ...pickTiming(trimmed) }
}

function audioTrimEnd(clip: AudioClip, end: number): AudioClip {
  const trimmed = trimClipEnd(clip, end, audioSourceDuration(clip), 1)
  return { ...clip, ...pickTiming(trimmed) }
}

function pickTiming(clip: LayerClip) {
  return {
    end: clip.end,
    fadeIn: clip.fadeIn,
    fadeOut: clip.fadeOut,
    sourceIn: clip.sourceIn,
    start: clip.start,
  }
}

// ------------------------------------------------------------------ moves

export interface MoveRequest {
  audioIds: readonly string[]
  deltaAudioTrack: number
  deltaTime: number
  deltaVideoTrack: number
  videoIds: readonly string[]
}

/**
 * Moves clips by a time and track offset and overwrites whatever they land
 * on. Clips without a timing of their own become clips first.
 */
export function moveItems(request: MoveRequest): void {
  const { audio, video } = getEditLayout()
  const videoItems = video.items.filter(
    (item) => request.videoIds.includes(item.id) && !item.layer.locked
  )
  const audioItems = audio.items.filter((item) =>
    request.audioIds.includes(item.id)
  )
  const earliest = Math.min(
    ...videoItems.map((item) => item.clip.start),
    ...audioItems.map((item) => item.clip.start)
  )

  if (!Number.isFinite(earliest)) {
    return
  }

  const deltaTime = Math.max(-earliest, request.deltaTime)
  const keepVideo = new Set(videoItems.map((item) => item.id))
  const keepAudio = new Set(audioItems.map((item) => item.id))
  const tracks = new Map<string, number>()

  for (const item of videoItems) {
    const track = clampTrack(item.track + request.deltaVideoTrack)
    const clip = { ...moveClip(item.clip, item.clip.start + deltaTime), track }
    tracks.set(item.id, track)
    setClip(item.id, clip)
    carveVideoTrack(track, clip.start, clip.end, keepVideo)
  }

  for (const item of audioItems) {
    const track = clampTrack(item.track + request.deltaAudioTrack)
    const clip = {
      ...item.clip,
      ...pickTiming(moveClip(item.clip, item.clip.start + deltaTime)),
      track,
    }
    useAudioStore.getState().updateAudioClip(item.id, clip)
    carveAudioTrack(track, clip.start, clip.end, keepAudio)
  }

  commitVideoTracks(tracks)
  growTimeline()
}

// ---------------------------------------------------------------- trimming

export type TrimEdge = "end" | "start"

/**
 * Trims one clip edge to `time`. With `ripple`, the clip keeps its start
 * and later clips on the same track shift by the length change.
 */
export function trimItem(
  item: { id: string; kind: EditItem["kind"] },
  edge: TrimEdge,
  time: number,
  ripple: boolean
): void {
  const { audio, video } = getEditLayout()
  const found =
    item.kind === "video"
      ? video.items.find((entry) => entry.id === item.id)
      : audio.items.find((entry) => entry.id === item.id)

  if (!found || (found.kind === "video" && found.layer.locked)) {
    return
  }

  const rate = found.kind === "video" ? rateOf(found.layer) : 1
  const source =
    found.kind === "video"
      ? getLayerSourceDuration(found.layer)
      : audioSourceDuration(found.clip)
  const original = found.clip
  let next =
    edge === "start"
      ? trimClipStart(original, time, rate)
      : trimClipEnd(original, time, source, rate)
  let shift = 0

  if (ripple) {
    if (edge === "start") {
      // Keep the clip where it was; the cut-away head closes up.
      shift = -(next.start - original.start)
      next = moveClip(next, original.start)
    } else {
      shift = next.end - original.end
    }
  }

  const track = found.track

  if (found.kind === "video") {
    setClip(found.id, { ...next, track })
  } else {
    useAudioStore
      .getState()
      .updateAudioClip(found.id, { ...pickTiming(next), track })
  }

  if (ripple && Math.abs(shift) > EPSILON) {
    shiftTrackAfter(found.kind, track, original.end, shift, found.id)
  } else if (!ripple) {
    if (found.kind === "video") {
      carveVideoTrack(track, next.start, next.end, new Set([found.id]))
    } else {
      carveAudioTrack(track, next.start, next.end, new Set([found.id]))
    }
  }

  commitVideoTracks()
  growTimeline()
}

/** Moves every clip on a track that starts at or after `from` by `shift`. */
function shiftTrackAfter(
  kind: EditItem["kind"],
  track: number,
  from: number,
  shift: number,
  exceptId: string | null
): void {
  const { audio, video } = getEditLayout()

  if (kind === "video") {
    for (const item of video.items) {
      if (
        item.track === track &&
        item.id !== exceptId &&
        !item.whole &&
        item.clip.start >= from - EPSILON
      ) {
        setClip(item.id, {
          ...moveClip(item.clip, item.clip.start + shift),
          track,
        })
      }
    }
    return
  }

  for (const item of audio.items) {
    if (
      item.track === track &&
      item.id !== exceptId &&
      item.clip.start >= from - EPSILON
    ) {
      useAudioStore.getState().updateAudioClip(item.id, {
        ...pickTiming(moveClip(item.clip, item.clip.start + shift)),
        track,
      })
    }
  }
}

// ---------------------------------------------------------------- cutting

function splitAudioClipAt(id: string, time: number): string | null {
  const clip = useAudioStore.getState().clips.find((entry) => entry.id === id)

  if (
    !clip ||
    time - clip.start < MIN_CLIP_DURATION ||
    clip.end - time < MIN_CLIP_DURATION
  ) {
    return null
  }

  const rightId = crypto.randomUUID()
  const store = useAudioStore.getState()
  store.updateAudioClip(id, { end: time, fadeOut: 0 })
  store.addAudioClip({
    ...clip,
    fadeIn: 0,
    id: rightId,
    sourceIn: clip.sourceIn + (time - clip.start),
    start: time,
  })
  return rightId
}

/** Cuts the given clips at `time` (blade). Returns the right-hand ids. */
export function bladeItems(
  items: readonly { id: string; kind: EditItem["kind"] }[],
  time: number
): string[] {
  const created: string[] = []
  const videoIds = items
    .filter((item) => item.kind === "video")
    .map((item) => item.id)

  if (videoIds.length > 0) {
    // New halves keep their track.
    const tracks = new Map(
      getEditLayout().video.items.map((item) => [item.id, item.track])
    )
    for (const id of videoIds) {
      const [rightId] = splitLayersAt([id], time)
      const track = tracks.get(id)

      if (rightId) {
        created.push(rightId)
        const right = useLayerStore.getState().getLayerById(rightId)?.clip
        const left = useLayerStore.getState().getLayerById(id)?.clip

        if (right && track !== undefined) setClip(rightId, { ...right, track })
        if (left && track !== undefined) setClip(id, { ...left, track })
      }
    }
  }

  for (const item of items) {
    if (item.kind === "audio") {
      const rightId = splitAudioClipAt(item.id, time)
      if (rightId) created.push(rightId)
    }
  }

  commitVideoTracks()
  return created
}

/**
 * Cuts at the playhead: the selected clips under it, or every clip under it
 * when none of the selected ones is.
 */
export function splitAtPlayhead(
  selected: readonly { id: string; kind: EditItem["kind"] }[]
): string[] {
  const time = useTimelineStore.getState().currentTime
  const { audio, video } = getEditLayout()
  const under = [...video.items, ...audio.items].filter(
    (item) =>
      !(item.kind === "video" && (item.whole || item.layer.locked)) &&
      item.clip.start < time - EPSILON &&
      item.clip.end > time + EPSILON
  )
  const selectedIds = new Set(selected.map((item) => item.id))
  const targets = under.some((item) => selectedIds.has(item.id))
    ? under.filter((item) => selectedIds.has(item.id))
    : under

  return bladeItems(targets, time)
}

// ---------------------------------------------------------------- deleting

/**
 * Deletes clips. With `ripple`, later clips on each affected track close
 * the gap (other tracks, like the narration, stay where they are).
 */
export function deleteItems(
  items: readonly { id: string; kind: EditItem["kind"] }[],
  ripple: boolean
): void {
  const { audio, video } = getEditLayout()
  const all: EditItem[] = [...video.items, ...audio.items]
  const doomed = all.filter((item) =>
    items.some((entry) => entry.id === item.id && entry.kind === item.kind)
  )

  useLayerStore
    .getState()
    .removeLayers(
      doomed.filter((item) => item.kind === "video").map((item) => item.id)
    )
  useAudioStore
    .getState()
    .removeAudioClips(
      doomed.filter((item) => item.kind === "audio").map((item) => item.id)
    )

  if (ripple) {
    // Latest gaps first, so earlier shifts don't move later gap edges.
    const gaps = doomed
      .filter((item) => !(item.kind === "video" && item.whole))
      .sort((a, b) => b.clip.start - a.clip.start)

    for (const gap of gaps) {
      shiftTrackAfter(
        gap.kind,
        gap.track,
        gap.clip.end,
        -getClipDuration(gap.clip),
        null
      )
    }
  }

  commitVideoTracks()
}

/**
 * Q / W: trims the clip under the playhead so it starts (Q) or ends (W) at
 * the playhead, and closes the gap on its track.
 */
export function rippleTrimToPlayhead(
  edge: TrimEdge,
  selected: readonly { id: string; kind: EditItem["kind"] }[]
): boolean {
  const time = useTimelineStore.getState().currentTime
  const { audio, video } = getEditLayout()
  const under = [...video.items, ...audio.items].filter(
    (item) =>
      !(item.kind === "video" && (item.whole || item.layer.locked)) &&
      item.clip.start < time - EPSILON &&
      item.clip.end > time + EPSILON
  )
  const selectedIds = new Set(selected.map((item) => item.id))
  const pick =
    under.find((item) => selectedIds.has(item.id)) ??
    // Topmost video clip, else the first audio clip.
    [...under]
      .filter((item) => item.kind === "video")
      .sort((a, b) => b.track - a.track)[0] ??
    under[0]

  if (!pick) {
    return false
  }

  const start = pick.clip.start
  trimItem(pick, edge, time, true)

  if (edge === "start") {
    useTimelineStore.getState().setCurrentTime(start)
  }

  return true
}

// --------------------------------------------------------------- placement

function clipNameFor(asset: EditorAsset): string {
  return asset.fileName.replace(/\.[^.]+$/, "") || asset.kind
}

function guessAudioRole(asset: EditorAsset): AudioClipRole {
  if (
    /\b(vo|v\.o|voice|voiceover|narrat|dialog|interview)/i.test(asset.fileName)
  ) {
    return "dialogue"
  }

  if (/\b(amb|ambience|ambient|room ?tone|sfx|foley)/i.test(asset.fileName)) {
    return "ambience"
  }

  return "music"
}

/** Length a new clip of `asset` gets on the timeline. */
export function assetClipLength(asset: EditorAsset): number {
  return (asset.kind === "video" || asset.kind === "audio") &&
    typeof asset.duration === "number" &&
    asset.duration > 0
    ? asset.duration
    : STILL_CLIP_SECONDS
}

/**
 * Places an asset on the timeline at `time` on `track` (overwriting what is
 * there). Video and images become layers on a video track; audio becomes an
 * audio clip. Returns the new layer or audio clip id.
 */
export function placeAsset(
  asset: EditorAsset,
  time: number,
  track?: number
): { id: string; kind: EditItem["kind"] } | null {
  const start = Math.max(0, time)
  const length = assetClipLength(asset)

  if (asset.kind === "audio") {
    const role = guessAudioRole(asset)
    const targetTrack = clampTrack(track ?? ROLE_TRACK[role])
    const clip: AudioClip = {
      assetId: asset.id,
      end: start + length,
      fadeIn: 0,
      fadeOut: 0,
      id: crypto.randomUUID(),
      name: clipNameFor(asset),
      role,
      sourceIn: 0,
      start,
      track: targetTrack,
      volume: 1,
    }
    carveAudioTrack(targetTrack, clip.start, clip.end, new Set())
    useAudioStore.getState().addAudioClip(clip)
    growTimeline()
    return { id: clip.id, kind: "audio" }
  }

  if (asset.kind !== "video" && asset.kind !== "image") {
    return null
  }

  const store = useLayerStore.getState()
  // Top-level, so the new clip is not pulled into a selected group.
  store.selectLayer(null)
  const id = store.addLayer(asset.kind, 0)
  store.setLayerAsset(id, asset.id)
  store.renameLayer(id, clipNameFor(asset))
  const targetTrack = clampTrack(track ?? 0)
  const clip: LayerClip = {
    ...createClip(start, length, 0),
    track: targetTrack,
  }
  setClip(id, clip)
  carveVideoTrack(targetTrack, clip.start, clip.end, new Set([id]))
  commitVideoTracks(new Map([[id, targetTrack]]))
  growTimeline()
  useLayerStore.getState().selectLayer(id)
  return { id, kind: "video" }
}

/** End of the last clip on a track (0 when empty). */
export function trackEnd(kind: EditItem["kind"], track: number): number {
  const { audio, video } = getEditLayout()
  const items: EditItem[] = kind === "video" ? video.items : audio.items
  return items.reduce(
    (end, item) =>
      item.track === track && !(item.kind === "video" && item.whole)
        ? Math.max(end, item.clip.end)
        : end,
    0
  )
}

/** Appends an asset after the last clip on its default track. */
export function appendAsset(
  asset: EditorAsset
): { id: string; kind: EditItem["kind"] } | null {
  if (asset.kind === "audio") {
    const track = ROLE_TRACK[guessAudioRole(asset)]
    return placeAsset(asset, trackEnd("audio", track), track)
  }

  return placeAsset(asset, trackEnd("video", 0), 0)
}

// ---------------------------------------------------------------- navigation

/** Next (+1) or previous (-1) edit point from the playhead. */
export function jumpToEdit(direction: 1 | -1): boolean {
  const { audio, video } = getEditLayout()
  const timeline = useTimelineStore.getState()
  const points = collectEditPoints(
    [...video.items, ...audio.items],
    [0, timeline.duration]
  )
  const now = timeline.currentTime
  const target =
    direction > 0
      ? points.find((point) => point > now + 1e-4)
      : [...points].reverse().find((point) => point < now - 1e-4)

  if (target === undefined) {
    return false
  }

  timeline.setPlaying(false)
  timeline.setCurrentTime(target)
  return true
}

/** Moves the selected clips by whole frames. */
export function nudgeItems(
  items: readonly { id: string; kind: EditItem["kind"] }[],
  frames: number
): void {
  const frameRate = useTimelineStore.getState().frameRate || 24
  moveItems({
    audioIds: items.filter((item) => item.kind === "audio").map((i) => i.id),
    deltaAudioTrack: 0,
    deltaTime: frames / frameRate,
    deltaVideoTrack: 0,
    videoIds: items.filter((item) => item.kind === "video").map((i) => i.id),
  })
}

// ----------------------------------------------------------------- tracks

/** Hides/shows (or locks/unlocks) every clip on a video track. */
export function setVideoTrackFlag(
  track: number,
  flag: "locked" | "visible",
  value: boolean
): void {
  const { video } = getEditLayout()
  const ids = video.items
    .filter((item) => item.track === track)
    .map((item) => item.id)
  const store = useLayerStore.getState()

  if (flag === "visible") {
    store.setLayersVisibility(ids, value)
    return
  }

  for (const id of ids) store.setLayerLocked(id, value)
}

/** Mutes/unmutes every clip on an audio track. */
export function setAudioTrackMuted(track: number, muted: boolean): void {
  const { audio } = getEditLayout()
  const store = useAudioStore.getState()

  for (const item of audio.items) {
    if (item.track === track) {
      store.updateAudioClip(item.id, { muted, track })
    }
  }
}

/** Gives an always-on layer a clip spanning the timeline, on `track`. */
export function clipGlobalToTrack(layerId: string, track: number): void {
  const duration = useTimelineStore.getState().duration
  const layer = useLayerStore.getState().getLayerById(layerId)

  if (!layer || layer.clip || layer.locked) {
    return
  }

  const target = clampTrack(track)
  setClip(layerId, { ...createClip(0, duration, 0), track: target })
  carveVideoTrack(target, 0, duration, new Set([layerId]))
  commitVideoTracks(new Map([[layerId, target]]))
}
