"use client"

import {
  EyeClosedIcon,
  EyeOpenIcon,
  LockClosedIcon,
  LockOpen1Icon,
  SpeakerLoudIcon,
  SpeakerOffIcon,
} from "@radix-ui/react-icons"
import {
  memo,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { AudioClipInspector } from "@/editorlab/edit/audio-inspector"
import { ClipCanvas } from "@/editorlab/edit/clip-canvas"
import { EditShortcuts } from "@/editorlab/edit/edit-shortcuts"
import { EditToolbar } from "@/editorlab/edit/edit-toolbar"
import {
  AUDIO_TRACK_HEIGHT,
  DRAG_THRESHOLD_PX,
  EDGE_HANDLE_PX,
  findSnap,
  fitPixelsPerSecond,
  formatRulerTime,
  GLOBAL_HEIGHT,
  HEADER_WIDTH,
  RULER_HEIGHT,
  rulerStep,
  SCRIPT_HEIGHT,
  SNAP_PX,
  TAIL_SECONDS,
  TRACK_GAP,
  toFrame,
  VIDEO_TRACK_HEIGHT,
} from "@/editorlab/edit/geometry"
import { AssetDragChip, MediaBin } from "@/editorlab/edit/media-bin"
import {
  type AudioItem,
  type EditItem,
  layoutAudioItems,
  layoutVideoItems,
  type VideoItem,
} from "@/editorlab/edit/model"
import {
  bladeItems,
  clipGlobalToTrack,
  moveItems,
  placeAsset,
  setAudioTrackMuted,
  setVideoTrackFlag,
  type TrimEdge,
  trimItem,
} from "@/editorlab/edit/ops"
import { ScriptPanel } from "@/editorlab/edit/script-panel"
import { setAssetDropHandler, useEditUiStore } from "@/editorlab/edit/ui-store"
import { moveBeatBoundary } from "@/editorlab/script/script"
import { cn } from "@/lib/cn"
import { useAssetStore } from "@/store/asset-store"
import { useAudioStore } from "@/store/audio-store"
import { useEditorStore } from "@/store/editor-store"
import { useLayerStore } from "@/store/layer-store"
import { useTimelineStore } from "@/store/timeline-store"
import type { EditorAsset, EditorLayer } from "@/types/editor"

type ItemRef = { id: string; kind: EditItem["kind"] }

type Drag =
  | {
      kind: "move"
      items: ItemRef[]
      originX: number
      originY: number
      started: boolean
      /** Seconds and tracks moved so far (ghost). */
      deltaTime: number
      deltaTrack: number
      primary: EditItem
    }
  | {
      kind: "trim"
      edge: TrimEdge
      item: EditItem
      originX: number
      time: number
      ripple: boolean
    }
  | { kind: "scrub" }
  | { kind: "beat"; index: number }
  | { kind: "global"; id: string; originY: number; track: number | null }

const SOURCE_KINDS = new Set(["image", "video", "plane"])

function layerTone(layer: EditorLayer): string {
  if (layer.type === "text") return "edit-clip-text"
  if (layer.kind === "effect") return "edit-clip-effect"
  if (SOURCE_KINDS.has(layer.type)) return "edit-clip-media"
  return "edit-clip-source"
}

function itemRef(item: EditItem): ItemRef {
  return { id: item.id, kind: item.kind }
}

/** Track rows top to bottom: V(n)..V1, then A1..A(n). */
function useRows(videoTracks: number, audioTracks: number) {
  return useMemo(() => {
    const rows: { kind: "audio" | "video"; track: number; top: number }[] = []
    let top = 0

    for (let track = videoTracks - 1; track >= 0; track -= 1) {
      rows.push({ kind: "video", top, track })
      top += VIDEO_TRACK_HEIGHT
    }

    top += TRACK_GAP

    for (let track = 0; track < audioTracks; track += 1) {
      rows.push({ kind: "audio", top, track })
      top += AUDIO_TRACK_HEIGHT
    }

    return { height: top, rows }
  }, [audioTracks, videoTracks])
}

export const EditTimeline = memo(function EditTimeline() {
  const layers = useLayerStore((state) => state.layers)
  const selectedLayerIds = useLayerStore((state) => state.selectedLayerIds)
  const audioClips = useAudioStore((state) => state.clips)
  const assets = useAssetStore((state) => state.assets)
  const duration = useTimelineStore((state) => state.duration)
  const frameRate = useTimelineStore((state) => state.frameRate)
  const markers = useTimelineStore((state) => state.markers)
  const beats = useTimelineStore((state) => state.scriptBeats)
  const binOpen = useEditUiStore((state) => state.binOpen)
  const scriptOpen = useEditUiStore((state) => state.scriptOpen)
  const tool = useEditUiStore((state) => state.tool)
  const ripple = useEditUiStore((state) => state.ripple)
  const zoom = useEditUiStore((state) => state.pixelsPerSecond)
  const audioSelection = useEditUiStore((state) => state.audioSelection)

  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const playheadRef = useRef<HTMLDivElement | null>(null)
  const [viewport, setViewport] = useState({ height: 200, left: 0, width: 800 })
  const [drag, setDrag] = useState<Drag | null>(null)
  const [bladeHover, setBladeHover] = useState<number | null>(null)

  const video = useMemo(
    () => layoutVideoItems(layers, duration),
    [duration, layers]
  )
  const audio = useMemo(() => layoutAudioItems(audioClips), [audioClips])
  const originalAssetById = useMemo(
    () => new Map(assets.map((asset) => [asset.id, asset])),
    [assets]
  )
  const { height: tracksHeight, rows } = useRows(
    video.trackCount,
    audio.trackCount
  )
  const showScript = beats.length > 0
  const showGlobals = video.globals.length > 0
  // Ruler and script lane stay pinned to the top while tracks scroll.
  const stickyHeight = RULER_HEIGHT + (showScript ? SCRIPT_HEIGHT : 0)
  const tracksTop = stickyHeight + (showGlobals ? GLOBAL_HEIGHT : 0)

  const pixelsPerSecond = zoom ?? fitPixelsPerSecond(viewport.width, duration)
  const contentEnd =
    Math.max(
      duration,
      ...video.items.map((item) => item.clip.end),
      ...audio.items.map((item) => item.clip.end)
    ) + TAIL_SECONDS
  const contentWidth = Math.max(
    viewport.width,
    HEADER_WIDTH + contentEnd * pixelsPerSecond
  )
  const timeToX = useCallback(
    (time: number) => HEADER_WIDTH + time * pixelsPerSecond,
    [pixelsPerSecond]
  )
  const visibleStart = Math.max(
    0,
    (viewport.left - HEADER_WIDTH) / pixelsPerSecond - 2
  )
  const visibleEnd = (viewport.left + viewport.width) / pixelsPerSecond + 2

  // Editing starts paused (the shader-toy default is to play).
  useEffect(() => {
    useTimelineStore.getState().setPlaying(false)
  }, [])

  // ------------------------------------------------------------- viewport

  useLayoutEffect(() => {
    const scroller = scrollerRef.current

    if (!scroller) return

    let frame = 0
    const measure = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() =>
        setViewport({
          height: scroller.clientHeight,
          left: scroller.scrollLeft,
          width: scroller.clientWidth,
        })
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    scroller.addEventListener("scroll", measure, { passive: true })

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      scroller.removeEventListener("scroll", measure)
    }
  }, [])

  // Ctrl/⌘ + wheel zooms around the pointer; plain wheel scrolls.
  useEffect(() => {
    const scroller = scrollerRef.current

    if (!scroller) return

    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return
      event.preventDefault()
      const rect = scroller.getBoundingClientRect()
      const pointerX = event.clientX - rect.left
      const current =
        useEditUiStore.getState().pixelsPerSecond ??
        fitPixelsPerSecond(
          scroller.clientWidth,
          useTimelineStore.getState().duration
        )
      const timeAtPointer =
        (scroller.scrollLeft + pointerX - HEADER_WIDTH) / current
      const next = current * Math.exp(-event.deltaY * 0.0025)
      useEditUiStore.getState().setPixelsPerSecond(next)
      const applied = useEditUiStore.getState().pixelsPerSecond ?? next
      requestAnimationFrame(() => {
        scroller.scrollLeft = Math.max(
          0,
          HEADER_WIDTH + timeAtPointer * applied - pointerX
        )
      })
    }
    scroller.addEventListener("wheel", onWheel, { passive: false })

    return () => scroller.removeEventListener("wheel", onWheel)
  }, [])

  // Playhead: moved outside React so playback never re-renders the tracks.
  useEffect(() => {
    const place = (time: number, playing: boolean) => {
      const element = playheadRef.current
      const scroller = scrollerRef.current

      if (!(element && scroller)) return

      const x = timeToX(time)
      element.style.transform = `translateX(${x}px)`

      // Follow the playhead while playing.
      if (
        playing &&
        (x > scroller.scrollLeft + scroller.clientWidth - 24 ||
          x < scroller.scrollLeft + HEADER_WIDTH)
      ) {
        scroller.scrollLeft = Math.max(0, x - HEADER_WIDTH - 40)
      }
    }
    const state = useTimelineStore.getState()
    place(state.currentTime, false)

    return useTimelineStore.subscribe((next, previous) => {
      if (next.currentTime !== previous.currentTime) {
        place(next.currentTime, next.isPlaying)
      }
    })
  }, [timeToX])

  // ---------------------------------------------------------- selection

  const selectedVideo = useMemo(
    () => new Set(selectedLayerIds),
    [selectedLayerIds]
  )
  const selectedAudio = useMemo(() => new Set(audioSelection), [audioSelection])

  const selectItem = (item: EditItem, additive: boolean) => {
    const ui = useEditUiStore.getState()
    const layerStore = useLayerStore.getState()

    if (item.kind === "video") {
      if (additive) {
        layerStore.selectLayerWithModifiers(item.id, { additive: true })
      } else {
        layerStore.selectLayer(item.id)
        ui.setAudioSelection([])
      }
      return
    }

    if (additive) {
      ui.setAudioSelection(
        ui.audioSelection.includes(item.id)
          ? ui.audioSelection.filter((id) => id !== item.id)
          : [...ui.audioSelection, item.id]
      )
    } else {
      ui.setAudioSelection([item.id])
      layerStore.selectLayer(null)
    }
  }

  const selectionRefs = (): ItemRef[] => [
    ...useLayerStore
      .getState()
      .selectedLayerIds.map((id) => ({ id, kind: "video" as const })),
    ...useEditUiStore
      .getState()
      .audioSelection.map((id) => ({ id, kind: "audio" as const })),
  ]

  // -------------------------------------------------------------- snapping

  const snapTargets = (exclude: ReadonlySet<string>): number[] => {
    const targets = [0, useTimelineStore.getState().currentTime]

    for (const item of video.items) {
      if (!exclude.has(item.id)) targets.push(item.clip.start, item.clip.end)
    }
    for (const item of audio.items) {
      if (!exclude.has(item.id)) targets.push(item.clip.start, item.clip.end)
    }
    for (const marker of markers) targets.push(marker.time)
    for (const beat of beats) targets.push(beat.start, beat.end)

    return targets
  }

  const snapTime = (time: number, exclude: ReadonlySet<string>): number => {
    const frame = toFrame(time, frameRate)

    if (!useEditUiStore.getState().snapping) return frame

    return (
      findSnap(time, snapTargets(exclude), SNAP_PX / pixelsPerSecond) ?? frame
    )
  }

  // ------------------------------------------------------------ pointer

  const pointerTime = (clientX: number): number => {
    const scroller = scrollerRef.current

    if (!scroller) return 0

    const rect = scroller.getBoundingClientRect()
    return Math.max(
      0,
      (clientX - rect.left + scroller.scrollLeft - HEADER_WIDTH) /
        pixelsPerSecond
    )
  }

  const rowAt = (clientY: number) => {
    const scroller = scrollerRef.current

    if (!scroller) return null

    const rect = scroller.getBoundingClientRect()
    const y = clientY - rect.top + scroller.scrollTop - tracksTop

    return (
      rows.find(
        (row) =>
          y >= row.top &&
          y <
            row.top +
              (row.kind === "video" ? VIDEO_TRACK_HEIGHT : AUDIO_TRACK_HEIGHT)
      ) ?? null
    )
  }

  const setPlayhead = (time: number) => {
    const timeline = useTimelineStore.getState()
    timeline.setPlaying(false)
    timeline.setCurrentTime(
      Math.min(timeline.duration, toFrame(time, frameRate))
    )
  }

  const beginClipPointer = (
    event: ReactPointerEvent,
    item: EditItem,
    zone: "body" | TrimEdge
  ) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()
    const locked = item.kind === "video" && item.layer.locked

    if (tool === "blade" && zone === "body") {
      if (!locked) {
        bladeItems(
          [itemRef(item)],
          snapTime(pointerTime(event.clientX), new Set())
        )
      }
      return
    }

    const additive = event.shiftKey || event.metaKey || event.ctrlKey
    const alreadySelected =
      item.kind === "video"
        ? selectedVideo.has(item.id)
        : selectedAudio.has(item.id)

    if (!alreadySelected || additive) {
      selectItem(item, additive)
    }

    if (locked) return

    useEditorStore.getState().beginInteractiveEdit()

    if (zone !== "body") {
      setDrag({
        edge: zone,
        item,
        kind: "trim",
        originX: event.clientX,
        ripple: ripple !== event.altKey,
        time: zone === "start" ? item.clip.start : item.clip.end,
      })
      return
    }

    const items =
      alreadySelected && !additive ? selectionRefs() : [itemRef(item)]
    setDrag({
      deltaTime: 0,
      deltaTrack: 0,
      items: items.length > 0 ? items : [itemRef(item)],
      kind: "move",
      originX: event.clientX,
      originY: event.clientY,
      primary: item,
      started: false,
    })
  }

  const handlePointerMove = (event: PointerEvent) => {
    if (!drag) return

    if (drag.kind === "scrub") {
      setPlayhead(pointerTime(event.clientX))
      return
    }

    if (drag.kind === "beat") {
      const time = snapTime(pointerTime(event.clientX), new Set())
      const timeline = useTimelineStore.getState()
      timeline.setScriptBeats(
        moveBeatBoundary(timeline.scriptBeats, drag.index, time)
      )
      return
    }

    if (drag.kind === "global") {
      const row = rowAt(event.clientY)
      setDrag({
        ...drag,
        track: row?.kind === "video" ? row.track : null,
      })
      return
    }

    if (drag.kind === "trim") {
      const exclude = new Set([drag.item.id])
      setDrag({ ...drag, time: snapTime(pointerTime(event.clientX), exclude) })
      return
    }

    const dx = event.clientX - drag.originX
    const dy = event.clientY - drag.originY

    if (!drag.started && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return

    const exclude = new Set(drag.items.map((item) => item.id))
    const rawDelta = dx / pixelsPerSecond
    const start = drag.primary.clip.start + rawDelta
    const end = drag.primary.clip.end + rawDelta
    const snappedStart = snapTime(start, exclude)
    const snappedEnd = snapTime(end, exclude)
    const delta =
      Math.abs(snappedStart - start) <= Math.abs(snappedEnd - end)
        ? snappedStart - drag.primary.clip.start
        : snappedEnd - drag.primary.clip.end
    const row = rowAt(event.clientY)
    const deltaTrack =
      row && row.kind === drag.primary.kind
        ? row.track - drag.primary.track
        : drag.deltaTrack

    setDrag({ ...drag, deltaTime: delta, deltaTrack, started: true })
  }

  const handlePointerUp = () => {
    if (!drag) return
    const current = drag
    setDrag(null)

    if (current.kind === "move" && current.started) {
      const videoIds = current.items
        .filter((item) => item.kind === "video")
        .map((item) => item.id)
      const audioIds = current.items
        .filter((item) => item.kind === "audio")
        .map((item) => item.id)
      moveItems({
        audioIds,
        deltaAudioTrack:
          current.primary.kind === "audio" ? current.deltaTrack : 0,
        deltaTime: current.deltaTime,
        deltaVideoTrack:
          current.primary.kind === "video" ? current.deltaTrack : 0,
        videoIds,
      })
    } else if (current.kind === "trim") {
      const original =
        current.edge === "start"
          ? current.item.clip.start
          : current.item.clip.end

      if (Math.abs(current.time - original) > 1e-6) {
        trimItem(
          itemRef(current.item),
          current.edge,
          current.time,
          current.ripple
        )
      }
    } else if (current.kind === "global" && current.track !== null) {
      clipGlobalToTrack(current.id, current.track)
    }

    if (current.kind === "move" || current.kind === "trim") {
      useEditorStore.getState().endInteractiveEdit()
    }
  }

  useEffect(() => {
    if (!drag) return
    const move = (event: PointerEvent) => handlePointerMove(event)
    const up = () => handlePointerUp()
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)

    return () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
    }
  })

  // --------------------------------------------------------- drop from bin

  const dropTarget = (
    point: { clientX: number; clientY: number },
    asset: EditorAsset | null
  ) => {
    const row = rowAt(point.clientY)
    const wantsAudio = asset?.kind === "audio"
    const kind = wantsAudio ? "audio" : "video"
    const track = row && row.kind === kind ? row.track : 0
    const length =
      asset &&
      (asset.kind === "video" || asset.kind === "audio") &&
      asset.duration
        ? asset.duration
        : 5
    const start = snapTime(pointerTime(point.clientX), new Set())
    return { kind, length, start, track } as const
  }

  const overScroller = (clientX: number, clientY: number) => {
    const rect = scrollerRef.current?.getBoundingClientRect()
    return Boolean(
      rect &&
        clientX >= rect.left + HEADER_WIDTH &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
    )
  }

  // Bin drags (pointer based): live ghost while over the tracks, place on
  // release.
  const assetDrag = useEditUiStore((state) => state.assetDrag)
  const assetGhost = (() => {
    if (!(assetDrag && overScroller(assetDrag.clientX, assetDrag.clientY))) {
      return null
    }
    const asset = useAssetStore.getState().getAssetById(assetDrag.assetId)
    return asset ? dropTarget(assetDrag, asset) : null
  })()
  const handleAssetDrop = useEffectEvent(
    (assetId: string, clientX: number, clientY: number) => {
      const asset = useAssetStore.getState().getAssetById(assetId)

      if (!(asset && overScroller(clientX, clientY))) {
        return false
      }

      const target = dropTarget({ clientX, clientY }, asset)
      placeAsset(asset, target.start, target.track)
      return true
    }
  )
  useEffect(() => {
    setAssetDropHandler((assetId, clientX, clientY) =>
      handleAssetDrop(assetId, clientX, clientY)
    )
    return () => setAssetDropHandler(null)
  }, [])

  // ------------------------------------------------------------- render

  const ghostFor = (item: EditItem) => {
    if (!drag) return null

    if (drag.kind === "move" && drag.started) {
      const moving = drag.items.some(
        (entry) => entry.id === item.id && entry.kind === item.kind
      )

      if (moving) {
        const sameKind = item.kind === drag.primary.kind
        return {
          end: item.clip.end + drag.deltaTime,
          start: Math.max(0, item.clip.start + drag.deltaTime),
          track: Math.max(0, item.track + (sameKind ? drag.deltaTrack : 0)),
        }
      }
    }

    if (drag.kind === "trim" && drag.item.id === item.id) {
      return drag.edge === "start"
        ? {
            end: item.clip.end,
            start: Math.min(drag.time, item.clip.end - 1 / frameRate),
            track: item.track,
          }
        : {
            end: Math.max(drag.time, item.clip.start + 1 / frameRate),
            start: item.clip.start,
            track: item.track,
          }
    }

    return null
  }

  const rowTop = (kind: "audio" | "video", track: number) =>
    rows.find((row) => row.kind === kind && row.track === track)?.top ?? null

  const renderClip = (item: EditItem) => {
    const ghost = ghostFor(item)
    const start = ghost?.start ?? item.clip.start
    const end = ghost?.end ?? item.clip.end
    const track = ghost?.track ?? item.track

    if (end < visibleStart || start > visibleEnd) return null

    const top = rowTop(item.kind, track)

    if (top === null) return null

    const rowHeight =
      item.kind === "video" ? VIDEO_TRACK_HEIGHT : AUDIO_TRACK_HEIGHT
    const left = timeToX(start)
    const width = Math.max(2, (end - start) * pixelsPerSecond)
    const selected =
      item.kind === "video"
        ? selectedVideo.has(item.id)
        : selectedAudio.has(item.id)
    const height = rowHeight - 6
    const visibleLeft = Math.max(0, viewport.left - left)
    const visibleWidth = Math.max(
      0,
      Math.min(width, viewport.left + viewport.width - left) - visibleLeft
    )

    let label: string
    let tone: string
    let canvas: React.ReactNode = null
    let dimmed = false
    let locked = false
    let muted = false

    if (item.kind === "video") {
      const { layer } = item
      label = layer.name
      tone = layerTone(layer)
      dimmed = !layer.visible
      locked = layer.locked
      muted = layer.clip?.audioRole === "mute"
      const asset = layer.assetId
        ? originalAssetById.get(layer.assetId)
        : undefined
      const original = layer.assetId
        ? originalAssetById.get(layer.assetId)
        : undefined

      if (
        asset &&
        original &&
        (original.kind === "video" || original.kind === "image")
      ) {
        const rate =
          typeof layer.params.playbackRate === "number" &&
          layer.params.playbackRate > 0
            ? layer.params.playbackRate
            : 1
        canvas =
          original.kind === "video" ? (
            <ClipCanvas
              assetKey={original.id}
              filmstrip
              height={height}
              pixelsPerSecond={pixelsPerSecond}
              rate={rate}
              sourceStart={
                item.clip.sourceIn +
                (ghost && drag?.kind === "trim" && drag.edge === "start"
                  ? (start - item.clip.start) * rate
                  : 0)
              }
              url={original.url}
              visibleLeft={visibleLeft}
              visibleWidth={visibleWidth}
              waveform={muted ? null : "strip"}
              waveformColor="rgb(255 255 255 / 0.8)"
            />
          ) : (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-80"
              style={{
                backgroundImage: `url("${asset.url}")`,
                backgroundSize: `${height * 1.78}px ${height}px`,
                backgroundRepeat: "repeat-x",
              }}
            />
          )
      }
    } else {
      const { clip } = item
      label = clip.name
      tone = `edit-clip-audio-${clip.role}`
      muted = Boolean(clip.muted)
      const asset = originalAssetById.get(clip.assetId)

      if (asset) {
        canvas = (
          <ClipCanvas
            assetKey={asset.id}
            filmstrip={false}
            height={height}
            pixelsPerSecond={pixelsPerSecond}
            rate={1}
            sourceStart={
              clip.sourceIn +
              (ghost && drag?.kind === "trim" && drag.edge === "start"
                ? start - clip.start
                : 0)
            }
            url={asset.url}
            visibleLeft={visibleLeft}
            visibleWidth={visibleWidth}
            waveform="full"
            waveformColor="--edit-waveform"
          />
        )
      }
    }

    const fadeIn = item.clip.fadeIn * pixelsPerSecond
    const fadeOut = item.clip.fadeOut * pixelsPerSecond

    return (
      <div
        aria-label={`${label}, ${start.toFixed(2)}s to ${end.toFixed(2)}s`}
        className={cn(
          "edit-clip absolute overflow-hidden rounded-[6px] border",
          tone,
          selected ? "edit-clip-selected" : "",
          dimmed && "opacity-40",
          muted && "edit-clip-muted",
          ghost && "z-20 shadow-[0_6px_18px_rgba(0,0,0,0.25)]",
          tool === "blade" && "cursor-crosshair",
          tool !== "blade" && (locked ? "cursor-not-allowed" : "cursor-grab")
        )}
        data-edit-clip={item.kind}
        data-selected={selected ? "true" : undefined}
        key={`${item.kind}:${item.id}`}
        onDoubleClick={() => setPlayhead(item.clip.start)}
        onPointerDown={(event) => beginClipPointer(event, item, "body")}
        onPointerLeave={() => setBladeHover(null)}
        onPointerMove={(event) => {
          if (tool === "blade")
            setBladeHover(snapTime(pointerTime(event.clientX), new Set()))
        }}
        role="button"
        style={{ height, left, top: tracksTop + top + 3, width }}
        tabIndex={-1}
      >
        {canvas}
        {fadeIn > 1 ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-black/45 to-transparent"
            style={{ width: fadeIn }}
          />
        ) : null}
        {fadeOut > 1 ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 bg-gradient-to-l from-black/45 to-transparent"
            style={{ width: fadeOut }}
          />
        ) : null}
        <span
          className="edit-clip-label pointer-events-none absolute top-[3px] left-[6px] max-w-[calc(100%-12px)] truncate font-[var(--ds-font-mono)] text-[10px] leading-[13px]"
          style={{ left: Math.max(6, visibleLeft + 6) }}
        >
          {item.kind === "audio" ? "♪ " : ""}
          {label}
        </span>
        {!locked && tool === "select" ? (
          <>
            <span
              aria-hidden="true"
              className="edit-trim-handle absolute inset-y-0 left-0 cursor-ew-resize"
              onPointerDown={(event) => beginClipPointer(event, item, "start")}
              style={{ width: Math.min(EDGE_HANDLE_PX, width / 3) }}
            />
            <span
              aria-hidden="true"
              className="edit-trim-handle absolute inset-y-0 right-0 cursor-ew-resize"
              onPointerDown={(event) => beginClipPointer(event, item, "end")}
              style={{ width: Math.min(EDGE_HANDLE_PX, width / 3) }}
            />
          </>
        ) : null}
      </div>
    )
  }

  // Ruler ticks for the visible range only.
  const step = rulerStep(pixelsPerSecond, frameRate)
  const ticks: number[] = []
  for (
    let tick = Math.max(0, Math.floor(visibleStart / step) * step);
    tick <= visibleEnd;
    tick += step
  ) {
    ticks.push(tick)
  }

  const trackHeaders = rows.map((row) => {
    const items =
      row.kind === "video"
        ? video.items.filter((item) => item.track === row.track)
        : audio.items.filter((item) => item.track === row.track)
    const hidden =
      row.kind === "video" &&
      items.length > 0 &&
      items.every((item) => item.kind === "video" && !item.layer.visible)
    const locked =
      row.kind === "video" &&
      items.length > 0 &&
      items.every((item) => item.kind === "video" && item.layer.locked)
    const muted =
      row.kind === "audio" &&
      items.length > 0 &&
      items.every((item) => item.kind === "audio" && item.clip.muted)
    const name = `${row.kind === "video" ? "V" : "A"}${row.track + 1}`
    const hint =
      row.kind === "audio"
        ? (["Narration", "Music", "Ambience"][row.track] ?? "")
        : ""

    return (
      <div
        className="edit-track-header absolute flex items-center gap-1 border-[var(--ds-border-divider)] border-b pr-1 pl-2"
        key={`${row.kind}${row.track}`}
        style={{
          height:
            row.kind === "video" ? VIDEO_TRACK_HEIGHT : AUDIO_TRACK_HEIGHT,
          left: 0,
          top: tracksTop + row.top,
          width: HEADER_WIDTH,
        }}
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-[var(--ds-font-mono)] text-[11px] leading-[13px] text-[var(--ds-color-text-primary)]">
            {name}
          </span>
          {hint ? (
            <span className="truncate text-[9px] leading-[11px] text-[var(--ds-color-text-muted)]">
              {hint}
            </span>
          ) : null}
        </span>
        {row.kind === "video" ? (
          <>
            <button
              aria-label={hidden ? `Show ${name}` : `Hide ${name}`}
              className="edit-track-toggle"
              disabled={items.length === 0}
              onClick={() => setVideoTrackFlag(row.track, "visible", hidden)}
              type="button"
            >
              {hidden ? (
                <EyeClosedIcon height={12} width={12} />
              ) : (
                <EyeOpenIcon height={12} width={12} />
              )}
            </button>
            <button
              aria-label={locked ? `Unlock ${name}` : `Lock ${name}`}
              className="edit-track-toggle"
              disabled={items.length === 0}
              onClick={() => setVideoTrackFlag(row.track, "locked", !locked)}
              type="button"
            >
              {locked ? (
                <LockClosedIcon height={12} width={12} />
              ) : (
                <LockOpen1Icon height={12} width={12} />
              )}
            </button>
          </>
        ) : (
          <button
            aria-label={muted ? `Unmute ${name}` : `Mute ${name}`}
            className="edit-track-toggle"
            disabled={items.length === 0}
            onClick={() => setAudioTrackMuted(row.track, !muted)}
            type="button"
          >
            {muted ? (
              <SpeakerOffIcon height={12} width={12} />
            ) : (
              <SpeakerLoudIcon height={12} width={12} />
            )}
          </button>
        )}
      </div>
    )
  })

  const contentHeight = tracksTop + tracksHeight + 8

  return (
    <div
      className="edit-timeline relative flex h-full min-h-0 w-full flex-col"
      data-edit-timeline=""
    >
      <EditShortcuts scrollerRef={scrollerRef} />
      <EditToolbar />
      <AudioClipInspector />
      <div className="flex min-h-0 flex-1">
        {binOpen ? <MediaBin /> : null}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: pointer surface of the timeline; keyboard editing is EditShortcuts */}
        <div
          className="relative min-w-0 flex-1 overflow-auto overscroll-contain [scrollbar-width:thin]"
          data-edit-scroller=""
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return
            event.preventDefault()
            event.dataTransfer.dropEffect = "copy"
          }}
          onDrop={async (event) => {
            if (!event.dataTransfer.types.includes("Files")) return
            event.preventDefault()

            // Files from the desktop: import, then place one after another.
            let cursor = snapTime(pointerTime(event.clientX), new Set())
            const row = rowAt(event.clientY)

            for (const file of Array.from(event.dataTransfer.files)) {
              try {
                const loaded = await useAssetStore.getState().loadAsset(file)
                const placed = placeAsset(
                  loaded,
                  cursor,
                  row && (row.kind === "audio") === (loaded.kind === "audio")
                    ? row.track
                    : undefined
                )
                if (placed) {
                  cursor +=
                    loaded.kind === "video" || loaded.kind === "audio"
                      ? (loaded.duration ?? 5)
                      : 5
                }
              } catch {
                // Unsupported file: skip it.
              }
            }
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            // Empty track area: deselect and move the playhead.
            useLayerStore.getState().selectLayer(null)
            useEditUiStore.getState().setAudioSelection([])
            setPlayhead(pointerTime(event.clientX))
          }}
          ref={scrollerRef}
        >
          <div
            className="relative"
            style={{ height: contentHeight, width: contentWidth }}
          >
            {/* Ruler (sticky to the top) */}
            <div
              className="edit-ruler sticky top-0 z-30 cursor-ew-resize border-[var(--ds-border-divider)] border-b"
              onPointerDown={(event) => {
                if (event.button !== 0) return
                event.stopPropagation()
                setPlayhead(pointerTime(event.clientX))
                setDrag({ kind: "scrub" })
              }}
              style={{ height: stickyHeight, width: contentWidth }}
            >
              {ticks.map((tick) => (
                <span
                  className="pointer-events-none absolute top-0 flex flex-col justify-end"
                  key={tick}
                  style={{ height: RULER_HEIGHT, left: timeToX(tick) }}
                >
                  <span className="ml-1 font-[var(--ds-font-mono)] text-[9.5px] leading-3 text-[var(--ds-color-text-muted)]">
                    {formatRulerTime(tick, step, frameRate)}
                  </span>
                  <span className="mt-0.5 h-[7px] w-px bg-[var(--ds-border-divider)]" />
                </span>
              ))}
              {markers.map((marker) => (
                <span
                  className="edit-marker pointer-events-none absolute top-0 h-full w-px"
                  key={marker.id}
                  style={{ left: timeToX(marker.time) }}
                  title={marker.label}
                />
              ))}
              {showScript ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 w-full border-[var(--ds-border-divider)] border-t"
                  style={{ top: RULER_HEIGHT }}
                />
              ) : null}
              {beats.map((beat, index) => {
                if (beat.end < visibleStart || beat.start > visibleEnd)
                  return null
                const left = timeToX(beat.start)
                const width = Math.max(
                  2,
                  (beat.end - beat.start) * pixelsPerSecond
                )
                return (
                  <div
                    className="edit-beat absolute overflow-hidden rounded-[5px] border px-1.5"
                    key={beat.id}
                    onPointerDown={(event) => {
                      if (event.button !== 0) return
                      event.stopPropagation()
                      setPlayhead(beat.start)
                    }}
                    style={{
                      height: SCRIPT_HEIGHT - 6,
                      left,
                      top: RULER_HEIGHT + 3,
                      width,
                    }}
                    title={
                      beat.note ? `${beat.text}\n\n[${beat.note}]` : beat.text
                    }
                  >
                    <span className="block truncate text-[10.5px] leading-[14px] text-[var(--ds-color-text-primary)]">
                      {beat.text}
                    </span>
                    {beat.note ? (
                      <span className="block truncate font-[var(--ds-font-mono)] text-[9px] leading-[11px] text-[var(--ds-color-text-muted)]">
                        {beat.note}
                      </span>
                    ) : null}
                    <span
                      aria-hidden="true"
                      className="edit-trim-handle absolute inset-y-0 right-0 w-[6px] cursor-ew-resize"
                      onPointerDown={(event) => {
                        if (event.button !== 0) return
                        event.stopPropagation()
                        setDrag({ index, kind: "beat" })
                      }}
                      title="Drag to move the boundary to the next beat"
                    />
                  </div>
                )
              })}
              <div
                className="edit-corner sticky left-0 z-10 flex h-full flex-col border-[var(--ds-border-divider)] border-r"
                style={{ width: HEADER_WIDTH }}
              >
                <span
                  className="flex items-center px-2 font-[var(--ds-font-mono)] text-[9.5px] text-[var(--ds-color-text-muted)]"
                  style={{ height: RULER_HEIGHT }}
                >
                  {frameRate} fps
                </span>
                {showScript ? (
                  <span
                    className="flex items-center border-[var(--ds-border-divider)] border-t px-2 text-[10.5px] text-[var(--ds-color-text-secondary)]"
                    style={{ height: SCRIPT_HEIGHT }}
                  >
                    Script
                  </span>
                ) : null}
              </div>
            </div>

            {/* Track headers (sticky to the left) */}
            <div
              className="edit-header-column sticky left-0 z-[25] border-[var(--ds-border-divider)] border-r"
              style={{
                height: contentHeight - stickyHeight,
                width: HEADER_WIDTH,
              }}
            >
              {showGlobals ? (
                <div
                  className="absolute left-0 flex items-center border-[var(--ds-border-divider)] border-b pl-2"
                  style={{ height: GLOBAL_HEIGHT, top: 0, width: HEADER_WIDTH }}
                >
                  <span className="text-[10px] text-[var(--ds-color-text-muted)]">
                    Always on
                  </span>
                </div>
              ) : null}
              <div className="absolute left-0" style={{ top: -stickyHeight }}>
                {trackHeaders}
              </div>
            </div>

            {/* Always-on layers (no clip): drag onto a track to cut them. */}
            {showGlobals ? (
              <div
                className="absolute flex items-center gap-1 border-[var(--ds-border-divider)] border-b"
                style={{
                  height: GLOBAL_HEIGHT,
                  left: viewport.left + HEADER_WIDTH + 4,
                  top: stickyHeight,
                  width: Math.max(0, viewport.width - HEADER_WIDTH - 8),
                }}
              >
                {video.globals.map((item) => (
                  <button
                    className={cn(
                      "edit-global-chip shrink-0 cursor-grab rounded-[5px] border px-1.5 font-[var(--ds-font-mono)] text-[10px] leading-[15px]",
                      selectedVideo.has(item.id) && "edit-clip-selected",
                      !item.layer.visible && "opacity-45"
                    )}
                    key={item.id}
                    onPointerDown={(event) => {
                      if (event.button !== 0) return
                      event.stopPropagation()
                      selectItem(item, event.shiftKey || event.metaKey)
                      setDrag({
                        id: item.id,
                        kind: "global",
                        originY: event.clientY,
                        track: null,
                      })
                    }}
                    title="On for the whole video. Drag onto a track to give it a start and end."
                    type="button"
                  >
                    {item.layer.name}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Track backgrounds */}
            {rows.map((row) => (
              <div
                className={cn(
                  "edit-track-row absolute border-[var(--ds-border-divider)] border-b",
                  drag?.kind === "global" &&
                    drag.track === row.track &&
                    row.kind === "video" &&
                    "edit-track-drop",
                  assetGhost &&
                    assetGhost.kind === row.kind &&
                    assetGhost.track === row.track &&
                    "edit-track-drop"
                )}
                key={`row-${row.kind}${row.track}`}
                style={{
                  height:
                    row.kind === "video"
                      ? VIDEO_TRACK_HEIGHT
                      : AUDIO_TRACK_HEIGHT,
                  left: 0,
                  top: tracksTop + row.top,
                  width: contentWidth,
                }}
              />
            ))}

            {video.items.map(renderClip)}
            {audio.items.map(renderClip)}

            {assetGhost ? (
              <div
                className="edit-drop-ghost pointer-events-none absolute rounded-[6px] border-2 border-dashed"
                style={{
                  height:
                    (assetGhost.kind === "video"
                      ? VIDEO_TRACK_HEIGHT
                      : AUDIO_TRACK_HEIGHT) - 6,
                  left: timeToX(assetGhost.start),
                  top:
                    tracksTop +
                    (rowTop(assetGhost.kind, assetGhost.track) ?? 0) +
                    3,
                  width: assetGhost.length * pixelsPerSecond,
                }}
              />
            ) : null}

            {bladeHover !== null && tool === "blade" ? (
              <div
                className="edit-blade-line pointer-events-none absolute z-30 w-px"
                style={{
                  height: tracksHeight,
                  left: timeToX(bladeHover),
                  top: tracksTop,
                }}
              />
            ) : null}

            {/* Playhead */}
            <div
              className="edit-playhead pointer-events-none absolute top-0 left-0 z-40"
              ref={playheadRef}
              style={{ height: contentHeight }}
            >
              <span className="edit-playhead-cap absolute -left-[5px] top-[2px] h-[10px] w-[11px]" />
              <span className="absolute top-0 left-0 h-full w-px bg-current" />
            </div>
          </div>
        </div>
      </div>
      {scriptOpen ? <ScriptPanel /> : null}
      <AssetDragChip />
    </div>
  )
})

export type { AudioItem, VideoItem }
