// node src/web/check/real.mjs FOLDER VSTACK_EXE HOME_FOLDER [--browser chrome|edge] [--only WORD] [--shots FOLDER] : the built page against `vstack serve`,
// each case with its own copy of the invented home, made in HOME_FOLDER the first time. FOLDER is where `vstack serve` reads the Blood page from.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { pathToFileURL } from "node:url"
import { copyHome, dataHome } from "../../board/fixtures/data-home.mjs"
import { start, stopAll } from "../../board/fixtures/servers.mjs"
import { until } from "./browser.mjs"
import { assert, hit, press, runCases, same, seen } from "./person.mjs"

const [, , , vstack, folder] = process.argv
const dir = resolve(folder), saved = join(dir, "data.json")
const shows = (page, words, ms = 9000) => until(`"${words}" to show`, () => seen(page, words), ms)
const rows = (home, sql) => {
  const db = new DatabaseSync(join(home, "veinstack.db"), { readOnly: true })
  try { return db.prepare(sql).all() } finally { db.close() }
}

const LARGE = "Open pull request with a large UI change"
const task = (home, title) => rows(home, `SELECT id, status FROM tasks WHERE title = '${title}'`)[0]
const write = async (page, text) => {
  await page.call("Input.insertText", { text })
  await page.settle(200)
}
/** Opens a task that waits for a person. */
const review = async (open, id) => {
  const page = await open({ query: `?project=BX&task=${id}` })
  await until("the task", () => page.evaluate(`document.querySelector('button[aria-label^="Approve"]') !== null`), 9000)
  return page
}
/** Presses a control of the task in view. */
const decide = async (page, name) => {
  const [x, y] = await page.evaluate(`(({ left, top, width, height }) => [left + width / 2, top + height / 2])(document.querySelector('button[aria-label^=${JSON.stringify(name)}]').getBoundingClientRect())`)
  await page.click(x, y)
  await page.settle(250)
}

