const NAMES = ['project', 'view', 'task', 'repo', 'branch', 'commit', 'worktree', 'changes', 'tab', 'check', 'file', 'folder']
/** What the page closes on the way back, and how many addresses it remembers to find where that was opened. */
const CLOSES = ['task', 'check', 'file'], KEPT = 20

const read = () => {
  const params = new URLSearchParams(location.search)
  return Object.fromEntries(NAMES.map(name => [name, params.get(name) ?? '']))
}

/** Keeps the address and the page's place the same; `go` takes the page to a place. */
export const address = go => {
  /** The page went where the address said, so what it answers corrects the address and is no step of the person. */
  let arriving = false, last = ''
  return {
    visit() {
      arriving = true
      last = ''
      go(JSON.stringify(read()))
    },
    follow(named) {
      if (named === last) return
      last = named
      const from = read(), to = JSON.parse(named), url = new URL(location.href), step = !arriving
      arriving = false
      if (NAMES.every(name => from[name] === to[name])) return
      for (const name of NAMES) to[name] ? url.searchParams.set(name, to[name]) : url.searchParams.delete(name)
      const trail = history.state?.trail ?? []
      // Closing something goes back to where it was opened, rather than leaving its address behind.
      const closes = CLOSES.some(name => from[name] && !to[name]) && NAMES.every(name => name === 'tab' || CLOSES.includes(name) || from[name] === to[name])
      const opened = closes ? trail.lastIndexOf(url.href) : -1
      if (step && opened >= 0) history.go(opened - trail.length)
      else if (step) history.pushState({ trail: [...trail, location.href].slice(-KEPT) }, '', url)
      else history.replaceState(history.state, '', url)
    },
  }
}
