/**
 * Script to timeline: a narration script becomes beats (one per paragraph,
 * long paragraphs split at sentences) laid out on the timeline, timed by
 * reading speed or fitted to the recorded narration. Bracketed directions
 * like "[archive: 1969 launch]" are kept as the beat's note, not read.
 */

export interface ScriptBeat {
  end: number
  id: string
  /** Directions from the script ([...] or lines starting with #). */
  note?: string
  start: number
  text: string
}

/** Average narration pace for documentaries. */
export const DEFAULT_WORDS_PER_MINUTE = 150
/** Shortest beat, so a one-word line still gets room for a shot. */
export const MIN_BEAT_SECONDS = 1.5
/** Paragraphs longer than this are split into sentence groups. */
const MAX_BEAT_WORDS = 45
const TARGET_BEAT_WORDS = 28
export const MAX_SCRIPT_BEATS = 1000

export interface ParsedBeat {
  note?: string
  text: string
}

export function countWords(text: string): number {
  const words = text.trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu)
  return words ? words.length : 0
}

function splitSentences(text: string): string[] {
  return (
    text
      .match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)/g)
      ?.map((sentence) => sentence.trim())
      .filter(Boolean) ?? [text]
  )
}

function groupSentences(sentences: string[]): string[] {
  const groups: string[] = []
  let current: string[] = []
  let words = 0

  for (const sentence of sentences) {
    const count = countWords(sentence)

    if (current.length > 0 && words + count > TARGET_BEAT_WORDS) {
      groups.push(current.join(" "))
      current = []
      words = 0
    }

    current.push(sentence)
    words += count
  }

  if (current.length > 0) {
    groups.push(current.join(" "))
  }

  return groups
}

/** Splits a script into beats. */
export function parseScript(script: string): ParsedBeat[] {
  const paragraphs = script
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
  const beats: ParsedBeat[] = []
  let pendingNote: string[] = []

  for (const paragraph of paragraphs) {
    const notes: string[] = [...pendingNote]
    pendingNote = []
    const spoken: string[] = []

    for (const rawLine of paragraph.split("\n")) {
      const line = rawLine.trim()

      if (!line) continue

      if (line.startsWith("#")) {
        notes.push(line.replace(/^#+\s*/, ""))
        continue
      }

      const withoutDirections = line
        .replace(/\[([^\]]*)\]/g, (_, direction: string) => {
          if (direction.trim()) notes.push(direction.trim())
          return " "
        })
        .replace(/\s+/g, " ")
        .trim()

      if (withoutDirections) spoken.push(withoutDirections)
    }

    const text = spoken.join(" ")

    if (!text) {
      // A directions-only paragraph applies to the next beat.
      pendingNote = notes
      continue
    }

    const note = notes.length > 0 ? notes.join(" · ") : undefined
    const parts =
      countWords(text) > MAX_BEAT_WORDS
        ? groupSentences(splitSentences(text))
        : [text]

    parts.forEach((part, index) => {
      beats.push({ ...(index === 0 && note ? { note } : {}), text: part })
    })
  }

  return beats.slice(0, MAX_SCRIPT_BEATS)
}

/** Seconds to read `text` aloud at `wordsPerMinute`. */
export function readingSeconds(text: string, wordsPerMinute: number): number {
  const pace = Math.max(60, Math.min(300, wordsPerMinute))
  return Math.max(MIN_BEAT_SECONDS, (countWords(text) / pace) * 60)
}

let idCounter = 0

function beatId(): string {
  idCounter += 1
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `beat-${Date.now()}-${idCounter}`
}

/** Lays beats end to end from `start`, each as long as it takes to read. */
export function timeBeatsByReading(
  parsed: readonly ParsedBeat[],
  start: number,
  wordsPerMinute = DEFAULT_WORDS_PER_MINUTE
): ScriptBeat[] {
  let cursor = Math.max(0, start)

  return parsed.map((beat) => {
    const length = readingSeconds(beat.text, wordsPerMinute)
    const timed: ScriptBeat = {
      end: cursor + length,
      id: beatId(),
      start: cursor,
      text: beat.text,
      ...(beat.note ? { note: beat.note } : {}),
    }
    cursor += length
    return timed
  })
}

/**
 * Spreads beats over [start, end) (the recorded narration) in proportion to
 * their word counts.
 */
export function fitBeatsToSpan(
  parsed: readonly ParsedBeat[],
  start: number,
  end: number
): ScriptBeat[] {
  const weights = parsed.map((beat) => Math.max(1, countWords(beat.text)))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const span = Math.max(0, end - start)
  let cursor = start

  return parsed.map((beat, index) => {
    const length = total > 0 ? (span * weights[index]!) / total : 0
    const timed: ScriptBeat = {
      end: index === parsed.length - 1 ? end : cursor + length,
      id: beatId(),
      start: cursor,
      text: beat.text,
      ...(beat.note ? { note: beat.note } : {}),
    }
    cursor += length
    return timed
  })
}

/**
 * Moves the boundary between beat `index` and the next one to `time`,
 * keeping both at least MIN_BEAT_SECONDS / 3 long.
 */
export function moveBeatBoundary(
  beats: readonly ScriptBeat[],
  index: number,
  time: number
): ScriptBeat[] {
  const left = beats[index]
  const right = beats[index + 1]

  if (!left) {
    return [...beats]
  }

  const minimum = MIN_BEAT_SECONDS / 3
  const lower = left.start + minimum
  const upper = right ? right.end - minimum : Number.POSITIVE_INFINITY
  const boundary = Math.min(upper, Math.max(lower, time))
  const next = [...beats]
  next[index] = { ...left, end: boundary }

  if (right) {
    next[index + 1] = { ...right, start: boundary }
  }

  return next
}

/** Beat under `time`, if any. */
export function beatAt(
  beats: readonly ScriptBeat[],
  time: number
): ScriptBeat | null {
  return beats.find((beat) => time >= beat.start && time < beat.end) ?? null
}

/** Validates saved beats. */
export function normalizeScriptBeats(value: unknown): ScriptBeat[] {
  if (!Array.isArray(value)) {
    return []
  }

  const beats: ScriptBeat[] = []

  for (const entry of value.slice(0, MAX_SCRIPT_BEATS)) {
    if (typeof entry !== "object" || entry === null) continue
    const record = entry as Record<string, unknown>
    const start = Number(record.start)
    const end = Number(record.end)

    if (
      typeof record.id !== "string" ||
      typeof record.text !== "string" ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end <= start ||
      start < 0
    ) {
      continue
    }

    beats.push({
      end,
      id: record.id,
      start,
      text: record.text.slice(0, 4000),
      ...(typeof record.note === "string" && record.note
        ? { note: record.note.slice(0, 1000) }
        : {}),
    })
  }

  return beats.sort((a, b) => a.start - b.start)
}