const CASES = {
  "is served with its files and its rules": async (_open, { url }) => {
    const page = await fetch(url)
    same([page.status, page.headers.get("content-type"), page.headers.get("cache-control")], [200, "text/html; charset=utf-8", "no-store"], "the page")
    assert(/script-src 'self' 'wasm-unsafe-eval'/.test(page.headers.get("content-security-policy")), "its policy")
    const html = await page.text()
    assert(html.includes('"kind":"live"'), "its source")
    const wasm = await fetch(`${url}surface.wasm`), etag = wasm.headers.get("etag")
    same([wasm.status, wasm.headers.get("content-type"), wasm.headers.get("content-encoding")], [200, "application/wasm", "gzip"], "the program")
    same((await fetch(`${url}surface.wasm`, { headers: { "If-None-Match": etag } })).status, 304, "the program again")
    const br = await fetch(`${url}surface.wasm`, { headers: { "Accept-Encoding": "gzip, br" } })
    same([br.status, br.headers.get("content-encoding")], [200, "br"], "the program with brotli")
    const stamped = /href="(surface\.wasm\?v=[0-9a-f]+)"/.exec(html)?.[1]
    assert(!!stamped, "the page stamps surface.wasm")
    same((await fetch(url + stamped)).headers.get("cache-control"), "public, max-age=31536000, immutable", "stamped assets are immutable")
    same((await fetch(`${url}sw.js`)).headers.get("cache-control"), "no-cache", "the service worker is never immutable")
    for (const path of ["..%2fveinstack.db", "index.html", "fonts/", "nope.js"]) assert((await fetch(url + path)).status >= 400, path)
  },
  "approves in the task and tells its coordinator again": async (open, { home, logs }, shot) => {
    const page = await review(open, "BX-012")
    await shot(page, "real-detail")
    await decide(page, "Approve")
    await shot(page, "real-approve")
    await page.key("Tab", { vk: 9 })
    await page.key("Enter", { vk: 13, text: "\r" })
    await until("the task to be done", () => task(home, "UI to accept").status === "done", 8000)
    await until("the message that did not arrive", () => page.evaluate(`document.querySelector('button[aria-label^="Notify again"]') !== null`), 12000)
    await shot(page, "real-notice")
    const sends = () => readFileSync(logs.t3, "utf8").split("\n").filter((line) => line.includes("BX-012")).length
    const before = sends()
    await decide(page, "Notify again")
    await until("another try", () => sends() > before, 8000)
  },
  "keeps an approved task open until its work is merged, and then closes it by itself": async (open, { home, env, repo }, shot) => {
    const trunk = `landing-${process.pid}`, git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" })
    git("branch", trunk, "main")
    try {
      execFileSync(resolve(vstack), ["project", "set", "--branch", trunk, "--project", rows(home, "SELECT name FROM projects WHERE prefix = 'BX'")[0].name], { cwd: home, env })
      const page = await review(open, "BX-003")
      await decide(page, "Approve")
      await page.key("Tab", { vk: 9 })
      await page.key("Tab", { vk: 9 })
      await page.key("Enter", { vk: 13, text: "\r" })
      await until("the approval", () => rows(home, "SELECT approved_at FROM tasks WHERE key = 'BX-003'")[0].approved_at !== null, 8000)
      same(task(home, LARGE).status, "review", "it is not done yet")
      await shows(page, "Approved. It is done by itself once its work is merged.")
      await until("the decision to leave", () => page.evaluate(`document.querySelector('button[aria-label^="Approve"]') === null`), 8000)
      await shot(page, "real-approved-task")
      const board = await open({ query: "?project=BX", width: 1800 })
      await hit(board, "Search by ID"); await write(board, "qu")
      await shows(board, "Approved, to merge"); await shows(board, "Merged, to accept", 40000); await shows(board, "Done, not merged", 40000)
      await shot(board, "real-approved-board")
      git("branch", "-f", trunk, "feat/open")
      await until("the task to close by itself", () => task(home, LARGE).status === "done", 45000)
      await until("the board to say it", async () => !(await seen(board, "Approved, to merge")), 12000)
      await shows(board, "Done, not merged")
      await shot(board, "real-merged-board")
    } finally { git("branch", "-D", trunk) }
  },
  "sends a task back with a comment of several lines": async (open, { home }, shot) => {
    const page = await review(open, "BX-003")
    await decide(page, "Reject")
    await write(page, "One more screen")
    await page.key("Enter", { vk: 13, text: "\r" })
    await write(page, "and the empty one")
    await shot(page, "real-reject")
    await press(page, "Send back to working")
    await until("the task to go back", () => task(home, LARGE).status === "working", 8000)
    const { id } = task(home, LARGE)
    assert(rows(home, `SELECT * FROM task_events WHERE task_id = '${id}'`).some((own) => Object.values(own).join().includes("One more screen\nand the empty one")), "its comment is recorded in two lines", rows(home, `SELECT * FROM task_events WHERE task_id = '${id}'`).at(-1))
    await until("the decision to leave", () => page.evaluate(`document.querySelector('button[aria-label^="Approve"]') === null`), 8000)
  },
  "refuses a decision on a task that changed meanwhile": async (open, { home }, shot) => {
    const late = await review(open, "BX-003"), first = await review(open, "BX-003")
    await late.evaluate("Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))")
    await decide(first, "Reject")
    await write(first, "Not this one")
    await press(first, "Send back to working")
    await until("the first decision", () => task(home, LARGE).status === "working", 8000)
    await decide(late, "Reject")
    await write(late, "Nor this")
    await press(late, "Send back to working")
    await shows(late, "Open BX-003", 6000)
    assert(await seen(late, "Nor this"), "what was written is still there")
    await shot(late, "real-changed")
    const notes = JSON.stringify(rows(home, "SELECT * FROM task_events"))
    assert(notes.includes("Not this one") && !notes.includes("Nor this"), "only the first decision is recorded")
  },
  "answers a question and tries its message again": async (open, { home, logs }, shot) => {
    const page = await open({ query: "?project=BX&view=inbox", height: 1600 })
    await shows(page, "Broken thread?")
    await shot(page, "real-inbox")
    const nth = await page.evaluate("wordsOf().filter(node => node.textContent === 'Yes').findIndex((node, i, all) => { const q = boxOf('Broken thread?'); return node.getBoundingClientRect().top > q.top && Math.abs(node.getBoundingClientRect().left - q.left) < 120 })")
    const spots = await page.evaluate("wordsOf().filter(node => node.textContent === 'Yes').map(node => { const r = node.getBoundingClientRect(); return [r.left + 5, r.top + 5] })")
    await page.click(...spots[nth])
    await shows(page, "1 answer ready", 2000)
    await press(page, "Send")
    await shows(page, "1 answer saved, not delivered", 12000)
    const sends = () => readFileSync(logs.t3, "utf8").trim().split("\n").filter((line) => line.includes("coord-broken")).length
    const before = sends()
    await press(page, "Notify again")
    await until("another try", () => sends() > before, 8000)
    await press(page, "History")
    await shows(page, "Old question", 4000)
    await shot(page, "real-history")
  },
  "reads the history of a repository, a commit and what a task changes": async (open, { root }, shot) => {
    const page = await open({ query: "?project=BX&view=git" })
    await shows(page, "Merge feat/merged")
    await shows(page, "src/merged.ts", 6000)
    await shot(page, "real-git")
    const board = await (await fetch(`${root}api/board`)).json(), found = []
    for (const { id } of board.tasks.filter((own) => own.id.startsWith("BX-"))) {
      const answer = await fetch(`${root}api/tasks/${id}/branch`)
      if (answer.ok && (await answer.json())?.commits?.length) found.push(id)
    }
    assert(found.length > 0, "no task has a branch")
    const detail = await open({ query: `?project=BX&task=${found[0]}`, height: 1400 })
    await until("the count of its changes", () => detail.evaluate(`/^Changes [1-9]/.test(document.querySelector('button[aria-label^="Changes"]')?.ariaLabel ?? "")`), 9000)
    await shot(detail, "real-review")
    await decide(detail, "Changes")
    await shows(detail, "0 of ", 6000)
    await until("the lines of a file", () => detail.evaluate("wordsOf().some(node => node.textContent.startsWith('@@'))"), 6000)
    await shot(detail, "real-changes")
    await decide(detail, "Details")
    await decide(detail, "Branch history")
    await until("the branch in Git", () => detail.evaluate("location.search.includes('view=git') && location.search.includes('branch=')"), 6000)
    await detail.evaluate("history.back()")
    await until("the task again", () => detail.evaluate(`location.search.includes('task=${found[0]}') && document.querySelector('button[aria-label^="Back to"]') !== null`), 3000)
  },
  "saves the board as one file that opens from the disk": async (open, { home, env }, shot) => {
    const file = join(home, "saved.html")
    execFileSync(resolve(vstack), ["board", "--project", rows(home, "SELECT name FROM projects WHERE prefix = 'BX'")[0].name, "--out", file], { cwd: home, env })
    const page = await open({ at: pathToFileURL(file).href, query: "" })
    await shows(page, "Branch that is gone")
    assert(await page.evaluate("performance.getEntriesByType('resource').every(({ name }) => name.startsWith('data:'))"), "it asks nobody for anything", await page.evaluate("performance.getEntriesByType('resource').map(({ name }) => name.slice(0, 60))"))
    await shot(page, "real-saved")
  },
  "refreshes telemetry": async (open, _server, shot) => {
    const page = await open({ query: "?project=BX&view=telemetry" })
    await shows(page, "Refresh")
    await press(page, "Refresh")
    await until("the sync", async () => page.evaluate("fetch('/api/board').then(answer => answer.json()).then(board => board.sync?.lastRunAt !== null && !board.sync?.running)"), 12000)
    assert(!(await seen(page, "The telemetry sync failed")), "it failed")
    await shot(page, "real-telemetry")
  },
}

if (!existsSync(saved)) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(saved, JSON.stringify(await dataHome(dir)))
}
const data = JSON.parse(readFileSync(saved, "utf8"))
const freePort = () => new Promise((done) => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address()
    probe.close(() => done(port))
  })
})
let made = 0
process.on("exit", () => { stopAll() })
await runCases(CASES, async () => {
  const own = copyHome(data, `web-${process.pid}-${++made}`), port = await freePort()
  if (port === 4674 || port === 4646) throw Error(`${port} is the port of a person's own board`)
  const env = { ...own.env, USERPROFILE: join(dir, "nobody"), HOME: join(dir, "nobody") }
  const root = `http://127.0.0.1:${await start(resolve(vstack), ["serve", "--port", String(port)], { cwd: own.home, env })}/`
  return { url: root, extra: [{ ...own, env, url: root, root, repo: data.box.root }] }
})
