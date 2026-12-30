import { ANTIGRAVITY, LOGOS, T3 } from './logo.js'

/** What the page knows by number: `LOGO`, `ANTIGRAVITY` and `T3` of `vstack.page.drawing`. */
const KNOWN = new Map([[0x20000000, LOGOS], [0x20000001, ANTIGRAVITY], [0x20000002, T3]])
/** `VIDEO_FRAME` of the same file. */
const FILM = 0x20000003

/** One of them at each size it has. A browser that cannot read it shows the page without it. */
const readSizes = async files => (await Promise.all(files.map(async ([side, file]) => {
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(file), own => own.charCodeAt(0))], { type: 'image/png' })).catch(() => null)
  return { side, bitmap }
}))).filter(({ bitmap }) => bitmap)

/** The decoded files of the pictures the page draws, each kept while the task it was drawn in is in view. */
export const pictureShelf = async () => {
  const known = new Map(await Promise.all([...KNOWN].map(async ([id, files]) => [id, await readSizes(files)])))
  const kept = new Map()
  let drawn = new Set(), task = '', film = () => null
  return {
    has: id => kept.has(id),
    /** Where the frame of the viewer's video comes from. */
    setFilm(from) { film = from },
    /** Keeps the place of a picture that is on its way, and says where to put it. */
    wait(id) {
      const own = { task: null, bitmap: null }
      kept.set(id, own)
      return bitmap => {
        if (kept.get(id) !== own) return bitmap.close()
        own.bitmap = bitmap
      }
    },
    /** The picture of a frame that is being painted, `wide` pixels wide on the screen. */
    get(id, wide) {
      if (id === FILM) return film()
      const sizes = known.get(id)
      if (sizes) return (sizes.find(({ side }) => side >= wide) ?? sizes.at(-1))?.bitmap
      drawn.add(id)
      return kept.get(id)?.bitmap
    },
    /** The task in view now. */
    look(now) { task = now },
    /** After a frame: lets go of what it does not show and the task in view does not need. A new one belongs to that task even when it is out of view. */
    release() {
      for (const [id, own] of kept) {
        if (drawn.has(id) || own.task === null) own.task = task
        else if (own.task !== task) {
          own.bitmap?.close()
          kept.delete(id)
        }
      }
      drawn = new Set()
    },
  }
}
