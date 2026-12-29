import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, extname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { brotliCompressSync, constants as zlibConstants } from "node:zlib"

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, "../..")
const out = resolve(process.argv[2] ?? join(root, "target/web"))

const packageFolder = (name) =>
  resolve(root, JSON.parse(execFileSync(process.env.BLOOD ?? "blood", ["--json", "pkg", "info", name], { cwd: root, encoding: "utf8" })).cache_path)

/** Scripts that run on their own, outside the bundled `host.js`. */
const STANDALONE = new Set(["early.js", "sw.js"])
const BROTLI_EXT = new Set([".js", ".wasm", ".wgsl", ".ttf", ".json", ".css", ".txt"])

const replaceOnce = (name, source, from, to) => {
  if (source.split(from).length !== 2) throw Error(`${name}: expected this text exactly once: ${from}`)
  return source.replace(from, () => to)
}

const FACES = `const LIFTS = new Map()
const FACES = {
  16: '400 {s}px Geist,sans-serif',
  17: '500 {s}px Geist,sans-serif',
  18: '600 {s}px Geist,sans-serif',
  19: '650 {s}px Geist,sans-serif',
  20: '400 {s}px "Geist Mono",monospace',
  21: '400 {s}px "VeinStack Icons"',`

const BASELINE = `ink.textBaseline = 'alphabetic'
    const key = face * 4096 + size
    if (!LIFTS.has(key)) {
      const line = ink.measureText('')
      LIFTS.set(key, (Math.round(line.fontBoundingBoxAscent) - Math.round(line.fontBoundingBoxDescent)) / 2)
    }
    ink.fillText(text, x + (align & 3) * w / 2, Math.round((y + h / 2 + LIFTS.get(key)) * scale) / scale)`

/** The icons that the page and its manifest name, and the sizes the window draws at. */
const ICONS = ["16", "32", "40", "48", "56", "64", "80", "96", "192", "512", "full-180", "full-512"].map((size) => `logo-${size}.png`)

const OVERLAY_CACHE = `  let overlayDirty = false
  let baseDirty = false
  let prevOvKey = ''
  const ovSignature = (frame, data, count, strokeData, strokeCount, fbClipCount, field, pointerFocus, w, h, scale, showShapes, showLabels, ovInterleave, ovShapeCount) => {
    if (strokeCount > 0 && frame.strokes) {
      for (let i = 0; i < strokeCount; i++) {
        const sc = readStrokeCaps(strokeData, i * STRIDE.stroke, fbClipCount)
        if (sc >= 0 && (sc & QUAD_OVERLAY)) return null
      }
    }
    let overlayRuns = 0
    if (frame.runs) {
      for (const r of frame.runs) {
        if (!r.overlay) continue
        if (r.paint) return null
        overlayRuns++
      }
    }
    if (ovShapeCount === 0 && overlayRuns === 0) return \`0|\${w}|\${h}|\${scale}|\${showShapes}|\${showLabels}|\${ovInterleave}\`
    let hash = 2166136261
    const mix = v => { hash = Math.imul(hash ^ (v | 0), 16777619) >>> 0 }
    mix(w * 16); mix(h * 16); mix(scale * 16); mix(ovShapeCount); mix(overlayRuns); mix(ovInterleave ? 1 : 0)
    const clips = fbClipCount > 0 && frame.clips ? new Int32Array(frame.clips.buffer, frame.clips.byteOffset, fbClipCount * (STRIDE.clip >> 2)) : null
    if (data && count > 0) {
      const q32 = new Int32Array(frame.quads.buffer, frame.quads.byteOffset, count * (STRIDE.quad >> 2))
      const stride32 = STRIDE.quad >> 2
      for (let i = 0; i < count; i++) {
        const flags = readQuadFlags(data, i * STRIDE.quad, fbClipCount, field, pointerFocus)
        if (flags < 0 || !(flags & QUAD_OVERLAY)) continue
        const base = i * stride32
        for (let j = 0; j < stride32; j++) mix(q32[base + j])
        if ((flags & QUAD_CLIP_INDEX) !== 0 && clips) {
          const ci = flags >>> 16
          if (ci < fbClipCount) {
            const cb = ci * (STRIDE.clip >> 2)
            for (let j = 0; j < (STRIDE.clip >> 2); j++) mix(clips[cb + j])
          }
        }
      }
    }
    if (overlayRuns > 0 && frame.runs) {
      for (const r of frame.runs) {
        if (!r.overlay) continue
        mix(r.face); mix(r.weight ?? 0); mix(r.size * 16); mix((r.scaleY ?? 1) * 16); mix(r.align); mix(r.x * 16); mix(r.y * 16); mix(r.w * 16); mix(r.h * 16); mix(r.band ?? 0)
        const b = r.bounds
        if (b) { for (let k = 0; k < b.length; k++) mix(b[k] * 16) }
        const radii = r.radii
        if (radii) { for (let k = 0; k < radii.length; k++) mix(radii[k] * 16) }
        const s = \`\${r.text}|\${r.ink}\`
        for (let k = 0; k < s.length; k++) mix(s.charCodeAt(k))
      }
    }
    return \`\${hash}|\${ovShapeCount}|\${overlayRuns}|\${w}|\${h}|\${scale}|\${showShapes}|\${showLabels}|\${ovInterleave}\`
  }`

