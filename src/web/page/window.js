import { openWindow as openSurface } from './surface.js'
import { EV } from './abi.js'
import { contrasted, onContrast } from './contrast.js'
import { boardServer } from './server.js'
import { copy, openChat, openLink } from './outside.js'
import { glass } from './glass.js'
import { fingers } from './fingers.js'
import { firstFrame, isFilm, viewerFilm } from './film.js'
import { address } from './address.js'
import { pictureShelf } from './pictures.js'
import { onPaper } from './print.js'
import { shapes } from './shapes.js'
import { textLayer } from './text.js'
import { touches } from './touch.js'
import { visitor } from './visitor.js'
import { localZone } from './zone.js'

const RELAY = '\uE800'
const COMMAND = 1, SHIFT = 2, ALT = 4
const KEYS = { ArrowUp: 63232, ArrowDown: 63233, ArrowLeft: 63234, ArrowRight: 63235, Home: 63273, End: 63275, PageUp: 63276, PageDown: 63277, Delete: 63272, Enter: 13, Tab: 9, F8: 63243 }
/** What stays with the browser and the fields even if a view asks for it. */
const BROWSER = new Set([...'acfjlnoprtuvwxz0123456789+-='])
/** The only keys the page takes with Alt: the others are the browser's or write a letter. */
const VERTICAL = new Set(['ArrowUp', 'ArrowDown'])
const LINE = 40
const PAGE_BYTES = 65536
const CHOICES = 'vstack-board.'
const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
const pictureOf = async source => {
  const response = await fetch(source)
  if (!response.ok) throw Error(`HTTP ${response.status}`)
  return createImageBitmap(await response.blob())
}
const encoder = new TextEncoder(), decoder = new TextDecoder()

const isTyping = node => node?.tagName === 'INPUT' || node?.tagName === 'TEXTAREA'

/** Leaves to a field the keys that move or edit inside it. */
const editsField = (e, command) => isTyping(e.target) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End'
  || e.key === 'PageUp' || e.key === 'PageDown' || e.key === 'Delete' || (e.key === 'Enter' && e.shiftKey) || (command && e.key.startsWith('Arrow')))

const relayed = (e, takes) => {
  const command = isMac ? e.metaKey : e.ctrlKey
  if (e.altKey) {
    const code = KEYS[e.key]
    return !command && !e.shiftKey && VERTICAL.has(e.key) && takes(code, ALT) ? { mods: ALT, code } : null
  }
  if ((isMac ? e.ctrlKey : e.metaKey) || editsField(e, command)) return null
  const mods = (command ? COMMAND : 0) | (e.shiftKey ? SHIFT : 0)
  const key = e.key.toLowerCase()
  if (command && key.length === 1) return !BROWSER.has(key) && takes(key.codePointAt(0), mods) ? { mods, code: key.codePointAt(0) } : null
  const code = KEYS[e.key]
  if (!code) return null
  // The host scrolls the page for the page keys; a view that asks for them takes them first.
  if ((e.key === 'PageUp' || e.key === 'PageDown') && !takes(code, mods)) return null
  if (e.key === 'Enter') return !e.repeat && (command ? takes(code, mods) : isTyping(e.target)) ? { mods, code } : null
  if (e.key === 'Tab') return !command && takes(code, mods) ? { mods, code } : null
  return { mods, code }
}

/** A press on words focuses their area, and the app only moves the keyboard while the surface or a control has it. */
const takeKeyboard = (surface, pressed) => {
  const active = document.activeElement
  // The browser moves the keyboard to the words under the pointer after the app gave it to the control.
  if (pressed?.isConnected && !isTyping(active)) return pressed.focus({ preventScroll: true })
  if (!surface.contains(active) || active.classList.contains('area')) surface.focus({ preventScroll: true })
}

/** What a person chose on an earlier visit, here or in the board made with React; a browser may refuse to say. */
const kept = () => {
  try {
    return Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith(CHOICES)))
  } catch {
    return {}
  }
}
const keep = (key, value) => { try { localStorage.setItem(key, value) } catch {} }

