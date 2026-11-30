import type { AudioClip, AudioDucking } from "@/lib/editor/audio-clips"
import { EDITORLAB_EFFECT_LAYER_TYPES } from "@/editorlab/effects/ids"
import type { LayerClip } from "@/lib/editor/clip"
import type { SubtitleCue } from "@/lib/editor/subtitles"
import type {
  ColorCurve as _ColorCurve,
  ColorCurveChannelId as _ColorCurveChannelId,
  ColorCurvePoint as _ColorCurvePoint,
  SceneColorCurves as _SceneColorCurves,
} from "@/lib/color-curves"
import { createDefaultColorCurves } from "@/lib/color-curves"
import type {
  CubicBezierPoints as _CubicBezierPoints,
  KeyframeEasing as _KeyframeEasing,
} from "@/lib/easing-curve"

export type CubicBezierPoints = _CubicBezierPoints
export type KeyframeEasing = _KeyframeEasing
export type ColorCurvePoint = _ColorCurvePoint
export type ColorCurve = _ColorCurve
export type ColorCurveChannelId = _ColorCurveChannelId
export type SceneColorCurves = _SceneColorCurves

export const LAYER_KINDS = ["source", "effect", "model", "group"] as const
export type LayerKind = (typeof LAYER_KINDS)[number]

export const SOURCE_LAYER_TYPES = [
  "image",
  "video",
  "plane",
  "gradient",
  "shape",
  "text",
  "fluid",
  "pixel-trail",
  "magnify-lens",
  "live",
  "custom-shader",
] as const
export type SourceLayerType = (typeof SOURCE_LAYER_TYPES)[number]

export const EFFECT_LAYER_TYPES = [
  "photographic-cells",
  "displaced-rings",
  "annotations",
  "ascii",
  "blob-tracking",
  "bloom",
  "circuit-bent",
  "directional-blur",
  "fluted-glass",
  "ink",
  "pattern",
  "plotter",
  "posterize",
  "color-lut",
  "threshold",
  "gradient-map",
  "lumen-print",
  "grain",
  "signal-rot",
  "dot-grid",
  "erosion",
  "relief",
  "flares",
  "focus-blur",
  "glass",
  "connected-dots",
  "photocopy",
  "outline",
  "crt",
  "dithering",
  "halftone",
  "particle-grid",
  "pixelation",
  "pixel-sorting",
  "slice",
  "smear",
  "blur",
  "edge-detect",
  "displacement-map",
  "chromatic-aberration",
  "voxel",
  ...EDITORLAB_EFFECT_LAYER_TYPES,
] as const
export type EffectLayerType = (typeof EFFECT_LAYER_TYPES)[number]

export const MODEL_LAYER_TYPES = ["model"] as const
export type ModelLayerType = (typeof MODEL_LAYER_TYPES)[number]

export type LayerType =
  | SourceLayerType
  | EffectLayerType
  | ModelLayerType
  | "group"

export const BLEND_MODES = [
  "normal",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "hard-light",
  "soft-light",
  "difference",
  "exclusion",
  "hue",
  "saturation",
  "color",
  "luminosity",
] as const
export type BlendMode = (typeof BLEND_MODES)[number]

export const LAYER_COMPOSITE_MODES = ["filter", "mask"] as const
export type LayerCompositeMode = (typeof LAYER_COMPOSITE_MODES)[number]

export const MASK_SOURCES = [
  "luminance",
  "alpha",
  "red",
  "green",
  "blue",
] as const
export type MaskSource = (typeof MASK_SOURCES)[number]

export const MASK_MODES = ["multiply", "stencil"] as const
export type MaskMode = (typeof MASK_MODES)[number]

export const TEXT_ANCHORS = [
  "top-left",
  "top-center",
  "top-right",
  "center-left",
  "center",
  "center-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
] as const
export type TextAnchor = (typeof TEXT_ANCHORS)[number]

export interface MaskConfig {
  invert: boolean
  mode: MaskMode
  source: MaskSource
}

export const LAYER_MASK_SHAPES = [
  "none",
  "linear",
  "radial",
  "ellipse",
  "rectangle",
  "brush",
  "depth",
] as const
export type LayerMaskShape = (typeof LAYER_MASK_SHAPES)[number]

export const LAYER_MASK_SCOPES = ["effect", "content"] as const
export type LayerMaskScope = (typeof LAYER_MASK_SCOPES)[number]

export interface LayerMask {
  shape: LayerMaskShape
  scope: LayerMaskScope
  enabled: boolean
  invert: boolean
  center: [number, number]
  size: [number, number]
  rotation: number
  feather: number
  paint: string
}

