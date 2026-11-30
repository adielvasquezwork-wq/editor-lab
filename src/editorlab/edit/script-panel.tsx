"use client"

import { Cross2Icon } from "@radix-ui/react-icons"
import { useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { NumberInput } from "@/components/ui/number-input"
import { useEditUiStore } from "@/editorlab/edit/ui-store"
import { useDockedTimelineSpace } from "@/editorlab/edit/use-docked-layout"
import {
  countWords,
  DEFAULT_WORDS_PER_MINUTE,
  fitBeatsToSpan,
  parseScript,
  readingSeconds,
  timeBeatsByReading,
} from "@/editorlab/script/script"
import { useAudioStore } from "@/store/audio-store"
import { useTimelineStore } from "@/store/timeline-store"

const DRAFT_KEY = "editorlab-script-draft"

function readDraft(): string {
  try {
    return localStorage.getItem(DRAFT_KEY) ?? ""
  } catch {
    return ""
  }
}

function formatLength(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const rest = Math.round(seconds % 60)
  return `${minutes}:${String(rest).padStart(2, "0")}`
}

/**
 * Script to timeline: paste the narration, get one beat per paragraph on
 * the script lane (timed by reading speed or fitted to the recorded
 * narration), then drop B-roll under each beat. Beat edges are snap targets.
 */
export function ScriptPanel() {
  const [text, setText] = useState(readDraft)
  const dockedSpace = useDockedTimelineSpace()
  const [wordsPerMinute, setWordsPerMinute] = useState(DEFAULT_WORDS_PER_MINUTE)
  const beats = useTimelineStore((state) => state.scriptBeats)
  const audioClips = useAudioStore((state) => state.clips)
  const parsed = useMemo(() => parseScript(text), [text])
  const narration = useMemo(() => {
    const spoken = audioClips.filter(
      (clip) => clip.role === "dialogue" && !clip.muted
    )
    if (spoken.length === 0) return null
    return {
      end: Math.max(...spoken.map((clip) => clip.end)),
      start: Math.min(...spoken.map((clip) => clip.start)),
    }
  }, [audioClips])
  const words = parsed.reduce((sum, beat) => sum + countWords(beat.text), 0)
  const estimate = parsed.reduce(
    (sum, beat) => sum + readingSeconds(beat.text, wordsPerMinute),
    0
  )

  const remember = (value: string) => {
    setText(value)
    try {
      localStorage.setItem(DRAFT_KEY, value)
    } catch {
      // Storage unavailable: the draft just isn't kept.
    }
  }

  const apply = (next: ReturnType<typeof timeBeatsByReading>) => {
    const timeline = useTimelineStore.getState()
    timeline.setScriptBeats(next)
    const end = next.at(-1)?.end ?? 0
    if (end > timeline.duration) timeline.setDuration(Math.ceil(end))
  }

  if (typeof document === "undefined") {
    return null
  }

  return createPortal(
    <div
      aria-label="Script to timeline"
      className="fixed left-4 z-[60] flex w-[360px] flex-col gap-2 rounded-[14px] border border-[var(--ds-border-divider)] bg-[var(--skin-popup,rgb(250_250_251/0.94))] p-3 shadow-[0_18px_44px_-14px_rgb(0_0_0/0.3)] backdrop-blur-[18px]"
      role="dialog"
      style={{ bottom: dockedSpace + 8, top: 76 }}
    >
      <div className="flex items-center">
        <span className="type-label mr-auto text-[var(--ds-color-text-primary)]">
          Script to timeline
        </span>
        <IconButton
          aria-label="Close script panel"
          className="h-6 w-6"
          onClick={() => useEditUiStore.getState().setScriptOpen(false)}
          uiSound="none"
        >
          <Cross2Icon height={12} width={12} />
        </IconButton>
      </div>
      <textarea
        aria-label="Narration script"
        className="min-h-0 flex-1 resize-none rounded-[8px] border border-[var(--ds-border-divider)] bg-[var(--ds-color-surface-control)] p-2 text-[12px] leading-[17px] text-[var(--ds-color-text-primary)] outline-none placeholder:text-[var(--ds-color-text-muted)] focus:border-[var(--ds-border-active)]"
        onChange={(event) => remember(event.target.value)}
        placeholder={
          "Paste the narration. One beat per paragraph.\n\n[archive: 1969 launch]\nIn the summer of 1969, half a billion people watched…\n\nDirections in [brackets] or lines starting with # become notes on the beat."
        }
        spellCheck
        value={text}
      />
      <div className="flex items-center gap-2 font-[var(--ds-font-mono)] text-[10.5px] text-[var(--ds-color-text-muted)]">
        <span className="mr-auto">
          {parsed.length} beat{parsed.length === 1 ? "" : "s"} · {words} words ·
          ~{formatLength(estimate)}
        </span>
        <span>wpm</span>
        <div className="w-[64px]">
          <NumberInput
            aria-label="Reading speed, words per minute"
            max={300}
            min={60}
            onChange={(value) => setWordsPerMinute(Math.round(value))}
            step={5}
            value={wordsPerMinute}
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <Button
          disabled={parsed.length === 0}
          onClick={() =>
            apply(
              timeBeatsByReading(
                parsed,
                useTimelineStore.getState().currentTime,
                wordsPerMinute
              )
            )
          }
          size="compact"
          tooltip="Lay the beats out from the playhead at the reading speed"
          variant="primary"
        >
          Lay out at playhead
        </Button>
        <Button
          disabled={parsed.length === 0 || !narration}
          onClick={() =>
            narration &&
            apply(fitBeatsToSpan(parsed, narration.start, narration.end))
          }
          size="compact"
          tooltip={
            narration
              ? `Spread the beats over the narration (${formatLength(narration.start)}–${formatLength(narration.end)}) by word count`
              : "Add narration audio (Narration track) first"
          }
          variant="secondary"
        >
          Fit to narration
        </Button>
        <Button
          disabled={beats.length === 0}
          onClick={() => {
            const timeline = useTimelineStore.getState()
            for (const beat of beats) {
              const label = beat.text.split(/\s+/).slice(0, 4).join(" ")
              timeline.addMarker(beat.start, label)
            }
          }}
          size="compact"
          tooltip="A marker at the start of every beat ([ and ] jump between them)"
          variant="secondary"
        >
          Markers from beats
        </Button>
        <Button
          disabled={beats.length === 0}
          onClick={() => useTimelineStore.getState().setScriptBeats([])}
          size="compact"
          tooltip="Remove the beats from the timeline (the text stays here)"
          variant="ghost"
        >
          Clear beats
        </Button>
      </div>
    </div>,
    document.body
  )
}
