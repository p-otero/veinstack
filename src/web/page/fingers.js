const middle = points => [0, 1].map(axis => points.reduce((sum, point) => sum + point[axis], 0) / points.length)
const apart = ([a, b]) => b ? Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) : 0
/** A browser gives 1.0000001 for a page of its own size. */
const isLarger = () => (window.visualViewport?.scale ?? 1) > 1.01

/**
 * Two fingers on the picture or the video of the viewer make it larger or smaller and move it, instead of the page.
 * A page that is already larger goes back to its size when the viewer opens, or its buttons would be out of view;
 * where the browser does not let it, the fingers stay with the browser until the person makes it small again.
 */
export const fingers = (surface, blood, handle, redraw) => {
  const at = blood.blood_alloc(16, 16) >>> 0
  const viewport = document.querySelector('meta[name=viewport]'), usual = viewport.content
  const down = new Map()
  let stage = null, held = false, last = null, due = 0

  const spots = () => {
    const box = surface.getBoundingClientRect()
    return [...down.values()].slice(0, 2).map(([x, y]) => [x - box.left, y - box.top])
  }
  const grip = () => {
    const points = spots()
    return { at: middle(points), apart: apart(points) }
  }
  const move = () => {
    cancelAnimationFrame(due)
    due = 0
    const now = grip()
    if (blood.pinch_page(handle, ...last.at, ...now.at, last.apart && now.apart ? now.apart / last.apart : 1)) redraw()
    last = now
  }
  const isOnStage = ([x, y]) => stage && x >= stage[0] && x < stage[0] + stage[2] && y >= stage[1] && y < stage[1] + stage[3]
  const dress = () => surface.classList.toggle('viewing', stage !== null && !isLarger())
  const keepPage = e => { if (held && e.cancelable) e.preventDefault() }

  const press = e => {
    // The first finger of all: whatever is left of others never said that it went.
    if (e.isPrimary) {
      down.clear()
      held = false
    }
    if (due) move()
    down.set(e.pointerId, [e.clientX, e.clientY])
    if (!held && down.size === 2 && !isLarger() && isOnStage(grip().at)) {
      held = true
      const [first] = down.keys()
      surface.dispatchEvent(new PointerEvent('pointercancel', { pointerId: first, pointerType: 'touch', isPrimary: true, bubbles: true }))
    }
    if (held) last = grip()
  }
  const leave = e => {
    if (due) move()
    down.delete(e.pointerId)
    if (held && down.size) last = grip()
  }
  const hear = e => {
    if (!e.isTrusted || e.pointerType !== 'touch') return
    if (e.type === 'pointerdown') press(e)
    else if (!down.has(e.pointerId)) return
    const ours = held
    if (e.type === 'pointermove') {
      down.set(e.pointerId, [e.clientX, e.clientY])
      if (held) due ||= requestAnimationFrame(move)
    } else if (e.type !== 'pointerdown') {
      leave(e)
      if (!down.size) held = false
    }
    if (ours) e.stopImmediatePropagation()
  }
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) window.addEventListener(type, hear, { capture: true })
  window.visualViewport?.addEventListener('resize', dress)

  return {
    /** Whether a finger on the viewer moves the page, which is larger than the screen. */
    leavesToPage: () => stage !== null && isLarger(),
    /** Looks at where the viewer has its picture now. */
    follow() {
      const was = stage !== null
      stage = blood.read_stage(handle, at, 4) ? [...new Float32Array(blood.memory.buffer, at, 4)] : null
      if (was === (stage !== null)) return
      viewport.content = stage ? `${usual},maximum-scale=1` : usual
      if (stage) surface.addEventListener('touchmove', keepPage, { passive: false })
      else surface.removeEventListener('touchmove', keepPage)
      dress()
    },
  }
}
