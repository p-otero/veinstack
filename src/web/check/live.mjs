// node src/web/check/live.mjs FOLDER [--browser chrome|edge] [--only WORD] [--shots FOLDER] : the built page against an invented server.
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { crc32, deflateSync } from "node:zlib"
import { boardServer } from "./board-server.mjs"
import { sleep, until } from "./browser.mjs"
import { inventProject } from "./invented-project.mjs"
import { assert, box, control, hit, press, runCases, same, seen } from "./person.mjs"

const folder = process.argv[2]
const reads = (server) => server.count("GET", "/api/board")
const posts = (server) => server.heard.filter((own) => own.method === "POST")
const shows = (page, words, ms = 9000) => until(`"${words}" to show`, () => seen(page, words), ms)
const hide = (page, hidden) => page.evaluate(`Object.defineProperty(document, 'hidden', { value: ${hidden}, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))`)
const say = async (page, text) => {
  await page.call("Input.insertText", { text })
  await page.settle(200)
}

const tab = async (page, back = false) => {
  await page.key("Tab", { vk: 9, modifiers: back ? 8 : 0 })
  await page.settle(120)
}
const holder = (page) => page.evaluate("document.activeElement.getAttribute('aria-label') ?? document.activeElement.tagName")
/** Presses Tab until the control called `name` has the keyboard, and returns the ones before it. */
const tabTo = async (page, name, back = false) => {
  const passed = []
  for (let i = 0; i < 40; i++) {
    await tab(page, back)
    const at = await holder(page)
    if (at.startsWith(name)) return passed
    passed.push(at)
  }
  throw Error(`Tab does not reach "${name}": ${passed.join(", ")}`)
}
/** A picture of three upright bands: red, green and blue. */
const bands = (width, height) => {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2], 8)
  const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: width }, (_, x) => Buffer.from([0, 1, 2].map((band) => (band === Math.floor((3 * x) / width) ? 255 : 0))))])
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.concat(Array(height).fill(row)))), chunk("IEND", Buffer.alloc(0))])
}

/** 50 frames of 390 x 844 at 25 a second, each a grey lighter than the one before, from 16 in steps of 4. */
const GREYS = new URL("../../video/fixtures/greys.mp4", import.meta.url)
/** The frame that the viewer paints, by its grey, and the one it says. */
const frames = async (page) => {
  const { x, y } = await page.evaluate("({ x: innerWidth / 2, y: innerHeight / 2 - 60 })"), png = (await page.shot()).toString("base64")
  const [grey, said] = await page.evaluate(`(async () => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,${png}')).blob()), ink = new OffscreenCanvas(1, 1).getContext('2d')
    ink.drawImage(image, -${x} * image.width / innerWidth, -${y} * image.width / innerWidth)
    return [ink.getImageData(0, 0, 1, 1).data[0], wordsOf().map(own => /\\d\\d:\\d\\d\\.\\d\\d.* f(\\d+|—)$/.exec(own.textContent)?.[1]).find(Boolean)]
  })()`)
  return { painted: Math.round((grey * 219) / 255 / 4), said: Number(said) }
}
const onFrame = (page, wanted) => until(`frame ${wanted}`, async () => {
  const { painted, said } = await frames(page)
  return painted === wanted && said === wanted
}, 4000).catch(async (error) => { throw Error(`${error.message}, it is ${JSON.stringify(await frames(page))}`) })
/** Every point of the tasks passes, so a card approves them without asking. */
const allPassing = (server, ids = ["TDW-005"]) => {
  for (const item of ids.flatMap((id) => server.task(id).acceptance)) {
    item.result = "pass"
    delete item.staleSince
  }
}
const filmed = (server) => {
  const own = server.task("TDW-005")
  own.attachments = [{ id: "V1", attempt: "TDW-005-A2", name: "greys.mp4", kind: "video", src: "/artifacts/V1", href: "/artifacts/V1", alt: "The greys of the tide" }]
  server.films["/artifacts/V1"] = readFileSync(GREYS)
}

/** Three tasks that wait for the person, in two projects with their coordinators. */
const threeInReview = (server) => {
  for (const id of ["TDW-008", "ORC-001"]) Object.assign(server.task(id), { status: "review", awaitingApproval: true })
  for (const own of server.board.projects) own.coordinator = { thread: `thread-${own.prefix}`, title: `${own.name} chat` }
  allPassing(server, ["TDW-005", "TDW-008", "ORC-001"])
}
const keptDecisions = (page) => page.evaluate("JSON.parse(localStorage.getItem('vstack-board.decisions') ?? '{\"list\":[]}').list.map(own => own.task)")

/** The task's page: what has its name on it, by view. */
const VIEWS = { review: /^(Review of|Criteria of|What proves it|What there is to see)/, changes: /^(Changes|Diffs)/, details: /^Details of/ }
const reaches = (page, wanted, ms = 2000) => until(`the address ${wanted}`, () => page.evaluate(`location.search === ${JSON.stringify(wanted)}`), ms).catch(async (error) => { throw Error(`${error.message}, it is ${await page.evaluate("location.search")}`) })
const fitsFingers = async (page) => same(await page.evaluate("[...document.querySelectorAll('button[aria-label]')].map(own => [own.ariaLabel, own.getBoundingClientRect()]).filter(([, box]) => box.width > 0 && box.height < 44).map(([name, box]) => [name, box.height])"), [], "what is small for a finger")
const tap = async (page, name) => {
  await until(`"${name}" to be there`, () => control(page, name), 3000)
  const { x, y } = await control(page, name)
  await page.touch("touchStart", [[x, y]])
  await page.settle(60)
  await page.touch("touchEnd", [])
  await page.settle(250)
}
/** Waits for the page of the task `id`, or for no task with an empty one. */
const inTask = (page, id) => until(id ? `the page of ${id}` : "no task", async () => ((await control(page, "Back to")) !== null) === (id !== "") && (!id || (await control(page, `${id} `)) !== null), 2500)
const PHONE = { width: 390, height: 844, scale: 2, touch: true }

/** A task with a video and a picture, on a phone. */
const onThePhone = async (open, server, before) => {
  filmed(server)
  server.files["/artifacts/P1"] = bands(1500, 900)
  server.task("TDW-005").attachments.push({ id: "P1", attempt: "TDW-005-A2", name: "bands.png", kind: "image", src: "/artifacts/P1", href: "/artifacts/P1", alt: "The bands of the tide" })
  const page = await fromPhone(open, server, ANDROID, { query: "?project=TDW&task=TDW-005", before })
  await until("the video", () => control(page, "Play The greys"), 9000)
  return page
}
const openFilm = async (page) => {
  await page.evaluate("document.querySelector('[aria-label^=\"Play The greys\"]').click()")
  await until("the viewer", () => control(page, "Close (Esc)"), 3000)
}
const pageScale = (page) => page.evaluate("visualViewport.scale")
const enlarge = async (page) => {
  await page.call("Input.synthesizePinchGesture", { x: 200, y: 400, scaleFactor: 2.5, relativeSpeed: 800 })
  await until("a larger page", async () => (await pageScale(page)) > 2, 2000)
  await page.settle(200)
}
/** Two fingers, one over the other, whose middle goes from `from` to `to` while they go from `near` to `far` pixels apart. */
const pinch = async (page, from, to, near, far, steps = 12) => {
  const at = (i) => {
    const [x, y, half] = [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps, (near + ((far - near) * i) / steps) / 2]
    return [[x, y - half], [x, y + half]]
  }
  await page.touch("touchStart", at(0).slice(0, 1))
  await page.touch("touchStart", at(0))
  for (let i = 1; i <= steps; i++) { await page.touch("touchMove", at(i)); await sleep(16) }
  await page.touch("touchEnd", at(steps).slice(0, 1))
  await page.touch("touchEnd", [])
}
/** Red, green and blue of the page at a point, each 1 or 0. */
const colour = async (page, x, y) => {
  const png = (await page.shot()).toString("base64")
  return page.evaluate(`(async () => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,${png}')).blob()), ink = new OffscreenCanvas(1, 1).getContext('2d')
    ink.drawImage(image, ${-x} * image.width / innerWidth, ${-y} * image.width / innerWidth)
    return [...ink.getImageData(0, 0, 1, 1).data].slice(0, 3).map(own => own > 200 ? 1 : 0).join('')
  })()`)
}
/** Makes what the viewer shows larger, moves it and brings it back whole ten times with two fingers, and then with the buttons. */
const tenTimes = async (page, what, shot) => {
  const said = () => page.evaluate("Number(wordsOf().map(own => /^(\\d+)%$/.exec(own.textContent)?.[1]).find(Boolean))")
  const reach = (wanted, how) => until(how, async () => wanted(await said()), 2000).catch(async (error) => { throw Error(`${error.message}, it is ${await said()}%`) })
  await reach((own) => own > 0, "its size")
  await page.settle(200)
  await page.evaluate("window.slow = 0; { let last = performance.now(); const beat = now => { slow = Math.max(slow, now - last); last = now; requestAnimationFrame(beat) }; requestAnimationFrame(beat) }")
  const whole = await said()
  await shot(page, `fingers-${what}-whole`)
  for (let i = 0; i < 10; i++) {
    await pinch(page, [150, 420], [150, 420], 80, 320)
    await reach((own) => own > whole * 3, `${what} ${i} nearer`)
    const near = await said()
    if (i === 0) await shot(page, `fingers-${what}-near`)
    await pinch(page, [150, 420], [230, 460], 200, 200)
    same(await said(), near, "two fingers that go together only move it")
    await pinch(page, [200, 420], [200, 420], 340, 60)
    await reach((own) => own === whole, `${what} ${i} whole again`)
    assert((await pageScale(page)) < 1.01, "the page keeps its size")
  }
  const slow = await page.evaluate("slow")
  console.log(`     longest frame of ${what}: ${Math.round(slow)} ms`)
  assert(slow < 1000, "the page never stops", slow)
  await pinch(page, [150, 420], [150, 420], 80, 320)
  await reach((own) => own > whole * 3, "nearer")
  await tap(page, "Fit to view")
  await reach((own) => own === whole, "whole with its button")
  await tap(page, "Zoom in")
  await reach((own) => own > whole, "nearer with its button")
  for (let i = 0; i < 2; i++) await tap(page, "Zoom out")
  await reach((own) => own === whole, "whole with the button that goes away")
}

const longQuestion = (n, hour) => ({
  id: `long-${n}`, key: `TDW-Q${n}`, project: "TDW", thread: "thread-tdw-coordinator", title: `Question ${n}: which way should the tide table go?`,
  context: Array.from({ length: 1 + (n % 4) }, (_, i) => `Reason ${i + 1} of question ${n}, with words enough for two or three lines of a phone.`).join("\n\n"),
  options: n % 3 ? [{ id: "up", label: "From the first to the last" }, { id: "down", label: "From the last to the first" }] : [],
  blocks: [], state: "waiting", askedAt: new Date(Date.UTC(2026, 11, 20, hour, n)).toISOString(),
})
const longInbox = ({ board: { inbox } }) => Object.assign(inbox, { questions: Array.from({ length: 30 }, (_, i) => longQuestion(i + 1, 12)), messages: [], waiting: { TDW: 30 } })
/** Keeps in `backs` each time that the questions in view go down from one frame to the next, as when a page goes back. */
const followTop = () => {
  window.backs = []
  let last = new Map()
  window.follow = () => {
    const now = new Map(wordsOf().filter((node) => /^Question \d+:/.test(node.textContent)).map((node) => [node.textContent, node.getBoundingClientRect().top]).filter(([, top]) => top > 0 && top < innerHeight))
    for (const [name, top] of now) {
      if (!(top - last.get(name) > 3)) continue
      backs.push(`${name.split(":")[0]} from ${Math.round(last.get(name))} to ${Math.round(top)}, the page at ${Math.round(mainArea().scrollTop)} of ${mainArea().scrollHeight}`)
      break
    }
    last = now
    requestAnimationFrame(window.follow)
  }
}
/** Opens the page as a phone does, by the name of another machine. */
const fromPhone = (open, server, agent, more = {}) => open({ ...PHONE, ...more, at: `http://board-pc.localhost:${server.port}/`, before: `Object.defineProperty(navigator, 'userAgent', { value: '${agent}' });${more.before ?? ""}` })
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) Safari/604.1", ANDROID = "Mozilla/5.0 (Linux; Android 16) Chrome/140.0 Mobile Safari/537.36"
/** The colour that iOS gives its status bar, or null when it finds none and blurs the top of the page instead: that of the
 * fixed box, wide and more than 10px tall, that is 4px under the top, whatever it paints and whether it can be pressed. */
const statusColour = (page) => page.evaluate(`(() => {
  const all = document.head.appendChild(document.createElement('style'))
  all.textContent = '* { pointer-events: auto !important }'
  let own = document.elementFromPoint(innerWidth / 2, 4)
  while (own && getComputedStyle(own).position !== 'fixed') own = own.parentElement
  all.remove()
  if (!own) return null
  const { width, height } = own.getBoundingClientRect(), { backgroundColor, opacity, visibility } = getComputedStyle(own)
  const taken = width >= innerWidth * 0.9 && height > 10 && height < innerHeight * 0.9 && opacity === '1' && visibility === 'visible'
  return taken && /^rgb\\(/.test(backgroundColor) ? backgroundColor : null
})()`)
/** What a camera reads in a picture of the page, or null without an ffmpeg that has quirc. */
const readCode = (picture) => {
  const { status, stderr } = spawnSync("ffmpeg", ["-hide_banner", "-i", "-", "-vf", "quirc", "-f", "null", "-"], { input: picture, encoding: "utf8" })
  if (status !== 0) return null
  return /with payload: (\S+)/.exec(stderr)?.[1] ?? ""
}

/** Gives a task a branch with three changed files, in two folders. */
const branched = (server, id) => {
  const [head, base] = ["a", "b"].map((own) => own.repeat(40))
  const file = (path) => ({ path, status: "modified", from: null, additions: 1, deletions: 1, mark: path })
  const paths = ["docs/quay.md", "src/map/berths.ts", "src/map/legend.ts"]
  const patch = paths.map((path) => `diff --git a/${path} b/${path}\nindex 1111111..2222222 100644\n--- a/${path}\n+++ b/${path}\n@@ -1,2 +1,2 @@\n first of ${path}\n-old of ${path}\n+new of ${path}\n`).join("")
  const commit = { sha: head, parents: [base], author: "Ada Pilot", email: "ada@example.com", date: "2026-07-30T09:12:00Z", subject: "Number the berths", body: "", refs: [], filesChanged: 3, insertions: 3, deletions: 3, pushed: true }
  const none = { files: [], patch: "", truncated: false }
  server.rules[`/api/tasks/${id}/branch`] = () => [200, { task: id, attempt: `${id}-A1`, repo: "web", repoPath: "C:/work/web", name: "feat/berths", head, base: "main", upstream: "origin/feat/berths", ahead: 1, behind: 0, unpushed: 0, worktree: null, uncommitted: 0, commits: [commit], commitsTruncated: false, pullRequest: null }]
  server.rules["/api/git/compare"] = () => [200, { base: "main", head, mergeBase: base, ahead: 1, behind: 0, commits: [], commitsTruncated: false, files: paths.map(file), patch, truncated: false }]
  server.rules["/api/git/worktree"] = () => [200, { repo: "web", path: "C:/work/web", branch: "feat/berths", head, staged: none, unstaged: none, untracked: none, untrackedTruncated: false }]
}

