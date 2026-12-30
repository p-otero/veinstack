// node --no-warnings src/web/check/repositories.mjs VSTACK_EXE [--port N] [--shots FOLDER] : one app whose API and page are in two repositories,
// against the real program: what an agent proposes, the branch that a person picks, and two tasks at once. Everything is invented, with a home
// and ports of its own, and nothing is installed.
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { request } from "node:http"
import { tmpdir } from "node:os"
import { delimiter, dirname, join, resolve } from "node:path"
import { fakeTailscale } from "./fake-tailscale.ts"
import { start, stopAll } from "../../board/fixtures/servers.mjs"
import { launch, sleep, until } from "./browser.mjs"
import { assert, helpers, hit, option, press, same, seen } from "./person.mjs"

const exe = resolve(process.argv[2]), port = Number(option("--port") ?? 4897), shots = option("--shots")
const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-repos-"))), tailscale = fakeTailscale()
const home = join(dir, "home"), back = join(dir, "harbour-api"), front = join(dir, "harbour-web")
if (shots) mkdirSync(shots, { recursive: true })
const put = (root, files) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
}
put(dir, { "home/config.yaml": "serve:\n  autoStart: false\n", "local/.keep": "", "pi/.keep": "", "bin/gh.cmd": "@exit /b 1\r\n" })
const env = {
  ...process.env, ...tailscale.env, VSTACK_HOME: home, LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "nobody.sqlite"), VSTACK_PI_SESSIONS: join(dir, "pi"),
  VSTACK_T3_CLI: join(dir, "bin/gh.cmd"), VSTACK_OFFLINE: "1", VSTACK_DOCKER_CLI: join(dir, "no-docker.exe"), PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH}`,
}
delete env.PORT
const git = (cwd, ...args) => execFileSync("git", ["-c", "core.autocrlf=false", "-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", ...args], { cwd, env, encoding: "utf8" }).trim()
const vstack = (cwd, args, input) => {
  const ran = spawnSync(exe, args, { cwd, env, encoding: "utf8", input })
  return { code: ran.status, out: ran.stdout, err: ran.stderr }
}
const told = (cwd, ...args) => {
  const ran = vstack(cwd, [...args, "--json"])
  assert(ran.code === 0, `vstack ${args.join(" ")}`, ran.err)
  return JSON.parse(ran.out)
}
const send = (to, method, path, headers, body) => new Promise((done, failed) => {
  const sent = request({ host: "127.0.0.1", port: to, method, path, headers }, (response) => {
    const chunks = []
    response.on("data", (chunk) => chunks.push(chunk)).on("end", () => {
      const text = Buffer.concat(chunks).toString()
      done({ status: response.statusCode, text, json: /json/.test(response.headers["content-type"]) ? JSON.parse(text) : null })
    })
  })
  sent.on("error", failed).end(body)
})
let token = ""
const seat = { host: `localhost:${port}`, origin: `http://localhost:${port}` }
const get = (path) => send(port, "GET", path, seat)
const post = (path, body) => send(port, "POST", path, { ...seat, "x-vstack-board-token": token, "content-type": "application/json" }, JSON.stringify(body))
const good = async (asked, what) => {
  const answer = await asked
  assert(answer.status === 200, what, [answer.status, answer.text])
  return answer.json
}
const app = (key) => good(get(`/api/tasks/${key}/try`), "the app")
const settled = (key, other = "") => until(`${key} to be ready`, async () => {
  const { run } = await app(key)
  assert(!run || run.run === other || !["failed", "ended", "stopped"].includes(run.state), `${key} ended`, run)
  return run?.state === "ready" && run.run !== other && run
}, 60_000)
const visit = (url, path = "/") => send(Number(new URL(url).port), "GET", path, { host: new URL(url).host })
const shows = (page, words, ms = 9000) => until(`"${words}" to show`, () => seen(page, words), ms)
const DARK = { before: helpers, media: { "prefers-color-scheme": "dark" }, scale: 2 }, PHONE = { ...DARK, width: 390, height: 844, touch: true, scale: 3 }
let chrome = null
/** The same view on a desktop and on a phone. */
const picture = async (name, query, words, doing) => {
  if (!shots || !chrome) return
  for (const [kind, how] of [["desktop", DARK], ["phone", PHONE]]) {
    const page = await chrome.open(`http://localhost:${port}/${query}`, how)
    await shows(page, words)
    await doing?.(page, kind)
    await page.settle(500)
    await page.shot(join(shots, `${name}-${kind}-dark.png`))
    await page.close()
  }
}

