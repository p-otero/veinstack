const MARK = '#film'

/** The page marks the pictures that are the first frame of a video. */
export const isFilm = source => source.endsWith(MARK)

/** What a video shows before it plays. Phones only fetch its first bytes. */
export const firstFrame = source => new Promise((done, fail) => {
  const film = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' })
  const leave = () => { clearTimeout(late); film.removeAttribute('src'); film.load() }
  const late = setTimeout(() => { leave(); fail(Error('no frame came')) }, 15000)
  film.addEventListener('loadedmetadata', () => { film.currentTime = Math.min(0.1, film.duration / 2 || 0) }, { once: true })
  film.addEventListener('seeked', () => createImageBitmap(film).then(done, fail).finally(leave), { once: true })
  film.addEventListener('error', () => { clearTimeout(late); fail(Error('it does not play here')) }, { once: true })
  film.src = source.slice(0, -MARK.length)
})

/** The bytes of a file from `from`, up to `size`; a server may give fewer in each answer. */
const bytesOf = async (source, from, size) => {
  const out = new Uint8Array(size)
  let have = 0
  while (have < size) {
    const reply = await fetch(source, { headers: { Range: `bytes=${from + have}-${from + size - 1}` } })
    if (reply.status !== 206) break
    const part = new Uint8Array(await reply.arrayBuffer())
    if (!part.length) break
    out.set(part.subarray(0, size - have), have)
    have += part.length
  }
  return new DataView(out.buffer, 0, Math.min(have, size))
}

/** The box of an MP4 at `at`: its name, where its content begins and where it ends. */
const boxAt = (d, at) => {
  if (at + 8 > d.byteLength) return null
  const long = d.getUint32(at) === 1 && at + 16 <= d.byteLength
  const size = long ? Number(d.getBigUint64(at + 8)) : d.getUint32(at)
  return { name: String.fromCharCode(...[4, 5, 6, 7].map(i => d.getUint8(at + i))), from: at + (long ? 16 : 8), to: size ? at + size : Infinity }
}
const inside = (d, { from, to }, name) => {
  const out = []
  for (let at = from, box; at < Math.min(to, d.byteLength) && (box = boxAt(d, at)) && box.to > at; at = box.to) if (box.name === name) out.push(box)
  return out
}

const MOST_HEAD = 16 << 20

/** How many frames a second an MP4 has, which no browser says, or 0 in a file of another kind. */
const rateOf = async source => {
  let at = 0, moov = null
  for (let i = 0; i < 16 && !moov; i++) {
    const own = boxAt(await bytesOf(source, at, 16), 0)
    if (!own || own.to < 8 || own.to === Infinity) return 0
    if (own.name === 'moov') moov = { at, size: own.to }
    at += own.to
  }
  if (!moov || moov.size > MOST_HEAD) return 0
  const d = await bytesOf(source, moov.at, moov.size)
  for (const trak of inside(d, boxAt(d, 0), 'trak')) {
    const [mdia] = inside(d, trak, 'mdia'), [kind] = mdia ? inside(d, mdia, 'hdlr') : []
    if (!kind || d.getUint32(kind.from + 8) !== 0x76696465) continue
    const [head] = inside(d, mdia, 'mdhd'), [stts] = ['minf', 'stbl', 'stts'].reduce((boxes, name) => boxes.flatMap(box => inside(d, box, name)), [mdia])
    if (!head || !stts) return 0
    const scale = d.getUint32(head.from + (d.getUint8(head.from) === 1 ? 20 : 12))
    let frames = 0, time = 0
    for (let i = 0, count = d.getUint32(stts.from + 4); i < count; i++) {
      const own = d.getUint32(stts.from + 8 + i * 8)
      frames += own
      time += own * d.getUint32(stts.from + 12 + i * 8)
    }
    return time ? (frames * scale) / time : 0
  }
  return 0
}

/**
 * The video of the viewer, which the page paints as one more picture. `tell` hears what the page has to know of it,
 * and `paint` asks for another frame of the page.
 */
