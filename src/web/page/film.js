/** Plays a video of the board over its page, where a phone needs no other window to come back from. */
export const play = href => {
  if (!href.startsWith('/artifacts/')) return
  const box = document.createElement('dialog'), film = document.createElement('video'), leave = document.createElement('button')
  box.className = 'film'
  box.setAttribute('aria-label', 'Video')
  Object.assign(film, { src: href, controls: true, autoplay: true, playsInline: true })
  leave.textContent = 'Close'
  leave.addEventListener('click', () => box.close())
  box.addEventListener('click', e => { if (e.target === box) box.close() })
  film.addEventListener('error', () => film.replaceWith(Object.assign(document.createElement('p'), { textContent: 'This browser cannot play the video.' })))
  box.addEventListener('close', () => {
    film.pause()
    box.remove()
  })
  box.append(film, leave)
  document.body.append(box)
  box.showModal()
}

/** Whether a video is over the page, which then has no use for the keyboard. */
export const isPlaying = () => !!document.querySelector('dialog.film')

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