const API = `import { createServer } from "node:http"
console.log("api: the key is " + process.env.KEY)
createServer((request, response) => {
  response.setHeader("access-control-allow-origin", process.env.CORS_ORIGIN ?? "")
  response.setHeader("access-control-allow-credentials", "true")
  if (request.url === "/login") response.setHeader("set-cookie", "session=" + process.env.KEY)
  response.setHeader("content-type", "application/json")
  response.end(JSON.stringify({ key: process.env.KEY, cookie: request.headers.cookie ?? "" }))
}).listen(process.env.PORT ?? 3001, "127.0.0.1")
`
const page = (title) => `import { createServer } from "node:http"
const api = process.env.VITE_API_URL
console.log("web: ${title} asks " + api)
createServer((request, response) => {
  if (request.url === "/who") return response.end(JSON.stringify({ api, key: process.env.KEY, cookie: request.headers.cookie ?? "" }))
  response.setHeader("content-type", "text/html")
  response.end("<title>${title}</title><h1>…</h1><script>fetch('" + api + "/login', { credentials: 'include' }).then(() => fetch('" + api + "/', { credentials: 'include' })).then(r => r.json()).then(async own => { const mine = await (await fetch('/who')).text(); document.querySelector('h1').textContent = own.cookie + ' | ' + mine })</script>")
}).listen(process.env.PORT ?? 3000, "127.0.0.1")
`
const PROPOSED = `try:
  parts:
  - {name: web, kind: web, repository: harbour-web, command: node --env-file-if-exists=.env.local server.js}
  - {name: api, kind: api, repository: harbour-api, command: node --env-file-if-exists=.env index.js}
  order: [api, web]
  database: none
`