/** The control with the keyboard, when the press is on it: nothing says again that it takes it. */
const heldAt = ({ clientX, clientY }) => {
  const active = document.activeElement
  if (!active?.matches('button')) return undefined
  const { left, top, right, bottom } = active.getBoundingClientRect()
  return clientX >= left && clientX < right && clientY >= top && clientY < bottom ? active : undefined
}

/** Lets a press become a selection: once text is being selected the app no longer has the pointer. */
const selectByPointer = (surface, ownsDrag, placesCaret, takesPresses, movesPage, onQuote) => {
  let press = null, touched = false
  const listen = (type, heard) => window.addEventListener(type, heard, { capture: true })
  listen('pointerdown', e => {
    touched = e.pointerType === 'touch'
    if (!e.isPrimary || e.button !== 0) return
    press = surface.contains(e.target) ? { id: e.pointerId, selecting: false, held: heldAt(e) } : null
    if (press && e.pointerType !== 'touch' && !e.shiftKey && !isTyping(e.target) && !onQuote(e)) getSelection().removeAllRanges()
  })
  listen('pointermove', e => {
    if (press?.id !== e.pointerId || isTyping(document.activeElement)) return
    if (ownsDrag()) {
      if (!surface.hasPointerCapture(e.pointerId)) surface.setPointerCapture(e.pointerId)
      return
    }
    if (!press.selecting && !getSelection().isCollapsed) {
      press.selecting = true
      surface.dispatchEvent(new PointerEvent('pointercancel', { pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: true }))
    }
    if (press.selecting) e.stopImmediatePropagation()
  })
  // A finger starts captured by what is under it, and the surface taking it is not the end of the press.
  listen('lostpointercapture', e => { if (e.target !== surface && surface.contains(e.target)) e.stopImmediatePropagation() })
  listen('focusin', e => { if (press && e.target.matches?.('button')) press.control ??= e.target })
  let blockingTouch = false
  const stopTouch = e => { if (e.cancelable && ownsDrag() && !movesPage()) e.preventDefault() }
  const blockTouch = on => {
    if (on === blockingTouch) return
    blockingTouch = on
    if (on) surface.addEventListener('touchmove', stopTouch, { passive: false })
    else surface.removeEventListener('touchmove', stopTouch)
  }
  listen('pointerup', e => {
    if (press?.id !== e.pointerId) return
    blockTouch(false)
    if (press.selecting) e.stopImmediatePropagation()
    else if (getSelection().isCollapsed) takeKeyboard(surface, press.control ?? press.held)
    press = null
  })
  listen('pointercancel', e => {
    if (!e.isTrusted || press?.id !== e.pointerId) return
    blockTouch(false)
    press = null
  })
  surface.addEventListener('selectstart', e => { if (ownsDrag()) e.preventDefault() })
  surface.addEventListener('mousedown', e => {
    // A press on the bar of a selection leaves it, and the keyboard where it is.
    if (onQuote(e)) return e.preventDefault()
    // After a tap it comes when the app has already moved the keyboard, and would take it to the words.
    if (touched ? !isTyping(e.target) : placesCaret() || (e.detail > 1 && !e.shiftKey && !takesPresses(e))) e.preventDefault()
  })
  surface.addEventListener('dragstart', e => e.preventDefault())
  return blockTouch
}

/** The page's colour, for what the browser and the system draw around it. */
const paintAround = scheme => {
  document.documentElement.dataset.scheme = scheme
  const { backgroundColor } = getComputedStyle(document.documentElement)
  for (const meta of document.querySelectorAll('meta[name=theme-color]')) meta.content = backgroundColor
}