export const DEFAULT_LAYER_MASK: LayerMask = {
  shape: "none",
  scope: "effect",
  enabled: true,
  invert: false,
  center: [0, 0],
  size: [0.5, 0.5],
  rotation: 0,
  feather: 0.01,
  paint: "",
}

export const ASSET_KINDS = [
  "image",
  "video",
  "model",
  "environment",
  "audio",
] as const
export type AssetKind = (typeof ASSET_KINDS)[number]

export type Vector2 = { x: number; y: number }
export type Size = { width: number; height: number }

export type ParameterValue =
  | number
  | string
  | boolean
  | [number, number]
  | [number, number, number]

export type ParameterType =
  | "number"
  | "boolean"
  | "select"
  | "color"
  | "vec2"
  | "vec3"
  | "text"

export type ParameterVisibilityCondition = {
  key: string
} & (
  | {
      equals: boolean | number | string
    }
  | {
      gte: number
    }
  | {
      notEquals: boolean | number | string
    }
  | {
      oneOf: readonly (boolean | number | string)[]
    }
)

type ParameterDefinitionBase<
  TType extends ParameterType,
  TValue extends ParameterValue,
> = {
  animatable?: boolean
  defaultValue: TValue
  description?: string
  group?: string
  key: string
  label: string
  type: TType
  visibleWhen?: ParameterVisibilityCondition
}

export type NumberParameterDefinition = ParameterDefinitionBase<
  "number",
  number
> & {
  input?: "float" | "int"
  max?: number
  min?: number
  step?: number
  unit?: string
}

export type BooleanParameterDefinition = ParameterDefinitionBase<
  "boolean",
  boolean
>

export type SelectParameterDefinition = ParameterDefinitionBase<
  "select",
  string
> & {
  options: readonly {
    label: string
    value: string
  }[]
  ui?: "anchor-grid"
}

export type ColorParameterDefinition = ParameterDefinitionBase<"color", string>

export type TextParameterDefinition = ParameterDefinitionBase<
  "text",
  string
> & {
  interpolate?: "gradient"
  maxLength?: number
  multiline?: boolean
}

export type Vec2ParameterDefinition = ParameterDefinitionBase<
  "vec2",
  [number, number]
> & {
  max?: number
  min?: number
  step?: number
  ui?: "fields"
}

export type Vec3ParameterDefinition = ParameterDefinitionBase<
  "vec3",
  [number, number, number]
> & {
  max?: number
  min?: number
  step?: number
}

export type ParameterDefinition =
  | NumberParameterDefinition
  | BooleanParameterDefinition
  | SelectParameterDefinition
  | ColorParameterDefinition
  | TextParameterDefinition
  | Vec2ParameterDefinition
  | Vec3ParameterDefinition

export type ParameterDefinitions = readonly ParameterDefinition[]
export type LayerParameterValues = Record<string, ParameterValue>

export type LayerFrameAdjustment = {
  hue: number
  opacity: number
  saturation: number
}

export type FluidInteractionEvent = {
  dx: number
  dy: number
  time: number
  x: number
  y: number
}

export const DEFAULT_MASK_CONFIG: MaskConfig = {
  invert: false,
  mode: "multiply",
  source: "luminance",
}

export interface BaseLayer {
  /** Original data for a layer unavailable in this version; never rendered. */
  unavailableLayer?: Record<string, unknown>

  /**
   * Timeline range this layer occupies (video-editing clip). Absent/null keeps
   * the legacy behaviour: the layer is always present and video loops.
   */
  clip?: LayerClip | null

  /**
   * Stepped timing ("on twos/threes"): the layer, and every layer inside it
   * when it is a group, is evaluated at time held for `n` frames. Keyframes,
   * shader time and video frames all step; layers outside keep full rate.
   */
  timeStep?: LayerTimeStep | null

  /**
   * Freeze frame: the layer (or everything in the group) holds the frame at
   * `from` for `length` seconds, then resumes from where it paused.
   */
  freeze?: LayerFreeze | null

  /**
   * Text layers only: timed captions (SRT/VTT). When present the layer shows
   * the cue at the playhead instead of its static text, and hides between
   * cues.
   */
  subtitles?: SubtitleCue[] | null

  parentId?: string | null
  assetId: string | null
  depthAssetId?: string | null
  environmentAssetId?: string | null
  patternAssetIds?: string[]
  blendMode: BlendMode
  compositeMode: LayerCompositeMode
  expanded: boolean
  hue: number
  id: string
  fluidInteractionEvents?: FluidInteractionEvent[]
  kind: LayerKind
  locked: boolean
  mask?: LayerMask | null
  maskConfig: MaskConfig
  name: string
  opacity: number
  params: LayerParameterValues
  runtimeError: string | null
  saturation: number
  type: LayerType
  visible: boolean
}