export const viewerFilm = (tell, paint) => {
  const film = Object.assign(document.createElement('video'), { playsInline: true, preload: 'auto' })
  film.className = 'film'
  film.setAttribute('aria-hidden', 'true')
  const held = document.createElement('canvas'), ink = held.getContext('2d')
  let source = '', fps = 0, ready = false, asked = null, next = null, seekSeq = 0, stepSeq = 0, shown = 0, watching = false

  const rate = () => fps || 30
  const frameAt = seconds => Math.floor(seconds * rate() + 0.01)
  const told = () => Math.round((frameAt(shown) * 1000) / rate())
  const say = playing => {
    tell.frame(source, told(), playing)
    paint()
  }
  /** Goes to the middle of a frame: at its first instant a browser may still show the one before. */
  const go = ms => {
    const half = 0.5 / rate(), at = Math.max(0, Math.min((Math.round((ms * rate()) / 1000) / rate()) + half, (film.duration || Infinity) - half))
    if (film.seeking) { next = ms; return }
    next = null
    // A browser shows nothing while it looks for a frame, so the one of before stays.
    if (film.readyState >= 2) {
      if (held.width !== film.videoWidth || held.height !== film.videoHeight) Object.assign(held, { width: film.videoWidth, height: film.videoHeight })
      ink.drawImage(film, 0, 0)
    }
    film.currentTime = at
  }
  /** The clock of a video runs ahead of what it shows, so the frame says itself when it is, where the browser knows. */
  const watch = () => {
    const see = (_, frame) => {
      watching = false
      if (!source || film.paused || film.ended) return
      const seconds = frame?.mediaTime ?? film.currentTime
      if (!film.seeking && frameAt(seconds) !== frameAt(shown)) {
        shown = seconds
        say(true)
      }
      watch()
    }
    if (watching) return
    watching = true
    if (film.requestVideoFrameCallback) film.requestVideoFrameCallback(see)
    else requestAnimationFrame(see)
  }
  const pause = () => {
    if (film.paused) return
    film.pause()
    if (!film.ended && !film.seeking) go(told())
  }
  const play = () => {
    watch()
    const own = source
    film.play().catch(error => {
      if (own !== source || error.name === 'AbortError') return
      if (error.name !== 'NotAllowedError' || film.muted) return say(false)
      // A phone may want a press of its own for the sound.
      film.muted = true
      play()
    })
  }
  const leave = () => {
    source = ''
    ready = false
    asked = next = null
    shown = 0
    film.pause()
    film.removeAttribute('src')
    film.load()
    film.remove()
    film.muted = false
    held.width = held.height = 0
  }
  const open = async state => {
    source = state.source
    seekSeq = state.seekSeq
    stepSeq = state.stepSeq
    asked = state
    const own = source
    // Outside the page a browser takes it for one in the background, and gives few of its frames, and late.
    document.body.append(film)
    film.src = own
    const [found] = await Promise.all([rateOf(own).catch(() => 0), new Promise(done => film.addEventListener('loadedmetadata', done, { once: true }))])
    if (own !== source) return
    fps = found
    ready = true
    tell.meta(own, film.videoWidth, film.videoHeight, Number.isFinite(film.duration) ? Math.round(film.duration * 1000) : 0, fps)
    follow(asked)
    paint()
  }
  /** Does what the page asks of the video that is open. */
  const follow = state => {
    asked = state
    if (!ready) return
    if (film.playbackRate !== state.speed) film.playbackRate = state.speed
    if (state.seekSeq !== seekSeq || state.stepSeq !== stepSeq) {
      seekSeq = state.seekSeq
      stepSeq = state.stepSeq
      if (!state.playing) film.pause()
      go(state.seekMs)
    }
    // At its end it is paused before the page knows it.
    if (state.playing && film.paused && !film.ended) play()
    else if (!state.playing) pause()
  }

  film.addEventListener('loadeddata', () => { if (ready) paint() })
  film.addEventListener('seeked', () => {
    if (!ready) return
    if (next !== null) return go(next)
    shown = film.currentTime
    say(!film.paused || asked.playing)
    film.requestVideoFrameCallback?.(paint)
  })
  film.addEventListener('ended', () => {
    if (!ready) return
    if (asked.loopA != null && asked.loopB != null) {
      go(asked.loopA)
      return play()
    }
    tell.frame(source, Math.round(film.duration * 1000), false)
    paint()
  })
  film.addEventListener('error', () => {
    if (!source) return
    tell.error(source, 'This browser cannot play the video.')
    paint()
  })

  return {
    /** What there is to paint of it now, or nothing yet. */
    picture: () => (!ready ? null : film.seeking ? (held.width ? held : null) : film.readyState >= 2 ? film : null),
    /** Follows what the page asks of it; `null` when the viewer shows no video. */
    follow(state) {
      if (state?.source !== (source || undefined)) {
        if (source) leave()
        if (state) open(state)
        return
      }
      if (state) follow(state)
    },
  }
}
