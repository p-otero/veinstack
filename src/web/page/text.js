const GROUP_BYTES = 48, ITEM_BYTES = 56
const OVERLAY = 1
const STALE = 1, MOVING = 2
const KIND = { text: 0, control: 1, shield: 2, group: 3, picture: 4 }
const SPOKEN = 1, GUTTER = 2, HEADING = 4, UNSEEN = 8
/** How a text goes on from the one before it, when the page knows the whole text of their box. */
const GLUED = 16, SPACED = 32, TOLD = 64
const BREAKS = { [TOLD]: '\n', [TOLD | GLUED]: '', [TOLD | SPACED]: ' ', [TOLD | GLUED | SPACED]: '\n\n' }
const MONO = 20
const WEIGHT = { 16: 400, 17: 500, 18: 600, 19: 650, 20: 400 }
const ALIGN = ['left', 'center', 'right']
const MONO_ADVANCE = 0.6
/** With this many texts, those of a page that keeps changing wait until it rests or the patience ends. */
const MANY = 600, QUIET = 60, PATIENCE = 400, SCROLL_QUIET = 120
const decoder = new TextDecoder('utf-8', { ignoreBOM: true })

/** What the line of a text is in a Markdown text: the level of a heading, and the item of a list. */
const placeOf = bits => bits ? { level: bits & 7, lists: bits >>> 3 & 15, item: bits >>> 7 & 4095, items: bits >>> 19 } : null

const layer = id => {
  const root = document.createElement('div')
  root.id = id
  root.className = 'words'
  return root
}

const readGroups = (memory, at, count) => {
  const groups = []
  for (let i = 0; i < count; i++) {
    const p = at + i * GROUP_BYTES
    const d = new DataView(memory, p, GROUP_BYTES)
    const [x, y, w, h, offX, offY, sizeW, sizeH] = new Float32Array(memory, p + 8, 8)
    groups.push({ id: d.getBigUint64(0, true), x, y, w, h, offX, offY, sizeW, sizeH, parent: d.getUint32(40, true) - 1, overlay: (d.getUint32(44, true) & OVERLAY) !== 0 })
  }
  return groups
}

const readItems = (memory, at, count, text) => {
  const items = []
  for (let i = 0; i < count; i++) {
    const p = at + i * ITEM_BYTES
    const d = new DataView(memory, p, ITEM_BYTES)
    const [x, y, w, h, room] = new Float32Array(memory, p + 16, 5)
    const from = d.getUint32(36, true), length = d.getUint32(40, true)
    const kind = d.getUint8(50)
    items.push({
      id: d.getBigUint64(0, true), group: d.getUint32(8, true), box: d.getUint32(12, true), x, y, w, h, room,
      size: d.getFloat32(44, true), face: d.getUint8(48), align: d.getUint8(49), kind, flags: d.getUint8(51), from, place: placeOf(d.getUint32(52, true)),
      text: kind === KIND.group ? '' : decoder.decode(text.subarray(from, from + length)),
    })
  }
  return items
}

const sameLine = (a, b) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5 * Math.min(a.bottom - a.top, b.bottom - b.top)

const ink = document.createElement('canvas').getContext('2d')
const widthOf = (text, item) => {
  ink.font = item.font
  return ink.measureText(text).width
}

/** The greedy wrap of the views broke this line only if its next word did not fit. */
const isWrapped = (a, b) => a.item.face !== MONO && a.item.box === b.item.box && a.item.font === b.item.font
  && Math.abs(a.left - b.left) < 1 && Math.abs(b.top - a.bottom) < 0.5 * a.item.h
  && a.right - a.left + widthOf(` ${b.item.text.split(' ', 1)[0]}`, a.item) > a.item.room + 0.5

const howOf = item => item.flags & (TOLD | GLUED | SPACED)
const isTold = (a, b) => (a.flags & TOLD) !== 0 && (b.flags & TOLD) !== 0 && a.box === b.box