const OVERLAY_SKIP = `      const ovKey = ovSignature(frame, data, count, strokeData, strokeCount, fbClipCount, field, pointerFocus, w, h, scale, showShapes, showLabels, ovInterleave, ovShapeCount)
      if (ovKey !== null && ovKey === prevOvKey) {
        return baseInterleave || ovInterleave
      }
      prevOvKey = ovKey ?? ''
      if (showShapes && showLabels && ovInterleave) {`

/** Every change to a file of Blood: why, the text it replaces and the new one. */
const PATCHES = {
  "host.js": [
    ["a field shows its label as the hint while it is empty, and a control named by its value has a name",
      "if (b.ariaLabel !== c.name) b.ariaLabel = c.name",
      "if (b.ariaLabel !== (c.name || c.value)) b.ariaLabel = c.name || c.value\n        if (input && b.placeholder !== c.name) b.placeholder = c.name"],
    ["a field with several lines is a real text area",
      "import { bindEditor } from './editor.js'",
      "import { bindEditor } from './editor.js'\nimport { isArea, textArea } from './area.js'"],
    ["the same field", "  function create(id, input) {\n    const b = document.createElement(input ? 'input' : 'button')",
      "  function create(id, input, area) {\n    const b = area ? textArea() : document.createElement(input ? 'input' : 'button')"],
    ["the same field", "b ??= create(c.id, input)", "b ??= create(c.id, input, input && isArea(c.rect))"],
    ["what is pasted in it keeps its line breaks, which Blood makes spaces",
      "return commit(cid, op, anchor, caret, text, basis)", "return commit(cid, op, anchor, caret, b.held?.(text) ?? text, basis)"],
    ["a text area is a field too",
      "const isInputElement = node => !!node && (", "const isInputElement = node => !!node && (node.tagName === 'TEXTAREA' ? true : "],
    ["a press on text may start a selection, which preventing it stops",
      "e.preventDefault()\n      const pt = readPoint(e)",
      "if (!e.target.closest?.('.words')) e.preventDefault()\n      const pt = readPoint(e)"],
    ["and a captured pointer cannot extend one",
      "if (typeof surface.setPointerCapture === 'function') {",
      "if (!e.target.closest?.('.words') && typeof surface.setPointerCapture === 'function') {"],
    ["the page needs to know when a frame is painted and its controls are placed, and defers DOM control sync while scrolling",
      "  function send(type = 0, mods = 0, a = 0, b = 0, now = performance.now()) {",
      "  let syncPending = false\n  function send(type = 0, mods = 0, a = 0, b = 0, now = performance.now()) {"],
    ["defer DOM control sync during active scroll",
      "sync(frame, type === ev.down)",
      "if (frame.scrolling && !frame.modal) { syncPending = true } else { syncPending = false; sync(frame, type === ev.down) }\n      frame.placed?.()"],
    ["flush deferred DOM control sync when scrolling settles",
      "    sync = semantics(",
      "    ui.setScrollFlush?.(() => { if (!syncPending || !lastFrame || tornDown || ui.dead) return; syncPending = false; sync(lastFrame, false) })\n    sync = semantics("],
    ["wheel and page keys scroll in one frame instead of move + scroll",
      "  function dispatchScroll(movePt, sx, sy) {\n    const now = movePt ? performance.now() : lastStepNow",
      "  function dispatchScroll(movePt, sx, sy) {\n    if (movePt && ui.scrollAt) {\n      if (ui.scrollAt(movePt[0] / 16, movePt[1] / 16, -sx / 16, -sy / 16)) { send(); return true }\n      return captureScroll\n    }\n    const now = movePt ? performance.now() : lastStepNow"],
    ["a canvas of 1251.25 device pixels is stretched and blurs, so the page takes whole ones",
      "const nextW = posFinite(surface.clientWidth)\n    const nextH = fixedHeight || posFinite(surface.clientHeight)\n    const rawDpr = typeof devicePixelRatio === 'number' ? posFinite(devicePixelRatio) : 0\n    const nextS = Math.min(rawDpr || 1, 3)",
      "const rawDpr = typeof devicePixelRatio === 'number' ? posFinite(devicePixelRatio) : 0\n    const nextS = Math.min(rawDpr || 1, 3)\n    const whole = v => Math.floor(v * nextS + 1e-3) / nextS\n    const nextW = whole(posFinite(surface.clientWidth))\n    const nextH = whole(fixedHeight || posFinite(surface.clientHeight))"],
    ["the same whole pixels on the screen",
      "canvas.height = Math.round(height * scale)",
      "canvas.height = Math.round(height * scale)\n      canvas.style.width = `${width}px`\n      canvas.style.height = `${height}px`"],
  ],
  "render.js": [
    ["a saved page carries its files inside, packed, and a live page stamps versioned asset URLs",
      "const r = await fetch(path)",
      "const key = typeof path === 'string' ? path : path?.pathname?.split('/').pop()\n  const inner = document.getElementById(key)?.textContent\n  if (inner) return new Response((await fetch(`data:;base64,${inner}`)).body.pipeThrough(new DecompressionStream('gzip')))\n  const assets = document.getElementById('page-assets')?.textContent\n  const mapped = assets ? JSON.parse(assets)[key] : null\n  const r = await fetch(mapped ?? path)"],
    ["the app's fonts", "const FACES = {", FACES],
    ["the baseline sits where the browser and the native window put it, and a line is never squeezed",
      "ink.fillText(text, tx, cy)", BASELINE],
    ["the state each text resets is the one its save and restore already keep",
      "    reset2dPaintState(ink)\n    const clipState", "    const clipState"],
    ["triangles and images, which reach the browser and nobody paints, are painted in the order of the texts",
      "if (clipState === 'empty') return", "if (clipState === 'empty') return\n    if (r.paint) return r.paint(ink)"],
    ["stationary overlays like the mobile dock are not cleared and repainted while scrolling",
      "  let overlayDirty = false\n  let baseDirty = false", OVERLAY_CACHE],
    ["skip overlay repaint when its shapes and labels are unchanged",
      "      if (showShapes && showLabels && ovInterleave) {", OVERLAY_SKIP],
    ["mobile WebKit and touch devices draw with Canvas 2D instead of splitting WebGPU shapes from its labels",
      "export async function renderer(back, fail, overlay = null) {\n  if (typeof navigator !== 'undefined' && navigator.gpu) {",
      "function skipWebGpu() {\n  if (typeof navigator === 'undefined') return true\n  if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) return true\n  const ua = navigator.userAgent || ''\n  if (/iPhone|iPad|iPod/i.test(ua)) return true\n  if (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1) return true\n  if (/AppleWebKit/i.test(ua) && /Mobile/i.test(ua)) return true\n  if (navigator.userAgentData?.mobile === true) return true\n  return false\n}\n\nexport async function renderer(back, fail, overlay = null, sink = null) {\n  if (!sink && !skipWebGpu() && typeof navigator !== 'undefined' && navigator.gpu) {"],
    ["a runtime WebGPU failure or lost device falls back to Canvas 2D instead of freezing the page",
      "      device.lost?.then?.(() => {\n        if (!destroyed) fail(Error('Graphics device lost. Reload to reconnect.'))\n      })\n      let overlayDirty = false\n      const draw = (frame, w, h, scale, targets = null) => {\n        if (destroyed) return false",
      "      const releaseGpu = () => {\n        if (destroyed) return\n        destroyed = true\n        try { overlayGpu?.unconfigure?.() } catch {}\n        try { gpu.unconfigure?.() } catch {}\n        try { passApi.destroy?.() } catch {}\n        try { device?.destroy?.() } catch {}\n        device = null\n      }\n      let fallback2d = null\n      let lastArgs = null\n      const ensure2d = (repaint = false) => {\n        if (!fallback2d) {\n          releaseGpu()\n          renderer(back, fail, overlay, made => { fallback2d = made }).catch(err => console.warn('Using Canvas 2D:', err?.message ?? err))\n        }\n        if (repaint && fallback2d && lastArgs) {\n          try { fallback2d[1](...lastArgs) } catch (err) { console.warn('Using Canvas 2D:', err?.message ?? err) }\n        }\n        return fallback2d\n      }\n      device.lost?.then?.(reason => {\n        if (destroyed || fallback2d) return\n        console.warn('Using Canvas 2D:', reason?.message ?? 'Graphics device lost')\n        ensure2d(true)\n      })\n      let overlayDirty = false\n      const drawGpu = (frame, w, h, scale, targets = null) => {\n        if (destroyed) return false"],
    ["a failed WebGPU frame is painted by the Canvas 2D fallback",
      "        return baseInterleave || ovInterleave || crossLayer\n      }\n      const destroy = () => {\n        if (destroyed) return\n        destroyed = true\n        try { overlayGpu?.unconfigure?.() } catch {}\n        try { gpu.unconfigure?.() } catch {}\n        try { passApi.destroy?.() } catch {}\n        try { device?.destroy?.() } catch {}\n        device = null\n      }\n      return ['WebGPU', draw, destroy]",
      "        return baseInterleave || ovInterleave || crossLayer\n      }\n      const draw = (frame, w, h, scale, targets = null) => {\n        if (fallback2d) return fallback2d[1](frame, w, h, scale, targets)\n        lastArgs = [frame, w, h, scale, targets]\n        try {\n          return drawGpu(frame, w, h, scale, targets)\n        } catch (err) {\n          console.warn('Using Canvas 2D:', err?.message ?? err)\n          return ensure2d(false)[1](frame, w, h, scale, targets)\n        }\n      }\n      const destroy = () => {\n        releaseGpu()\n        fallback2d?.[2]?.()\n      }\n      if (fallback2d) return ['Canvas 2D', fallback2d[1], fallback2d[2]]\n      return ['WebGPU', draw, destroy]"],
    ["the Canvas 2D fallback can be built synchronously while a WebGPU frame is failing",
      "  return ['Canvas 2D', draw, () => {}]\n}",
      "  const made = ['Canvas 2D', draw, () => {}]\n  if (sink) sink(made)\n  return made\n}"],
  ],
  "window.js": [
    ["the page calls its own exports", "    get dead() { return dead },", "    exports: e,\n    handle,\n    get dead() { return dead },"],
  ],
}

