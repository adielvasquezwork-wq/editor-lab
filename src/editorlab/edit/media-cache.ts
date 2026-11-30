"use client"

/**
 * Thumbnail filmstrips and waveform peaks for the edit timeline, decoded
 * once per source with mediabunny (only the frames and samples needed,
 * streamed), cached for the session and shared by every clip of a source.
 * Work runs one source at a time so it never competes with playback.
 */

export interface Filmstrip {
  /** Thumbnail height / width in pixels (display ratio). */
  aspect: number
  frames: { bitmap: ImageBitmap; time: number }[]
}

export interface WaveformPeaks {
  /** Peak magnitude (0..1) per bucket. */
  peaks: Float32Array
  /** Buckets per second of source. */
  rate: number
}

const THUMB_HEIGHT = 72
const MAX_THUMBS = 90
const MIN_THUMB_SPACING = 1
const PEAKS_PER_SECOND = 60

type Job<T> = { promise: Promise<T | null> }

const filmstrips = new Map<string, Job<Filmstrip>>()
const waveforms = new Map<string, Job<WaveformPeaks>>()
let queue: Promise<unknown> = Promise.resolve()

function enqueue<T>(work: () => Promise<T | null>): Promise<T | null> {
  const run = queue.then(work, work)
  queue = run.catch(() => null)
  return run.catch(() => null)
}

async function openInput(url: string) {
  const mediabunny = await import("mediabunny")
  const input = new mediabunny.Input({
    formats: mediabunny.ALL_FORMATS,
    source: new mediabunny.UrlSource(url),
  })
  return { input, mediabunny }
}

/** Filmstrip for a video source (null when it can't be decoded). */
export function getFilmstrip(
  key: string,
  url: string
): Promise<Filmstrip | null> {
  let job = filmstrips.get(key)

  if (!job) {
    job = {
      promise: enqueue(async () => {
        const { input, mediabunny } = await openInput(url)

        try {
          const track = await input.getPrimaryVideoTrack()

          if (!(track && (await track.canDecode()))) {
            return null
          }

          const duration = await track.computeDuration()
          const count = Math.max(
            1,
            Math.min(MAX_THUMBS, Math.floor(duration / MIN_THUMB_SPACING) + 1)
          )
          const step = count > 1 ? duration / count : 0
          const times = Array.from(
            { length: count },
            (_, index) => index * step
          )
          const sink = new mediabunny.CanvasSink(track, {
            fit: "cover",
            height: THUMB_HEIGHT,
            poolSize: 2,
          })
          const frames: Filmstrip["frames"] = []
          let index = 0

          for await (const wrapped of sink.canvasesAtTimestamps(times)) {
            const time = times[index] ?? 0
            index += 1

            if (wrapped) {
              frames.push({
                bitmap: await createImageBitmap(wrapped.canvas),
                time,
              })
            }
          }

          return {
            aspect: track.displayHeight / Math.max(1, track.displayWidth),
            frames,
          }
        } finally {
          input.dispose()
        }
      }),
    }
    filmstrips.set(key, job)
  }

  return job.promise
}

/** Waveform peaks for the first audio track of a source (null if none). */
export function getWaveform(
  key: string,
  url: string
): Promise<WaveformPeaks | null> {
  let job = waveforms.get(key)

  if (!job) {
    job = {
      promise: enqueue(async () => {
        const { input, mediabunny } = await openInput(url)

        try {
          const track = await input.getPrimaryAudioTrack()

          if (!(track && (await track.canDecode()))) {
            return null
          }

          const duration = await track.computeDuration()
          const peaks = new Float32Array(
            Math.max(1, Math.ceil(duration * PEAKS_PER_SECOND))
          )
          const sink = new mediabunny.AudioSampleSink(track)

          for await (const sample of sink.samples()) {
            const frames = sample.numberOfFrames
            const channels = sample.numberOfChannels
            const data = new Float32Array(frames)
            const first = Math.floor(sample.timestamp * PEAKS_PER_SECOND)

            for (let channel = 0; channel < channels; channel += 1) {
              sample.copyTo(data, { format: "f32-planar", planeIndex: channel })

              for (let frame = 0; frame < frames; frame += 1) {
                const bucket =
                  first +
                  Math.floor((frame / sample.sampleRate) * PEAKS_PER_SECOND)

                if (bucket >= 0 && bucket < peaks.length) {
                  const value = Math.abs(data[frame]!)
                  if (value > peaks[bucket]!) peaks[bucket] = value
                }
              }
            }

            sample.close()
          }

          return { peaks, rate: PEAKS_PER_SECOND }
        } finally {
          input.dispose()
        }
      }),
    }
    waveforms.set(key, job)
  }

  return job.promise
}

/** Frame nearest `time` (seconds into the source). */
export function filmstripFrameAt(
  strip: Filmstrip,
  time: number
): ImageBitmap | null {
  const { frames } = strip

  if (frames.length === 0) {
    return null
  }

  let low = 0
  let high = frames.length - 1

  while (low < high) {
    const mid = (low + high + 1) >> 1

    if (frames[mid]!.time <= time) {
      low = mid
    } else {
      high = mid - 1
    }
  }

  return frames[low]!.bitmap
}
