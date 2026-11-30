import { beforeEach, describe, expect, test } from "bun:test"
import {
  carveRange,
  collectEditPoints,
  layoutAudioItems,
  layoutVideoItems,
  stackOrderForTracks,
} from "@/editorlab/edit/model"
import {
  appendAsset,
  bladeItems,
  clipGlobalToTrack,
  deleteItems,
  getEditLayout,
  jumpToEdit,
  moveItems,
  placeAsset,
  rippleTrimToPlayhead,
  splitAtPlayhead,
  trimItem,
} from "@/editorlab/edit/ops"
import type { AudioClip } from "@/lib/editor/audio-clips"
import { createClip, type LayerClip } from "@/lib/editor/clip"
import { createLayer } from "@/lib/editor/layers"
import { useAssetStore } from "@/store/asset-store"
import { useAudioStore } from "@/store/audio-store"
import { useLayerStore } from "@/store/layer-store"
import { useTimelineStore } from "@/store/timeline-store"
import type { EditorAsset, EditorLayer } from "@/types/editor"

const asset = (
  id: string,
  kind: EditorAsset["kind"],
  duration: number | null,
  fileName = `${id}.mp4`
): EditorAsset => ({
  createdAt: "",
  duration,
  error: null,
  fileName,
  height: 1080,
  id,
  kind,
  mimeType: "",
  sizeBytes: 1,
  source: "local",
  status: "ready",
  url: `blob:${id}`,
  width: 1920,
})

const clipLayer = (
  name: string,
  start: number,
  end: number,
  extra: Partial<LayerClip> = {}
): EditorLayer => ({
  ...createLayer("video"),
  assetId: "a",
  clip: { ...createClip(start, end - start, 0), ...extra },
  id: name,
  name,
})

const audioClip = (
  id: string,
  start: number,
  end: number,
  extra: Partial<AudioClip> = {}
): AudioClip => ({
  assetId: "vo",
  end,
  fadeIn: 0,
  fadeOut: 0,
  id,
  name: id,
  role: "dialogue",
  sourceIn: 0,
  start,
  volume: 1,
  ...extra,
})

const layers = () => useLayerStore.getState().layers
const clipOf = (id: string) =>
  useLayerStore.getState().getLayerById(id)?.clip ?? null
const span = (id: string) => {
  const clip = clipOf(id)
  return clip ? [round(clip.start), round(clip.end)] : null
}
const round = (value: number) => Math.round(value * 1000) / 1000
const audioSpan = (id: string) => {
  const clip = useAudioStore.getState().clips.find((entry) => entry.id === id)
  return clip
    ? [round(clip.start), round(clip.end), round(clip.sourceIn)]
    : null
}
const trackOf = (id: string) =>
  getEditLayout().video.items.find((item) => item.id === id)?.track

function setup(stack: EditorLayer[], audio: AudioClip[] = []) {
  useAssetStore
    .getState()
    .replaceAssets([
      asset("a", "video", 20),
      asset("vo", "audio", 60, "narration VO.wav"),
      asset("song", "audio", 90, "track.mp3"),
      asset("still", "image", null, "photo.jpg"),
    ])
  useLayerStore.getState().replaceState(stack, null, null, [])
  useAudioStore.getState().replaceState({
    bands: [],
    clips: audio,
    links: [],
    offsetSeconds: 0,
    source: null,
  } as never)
  useTimelineStore.getState().setDuration(30)
  useTimelineStore.getState().setCurrentTime(0)
}