for (const folder of ["fonts", "icons"]) mkdirSync(join(out, folder), { recursive: true })
if (!process.argv.includes("--keep-wasm")) {
  const blood = process.env.BLOOD ?? "blood"
  execFileSync(blood, ["build", "vstack.web", "--cdylib", "--target", "wasm32-unknown-unknown", "-o", join(out, "surface.wasm")], {
    cwd: root,
    stdio: "inherit",
  })
}

/** The page's modules as one, with what it imports before it: a phone waits for each file that another one names. */
const bundled = (modules, first) => {
  const parts = [], done = new Set()
  const nameOf = (file) => `from_${file.replace(".js", "")}`
  const add = (file) => {
    if (done.has(file)) return
    done.add(file)
    const names = []
    const body = modules.get(file)
      .replace(/^import \{([^}]*)\} from '\.\/(\w+\.js)'$/gm, (_, list, from) => {
        add(from)
        return `const {${list.replaceAll(" as ", ": ")}} = ${nameOf(from)}`
      })
      .replace(/^export \{([^}]*)\}$/gm, (_, list) => {
        names.push(...list.split(",").map((name) => name.trim()))
        return ""
      })
      .replace(/^export ((?:const|async function|function) (\w+))/gm, (_, kept, name) => {
        names.push(name)
        return kept
      })
    if (/^\s*(import|export)\b/m.test(body)) throw Error(`${file}: an import or an export of another form`)
    parts.push(`const ${nameOf(file)} = (() => {\n${body}\nreturn { ${names.join(", ")} }\n})()\n`)
  }
  add(first)
  return parts.join("")
}

