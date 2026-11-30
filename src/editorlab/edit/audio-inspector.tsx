"use client"

import { Button } from "@/components/ui/button"
import { NumberInput } from "@/components/ui/number-input"
import { useEditUiStore } from "@/editorlab/edit/ui-store"
import {
  AUDIO_CLIP_ROLES,
  type AudioClip,
  type AudioClipRole,
} from "@/lib/editor/audio-clips"
import { useAudioStore } from "@/store/audio-store"

const ROLE_LABELS: Record<AudioClipRole, string> = {
  ambience: "Ambience",
  dialogue: "Narration / dialogue (ducks music)",
  music: "Music",
}

function gainToDb(gain: number): string {
  if (gain <= 0.0001) return "-∞ dB"
  const db = 20 * Math.log10(gain)
  return `${db >= 0 ? "+" : ""}${db.toFixed(1)} dB`
}

/** Inline controls for the selected audio clip (audio clips are not layers). */
export function AudioClipInspector() {
  const selection = useEditUiStore((state) => state.audioSelection)
  const clips = useAudioStore((state) => state.clips)
  const clip =
    selection.length === 1
      ? (clips.find((entry) => entry.id === selection[0]) ?? null)
      : null

  if (!clip) {
    return null
  }

  const patch = (next: Partial<Omit<AudioClip, "id">>) =>
    useAudioStore.getState().updateAudioClip(clip.id, next)
  const length = clip.end - clip.start

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-[var(--ds-border-divider)] border-b px-2 py-1">
      <span className="max-w-[180px] truncate font-[var(--ds-font-mono)] text-[11px] text-[var(--ds-color-text-primary)]">
        ♪ {clip.name}
      </span>
      <select
        aria-label="Audio role"
        className="h-6 rounded-[6px] border border-[var(--ds-border-divider)] bg-[var(--ds-color-surface-control)] px-1.5 text-[11px] text-[var(--ds-color-text-secondary)]"
        onChange={(event) =>
          patch({ role: event.target.value as AudioClipRole })
        }
        value={clip.role}
      >
        {AUDIO_CLIP_ROLES.map((role) => (
          <option key={role} value={role}>
            {ROLE_LABELS[role]}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-1.5">
        <span className="text-[10.5px] text-[var(--ds-color-text-muted)]">
          Volume
        </span>
        <input
          aria-label="Volume"
          max={2}
          min={0}
          onChange={(event) => patch({ volume: Number(event.target.value) })}
          step={0.01}
          type="range"
          value={clip.volume}
        />
        <span className="w-[52px] font-[var(--ds-font-mono)] text-[10px] text-[var(--ds-color-text-muted)]">
          {gainToDb(clip.volume)}
        </span>
      </label>
      <div className="flex w-[108px] items-center gap-1">
        <span className="text-[10.5px] text-[var(--ds-color-text-muted)]">
          Fade in
        </span>
        <NumberInput
          aria-label="Fade in seconds"
          min={0}
          onChange={(fadeIn) =>
            patch({
              fadeIn: Math.min(Math.max(0, fadeIn), length - clip.fadeOut),
            })
          }
          step={0.1}
          value={clip.fadeIn}
        />
      </div>
      <div className="flex w-[114px] items-center gap-1">
        <span className="text-[10.5px] text-[var(--ds-color-text-muted)]">
          Fade out
        </span>
        <NumberInput
          aria-label="Fade out seconds"
          min={0}
          onChange={(fadeOut) =>
            patch({
              fadeOut: Math.min(Math.max(0, fadeOut), length - clip.fadeIn),
            })
          }
          step={0.1}
          value={clip.fadeOut}
        />
      </div>
      <Button
        onClick={() => patch({ muted: !clip.muted })}
        size="compact"
        variant="ghost"
      >
        {clip.muted ? "Unmute" : "Mute"}
      </Button>
    </div>
  )
}
