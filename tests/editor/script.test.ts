import { describe, expect, test } from "bun:test"
import {
  beatAt,
  countWords,
  fitBeatsToSpan,
  MIN_BEAT_SECONDS,
  moveBeatBoundary,
  normalizeScriptBeats,
  parseScript,
  readingSeconds,
  timeBeatsByReading,
} from "@/editorlab/script/script"
import {
  buildLabProjectFile,
  applyLabProjectFile,
  parseLabProjectFileValue,
} from "@/lib/editor/project-file"
import { createLayer } from "@/lib/editor/layers"
import { useLayerStore } from "@/store/layer-store"
import { useTimelineStore } from "@/store/timeline-store"

const SCRIPT = `# Cold open
[archive: 1969 launch footage]
In the summer of 1969, half a billion people watched the same grainy picture.

It was the most watched broadcast in history.

[map: Honeysuckle Creek]

The original tapes were sent to Goddard. Then they vanished. Nobody noticed for thirty years. When they finally looked, the shelves were empty. What happened to them is still argued about today, in labs and on forums and in at least one courtroom. This film follows the people who spent a decade trying to find them.`

describe("script parsing", () => {
  test("one beat per paragraph; directions become notes", () => {
    const beats = parseScript(SCRIPT)
    expect(beats[0]).toEqual({
      note: "Cold open · archive: 1969 launch footage",
      text: "In the summer of 1969, half a billion people watched the same grainy picture.",
    })
    expect(beats[1]!.text).toBe("It was the most watched broadcast in history.")
    // A directions-only paragraph attaches to the next beat.
    expect(beats[2]!.note).toBe("map: Honeysuckle Creek")
  })

  test("long paragraphs split at sentences, keeping every word", () => {
    const beats = parseScript(SCRIPT)
    const last = beats.slice(2)
    expect(last.length).toBeGreaterThan(1)
    expect(last.map((beat) => beat.text).join(" ")).toContain(
      "The original tapes were sent to Goddard."
    )
    const words = last.reduce((sum, beat) => sum + countWords(beat.text), 0)
    expect(words).toBe(countWords(SCRIPT.split("\n\n").at(-1)!))
    expect(last.every((beat) => countWords(beat.text) <= 45)).toBe(true)
  })

  test("words and reading time", () => {
    expect(countWords("It's 1969 — a half-billion people.")).toBe(5)
    // 150 words per minute: 15 words take 6 s.
    expect(readingSeconds("word ".repeat(15), 150)).toBeCloseTo(6)
    expect(readingSeconds("Hi.", 150)).toBe(MIN_BEAT_SECONDS)
  })
})

describe("script timing", () => {
  const parsed = parseScript(
    "One two three four five six.\n\nSeven eight nine."
  )

  test("reading-speed layout starts at the given time and runs end to end", () => {
    const beats = timeBeatsByReading(parsed, 10, 60)
    expect(beats[0]).toMatchObject({ end: 16, start: 10 })
    expect(beats[1]).toMatchObject({ end: 19, start: 16 })
  })

  test("fit to narration spreads beats by word count and ends exactly", () => {
    const beats = fitBeatsToSpan(parsed, 2, 11)
    expect(beats[0]!.start).toBe(2)
    expect(beats[0]!.end).toBeCloseTo(8)
    expect(beats[1]!.end).toBe(11)
  })

  test("boundaries move between neighbours only, with a minimum length", () => {
    const beats = timeBeatsByReading(parsed, 0, 60)
    const moved = moveBeatBoundary(beats, 0, 4)
    expect([moved[0]!.end, moved[1]!.start]).toEqual([4, 4])
    const clamped = moveBeatBoundary(beats, 0, 100)
    expect(clamped[0]!.end).toBeCloseTo(9 - MIN_BEAT_SECONDS / 3)
    expect(beatAt(moved, 5)?.id).toBe(moved[1]!.id)
  })

  test("saved beats are validated and sorted", () => {
    expect(
      normalizeScriptBeats([
        { end: 9, id: "b", start: 5, text: "later" },
        { end: 3, id: "a", start: 0, text: "first", note: "n" },
        { end: 1, id: "bad", start: 2, text: "reversed" },
        "junk",
      ]).map((beat) => beat.id)
    ).toEqual(["a", "b"])
  })

  test("beats are saved in the project file and restored", () => {
    useLayerStore.getState().replaceState([createLayer("image")], null)
    useTimelineStore.getState().setScriptBeats(timeBeatsByReading(parsed, 0))
    const saved = buildLabProjectFile()
    expect(saved.timeline.script).toHaveLength(2)
    useTimelineStore.getState().setScriptBeats([])
    applyLabProjectFile(
      parseLabProjectFileValue(JSON.parse(JSON.stringify(saved))),
      []
    )
    expect(
      useTimelineStore.getState().scriptBeats.map((beat) => beat.text)
    ).toEqual(["One two three four five six.", "Seven eight nine."])
    // Files without a script clear it.
    const bare = JSON.parse(JSON.stringify(saved))
    delete bare.timeline.script
    applyLabProjectFile(parseLabProjectFileValue(bare), [])
    expect(useTimelineStore.getState().scriptBeats).toEqual([])
  })
})
