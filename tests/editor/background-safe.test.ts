import { describe, expect, test } from "bun:test"
import { nextTask, waitUntil } from "@/editorlab/export/background-safe"

describe("background-safe waiting", () => {
  test("nextTask runs after pending microtasks", async () => {
    const order: string[] = []
    const task = nextTask().then(() => order.push("task"))
    queueMicrotask(() => order.push("microtask"))
    await task
    expect(order).toEqual(["microtask", "task"])
  })

  test("waitUntil wakes on the change signal, not the slow fallback", async () => {
    let done = false
    let notify: () => void = () => {}
    const changed = () =>
      new Promise<void>((resolve) => {
        notify = resolve
      })
    const startedAt = performance.now()
    const waiting = waitUntil(() => done, {
      changed,
      fallbackPollMs: 10_000,
      timeoutMs: 20_000,
    })
    await nextTask()
    done = true
    notify()
    expect(await waiting).toBe(true)
    expect(performance.now() - startedAt).toBeLessThan(1000)
  })

  test("waitUntil gives up after the timeout", async () => {
    expect(await waitUntil(() => false, { timeoutMs: 30 })).toBe(false)
    expect(await waitUntil(() => true, { timeoutMs: 0 })).toBe(true)
  })
})