export interface SourceLayer extends BaseLayer {
  kind: "source"
  type: SourceLayerType
}

export interface EffectLayer extends BaseLayer {
  kind: "effect"
  type: EffectLayerType
}

export interface ModelLayer extends BaseLayer {
  kind: "model"
  type: "model"
}

export interface GroupLayer extends BaseLayer {
  kind: "group"
  type: "group"
}

export type EditorLayer = SourceLayer | EffectLayer | ModelLayer | GroupLayer

export type AssetStatus = "idle" | "loading" | "ready" | "error"

export type AssetSource = "local" | "remote"

export interface EditorAsset {
  createdAt: string
  duration: number | null
  error: string | null
  fileName: string
  id: string
  kind: AssetKind
  mimeType: string
  sizeBytes: number
  source: AssetSource
  status: AssetStatus
  url: string
  width: number | null
  height: number | null
}

export const TIMELINE_INTERPOLATIONS = ["linear", "smooth", "step"] as const
export type TimelineInterpolation = (typeof TIMELINE_INTERPOLATIONS)[number]

export type LayerAnimatableProperty =
  | "opacity"
  | "hue"
  | "saturation"
  | "visible"
export type AnimatableValueType =
  | Exclude<ParameterType, "text">
  | "boolean"
  | "gradient"

export type AnimatedPropertyBinding =
  | {
      kind: "layer"
      label: string
      property: LayerAnimatableProperty
      valueType: "boolean" | "number"
    }
  | {
      key: string
      kind: "param"
      label: string
      valueType: AnimatableValueType
    }

export interface TimelineKeyframe {
  id: string
  time: number
  value: ParameterValue
  easing: KeyframeEasing
}

export interface TimelineTrack {
  binding: AnimatedPropertyBinding
  easing?: KeyframeEasing
  enabled: boolean
  id: string
  interpolation?: TimelineInterpolation
  keyframes: TimelineKeyframe[]
  layerId: string
}

/** A named point on the timeline (a cut, a beat, a note). */
export interface TimelineMarker {
  id: string
  label: string
  time: number
}

export interface TimelineStateSnapshot {
  currentTime: number
  duration: number
  /** Project frame rate; optional so older snapshots still type-check. */
  frameRate?: number
  isPlaying: boolean
  loop: boolean
  selectedKeyframeId: string | null
  selectedKeyframeIds: string[]
  selectedTrackId: string | null
  tracks: TimelineTrack[]
}

export const AUDIO_BAND_IDS = ["bass", "mid", "high", "level"] as const
export type AudioBandId = (typeof AUDIO_BAND_IDS)[number]

export interface AudioBandConfig {
  attackMs: number
  gainDb: number
  highHz: number
  lowHz: number
  releaseMs: number
}

export type AudioSourceRef =
  | { assetId: string; kind: "asset" }
  | { kind: "video-layer"; layerId: string }

export type AudioLinkComponent = "all" | "x" | "y" | "z"

export interface AudioLink {
  band: AudioBandId
  binding: AnimatedPropertyBinding
  component?: AudioLinkComponent
  enabled: boolean
  id: string
  layerId: string
  outMax: number
  outMin: number
  threshold?: number
  quantize?: boolean
}

export interface EditorAudioSnapshot {
  bands: Record<AudioBandId, AudioBandConfig>
  links: AudioLink[]
  offsetSeconds: number
  source: AudioSourceRef | null
  /** Timeline audio clips (music, VO, ambience). Omitted when empty. */
  clips?: AudioClip[]
  /** Music/ambience ducking under dialogue. Omitted = defaults. */
  ducking?: AudioDucking
}

export type SidebarView = "properties" | "scene"
export type MobileEditorPanel =
  | "none"
  | "layers"
  | "properties"
  | "scene"
  | "actions"

export const COMPOSITION_ASPECTS = [
  "screen",
  "16:9",
  "9:16",
  "4:3",
  "3:4",
  "1:1",
  "custom",
] as const
export type CompositionAspect = (typeof COMPOSITION_ASPECTS)[number]

export interface SceneConfig {
  backgroundColor: string
  compositionAspect: CompositionAspect
  compositionWidth: number
  compositionHeight: number
  exposure: number
  brightness: number
  contrast: number
  saturation: number
  vibrance: number
  hue: number
  temperature: number
  tint: number
  invert: boolean
  channelMixer: {
    rr: number
    rg: number
    rb: number
    gr: number
    gg: number
    gb: number
    br: number
    bg: number
    bb: number
  }
  colorCurves: SceneColorCurves
  clampMin: number
  clampGamma: number
  clampMax: number
  quantizeEnabled: boolean
  quantizeLevels: number
  colorMap: { stops: { position: number; color: string }[] } | null
  grid?: LayoutGrid
  /** Cinema bars to a target aspect (applied last). Absent = off. */
  letterbox?: SceneLetterbox | undefined
}