const CASES = {
  "reads the board every second, and not while hidden": async (open, server, shot) => {
    const page = await open()
    await shows(page, "Harbour map")
    const [first] = server.heard
    same([first.path, first.headers.accept, first.headers["x-vstack-board-token"]], ["/api/board?changes=1&project=TDW", "application/json", undefined], "the read")
    server.task("TDW-005").title = "Quay map"
    await shows(page, "Quay map")
    const [a, b] = server.heard.filter((own) => own.path.startsWith("/api/board")).map((own) => own.at)
    assert(b - a > 900 && b - a < 2000, "the time between two reads", b - a)
    await hide(page, true)
    await sleep(500)
    const before = reads(server)
    await sleep(3000)
    same(reads(server), before, "reads while hidden")
    await hide(page, false)
    await until("a read as soon as it is seen", () => reads(server) > before, 1000)
  },
  "approves once, says what was seen and reads the board at once": async (open, server) => {
    allPassing(server)
    const page = await open()
    await shows(page, "Approve")
    const task = server.task("TDW-005"), was = task.updatedAt, before = reads(server)
    server.rules["/api/tasks/TDW-005/accept"] = async () => { await sleep(400) }
    const { x, y } = await box(page, "Approve")
    for (let i = 0; i < 2; i++) {
      await page.click(x, y)
      await page.settle(150)
    }
    await until("the task to leave review", async () => task.status === "done" && !(await seen(page, "Approve")), 3000)
    const [sent, ...more] = posts(server)
    same([sent.path, more.length], ["/api/tasks/TDW-005/accept", 0], "the decision")
    same([sent.headers["content-type"], sent.headers.origin], ["application/json", server.url.slice(0, -1)], "its headers")
    assert(sent.headers["x-vstack-board-token"]?.length > 40, "its token")
    assert(task.status === "done" && task.updatedAt !== was, "the server took it", task.status)
    await until("the board to be read", async () => reads(server) > before, 1000)
  },
  "a rejection keeps its words when the task changed": async (open, server, shot) => {
    const page = await open()
    await shows(page, "Reject")
    await press(page, "Reject")
    await say(page, "The pier is missing")
    server.touch(server.task("TDW-005"))
    await sleep(5500)
    await press(page, "Send back to working")
    await until("an answer", () => posts(server).length === 1)
    await page.settle(400)
    same(server.task("TDW-005").status, "review", "the task")
    assert(await seen(page, "The pier is missing"), "what was written is shown with the news")
    await shot(page, "task-changed")
    await press(page, "Close")
    await press(page, "Reject")
    assert(await seen(page, "The pier is missing"), "the comment is still there")
    await shot(page, "kept-comment")
    await page.key("Enter", { vk: 13 })
    await say(page, "and the lights")
    await press(page, "Send back to working")
    await until("the task to go back", () => server.task("TDW-005").status === "working", 3000)
    await until("the card to go", async () => !(await seen(page, "Approve")), 3000)
    same(JSON.parse(posts(server).at(-1).body).comment, "The pier is missing\nand the lights", "its comment")
  },
  "decides several tasks and sends them at once, also after a reload": async (open, server, shot) => {
    threeInReview(server)
    const page = await open({ height: 1200, query: "" })
    await hit(page, "Approve TDW-005 later")
    await shows(page, "1 decision ready", 1000)
    await hit(page, "Approve ORC-001 later")
    await hit(page, "Reject TDW-008")
    await say(page, "The total is one cent off")
    await press(page, "Send later")
    await shows(page, "3 decisions ready", 1000)
    await shows(page, "2 for Tidewater chat · 1 for Orchard API chat", 1000)
    same([posts(server).length, await keptDecisions(page)], [0, ["TDW-005", "ORC-001", "TDW-008"]], "nothing is sent yet, and it is kept")
    await shot(page, "decisions-ready")
    await page.evaluate("location.reload()")
    await shows(page, "3 decisions ready")
    await press(page, "View")
    await shows(page, "The total is one cent off", 1000)
    await shot(page, "decisions-list")
    await hit(page, "Take ORC-001 out")
    await shows(page, "2 decisions ready", 1000)
    await press(page, "Close")
    server.touch(server.task("TDW-005"))
    await shows(page, "1 for Tidewater chat · 1 changed", 7000)
    await hit(page, "Approve TDW-005 later")
    await press(page, "Send all")
    await until("both to leave review", () => server.task("TDW-005").status === "done" && server.task("TDW-008").status === "working", 3000)
    const [sent, ...more] = posts(server)
    same([sent.path, more.length], ["/api/decisions", 0], "one send")
    same(JSON.parse(sent.body).decisions.map(({ task, action, comment }) => [task, action, comment ?? null]), [["TDW-008", "reject", "The total is one cent off"], ["TDW-005", "accept", null]], "its decisions")
    same(server.task("ORC-001").status, "review", "the one that was taken out")
    await until("the bar to go", async () => !(await seen(page, "2 decisions")) && !(await seen(page, "1 decision")), 3000)
    same(await keptDecisions(page), [], "what is kept")
  },
  "an approval over a point that is not passing is asked first and goes with the others": async (open, server, shot) => {
    threeInReview(server)
    Object.assign(server.task("TDW-005").acceptance[0], { result: "fail" })
    const page = await open({ height: 1200, query: "" })
    await hit(page, "Approve TDW-008 later")
    await shows(page, "1 decision ready", 1000)
    await hit(page, "Approve TDW-005 later")
    await shows(page, "Approve anyway", 1000)
    await shot(page, "decisions-anyway")
    same(await keptDecisions(page), ["TDW-008"], "it is not ready before the person sees what is not passing")
    await press(page, "Send later")
    await shows(page, "2 decisions ready", 1000)
    await shot(page, "decisions-anyway-ready")
    await press(page, "Send all")
    await until("both approved", () => ["TDW-005", "TDW-008"].every((id) => server.task(id).status === "done"), 3000)
    const [sent, ...more] = posts(server)
    same([sent.path, more.length, JSON.parse(sent.body).decisions.map(({ task, action }) => [task, action])], ["/api/decisions", 0, [["TDW-008", "accept"], ["TDW-005", "accept"]]], "one send with both")
  },
  "with a finger, a send that finds no server keeps its decisions and what is refused says why": async (open, server, shot) => {
    threeInReview(server)
    const page = await open({ ...PHONE, query: "" })
    await tap(page, "Review")
    await tap(page, "Approve TDW-005 later")
    await tap(page, "Approve TDW-008 later")
    await shows(page, "2 decisions ready", 1000)
    await fitsFingers(page)
    await shot(page, "decisions-phone")
    await server.stop()
    await tap(page, "Send all")
    await until("the reason", async () => (await seen(page, "The board's server does not answer")) || (await seen(page, "Nobody")), 4000).catch(async (error) => { await shot(page, "decisions-without-server"); throw error })
    same(await keptDecisions(page), ["TDW-005", "TDW-008"], "what is kept")
    await shot(page, "decisions-without-server")
    await server.start()
    server.rules["/api/decisions"] = () => {
      delete server.rules["/api/decisions"]
      server.touch(server.task("TDW-008"))
    }
    await until("the server to be back", async () => { await sleep(300); return !(await seen(page, "Reconnect")) }, 6000)
    await tap(page, "Send all")
    await until("the one that holds to go", () => server.task("TDW-005").status === "done", 4000)
    same([server.task("TDW-008").status, await keptDecisions(page)], ["review", ["TDW-008"]], "the one that changed stays")
    await shot(page, "decisions-refused")
  },
  "a decision that finds no server says so and can go again": async (open, server, shot) => {
    const page = await open()
    await shows(page, "Reject")
    await press(page, "Reject")
    await say(page, "Not yet")
    await server.stop()
    await press(page, "Send back to working")
    await shows(page, "The board's server does not answer.", 4000)
    await shot(page, "decision-without-server")
    await server.start()
    await press(page, "Send back to working")
    await until("the task to go back", () => server.task("TDW-005").status === "working", 3000)
    await until("the dialog to close", async () => !(await seen(page, "Send back to working")), 2000)
  },
  "a review with the keyboard, in a window too low for it": async (open, server, shot) => {
    const page = await open({ height: 420 })
    await shows(page, "Harbour map")
    await press(page, "TDW-005")
    await until("the keyboard in the task", async () => VIEWS.review.test(await holder(page)), 1000)
    const passed = await tabTo(page, "What there is to see")
    assert(passed.some((name) => name.startsWith("Approve")) && passed.some((name) => name.startsWith("Reject")), "it goes by both decisions", passed)
    await shot(page, "low-window")
    const back = await tabTo(page, "Reject TDW-005", true)
    same(back.filter((name) => name === "BODY"), [], "and back")
    await page.key("Enter", { vk: 13, text: "\r" })
    await until("the comment's field", async () => (await holder(page)) === "Comment", 1000)
    await say(page, "one")
    await page.key("Enter", { vk: 13, text: "\r" })
    await say(page, "two")
    await page.key("Enter", { vk: 13, modifiers: 2 })
    await tabTo(page, "Send back")
    await page.key("Enter", { vk: 13, text: "\r" })
    await until("the task to go back", () => server.task("TDW-005").status === "working", 3000)
    same(JSON.parse(posts(server)[0].body).comment, "one\ntwo", "its comment")
  },
  "a tap opens the comment with the keyboard in it": async (open) => {
    const page = await open({ width: 390, height: 844, scale: 2, touch: true })
    await shows(page, "Reject")
    let at
    await until("the button to be in view", async () => {
      await page.evaluate(`(() => {
        const own = boxOf('Reject'), node = wordsOf().find(node => node.textContent === 'Reject')
        for (let area = node?.closest('.area'); area; area = area.parentElement.closest('.area')) {
          if (area.scrollWidth > area.clientWidth) area.scrollLeft += own.x - 195
          if (area.scrollHeight > area.clientHeight) area.scrollTop += own.y - 422
        }
      })()`)
      await page.settle(400)
      at = await page.evaluate("boxOf('Reject')")
      return at && at.left > 0 && at.right < 390
    }, 6000)
    await page.touch("touchStart", [[at.x, at.y]])
    await page.settle(60)
    await page.touch("touchEnd", [])
    await until("the comment's field", async () => (await holder(page)) === "Comment", 1500)
  },
  "the pictures of a task keep their proportions": async (open, server, shot) => {
    const task = server.task("TDW-005")
    task.attachments = [{ id: "wide", attempt: task.attempts.at(-1).id, name: "wide.png", kind: "image", src: "/api/attachments/wide", alt: "Three bands" }]
    server.files["/api/attachments/wide"] = bands(900, 100)
    const page = await open({ query: "?project=TDW&task=TDW-005" })
    const colours = (across) => page.evaluate(`(() => {
      const at = document.querySelector('[aria-label*="Three bands"], [aria-label*="wide.png"]')?.getBoundingClientRect()
      if (!at) return ['no picture']
      const inks = [...document.querySelectorAll('canvas')].map(node => node.getContext('2d')).filter(ink => ink)
      const pixel = part => inks.map(ink => ink.getImageData((at.left + at.width * part) * devicePixelRatio, (at.top + at.height / 2) * devicePixelRatio, 1, 1).data)
      return ${JSON.stringify(across)}.map(part => ['red', 'green', 'blue'].find((_, i) => pixel(part).some(data => data[i] > 200 && data[(i + 1) % 3] < 50 && data[(i + 2) % 3] < 50)) ?? 'none')
    })()`)
    await until("the picture", async () => (await colours([0.5]))?.[0] === "green", 4000)
    await shot(page, "picture-of-a-task")
    same(await colours([0.05, 0.95]), ["red", "blue"], "the review shows it whole")
    await press(page, "Details")
    await until("its thumbnail", async () => (await colours([0.05]))?.[0] === "green", 2000)
    await shot(page, "thumbnail")
    same(await colours([0.05, 0.5, 0.95]), ["green", "green", "green"], "the thumbnail shows its middle and does not squeeze it")
  },
  "a finger draws the mark of a note over a picture": async (open, server, shot) => {
    const task = server.task("TDW-005")
    task.attachments = [{ id: "wide", attempt: task.attempts.at(-1).id, name: "wide.png", kind: "image", src: "/api/attachments/wide", alt: "Three bands" }]
    server.files["/api/attachments/wide"] = bands(900, 600)
    const page = await open({ ...PHONE, query: "?project=TDW&task=TDW-005" })
    await tap(page, "Annotate")
    await tap(page, "Open Three bands")
    await tap(page, "Rectangle")
    // Two fingers draw nothing.
    await pinch(page, [150, 400], [150, 400], 80, 240)
    await pinch(page, [150, 400], [150, 400], 300, 40)
    await page.settle(300)
    assert(!(await control(page, "Save note")), "two fingers leave no note")
    await page.touch("touchStart", [[120, 380]])
    for (let i = 1; i <= 8; i++) { await page.touch("touchMove", [[120 + i * 12, 380 + i * 8]]); await sleep(16) }
    await page.touch("touchEnd", [])
    await until("the note to be written", () => control(page, "Save note"), 1500)
    await shot(page, "note-by-finger")
  },
  "the caret of a note goes where the keys and the pointer take it": async (open, server, shot) => {
    const page = await open({ query: "?project=TDW&task=TDW-005" })
    await inTask(page, "TDW-005")
    await hit(page, "Annotate")
    await press(page, "The map works with the keyboard")
    await until("the note to be written", () => control(page, "Save note"), 1500)
    // The field of an area is as narrow as its caret, and stands where the caret is drawn.
    const caret = () => page.evaluate("(({ left, top }) => [left, top])(document.activeElement.getBoundingClientRect())")
    const words = () => page.evaluate("document.activeElement.value")
    const move = async (key, vk, modifiers = 0) => {
      await page.key(key, { vk, modifiers })
      await page.settle(80)
      return (await caret())[0]
    }
    await say(page, "berths past noon")
    const [end, line] = await caret()
    await shot(page, "note-caret-end")
    assert(await move("ArrowLeft", 37) < end, "Left moves it")
    const back = await move("ArrowLeft", 37)
    assert(await move("ArrowRight", 39) > back, "Right moves it")
    const start = await move("Home", 36)
    assert(end - start > 60, "Home takes it to the start", [start, end])
    await shot(page, "note-caret-home")
    assert(await move("ArrowRight", 39, 2) > start + 20, "a word at a time")
    same(await move("End", 35), end, "End takes it to the end")
    await page.click(start + 25, line + 10)
    await page.settle(150)
    const [there] = await caret()
    assert(there > start && there < end, "a click takes it there", [start, there, end])
    assert(await move("ArrowRight", 39) > there, "and the arrows go on from there")
    await page.click(end + 60, line + 40)
    await page.settle(150)
    same((await caret())[0], end, "a click past the words takes it to their end")
    for (const clickCount of [1, 2]) await page.click(start + 25, line + 10, { clickCount })
    await page.settle(150)
    same(await page.evaluate("document.activeElement.value.slice(document.activeElement.selectionStart, document.activeElement.selectionEnd)"), "berths", "two take a word")
    await move("Home", 36)
    await say(page, "All ")
    same(await words(), "All berths past noon", "what is written goes where it is")
  },
  "a picture of a question takes a note from the Inbox": async (open, server, shot) => {
    const [question] = server.board.inbox.questions.filter((own) => own.project === "TDW")
    question.blocks = [{ id: "TDW-005", title: server.task("TDW-005").title }]
    question.pictures = [{ id: "P1", name: "The map today", kind: "image", src: "/api/attachments/map", alt: "The map today", href: "/api/attachments/map" }]
    server.files["/api/attachments/map"] = bands(900, 600)
    const kept = []
    server.rules["/api/tasks/TDW-005/notes"] = async (request) => {
      let body = ""
      for await (const chunk of request) body += chunk
      const own = JSON.parse(body)
      kept.push(own)
      return [200, { notes: [{ id: "N1", colour: "red", ...own }] }]
    }
    const page = await open({ query: "?project=TDW&view=inbox" })
    await hit(page, "Open The map today")
    await hit(page, "Rectangle")
    await page.drag([600, 380], [760, 470])
    await until("the note to be written", () => control(page, "Save note"), 1500)
    await say(page, "This band is wrong")
    await shot(page, "note-from-inbox")
    await hit(page, "Save note")
    await until("the note to reach the server", () => kept.length === 1, 2000)
    same([kept[0].text, JSON.stringify(kept[0].spot).includes("P1")], ["This band is wrong", true], "what was kept")
    await until("its number over the picture", () => control(page, "Note 1"), 2000)
  },
  "the way to T3 is on every tab, with every thread of the task": async (open, server, shot) => {
    const own = server.task("TDW-005")
    own.attempts[0].thread.href = `${server.url}api/health?first`
    own.attempts[1].thread.href = `${server.url}api/health?last`
    const page = await open({ query: "?project=TDW&task=TDW-005", before: "window.__opened = []; window.open = (href) => { window.__opened.push(href); return {} }" })
    await inTask(page, "TDW-005")
    for (const [at, name] of ["Review", "Try it", "Changes", "Details"].entries()) {
      await press(page, name)
      await hit(page, "Open in T3, A2")
      same((await page.evaluate("window.__opened")).length, at + 1, `from ${name}`)
    }
    same(await page.evaluate("[...new Set(window.__opened)]"), [own.attempts[1].thread.href], "the last thread")
    await hit(page, "Choose among 2 threads")
    await shot(page, "threads")
    await hit(page, "A1 · Implementation")
    same((await page.evaluate("window.__opened")).at(-1), own.attempts[0].thread.href, "the one that was chosen")
    await until("the list to be gone", async () => !(await seen(page, "Threads of")), 1500)
  },
  "an attachment that is text is read beside its tree": async (open, server, shot) => {
    const own = server.task("TDW-005"), attempt = own.attempts.at(-1).id
    const file = (id, name, text, own) => ({ id, attempt, name, kind: "file", src: `/artifacts/${id}`, href: `/artifacts/${id}`, alt: name, text, file: own })
    own.attachments = [file("M1", "Report", "md", "tide-report.md"), file("K1", "Every layer", "ts", "layers.ts"), file("P1", "The fix", "patch", "tide.patch")]
    server.files["/artifacts/M1"] = "# Tide report\n\nThe **height** of [the map](https://example.com/map).\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- at dawn\n- at dusk\n\n```make\ntide:\n\tpump\n```\n"
    server.files["/artifacts/K1"] = Array.from({ length: 5000 }, (_, i) => `export const tide${i} = ${i} // ñ`).join("\n")
    server.files["/artifacts/P1"] = "diff --git a/tide.ts b/tide.ts\n--- a/tide.ts\n+++ b/tide.ts\n@@ -1 +1 @@\n-const tide = 1\n+const tide = 2\n"
    const page = await open({ query: "?project=TDW&task=TDW-005" })
    await shows(page, "Tide report", 3000)
    assert(await control(page, "Open layers.ts, Every layer"), "a file is called by its name")
    const roles = () => page.evaluate("[document.querySelector('.words [role=heading][aria-level=\"1\"]')?.textContent, ...[...document.querySelectorAll('.words [role=listitem]')].map(own => own.getAttribute('aria-owns').split(' ').map(id => document.getElementById(id).textContent).join())]")
    await until("the title and the list, for a screen reader", async () => (await roles()).join("|") === "Tide report|• at dawn|• at dusk", 2000)
    assert(!(await seen(page, "# Tide")) && !(await seen(page, "**")), "Markdown without its signs")
    await hit(page, "Copy code")
    await until("the button of the code to say so", () => control(page, "Copied"), 1500)
    same((await page.evaluate("navigator.clipboard.readText()")).replaceAll("\r", ""), "tide:\n\tpump", "code is copied as it was written")
    await shot(page, "read-markdown")
    await hit(page, "Open layers.ts")
    await shows(page, "export const tide0 = 0 // ñ", 3000)
    assert(await seen(page, "Harbour map"), "the page of the task stays")
    await shot(page, "read-code")
    await hit(page, "Copy text")
    await until("the button to say so", () => control(page, "Copied"), 1500)
    await hit(page, "Open large")
    await until("the file over the page", () => control(page, "Close (Esc)"), 1500)
    await page.key("End", { vk: 35 })
    await shows(page, "export const tide4999 =", 2000)
    assert(!(await seen(page, "export const tide100 ")), "only what is in sight is drawn")
    await shot(page, "read-large")
    await page.key("Escape", { vk: 27 })
    await until("the page of the task", async () => (await holder(page)).startsWith("Open large"), 1500)
    await hit(page, "Open tide.patch")
    await shows(page, "tide.ts", 3000)
    await shot(page, "read-patch")
    await hit(page, "Files")
    await until("the tree to be put away", async () => !(await control(page, "Open layers.ts")), 1500)
    await shot(page, "read-alone")
  },
  "a task has its address": async (open) => {
    const page = await open()
    await shows(page, "Hold a berth")
    const first = await page.evaluate("history.length")
    await press(page, "Hold a berth")
    await reaches(page, "?project=TDW&task=TDW-006")
    await inTask(page, "TDW-006")
    await page.evaluate("history.back()")
    await reaches(page, "?project=TDW")
    await inTask(page, "")
    await page.evaluate("history.forward()")
    await reaches(page, "?project=TDW&task=TDW-006")
    await inTask(page, "TDW-006")
    await page.key("Escape", { vk: 27 })
    await reaches(page, "?project=TDW")
    await inTask(page, "")
    same(await page.evaluate("history.length"), first + 1, "closing leaves no step")
    const straight = await open({ query: "?project=TDW&view=table&task=TDW-006" })
    await inTask(straight, "TDW-006")
    assert(VIEWS.review.test(await holder(straight)), "the keyboard is in the task", await holder(straight))
    await straight.key("Escape", { vk: 27 })
    await reaches(straight, "?project=TDW&view=table")
  },
  "a video plays in the viewer, to the exact frame": async (open, server, shot) => {
    filmed(server)
    const page = await open({ query: "?project=TDW&task=TDW-005" })
    await hit(page, "Play The greys", 9000)
    await until("it to play by itself", () => control(page, "Pause"), 3000)
    await until("its end", () => control(page, "Play (Space)"), 5000)
    await onFrame(page, 49)
    const [from, to] = await page.evaluate("(() => { const play = document.querySelector('[aria-label^=\"Play (Space)\"]').getBoundingClientRect(), time = boxOf('00:'); return [[play.left, time.y], [time.left - 12, time.y]] })()")
    await page.click(from[0] + 1, from[1])
    await onFrame(page, 0)
    assert(await seen(page, "390×844 · 25 fps"), "its size and its frames a second")
    assert(server.heard.some((own) => own.path === "/artifacts/V1" && own.status === 206), "it came by parts")
    for (const frame of [1, 2, 3]) {
      await hit(page, "Step next")
      await onFrame(page, frame)
    }
    await hit(page, "Step previous")
    await onFrame(page, 2)
    await hit(page, "Play (Space)")
    await until("it to play", () => control(page, "Pause"), 1000)
    await sleep(200)
    const space = () => page.key(" ", { code: "Space", vk: 32, text: " " })
    await space()
    await until("it to stop", () => control(page, "Play (Space)"), 1000)
    await page.settle(200)
    const stopped = await frames(page)
    assert(stopped.said > 6 && stopped.said < 40 && stopped.painted === stopped.said, "where it stopped", stopped)
    await page.click(from[0] + (to[0] - from[0]) * 0.5, from[1])
    await onFrame(page, 25)
    await page.drag([from[0] + (to[0] - from[0]) * 0.5, from[1]], [from[0] + (to[0] - from[0]) * 0.8, from[1]])
    await onFrame(page, 40)
    await space()
    await until("it to play after the bar", () => control(page, "Pause"), 1000)
    await until("its end", () => control(page, "Play (Space)"), 3000)
    await onFrame(page, 49)
    await page.click(from[0] + (to[0] - from[0]) * 0.8, from[1])
    await onFrame(page, 40)
    await hit(page, "Set A-B loop start")
    await page.click(from[0] + (to[0] - from[0]) * 0.9, from[1])
    await onFrame(page, 45)
    await hit(page, "Set A-B loop end")
    await hit(page, "Speed 1x")
    await until("another speed", () => control(page, "Speed 1.5x"), 1000)
    await hit(page, "Play (Space)")
    const passed = []
    for (let i = 0; i < 12; i++) passed.push((await frames(page)).said)
    assert(passed.every((own) => own >= 39 && own <= 46) && passed.some((own, i) => own < passed[i - 1]), "it goes round between A and B", passed)
    await hit(page, "Clear A-B loop")
    await until("its end", () => control(page, "Play (Space)"), 3000)
    await onFrame(page, 49)
    await hit(page, "Step previous")
    await onFrame(page, 48)
    await hit(page, "Maximize")
    await onFrame(page, 48)
    await shot(page, "film")
    await hit(page, "Close (Esc)")
    const asked = server.heard.length
    await until("the viewer to close", async () => !(await control(page, "Step next")), 1000)
    await sleep(300)
    same(server.heard.slice(asked).filter((own) => own.path === "/artifacts/V1").length, 0, "nothing more is asked of the video")
  },
  "a phone plays a video, and one that is broken says so": async (open, server, shot) => {
    filmed(server)
    const page = await fromPhone(open, server, ANDROID, { query: "?project=TDW&task=TDW-005" })
    await until("the video", () => control(page, "Play The greys"), 9000)
    await tap(page, "Play The greys")
    await until("it to play by itself to its end", async () => (await frames(page)).painted === 49 && (await control(page, "Play (Space)")), 6000)
    await fitsFingers(page)
    await tap(page, "Step previous")
    await onFrame(page, 48)
    await tap(page, "Play (Space)")
    await until("its end", async () => (await frames(page)).painted === 49 && (await control(page, "Play (Space)")), 5000)
    await shot(page, "film-phone")
    server.films["/artifacts/V1"] = Buffer.from("this is not a video")
    const other = await open({ query: "?project=TDW&task=TDW-005" })
    await hit(other, "Play The greys", 9000)
    await shows(other, "This browser cannot play the video.")
  },
  "two fingers on a video of a phone, ten times, after the page was made larger": async (open, server, shot) => {
    const page = await onThePhone(open, server)
    await enlarge(page)
    await openFilm(page)
    await until("a page of its own size", async () => (await pageScale(page)) < 1.01, 2000)
    await fitsFingers(page)
    await tenTimes(page, "film", shot)
    await tap(page, "Play (Space)")
    await pinch(page, [150, 420], [150, 420], 80, 320)
    await pinch(page, [200, 420], [200, 420], 340, 60)
    await until("its end", async () => (await frames(page)).painted === 49 && (await control(page, "Play (Space)")), 5000)
    await tap(page, "Close (Esc)")
    await until("the viewer to close", async () => !(await control(page, "Zoom in")), 2000)
    await enlarge(page)
  },
  "two fingers on a picture of a phone, ten times, and what is under them stays": async (open, server, shot) => {
    const page = await onThePhone(open, server)
    await openFilm(page)
    await tap(page, "Next item")
    await until("the picture", async () => !(await control(page, "Play (Space)")), 3000)
    await tenTimes(page, "picture", shot)
    same([await colour(page, 120, 440), await colour(page, 150, 440)], ["100", "010"], "around the edge of two bands")
    await pinch(page, [133, 440], [133, 440], 60, 240)
    await page.settle(200)
    same([await colour(page, 115, 440), await colour(page, 150, 440)], ["100", "010"], "around the edge from near")
    await page.touch("touchStart", [[133, 440]])
    for (let i = 1; i <= 8; i++) { await page.touch("touchMove", [[133 + i * 10, 440]]); await sleep(16) }
    await page.touch("touchEnd", [])
    await page.settle(200)
    same([await colour(page, 190, 440), await colour(page, 230, 440)], ["100", "010"], "around the edge after one finger moved it")
  },
  "a page that stays larger under the viewer lets the fingers out": async (open, server) => {
    const page = await onThePhone(open, server, "Object.defineProperty(HTMLMetaElement.prototype, 'content', { get() { return this.getAttribute('content') }, set(text) { if (this.name !== 'viewport') this.setAttribute('content', text) } })")
    await enlarge(page)
    await openFilm(page)
    await page.settle(300)
    assert((await pageScale(page)) > 2, "this browser does not make the page small")
    for (let i = 0; i < 2; i++) await pinch(page, [200, 400], [200, 400], 300, 60)
    await until("a page of its own size", async () => (await pageScale(page)) < 1.01, 2000)
    await page.settle(200)
    await tap(page, "Close (Esc)")
    await until("the viewer to close", async () => !(await control(page, "Zoom in")), 2000)
  },
  "the views of a task have theirs, and going back leaves them all at once": async (open, server, shot) => {
    branched(server, "TDW-006")
    const page = await open()
    await shows(page, "Hold a berth")
    const first = await page.evaluate("history.length")
    await press(page, "Hold a berth")
    await inTask(page, "TDW-006")
    await hit(page, "Changes")
    await reaches(page, "?project=TDW&task=TDW-006&tab=changes")
    await shows(page, "new of docs/quay.md", 3000)
    await shot(page, "changes-of-a-task")
    await hit(page, "Details")
    await reaches(page, "?project=TDW&task=TDW-006&tab=details")
    await page.evaluate("history.back()")
    await reaches(page, "?project=TDW&task=TDW-006&tab=changes")
    await shows(page, "new of docs/quay.md", 1000)
    await page.evaluate("location.reload()")
    await sleep(500)
    await inTask(page, "TDW-006")
    await shows(page, "new of docs/quay.md", 4000)
    await reaches(page, "?project=TDW&task=TDW-006&tab=changes")
    await hit(page, "Back to Tasks")
    await reaches(page, "?project=TDW")
    await inTask(page, "")
    await page.evaluate("history.forward()")
    await reaches(page, "?project=TDW&task=TDW-006")
    assert((await page.evaluate("history.length")) <= first + 3, "no step more than those taken")
  },
  "going back leaves the board as it was": async (open, _server, shot) => {
    const page = await open({ width: 1000, height: 460 })
    await shows(page, "Harbour map")
    await page.evaluate("mainArea().scrollTop = 120")
    await page.settle(300)
    const places = () => page.evaluate("[...document.querySelectorAll('.area')].map(own => [own.scrollLeft, own.scrollTop])")
    const card = await page.evaluate("(() => { const own = [...document.querySelectorAll('button')].filter(own => own.ariaLabel?.startsWith('Open TDW-')).map(own => ({ name: own.ariaLabel, box: own.getBoundingClientRect() })).find(({ box }) => box.top > 120 && box.bottom < 440); return own && { name: own.name, x: own.box.left + 30, y: own.box.top + own.box.height / 2 } })()")
    assert(card, "a card in view")
    const before = await places()
    await page.click(card.x, card.y)
    await inTask(page, card.name.split(" ")[1])
    await page.key("Escape", { vk: 27 })
    await inTask(page, "")
    await page.settle(300)
    same(await places(), before, "where the board was")
    same(await holder(page), card.name, "the card has the keyboard again")
    await shot(page, "back-on-the-board")
  },
  "goes from one task to another": async (open, server, shot) => {
    const page = await open({ query: "?project=TDW&task=TDW-005" })
    await inTask(page, "TDW-005")
    const first = await page.evaluate("history.length")
    await page.key("ArrowDown", { vk: 40, modifiers: 1 })
    await reaches(page, "?project=TDW&task=TDW-006")
    await inTask(page, "TDW-006")
    assert(await seen(page, "2 of "), "its place among those that wait")
    await page.key("ArrowUp", { vk: 38, modifiers: 1 })
    await reaches(page, "?project=TDW&task=TDW-005")
    await hit(page, "Next task waiting")
    await reaches(page, "?project=TDW&task=TDW-006")
    await page.evaluate("history.back()")
    await reaches(page, "?project=TDW&task=TDW-005")
    await page.key("e", { vk: 69, modifiers: 2 })
    await until("the search", () => page.evaluate("document.activeElement.tagName === 'INPUT'"), 1500)
    await say(page, "tide")
    await until("only what is searched", async () => (await seen(page, "Tide tables")) && !(await seen(page, "Round invoice")), 1500)
    assert(!(await seen(page, "Search inside notes")), "only those of the project")
    await shot(page, "switch")
    await page.key("Enter", { vk: 13, text: "\r" })
    await reaches(page, "?project=TDW&task=TDW-002")
    await inTask(page, "TDW-002")
    assert((await page.evaluate("history.length")) > first, "it is a step")
    await page.key("Escape", { vk: 27 })
    await inTask(page, "")
    await reaches(page, "?project=TDW")
  },
  "comes back to where it was opened": async (open, server) => {
    for (const [query, words] of [["?project=TDW&view=table", "Hold a berth"], ["?project=TDW&view=backlog", "Design the guest"], ["?project=TDW&view=inbox", "TDW-006"]]) {
      const page = await open({ query })
      await shows(page, words)
      await press(page, words)
      await until(`a task from ${query}`, () => control(page, "Back to"), 2000)
      await page.evaluate("history.back()")
      await inTask(page, "")
      await reaches(page, query)
    }
    const page = await open({ query: "?project=TDW" })
    await shows(page, "Harbour map")
    await page.key("k", { vk: 75, modifiers: 2 })
    await page.settle(300)
    await say(page, "Season prices")
    await page.key("Enter", { vk: 13, text: "\r" })
    await until("a task from the search", () => control(page, "Back to"), 2000)
    await page.key("Escape", { vk: 27 })
    await inTask(page, "")
  },
  "the way in from the phone is turned on, read by a camera, copied and turned off": async (open, server, shot) => {
    const url = "http://harbour-pc.example.ts.net:5151/"
    let state = "off", trouble = { code: "tailscale_signed_out", message: "sign in" }
    const say = () => [200, { state, url: state === "on" ? url : null, port: 5151, trouble }]
    const slowly = (next) => async () => { await sleep(700); state = next; return say() }
    Object.assign(server.rules, { "/api/phone": say, "/api/phone/on": slowly("on"), "/api/phone/off": slowly("off") })
    const page = await open()
    await hit(page, "Phone access")
    await shows(page, "Tailscale is signed out", 2000)
    trouble = null
    await hit(page, "Check again")
    await until("the keyboard on what comes next", async () => (await holder(page)) === "Turn on", 2000)
    await shot(page, "web-access-off")
    await page.key("Enter", { vk: 13, text: "\r" })
    await shows(page, "Opening an address for this PC", 600)
    await shot(page, "web-access-starting")
    await shows(page, "harbour-pc.example.ts.net:5151", 2000)
    await until("the keyboard on Done", async () => (await holder(page)) === "Done", 1000)
    await shot(page, "web-access-on")
    const read = readCode(await page.shot())
    if (read === null) console.log("     no ffmpeg with quirc: nobody read the code")
    else same(read, url, "what a camera reads")
    await page.media({ "prefers-color-scheme": "dark" })
    await page.settle(300)
    await shot(page, "web-access-on-dark")
    if (read !== null) same(readCode(await page.shot()), url, "what a camera reads in the dark")
    await hit(page, "Copy address")
    same(await page.evaluate("navigator.clipboard.readText()"), url, "the address")
    await page.key("Escape", { vk: 27 })
    await page.settle(300)
    same(await holder(page), "Phone access, on", "the button says that it is on")
    await hit(page, "Phone access, on")
    await hit(page, "Turn off")
    await until("it to be off", async () => (await holder(page)) === "Turn on", 2000)
    same(posts(server).map((own) => own.path), ["/api/phone/on", "/api/phone/off"], "what it asked for")
  },
  "a phone is told once how to keep the board, and is not offered to turn its own way in off": async (open, server, shot) => {
    server.rules["/api/phone"] = () => [403, { error: "only there", code: "only_here" }]
    for (const [agent, name, words] of [[IPHONE, "iphone", "Leave Open as Web App on"], [ANDROID, "android", "In Chrome, open the menu"]]) {
      const page = await fromPhone(open, server, agent)
      await shows(page, words)
      assert(!(await control(page, "Phone access")), "the phone has no such button")
      await fitsFingers(page)
      await shot(page, `phone-board-${name}`)
      await page.media({ "prefers-color-scheme": "dark" })
      await page.settle(300)
      await shot(page, `phone-board-${name}-dark`)
      await tap(page, "Not now")
      const again = await fromPhone(open, server, agent, { context: page.context })
      await shows(again, "Harbour map")
      assert(!(await seen(again, words)), "it does not come back by itself")
    }
    const kept = await fromPhone(open, server, IPHONE, { before: "Object.defineProperty(navigator, 'standalone', { value: true })" })
    await shows(kept, "Harbour map")
    assert(!(await seen(kept, "Keep it on your home screen")), "nor where it is already an app")
  },
  "an iPhone shows the whole top bar, sharp and under its status bar": async (open, server, shot) => {
    server.rules["/api/phone"] = () => [403, { error: "only there", code: "only_here" }]
    server.board.projects.find((own) => own.prefix === "TDW").coordinator = { title: "Tidewater", href: "https://app.t3.codes/local/meta-tidewater" }
    // From its icon the page starts under the status bar; where it starts at the top of the screen, it is told how tall that is.
    for (const [name, notch, height] of [["icon", 0, 785], ["whole", 59, 844]]) {
      const page = await fromPhone(open, server, IPHONE, { notch, height, strip: 34, before: "Object.defineProperty(navigator, 'standalone', { value: true })" })
      await shows(page, "Harbour map")
      const bar = await page.evaluate(`[...document.querySelectorAll('button[aria-label]')].map(own => [own.ariaLabel, own.getBoundingClientRect()]).filter(([, box]) => box.width > 0 && box.top < ${notch} + 40).map(([label, box]) => [label, box.left, box.top, box.right, box.bottom])`)
      assert(["Open navigation", "Project: ", "Right now, ", "Open the Meta Thread"].every((label) => bar.some(([own]) => own.startsWith(label))), "what the bar has", bar)
      same(bar.filter(([, left, top, right]) => left < 0 || top < notch || right > PHONE.width), [], "what is cut or under the status bar")
      same(await statusColour(page), "rgb(255, 255, 255)", "the colour of the status bar")
      await shot(page, `phone-top-${name}`)
      await page.media({ "prefers-color-scheme": "dark" })
      await page.settle(300)
      same(await statusColour(page), "rgb(10, 10, 10)", "its colour in the dark")
      await shot(page, `phone-top-${name}-dark`)
      await tap(page, "Open navigation")
      await until("the drawer", () => control(page, "Close navigation"), 2000)
    }
    const chosen = await fromPhone(open, server, IPHONE, { before: "localStorage.setItem('vstack-board.color-scheme', 'dark')" })
    same(await statusColour(chosen), "rgb(10, 10, 10)", "the colour of the scheme that was chosen")
  },
  "a phone keeps the last board while the PC is silent, and says what to look at when it has none": async (open, server, shot) => {
    server.rules["/api/phone"] = () => [403, { error: "only there", code: "only_here" }]
    const page = await fromPhone(open, server, IPHONE, { before: "Object.defineProperty(navigator, 'standalone', { value: true })" })
    await shows(page, "Harbour map")
    await server.stop()
    await shows(page, "Your PC is not answering", 12000)
    assert((await seen(page, "Harbour map")) && (await seen(page, "This is how it was at ")), "the board stays, with its time")
    await fitsFingers(page)
    await shot(page, "phone-board-offline")
    await page.media({ "prefers-color-scheme": "dark" })
    await page.settle(300)
    await shot(page, "phone-board-offline-dark")
    await page.media({ "prefers-color-scheme": "light" })
    await tap(page, "Project: Tidewater")
    await tap(page, "Lumen Notes")
    await shows(page, "Is the PC on and awake?")
    await fitsFingers(page)
    await shot(page, "phone-away")
    await page.media({ "prefers-color-scheme": "dark" })
    await page.settle(300)
    await shot(page, "phone-away-dark")
    await server.start()
    await tap(page, "Try again")
    await until("the board to be back", async () => !(await seen(page, "Your PC is not answering")) && (await seen(page, "Tasks")), 4000)
  },
  "a phone has one status at a time, its filters in a sheet and its decisions in the cards": async (open, server, shot) => {
    const page = await open(PHONE)
    await shows(page, "Harbour map")
    assert(!(await seen(page, "Hold a berth")), "a task of another status is out of view")
    await shot(page, "phone-board-review")
    await fitsFingers(page)
    await tap(page, "Blocked, ")
    await shows(page, "Sign in with a harbour card", 2000)
    await shot(page, "phone-board-blocked")
    await tap(page, "Search and filters")
    await shows(page, "Where the code is", 2000)
    await fitsFingers(page)
    await shot(page, "phone-board-filters")
    await tap(page, "Profile: ")
    await tap(page, "bounded")
    await until("the sheet to stay with it", () => control(page, "Profile: bounded"), 2000)
    await tap(page, "Show ")
    await until("the sheet to go", async () => !(await seen(page, "Where the code is")), 2000)
    assert(await control(page, "Search and filters, 1 on"), "the button says that something filters")
    await tap(page, "Search and filters")
    await tap(page, "Clear filters")
    await tap(page, "Show 14 tasks")
    await tap(page, "Review, ")
    await tap(page, "Approve TDW-005")
    await shows(page, "Approve anyway", 2000)
    same(posts(server).length, 0, "a card with a point that is not passing asks first")
    await shot(page, "phone-approve-anyway")
    await tap(page, "Approve anyway")
    await until("the approval", () => posts(server).length === 1, 3000)
    await until("the card to go to Done", () => control(page, "Review, 1"), 3000)
    await tap(page, "Done, ")
    await shows(page, "Harbour map", 2000)
    await page.evaluate("[...document.querySelectorAll('.area')].filter(area => area.scrollHeight > area.clientHeight).forEach(area => { area.scrollTop = 90 })")
    await page.settle(300)
    const from = await box(page, "Harbour map")
    await tap(page, "Open TDW-005")
    await inTask(page, "TDW-005")
    await page.evaluate("history.back()")
    await reaches(page, "?project=TDW")
    await until("the board", () => seen(page, "Harbour map"), 2000)
    same(Math.round((await box(page, "Harbour map")).y), Math.round(from.y), "where the card is after going back")
  },
  "a phone goes to a criterion, a file and back": async (open, server, shot) => {
    branched(server, "TDW-006")
    const page = await open(PHONE)
    const fits = () => fitsFingers(page)
    await tap(page, "Working, ")
    await shows(page, "Hold a berth")
    await tap(page, "Open TDW-006")
    await inTask(page, "TDW-006")
    await fits()
    await shot(page, "phone-review")
    await tap(page, "The harbour master can end it early")
    await reaches(page, "?project=TDW&task=TDW-006&check=2")
    await shot(page, "phone-criterion")
    await fits()
    await page.evaluate("history.back()")
    await reaches(page, "?project=TDW&task=TDW-006")
    await tap(page, "Changes")
    await reaches(page, "?project=TDW&task=TDW-006&tab=changes")
    await shows(page, "legend.ts", 3000)
    await shot(page, "phone-changes")
    await fits()
    await press(page, "legend.ts")
    await reaches(page, "?project=TDW&task=TDW-006&tab=changes&file=src%2Fmap%2Flegend.ts")
    await shows(page, "new of src/map/legend.ts", 2000)
    await shot(page, "phone-file")
    await fits()
    await tap(page, "Viewed")
    await shows(page, "new of docs/quay.md", 2000)
    await tap(page, "Next file")
    await reaches(page, "?project=TDW&task=TDW-006&tab=changes&file=src%2Fmap%2Fberths.ts")
    await page.evaluate("location.reload()")
    await sleep(500)
    await shows(page, "new of src/map/berths.ts", 4000)
    await tap(page, "Back to")
    await reaches(page, "?project=TDW&task=TDW-006&tab=changes")
    await tap(page, "Details")
    await page.settle(300)
    await shot(page, "phone-details")
    await fits()
    await tap(page, "Back to Tasks")
    await reaches(page, "?project=TDW")
    await inTask(page, "")
  },
  "a decision in the task, with the keyboard": async (open, server, shot) => {
    const page = await open({ query: "?project=TDW&task=TDW-005" })
    await inTask(page, "TDW-005")
    await page.key("Enter", { vk: 13, modifiers: 2 })
    await shows(page, "Approve anyway", 1500)
    await shot(page, "approve-with-gaps")
    server.touch(server.task("TDW-005"))
    await hit(page, "Approve anyway")
    await until("an answer", () => posts(server).length === 1)
    await page.settle(500)
    same(server.task("TDW-005").status, "review", "what changed as it was looked at is not approved")
    await shot(page, "approve-changed")
  },
  "no server, one that breaks and one that comes back": async (open, server, shot) => {
    server.rules["/api/board"] = () => [500, { error: "the store is locked" }]
    const page = await open()
    await shows(page, "the store is locked")
    await shot(page, "broken")
    server.rules["/api/board"] = () => [200, '{"tasks":']
    await shows(page, "The board's answer is not in a form")
    delete server.rules["/api/board"]
    await press(page, "Retry")
    await shows(page, "Harbour map", 1500)
    await server.stop()
    await sleep(7500)
    assert(await seen(page, "Harbour map"), "the board stays while the server is away")
    server.task("TDW-005").title = "Quay map"
    await server.start()
    await shows(page, "Quay map")
  },
  "an unchanged board travels once, and the page's own first read is the only one": async (open, server) => {
    const page = await open()
    await shows(page, "Harbour map")
    await until("three reads", () => reads(server) >= 3, 13000)
    const boards = server.heard.filter((own) => own.path.startsWith("/api/board"))
    same(boards.slice(0, 3).map((own) => own.status), [200, 304, 304], "what the reads brought")
    assert(boards[1].at - boards[0].at > 900, "the time between the first two reads", boards[1].at - boards[0].at)
    server.task("TDW-005").title = "Quay map"
    await shows(page, "Quay map")
    same(server.heard.filter((own) => own.path.startsWith("/api/board") && own.status === 200).length, 2, "whole boards")
  },
  "a finger takes the details of a task to their end and back, whatever is under it": async (open, server, shot) => {
    const page = await open({ ...PHONE, query: "?project=TDW&task=TDW-005&tab=details", height: 600 })
    await until("the task", async () => VIEWS.details.test(await holder(page)), 3000)
    const area = () => page.evaluate("(own => [own.scrollTop, own.scrollHeight - own.clientHeight])(mainArea())")
    const swipe = async (from, by) => {
      await page.touch("touchStart", [[195, from]])
      for (let i = 1; i <= 8; i++) { await page.touch("touchMove", [[195, from + (by * i) / 8]]); await sleep(16) }
      await page.touch("touchEnd", [])
      await page.settle(250)
    }
    const [top] = await area()
    const walk = async (by, end) => {
      for (let i = 0; i < 60; i++) {
        const [before, last] = await area()
        if (Math.abs(before - end(last)) < 1.5) return
        await swipe(by < 0 ? 430 : 250, by)
        const [after] = await area()
        assert(Math.abs(after - before) > 1, "the finger moves the page", { before, after, last })
      }
      throw Error("the end is too far")
    }
    await walk(-150, (last) => last)
    await shot(page, "details-end")
    await walk(150, () => top)
  },
  "says that nobody answers, asks ever less often and is back at once when seen": async (open, server, shot) => {
    const page = await open({ width: 390, height: 844, scale: 2, touch: true })
    await shows(page, "Harbour map")
    await server.stop()
    const start = Date.now()
    await page.evaluate("window.__tries = []; const real = window.fetch; window.fetch = (...given) => { window.__tries.push(Date.now()); return real(...given) }")
    await shows(page, "The board's server does not answer. This is from", 12000)
    assert(await seen(page, "Harbour map"), "the board stays")
    await shot(page, "away")
    await sleep(Math.max(0, 26000 - (Date.now() - start)))
    const tries = await page.evaluate("window.__tries")
    const waits = tries.slice(1).map((at, i) => at - tries[i])
    assert(tries.length <= 5 && waits.every((wait, i) => i === 0 || wait > waits[i - 1]), "the waits between tries grow", waits)
    await server.start()
    await hide(page, true)
    await hide(page, false)
    await until("the note to go", async () => !(await seen(page, "The board's server does not answer")), 2000)
  },
  "copies without the clipboard of a secure page": async (open, server, shot) => {
    const page = await open({ query: "?project=TDW&task=TDW-006&tab=details", before: "Object.defineProperty(navigator, 'clipboard', { value: undefined })" })
    await until("the task", async () => VIEWS.details.test(await holder(page)), 3000)
    const buttons = await page.evaluate("[...document.querySelectorAll('[aria-label*=\\'opy\\'][aria-label*=\\' thread-\\']')].map(node => { const { left, top, width, height } = node.getBoundingClientRect(); return { name: node.getAttribute('aria-label'), x: left + width / 2, y: top + height / 2 } })")
    assert(buttons.length > 0, "a button that copies", buttons)
    await page.click(buttons[0].x, buttons[0].y)
    await page.settle(300)
    await shot(page, "copied-without-clipboard")
    assert((await holder(page)) !== "TEXTAREA", "the keyboard stays where it was")
    const other = await open({ context: page.context })
    same(await other.evaluate("navigator.clipboard.readText()"), buttons[0].name.split(" ").at(-1), "what was copied")
  },
  "a link opens beside the board, which stays": async (open, server) => {
    server.task("TDW-006").attempts.at(-1).thread.href = `${server.url}api/health`
    const page = await open({ query: "?project=TDW&task=TDW-006&tab=details", before: "const real = window.open; window.open = (...given) => { const opened = real.apply(window, given); window.__opened = { href: given[0], own: opened }; return opened }" })
    await shows(page, "Open in T3")
    const { x, y } = await box(page, "Open in T3")
    // The new window takes the screen, and a page out of sight draws nothing to wait for.
    await page.click(x, y)
    await until("the new window", () => page.evaluate("window.__opened?.own?.location.pathname === '/api/health'"), 3000)
    same(await page.evaluate("[window.__opened.own.opener, location.pathname]"), [null, "/"], "it cannot reach the board, which is still here")
    await page.evaluate("window.__opened.own.close()")
  },
  "a link opens in place of the board where there are no new windows": async (open, server) => {
    server.task("TDW-006").attempts.at(-1).thread.href = `${server.url}api/health`
    const page = await open({ query: "?project=TDW&task=TDW-006&tab=details", before: "window.open = () => null" })
    await page.call("Emulation.setFocusEmulationEnabled", { enabled: true })
    await shows(page, "Open in T3")
    await press(page, "Open in T3")
    await until("the link in this window", () => page.evaluate("location.pathname === '/api/health'"), 4000)
  },
  "draws the board without WebGPU": async (open, server, shot) => {
    const page = await open({ before: "Object.defineProperty(navigator, 'gpu', { value: undefined })" })
    await shows(page, "Harbour map")
    await shot(page, "no-webgpu")
    same(await page.evaluate("document.getElementById('error')?.hidden !== false"), true, "no error")
  },
  "a phone draws with Canvas 2D and its drawer leaves nothing behind": async (open, server, shot) => {
    const page = await open(PHONE)
    await shows(page, "Harbour map")
    same(await page.evaluate("[matchMedia('(pointer: coarse)').matches, !!document.getElementById('back').getContext('2d')]"), [true, true], "Canvas 2D on the phone")
    const covered = () => page.evaluate(`(() => {
      const ref = document.getElementById('overlay-labels'), s = ref.width / ref.getBoundingClientRect().width
      const x = Math.round(40 * s), y = Math.round(300 * s)
      return ['overlay', 'overlay-labels'].some(id => document.getElementById(id).getContext('2d').getImageData(x, y, 1, 1).data[3] > 0)
    })()`)
    assert(!(await covered()), "nothing over the board")
    await tap(page, "Open navigation")
    await shows(page, "Phone access")
    await shot(page, "phone-drawer-canvas2d")
    assert(await covered(), "the drawer covers the board")
    await tap(page, "Close navigation")
    await until("the drawer to go", async () => !(await control(page, "Close navigation")) && !(await seen(page, "Phone access")), 2000)
    assert(!(await covered()), "the drawer leaves nothing behind")
    await tap(page, "Open navigation")
    await tap(page, "Inbox, ")
    await until("the inbox", () => page.evaluate("new URLSearchParams(location.search).get('view') === 'inbox'"), 3000)
    assert(!(await control(page, "Close navigation")) && !(await covered()), "a view chosen in the drawer leaves nothing behind")
  },
  "can be kept on a phone's home screen": async (open, server) => {
    const page = await open({ media: { "prefers-color-scheme": "dark" } })
    const found = await page.evaluate(`(async () => {
      const of = (name) => document.querySelector('meta[name="' + name + '"]')?.content
      const size = async (path) => { const picture = new Image(); picture.src = path; await picture.decode(); return picture.naturalWidth }
      const manifest = await (await fetch(document.querySelector('link[rel="manifest"]').href)).json()
      const icons = await Promise.all(manifest.icons.map(async own => own.sizes === (await size(own.src)) + 'x' + (await size(own.src))))
      return {
        capable: of('apple-mobile-web-app-capable'), title: of('apple-mobile-web-app-title'), fit: of('viewport').includes('viewport-fit=cover'),
        touch: await size(document.querySelector('link[rel="apple-touch-icon"]').href), icons, display: manifest.display, short: manifest.short_name,
        colour: [...document.querySelectorAll('meta[name="theme-color"]')].map(own => own.content),
      }
    })()`)
    same([found.capable, found.title, found.fit, found.touch, found.display, found.short], ["yes", "VeinStack", true, 180, "standalone", "VeinStack"], "what the phone reads")
    assert(found.icons.length > 2 && found.icons.every((good) => good), "icons of the size they say", found.icons)
    assert(found.colour.length > 0, "the colour around the page", found.colour)
  },
  "a server that starts again takes decisions": async (open, server) => {
    allPassing(server)
    const page = await open()
    await shows(page, "Approve")
    await server.stop()
    await server.start()
    await press(page, "Approve")
    await until("the decision", () => server.task("TDW-005").status === "done", 4000)
    const tokens = posts(server).map((own) => own.headers["x-vstack-board-token"])
    same([tokens.length, new Set(tokens).size], [2, 2], "one refusal and one new token")
  },
  "a late answer from before a decision is not shown": async (open, server) => {
    allPassing(server)
    const page = await open()
    await shows(page, "Approve")
    let held = 0
    server.rules["/api/board"] = async () => {
      if (held++) return undefined
      const old = JSON.stringify({ ...server.board, tasks: server.board.tasks.filter((own) => own.id.startsWith("TDW")) })
      await sleep(2500)
      return [200, old]
    }
    await until("the slow read to leave", () => held === 1, 7000)
    await press(page, "Approve")
    await until("the card to go", async () => !(await seen(page, "Approve")), 2000)
    for (let i = 0; i < 12; i++) {
      await sleep(250)
      assert(!(await seen(page, "Approve")), "the old board came back")
    }
  },
  "keeps the choices, by the names the React board uses": async (open, server, shot) => {
    const page = await open({ before: "if (!localStorage.length) { localStorage.setItem('vstack-board.color-scheme', 'dark'); localStorage.setItem('vstack-board.density', 'compact'); localStorage.setItem('vstack-board.theme', 'liquid'); localStorage.setItem('vstack-board.reject-drafts', JSON.stringify({ 'TDW-005': 'From the other board' })) }" })
    await shows(page, "Reject")
    same(await page.evaluate("document.documentElement.dataset.scheme"), "dark", "the scheme of the other board")
    await press(page, "Reject")
    assert(await seen(page, "From the other board"), "its comment")
    await shot(page, "choices")
    await say(page, ", and more")
    const kept = () => page.evaluate("Object.fromEntries(Object.entries(localStorage))")
    await until("the comment to be kept", async () => JSON.parse((await kept())["vstack-board.reject-drafts"])["TDW-005"].includes("and more"), 2000)
    await press(page, "Cancel")
    await until("no comment to be kept", async () => (await kept())["vstack-board.reject-drafts"] === "{}", 2000)
    const other = await open({ context: page.context })
    await other.evaluate("localStorage.setItem('vstack-board.color-scheme', 'light')")
    // The tab behind gets so little of a busy machine that it can take seconds to answer: the person comes back to it.
    await page.call("Page.bringToFront")
    await until("the choice of another tab", () => page.evaluate("document.documentElement.dataset.scheme === 'light'"), 3000)
    same((await kept())["vstack-board.theme"], "liquid", "a choice this page does not have")
  },
  "a path of a question opens on the PC, and one that is not there is only text": async (open, server, shot) => {
    const question = server.board.inbox.questions.find((own) => own.key === "TDW-Q1")
    question.context = "The videos are in C:\\Invented\\harbour\\out 1, and not in C:\\Invented\\old any more."
    const there = "C:\\Invented\\harbour\\out 1"
    server.rules["/api/places"] = async (request) => {
      let text = ""
      for await (const part of request) text += part
      return [200, { places: JSON.parse(text).paths.map((path) => ({ path, kind: path === there ? "folder" : "none" })) }]
    }
    server.rules["/api/places/open"] = async (request) => {
      let text = ""
      for await (const part of request) text += part
      opened.push(JSON.parse(text).path)
      return [200, { path: there, kind: "folder" }]
    }
    const opened = []
    const page = await open({ query: "?project=TDW&view=inbox" })
    const links = () => page.evaluate("[...document.querySelectorAll('#access button')].map((own) => own.ariaLabel).filter((own) => own.includes('Invented'))")
    await until("the link", async () => (await links()).length > 0, 3000)
    same(await links(), [`Open folder: ${there}`], "the links")
    await shot(page, "path")
    const asks = () => server.heard.filter((own) => own.path === "/api/places").length
    const asked = asks(), read = reads(server)
    await hit(page, "Open folder")
    await until("the folder to open", () => opened.length === 1, 2000)
    same(opened, [there], "what opened")
    same([asks(), reads(server) - read < 3], [asked, true], "it asks once, and opening does not read the board again")
  },
  "a file that a question names is read beside it, and over the page in a narrow window": async (open, server, shot) => {
    const there = "C:\\Invented\\harbour\\plan.md"
    server.board.inbox.questions.find((own) => own.key === "TDW-Q1").context = `How it was measured is in ${there}.`
    const said = async (request) => {
      let text = ""
      for await (const part of request) text += part
      return JSON.parse(text)
    }
    server.rules["/api/places"] = async (request) => [200, { places: (await said(request)).paths.map((path) => ({ path, kind: "file" })) }]
    const asked = []
    server.rules["/api/places/read"] = async (request) => {
      asked.push((await said(request)).path)
      return [200, { path: there, text: "# Tides\n\nThe ferry sails at six.\n", picture: null }]
    }
    for (const [width, name] of [[1440, "file"], [390, "file-narrow"]]) {
      const page = await open({ query: "?project=TDW&view=inbox", width })
      await until("the link", async () => page.evaluate("[...document.querySelectorAll('#access button')].some((own) => own.ariaLabel.startsWith('Open file'))"), 3000)
      await hit(page, "Open file")
      await shows(page, "The ferry sails at six.", 2000)
      await shot(page, name)
      same((await box(page, "The ferry sails at six.")).x > 700, width > 1000, "it is beside the question only where there is room")
      await page.key("Escape")
      await until("the file to close", async () => !(await seen(page, "The ferry sails at six.")), 2000)
    }
    same(asked, [there, there], "what was read")
  },
  "a file that a task names is read beside its review, and over the page in its details": async (open, server, shot) => {
    const there = "C:\\Invented\\harbour\\plan.md"
    server.task("TDW-005").goal = `The map goes as ${there} says.`
    server.rules["/api/places"] = async (request) => {
      let text = ""
      for await (const part of request) text += part
      return [200, { places: JSON.parse(text).paths.map((path) => ({ path, kind: "file" })) }]
    }
    server.rules["/api/places/read"] = () => [200, { path: there, text: "# Tides\n\nThe ferry sails at six.\n", picture: null }]
    const page = await open({ query: "?project=TDW&task=TDW-005" })
    const link = () => page.evaluate("[...document.querySelectorAll('#access button')].some((own) => own.ariaLabel.startsWith('Open file'))")
    for (const [tab, over] of [["Review", false], ["Details", true]]) {
      if (over) await press(page, tab)
      await until("the link", link, 3000)
      await hit(page, "Open file")
      await shows(page, "The ferry sails at six.", 2000)
      same(Boolean(await control(page, "Maximize dialog (M)")), over, "whether it is over the page")
      await shot(page, `file-${tab.toLowerCase()}`)
      await page.key("Escape")
      await until("the file to close", async () => !(await seen(page, "The ferry sails at six.")), 2000)
      await inTask(page, "TDW-005")
    }
  },
  "answers a question, sends its message again and finds it in the history": async (open, server, shot) => {
    const page = await open({ query: "?project=TDW&view=inbox" })
    await shows(page, "Keep the price it was sold at")
    await press(page, "Keep the price it was sold at")
    await shows(page, "1 answer ready", 1000)
    const kept = () => page.evaluate("localStorage.getItem('vstack-board.inbox-drafts')")
    assert((await kept())?.includes("keep"), "the draft is kept", await kept())
    await press(page, "Send")
    await shows(page, "1 answer saved, not delivered", 3000)
    const [sent] = posts(server)
    same([sent.path, JSON.parse(sent.body)], ["/api/answers", { answers: [{ question: "01M7H0JBEGKFHSADG282SQE0E7", option: "keep" }] }], "the answer")
    await shot(page, "not-delivered")
    server.rules["/api/messages/message-1/retry"] = () => [500, { error: "T3 is still not running" }]
    await press(page, "Notify again")
    await shows(page, "T3 is still not running", 2000)
    delete server.rules["/api/messages/message-1/retry"]
    await press(page, "Notify again")
    await until("the delivered answer to go", async () => !(await seen(page, "1 answer")), 3000)
    await press(page, "History")
    await until("the history", () => server.count("GET", "/api/questions?state=closed&project=TDW") === 1, 2000)
    await shows(page, "What happens to a booking", 2000)
    await shot(page, "history")
  },
  "a finger goes down a long Inbox to its end, whatever it lands on and whatever arrives": async (open, server, shot) => {
    longInbox(server)
    const page = await open({ ...PHONE, query: "?project=TDW&view=inbox", before: `(${followTop})()` })
    await shows(page, "Question 1:")
    await page.evaluate("window.follow()")
    const drag = async (x, rest) => {
      await page.touch("touchStart", [[x, 680]])
      for (let i = 1; i <= 8; i++) {
        await page.touch("touchMove", [[x, 680 - i * 50]])
        await sleep(i === 4 ? rest : 16)
      }
      await page.touch("touchEnd", [])
      await sleep(350)
    }
    const { inbox } = server.board
    let turns = 0
    for (; turns < 40; turns++) {
      // The words of a card, its buttons and the edge of the page; now and then the finger stops on its way.
      await drag([195, 60, 5][turns % 3], turns % 4 === 3 ? 400 : 16)
      if (turns % 3 === 0 && turns < 13) inbox.questions.push(longQuestion(40 + turns, 1))
      if (turns % 3 === 1 && turns < 13) inbox.questions.push(longQuestion(62 + 4 * turns, 23))
      if (turns === 5) Object.assign(inbox.questions[1], { state: "answered", answer: { text: "Yes" }, message: "elsewhere", closedAt: new Date().toISOString() })
      server.touch(server.task("TDW-005"))
      if (turns === 4) await shot(page, "inbox-half-way")
      if (turns > 7 && await page.evaluate("mainArea().scrollTop >= mainArea().scrollHeight - mainArea().clientHeight - 1")) break
    }
    await page.settle(1500)
    same(await page.evaluate("window.backs"), [], "the times that it went back")
    same(await page.evaluate("[mainArea().scrollHeight, mainArea().scrollWidth]"), await page.evaluate("[mainArea().firstChild, mainArea()].map((own, i) => i ? own.clientWidth : Math.round(parseFloat(own.style.height)))"), "how long and wide the page is for the finger")
    assert(turns < 40, "it reaches the end", turns)
    await shot(page, "inbox-end")
  },
  "a question stays under the eye when another arrives before it or a finger touches it": async (open, server, shot) => {
    longInbox(server)
    const page = await open({ ...PHONE, query: "?project=TDW&view=inbox" })
    await shows(page, "Question 1:")
    await page.evaluate("mainArea().scrollTop = 3000")
    await page.settle(400)
    const place = () => page.evaluate("(own => own && [own.textContent, Math.round(own.getBoundingClientRect().top)])(wordsOf().find(own => /^Question/.test(own.textContent) && own.getBoundingClientRect().top > 60))")
    const before = await place(), tall = () => page.evaluate("mainArea().scrollHeight")
    await shot(page, "inbox-before")
    for (const [what, change] of [
      ["one arrives", () => server.board.inbox.questions.push(longQuestion(40, 1))],
      ["one is answered somewhere else", () => Object.assign(server.board.inbox.questions[0], { state: "answered", answer: { text: "Yes" }, message: "elsewhere", closedAt: new Date().toISOString() })],
    ]) {
      const was = await tall()
      change()
      await until(what, async () => (await tall()) !== was, 5000)
      await page.settle(300)
      same(await place(), before, `the question in view when ${what}`)
    }
    for (const y of [110, 400, 700]) {
      for (const x of [5, 60, 195]) {
        await page.touch("touchStart", [[x, y]])
        await sleep(700)
        same(await place(), before, `the question in view with a finger at ${x}, ${y}`)
        await page.touch("touchCancel", [])
      }
    }
    await shot(page, "inbox-after")
  },
  "refreshes telemetry": async (open, server, shot) => {
    const page = await open({ query: "?project=TDW&view=telemetry" })
    await shows(page, "Refresh")
    server.rules["/api/sync"] = () => [500, { error: "the sync is broken" }]
    await press(page, "Refresh")
    await shows(page, "the sync is broken", 3000).catch(() => shows(page, "The telemetry sync failed", 100))
    await shot(page, "sync-failed")
    delete server.rules["/api/sync"]
    await press(page, "Refresh")
    await until("the failure to go", async () => !(await seen(page, "The telemetry sync failed")) && !(await seen(page, "the sync is broken")), 3000)
    same(posts(server).map((own) => [own.path, own.body ?? ""]), [["/api/sync", ""], ["/api/sync", ""]], "the requests")
  },
  "a folder of the disk opens, has its address, and Back leaves it": async (open, server, shot) => {
    const GB = 2 ** 30, now = Date.now(), kinds = (gb) => [gb * GB, 0, 0, 0, 0, 0, 0, 0, 0]
    const tile = (path, gb, inside = []) => ({ is: "folder", path, from: 0, name: path.split("\\").at(-1), bytes: gb * GB, kinds: kinds(gb), count: 0, inside })
    const FOLDERS = { "C:\\": [tile("C:\\Harbour", 300, [tile("C:\\Harbour\\maps", 200), tile("C:\\Harbour\\tides", 100)]), tile("C:\\Ropes", 80)], "C:\\Harbour\\maps": [tile("C:\\Harbour\\maps\\quays", 150), tile("C:\\Harbour\\maps\\berths", 50)] }
    const disk = { on: false }
    const report = (folder) => ({
      disks: [{ name: "C", root: "C:\\" }], disk: "C", root: "C:\\", total: 500 * GB, free: 120 * GB, limit: 50 * GB, on: disk.on, running: disk.on, reading: null, failed: null,
      as_of: disk.on ? now : null, kinds: disk.on ? kinds(380) : [], folder: disk.on ? { path: folder, from: 0, bytes: 380 * GB, tiles: FOLDERS[folder] } : null,
      lately: "day", then: null, curve: [{ at: now, free: 120 * GB }], moved_since: null, moved: [],
    })
    server.rules["/api/disk"] = (_request, url) => [200, report(url.searchParams.get("folder") ?? "C:\\")]
    server.rules["/api/disk/watch"] = async (request) => {
      disk.on = JSON.parse(Buffer.concat(await request.toArray())).on
      return [200, report("C:\\")]
    }
    const page = await open({ query: "?project=TDW" })
    await shows(page, "Harbour map")
    await hit(page, "Disk")
    await reaches(page, "?project=TDW&view=disk")
    await shows(page, "See what fills this PC")
    await shot(page, "off")
    await hit(page, "Watch this PC")
    await hit(page, "maps, 200 GB")
    await reaches(page, "?project=TDW&view=disk&folder=C%3A%5CHarbour%5Cmaps")
    await until("what is in it", () => control(page, "quays, 150 GB"), 3000)
    await shot(page, "folder")
    await page.evaluate("history.back()")
    await reaches(page, "?project=TDW&view=disk")
    await until("the whole disk again", () => control(page, "Ropes, 80 GB"), 3000)
    await page.evaluate("history.forward()")
    await until("the folder again", () => control(page, "quays, 150 GB"), 3000)
    await page.evaluate("location.reload()")
    await sleep(500)
    await until("the folder after a reload", () => control(page, "quays, 150 GB"), 9000)
    await hit(page, "Stop watching")
    await shows(page, "See what fills this PC", 3000)
  },
  "little free space is said on every screen and on a phone, and leads to the folder and to the chat": async (open, server, shot) => {
    const GB = 2 ** 30, now = Date.now(), path = "C:\\Harbour\\maps"
    const low = {
      disk: "C", at: now, free: 24 * GB, limit: 50 * GB, lately: "hour", then: { at: now - 3.6e6, free: 62 * GB },
      grew: { path, bytes: 30 * GB, chat: { task: "TDW-006", title: "Draw the quays", href: "t3code://threads/here/quays", working: true } },
    }
    const disk = { low }
    const tile = (name, gb) => ({ is: "folder", path: `C:\\${name}`, from: 0, name, bytes: gb * GB, kinds: [gb * GB, 0, 0, 0, 0, 0, 0, 0, 0], count: 0, inside: [] })
    server.rules["/api/disk/low"] = () => [200, { low: disk.low, spare: disk.low ? null : 30 * GB }]
    server.rules["/api/disk"] = (_request, url) => [200, {
      disks: [{ name: "C", root: "C:\\" }], disk: "C", root: "C:\\", total: 500 * GB, free: 24 * GB, limit: 50 * GB, on: true, running: true, reading: null, failed: null, as_of: now,
      kinds: [380 * GB, 0, 0, 0, 0, 0, 0, 0, 0], folder: { path: url.searchParams.get("folder") ?? "C:\\", from: 0, bytes: 380 * GB, tiles: [tile("Harbour", 300), tile("Ropes", 80)] },
      lately: "hour", then: low.then, curve: [low.then, { at: now, free: 24 * GB }], moved_since: now - 3.6e6, moved: [{ path, bytes: 30 * GB }], low: disk.low,
    }]
    const look = async (page) => {
      await hide(page, true)
      await hide(page, false)
    }
    for (const [view, mark] of [[{}, "Disk, little space is free"], [PHONE, "Open navigation, little space is free"]]) {
      disk.low = low
      const page = await open({ query: "?project=TDW", ...view })
      await until("the mark over the tasks", () => control(page, mark), 9000)
      await shot(page, view.touch ? "tasks-phone" : "tasks")
      disk.low = null
      await look(page)
      await until("the mark to go", async () => !(await control(page, mark)), 3000)
      disk.low = low
      await look(page)
      await until("the mark again", () => control(page, mark), 3000)
      if (view.touch) await hit(page, mark)
      await hit(page, "Disk, little space is free")
      await shows(page, "C:\\Harbour\\maps grew 30 GB in that time. TDW-006 is working there, in the chat “Draw the quays”.")
      assert(await control(page, "Open in T3"), "the way to the chat")
      await shot(page, view.touch ? "disk-phone" : "disk")
      await hit(page, "Show the folder")
      await reaches(page, "?project=TDW&view=disk&folder=C%3A%5CHarbour%5Cmaps")
    }
  },
  "what can go is marked, asked and deleted, and says how it comes back, on a PC and on a phone": async (open, server, shot) => {
    const GB = 2 ** 30, now = Date.now()
    const thing = (id, group, name, place, why, back, gb) => ({ id, group, name, place, path: `C:\\Harbour\\${name}`, why, back, bytes: Math.round(gb * GB), count: 1 })
    const old = "Pushed, nothing unsaved, no open chat or task, still for 6 days"
    const things = () => [
      thing("a1", "agents", "tidewater-old", "Copy in .t3\\worktrees", old, "git worktree add", 13.3),
      thing("a2", "agents", "tidewater\\target", "Build output in Harbour", "Git ignores it, no program runs from it, still for 4 days", "the next build", 11.4),
      thing("a3", "agents", "berths-2f61", "Build cache in AppData", "Its folder is gone, still for 4 days", "", 9.8),
      thing("a4", "agents", "berths\\node_modules", "Packages in Harbour", "Its lock file stays, no program runs from it, still for 9 days", "pnpm install", 2.6),
      thing("t1", "temp", "Folders of finished tests", "214 things in Temp", "Still for 3 days or more, and no program runs from it", "", 18.4),
      thing("t2", "temp", "Crash reports", "112 things in Temp", "Still for 5 days or more, and no program runs from it", "", 3.1),
      thing("p1", "packages", "pnpm store", "AppData\\Local\\pnpm", "Copies of what is on the internet, and nobody is installing now", "pnpm install", 7.2),
      thing("p2", "packages", "NuGet packages", ".nuget\\packages", "Copies of what is on the internet, and nobody is installing now", "dotnet restore", 3.4),
    ]
    const film = { name: "tidewater-film", path: "C:\\copies\\tidewater-film", why: "alone", said: "3 things in it are nowhere else", bytes: Math.round(5.4 * GB), lones: 3, lone: [{ path: "out\\quay-final.mp4", is_folder: false, bytes: Math.round(1.2 * GB) }, { path: "drawings", is_folder: true, bytes: Math.round(0.6 * GB) }, { path: ".env", is_folder: false, bytes: 90 }] }
    const report = () => ({
      free: 312 * GB, looked_at: now, doing: null, failed: null, things: things(), asked: [], gone: [], latest: 0,
      kept: [{ group: "agents", why: "used", count: 23, bytes: 90 * GB }, { group: "agents", why: "commits", count: 52, bytes: 120 * GB }, { group: "agents", why: "unsaved", count: 88, bytes: 80 * GB }, { group: "agents", why: "alone", count: 1, bytes: 5 * GB }, { group: "temp", why: "recent", count: 310, bytes: 40 * GB }],
      copies: [film, { name: "tidewater-login", path: "C:\\copies\\tidewater-login", why: "used", said: "task TDW-006 is open", bytes: 9 * GB, lone: [], lones: 0 }],
    })
    const tile = (name, gb, kind) => ({ is: "folder", path: `C:\\${name}`, from: 0, name, bytes: gb * GB, kinds: Array.from({ length: 9 }, (_, i) => (i === kind ? gb * GB : 0)), count: 0, inside: [] })
    server.rules["/api/disk"] = () => [200, {
      disks: [{ name: "C", root: "C:\\" }], disk: "C", root: "C:\\", total: 1900 * GB, free: 312 * GB, limit: 50 * GB, on: true, running: true, reading: null, failed: null, as_of: Date.now() - 4000,
      kinds: [231, 88, 139, 74, 48, 420, 222, 94, 279].map((own) => own * GB), folder: { path: "C:\\", from: 0, bytes: 1595 * GB, tiles: [tile("Harbour", 900, 0), tile("Ropes", 400, 5), tile("Sails", 295, 8)] },
      lately: "day", then: { at: now - 8.64e7, free: 330 * GB }, curve: [{ at: now - 8.64e7, free: 330 * GB }, { at: now, free: 312 * GB }], moved_since: now - 8.64e7, moved: [{ path: "C:\\Harbour", bytes: 11 * GB }], low: null, safe: 69 * GB,
    }]
    const command = 'git --git-dir="C:\\Harbour\\.git" worktree add "C:\\copies\\tidewater-old" copy/tide'
    for (const view of [{}, PHONE]) for (const scheme of ["dark", "light"]) {
      const name = (what) => `${what}-${view.touch ? "phone" : "pc"}-${scheme}`
      const own = { now: report() }
      const sent = []
      server.rules["/api/disk/free"] = () => [200, own.now]
      server.rules["/api/disk/tools"] = () => [200, { programs: [], windows: [], opens: !view.touch }]
      server.rules["/api/disk/free/delete"] = async (request) => {
        sent.push(JSON.parse(Buffer.concat(await request.toArray())).ids)
        return [200, (own.now = { ...own.now, doing: { deleting: true, done: 1, total: 2, name: "berths-2f61" } })]
      }
      const page = await open({ query: "?project=TDW&view=disk", ...view, before: `localStorage.setItem('vstack-board.color-scheme', '${scheme}')` })
      const way = view.touch ? "Free up space, 69 GB is safe to delete" : "Free up space"
      await until("the way in", () => control(page, way), 9000)
      await shot(page, name("disk"))
      await hit(page, way)
      await reaches(page, "?project=TDW&view=disk&tab=free")
      await shows(page, "Safe to delete")
      if (view.touch) { await fitsFingers(page); await shot(page, name("groups")); await hit(page, "Left by agents") } else await hit(page, "Left by agents")
      await reaches(page, "?project=TDW&view=disk&tab=free-agents")
      await shows(page, "tidewater-film, 5.4 GB: 3 things in it are nowhere else")
      assert(!(await seen(page, "marked")), "nothing comes marked")
      await shot(page, name("agents"))
      await hit(page, "Mark tidewater-old, 13.3 GB")
      await hit(page, "Mark berths-2f61, 9.8 GB")
      await shows(page, "2 marked", 1000)
      await shot(page, name("marked"))
      await hit(page, "Delete 23.1 GB…")
      await shows(page, "Delete 2 folders?", 1000)
      same(await holder(page), "Cancel", "the keyboard is on the one that deletes nothing")
      await page.settle(400)
      await shot(page, name("confirm"))
      await hit(page, "Cancel")
      await sleep(200)
      same(sent, [], "nothing goes without a yes")
      await hit(page, "Delete 23.1 GB…")
      await until("the question", () => control(page, "Delete 23.1 GB"), 1000)
      await page.settle(300)
      const { x, y } = await page.evaluate("(() => { const own = document.querySelector('[aria-label=\"Delete 23.1 GB\"]').getBoundingClientRect(); return { x: own.left + own.width / 2, y: own.top + own.height / 2 } })()")
      await page.click(x, y)
      await shows(page, "Deleting 2 of 2: berths-2f61", 3000)
      same(sent, [["a1", "a3"]], "what was sent")
      await shot(page, name("deleting"))
      const gone = (thing, more) => ({ at: Date.now(), group: "agents", name: thing.name, path: thing.path, bytes: thing.bytes, count: 1, back: "", stayed: "", ...more })
      const [first, stays, second] = things()
      own.now = { ...own.now, doing: null, things: [stays, things()[3], ...things().slice(4)], latest: 2, gone: [gone(second, { bytes: 0, count: 0, stayed: "somebody is using it now" }), gone(first, { back: command })] }
      await shows(page, "1 deleted, 13.3 GB freed, 1 stayed", 4000)
      await shot(page, name("result"))
      await hit(page, "See what was deleted")
      await reaches(page, "?project=TDW&view=disk&tab=free-deleted")
      await shows(page, "It stayed: somebody is using it now", 1000)
      assert(await control(page, "Copy what brings tidewater-old back"), "its command can be copied")
      await shot(page, name("deleted"))
      await page.evaluate("history.back()")
      await reaches(page, "?project=TDW&view=disk&tab=free-agents")
      own.now = { ...own.now, asked: ["t1", "p1"] }
      await hide(page, true)
      await hide(page, false)
      await shows(page, "An agent asks to delete 2 things, 25.6 GB", 3000)
      await shot(page, name("asked"))
      assert(!(await seen(page, "marked")), "what an agent asks for is not marked")
      await hit(page, "Mark them")
      await shows(page, "2 marked", 1000)
      same(sent.length, 1, "and nothing went")
    }
  },
  "what may be needed is looked at first, one of the same files stays, and what is nowhere else comes out of its copy": async (open, server, shot) => {
    const GB = 2 ** 30, now = Date.now()
    const thing = (id, group, name, place, why, note, gb, more) => ({ id, group, name, place, path: `C:\\Harbour\\${id}\\${name}`, why, note, back: "", bytes: Math.round(gb * GB), count: 1, warns: false, same: "", ...more })
    const twin = (id, name, place, why, gb, same) => thing(id, "duplicates", name, place, why, "", gb, { same })
    const look = [
      thing("d1", "downloads", "quay-studio-setup.exe", "Installer", "Downloaded 5 months ago", "Quay Studio is already on this PC", 2.9),
      thing("d2", "downloads", "winter-scan.iso", "Disc image", "Downloaded 8 months ago", "", 2.1),
      thing("d3", "downloads", "berth-photos.zip", "Compressed", "Downloaded 4 months ago", "Beside it there is a folder berth-photos", 1.4),
      twin("s1", "quay-scan.zip", "Users\\sam\\Documents\\scans", "Changed 6 months ago", 4.9, "scan"),
      twin("s2", "quay-scan.zip", "Users\\sam\\Desktop\\to send", "Changed 4 months ago", 4.9, "scan"),
      twin("s3", "harbour-talk-raw.mov", "Users\\sam\\Videos\\talks", "Changed 5 months ago", 2.4, "talk"),
      twin("s4", "harbour-talk-raw.mov", "Users\\sam\\Desktop\\to send", "Changed 4 months ago", 2.4, "talk"),
      twin("s5", "harbour-talk-raw.mov", "Code\\quay\\assets", "In the project Quay", 2.4, "talk"),
      thing("f1", "frames", "quay\\renders\\shot-04", "1,440 images, 0001.png to 1440.png", "shot-04.mp4 near it has as many frames", "No file in quay names this folder", 12.6),
      thing("f2", "frames", "quay\\renders\\shot-07", "2,160 images, 0001.png to 2160.png", "No video near it has as many frames", "No file in quay names this folder", 9.1),
      thing("f3", "frames", "tidewater\\plates\\harbour", "600 images, 001.png to 600.png", "tidewater\\film.blood names this folder", "Something may be made from it: without it, it cannot be made again", 6.7, { warns: true }),
      thing("l1", "loose", "2026-11-08-tide-simulator", "In .t3\\scratch", "No chat, project or program uses it, still for 19 days", "41 videos and a .env inside", 14.2, { warns: true }),
      thing("l2", "loose", "C:\\b24", "Right in the disk", "No chat, project or program uses it, still for 5 days", "60,392 files, most of them builds", 10.9),
    ]
    const film = { name: "quay-film", path: "C:\\copies\\quay-film", why: "alone", said: "2 things in it are nowhere else", bytes: Math.round(5.4 * GB), lones: 2, lone: [{ path: "out", is_folder: true, bytes: GB }, { path: ".env", is_folder: false, bytes: 90 }] }
    const report = () => ({
      free: 312 * GB, looked_at: now, doing: null, failed: null, asked: [], gone: [], latest: 0, copies: [film], look, lifted: null, huge: [], huge_unread: false, bin: [],
      things: [{ ...thing("a1", "agents", "tidewater-old", "Copy in .t3\\worktrees", "Pushed, nothing unsaved, still for 6 days", "", 13.3), back: "git worktree add" }],
      kept: [{ group: "agents", why: "alone", count: 1, bytes: 5 * GB }, { group: "downloads", why: "recent", count: 47, bytes: 12 * GB }, { group: "downloads", why: "small", count: 271, bytes: GB }, { group: "loose", why: "used", count: 4, bytes: 153 * GB }, { group: "loose", why: "recent", count: 5, bytes: 15 * GB }],
    })
    for (const view of [{}, PHONE]) for (const scheme of ["dark", "light"]) {
      const name = (what) => `look-${what}-${view.touch ? "phone" : "pc"}-${scheme}`
      const own = { now: report() }
      const sent = []
      server.rules["/api/disk/free"] = () => [200, own.now]
      server.rules["/api/disk/free/bin"] = async (request) => {
        sent.push(JSON.parse(Buffer.concat(await request.toArray())).ids)
        return [200, (own.now = { ...own.now, doing: { deleting: true, to_bin: true, done: 0, total: 2, name: "quay-scan.zip" } })]
      }
      server.rules["/api/disk/free/lift"] = async (request) => {
        sent.push(JSON.parse(Buffer.concat(await request.toArray())).copy)
        return [200, (own.now = { ...own.now, doing: { deleting: true, lifts: true, done: 0, total: 1, name: "quay-film" } })]
      }
      const page = await open({ query: "?project=TDW&view=disk&tab=free", ...view, before: `localStorage.setItem('vstack-board.color-scheme', '${scheme}')` })
      const to = async (group, tab) => {
        if (view.touch && (await control(page, "Back to Free up space"))) await hit(page, "Back to Free up space")
        await until(`the group ${group}`, () => control(page, `${group}, `), 9000)
        await hit(page, `${group}, `)
        await reaches(page, `?project=TDW&view=disk&tab=${tab}`)
      }
      await shows(page, "Look first")
      if (view.touch) { await fitsFingers(page); await shot(page, name("groups")) }
      await to("Old downloads", "free-downloads")
      await shows(page, view.touch ? "Installer. Downloaded 5 months ago" : "Quay Studio is already on this PC")
      await shot(page, name("downloads"))
      await to("Render frames", "free-frames")
      await shows(page, "Something may be made from it")
      await shot(page, name("frames"))
      await to("Loose folders", "free-loose")
      await shows(page, "41 videos and a .env inside")
      await shot(page, name("loose"))
      await to("Duplicates", "free-duplicates")
      await shows(page, "3 the same, 2.4 GB each")
      assert(!(await seen(page, "marked")), "nothing comes marked")
      await shot(page, name("duplicates"))
      await hit(page, "Mark the one in Users\\\\sam\\\\Desktop\\\\to send")
      await until("the other one to stay", () => control(page, "The one in Users\\\\sam\\\\Documents\\\\scans stays"), 1000)
      await hit(page, "Mark the one in Code\\\\quay\\\\assets")
      await shows(page, "2 marked", 1000)
      await shot(page, name("marked"))
      await hit(page, "Move to the bin…")
      await shows(page, "Move 2 files to the Recycle Bin?", 1000)
      same(await holder(page), "Cancel", "the keyboard is on the one that moves nothing")
      await page.settle(400)
      await shot(page, name("confirm"))
      same(sent, [], "nothing goes without a yes")
      const { x, y } = await page.evaluate("(() => { const own = document.querySelector('[aria-label=\"Move to the bin\"]').getBoundingClientRect(); return { x: own.left + own.width / 2, y: own.top + own.height / 2 } })()")
      await page.click(x, y)
      await shows(page, "Moving 1 of 2 to the Recycle Bin", 3000)
      same(sent, [["s2", "s5"]], "what was sent")
      own.now = { ...own.now, doing: null, look: look.filter((one) => !one.id.startsWith("s")), latest: 2, gone: [["quay-scan.zip", 4.9], ["harbour-talk-raw.mov", 2.4]].map(([name, gb]) => ({ at: Date.now(), group: "duplicates", name, path: `C:\\Harbour\\${name}`, bytes: Math.round(gb * GB), count: 1, back: "", stayed: "" })) }
      await shows(page, "2 moved to the Recycle Bin, 7.3 GB", 4000)
      await hit(page, "Close")
      await to("Left by agents", "free-agents")
      await shows(page, "quay-film, 5.4 GB")
      await shot(page, name("copy"))
      await hit(page, "Move what is only in quay-film out of it")
      await shows(page, "Move 2 things out of quay-film?", 1000)
      await page.settle(400)
      await shot(page, name("lift"))
      await hit(page, "Move out")
      await shows(page, "Moving things out of quay-film", 3000)
      same(sent[1], film.path, "the copy that was sent")
      own.now = { ...own.now, doing: null, latest: 0, copies: [], kept: own.now.kept.filter((one) => one.group !== "agents"), lifted: { at: Date.now(), name: "quay-film", to: "C:\\Users\\sam\\Moved out of copies\\quay-film", count: 2, free: true } }
      await shows(page, "2 things moved out of quay-film", 4000)
      await shot(page, name("lifted"))
    }
  },
  "huge files go to the bin and the bin is emptied, each after its own question, on a PC and on a phone": async (open, server, shot) => {
    const GB = 2 ** 30, now = Date.now(), day = 8.64e7
    const thing = (id, group, name, place, gb, days, why = "") => ({ id, group, name, place, path: `C:\\Users\\sam\\${place}\\${name}`, why, back: "", bytes: Math.round(gb * GB), count: 1, at: now - days * day })
    const huge = () => [
      thing("h1", "huge", "model-32b.gguf", "Code\\models", 21.7, 120),
      thing("h2", "huge", "holiday-2026-raw.mov", "Videos", 14.2, 150),
      thing("h3", "huge", "windows-image.iso", "Downloads", 7.9, 240),
      thing("h4", "huge", "screen-recording-12.mp4", "Videos", 6.4, 21),
    ]
    const bin = () => [
      thing("b1", "bin", "old-quay-take.mov", "Videos", 9.1, 3),
      thing("b2", "bin", "berths-export", "Documents", 6.6, 12, "Folder"),
      thing("b3", "bin", "phone-backup.zip", "Documents", 0.6, 40),
    ]
    const report = () => ({ free: 312 * GB, looked_at: now, doing: null, failed: null, things: [], kept: [], copies: [], asked: [], gone: [], latest: 0, huge: huge(), huge_unread: false, bin: bin() })
    server.rules["/api/disk"] = () => [200, {
      disks: [{ name: "C", root: "C:\\" }], disk: "C", root: "C:\\", total: 1900 * GB, free: 312 * GB, limit: 50 * GB, on: true, running: true, reading: null, failed: null, as_of: Date.now() - 4000,
      kinds: [231, 88, 139, 74, 48, 420, 222, 94, 279].map((own) => own * GB), folder: { path: "C:\\", from: 0, bytes: 1595 * GB, tiles: [] },
      lately: "day", then: { at: now - day, free: 330 * GB }, curve: [{ at: now - day, free: 330 * GB }, { at: now, free: 312 * GB }], moved_since: now - day, moved: [], low: null, safe: 0,
    }]
    for (const view of [{}, PHONE]) for (const scheme of ["dark", "light"]) {
      const name = (what) => `${what}-${view.touch ? "phone" : "pc"}-${scheme}`
      const own = { now: report() }
      const sent = []
      server.rules["/api/disk/free"] = () => [200, own.now]
      for (const way of ["bin", "empty"]) server.rules[`/api/disk/free/${way}`] = async (request) => {
        sent.push([way, JSON.parse(Buffer.concat(await request.toArray())).ids])
        return [200, (own.now = { ...own.now, doing: { deleting: true, done: 0, total: 1, name: "windows-image.iso", to_bin: way === "bin" } })]
      }
      const page = await open({ query: "?project=TDW&view=disk&tab=free", ...view, before: `localStorage.setItem('vstack-board.color-scheme', '${scheme}')` })
      await shows(page, "Look first")
      await shot(page, name("look-groups"))
      await hit(page, "Huge files, 50.2 GB")
      await reaches(page, "?project=TDW&view=disk&tab=free-huge")
      await shows(page, "windows-image.iso")
      assert(!(await seen(page, "marked")), "nothing comes marked")
      await shot(page, name("huge"))
      await hit(page, "Mark windows-image.iso, 7.9 GB")
      await shows(page, view.touch ? "Free once you empty the bin" : "7.9 GB, free once you empty the Recycle Bin", 1000)
      await shot(page, name("huge-marked"))
      await hit(page, "Move to the bin…")
      await shows(page, "Move 1 file to the Recycle Bin?", 1000)
      same(await holder(page), "Cancel", "the keyboard is on the one that moves nothing")
      await page.settle(400)
      await shot(page, name("huge-confirm"))
      await hit(page, "Cancel")
      await sleep(200)
      same(sent, [], "nothing goes without a yes")
      await hit(page, "Move to the bin…")
      await hit(page, "Move to the bin")
      await shows(page, "Moving 1 of 1 to the Recycle Bin: windows-image.iso", 3000)
      same(sent, [["bin", ["h3"]]], "what was sent")
      const gone = { at: now, group: "huge", name: "windows-image.iso", path: huge()[2].path, bytes: huge()[2].bytes, count: 1, back: "", stayed: "" }
      own.now = { ...report(), huge: huge().filter((one) => one.id !== "h3"), bin: [...bin(), { ...huge()[2], id: "b4", group: "bin", at: now }], gone: [gone], latest: 1 }
      await shows(page, "1 moved to the Recycle Bin, 7.9 GB", 4000)
      await shot(page, name("huge-moved"))
      if (view.touch) await hit(page, "Back to Free up space")
      await hit(page, "Recycle Bin, 24.2 GB")
      await reaches(page, "?project=TDW&view=disk&tab=free-bin")
      await shows(page, "berths-export")
      await shot(page, name("bin"))
      await hit(page, "Empty the bin…")
      await shows(page, "Empty the Recycle Bin?", 1000)
      same(await holder(page), "Cancel", "the keyboard is on the one that deletes nothing")
      await page.settle(400)
      await shot(page, name("bin-confirm"))
      await hit(page, "Empty the bin")
      await until("what was sent", () => sent.length === 2, 3000)
      same(sent[1], ["empty", ["b1", "b2", "b3", "b4"]], "what was seen in it")
      own.now = { ...report(), huge: huge().filter((one) => one.id !== "h3"), bin: [], gone: [{ at: now, group: "bin", name: "Recycle Bin", path: "", bytes: Math.round(24.2 * GB), count: 4, back: "", stayed: "" }], latest: 1 }
      await shows(page, "Recycle Bin emptied, 24.2 GB freed", 4000)
      await shows(page, "The Recycle Bin is empty", 1000)
      await shot(page, name("bin-emptied"))
    }
  },
  "programs open only their uninstaller, an open browser keeps its cache, and a phone opens nothing": async (open, server, shot) => {
    const GB = 2 ** 30, now = Date.now(), day = 8.64e7
    const app = (id, name, place, back, gb, why = "It is closed") => ({ id, group: "apps", name, place, path: `C:\\Harbour\\${name}`, why, back, bytes: Math.round(gb * GB), count: 3 })
    const game = (id, name, gb, used_at) => ({ id, is: "steam", name, bytes: Math.round(gb * GB), used_at })
    const program = (id, name, gb) => ({ id, is: "program", name, bytes: gb && Math.round(gb * GB), used_at: null })
    const report = {
      free: 312 * GB, looked_at: now, doing: null, failed: null, asked: [], gone: [], latest: 0, copies: [],
      things: [app("app-shaders", "Graphics card", "Shaders of DirectX and NVIDIA", "with each game, which starts slower once", 4.8, "No Steam game is open"), app("app-edge", "Edge", "Pages and images", "as you browse", 2.9), app("app-discord", "Discord", "Pictures and videos of chats", "as you use it", 1.7)],
      kept: [{ group: "apps", why: "used", count: 1, bytes: 2 * GB, names: ["Chrome"] }],
    }
    const programs = [game("g1", "Winds of Harbor", 226, now - day), game("g2", "Night Courier", 72.1, now - 214 * day), game("g3", "Old Signal", 18.7, null), program("p1", "Graphics driver", 13), program("p2", "Video editor", 6.3), program("p3", "Kite", null)]
    const windows = [{ is: "downloads", bytes: Math.round(7.1 * GB) }, { is: "parts", bytes: null }, { is: "previous", bytes: 0 }]
    server.rules["/api/disk"] = () => [200, {
      disks: [{ name: "C", root: "C:\\" }], disk: "C", root: "C:\\", total: 1900 * GB, free: 312 * GB, limit: 50 * GB, on: true, running: true, reading: null, failed: null, as_of: now,
      kinds: [500 * GB, 0, 0, 0, 0, 0, 0, 0, 0], folder: { path: "C:\\", from: 0, bytes: 500 * GB, tiles: [{ is: "folder", path: "C:\\Harbour", from: 0, name: "Harbour", bytes: 500 * GB, kinds: [500 * GB, 0, 0, 0, 0, 0, 0, 0, 0], count: 0, inside: [] }] },
      lately: "day", then: null, curve: [{ at: now, free: 312 * GB }], moved_since: null, moved: [], low: null, safe: 9 * GB,
    }]
    server.rules["/api/disk/free"] = () => [200, report]
    for (const view of [{}, PHONE]) for (const scheme of ["dark", "light"]) {
      const name = (what) => `${what}-${view.touch ? "phone" : "pc"}-${scheme}`, before = posts(server).length
      const own = { programs, windows, opens: !view.touch }
      const sent = []
      server.rules["/api/disk/tools"] = () => [200, own]
      server.rules["/api/disk/tools/uninstall"] = async (request) => { sent.push(JSON.parse(Buffer.concat(await request.toArray())).id); return [200, own] }
      server.rules["/api/disk/tools/storage"] = () => { sent.push("storage"); return [200, own] }
      const go = (tab) => open({ query: `?project=TDW&view=disk&tab=${tab}`, ...view, before: `localStorage.setItem('vstack-board.color-scheme', '${scheme}')` })
      const apps = await go("free-apps")
      await shows(apps, "Chrome stays, 2 GB")
      await shows(apps, "It is open. Close it and look again.")
      assert(!(await control(apps, "Mark Chrome, 2 GB")), "an open browser cannot be marked")
      assert(await control(apps, "Mark Edge, 2.9 GB"), "a closed one can")
      await shot(apps, name("apps"))
      if (view.touch) { const groups = await go("free"); await shows(groups, "With its own tool"); await fitsFingers(groups); await shot(groups, name("tool-groups")) }
      const page = await go("free-programs")
      await shows(page, "Winds of Harbor")
      for (const words of ["Played yesterday", "—", "226 GB"]) await shows(page, words, 1000)
      await shot(page, name("programs"))
      if (view.touch) {
        assert(!(await control(page, "Uninstall Winds of Harbor")), "a phone has nothing to open")
        const update = await go("free-windows")
        await shows(update, "Updates already downloaded")
        assert(!(await control(update, "Open the storage settings of Windows")), "nor Windows")
        await shot(update, name("windows"))
        same(posts(server).length, before, "a phone asks for nothing")
        continue
      }
      await hit(page, "Uninstall Night Courier")
      await shows(page, "Uninstall Night Courier?", 1000)
      same(await holder(page), "Cancel", "the keyboard is on the one that opens nothing")
      await page.settle(400)
      await shot(page, name("uninstall"))
      await hit(page, "Cancel")
      await sleep(200)
      same(sent, [], "nothing opens without a yes")
      await hit(page, "Uninstall Night Courier")
      await until("the question", () => control(page, "Open its uninstaller"), 1000)
      await page.settle(300)
      await hit(page, "Open its uninstaller")
      await shows(page, "Its uninstaller was opened", 2000)
      same(sent, ["g2"], "what was sent")
      await shot(page, name("opened"))
      await hit(page, "Windows Update, 7.1 GB")
      await reaches(page, "?project=TDW&view=disk&tab=free-windows")
      await shows(page, "Only an administrator can measure them")
      await shot(page, name("windows"))
      await hit(page, "Open the storage settings of Windows")
      await until("Windows to be asked", () => sent.length === 2, 2000)
      same(sent, ["g2", "storage"], "what was sent")
    }
  },
  "space that goes fast is said on a screen and on a phone while there is enough, and leads to the folder": async (open, server, shot) => {
    const GB = 2 ** 30, now = Date.now(), path = "C:\\Harbour\\maps"
    const low = {
      disk: "C", at: now, free: 120 * GB, limit: 50 * GB, fast: true, lately: "hour", then: { at: now - 3.6e6, free: 146 * GB },
      grew: { path, bytes: 24 * GB, chat: { task: "TDW-006", title: "Draw the quays", href: "t3code://threads/here/quays", working: true } },
    }
    server.rules["/api/disk/low"] = () => [200, { low, spare: 70 * GB, fell: 26 * GB }]
    server.rules["/api/disk"] = (_request, url) => [200, {
      disks: [{ name: "C", root: "C:\\" }], disk: "C", root: "C:\\", total: 500 * GB, free: 120 * GB, limit: 50 * GB, on: true, running: true, reading: null, failed: null, as_of: now, kinds: [380 * GB, 0, 0, 0, 0, 0, 0, 0, 0],
      folder: { path: url.searchParams.get("folder") ?? "C:\\", from: 0, bytes: 380 * GB, tiles: [{ is: "folder", path: "C:\\Harbour", from: 0, name: "Harbour", bytes: 380 * GB, kinds: [380 * GB, 0, 0, 0, 0, 0, 0, 0, 0], count: 0, inside: [] }] },
      lately: "hour", then: low.then, curve: [low.then, { at: now, free: 120 * GB }], moved_since: now - 3.6e6, moved: [{ path, bytes: 24 * GB }], low,
    }]
    for (const [view, mark] of [[{}, "Disk, space goes fast"], [PHONE, "Open navigation, space goes fast"]]) {
      const page = await open({ query: "?project=TDW", ...view })
      await until("the mark over the tasks", () => control(page, mark), 9000)
      if (view.touch) await hit(page, mark)
      await hit(page, "Disk, space goes fast")
      await shows(page, "C:\\Harbour\\maps grew 24 GB in that time. TDW-006 is working there, in the chat “Draw the quays”.")
      assert(!(await seen(page, "Warns under")), "it does not speak of the limit")
      await shot(page, view.touch ? "disk-fast-phone" : "disk-fast")
      await hit(page, "Show the folder")
      await reaches(page, "?project=TDW&view=disk&folder=C%3A%5CHarbour%5Cmaps")
    }
  },
  "the environments of a project have their tabs in the address, and a port changes hands": async (open, server, shot) => {
    const project = inventProject(server)
    const page = await open()
    await shows(page, "Harbour map")
    await hit(page, "Environments")
    await reaches(page, "?project=TDW&view=environments")
    await shows(page, "http://fix-tide-table.localhost:4360")
    await shot(page, "worktrees")
    await hit(page, "Give port 3000 to TDW-005")
    await shows(page, "TDW-006 restarts on a port of its own", 1000)
    same(await holder(page), "Cancel", "the keyboard is in the question")
    await page.key("Escape", { vk: 27 })
    same(await holder(page), "Give port 3000 to TDW-005", "and back where it was")
    await hit(page, "Give port 3000 to TDW-005")
    await hit(page, "Give it to TDW-005")
    await until("the port of TDW-005", () => control(page, "Take port 3000 from TDW-005"), 3000)
    same(project.holder, "t5", "who has the port")
    await hit(page, "Take port 3000 from TDW-005")
    await hit(page, "Take it")
    await until("a port of nobody", async () => project.holder === null && !(await control(page, "Take port 3000")), 3000)
    await hit(page, "Shared .env")
    await reaches(page, "?project=TDW&view=environments&tab=shared")
    await hit(page, "How it starts")
    await reaches(page, "?project=TDW&view=environments&tab=start")
    await page.evaluate("history.back()")
    await reaches(page, "?project=TDW&view=environments&tab=shared")
    await shows(page, "DATABASE_URL", 1000)
    await page.evaluate("location.reload()")
    await sleep(500)
    await shows(page, "DATABASE_URL")
    await hit(page, "Worktrees")
    await hit(page, "Open TDW-005")
    await inTask(page, "TDW-005")
    await page.evaluate("history.back()")
    await reaches(page, "?project=TDW&view=environments")
  },
  "an app starts once its commands are accepted, and stops": async (open, server, shot) => {
    const project = inventProject(server)
    project.accepted = false
    const page = await open({ query: "?project=TDW&view=environments" })
    await hit(page, "Start fix/tide-table")
    await shows(page, "apps/api · dev: bun --watch", 3000)
    await shot(page, "commands")
    assert(!project.accepted, "nothing runs before it is accepted")
    await hit(page, "Accept and start")
    await until("its app", () => control(page, "Open the app of fix/tide-table"), 9000)
    await hit(page, "Stop fix/tide-table")
    await until("the app to stop", () => control(page, "Start fix/tide-table"), 3000)
  },
  "how the app starts is corrected with the mouse and the keyboard": async (open, server, shot) => {
    const project = inventProject(server)
    const page = await open({ query: "?project=TDW&view=environments&tab=start" })
    await hit(page, "Edit api")
    await hit(page, "Its port goes in")
    await hit(page, "A variable you name")
    await shows(page, "Variable", 1000)
    await hit(page, "Save")
    await shows(page, "A variable has only letters", 1000)
    await say(page, "API_PORT")
    await page.key("Enter", { vk: 13, text: "\r" })
    await shows(page, "The variable API_PORT", 3000)
    same(project.settings.parts.find((own) => own.name === "api"), { name: "api", portEnv: "API_PORT" }, "only what changes is written")
    await hit(page, "Move web up")
    await until("the new order", () => project.settings.order?.join() === "web,api", 3000)
    same(await holder(page), "Move web down", "the keyboard goes with the part")
    await page.key("Enter", { vk: 13, text: "\r" })
    await until("the old order", () => project.settings.order?.join() === "api,web", 3000)
    await hit(page, "Edit api")
    await hit(page, "Use what VeinStack found")
    await shows(page, "The variable PORT", 3000)
    await hit(page, "Add a step")
    await say(page, "bun run seed")
    await shot(page, "step")
    await hit(page, "Add it")
    await until("the step", () => project.settings.prepare?.some((own) => own.command === "bun run seed"), 3000)
    await shows(page, "bun run seed", 3000)
  },
  "a project where nothing was found is written by hand": async (open, server, shot) => {
    const project = inventProject(server, { parts: [], install: null, settings: {} })
    const page = await open({ query: "?project=TDW&view=environments&tab=start" })
    await shows(page, "VeinStack found no app here")
    await shot(page, "nothing")
    await hit(page, "Add a part")
    await say(page, "site")
    await tab(page)
    await say(page, "web")
    await tab(page)
    await say(page, "npm start")
    await page.key("Enter", { vk: 13, text: "\r" })
    await until("the part", () => control(page, "Edit site"), 3000)
    same(project.settings.parts, [{ name: "site", kind: "web", folder: "web", command: "npm start" }], "what is written")
  },
  "a key of the shared .env reaches every worktree": async (open, server, shot) => {
    const project = inventProject(server)
    const page = await open({ query: "?project=TDW&view=environments&tab=shared" })
    await shows(page, "VITE_API_URL")
    await hit(page, "Add a key")
    await shot(page, "key")
    await say(page, "PUBLIC_URL")
    await tab(page)
    await say(page, "{url:web}")
    await hit(page, "Add it")
    await shows(page, "PUBLIC_URL", 3000)
    assert(project.shared[0].keys.some((own) => own.key === "PUBLIC_URL"), "it is in the first file")
    same(project.changes, [{ file: "apps/web/.env", key: "PUBLIC_URL", scope: "all", action: "set", value: "{url:web}" }], "for all of them")
  },
  "a phone sees the environments and changes nothing": async (open, server, shot) => {
    inventProject(server, { phone: true })
    const page = await open({ ...PHONE, query: "?project=TDW&view=environments" })
    await shows(page, "Running since")
    // One of the tabs is called Start.
    const buttons = async () => (await page.evaluate("[...document.querySelectorAll('button[aria-label]')].filter(own => !own.hasAttribute('aria-pressed') && !own.hasAttribute('aria-selected')).map(own => own.ariaLabel)")).filter((name) => /^(Give|Take|Start|Stop|Edit|Add|Move|Show)\b/.test(name))
    same(await buttons(), [], "what changes something")
    await shot(page, "worktrees-phone")
    await tap(page, ".env")
    await shows(page, "DATABASE_URL", 3000)
    same(await buttons(), [], "nor in the shared keys")
    await tap(page, "Start")
    await shows(page, "bun run dev", 3000)
    same(await buttons(), [], "nor in how it starts")
    same(await page.evaluate("[...document.querySelectorAll('button[aria-label]')].map(own => [own.ariaLabel, own.getBoundingClientRect()]).filter(([, box]) => box.width > 0 && box.top > 60 && box.height < 44).map(([name]) => name)"), [], "what is small for a finger")
  },
  "a log of 1 MB arrives in parts and never holds the page, which asks for nothing out of view": async (open, server, shot) => {
    const text = (i) => `${String(i).padStart(6, "0")} GET /berths?harbour=north&page=${i} 200 in ${i % 90} ms`
    const lines = [], base = "/api/tasks/TDW-005", now = Date.now()
    for (let size = 0; size < 1_000_000; size += text(0).length) lines.push({ app: lines.length % 3 ? "web" : "api", stderr: false, text: text(lines.length) })
    const part = (name) => ({ name, kind: "web", state: "ready", command: "bun run dev", port: 4310, url: "http://tdw-005.localhost:4310/" })
    const run = { task: "TDW-005", run: "R1", app: "tidewater", kind: "web", state: "ready", worktree: "C:/work/one", url: part("web").url, sharedUrl: null, shareProblem: null, forPhone: false, outdated: false, changedKeys: [], startedAt: now - 9000, readyAt: now, endedAt: null, reason: null, tail: [], parts: [part("web"), part("api")] }
    const app = { name: "tidewater", kind: "web", fingerprint: "f", accepted: true, acceptedBefore: null, prepare: [], parts: [], missing: [], phoneProblem: null }
    server.rules[`${base}/try`] = () => [200, { task: "TDW-005", state: "ready", worktree: "C:/work/one", name: "tdw-005", problem: null, app, run, mayStart: true, mayAccept: true }]
    server.rules["/api/try"] = () => [200, { runs: [run] }]
    server.rules[`${base}/try/log`] = (_request, url) => {
      const from = Number(url.searchParams.get("from")), next = Math.min(lines.length, from + 800)
      return [200, { run: "R1", from, next, lines: lines.slice(from, next), more: next < lines.length, dropped: false }]
    }
    const watch = "window.__long = []; new PerformanceObserver(list => { for (const own of list.getEntries()) window.__long.push(Math.round(own.duration)) }).observe({ type: 'longtask', buffered: true })"
    const page = await open({ query: "?project=TDW&task=TDW-005", before: watch })
    await shows(page, "Try it")
    await page.evaluate("new Promise(done => setTimeout(() => { const until = performance.now() + 90; while (performance.now() < until); setTimeout(done, 100) }))")
    assert(await page.evaluate("Math.max(0, ...window.__long)") >= 90, "a wait is noticed")
    // A machine four times slower than this one.
    await page.call("Emulation.setCPUThrottlingRate", { rate: 4 })
    await page.evaluate("window.__long = []")
    const began = Date.now()
    await press(page, "Try it")
    await shows(page, text(lines.length - 1).slice(0, 6), 20000)
    const took = Date.now() - began, arriving = await page.evaluate("Math.max(0, ...window.__long)")
    await shot(page, "try-log")
    await page.evaluate("window.__long = []")
    for (let i = 0; i < 20; i++) {
      lines.push({ app: "web", stderr: false, text: text(lines.length) })
      await page.wheel(1000, 700, 0, i % 2 ? 900 : -900)
      await page.settle(60)
    }
    const moving = await page.evaluate("Math.max(0, ...window.__long)")
    console.log(`     ${lines.length} lines in ${took} ms; the page was busy ${arriving} ms at most as they came and ${moving} ms as they moved, with a slow processor`)
    await page.call("Emulation.setCPUThrottlingRate", { rate: 1 })
    assert(arriving < 400 && moving < 400, "the page waits for its log", [arriving, moving])
    const asked = () => server.heard.filter((own) => /\/try/.test(own.path)).length
    await hide(page, true)
    await sleep(300)
    const before = asked()
    await sleep(3500)
    same(asked(), before, "nothing while hidden")
    await hide(page, false)
    await until("the app as soon as it is seen", () => asked() > before, 1500)
    await press(page, "Details")
    await sleep(300)
    const away = asked()
    await sleep(3500)
    same(asked(), away, "nothing from another tab")
  },
  "says the time as it passes, in the person's zone": async (open, server) => {
    const page = await open({ query: "?project=TDW&view=inbox", before: `window.__ahead = Date.parse('2026-12-24T12:00:00Z') - Date.now(); const real = Date.now; Date.now = () => real() + window.__ahead` })
    await shows(page, "Asked ")
    const asked = () => page.evaluate("wordsOf().map(node => node.textContent).filter(text => text.startsWith('Asked '))")
    const first = await asked()
    server.rules["/api/board"] = () => [500, { error: "away" }]
    await page.evaluate("window.__ahead += 2 * 86_400_000")
    await until("the texts to move on", async () => JSON.stringify(await asked()) !== JSON.stringify(first), 6500)
  },
  "the address follows the page, with Back and Forward": async (open, server) => {
    const page = await open({ query: "?project=TDW&view=table&repo=x&look=1#here" })
    await shows(page, "Harbour map")
    const at = () => page.evaluate("location.search + location.hash")
    const reaches = (wanted) => until(`the address ${wanted}`, async () => (await at()) === wanted, 2000).catch(async (error) => { throw Error(`${error.message}, it is ${await at()}`) })
    const steps = () => page.evaluate("history.length")
    const first = await steps()
    same(await at(), "?project=TDW&view=table&look=1#here", "a repository means nothing outside Git, and what is not the page's stays")
    assert(await seen(page, "Attempts"), "the table")
    await press(page, "Backlog")
    await reaches("?project=TDW&view=backlog&look=1#here")
    await press(page, "Inbox")
    await reaches("?project=TDW&view=inbox&look=1#here")
    same((await steps()) - first, 2, "two steps")
    await page.evaluate("history.back()")
    await reaches("?project=TDW&view=backlog&look=1#here")
    await shows(page, "TDW-013", 1000)
    await page.evaluate("history.back()")
    await reaches("?project=TDW&view=table&look=1#here")
    await page.evaluate("history.go(2)")
    await reaches("?project=TDW&view=inbox&look=1#here")
    await until("no more tasks", async () => !(await seen(page, "TDW-013")), 1000)
    await press(page, "Tasks")
    await reaches("?project=TDW&view=table&look=1#here")
    const reads = () => server.heard.filter((own) => own.method === "GET").map((own) => own.path).at(-1)
    await press(page, "Tidewater")
    await press(page, "All projects")
    await reaches("?view=table&look=1#here")
    await until("the board of every project", () => reads() === "/api/board?changes=1", 1000)
    await page.evaluate("history.back()")
    await until("the board of the project again", () => reads() === "/api/board?changes=1&project=TDW", 1000)
    await page.evaluate("location.reload()")
    await sleep(500)
    await shows(page, "TDW-010")
    same(await at(), "?project=TDW&view=table&look=1#here", "the same after a reload")
    const odd = await open({ query: "?view=liquid&task=TDW-005" })
    await shows(odd, "Harbour map")
    same(await odd.evaluate("history.length"), first, "an address nobody knows is corrected without a step")
  },
}

await runCases(CASES, async () => {
  const server = await boardServer(folder)
  return { url: server.url, extra: [server], close: () => server.stop() }
})