const host = join(packageFolder("ui.web"), "js")
const modules = new Map(["abi.js", "trap.js", "editor.js"].map((file) => [file, readFileSync(join(host, file), "utf8")]))
for (const [file, patches] of Object.entries(PATCHES)) {
  const patched = patches.reduce((source, [, from, to]) => replaceOnce(file, source, from, to), readFileSync(join(host, file), "utf8"))
  modules.set(file === "window.js" ? "surface.js" : file, patched)
}
/** The sizes the page draws at, inside its script so that the first frame has them. */
const logos = join(root, "src/assets/logo")
const DRAWN = [32, 40, 48, 64, 96]
const marks = join(root, "src/assets/marks")
const inside = (folder, name, sides) => JSON.stringify(sides.map((side) => [side, readFileSync(join(folder, `${name}-${side}.png`), "base64")]))
modules.set("logo.js", `export const LOGOS = ${inside(logos, "logo", DRAWN)}\nexport const ANTIGRAVITY = ${inside(marks, "antigravity", [20, 30, 40, 60])}\nexport const T3 = ${inside(marks, "t3", [20, 30, 40, 60])}\n`)

for (const file of readdirSync(out)) if (file.endsWith(".js") || file.endsWith(".br")) rmSync(join(out, file))
const own = readdirSync(join(here, "page"))
for (const file of own) if (file.endsWith(".js") && !STANDALONE.has(file)) modules.set(file, readFileSync(join(here, "page", file), "utf8"))
writeFileSync(join(out, "host.js"), bundled(modules, "host.js"))

