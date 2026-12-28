const NUMBERS = 4
/** What Blood says where to put, in its order: see `dock.blood`. */
const KINDS = ['pane', 'pane', 'patch']

/** The menu that floats over a narrow page: what blurs, between what scrolls and what is drawn over it. */
export const glass = (surface, blood, handle) => {
  const at = blood.blood_alloc(KINDS.length * NUMBERS * 4, 16) >>> 0
  const layer = document.createElement('div')
  layer.id = 'glass'
  layer.append(...['fade', ...KINDS].map(kind => Object.assign(document.createElement('div'), { className: kind })))
  let known = ''
  return () => {
    const count = blood.read_glass(handle, at, KINDS.length * NUMBERS)
    const boxes = Array.from(new Float32Array(blood.memory.buffer, at, count * NUMBERS))
    const now = boxes.join()
    if (now === known) return
    known = now
    if (!count) return layer.remove()
    KINDS.forEach((_, i) => {
      const { style } = layer.children[i + 1], [x, y, w, h] = boxes.slice(i * NUMBERS)
      if (i < count) Object.assign(style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, borderRadius: `${h / 2}px` })
      style.visibility = i < count ? '' : 'hidden'
    })
    if (!layer.isConnected) document.getElementById('access').after(layer)
  }
}
