"use client"

import { type RefObject, useEffect, useEffectEvent } from "react"
import { fitPixelsPerSecond } from "@/editorlab/edit/geometry"
import {
  deleteItems,
  jumpToEdit,
  nudgeItems,
  rippleTrimToPlayhead,
  splitAtPlayhead,
} from "@/editorlab/edit/ops"
import { useEditUiStore } from "@/editorlab/edit/ui-store"
import { isEditableTarget } from "@/lib/editor/is-editable-target"
import { useLayerStore } from "@/store/layer-store"
import { useTimelineStore } from "@/store/timeline-store"

/**
 * NLE keys while the edit timeline is docked. Runs in the capture phase so
 * edit-aware versions (track-preserving cuts, per-track ripple) win over
 * the editor's layer shortcuts for the same keys.
 *
 * Space: play/pause (hold Space and drag still pans the canvas) · J/K/L:
 * reverse/stop/play · V/C: select/blade · S: snapping · B or ⌘K: cut at the
 * playhead · Q/W: ripple-trim start/end to the playhead · ↑/↓: previous /
 * next edit · Alt+←/→: nudge a frame (Shift: ten) · Delete: lift ·
 * Shift+Delete: ripple delete · =/-: zoom · \: fit.
 */
export function EditShortcuts({
  scrollerRef,
}: {
  scrollerRef: RefObject<HTMLDivElement | null>
}) {
  const selection = () => [
    ...useLayerStore
      .getState()
      .selectedLayerIds.map((id) => ({ id, kind: "video" as const })),
    ...useEditUiStore
      .getState()
      .audioSelection.map((id) => ({ id, kind: "audio" as const })),
  ]

  const zoomBy = (factor: number) => {
    const ui = useEditUiStore.getState()
    const width = scrollerRef.current?.clientWidth ?? 800
    const current =
      ui.pixelsPerSecond ??
      fitPixelsPerSecond(width, useTimelineStore.getState().duration)
    ui.setPixelsPerSecond(current * factor)
  }

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (isEditableTarget(event.target) || event.defaultPrevented) {
      return
    }

    const timeline = useTimelineStore.getState()
    const ui = useEditUiStore.getState()
    const modifier = event.metaKey || event.ctrlKey
    const key = event.key.toLowerCase()
    const focused = document.activeElement
    const nothingFocused =
      !focused || focused === document.body || focused.tagName === "CANVAS"
    const handled = () => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }

    if (modifier && !event.altKey && key === "k") {
      handled()
      splitAtPlayhead(selection())
      return
    }

    if (modifier || event.altKey) {
      if (
        event.altKey &&
        !modifier &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight")
      ) {
        const items = selection()
        if (items.length === 0) return
        handled()
        nudgeItems(
          items,
          (event.key === "ArrowRight" ? 1 : -1) * (event.shiftKey ? 10 : 1)
        )
      }
      return
    }

    if (event.key === "Backspace" || event.key === "Delete") {
      const items = selection()
      if (items.length === 0) return
      handled()
      deleteItems(items, event.shiftKey)
      ui.setAudioSelection([])
      return
    }

    if (
      (event.key === "ArrowUp" || event.key === "ArrowDown") &&
      nothingFocused
    ) {
      handled()
      jumpToEdit(event.key === "ArrowDown" ? 1 : -1)
      return
    }

    if (event.shiftKey && key !== "=" && key !== "+") {
      return
    }

    switch (key) {
      case "b":
        handled()
        splitAtPlayhead(selection())
        return
      case "v":
        handled()
        ui.setTool("select")
        return
      case "c":
        handled()
        ui.setTool("blade")
        return
      case "s":
        handled()
        ui.setSnapping(!ui.snapping)
        return
      case "q":
      case "w":
        handled()
        rippleTrimToPlayhead(key === "q" ? "start" : "end", selection())
        return
      case "k":
        handled()
        stopShuttle()
        timeline.setPlaying(false)
        return
      case "l":
        handled()
        stopShuttle()
        timeline.setPlaying(true)
        return
      case "j":
        handled()
        timeline.setPlaying(false)
        startReverseShuttle()
        return
      case "=":
      case "+":
        handled()
        zoomBy(1.5)
        return
      case "-":
      case "_":
        handled()
        zoomBy(1 / 1.5)
        return
      case "\\":
        handled()
        ui.setPixelsPerSecond(null)
        return
      default:
    }
  })

  useEffect(() => {
    // Space taps toggle playback; a Space held for a canvas pan-drag does not.
    let spaceDown = false
    let spaceUsed = false

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === " " && !isEditableTarget(event.target)) {
        if (!event.repeat) {
          spaceDown = true
          spaceUsed = false
        }
        return
      }

      handleKeyDown(event)
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== " " || !spaceDown) return
      spaceDown = false

      if (!(spaceUsed || isEditableTarget(event.target))) {
        event.preventDefault()
        stopShuttle()
        useTimelineStore.getState().togglePlaying()
      }
    }
    const onPointerDown = () => {
      if (spaceDown) spaceUsed = true
    }

    window.addEventListener("keydown", onKeyDown, true)
    window.addEventListener("keyup", onKeyUp, true)
    window.addEventListener("pointerdown", onPointerDown, true)

    return () => {
      window.removeEventListener("keydown", onKeyDown, true)
      window.removeEventListener("keyup", onKeyUp, true)
      window.removeEventListener("pointerdown", onPointerDown, true)
      stopShuttle()
    }
  }, [])

  return null
}

// J: play backwards at normal speed (exact frames, so it is a scrub).
let shuttleFrame: number | null = null

function stopShuttle(): void {
  if (shuttleFrame !== null) {
    cancelAnimationFrame(shuttleFrame)
    shuttleFrame = null
  }
}

function startReverseShuttle(): void {
  stopShuttle()
  let last = performance.now()
  const step = (now: number) => {
    const timeline = useTimelineStore.getState()
    const next = timeline.currentTime - (now - last) / 1000
    last = now

    if (next <= 0 || timeline.isPlaying) {
      if (next <= 0) timeline.setCurrentTime(0)
      shuttleFrame = null
      return
    }

    timeline.setCurrentTime(next)
    shuttleFrame = requestAnimationFrame(step)
  }
  shuttleFrame = requestAnimationFrame(step)
}