const separator = (a, b) => {
  if (isTold(a.item, b.item)) return BREAKS[howOf(b.item)]
  if (!sameLine(a, b) || b.left < a.left) return isWrapped(a, b) ? ' ' : '\n'
  if (!a.text || !b.text) return ''
  if (/\s$/.test(a.text) || /^\s/.test(b.text)) return ''
  const gap = b.left - a.right
  if (a.item.face === MONO && b.item.face === MONO) return ' '.repeat(Math.max(0, Math.round(gap / (MONO_ADVANCE * a.item.size))))
  return gap < 0.12 * a.item.size ? '' : ' '
}

/** Whether a text goes on with the paragraph or the line of code of the one before it. */
const isJoined = (a, b) => {
  if (a.item.flags & UNSEEN || b.item.flags & UNSEEN || a.item.group !== b.item.group) return false
  if (b.item.flags & TOLD) return isTold(a.item, b.item) && ['', ' '].includes(BREAKS[howOf(b.item)])
  return (a.item.face === MONO && b.item.face === MONO && a.item.box === b.item.box && sameLine(a, b)) || isWrapped(a, b)
}

/** What the selection says, with the spaces and line breaks the page draws between its texts. */
export const selectedText = (selection, itemOf) => {
  const parts = []
  for (let i = 0; i < selection.rangeCount; i++) {
    const range = selection.getRangeAt(i)
    const root = range.commonAncestorContainer
    const texts = root.nodeType === Node.TEXT_NODE ? [root] : []
    if (!texts.length) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) if (range.intersectsNode(walk.currentNode)) texts.push(walk.currentNode)
    }
    for (const node of texts) {
      const item = itemOf(node.parentElement)
      if (!item || item.flags & UNSEEN) continue
      const from = node === range.startContainer ? range.startOffset : 0
      const to = node === range.endContainer ? range.endOffset : node.data.length
      if (to <= from) continue
      const box = node.parentElement.getBoundingClientRect()
      // The number of an empty line is all that says the line is there.
      const text = item.flags & GUTTER ? '' : node.data.slice(from, to)
      parts.push({ item, text, left: box.left, right: box.right - item.reach, top: box.top, bottom: box.bottom })
    }
  }
  return parts.reduce((all, part, at) => all + (at ? separator(parts[at - 1], part) : '') + part.text, '')
}

/** Where in an area a wheel is tried, as parts of its box: what lies at one of them may keep the wheel for itself. */
const SPOTS = [[0.5, 0.5], [0.995, 0.5], [0.005, 0.5], [0.5, 0.25], [0.5, 0.75]]

/**
 * Transparent HTML text exactly over the painted one. It mirrors the app's scroll areas as real ones,
 * so selecting, finding, touch scrolling and reading aloud are the browser's own. They have to be `overflow: auto`:
 * the find bar does not scroll hidden ones.
 */