export async function openWindow(bytes, width, height, reduced) {
  const [ui, pictures] = await Promise.all([openSurface(bytes, width, height, reduced), pictureShelf(), ...[...document.fonts].map(face => face.load())])
  const { exports: blood, handle } = ui
  const surface = document.getElementById('surface'), spoken = document.getElementById('spoken')
  const pending = []
  const dark = matchMedia('(prefers-color-scheme: dark)'), still = matchMedia('(prefers-reduced-motion: reduce)'), finger = matchMedia('(pointer: coarse)')
  const room = size => ({ ptr: blood.blood_alloc(size, 16) >>> 0, size })
  const server = boardServer()
  let page = room(PAGE_BYTES), wish = room(1024), alarm = 0

  const relay = item => {
    if (item) {
      pending.push(item)
      if (item.mods || getSelection().isCollapsed) takeKeyboard(surface)
    }
    surface.dispatchEvent(new KeyboardEvent('keydown', { key: RELAY, bubbles: true, cancelable: true }))
  }
  let scrolling = false, flushHostSync = null
  const onScrollState = active => {
    scrolling = active
    surface.classList.toggle('scrolling', active)
    if (!active) flushHostSync?.()
  }
  const scrollAt = ([left, top, right, bottom], [across, down], deltaX, deltaY) => {
    const viewW = surface.clientWidth || innerWidth
    const viewH = surface.clientHeight || innerHeight
    const x = left + (Math.min(viewW, right) - left) * across
    const y = top + (Math.min(viewH, bottom) - top) * down
    return blood.scroll_page(handle, x, y, deltaX, deltaY) !== 0
  }
  const loadPicture = async (id, source) => {
    const put = pictures.wait(id)
    try {
      const picture = isFilm(source) ? await firstFrame(source) : await pictureOf(source)
      if (ui.dead) return picture.close()
      const { width, height } = picture
      put(picture)
      withText(source, (ptr, len) => blood.size_page(handle, width, height, ptr, len))
      relay()
    } catch (error) {
      console.warn(`Picture ${source}:`, error)
    }
  }
  const words = textLayer(surface, blood, handle, scrollAt, (id, source) => { if (!pictures.has(id)) loadPicture(id, source) }, () => relay(), onScrollState)
  const panes = glass(surface, blood, handle)
  const pinch = fingers(surface, blood, handle, () => { if (!ui.dead) relay() })
  const withText = (text, call) => {
    const data = encoder.encode(text)
    const size = Math.max(data.length, 1)
    const ptr = blood.blood_alloc(size, 16) >>> 0
    new Uint8Array(blood.memory.buffer, ptr, data.length).set(data)
    try { return call(ptr, data.length) } finally { blood.blood_free(ptr, size) }
  }
  const film = viewerFilm({
    meta: (source, w, h, ms, fps) => { if (!ui.dead) withText(source, (ptr, len) => blood.video_meta(handle, w, h, ms, fps, ptr, len)) },
    frame: (source, ms, playing) => { if (!ui.dead) withText(source, (ptr, len) => blood.video_frame(handle, ms, playing, ptr, len)) },
    error: (source, why) => { if (!ui.dead) withText(source, (ptr, len) => withText(why, (said, size) => blood.video_error(handle, ptr, len, said, size))) },
  }, () => { if (!ui.dead) relay() })
  pictures.setFilm(film.picture)
  const followFilm = () => {
    const take = () => blood.video_state(handle, wish.ptr, wish.size)
    let length = take()
    if (length > wish.size) {
      blood.blood_free(wish.ptr, wish.size)
      wish = room(length)
      length = take()
    }
    film.follow(length > 0 ? JSON.parse(decoder.decode(new Uint8Array(blood.memory.buffer, wish.ptr, length))) : null)
  }
  const answer = (id, { status, text, etag = '' }) => {
    if (ui.dead) return
    withText(etag, (tag, size) => withText(text, (ptr, len) => blood.answer_page(handle, id, status, Date.now(), tag, size, ptr, len)))
    relay()
  }
  const choose = choices => withText(JSON.stringify(choices), (ptr, len) => blood.choose_page(handle, ptr, len))
  const place = address(named => withText(named, (ptr, len) => blood.visit_page(handle, ptr, len)))
  const errands = {
    Send: ({ request: { id, method, path, body, etag } }) => server.ask(method, path, body, etag).then(reply => answer(id, reply)),
    Copy: ({ text }) => copy(text),
    Say: ({ text }) => { spoken.textContent = text },
    Keep: ({ key, value }) => keep(key, value),
    Link: ({ href }) => {
      if (/^t3code:\/\/threads\//.test(href)) openChat(href)
      else if (/^(https?:|\/artifacts\/)/.test(href)) openLink(href)
    },
    StartAgain: () => location.reload(),
  }
  /** Carries out what the page asks for, now and when it says that it has more. */
  const settle = () => {
    if (ui.dead) return
    clearTimeout(alarm)
    const take = () => blood.turn_page(handle, Date.now(), page.ptr, page.size)
    let length = take()
    if (length > page.size) {
      blood.blood_free(page.ptr, page.size)
      page = room(length)
      length = take()
    }
    const [scheme, title, rest, named, ...asked] = decoder.decode(new Uint8Array(blood.memory.buffer, page.ptr, length)).split('\n')
    if (rest === '0') relay()
    else if (rest) alarm = setTimeout(settle, Number(rest))
    if (document.documentElement.dataset.scheme !== scheme) paintAround(scheme)
    if (document.title !== title) document.title = title
    place.follow(named)
    pictures.look(JSON.parse(named).task ?? '')
    followFilm()
    for (const line of asked) {
      const errand = JSON.parse(line)
      const [[name, value]] = typeof errand === 'string' ? [[errand]] : Object.entries(errand)
      errands[name]?.(value)
    }
  }
  let held = 0n
  /** The page moves the keyboard only where it already is, and a page just open, or one whose control went away, leaves it nowhere. */
  const takeFrom = focus => {
    if (focus !== held && focus && document.activeElement === document.body) surface.focus({ preventScroll: true })
    held = focus
  }
  /** Runs once the frame is painted: what it calls may move the memory the frame is read from. */
  const placed = (at, length) => () => {
    words.sync(() => new Uint8Array(blood.memory.buffer, at, length))
    panes()
    pinch.follow()
    surface.classList.toggle('across', blood.over_edge(handle) !== 0)
    settle()
    pictures.release()
  }
  let blockTouch = () => {}
  const step = (...args) => {
    const kind = args[1] ?? 0
    // A finger presses without having moved there, and the page takes a press on what nothing points at for the Tab key.
    if (kind === EV.down) ui.step(args[0], EV.move, 0, args[3], args[4])
    const frame = ui.step(...args)
    if (frame.quit) return frame
    if (kind === EV.down) blockTouch(blood.owns_drag(handle) !== 0)
    else if (kind === EV.up || kind === EV.cancel) blockTouch(false)
    contrasted(frame, document.documentElement.dataset.scheme === 'dark')
    frame.runs = [...shapes(frame, pictures), ...frame.runs]
    takeFrom(frame.focus)
    frame.scrolling = scrolling
    frame.placed = placed(frame.text.byteOffset, frame.textBytes)
    return frame
  }
  const follow = () => {
    blood.system_dark(handle, dark.matches)
    relay()
  }

  window.addEventListener('pointerdown', () => words.finishScroll(), { capture: true })
  window.addEventListener('keydown', e => {
    if (e.key === RELAY || e.isComposing || e.defaultPrevented) return
    words.finishScroll()
    if (e.shiftKey && !getSelection().isCollapsed && !isTyping(e.target)) return
    const item = relayed(e, (code, mods) => blood.takes_key(handle, code, mods))
    if (!item) {
      // The browser moves the focus on its own. RELAY has already told `pkg/ui`'s host that no pointer is at work, so the
      // host does not say it to the page, which would take the focus for that of the last press and draw no ring.
      if (e.key === 'Tab') {
        pending.push({ mods: 0, code: 0 })
        relay()
      }
      return
    }
    e.preventDefault()
    e.stopImmediatePropagation()
    const before = words.state()
    relay(item)
    if (isTyping(e.target) || item.mods || words.state() !== before) return
    const by = { ArrowUp: -LINE, ArrowDown: LINE, Home: -Infinity, End: Infinity }[e.key]
    if (by) words.scrollMain(by)
  }, { capture: true })
  dark.addEventListener('change', follow)
  still.addEventListener('change', () => {
    blood.prefer_reduced(handle, still.matches)
    relay()
  })
  finger.addEventListener('change', () => {
    blood.touch_page(handle, finger.matches)
    relay()
  })
  onContrast(() => relay())
  onPaper(() => relay())
  touches(surface, words.controls)
  const onQuote = e => {
    const box = surface.getBoundingClientRect()
    return blood.on_quote(handle, e.clientX - box.left, e.clientY - box.top) !== 0
  }
  /** Tells the page what is selected, once the press that selects is over. It listens before what selects, which keeps the
   * end of that press to itself. */
  let dragging = false, telling = 0
  const tell = () => {
    clearTimeout(telling)
    telling = setTimeout(() => {
      if (ui.dead || dragging) return
      const own = words.picked()
      const [x, y, endX, endY] = own?.at ?? [0, 0, 0, 0]
      if (withText(own?.text ?? '', (ptr, len) => blood.select_page(handle, x, y, endX, endY, own?.first ?? 0, ptr, len))) relay()
    }, 120)
  }
  // The press that becomes a selection is cancelled for the app, which is not its end.
  window.addEventListener('pointerdown', e => { if (e.isTrusted) dragging = true }, { capture: true })
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, e => { if (e.isTrusted) { dragging = false; tell() } }, { capture: true })
  document.addEventListener('selectionchange', () => { if (!dragging) tell() })
  blockTouch = selectByPointer(surface, () => blood.owns_drag(handle) !== 0, () => blood.places_caret(handle) !== 0, words.takePresses, pinch.leavesToPage, onQuote)
  document.addEventListener('visibilitychange', () => {
    blood.see_page(handle, !document.hidden)
    settle()
  })
  window.addEventListener('online', () => {
    blood.see_page(handle, !document.hidden)
    blood.hurry_page(handle)
    settle()
  })
  window.addEventListener('storage', ({ key, newValue }) => {
    if (!key?.startsWith(CHOICES) || newValue === null) return
    choose({ [key]: newValue })
    relay()
  })
  blood.system_dark(handle, dark.matches)
  blood.touch_page(handle, finger.matches)
  withText(JSON.stringify(localZone()), (ptr, len) => blood.zone_page(handle, ptr, len))
  withText(JSON.stringify(visitor()), (ptr, len) => blood.visitor_page(handle, ptr, len))
  const strip = () => blood.strip_page(handle, parseFloat(getComputedStyle(surface).scrollPaddingBottom) || 0)
  strip()
  window.addEventListener('resize', () => { if (!ui.dead) strip() })
  choose(kept())
  place.visit()
  window.addEventListener('popstate', () => {
    place.visit()
    relay()
  })
  blood.see_page(handle, !document.hidden)
  if (!server.live) blood.still_page(handle)
  settle()
  if (server.live && 'serviceWorker' in navigator && isSecureContext && document.getElementById('page-assets')) {
    const register = () => {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
        const urls = [...new Set([
          ...Object.values(JSON.parse(document.getElementById('page-assets')?.textContent || '{}')),
          ...[...document.querySelectorAll('link[href*="?v="], script[src*="?v="]')].map(el => el.getAttribute('href') || el.getAttribute('src')),
        ])]
        const warm = sw => sw?.postMessage({ type: 'warm', urls })
        if (reg.active) warm(reg.active)
        else (reg.installing || reg.waiting)?.addEventListener('statechange', e => { if (e.target.state === 'activated') warm(e.target) })
      }).catch(() => {})
    }
    if (typeof requestIdleCallback === 'function') requestIdleCallback(register)
    else setTimeout(register, 0)
  }

  return {
    get dead() { return ui.dead },
    edit: ui.edit,
    scrollAt: (x, y, dx, dy) => blood.scroll_page(handle, x, y, dx, dy) !== 0,
    setScrollFlush: fn => { flushHostSync = fn },
    close: () => ui.close(),
    step(now, kind = 0, mods = 0, a = 0, b = 0) {
      if (kind !== EV.key || a !== RELAY.codePointAt(0)) return step(now, kind, mods, a, b)
      const item = pending.shift()
      return item ? step(now, EV.key, item.mods, item.code, 0) : step(now)
    },
  }
}