copyFileSync(join(packageFolder("ui"), "linux/shaders.wgsl.inc"), join(out, "ui.wgsl"))
for (const file of own) if (!modules.has(file)) copyFileSync(join(here, "page", file), join(out, file))
for (const file of ICONS) copyFileSync(join(logos, file), join(out, "icons", file))
for (const file of readdirSync(marks)) copyFileSync(join(marks, file), join(out, "icons", file))
for (const file of readdirSync(join(root, "src/assets/fonts"))) copyFileSync(join(root, "src/assets/fonts", file), join(out, "fonts", file))
copyFileSync(join(root, "src/page/fixtures/board.json"), join(out, "board.json"))

const brotliTree = (folder) => {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const full = join(folder, entry.name)
    if (entry.isDirectory()) { brotliTree(full); continue }
    const ext = extname(entry.name)
    if (!BROTLI_EXT.has(ext) || entry.name === "board.json") continue
    const mode = ext === ".ttf" ? zlibConstants.BROTLI_MODE_FONT : ext === ".wasm" ? zlibConstants.BROTLI_MODE_GENERIC : zlibConstants.BROTLI_MODE_TEXT
    const raw = readFileSync(full)
    writeFileSync(`${full}.br`, brotliCompressSync(raw, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11, [zlibConstants.BROTLI_PARAM_MODE]: mode, [zlibConstants.BROTLI_PARAM_SIZE_HINT]: raw.length } }))
  }
}
brotliTree(out)
console.log(out)