try {
  put(back, { ".gitignore": ".env\n", "package.json": JSON.stringify({ name: "api", private: true, type: "module", scripts: { dev: "node --env-file-if-exists=.env index.js" } }), "index.js": API })
  put(front, { ".gitignore": ".env.local\n", "package.json": JSON.stringify({ name: "web", private: true, type: "module", scripts: { dev: "node --env-file-if-exists=.env.local server.js" } }), "server.js": page("Berths") })
  for (const root of [back, front]) {
    git(root, "init", "-q", "-b", "main")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "A harbour")
  }
  git(front, "checkout", "-q", "-b", "feat/tides")
  put(front, { "server.js": page("Tides") })
  git(front, "commit", "-qam", "Tides")
  git(front, "checkout", "-q", "main")
  put(back, { ".env": "KEY=back-key\nCORS_ORIGIN=http://localhost:3000\nPORT=3001\n" })
  put(front, { ".env.local": "KEY=front-key\nVITE_API_URL=http://localhost:3001\n" })
  const common = readFileSync(join(front, ".env.local"), "utf8")
  told(back, "init", "--name", "Harbour", "--prefix", "HA")
  told(back, "project", "repo", "add", front, "--name", "harbour-web")
  for (const [key, name] of [["HA-001", "berths"], ["HA-002", "quays"]]) {
    git(back, "worktree", "add", "-q", "-b", `feat/${name}`, join(dir, `wt/${name}-api`))
    told(back, "task", "add", "--title", `The ${name} of the harbour`, "--goal", "g", "--acceptance", "it works", "--authorization", "{}")
    told(back, "attempt", "start", key, "--kind", "implementation", "--mechanism", "direct", "--provider", "codex", "--model", "some", "--override", "--reason", "a check")
    told(back, "attempt", "update", `${key}-A1`, "--worktree", join(dir, `wt/${name}-api`), "--branch", `feat/${name}`)
  }
  git(front, "worktree", "add", "-q", "-b", "feat/quays", join(dir, "wt/quays-web"))
  put(join(dir, "wt/quays-web"), { "server.js": page("Quays") })
  told(back, "attempt", "update", "HA-002-A1", "--repo", "harbour-web", "--worktree", join(dir, "wt/quays-web"), "--branch", "feat/quays")

  const wrong = vstack(back, ["try", "setup", "--propose", "-"], PROPOSED.replace("harbour-web", "harbour-wbe"))
  assert(wrong.code !== 0 && wrong.err.includes("harbour-api, harbour-web"), "a repository that is not there is refused with those that are", wrong)
  const proposed = vstack(back, ["try", "setup", "--propose", "-"], PROPOSED)
  assert(proposed.code === 0 && proposed.out.includes("harbour-web"), "an agent proposes it", proposed)
  await start(exe, ["serve", "--port", String(port)], { cwd: dir, env })
  token = /"token":"([^"]+)"/.exec((await get("/")).text)[1]
  chrome = await launch("chrome")
  assert(chrome, "Chrome is on this machine")
  await picture("1-proposal", "?project=HA&view=environments&tab=start", "harbour-web")
  const setup = await good(get("/api/environments/app?project=HA"), "how it starts")
  same(setup.proposal.parts.map((part) => [part.name, part.folder]), [["api", "."], ["web", "harbour-web: ."]], "the parts of the proposal")
  await good(post("/api/environments/proposal/accept?project=HA", { seen: setup.proposal.seen }), "the proposal is accepted")
  console.log("ok   an agent proposes the parts of two repositories, and the person accepts them")

  const offered = await app("HA-001")
  same(offered.app.parts.map((part) => part.name), ["api", "web"], "the API goes before the page")
  same(offered.repositories.map((own) => [own.name, own.from, own.mayPick]), [["harbour-api", "task", false], ["harbour-web", "main", true]], "from where each one starts")
  const first = await chrome.open(`http://localhost:${port}/?project=HA&task=HA-001&tab=try`, { before: helpers })
  if (!offered.app.accepted) { await shows(first, "Accept what this app runs"); await picture("2-accept", "?project=HA&task=HA-001&tab=try", "Accept what this app runs"); await hit(first, "Accept and start") } else await hit(first, "Start")
  const run = await settled("HA-001")
  const [api, web] = run.parts
  same([new URL(api.url).hostname, new URL(web.url).hostname, Math.floor(web.port / 10)], ["ha-001.localhost", "ha-001.localhost", Math.floor(api.port / 10)], "one name and one block of ports")
  same(JSON.parse((await visit(web.url, "/who")).text), { api: `http://ha-001.localhost:${api.port}`, key: "front-key", cookie: "" }, "the page has its own .env and the address of the API")
  same((await visit(api.url)).json.key, "back-key", "the API has its own")
  const wanted = (run) => `document.querySelector('h1')?.textContent === ${JSON.stringify(`session=back-key | ${JSON.stringify({ api: `http://${new URL(run.url).hostname}:${run.parts[0].port}`, key: "front-key", cookie: "session=back-key" })}`)}`
  const berths = await chrome.open(run.url, { ready: wanted(run) })
  same(await berths.evaluate("document.title"), "Berths", "the page of the main checkout")
  same(readFileSync(join(front, ".env.local"), "utf8"), common, "the files of the main checkout stay as they are")
  await picture("3-running", "?project=HA&task=HA-001&tab=try", "Running")
  console.log("ok   the API of the task and the page of the main checkout start together, and the session reaches both")

  await shows(first, "Running")
  await hit(first, "harbour-web starts from")
  await shows(first, "feat/tides")
  await picture("4-branches", "?project=HA&task=HA-001&tab=try", "Running", async (own) => { await hit(own, "harbour-web starts from"); await shows(own, "feat/tides") })
  await press(first, "feat/tides")
  await shows(first, "Running from another place")
  same((await app("HA-001")).run.run, run.run, "picking a branch starts nothing again")
  await picture("5-moved", "?project=HA&task=HA-001&tab=try", "Running from another place")
  await hit(first, "Restart")
  const again = await settled("HA-001", run.run)
  same([again.parts[0].port, again.parts[1].port], [api.port, web.port], "the ports stay")
  const tides = await chrome.open(again.url, { ready: wanted(again) })
  same(await tides.evaluate("document.title"), "Tides", "the page of the branch")
  same(git(front, "rev-parse", "--abbrev-ref", "HEAD"), "main", "the main checkout stays in its branch")
  await picture("6-branch", "?project=HA&task=HA-001&tab=try", "Running")
  console.log("ok   the person picks a branch for the repository that the task did not change")

  await good(post("/api/tasks/HA-002/try/start", {}), "the other task starts")
  const both = await settled("HA-002")
  same(new Set([...again.parts, ...both.parts].map((part) => part.port)).size, 4, "four ports")
  const quays = await chrome.open(both.url, { ready: wanted(both).replace("ha-001", "ha-002") })
  same(await quays.evaluate("document.title"), "Quays", "the page of its own worktree")
  const log = vstack(dir, ["try", "logs", "HA-002"]).out
  assert(log.includes("the key is") && log.includes("Quays asks http://ha-002.localhost"), "the log has both parts", log)
  const human = vstack(back, ["try", "HA-002", "--no-open"]).out
  assert(human.includes("web (harbour-web): ready at http://ha-002.localhost"), "the terminal says the repository of each part", human)
  console.log("ok   two tasks at once, one of them with work in both repositories")

  vstack(dir, ["try", "stop", "HA-001"])
  const main = vstack(back, ["try", "HA-001", "--from", "harbour-web=", "--no-open"])
  assert(main.code === 0, "--from starts it", main)
  const { from, branch } = (await app("HA-001")).repositories[1]
  same([from, branch], ["main", "main"], "--from goes back to the main checkout")
  same(vstack(back, ["try", "HA-001", "--from", "harbour-web=gone"]).code === 0, false, "a branch that is not there is refused")
  await settled("HA-001")
  await good(post("/api/environments/app/save?project=HA", { settings: { ...(await good(get("/api/environments/app?project=HA"), "how it starts")).settings, repositories: { "harbour-web": { branch: "feat/tides" } } } }), "the usual branch")
  await picture("7-how-it-starts", "?project=HA&view=environments&tab=start", "Its repositories", async (own, kind) => { if (kind === "phone") await own.wheel(195, 500, 0, 420) })
  console.log("ok   from the terminal, and the branch that every task starts from")
} catch (error) {
  console.log(`FAIL ${error.stack.split("\n").slice(0, 6).join("\n")}`)
  process.exitCode = 1
} finally {
  await chrome?.close()
  for (const run of (() => { try { return told(dir, "try", "status").runs } catch { return [] } })()) {
    if (["preparing", "starting", "ready"].includes(run.state)) vstack(dir, ["try", "stop", run.task])
  }
  await stopAll()
  const kept = process.exitCode && process.argv.includes("--keep")
  if (kept) console.log(dir)
  for (const folder of kept ? [] : [dir, tailscale.dir]) {
    for (let i = 0; i < 40 && existsSync(folder); i++) {
      try { rmSync(folder, { recursive: true, force: true }) } catch { await sleep(250) }
    }
    if (existsSync(folder)) console.log(`left: ${folder}`)
  }
}