describe("edit timeline layout", () => {
  test("clips without a stored track stack upward where they overlap", () => {
    // Layer list is top first: c over b over a.
    const stack = [
      clipLayer("c", 2, 6),
      clipLayer("b", 8, 12),
      clipLayer("a", 0, 10),
    ]
    const { items, trackCount, globals } = layoutVideoItems(stack, 30)
    const track = (id: string) => items.find((item) => item.id === id)?.track
    expect([track("a"), track("b"), track("c")]).toEqual([0, 1, 1])
    expect(trackCount).toBe(3)
    expect(globals).toEqual([])
  })

  test("layers without a clip are always-on globals, not track clips", () => {
    const stack = [clipLayer("a", 0, 4), createLayer("vignette")]
    const { globals, items } = layoutVideoItems(stack, 30)
    expect(items.map((item) => item.id)).toEqual(["a"])
    expect(globals).toHaveLength(1)
  })

  test("stored tracks win and the stack follows them", () => {
    const stack = [
      clipLayer("x", 0, 4, { track: 0 }),
      clipLayer("y", 0, 4, { track: 2 }),
    ]
    const trackMap = new Map(
      layoutVideoItems(stack, 30).items.map((item) => [item.id, item.track])
    )
    const reordered = stackOrderForTracks(stack, trackMap)
    expect(reordered?.map((layer) => layer.id)).toEqual(["y", "x"])
    expect(stackOrderForTracks(reordered!, trackMap)).toBeNull()
  })

  test("audio goes to its role's track and bumps up on overlap", () => {
    const { items } = layoutAudioItems([
      audioClip("vo1", 0, 10),
      audioClip("vo2", 5, 12),
      audioClip("m", 0, 30, { role: "music" }),
    ])
    expect(items.map((item) => item.track)).toEqual([0, 1, 2])
  })

  test("edit points and carving", () => {
    const { items } = layoutVideoItems(
      [clipLayer("a", 1, 3), clipLayer("b", 3, 5)],
      10
    )
    expect(collectEditPoints(items, [0, 10])).toEqual([0, 1, 3, 5, 10])
    expect(carveRange({ end: 10, start: 0 }, 4, 6)).toEqual([
      { end: 4, start: 0 },
      { end: 10, start: 6 },
    ])
    expect(carveRange({ end: 10, start: 0 }, -1, 11)).toEqual([])
  })
})

