"use client"

import {
  CursorArrowIcon,
  FileTextIcon,
  ScissorsIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "@radix-ui/react-icons"
import { useRef } from "react"
import { IconButton } from "@/components/ui/icon-button"
import { Select } from "@/components/ui/select"
import { fitPixelsPerSecond } from "@/editorlab/edit/geometry"
import { deleteItems, splitAtPlayhead } from "@/editorlab/edit/ops"
import { useEditUiStore } from "@/editorlab/edit/ui-store"
import { DEFAULT_AUDIO_DUCKING } from "@/lib/editor/audio-clips"
import { addCaptionLayer, addLowerThird } from "@/lib/editor/clip-editing"
import { parseSubtitles } from "@/lib/editor/subtitles"
import { useAudioStore } from "@/store/audio-store"
import { useEditorStore } from "@/store/editor-store"
import { useLayerStore } from "@/store/layer-store"
import { useTimelineStore } from "@/store/timeline-store"
import type { RenderScale } from "@/types/editor"

const QUALITY_OPTIONS = [
  { label: "Preview: Full", value: "1" },
  { label: "Preview: 3/4", value: "0.75" },
  { label: "Preview: Half", value: "0.5" },
]

function Divider() {
  return (
    <span
      aria-hidden="true"
      className="mx-0.5 block h-4 w-px shrink-0 rounded-full bg-[var(--ds-border-divider)]"
    />
  )
}

function TextButton({
  active,
  children,
  onClick,
  tooltip,
  disabled,
}: {
  active?: boolean
  children: React.ReactNode
  disabled?: boolean
  onClick: () => void
  tooltip: string
}) {
  return (
    <IconButton
      aria-label={tooltip}
      className="h-7 w-auto px-2.5 text-[11.5px]"
      disabled={disabled}
      onClick={onClick}
      selected={active}
      tooltip={tooltip}
      uiSound="none"
    >
      {children}
    </IconButton>
  )
}

export function EditToolbar() {
  const tool = useEditUiStore((state) => state.tool)
  const snapping = useEditUiStore((state) => state.snapping)
  const ripple = useEditUiStore((state) => state.ripple)
  const binOpen = useEditUiStore((state) => state.binOpen)
  const scriptOpen = useEditUiStore((state) => state.scriptOpen)
  const zoom = useEditUiStore((state) => state.pixelsPerSecond)
  const audioSelection = useEditUiStore((state) => state.audioSelection)
  const selectedLayerIds = useLayerStore((state) => state.selectedLayerIds)
  const ducking = useAudioStore((state) => state.ducking)
  const renderScale = useEditorStore((state) => state.renderScale)
  const captionInputRef = useRef<HTMLInputElement | null>(null)
  const ui = useEditUiStore.getState
  const hasSelection = selectedLayerIds.length + audioSelection.length > 0
  const duck = ducking ?? DEFAULT_AUDIO_DUCKING

  const zoomBy = (factor: number) => {
    const scroller = document.querySelector<HTMLElement>("[data-edit-scroller]")
    const width = scroller?.clientWidth ?? 800
    const current =
      ui().pixelsPerSecond ??
      fitPixelsPerSecond(width, useTimelineStore.getState().duration)
    ui().setPixelsPerSecond(current * factor)
  }

  const selection = () => [
    ...useLayerStore
      .getState()
      .selectedLayerIds.map((id) => ({ id, kind: "video" as const })),
    ...ui().audioSelection.map((id) => ({ id, kind: "audio" as const })),
  ]

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1 border-[var(--ds-border-divider)] border-b px-2 py-1">
      <TextButton
        active={binOpen}
        onClick={() => ui().setBinOpen(!binOpen)}
        tooltip="Media bin"
      >
        Media
      </TextButton>
      <Divider />
      <IconButton
        aria-label="Select tool (V)"
        className="h-7 w-7"
        onClick={() => ui().setTool("select")}
        selected={tool === "select"}
        tooltip="Select (V)"
        uiSound="none"
      >
        <CursorArrowIcon height={14} width={14} />
      </IconButton>
      <IconButton
        aria-label="Blade tool (C)"
        className="h-7 w-7"
        onClick={() => ui().setTool("blade")}
        selected={tool === "blade"}
        tooltip="Blade: click a clip to cut it (C)"
        uiSound="none"
      >
        <ScissorsIcon height={14} width={14} />
      </IconButton>
      <TextButton
        active={snapping}
        onClick={() => ui().setSnapping(!snapping)}
        tooltip="Snap to clips, playhead, markers and script beats (S)"
      >
        Snap
      </TextButton>
      <TextButton
        active={ripple}
        onClick={() => ui().setRipple(!ripple)}
        tooltip="Ripple trims: later clips on the track follow (hold Alt to flip)"
      >
        Ripple
      </TextButton>
      <Divider />
      <TextButton
        onClick={() => splitAtPlayhead(selection())}
        tooltip="Cut at the playhead (B or ⌘K)"
      >
        Cut
      </TextButton>
      <TextButton
        disabled={!hasSelection}
        onClick={() => deleteItems(selection(), true)}
        tooltip="Delete and close the gap on its track (Shift+Delete)"
      >
        Ripple delete
      </TextButton>
      <Divider />
      <TextButton
        onClick={() => addLowerThird()}
        tooltip="Add a name/role lower third at the playhead"
      >
        + Lower third
      </TextButton>
      <TextButton
        onClick={() => captionInputRef.current?.click()}
        tooltip="Import an SRT/VTT file as captions"
      >
        + Captions
      </TextButton>
      <input
        accept=".srt,.vtt,text/vtt,application/x-subrip"
        className="hidden"
        onChange={async (event) => {
          const file = event.target.files?.[0]
          event.target.value = ""
          if (!file) return
          const cues = parseSubtitles(await file.text())
          if (cues.length > 0) addCaptionLayer(cues)
        }}
        ref={captionInputRef}
        type="file"
      />
      <IconButton
        aria-label="Script to timeline"
        className="h-7 w-auto gap-1.5 px-2.5 text-[11.5px]"
        onClick={() => ui().setScriptOpen(!scriptOpen)}
        selected={scriptOpen}
        tooltip="Paste the narration script and lay it out as beats"
        uiSound="none"
      >
        <FileTextIcon height={13} width={13} />
        Script
      </IconButton>
      <TextButton
        active={duck.enabled}
        onClick={() =>
          useAudioStore
            .getState()
            .setDucking({ ...duck, enabled: !duck.enabled })
        }
        tooltip={`Lower music and ambience ${duck.amountDb} dB under narration`}
      >
        Duck
      </TextButton>

      <div className="ml-auto flex items-center gap-1">
        <div className="w-[128px]">
          <Select
            onValueChange={(value) =>
              useEditorStore
                .getState()
                .setRenderScale(Number(value) as RenderScale)
            }
            options={QUALITY_OPTIONS}
            triggerClassName="h-7 text-[11px]"
            value={String(renderScale)}
          />
        </div>
        <Divider />
        <IconButton
          aria-label="Zoom out (-)"
          className="h-7 w-7"
          onClick={() => zoomBy(1 / 1.5)}
          tooltip="Zoom out (-)"
          uiSound="none"
        >
          <ZoomOutIcon height={14} width={14} />
        </IconButton>
        <TextButton
          active={zoom === null}
          onClick={() => ui().setPixelsPerSecond(null)}
          tooltip="Fit the whole timeline (\)"
        >
          Fit
        </TextButton>
        <IconButton
          aria-label="Zoom in (=)"
          className="h-7 w-7"
          onClick={() => zoomBy(1.5)}
          tooltip="Zoom in (=)"
          uiSound="none"
        >
          <ZoomInIcon height={14} width={14} />
        </IconButton>
      </div>
    </div>
  )
}
