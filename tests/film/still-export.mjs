// Still export through the real export path on headless WebGPU
// (SwiftShader): repeat stills work (the cached renderer is reused, or
// replaced if it went bad), and a still in a background tab (timers clamped
// to 1 s, no requestAnimationFrame) is not stalled by throttled polling.
// Timings are printed; SwiftShader drops its device between stills, so the
// reuse speed-up only shows on a real GPU. Run: bun run test:film

import { resolve } from "node:path"
import { chromium } from "playwright"

const bundle = await Bun.build({
  entrypoints: [resolve(import.meta.dir, "still-export-page.mjs")],
  target: "browser",
  define: { "process.env": "{}" },
})
if (!bundle.success) {
  console.error(bundle.logs)
  process.exit(1)
}
const js = await bundle.outputs.at(-1).text()
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    if (new URL(req.url).pathname === "/p.js")
      return new Response(js, {
        headers: { "content-type": "text/javascript" },
      })
    return new Response(
      `<!doctype html><body><script type=module src=/p.js></script>`,
      { headers: { "content-type": "text/html" } }
    )
  },
})
const browser = await chromium.launch({
  args: [
    "--enable-unsafe-webgpu",
    "--use-webgpu-adapter=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
})
const page = await browser.newPage()
page.on("pageerror", (e) => {
  if (!/popErrorScope/.test(e.message)) console.error(e.message)
})
await page.goto(`http://127.0.0.1:${server.port}/`)
await page.waitForFunction(() => window.ready)
const still = (input) => page.evaluate((i) => window.exportStill(i), input)

const stack = ["vignette", "gradient"]
const cold = await still({ background: false, cold: true, types: stack })
const warm = await still({ background: false, cold: false, types: stack })
// A different stack in a background tab: new shaders compile while timers
// are throttled.
const hiddenStack = ["exposure", "vignette", "gradient"]
const hiddenCold = await still({
  background: true,
  cold: true,
  types: hiddenStack,
})
const hiddenWarm = await still({
  background: true,
  cold: false,
  types: hiddenStack,
})
await browser.close()
server.stop()

const valid = (r) =>
  r.type === "image/png" && r.width === 480 && r.height === 270 && r.bytes > 0
let failed = false
const checks = [
  [
    "stills export 480x270 PNGs (cold, repeat, background)",
    [cold, warm, hiddenCold, hiddenWarm].every(valid),
  ],
  [
    "stills in a background tab are not stalled by throttled timers",
    hiddenCold.ms < cold.ms * 2 + 1500 && hiddenWarm.ms < cold.ms * 2 + 1500,
  ],
]
for (const [label, ok] of checks) {
  if (!ok) failed = true
  console.log(`${ok ? "PASS" : "FAIL"} ${label}`)
}
console.log(JSON.stringify({ cold, hiddenCold, hiddenWarm, warm }))
process.exit(failed ? 1 : 0)
