"use client"

import { PlusIcon, SpeakerLoudIcon } from "@radix-ui/react-icons"
import { memo, useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { IconButton } from "@/components/ui/icon-button"
import { getFilmstrip } from "@/editorlab/edit/media-cache"
import { appendAsset } from "@/editorlab/edit/ops"
import { cn } from "@/lib/cn"
import { useAssetStore } from "@/store/asset-store"
import { useLayerStore } from "@/store/layer-store"
import { dropAssetAt, useEditUiStore } from "@/editorlab/edit/ui-store"
import { useProxyStore } from "@/store/proxy-store"
import { useAudioStore } from "@/store/audio-store"
import type { EditorAsset } from "@/types/editor"

const BIN_KINDS = new Set(["audio", "image", "video"])
/** Sources above this long edge get a preview proxy offered. */
const PROXY_EDGE = 1920

/**
 * Dragging a bin item onto the timeline uses pointer events (not HTML5
 * drag-and-drop), so it behaves the same everywhere and shows a live ghost.
 */
function beginAssetDrag(event: React.PointerEvent, assetId: string): void {
  if (event.button !== 0 || (event.target as Element).closest("button")) {
    return
  }

  const startX = event.clientX
  const startY = event.clientY
  let dragging = false
  const ui = useEditUiStore.getState()

  const move = (moveEvent: PointerEvent) => {
    if (
      !dragging &&
      Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 5
    ) {
      return
    }

    dragging = true
    ui.setAssetDrag({
      assetId,
      clientX: moveEvent.clientX,
      clientY: moveEvent.clientY,
    })
  }
  const up = (upEvent: PointerEvent) => {
    window.removeEventListener("pointermove", move)
    window.removeEventListener("pointerup", up)
    window.removeEventListener("pointercancel", up)

    if (dragging) {
      dropAssetAt(assetId, upEvent.clientX, upEvent.clientY)
    }

    useEditUiStore.getState().setAssetDrag(null)
  }

  window.addEventListener("pointermove", move)
  window.addEventListener("pointerup", up)
  window.addEventListener("pointercancel", up)
}

/** A chip under the pointer while a bin item is dragged. */
export function AssetDragChip() {
  const drag = useEditUiStore((state) => state.assetDrag)
  const asset = useAssetStore((state) =>
    drag ? state.assets.find((entry) => entry.id === drag.assetId) : undefined
  )

  if (!(drag && asset) || typeof document === "undefined") {
    return null
  }

  return createPortal(
    <div
      className="pointer-events-none fixed z-[80] rounded-[6px] border border-[var(--ds-border-active)] bg-[var(--skin-popup,rgb(250_250_251/0.94))] px-2 py-1 font-[var(--ds-font-mono)] text-[10.5px] text-[var(--ds-color-text-primary)] shadow-[0_6px_18px_rgb(0_0_0/0.2)]"
      style={{ left: drag.clientX + 12, top: drag.clientY + 10 }}
    >
      {asset.fileName}
    </div>,
    document.body
  )
}

function formatDuration(seconds: number | null): string {
  if (!(typeof seconds === "number" && seconds > 0)) return ""
  const minutes = Math.floor(seconds / 60)
  const rest = Math.floor(seconds % 60)
  return `${minutes}:${String(rest).padStart(2, "0")}`
}

const BinThumb = memo(function BinThumb({ asset }: { asset: EditorAsset }) {
  const [src, setSrc] = useState<string | null>(
    asset.kind === "image" ? asset.url : null
  )

  useEffect(() => {
    if (asset.kind !== "video") return
    let alive = true
    void getFilmstrip(asset.id, asset.url).then((strip) => {
      const frame = strip?.frames[Math.min(1, strip.frames.length - 1)]
      if (!(alive && frame)) return
      const canvas = document.createElement("canvas")
      canvas.width = frame.bitmap.width
      canvas.height = frame.bitmap.height
      canvas.getContext("2d")?.drawImage(frame.bitmap, 0, 0)
      setSrc(canvas.toDataURL("image/jpeg", 0.8))
    })
    return () => {
      alive = false
    }
  }, [asset.id, asset.kind, asset.url])

  if (asset.kind === "audio") {
    return (
      <span className="flex h-full w-full items-center justify-center bg-[color-mix(in_oklab,#0ea5e9_16%,transparent)] text-[var(--ds-color-text-secondary)]">
        <SpeakerLoudIcon height={14} width={14} />
      </span>
    )
  }

  return src ? (
    // biome-ignore lint/performance/noImgElement: local blob/data URLs
    <img
      alt=""
      className="h-full w-full object-cover"
      draggable={false}
      src={src}
    />
  ) : (
    <span className="block h-full w-full bg-[var(--ds-color-surface-control)]" />
  )
})

/**
 * Imported footage, stills and audio. Drag onto a track, double-click (or
 * +) to append to the end of the edit. Heavy sources can get preview
 * proxies (exports always use the originals).
 */
export function MediaBin() {
  const assets = useAssetStore((state) => state.assets)
  const layers = useLayerStore((state) => state.layers)
  const audioClips = useAudioStore((state) => state.clips)
  const proxies = useProxyStore((state) => state.proxies)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState(0)
  const [dragOver, setDragOver] = useState(false)

  const items = useMemo(
    () => assets.filter((asset) => BIN_KINDS.has(asset.kind)),
    [assets]
  )
  const usage = useMemo(() => {
    const counts = new Map<string, number>()
    for (const layer of layers) {
      if (layer.assetId)
        counts.set(layer.assetId, (counts.get(layer.assetId) ?? 0) + 1)
    }
    for (const clip of audioClips) {
      counts.set(clip.assetId, (counts.get(clip.assetId) ?? 0) + 1)
    }
    return counts
  }, [audioClips, layers])
  const heavy = items.filter(
    (asset) =>
      asset.kind === "video" &&
      Math.max(asset.width ?? 0, asset.height ?? 0) > PROXY_EDGE &&
      !proxies[asset.id]
  )

  const importFiles = async (files: FileList | File[]) => {
    const list = Array.from(files)
    setBusy((count) => count + list.length)

    for (const file of list) {
      try {
        await useAssetStore.getState().loadAsset(file)
      } catch {
        // Unsupported file: skip.
      } finally {
        setBusy((count) => count - 1)
      }
    }
  }

  return (
    <aside
      aria-label="Media bin"
      className={cn(
        "flex w-[232px] shrink-0 flex-col border-[var(--ds-border-divider)] border-r",
        dragOver && "bg-[var(--ds-color-surface-control)]"
      )}
      onDragLeave={() => setDragOver(false)}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        setDragOver(true)
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        setDragOver(false)
        void importFiles(event.dataTransfer.files)
      }}
    >
      <div className="flex items-center gap-1 px-2 py-1">
        <span className="type-overline mr-auto text-[var(--ds-color-text-secondary)] uppercase">
          Media {items.length > 0 ? `· ${items.length}` : ""}
        </span>
        {heavy.length > 0 ? (
          <IconButton
            aria-label="Make preview proxies"
            className="h-6 w-auto px-2 text-[10.5px]"
            onClick={() => {
              for (const asset of heavy)
                void useProxyStore.getState().generate(asset)
            }}
            tooltip={`Make light preview copies of ${heavy.length} large clip${heavy.length === 1 ? "" : "s"} for smooth playback (export uses the originals)`}
            uiSound="none"
          >
            Proxies
          </IconButton>
        ) : null}
        <IconButton
          aria-label="Import media"
          className="h-6 w-6"
          onClick={() => inputRef.current?.click()}
          tooltip="Import footage, stills and audio"
        >
          <PlusIcon height={13} width={13} />
        </IconButton>
        <input
          accept="video/*,image/*,audio/*,.mov,.mkv,.wav,.mp3,.m4a,.flac"
          className="hidden"
          multiple
          onChange={(event) => {
            const files = event.target.files
            if (files) void importFiles(files)
            event.target.value = ""
          }}
          ref={inputRef}
          type="file"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2 [scrollbar-width:thin]">
        {items.length === 0 ? (
          <button
            className="mt-1 flex w-full flex-col items-center gap-1 rounded-[8px] border border-[var(--ds-border-divider)] border-dashed px-3 py-5 text-center"
            onClick={() => inputRef.current?.click()}
            type="button"
          >
            <span className="text-[11.5px] text-[var(--ds-color-text-secondary)]">
              Drop footage, photos, narration and music here
            </span>
            <span className="text-[10.5px] text-[var(--ds-color-text-muted)]">
              Then drag them onto the timeline
            </span>
          </button>
        ) : null}
        {busy > 0 ? (
          <p className="px-1 py-1 text-[10.5px] text-[var(--ds-color-text-muted)]">
            Importing {busy}…
          </p>
        ) : null}
        <ul className="flex flex-col gap-1">
          {items.map((asset) => {
            const proxy = proxies[asset.id]
            const uses = usage.get(asset.id) ?? 0
            return (
              <li key={asset.id}>
                <div
                  aria-selected={selected === asset.id}
                  className="edit-bin-item group flex cursor-grab touch-none items-center gap-2 rounded-[7px] border border-transparent p-1 hover:bg-[var(--ds-color-surface-control)]"
                  data-selected={selected === asset.id ? "true" : undefined}
                  onClick={() => setSelected(asset.id)}
                  onDoubleClick={() => appendAsset(asset)}
                  onPointerDown={(event) => beginAssetDrag(event, asset.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") appendAsset(asset)
                  }}
                  role="option"
                  tabIndex={0}
                  title={`${asset.fileName}\nDrag onto a track, or double-click to add it to the end.`}
                >
                  <span className="relative h-[30px] w-[52px] shrink-0 overflow-hidden rounded-[4px]">
                    <BinThumb asset={asset} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[11px] leading-[14px] text-[var(--ds-color-text-primary)]">
                      {asset.fileName}
                    </span>
                    <span className="flex gap-1.5 font-[var(--ds-font-mono)] text-[9.5px] leading-[12px] text-[var(--ds-color-text-muted)]">
                      <span>
                        {formatDuration(asset.duration) || asset.kind}
                      </span>
                      {asset.width && asset.height ? (
                        <span>
                          {Math.max(asset.width, asset.height) >= 3000
                            ? "4K"
                            : `${asset.height}p`}
                        </span>
                      ) : null}
                      {proxy?.status === "generating" ? (
                        <span>proxy {Math.round(proxy.progress * 100)}%</span>
                      ) : null}
                      {proxy?.status === "ready" ? <span>proxy</span> : null}
                      {uses > 0 ? <span>· used {uses}</span> : null}
                    </span>
                  </span>
                  <IconButton
                    aria-label={`Add ${asset.fileName} to the end`}
                    className="h-6 w-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    onClick={(event) => {
                      event.stopPropagation()
                      appendAsset(asset)
                    }}
                    tooltip="Add to the end of the edit"
                    uiSound="none"
                  >
                    <PlusIcon height={12} width={12} />
                  </IconButton>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </aside>
  )
}