export interface LayerFreeze {
  /** Project time (seconds) of the frame to hold. */
  from: number
  /** How long the hold lasts, in seconds. */
  length: number
}

export interface LayerTimeStep {
  /** Frames each pose is held for (2 = on twos). */
  n: number
  /** Frame rate the steps are counted in; match the export fps for exact repeats. */
  fps: number
  /** Shifts the cadence by this many frames. */
  offset: number
}

export interface SceneLetterbox {
  /** Target width/height (e.g. 2, 2.39). Wider than the frame adds bars top/bottom; narrower adds side bars. */
  aspect: number
  color: string
}

export const DEFAULT_SCENE_LETTERBOX: SceneLetterbox = {
  aspect: 2.39,
  color: "#000000",
}

export interface LayoutGrid {
  visible: boolean
  columns: number
  rows: number
  gap: number
  margin: number
  opacity: number
}

export const DEFAULT_LAYOUT_GRID: LayoutGrid = {
  visible: false,
  columns: 12,
  rows: 0,
  gap: 20,
  margin: 40,
  opacity: 0.06,
}

export const DEFAULT_SCENE_CONFIG: SceneConfig = {
  backgroundColor: "#080808",
  compositionAspect: "screen",
  compositionWidth: 1920,
  compositionHeight: 1080,
  exposure: 0,
  brightness: 0,
  contrast: 0,
  saturation: 1,
  vibrance: 0,
  hue: 0,
  temperature: 0,
  tint: 0,
  invert: false,
  channelMixer: {
    rr: 1,
    rg: 0,
    rb: 0,
    gr: 0,
    gg: 1,
    gb: 0,
    br: 0,
    bg: 0,
    bb: 1,
  },
  colorCurves: createDefaultColorCurves(),
  clampMin: 0,
  clampGamma: 1,
  clampMax: 1,
  quantizeEnabled: false,
  quantizeLevels: 256,
  colorMap: null,
}

export type RenderScale = 1 | 0.75 | 0.5
export type WebGPUStatus =
  | "idle"
  | "unsupported"
  | "initializing"
  | "ready"
  | "error"

export interface EditorStateSnapshot {
  canvasSize: Size
  immersiveCanvas: boolean
  interactiveEditDepth: number
  outputSize: Size
  panOffset: Vector2
  renderScale: RenderScale
  sceneConfig: SceneConfig
  sidebars: {
    left: boolean
    right: boolean
  }
  sidebarView: SidebarView
  theme: "dark" | "light"
  timelineAutoKey: boolean
  timelinePanelOpen: boolean
  webgpuError: string | null
  webgpuStatus: WebGPUStatus
  zoom: number
}

export interface EditorHistorySnapshot {
  sceneConfig: SceneConfig
  selectedLayerIds?: string[]
  audio: EditorAudioSnapshot
  hoveredLayerId: string | null
  layers: EditorLayer[]
  selectedLayerId: string | null
  timeline: Pick<
    TimelineStateSnapshot,
    | "currentTime"
    | "duration"
    | "loop"
    | "selectedKeyframeId"
    | "selectedKeyframeIds"
    | "selectedTrackId"
    | "tracks"
  >
}

export interface HistoryEntry {
  id: string
  label: string
  snapshot: EditorHistorySnapshot
  timestamp: number
}

export interface ExportImageConfig {
  format: "png"
  size: Size
}

export interface ExportVideoConfig {
  duration: number
  format: "mp4" | "webm"
  fps: number
  size: Size
}

export interface PresetAssetReference {
  fileName: string
  id: string
  kind: AssetKind
  duration?: number | null
  height?: number | null
  mimeType?: string
  sha256?: string
  sizeBytes?: number
  url?: string
  width?: number | null
}

export interface ProjectPresetConfig {
  assets: PresetAssetReference[]
  exportedAt: string
  layers: EditorLayer[]
  selectedLayerId: string | null
  timeline: Pick<TimelineStateSnapshot, "duration" | "loop" | "tracks"> & {
    /** Project frame rate; absent in older files (24). */
    frameRate?: number
    /** Timeline markers; absent in older files. */
    markers?: TimelineMarker[]
    /** Narration script beats; absent in older files. */
    script?: { end: number; id: string; note?: string; start: number; text: string }[]
  }
  version: number
}

export interface LayerDefinition {
  assetKind?: AssetKind
  defaultName: string
  kind: LayerKind
  params: ParameterDefinitions
  type: LayerType
}