export const textLayer = (surface, blood, handle, scrollAt, needPicture, redraw, onScrollState = () => {}) => {
  const head = blood.blood_alloc(16, 16) >>> 0
  const planes = { groups: { at: 0, room: 0, bytes: GROUP_BYTES }, items: { at: 0, room: 0, bytes: ITEM_BYTES }, offsets: { at: 0, room: 0, bytes: 4 } }
  const base = layer('words'), over = layer('words-overlay')
  const nodes = new Map(), itemOf = new WeakMap(), areas = new Map(), areaOf = new WeakMap()
  let signed = '', groups = [], items = [], turn = 0, changes = 0
  document.getElementById('access').before(base)

  const room = (plane, count) => {
    if (count > plane.room) {
      if (plane.at) blood.blood_free(plane.at, plane.room * plane.bytes)
      plane.room = Math.max(count, 2 * plane.room, 64)
      plane.at = blood.blood_alloc(plane.room * plane.bytes, 16) >>> 0
    }
    return plane.at
  }

  const area = group => {
    let found = areas.get(group.id)
    if (!found) {
      const box = document.createElement('div'), content = document.createElement('div')
      box.className = 'area'
      box.tabIndex = -1
      box.append(content)
      found = { box, content, x: 0, y: 0, left: 0, top: 0 }
      areas.set(group.id, found)
      areaOf.set(box, found)
    }
    found.turn = turn
    return found
  }

  const put = (style, key, value) => { if (style[key] !== value) style[key] = value }

  const scrollTo = (own, group) => {
    if (!own) return
    // What the app adds reaches here later than where it moves: a box too short would stop before, as if a person had gone back.
    if (group.offX + group.w > group.sizeW) put(own.content.style, 'width', `${(group.sizeW = group.offX + group.w)}px`)
    if (group.offY + group.h > group.sizeH) put(own.content.style, 'height', `${(group.sizeH = group.offY + group.h)}px`)
    own.x = group.offX
    own.y = group.offY
    if (Math.abs(own.left - group.offX) >= 1) own.box.scrollLeft = own.left = group.offX
    if (Math.abs(own.top - group.offY) >= 1) own.box.scrollTop = own.top = group.offY
  }

  /** Where the app has an area now, which the browser may have scrolled already. */
  const boxOf = own => {
    const { w, h } = own.group
    const [x, y, right, bottom] = own.parent ? boxOf(own.parent) : [0, 0, Infinity, Infinity]
    const left = own.inX + (own.parent ? own.parent.originX - own.parent.x : 0), top = own.inY + (own.parent ? own.parent.originY - own.parent.y : 0)
    own.originX = left
    own.originY = top
    return [Math.max(x, left), Math.max(y, top), Math.min(right, left + w), Math.min(bottom, top + h)]
  }

  const place = () => {
    for (const group of groups) {
      if (group.parent < 0) continue
      const own = areas.get(group.id), parent = groups[group.parent]
      if (!own) continue
      const { box, content } = own
      own.group = group
      own.parent = areas.get(parent.id)
      own.inX = group.x - parent.x + parent.offX
      own.inY = group.y - parent.y + parent.offY
      put(box.style, 'left', `${own.inX}px`)
      put(box.style, 'top', `${own.inY}px`)
      put(box.style, 'width', `${group.w}px`)
      put(box.style, 'height', `${group.h}px`)
      put(content.style, 'width', `${group.sizeW}px`)
      put(content.style, 'height', `${group.sizeH}px`)
      scrollTo(own, group)
    }
  }

  const dress = (node, item, old) => {
    const { style } = node
    if (!old || old.x !== item.x) style.left = `${item.x}px`
    if (!old || old.y !== item.y) style.top = `${item.y}px`
    if (item.kind === KIND.text) {
      item.font = `${WEIGHT[item.face] ?? 400} ${item.size}px ${item.face === MONO ? '"Geist Mono", monospace' : 'Geist, sans-serif'}`
      if (!old || old.font !== item.font || old.h !== item.h) style.font = `${WEIGHT[item.face] ?? 400} ${item.size}px/${item.h}px ${item.face === MONO ? '"Geist Mono", monospace' : 'Geist, sans-serif'}`
      if (item.align && (!old || old.w !== item.w || old.align !== item.align)) {
        style.width = `${item.w}px`
        style.textAlign = ALIGN[item.align]
      }
      if (!old || old.text !== item.text) {
        if (node.firstChild) node.firstChild.data = item.text
        else node.textContent = item.text
      }
      if (!old || old.reach !== item.reach) {
        style.paddingRight = `${item.reach}px`
        node.toggleAttribute('data-touching', item.reach < 1)
      }
      if (!old || old.flags !== item.flags) {
        const { flags } = item
        node.className = flags & UNSEEN ? 'unseen' : flags & GUTTER ? 'gutter' : ''
        if (flags & SPOKEN) node.removeAttribute('aria-hidden')
        else node.setAttribute('aria-hidden', 'true')
        if (flags & HEADING) {
          node.role = 'heading'
          node.ariaLevel = String(item.place?.level || 2)
        } else node.removeAttribute('role')
      }
      // Its lines are not broken where the painted ones are: loose, they would make the page longer than it is.
      const whole = item.flags & UNSEEN
      if (whole || old?.flags & UNSEEN) {
        if (whole || !item.align) style.width = whole ? `${item.w}px` : ''
        style.height = whole ? `${item.h}px` : ''
      }
      return
    }
    if (!old || old.w !== item.w) style.width = `${item.w}px`
    if (!old || old.h !== item.h) style.height = `${item.h}px`
    if (item.kind === KIND.control) node.className = 'control'
    else node.className = 'shield'
  }

  /** A drag that goes past the end of a line still takes that line: its box reaches the next text of the row. */
  const reach = () => {
    const after = []
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i]
      if (item.kind !== KIND.text) continue
      const next = after[item.group]
      const end = next && next.x > item.x + item.w - 1 && next.y < item.y + item.h && next.y + next.h > item.y ? next.x : groups[item.group].sizeW
      item.reach = Math.max(0, end - item.x - item.w)
      after[item.group] = item
    }
  }

  const keyOf = item => item.kind === KIND.text ? item.id : `${item.kind}:${item.id}`

  /** The words of a card that comes into view keep their node, and so the mark of the browser's find on them. */
  const leaving = () => {
    const stay = new Set(items.map(keyOf)), found = new Map()
    for (const [key, node] of nodes) if (!stay.has(key) && itemOf.get(node).kind === KIND.text) found.set(node.textContent, key)
    return found
  }
  const taken = (item, left) => {
    const key = item.kind === KIND.text ? left.get(item.text) : undefined
    if (key === undefined) return null
    const node = nodes.get(key)
    left.delete(item.text)
    nodes.delete(key)
    return node
  }

  const build = () => {
    turn++
    const left = leaving()
    const hosts = groups.map(group => group.parent < 0 && !group.overlay ? base : group.parent < 0 ? over : area(group).content)
    const placed = []
    reach()
    for (const item of items) {
      if (item.kind === KIND.group) {
        const group = groups[item.from]
        placed.push([hosts[item.group], areas.get(group.id).box])
        continue
      }
      if (item.kind === KIND.picture) {
        needPicture(item.box, item.text)
        continue
      }
      const key = keyOf(item)
      let node = nodes.get(key)
      if (!node) {
        node = taken(item, left) ?? document.createElement('span')
        nodes.set(key, node)
      }
      dress(node, item, itemOf.get(node))
      itemOf.set(node, item)
      node.turn = turn
      placed.push([hosts[item.group], node])
    }
    const selection = getSelection()
    const kept = selection.isCollapsed ? null : selection
    for (const [key, node] of nodes) {
      if (node.turn === turn || kept?.containsNode(node, true)) continue
      node.remove()
      nodes.delete(key)
    }
    for (const [id, own] of areas) {
      if (own.turn === turn) continue
      own.box.remove()
      areas.delete(id)
    }
    /** The last one in each host: the one after it may leave for another host meanwhile. */
    const last = new Map()
    const live = node => {
      while (node && node.turn !== turn && areaOf.get(node)?.turn !== turn) node = node.nextSibling
      return node
    }
    for (const [host, node] of placed) {
      const at = live(last.has(host) ? last.get(host).nextSibling : host.firstChild)
      if (at !== node) host.insertBefore(node, at)
      last.set(host, node)
    }
    if (over.firstChild && !over.isConnected) document.getElementById('access-overlay')?.before(over)
  }

  /** Puts every button and field where it belongs between the texts, for a screen reader. */
  const own = () => {
    const drawn = new Map(Array.from(surface.querySelectorAll('[data-id]'), control => [control.dataset.id, control]))
    for (const item of items) {
      if (item.kind !== KIND.control) continue
      const node = nodes.get(keyOf(item))
      const name = item.id.toString(16).padStart(16, '0')
      const control = drawn.get(name)
      if (control) {
        if (control.id !== `c${name}`) control.id = `c${name}`
        if (node.getAttribute('aria-owns') === control.id) continue
        node.setAttribute('aria-owns', control.id)
        node.removeAttribute('aria-label')
        node.role = 'none'
      } else if (node.ariaLabel !== item.text) {
        node.removeAttribute('aria-owns')
        node.role = 'button'
        node.ariaLabel = item.text
      }
    }
    const dialog = document.getElementById('access-overlay')
    if (dialog?.role === 'dialog') dialog.setAttribute('aria-owns', over.id)
    else dialog?.removeAttribute('aria-owns')
  }

  let listed = '', listNodes = []

  /**
   * Tells a screen reader which texts are the items of a list. They are not moved, which would lose what is selected: an empty
   * node before the first one says that it is the list and which nodes are its own.
   */
  const list = () => {
    const open = [], roots = [], owned = new Map()
    for (const item of items) {
      if (item.kind !== KIND.control && !(item.kind === KIND.text && item.flags & SPOKEN)) continue
      const { lists: depth = 0, item: nth = 0, items: count = 0 } = item.place ?? {}
      if (!depth || open[0]?.group !== item.group) open.length = 0
      if (!depth) continue
      const node = nodes.get(keyOf(item)), here = open[depth - 1]
      // After the words of an item come only its links; the state of a task goes before them and takes no room.
      const goesOn = !nth || (here?.nth === nth && (item.kind === KIND.control || here.waits))
      const follows = here && nth > here.nth && count === here.count
      open.length = Math.min(open.length, goesOn || follows ? depth : depth - 1)
      while (open.length < depth) {
        const next = { group: item.group, nth: 0, count, before: node, items: [] }
        if (open.length) open.at(-1).items.at(-1).own.push(next)
        else roots.push(next)
        next.items.push({ nth: 0, count, own: [] })
        open.push(next)
      }
      const own = open.at(-1)
      if (!goesOn) {
        // The first item of the list, or the next one.
        if (own.items.at(-1).own.length) own.items.push({ nth, count, own: [] })
        else own.items.at(-1).nth = nth
        own.nth = nth
      }
      own.waits = item.kind === KIND.text && item.w < 1
      const id = `w${item.kind}${item.id.toString(16)}`
      owned.set(id, node)
      own.items.at(-1).own.push(id)
    }
    const sign = JSON.stringify(roots, (key, value) => key === 'before' || key === 'group' ? undefined : value)
    if (sign === listed && listNodes.every(([node, before]) => node.nextSibling === before)) return
    listed = sign
    for (const [node] of listNodes) node.remove()
    listNodes = []
    for (const [id, node] of owned) node.id = id
    let named = 0
    const make = (role, before, ids) => {
      const node = document.createElement('span')
      node.role = role
      node.id = `list${named++}`
      node.setAttribute('aria-owns', ids.join(' '))
      before.before(node)
      listNodes.push([node, before])
      return node
    }
    const build = ({ items: own, before }) => make('list', before, own.map(({ nth, count, own: held }) => {
      const node = make('listitem', before, held.map(one => typeof one === 'string' ? one : build(one)))
      if (nth) {
        node.ariaPosInSet = String(nth)
        node.ariaSetSize = String(count)
      }
      return node.id
    })).id
    roots.forEach(build)
  }

  let owning = false
  const ownSoon = () => {
    if (owning) return
    owning = true
    setTimeout(() => {
      owning = false
      own()
      list()
    }, 60)
  }

  const read = text => {
    if (!blood.gather_text(handle, head, 4)) return
    const [groupCount, itemCount, low, high] = new Uint32Array(blood.memory.buffer, head, 4)
    const groupsAt = room(planes.groups, groupCount)
    blood.read_text_groups(handle, groupsAt, planes.groups.room)
    groups = readGroups(blood.memory.buffer, groupsAt, groupCount)
    const sign = `${low}:${high}`
    if (sign !== signed) {
      signed = sign
      const itemsAt = room(planes.items, itemCount)
      blood.read_text_items(handle, itemsAt, planes.items.room)
      items = readItems(blood.memory.buffer, itemsAt, itemCount, text())
      build()
    }
    place()
    const modal = document.getElementById('access').inert
    if (base.inert !== modal) base.inert = modal
    ownSoon()
  }

  let waiting = 0, since = 0, latest = null, wanted = false
  let scrollRaf = 0, scrollTimer = 0, scrolling = false, deferredText = false, held = false
  const pendingScroll = new Set()
  const readNow = () => {
    clearTimeout(waiting)
    waiting = 0
    wanted = blood.want_text(handle) !== 0
    if (wanted) return redraw()
    read(latest)
    since = performance.now()
  }

  const clampScroll = (value, limit) => Math.min(Math.max(value, 0), Math.max(0, limit))

  const tryScroll = (moved, ax, ay) => {
    const { x, y, group } = moved
    const goes = (from, by, room) => Math.abs(by) >= 1 && Math.abs(Math.min(Math.max(from + by, 0), Math.max(room, 0)) - from) >= 1
    const heard = goes(x, ax, group.sizeW - group.w) || goes(y, ay, group.sizeH - group.h) ? SPOTS : SPOTS.slice(0, 1)
    const box = boxOf(moved)
    for (const spot of heard) {
      if (scrollAt(box, spot, ax, ay)) return true
    }
    return false
  }

  const flushScroll = () => {
    if (scrollRaf) {
      cancelAnimationFrame(scrollRaf)
      scrollRaf = 0
    }
    if (!pendingScroll.size) return false
    const batch = [...pendingScroll]
    pendingScroll.clear()
    let any = false
    for (const moved of batch) {
      if (!moved.box.isConnected) continue
      moved.left = moved.box.scrollLeft
      moved.top = moved.box.scrollTop
      const dx = moved.left - moved.x, dy = moved.top - moved.y
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue
      const { group } = moved
      if (Math.abs(dx) < 1 && blood.roll_text(handle, groups.indexOf(group), dy)) {
        moved.y = clampScroll(moved.top, group.sizeH - group.h)
        any = true
        continue
      }
      if (Math.abs(dx) >= 1 && Math.abs(dy) >= 1) {
        if (tryScroll(moved, dx, 0)) {
          moved.x = clampScroll(moved.left, group.sizeW - group.w)
          any = true
        }
        if (tryScroll(moved, 0, dy)) {
          moved.y = clampScroll(moved.top, group.sizeH - group.h)
          any = true
        }
      } else {
        const ax = Math.abs(dx) < 1 ? 0 : dx, ay = Math.abs(dy) < 1 ? 0 : dy
        if (tryScroll(moved, ax, ay)) {
          if (ax) moved.x = clampScroll(moved.left, group.sizeW - group.w)
          if (ay) moved.y = clampScroll(moved.top, group.sizeH - group.h)
          any = true
        }
      }
    }
    if (any) redraw()
    return any
  }

  const finishScroll = () => {
    clearTimeout(scrollTimer)
    scrollTimer = 0
    if (scrollRaf) flushScroll()
    if (!scrolling) return
    scrolling = false
    onScrollState(false)
    if (deferredText && latest) {
      deferredText = false
      readNow()
    } else {
      for (const group of groups) if (group.parent >= 0) scrollTo(areas.get(group.id), group)
    }
  }

  /** A finger that stops on its way still holds the page: putting it anywhere else would take it from under the finger. */
  const rest = () => {
    clearTimeout(scrollTimer)
    if (!held) scrollTimer = setTimeout(finishScroll, SCROLL_QUIET)
  }

  surface.addEventListener('touchstart', ({ target }) => {
    held = true
    const leave = ({ type, touches }) => {
      if (touches.length) return
      held = false
      for (const end of ['touchend', 'touchcancel']) target.removeEventListener(end, leave)
      if (scrolling) rest()
    }
    // They reach the node where the finger landed even if it is no longer in the page.
    for (const end of ['touchend', 'touchcancel']) target.addEventListener(end, leave, { passive: true })
  }, { capture: true, passive: true })

  const markScrolling = () => {
    rest()
    if (!scrolling) {
      scrolling = true
      onScrollState(true)
    }
  }

  /** Follows the scrolling at once, and new texts too unless there are many and the page keeps changing. */
  const sync = text => {
    latest = text
    const offsetsAt = room(planes.offsets, groups.length)
    const news = blood.follow_text(handle, offsetsAt, groups.length)
    const offsets = new Float32Array(blood.memory.buffer, offsetsAt, groups.length)
    groups.forEach((group, i) => {
      if (group.parent < 0 || group.offY === offsets[i]) return
      group.offY = offsets[i]
      if (!scrolling) scrollTo(areas.get(group.id), group)
      changes++
    })
    if (!(news & STALE)) return
    changes++
    if (news & MOVING) return
    if (scrolling) {
      deferredText = true
      return
    }
    if (wanted || items.length < MANY || performance.now() - since > PATIENCE) readNow()
    else {
      clearTimeout(waiting)
      waiting = setTimeout(readNow, QUIET)
    }
  }

  surface.addEventListener('scroll', e => {
    const moved = areaOf.get(e.target)
    if (!moved) return
    moved.left = moved.box.scrollLeft
    moved.top = moved.box.scrollTop
    const dx = moved.left - moved.x, dy = moved.top - moved.y
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
    pendingScroll.add(moved)
    markScrolling()
    if (!scrollRaf) scrollRaf = requestAnimationFrame(flushScroll)
  }, { capture: true, passive: true })

  document.addEventListener('selectionchange', () => base.classList.toggle('selected', !getSelection().isCollapsed))
  document.addEventListener('copy', e => {
    const selection = getSelection()
    if (e.defaultPrevented || selection.isCollapsed || !surface.contains(selection.anchorNode)) return
    e.clipboardData.setData('text/plain', selectedText(selection, node => itemOf.get(node)))
    e.preventDefault()
  })

  /** Moves the largest area that scrolls down, for the keys no view wants. */
  const scrollMain = by => {
    const main = [...areas.values()].filter(({ box }) => box.scrollHeight > box.clientHeight + 1)
      .sort((a, b) => b.box.clientHeight * b.box.clientWidth - a.box.clientHeight * a.box.clientWidth)[0]
    if (!main) return
    const most = main.box.scrollHeight - main.box.clientHeight
    main.box.scrollTop = Math.min(most, Math.max(0, main.box.scrollTop + by))
  }

  /** Selects the whole paragraph that a text is a line of. */
  const takeParagraph = node => {
    const at = items.indexOf(itemOf.get(node))
    if (at < 0) return
    const part = i => {
      if (items[i]?.kind !== KIND.text) return null
      const box = nodes.get(keyOf(items[i])).getBoundingClientRect()
      return { item: items[i], text: items[i].text, left: box.left, right: box.right - items[i].reach, top: box.top, bottom: box.bottom }
    }
    const goesOn = (a, b) => a !== null && b !== null && isJoined(a, b)
    let first = at, last = at
    while (goesOn(part(first - 1), part(first))) first--
    while (goesOn(part(last), part(last + 1))) last++
    const [from, to] = [first, last].map(i => nodes.get(keyOf(items[i])).firstChild)
    if (from && to) getSelection().setBaseAndExtent(from, 0, to, to.data.length)
  }

  /** Two presses take a word, which the browser does, and three a paragraph. On a control they are only presses. */
  const takePresses = e => {
    if (!itemOf.has(e.target)) return true
    if (controls().some(box => e.clientX >= box.left && e.clientX < box.right && e.clientY >= box.top && e.clientY < box.bottom)) return false
    if (e.detail === 2) return true
    takeParagraph(e.target)
    return false
  }

  /** Where the controls in view are: a finger may fall beside the one it means. */
  const controls = () => {
    const found = []
    for (const item of items) {
      if (item.kind !== KIND.control || (base.inert && !groupOf(item).overlay)) continue
      const node = nodes.get(keyOf(item)), box = node.getBoundingClientRect()
      const x = (box.left + box.right) / 2, y = (box.top + box.bottom) / 2
      let area = node.closest('.area'), shown = true
      for (; area && shown; area = area.parentElement.closest('.area')) {
        const own = area.getBoundingClientRect()
        shown = x >= own.left && x < own.right && y >= own.top && y < own.bottom
      }
      if (shown) found.push(box)
    }
    return found
  }
  const groupOf = item => {
    let group = groups[item.group]
    while (group.parent >= 0) group = groups[group.parent]
    return group
  }

  /** What is selected, where its first letter is and where it ends, or null. */
  const picked = () => {
    const selection = getSelection()
    if (selection.isCollapsed || !surface.contains(selection.anchorNode)) return null
    const range = selection.getRangeAt(0)
    const rects = [...range.getClientRects()].filter(r => r.width > 0)
    if (!rects.length) return null
    const walk = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentNode : range.startContainer
    let node = walk
    while (node && !itemOf.has(node)) node = node.parentNode
    const first = items.indexOf(itemOf.get(node))
    const start = rects[0], end = rects[rects.length - 1], base = surface.getBoundingClientRect()
    return {
      text: selectedText(selection, n => itemOf.get(n)),
      first: Math.max(0, first),
      at: [start.left + 1 - base.left, start.top + start.height / 2 - base.top, end.right - base.left, end.bottom - base.top],
    }
  }

  return { sync, scrollMain, finishScroll, controls, takePresses, picked, state: () => `${changes} ${document.activeElement?.dataset.id}`, selected: () => selectedText(getSelection(), node => itemOf.get(node)) }
}
