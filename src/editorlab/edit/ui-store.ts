"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { useEditorStore } from "@/store/editor-store"

/**
 * Edit timeline UI state (not part of projects or undo). Workspace, panel
 * height, zoom, tool and snapping persist across sessions.
 */

export type TimelineWorkspace = "edit" | "keys"
export type EditTool = "blade" | "select"

export const MIN_PIXELS_PER_SECOND = 0.5
export const MAX_PIXELS_PER_SECOND = 600
export const MIN_EDIT_PANEL_HEIGHT = 220
export const DEFAULT_EDIT_PANEL_HEIGHT = 340

/** A media-bin item being dragged with the pointer (not HTML5 drag). */
export interface AssetDrag {
  assetId: string
  clientX: number
  clientY: number
}

interface EditUiState {
  assetDrag: AssetDrag | null
  setAssetDrag: (drag: AssetDrag | null) => void
  /** Audio clips selected on the edit timeline (layers use the layer store). */
  audioSelection: string[]
  binOpen: boolean
  panelHeight: number
  /** Zoom; null = fit the whole timeline. */
  pixelsPerSecond: number | null
  ripple: boolean
  scriptOpen: boolean
  snapping: boolean
  tool: EditTool
  workspace: TimelineWorkspace
  setAudioSelection: (ids: string[]) => void
  setBinOpen: (open: boolean) => void
  setPanelHeight: (height: number) => void
  setPixelsPerSecond: (pixelsPerSecond: number | null) => void
  setRipple: (ripple: boolean) => void
  setScriptOpen: (open: boolean) => void
  setSnapping: (snapping: boolean) => void
  setTool: (tool: EditTool) => void
  setWorkspace: (workspace: TimelineWorkspace) => void
}

export const useEditUiStore = create<EditUiState>()(
  persist(
    (set) => ({
      assetDrag: null,
      setAssetDrag: (assetDrag) => set({ assetDrag }),
      audioSelection: [],
      binOpen: true,
      panelHeight: DEFAULT_EDIT_PANEL_HEIGHT,
      pixelsPerSecond: null,
      ripple: false,
      scriptOpen: false,
      snapping: true,
      tool: "select",
      workspace: "edit",
      setAudioSelection: (audioSelection) => set({ audioSelection }),
      setBinOpen: (binOpen) => set({ binOpen }),
      setPanelHeight: (panelHeight) =>
        set({ panelHeight: Math.max(MIN_EDIT_PANEL_HEIGHT, panelHeight) }),
      setPixelsPerSecond: (pixelsPerSecond) =>
        set({
          pixelsPerSecond:
            pixelsPerSecond === null
              ? null
              : Math.min(
                  MAX_PIXELS_PER_SECOND,
                  Math.max(MIN_PIXELS_PER_SECOND, pixelsPerSecond)
                ),
        }),
      setRipple: (ripple) => set({ ripple }),
      setScriptOpen: (scriptOpen) => set({ scriptOpen }),
      setSnapping: (snapping) => set({ snapping }),
      setTool: (tool) => set({ tool }),
      setWorkspace: (workspace) => set({ workspace }),
    }),
    {
      name: "editorlab-edit-ui",
      partialize: (state) => ({
        binOpen: state.binOpen,
        panelHeight: state.panelHeight,
        pixelsPerSecond: state.pixelsPerSecond,
        ripple: state.ripple,
        snapping: state.snapping,
        tool: state.tool,
        workspace: state.workspace,
      }),
    }
  )
)

/** Whether the docked edit timeline is showing (the viewer sits above it). */
export function useEditDocked(): boolean {
  const workspace = useEditUiStore((state) => state.workspace)
  const open = useEditorStore(
    (state) => state.timelinePanelOpen && !state.immersiveCanvas
  )
  return workspace === "edit" && open
}

type AssetDropHandler = (
  assetId: string,
  clientX: number,
  clientY: number
) => boolean

let assetDropHandler: AssetDropHandler | null = null

/** The edit timeline registers where bin drags land. */
export function setAssetDropHandler(handler: AssetDropHandler | null): void {
  assetDropHandler = handler
}

/** Drops a dragged bin item at a screen point; false when it missed. */
export function dropAssetAt(
  assetId: string,
  clientX: number,
  clientY: number
): boolean {
  return assetDropHandler?.(assetId, clientX, clientY) ?? false
}
