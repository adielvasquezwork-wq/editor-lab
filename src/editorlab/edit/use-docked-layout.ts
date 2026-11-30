"use client"

import { useEffect, useState } from "react"
import {
  MIN_EDIT_PANEL_HEIGHT,
  useEditDocked,
  useEditUiStore,
} from "@/editorlab/edit/ui-store"

/** Room the docked edit timeline takes at the bottom (px), or 0. */
export function useDockedTimelineSpace(): number {
  const docked = useEditDocked()
  const panelHeight = useEditUiStore((state) => state.panelHeight)
  const [windowHeight, setWindowHeight] = useState(900)

  useEffect(() => {
    const update = () => setWindowHeight(window.innerHeight)
    update()
    window.addEventListener("resize", update)
    return () => window.removeEventListener("resize", update)
  }, [])

  if (!docked) {
    return 0
  }

  // Matches the overlay: clamped panel height plus its 12 px margins.
  return (
    Math.max(MIN_EDIT_PANEL_HEIGHT, Math.min(panelHeight, windowHeight - 180)) +
    24
  )
}

/**
 * Max height for a floating side panel starting `top` px from the top, so
 * it stops above the docked timeline (undefined when not docked).
 */
export function useDockedPanelMaxHeight(top: number): number | undefined {
  const space = useDockedTimelineSpace()
  const [windowHeight, setWindowHeight] = useState(900)

  useEffect(() => {
    const update = () => setWindowHeight(window.innerHeight)
    update()
    window.addEventListener("resize", update)
    return () => window.removeEventListener("resize", update)
  }, [])

  return space > 0 ? Math.max(160, windowHeight - space - top - 4) : undefined
}
