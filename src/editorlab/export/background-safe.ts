/**
 * Waiting that keeps working in a background tab. Chrome throttles timers in
 * hidden tabs to once a second, and after five minutes hidden to once a
 * minute, and pauses requestAnimationFrame entirely. MessageChannel tasks are
 * not throttled, so exports that yield with them keep their speed when the
 * user switches tabs.
 */

/** Resolves on the next task, after pending microtasks have run. */
export function nextTask(): Promise<void> {
  if (typeof MessageChannel === "undefined") {
    return new Promise((resolve) => setTimeout(resolve, 0))
  }

  return new Promise((resolve) => {
    const channel = new MessageChannel()
    channel.port1.onmessage = () => {
      channel.port1.close()
      resolve()
    }
    channel.port2.postMessage(null)
  })
}

/**
 * Resolves once `isDone()` is true, or after `timeoutMs`. Re-checks each time
 * `changed()` resolves (an event-driven signal such as "a resource finished
 * loading") and on a slow timer as a fallback for missed signals. Returns
 * whether `isDone()` became true.
 */
export async function waitUntil(
  isDone: () => boolean,
  options: {
    changed?: () => Promise<void>
    fallbackPollMs?: number
    timeoutMs: number
  }
): Promise<boolean> {
  const startedAt = performance.now()
  const fallbackPollMs = options.fallbackPollMs ?? 50

  while (!isDone()) {
    const remaining = options.timeoutMs - (performance.now() - startedAt)

    if (remaining <= 0) {
      return false
    }

    let timer: ReturnType<typeof setTimeout> | undefined
    const fallback = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, Math.min(fallbackPollMs, remaining))
    })

    await Promise.race(
      options.changed ? [options.changed(), fallback] : [fallback]
    )
    clearTimeout(timer)
  }

  return true
}