describe("edit operations", () => {
  beforeEach(() => setup([]))

  test("placing assets: video on V1, stills get 5 s, audio by file name", () => {
    const video = placeAsset(asset("a", "video", 20), 2, 0)!
    expect(span(video.id)).toEqual([2, 22])
    expect(trackOf(video.id)).toBe(0)
    const still = appendAsset(useAssetStore.getState().getAssetById("still")!)!
    expect(span(still.id)).toEqual([22, 27])
    const vo = appendAsset(useAssetStore.getState().getAssetById("vo")!)!
    const music = appendAsset(useAssetStore.getState().getAssetById("song")!)!
    const audio = getEditLayout().audio.items
    expect(audio.find((item) => item.id === vo.id)?.track).toBe(0)
    expect(audio.find((item) => item.id === music.id)?.track).toBe(1)
    // The timeline grows to fit.
    expect(useTimelineStore.getState().duration).toBe(90)
  })

  test("dropping a clip overwrites what it lands on (split in the middle)", () => {
    setup([clipLayer("top", 20, 22), clipLayer("base", 0, 10, { track: 0 })])
    moveItems({
      audioIds: [],
      deltaAudioTrack: 0,
      deltaTime: -16,
      deltaVideoTrack: 0,
      videoIds: ["top"],
    })
    // "top" was auto-placed on V1 too (no overlap), now at 4..6.
    expect(span("top")).toEqual([4, 6])
    const base = getEditLayout()
      .video.items.filter((item) => item.track === 0 && item.id !== "top")
      .map((item) => [
        round(item.clip.start),
        round(item.clip.end),
        round(item.clip.sourceIn),
      ])
      .sort((a, b) => a[0]! - b[0]!)
    // Left part keeps its source; right part continues the source at 6 s.
    expect(base).toEqual([
      [0, 4, 0],
      [6, 10, 6],
    ])
  })

  test("moving to a higher track restacks the layers", () => {
    setup([
      clipLayer("b", 0, 5, { track: 1 }),
      clipLayer("a", 0, 5, { track: 0 }),
    ])
    moveItems({
      audioIds: [],
      deltaAudioTrack: 0,
      deltaTime: 0,
      deltaVideoTrack: 2,
      videoIds: ["a"],
    })
    expect(trackOf("a")).toBe(2)
    expect(layers().map((layer) => layer.id)).toEqual(["a", "b"])
  })

  test("a move cannot go before zero", () => {
    setup([clipLayer("a", 1, 3, { track: 0 })])
    moveItems({
      audioIds: [],
      deltaAudioTrack: 0,
      deltaTime: -5,
      deltaVideoTrack: 0,
      videoIds: ["a"],
    })
    expect(span("a")).toEqual([0, 2])
  })

  test("ripple delete closes the gap on that track only", () => {
    setup(
      [
        clipLayer("v3", 8, 10, { track: 0 }),
        clipLayer("v2", 4, 8, { track: 0 }),
        clipLayer("v1", 0, 4, { track: 0 }),
        clipLayer("broll", 9, 11, { track: 1 }),
      ],
      [audioClip("vo", 0, 20, { track: 0 })]
    )
    deleteItems([{ id: "v2", kind: "video" }], true)
    expect(span("v3")).toEqual([4, 6])
    expect(span("broll")).toEqual([9, 11])
    expect(audioSpan("vo")).toEqual([0, 20, 0])
    expect(clipOf("v2")).toBeNull()
  })

  test("trim with ripple shifts later clips on the track", () => {
    setup([
      clipLayer("b", 5, 8, { track: 0 }),
      clipLayer("a", 0, 5, { track: 0 }),
    ])
    trimItem({ id: "a", kind: "video" }, "end", 3, true)
    expect(span("a")).toEqual([0, 3])
    expect(span("b")).toEqual([3, 6])
    // Start ripple keeps the clip in place and advances its source.
    trimItem({ id: "b", kind: "video" }, "start", 4, true)
    expect(span("b")).toEqual([3, 5])
    expect(round(clipOf("b")!.sourceIn)).toBe(1)
  })

  test("a plain trim extending into a neighbour overwrites it", () => {
    setup([
      clipLayer("b", 5, 8, { track: 0 }),
      clipLayer("a", 0, 4, { track: 0 }),
    ])
    trimItem({ id: "a", kind: "video" }, "end", 6, false)
    expect(span("a")).toEqual([0, 6])
    expect(span("b")).toEqual([6, 8])
  })

  test("Q and W trim to the playhead and close up", () => {
    setup([
      clipLayer("b", 6, 9, { track: 0 }),
      clipLayer("a", 0, 6, { track: 0 }),
    ])
    useTimelineStore.getState().setCurrentTime(4)
    expect(rippleTrimToPlayhead("end", [])).toBe(true)
    expect(span("a")).toEqual([0, 4])
    expect(span("b")).toEqual([4, 7])
    useTimelineStore.getState().setCurrentTime(1)
    rippleTrimToPlayhead("start", [])
    expect(span("a")).toEqual([0, 3])
    expect(round(clipOf("a")!.sourceIn)).toBe(1)
    expect(span("b")).toEqual([3, 6])
    expect(useTimelineStore.getState().currentTime).toBe(0)
  })

  test("split at playhead cuts everything under it, keeping tracks", () => {
    setup(
      [clipLayer("a", 0, 10, { track: 0 }), clipLayer("b", 2, 6, { track: 1 })],
      [audioClip("vo", 0, 8, { track: 0 })]
    )
    useTimelineStore.getState().setCurrentTime(4)
    const created = splitAtPlayhead([])
    expect(created).toHaveLength(3)
    expect(span("a")).toEqual([0, 4])
    expect(span("b")).toEqual([2, 4])
    const right = created.find((id) => id !== "vo" && trackOf(id) === 1)!
    expect(span(right)).toEqual([4, 6])
    const rightAudio = created.find((id) =>
      useAudioStore.getState().clips.some((clip) => clip.id === id)
    )!
    expect(audioSpan(rightAudio)).toEqual([4, 8, 4])
    // With a selection under the playhead, only that is cut.
    useTimelineStore.getState().setCurrentTime(1)
    expect(splitAtPlayhead([{ id: "a", kind: "video" }])).toHaveLength(1)
  })

  test("blade on an audio clip continues its source", () => {
    setup([], [audioClip("vo", 2, 10, { sourceIn: 5, track: 0 })])
    const [right] = bladeItems([{ id: "vo", kind: "audio" }], 6)
    expect(audioSpan("vo")).toEqual([2, 6, 5])
    expect(audioSpan(right!)).toEqual([6, 10, 9])
  })

  test("jumping between edit points", () => {
    setup([
      clipLayer("b", 3, 7, { track: 0 }),
      clipLayer("a", 0, 3, { track: 0 }),
    ])
    useTimelineStore.getState().setCurrentTime(1)
    jumpToEdit(1)
    expect(useTimelineStore.getState().currentTime).toBe(3)
    jumpToEdit(1)
    expect(useTimelineStore.getState().currentTime).toBe(7)
    jumpToEdit(-1)
    expect(useTimelineStore.getState().currentTime).toBe(3)
  })

  test("an always-on layer can be put on a track as a full-length clip", () => {
    const grade = { ...createLayer("vignette"), id: "grade" }
    setup([grade, clipLayer("a", 0, 5, { track: 0 })])
    clipGlobalToTrack("grade", 1)
    expect(span("grade")).toEqual([0, 30])
    expect(trackOf("grade")).toBe(1)
  })
})
