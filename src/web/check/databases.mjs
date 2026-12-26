// node --no-warnings src/web/check/databases.mjs VSTACK_EXE [--docker [ENGINE]] [--part NAME] [--shots FOLDER] [--keep] : the
// databases of the tasks against the real program, with an invented harbour, a fake Tailscale and a home and ports of its own.
// By itself it uses SQLite and a fake Docker with an engine that nobody has heard of. With --docker it uses the Docker of this
// computer and Postgres, MariaDB, MySQL and MongoDB, one after another, or only ENGINE: everything it makes there has the label
// `vstack-probe`, it asks only for what has it, and deletes it at the end.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs"
import { request } from "node:http"
import { tmpdir } from "node:os"
import { basename, delimiter, dirname, join, resolve } from "node:path"
import { fakeTailscale, OWNER_LOGIN, TAILNET_HOST } from "./fake-tailscale.ts"
import { launch, sleep, until } from "./browser.mjs"
import * as invented from "./harbour.mjs"
import { assert, helpers, hit, option, same, seen } from "./person.mjs"

const { fakeShared, FAKE_IMAGE, fill, freePort, PROBE, put, readText, realClients, realDocker, realShared, REAL_ENGINES, sqliteShared } = invented
const exe = resolve(process.argv[2]), shots = option("--shots"), only = option("--part")
if (shots) mkdirSync(shots, { recursive: true })

const LAYERS = { "changes/0014_berth_layers.txt": "layer pontoon", "changes/0015_layer_order.txt": "" }
const TASKS = [
  ["TDW-001", "Harbour map with berth layers", "The map tells free, taken and closed berths apart. Press a free one to book it.", "feat/harbour-map-layers", LAYERS],
  ["TDW-002", "Hold a berth for late arrivals", "Whoever arrives late keeps the berth until midnight.", "feat/late-arrivals", { "late.txt": "late\n" }],
  ["TDW-003", "Waiting list for full weekends", "Whoever finds no berth joins a list and gets a message when one is free.", "feat/waiting-list", { "changes/0014_waiting.txt": "waiting on" }],
]
const LAYER = "layer pontoon", WAITING = "waiting on"
const AGENT = { CLAUDECODE: "1" }

/** Homes that run at once would give the same ports to their worktrees: each one finds those of the others taken by a worktree. */
const PORTS = { first: 4310, from: 5500, each: 60 }
let homes = 0
const portsTaken = (dir) => {
  const until = PORTS.from + homes++ * PORTS.each, folder = join(dir, "elsewhere")
  const ports = Array.from({ length: (until - PORTS.first) / 10 }, (_, i) => ({ part: `p${i}`, port: PORTS.first + i * 10 }))
  return { "elsewhere/.keep": "", "home/environments/index.json": JSON.stringify({ environments: [{ id: "0123456789abcdef", name: "elsewhere", worktree: folder, main: folder, project: "OTH", task: null, branch: null, ports, fixed: [], at: 0 }] }) }
}

/** One home, one project and one shared database, and everything a story needs to use them. */
const walk = async ({ name, shared: sharedOf, files, card, values, act }) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-db-"))), tailscale = fakeTailscale(), port = await freePort()
  const home = join(dir, "home"), shop = join(dir, "tidewater"), tree = (key) => join(dir, "wt", key.toLowerCase())
  put(dir, { "home/config.yaml": "serve:\n  autoStart: false\n", "local/.keep": "", "pi/.keep": "", "bin/gh.cmd": "@exit /b 1\r\n", "tidewater/.keep": "", ...portsTaken(dir) })
  const base = await sharedOf(dir, shop), ok = (what) => console.log(`ok   ${name}: ${what}`)
  const env = {
    ...process.env, ...tailscale.env, VSTACK_HOME: home, LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "nobody.sqlite"), VSTACK_PI_SESSIONS: join(dir, "pi"),
    VSTACK_T3_CLI: join(dir, "bin/gh.cmd"), VSTACK_OFFLINE: "1", NPM_CONFIG_UPDATE_NOTIFIER: "false", PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH}`,
    VSTACK_DOCKER_CLI: join(dir, "no-docker.exe"), ...base.env,
  }
  if (base.docker) delete env.VSTACK_DOCKER_CLI
  for (const one of ["PORT", "DATABASE_URL"]) delete env[one]
  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", ...args], { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  const said = []
  const vstack = (cwd, args, { input = "", more = {} } = {}) => {
    const ran = spawnSync(exe, args, { cwd, env: { ...env, ...more }, encoding: "utf8", input })
    said.push(ran.stdout, ran.stderr)
    return ran
  }
  const told = (cwd, args, options) => {
    const ran = vstack(cwd, [...args, "--json"], options)
    assert(ran.status === 0, `vstack ${args.join(" ")}`, ran.stderr)
    return JSON.parse(ran.stdout)
  }
  /** What a terminal refuses, and some of its words. */
  const denied = (cwd, args, words, options) => {
    const ran = vstack(cwd, [...args, "--json"], options)
    assert(ran.status !== 0 && (ran.stdout + ran.stderr).includes(words), `vstack ${args.join(" ")} is refused: ${words}`, [ran.status, ran.stdout, ran.stderr])
    return ran.stdout + ran.stderr
  }
  const far = `${TAILNET_HOST}:${port}`
  const seats = { here: { host: `localhost:${port}`, origin: `http://localhost:${port}` }, phone: { host: far, origin: `http://${far}`, "tailscale-user-login": OWNER_LOGIN } }
  let token = "", server = null, chrome = null
  const send = (to, method, path, headers, body) => new Promise((done, failed) => {
    const sent = request({ host: "127.0.0.1", port: to, method, path, headers, agent: false }, (response) => {
      const chunks = []
      response.on("data", (chunk) => chunks.push(chunk)).on("end", () => {
        const text = Buffer.concat(chunks).toString()
        said.push(text)
        done({ status: response.statusCode, text, json: /json/.test(response.headers["content-type"]) ? JSON.parse(text) : null })
      })
    })
    sent.on("error", failed).end(body)
  })
  const get = (path, seat = "here") => send(port, "GET", path, seats[seat])
  const post = (path, body, seat = "here") => send(port, "POST", path, { ...seats[seat], "x-vstack-board-token": token, "content-type": "application/json" }, JSON.stringify(body))
  /** The same from a program that an agent runs, which VeinStack tells by its variables. */
  const asAgent = (path, body) => {
    const script = `fetch("http://localhost:${port}${path}", { method: "POST", headers: ${JSON.stringify({ origin: seats.here.origin, "x-vstack-board-token": token, "content-type": "application/json" })}, body: ${JSON.stringify(JSON.stringify(body))} }).then(async (answer) => console.log(await answer.text()))`
    return new Promise((done) => {
      const child = spawn(process.execPath, ["-e", script], { env: { ...env, ...AGENT }, stdio: ["ignore", "pipe", "inherit"] })
      let out = ""
      child.stdout.on("data", (data) => { out += data })
      child.on("exit", () => { said.push(out); done(JSON.parse(out)) })
    })
  }
  const good = async (asked, what) => {
    const answer = await asked
    assert(answer.status === 200, what, [answer.status, answer.text])
    return answer.json
  }
  const view = (key) => good(get(`/api/tasks/${key}/try`), "the app")
  const starts = (key, body, seat) => good(post(`/api/tasks/${key}/try/start`, body, seat), `a start of ${key}`)
  const refused = async (key, body, code, seat) => same((await post(`/api/tasks/${key}/try/start`, body, seat)).json?.code, code, `${key} with ${JSON.stringify(body)}`)
  const stop = (key) => good(post(`/api/tasks/${key}/try/stop`, {}), "a stop")
  const answer = async (key, choice, more = {}) => {
    const { app } = await view(key)
    return { ...(app.accepted ? {} : { accept: app.fingerprint }), database: { choice, seen: app.database.seen, fresh: false, far: null, ...more } }
  }
  const settled = (key, state = "ready") => until(`${key} to be ${state}`, async () => {
    const { run } = await view(key)
    assert(!run || run.state === state || !["ready", "failed", "ended", "stopped"].includes(run.state), `${key} ended`, run)
    return run?.state === state && run
  }, 120_000)
  const app = async (key) => {
    const { url } = await settled(key), at = new URL(url)
    return (await send(Number(at.port), "GET", "/", { host: at.host })).json
  }
  const phoneOn = () => {
    put(home, { "serve/server.json": JSON.stringify({ port, pid: 0, version: "0.0.0" }) })
    return good(post("/api/phone/on", {}), "the way in from the phone")
  }
  const logOf = async (key) => (await good(get(`/api/tasks/${key}/try/log?from=0`), "the log")).lines.map((line) => line.text)
  const serve = async () => {
    server = spawn(exe, ["serve", "--port", String(port)], { cwd: dir, env, stdio: ["ignore", "ignore", "inherit"] })
    const page = await until("the board to answer", () => get("/").catch(() => null), 20_000)
    token = /"token":"([^"]+)"/.exec(page.text)[1]
  }
  const endServer = () => new Promise((done) => { if (!server || server.exitCode !== null || server.signalCode) return done(); server.once("exit", done); server.kill() })

  /** The words of the database a folder leads to: the shared one, or that of a task through `vstack run`. */
  const sharedWords = (...words) => JSON.parse(execFileSync(process.execPath, ["--no-warnings", "--env-file=.env", "add.mjs", ...words], { cwd: shop, env, encoding: "utf8" }))
  const ownWords = (key, ...words) => {
    const ran = vstack(tree(key), ["run", "--", process.execPath, "--no-warnings", "--env-file-if-exists=.env", "add.mjs", ...words])
    assert(ran.status === 0, `vstack run in ${key}`, [ran.stdout, ran.stderr])
    return JSON.parse(ran.stdout.trim().split(/\r?\n/).at(-1))
  }
  const own = (key, more) => told(tree(key), ["db"], { more })
  const container = (own) => base.all().containers.find((one) => one.name === own)

  /** The page of a task, or that of the environments, in both sizes; a picture of each, light and dark, with `--shots`. */
  const pages = []
  const visit = async (key, tab = "try") => {
    chrome ??= await launch("chrome")
    if (!chrome) throw Error("this check needs Chrome")
    for (const { page } of pages.splice(0)) await page.close()
    for (const [size, options] of [["desk", { width: 1440, height: 900, scale: 1 }], ["phone", { width: 390, height: 844, scale: 2, touch: true }]]) {
      pages.push({ size, page: await chrome.open(`http://localhost:${port}/?project=TDW${key ? `&task=${key}&tab=${tab}` : "&view=environments"}`, { ...options, before: helpers }) })
    }
    return pages[0].page
  }
  const shows = (page, words, ms = 9000) => until(`"${words}" to show`, () => seen(page, words), ms)
  const picture = async (file, words) => {
    for (const { size, page } of pages) {
      await shows(page, words)
      if (!shots) continue
      for (const look of ["light", "dark"]) {
        await page.media({ "prefers-color-scheme": look })
        await page.settle(250)
        await page.shot(join(shots, `${name.replace(/\W+/g, "-")}-${size}-${file}-${look}.png`))
      }
      await page.media({})
    }
  }
  /** On both pages, so that the pictures say the same. */
  const pick = async (label) => { for (const { page } of pages) await hit(page, label) }
  /** Starts it on the page, and waits for the new run: the one before, which ended, is still there for a moment. */
  const startOn = async (page, key, label) => {
    const before = (await view(key)).run?.run
    await hit(page, label)
    await until(`${key} to start again`, async () => (await view(key)).run?.run !== before, 20_000)
  }
  const removeTree = async (key) => {
    // Windows takes a moment to let go of the folder of a program that ended.
    await until("the folder to be free", () => { try { rmSync(tree(key), { recursive: true, force: true }); return true } catch { return false } })
    git(shop, "worktree", "prune")
  }

  try {
    put(shop, files(base.engine))
    git(shop, "init", "-q", "-b", "main")
    git(shop, "add", "-A")
    git(shop, "commit", "-qm", "A harbour")
    put(shop, { ".env": values(base) })
    if (base.make) {
      await base.make()
      await fill(base, shop, env)
    }
    told(shop, ["init", "--name", "Tidewater", "--prefix", "TDW"])
    put(home, { "projects/TDW.yaml": `try:\n  parts:\n    - name: web\n      kind: web\n      folder: .\n      command: node --env-file-if-exists=.env app.mjs\n${card(base)}` })
    for (const [key, title, goal, branch, more] of TASKS) {
      git(shop, "worktree", "add", "-q", "-b", branch, tree(key))
      put(tree(key), more)
      git(tree(key), "add", "-A")
      git(tree(key), "commit", "-qm", title)
      told(shop, ["task", "add", "--title", title, "--goal", goal, "--ui", "--acceptance", "Berths are easy to press on a phone", "--acceptance", "The legend follows the zoom level", "--authorization", "{}"])
      told(shop, ["attempt", "start", key, "--kind", "implementation", "--mechanism", "direct", "--provider", "codex", "--model", "some", "--override", "--reason", "a check"])
      told(shop, ["attempt", "update", `${key}-A1`, "--worktree", tree(key), "--branch", branch])
    }
    await act({
      base, dir, home, shop, tree, env, git, vstack, told, denied, ok, get, post, asAgent, good, view, starts, refused, stop, answer, settled, app, phoneOn, logOf, serve, endServer, server: () => server,
      sharedWords, ownWords, own, container, pages, visit, shows, picture, pick, startOn, removeTree, asksServer: send,
    })
    for (const { page } of pages) same(page.errors, [], "errors of the page")
    if (base.secret) {
      const forms = [base.secret, encodeURIComponent(base.secret), ...madeUp(home)]
      const leak = (text) => forms.some((secret) => text.includes(secret))
      assert(!said.some(leak), "a password is in an answer or in what a terminal says", said.find(leak)?.slice(0, 300))
      const kept = readdirSync(home, { recursive: true }).map((one) => join(home, one)).filter((one) => statSync(one).isFile() && !one.replaceAll("\\", "/").includes("/environments/"))
      same(kept.filter((one) => leak(readFileSync(one, "latin1"))), [], "a password in the logs or the store")
      if (base.log) assert(!leak(readText(base.log)), "a password is in an order to Docker")
      ok("no password is in an answer, a log, a terminal or an order")
    }
  } catch (error) {
    console.log(`FAIL ${name}: ${error.stack.split("\n").slice(0, 6).join("\n")}`)
    if (shots) for (const { size, page } of pages) await page.shot(join(shots, `fail-${name.replace(/\W+/g, "-")}-${size}.png`)).catch(() => {})
    process.exitCode = 1
  } finally {
    await chrome?.close()
    const keep = process.exitCode && process.argv.includes("--keep")
    if (keep) console.log(dir)
    for (const [key] of TASKS) vstack(shop, ["try", "stop", key])
    await endServer()
    if (base.docker) {
      for (const [key] of TASKS) rmSync(tree(key), { recursive: true, force: true })
      vstack(shop, ["try", "status"])
    }
    await base.close()
    if (!keep) {
      for (const folder of [dir, tailscale.dir]) {
        for (let i = 0; i < 40 && existsSync(folder); i++) {
          try { rmSync(folder, { recursive: true, force: true }) } catch { await sleep(250) }
        }
        if (existsSync(folder)) console.log(`left: ${folder}`)
      }
    }
  }
}
/** The passwords that VeinStack made up for servers that are like a remote one. */
const madeUp = (home) => [...readText(join(home, "environments/databases.json")).matchAll(/"password":\s*"([0-9a-f]{32})"/g)].map((one) => one[1])

/** A project whose card has a command that migrates and the folder of its migrations. */
const withCommand = async ({ base, shop, tree, vstack, told, ok, get, good, view, starts, refused, stop, answer, settled, startOn, app, logOf, visit, shows, picture, pick, phoneOn, serve, sharedWords, own, container, removeTree }) => {
  let page = null
  const inDocker = base.engine !== "sqlite"
  const quiet = vstack(tree("TDW-003"), ["attempt", "report", "TDW-003-A1", "--kind", "result", "--check", "1=seen", "--check", "2=seen"], { input: "The waiting list is there." })
  assert(quiet.status === 0 && quiet.stderr.includes("--migrations"), "whoever reports without saying so is told", quiet.stderr)
  const loud = vstack(tree("TDW-001"), ["attempt", "report", "TDW-001-A1", "--kind", "result", "--check", "1=seen", "--check", "2=seen", "--migrations", "0014_berth_layers, 0015_layer_order"], { input: "The map now tells free, taken and closed berths apart. Press a free one to book it." })
  same([loud.status, loud.stderr.includes("migrations")], [0, false], "and who says so is not")
  for (const key of ["TDW-001", "TDW-003"]) {
    told(shop, ["task", "check", key, "--item", "2", "--result", "pass", "--evidence", "A test"])
    told(shop, ["attempt", "finish", `${key}-A1`, "--status", "succeeded", "--override", "--reason", "somebody has to look at it"])
  }

  await serve()
  const brought = async (key) => { const own = await good(get(`/api/tasks/${key}/migrations`), "its migrations"); return [own.migrations.map((one) => one.name), own.marked, own.delivered] }
  same(await brought("TDW-001"), [["0014_berth_layers", "0015_layer_order"], true, true], "the review of one that says so")
  same(await brought("TDW-003"), [["0014_waiting"], null, true], "of one that does not")
  same((await brought("TDW-002"))[0], [], "and of one without migrations")
  ok("the review knows what each branch brings, and whether the agent said so")

  const first = await view("TDW-001")
  same([first.app.database.migrate.command, first.app.database.seed.command, first.app.accepted], ["npm run db:migrate", "npm run db:seed", false], "the commands to read")
  await refused("TDW-001", {}, "command_not_accepted")
  const agent = vstack(tree("TDW-001"), ["try", "--no-open"])
  assert(agent.status !== 0, "nor from a terminal without a person", agent.stderr)

  same((await view("TDW-002")).app.database, null, "a task without migrations is asked nothing")
  await starts("TDW-002", { accept: (await view("TDW-002")).app.fingerprint })
  same((await app("TDW-002")).berths, inDocker ? 3 : 0, "it uses the one its .env says")
  ok("a task without migrations starts on the shared one as before")

  await visit("TDW-001", "review")
  await picture("review-marked", "Brings 2 database migrations")
  await visit("TDW-003", "review")
  await picture("review-unmarked", "Changes 1 migration file")
  page = await visit("TDW-001")
  await picture("try-accept", "npm run db:migrate")
  await hit(page, "Accept")
  await shows(page, "This branch brings 2 migrations")
  await refused("TDW-001", {}, "choose_database")
  const waiting = vstack(tree("TDW-001"), ["try", "--no-open"])
  assert(waiting.status !== 0 && waiting.stderr.includes("0014_berth_layers"), "a terminal without a person does not choose", waiting.stderr)
  same([sharedWords().includes(LAYER), (await view("TDW-001")).state], [false, "idle"], "nothing ran")
  ok("nothing migrates until the person accepts the commands and chooses")
  page = await visit("TDW-001")
  await picture("try-copy", "A copy of the shared one")
  await pick("An empty one")
  await picture("try-empty", "An empty one")
  await pick("The shared one")
  await picture("try-shared", "TDW-002 is running on the shared one now")
  await pick("A copy of the shared one")
  await startOn(page, "TDW-001", "Migrate and start")
  const copied = await app("TDW-001")
  same([copied.berths, copied.layers, sharedWords().includes(LAYER)], [3, true, false], "its copy has the data and the change, and the shared one has not, though somebody was in it")
  await shows(page, "Running")
  await picture("try-running", "Running")
  assert((await logOf("TDW-001")).some((line) => line.includes("applying 0014_berth_layers")), "the log says what ran", await logOf("TDW-001"))
  ok("a copy of the shared one, with somebody in it, leaves the shared one as it was")

  const [again, both] = [await answer("TDW-003", "empty"), await answer("TDW-001", "copy", { fresh: true })]
  await stop("TDW-001")
  await Promise.all([starts("TDW-003", again), starts("TDW-001", both)])
  const [empty, remade] = await Promise.all([app("TDW-003"), app("TDW-001")])
  same([empty.berths, remade.berths, empty.at === remade.at], [2, 3, false], "each one its own")
  ok("two tasks at once, one empty with test data and one made again")

  await stop("TDW-001")
  if (inDocker) await until("its container to stop", () => own("TDW-001").state === "stopped", 20_000)
  page = await visit("TDW-001")
  await picture("try-migrated", inDocker ? "Stopped, and its data is kept" : "2 migrations ran")
  put(tree("TDW-001"), { "changes/0016_broken.txt": "broken" })
  await refused("TDW-001", {}, "choose_database")
  page = await visit("TDW-001")
  await picture("try-again", "This branch brings 3 migrations")
  await startOn(page, "TDW-001", "Migrate and start")
  const broken = await settled("TDW-001", "failed")
  same([broken.reason.code, (await view("TDW-001")).app.database.chosen.failure.step, sharedWords().includes(LAYER)], ["database_failed", "migrate", false], "it says where it failed")
  await picture("try-failed", "The migrations failed")
  put(tree("TDW-001"), { "changes/0016_broken.txt": "" })
  const seenNow = (await view("TDW-001")).app.database
  await starts("TDW-001", seenNow.pending ? await answer("TDW-001", "copy") : {})
  same((await app("TDW-001")).berths, 3, "trying again goes on with its copy")
  ok("one more migration asks again; one that fails says so, and trying again goes on")

  await phoneOn()
  await stop("TDW-003")
  await starts("TDW-003", await answer("TDW-003", "shared"), "phone")
  const migrated = await app("TDW-003")
  same([migrated.berths, sharedWords().includes(WAITING), sharedWords().includes(LAYER)], [3, true, false], "the shared one, from the phone")
  await stop("TDW-003")
  await starts("TDW-003", await answer("TDW-003", "none"))
  same((await app("TDW-003")).berths, 3, "without migrating")
  ok("the shared one is migrated only when the person says so, also from the phone")

  await stop("TDW-001")
  const kept = own("TDW-001")
  await removeTree("TDW-001")
  same(vstack(shop, ["try", "status"]).status, 0, "vstack try status")
  if (inDocker) {
    same([container(kept.container), base.all().volumes.filter((one) => one.startsWith(kept.container)), container(base.container).on], [undefined, [], true], "the containers left")
  } else same(existsSync(kept.at), false, "its file")
  same(sharedWords().includes(WAITING), true, "the shared one goes on")
  ok("a removed worktree takes its database with it, and never the shared one")
}

/** A backend that migrates when it starts, whose card has no folder of migrations: only the word of the agent says what a branch brings. */
const onStart = async ({ base, shop, tree, vstack, told, ok, view, starts, refused, stop, answer, app, visit, shows, picture, serve, sharedWords }) => {
  const report = (key, migrations) => {
    const ran = vstack(tree(key), ["attempt", "report", `${key}-A1`, "--kind", "result", "--check", "1=seen", "--check", "2=seen", ...migrations], { input: "It is there." })
    assert(ran.status === 0, `the result of ${key}`, ran.stderr)
    for (const item of ["1", "2"]) told(shop, ["task", "check", key, "--item", item, "--result", "pass", "--evidence", "A test"])
    told(shop, ["attempt", "finish", `${key}-A1`, "--status", "succeeded", "--override", "--reason", "somebody has to look at it"])
  }
  report("TDW-001", ["--migrations", "0014_berth_layers, 0015_layer_order"])
  report("TDW-002", ["--migrations", "none"])
  await serve()

  await starts("TDW-002", { accept: (await view("TDW-002")).app.fingerprint })
  const plain = await app("TDW-002")
  same((await view("TDW-002")).app.database, null, "a branch whose agent says none is asked nothing")
  if (base.port) same([plain.at.split(":")[1], plain.berths], [String(base.port), 3], "and it uses the shared one")
  ok("the agent says none, and the app starts without asking")

  const marked = (await view("TDW-001")).app.database
  same([marked.pending, marked.marked, marked.migrations.map((one) => one.name), marked.onStart, marked.migrate], [true, true, ["0014_berth_layers", "0015_layer_order"], "web", null], "the word of the agent is enough to ask")
  same(marked.options.map((one) => [one.choice, one.problem ?? null]), ["copy", "empty", "shared", "none"].map((choice) => [choice, null]), "the four of always")
  await refused("TDW-001", {}, "command_not_accepted")
  const page = await visit("TDW-001")
  await hit(page, "Accept")
  await shows(page, "This branch brings 2 migrations")
  await visit("TDW-001")
  await picture("start-marked", "This branch brings 2 migrations")
  await refused("TDW-001", {}, "choose_database")
  same([sharedWords().includes(LAYER), (await view("TDW-001")).state], [false, "idle"], "nothing ran")

  await starts("TDW-001", await answer("TDW-001", "copy"))
  const copied = await app("TDW-001")
  same([copied.berths, copied.layers, copied.at === plain.at, sharedWords().includes(LAYER)], [3, true, false, false], "a copy, and the shared one as it was")
  ok("the mark of the agent asks, and a copy leaves the shared one as it was")

  await stop("TDW-001")
  await starts("TDW-001", await answer("TDW-001", "empty"))
  same([(await app("TDW-001")).berths, sharedWords().includes(LAYER)], [2, false], "an empty one with test data")
  await stop("TDW-001")
  await starts("TDW-001", await answer("TDW-001", "none"))
  same([(await app("TDW-001")).berths, sharedWords().includes(LAYER)], [3, false], "the variables of the card stop it from migrating the shared one")
  ok("an empty one gets its test data, and without migrating the shared one is not touched")

  const silent = (await view("TDW-003")).app.database
  same([silent.pending, silent.marked, silent.delivered, silent.migrations], [true, null, false, []], "nobody has said yet")
  await refused("TDW-003", {}, "choose_database")
  await visit("TDW-003")
  await picture("start-unsaid", "This may change the database")
  report("TDW-003", [])
  const mute = (await view("TDW-003")).app.database
  same([mute.pending, mute.marked, mute.delivered], [true, null, true], "nor does the result say it")
  same(sharedWords().includes(WAITING), false, "nothing ran")
  await starts("TDW-003", await answer("TDW-003", "shared"))
  same([(await app("TDW-003")).berths, sharedWords().includes(WAITING), sharedWords().includes(LAYER)], [3, true, false], "the shared one, only when it was chosen")
  ok("without a word it asks too, and migrates the shared one only if chosen")
}

/** `vstack db`, whose is each thing, and what an agent may not do. */
const limits = async ({ base, home, env, shop, tree, vstack, told, denied, ok, get, post, asAgent, good, view, stop, starts, answer, app, serve, sharedWords, ownWords, own, container, removeTree }) => {
  await serve()
  same([own("TDW-001").state, own("TDW-001").name], ["none", null], "nobody has made one")
  denied(tree("TDW-001"), ["db", "start"], "has no database of its own")
  denied(tree("TDW-001"), ["db", "copy"], "has not let agents copy", { more: AGENT })
  const mine = told(tree("TDW-001"), ["db", "create"], { more: AGENT })
  same([mine.state, mine.kind, mine.byAgent, mine.variables], ["running", "empty", true, ["DATABASE_URL"]], "an agent makes an empty one")
  same(ownWords("TDW-001"), [], "it has nothing")
  denied(tree("TDW-001"), ["db", "create"], "already has", { more: AGENT })
  denied(tree("TDW-002"), ["db", "delete", "TDW-001"], "works only with the database of its own worktree", { more: AGENT })
  told(tree("TDW-001"), ["db", "delete"], { more: AGENT })
  same([container(mine.container), base.all().volumes.some((one) => one.startsWith(mine.container))], [undefined, false], "it deletes the one it made")
  ok("an agent makes an empty one, uses it and deletes it, and touches that of no other worktree")

  same((await asAgent("/api/environments/agents-copy?project=TDW", { allow: true })).code, "only_the_person", "an agent does not give itself leave")
  await good(post("/api/environments/agents-copy?project=TDW", { allow: true }), "the person lets agents copy")
  const copied = told(tree("TDW-001"), ["db", "copy"], { more: AGENT })
  same([copied.state, copied.kind, ownWords("TDW-001").length], ["running", "copy", 4], "and then it copies")
  told(tree("TDW-001"), ["db", "delete"], { more: AGENT })
  for (const [name, value, why] of [["slow-size", "7000", "could not measure"], ["more-kb", "20000000", "stops it for"]]) {
    base.say(name, value)
    rmSync(join(home, "environments/docker.json"))
    // It takes seconds, and the stories that go at the same time are looking at what happens in theirs.
    const said = await new Promise((done) => {
      const child = spawn(exe, ["db", "copy"], { cwd: tree("TDW-001"), env: { ...env, ...AGENT }, stdio: ["ignore", "ignore", "pipe"] })
      let words = ""
      child.stderr.on("data", (data) => { words += data })
      child.on("close", (code) => done([code !== 0, words]))
    })
    assert(said[0] && said[1].includes(why), `an agent does not copy: ${why}`, said)
    base.say(name, null)
  }
  rmSync(join(home, "environments/docker.json"))
  await good(post("/api/environments/agents-copy?project=TDW", { allow: false }), "the person takes it back")
  denied(tree("TDW-001"), ["db", "copy"], "has not let agents copy", { more: AGENT })
  ok("an agent copies the shared one only while the person lets it, and when it is known that it stops for a moment")

  const person = told(tree("TDW-001"), ["db", "copy"])
  same([person.state, person.byAgent, person.at.startsWith("127.0.0.1:")], ["running", false, true], "the person makes a copy")
  denied(tree("TDW-001"), ["db", "delete"], "only they delete it", { more: AGENT })
  for (const action of ["stop", "delete"]) same((await asAgent("/api/tasks/TDW-001/database/do", { action })).code, "only_the_person", `an agent does not ${action} it over HTTP`)
  same((await asAgent("/api/tasks/TDW-001/try/start", await answer("TDW-001", "shared"))).code !== undefined, true, "nor migrates the shared one")
  same(sharedWords().includes(LAYER), false, "nothing ran")
  ok("an agent does not delete that of the person nor migrates the shared one")

  same([ownWords("TDW-001", "berth", "Z9").includes("berth Z9"), sharedWords().includes("berth Z9")], [true, false], "what is written in the copy")
  same([sharedWords("berth", "S1").includes("berth S1"), ownWords("TDW-001").includes("berth S1")], [true, false], "what is written in the shared one")
  ok("a copy and the shared one do not see what the other writes")

  told(tree("TDW-001"), ["db", "stop"])
  same([own("TDW-001").state, container(person.container).on], ["stopped", false], "it goes off")
  same(ownWords("TDW-001").includes("berth Z9"), true, "a command turns it on, with its data")
  await good(post("/api/tasks/TDW-001/database/do", { action: "stop" }), "the person turns it off on the page")
  same(own("TDW-001").state, "stopped", "it is off")
  base.change((state) => { delete state.containers[container(person.container).id] })
  same([told(tree("TDW-001"), ["db", "start"]).state, ownWords("TDW-001").includes("berth Z9")], ["running", true], "another container takes its volumes")
  put(home, { "environments/databases.json": readText(join(home, "environments/databases.json")).replace(/"awake":\s*\d+/, '"awake":1') })
  await until("the one that nobody uses to go off by itself", () => !container(person.container).on, 20_000)
  ok("it goes off when nobody uses it, keeps its data and comes back, even if somebody deleted its container")

  const labels = container(person.container).labels
  base.change((state) => {
    for (const [id, own] of [["a".repeat(64), {}], ["b".repeat(64), labels]]) {
      const like = Object.values(state.containers).find((one) => one.Name === `/${person.container}`)
      state.containers[id] = { ...like, Id: id, Name: `/${person.container.slice(0, -2)}${id[0]}${id[0]}`, Mounts: [], Config: { ...like.Config, Labels: own } }
    }
    state.volumes[`${person.container}-9`] = { Name: `${person.container}-9`, Labels: {} }
  })
  const [bare, unnoted] = ["aa", "bb"].map((end) => person.container.slice(0, -2) + end)
  assert(vstack(shop, ["clean"]).stderr.includes(unnoted), "vstack clean tells the one it has not noted")
  told(tree("TDW-001"), ["db", "delete"])
  same([container(person.container), container(bare) !== undefined, container(unnoted) !== undefined, base.all().volumes.includes(`${person.container}-9`)], [undefined, true, true, true], "only its own is deleted")
  const next = told(tree("TDW-001"), ["db", "create"])
  base.change((state) => { Object.values(state.containers).find((one) => one.Name === `/${next.container}`).Config.Labels = {} })
  vstack(tree("TDW-001"), ["db", "delete"])
  assert(container(next.container) !== undefined, "one without its label stays, though it is noted")
  assert(container(base.container).on, "and the shared one goes on")
  ok("it deletes only what has its label and is noted; one like it that lacks either stays")

  base.say("off", "")
  const off = (await view("TDW-003")).app.database
  same([off.kind, off.server.state, off.options.map((one) => one.problem === null)], ["docker", "off", [false, false, false, true]], "without Docker")
  same((await post("/api/tasks/TDW-003/try/start", await answer("TDW-003", "copy"))).json.code, "docker_off", "a copy waits for Docker")
  base.say("off", null)
  same((await view("TDW-003")).app.database.options.map((one) => one.problem), [null, null, null, null], "with it again")
  ok("with Docker off it says so and offers only to start without migrating")

  await starts("TDW-003", await answer("TDW-003", "copy"))
  const running = own("TDW-003")
  await app("TDW-003")
  base.say("hang-up", "")
  await until("the connection of whoever watches the app to break", () => !existsSync(join(base.dir, "hang-up")), 10_000)
  await sleep(3_000)
  same([(await view("TDW-003")).run.state, (await app("TDW-003")).berths], ["ready", 4], "the app goes on: its database is there")
  ok("a connection with Docker that breaks does not end the app")
  denied(tree("TDW-003"), ["db", "delete"], "stop it first")
  denied(tree("TDW-003"), ["db", "stop"], "stop it first")
  await stop("TDW-003")
  await until("its container to stop", () => own("TDW-003").state === "stopped", 20_000)
  await removeTree("TDW-003")
  await good(get("/api/environments?project=TDW"), "the environments")
  same(vstack(shop, ["try", "status"]).status, 0, "vstack try status")
  same([container(running.container), base.all().volumes.some((one) => one.startsWith(running.container))], [undefined, false], "a removed worktree leaves nothing")
  ok("the database goes off with the app and is deleted with its worktree")
}

/** A copy that ends badly never leaves the shared one waiting. `slow` makes the copy last long enough to end it. */
const pauses = async ({ base, home, tree, env, told, vstack, ok, serve, endServer, server, starts, answer, app, view, stop, sharedWords, container }) => {
  const paused = () => container(base.container).paused
  const lifted = (ms) => until("the shared one to go on", () => !paused(), ms)
  const notes = () => readdirSync(join(home, "environments")).filter((name) => name.startsWith("pause-"))
  /** Starts a copy and answers who copies and who watches, once the shared one waits. */
  const copying = async (begin) => {
    begin()
    await until("the shared one to wait", paused, 30_000).catch((error) => { throw Error(`${error.message} (${words})`) })
    const [note] = notes().filter((name) => name.endsWith(".json")), read = (name) => JSON.parse(readText(join(home, "environments", name)))
    return { copier: read(note).copier.pid, watcher: read(note.replace(".json", ".watcher")).pid }
  }
  let words = ""
  const alone = () => {
    words = ""
    const child = spawn(exe, ["db", "copy"], { cwd: tree("TDW-001"), env, stdio: ["ignore", "ignore", "pipe"] })
    child.stderr.on("data", (data) => { words += data })
  }
  const goesOn = (what) => {
    same([sharedWords().filter((word) => word.startsWith("berth ")).length, container(base.container).on, notes()], [3, true, []], what)
    same(base.all().containers.filter((one) => one.name.endsWith("-copy")), [], "nothing copies any more")
  }
  const again = () => {
    same(told(tree("TDW-001"), ["db", "copy"]).state, "running", "the next one is made")
    told(tree("TDW-001"), ["db", "delete"])
  }
  if (base.quick) {
    base.say("copy-fails", "")
    const full = vstack(tree("TDW-001"), ["db", "copy"])
    base.say("copy-fails", null)
    assert(full.status !== 0 && full.stderr.includes("ran out of room"), "a copy without room says so", full.stderr)
    same(paused(), false, "and the shared one goes on")
    goesOn("after a copy without room")
    ok("a copy that Docker has no room for: the shared one goes on, and nothing is left of it")
  }
  await base.slow(true)

  process.kill((await copying(alone)).copier)
  await lifted(5_000)
  await until("the watcher to end", () => notes().length === 0, 10_000)
  goesOn("after killing who copies")
  ok("killing who copies: the watcher lets the shared one go on")

  process.kill((await copying(alone)).watcher)
  await lifted(60_000)
  await until("the copy to end", () => notes().length === 0 && told(tree("TDW-001"), ["db"]).state === "running", 60_000)
  goesOn("after killing who watches")
  told(tree("TDW-001"), ["db", "delete"])
  ok("killing who watches: who copies ends the copy and lets the shared one go on")

  let two = await copying(alone)
  process.kill(two.watcher)
  process.kill(two.copier)
  await sleep(1_500)
  same(paused(), true, "with both dead it waits")
  same(vstack(tree("TDW-002"), ["db"]).status, 0, "any command")
  same(paused(), false, "lets it go on")
  goesOn("after killing both")
  ok("killing both: the next command lets the shared one go on")

  two = await copying(alone)
  process.kill(two.watcher)
  process.kill(two.copier)
  await serve()
  await lifted(10_000)
  goesOn("after opening VeinStack")
  ok("killing both: opening VeinStack lets the shared one go on")

  const body = await answer("TDW-001", "copy")
  await copying(() => { void starts("TDW-001", body) })
  server().kill()
  await lifted(60_000)
  await until("the copy to end", () => notes().length === 0, 20_000)
  await endServer()
  await serve()
  same((await app("TDW-001")).berths, 3, "the app goes on without its window")
  goesOn("after killing VeinStack")
  ok("killing VeinStack: the copy ends, the shared one goes on, and the app is there on opening it again")

  await stop("TDW-001")
  await base.slow(true)
  const fresh = await answer("TDW-001", "copy", { fresh: true })
  const keeper = await copying(() => { void starts("TDW-001", fresh) })
  process.kill(keeper.copier)
  server().kill()
  await lifted(5_000)
  await endServer()
  await serve()
  await until("the app to be known as ended", async () => ["failed", "ended", "stopped"].includes((await view("TDW-001")).run?.state), 20_000)
  goesOn("after killing who starts the app, and VeinStack")
  await base.slow(false)
  await starts("TDW-001", await answer("TDW-001", "copy", { fresh: true }))
  same((await app("TDW-001")).berths, 3, "and the next start makes it")
  await stop("TDW-001")
  ok("killing who starts the app and VeinStack at once: the shared one goes on, and the next start makes the copy")

  await vstack(tree("TDW-001"), ["db", "delete"])
  again()
}

/** What moves the shared one while it is copied: another copy, a person, or the time that is over. A copy is given for good
    only when nothing did. */
const moves = async ({ base, home, tree, env, told, ok, sharedWords, ownWords, own, container }) => {
  const shared = () => container(base.container), copiers = () => base.all().containers.filter((one) => one.name.endsWith("-copy") && one.on)
  const notes = () => readdirSync(join(home, "environments")).filter((name) => name.startsWith("pause-"))
  const wrong = [], loose = (when) => { const all = base.all().containers, one = all.find((own) => own.name === base.container); if (one.on && !one.paused && all.some((own) => own.name.endsWith("-copy") && own.on)) wrong.push(when) }
  const copy = (key) => {
    let words = ""
    const child = spawn(exe, ["db", "copy"], { cwd: tree(key), env, stdio: ["ignore", "ignore", "pipe"] })
    child.stderr.on("data", (data) => { words += data })
    return new Promise((done) => child.on("exit", (code) => done({ code, words })))
  }
  /** Looks all the time until they end: nobody copies while the shared one goes on. */
  const ended = async (...all) => {
    let left = all.length
    for (const one of all) void one.then(() => { left-- })
    while (left > 0) { loose(all.length); await sleep(30) }
    return Promise.all(all)
  }
  const begun = (what) => until(what, () => copiers().length > 0, 40_000)
  const remove = (...keys) => { for (const key of keys) told(tree(key), ["db", "delete"]) }
  const lost = ({ code, words }, what) => {
    same([code === 0, /was not still|took too long/.test(words)], [false, true], `${what}: ${words}`)
    same([own("TDW-001").state === "running", notes(), copiers()], [false, [], []], `${what}: nothing of it is left`)
  }
  const berths = (words) => words.filter((word) => word.startsWith("berth ")).length
  await base.slow(true)

  const first = copy("TDW-001")
  await until("the first one to have it waiting", () => shared().paused, 40_000)
  same((await ended(first, copy("TDW-002"))).map((one) => [one.code, one.words.includes("ERR")]), [[0, false], [0, false]], "both copies")
  same([wrong, berths(ownWords("TDW-001")), berths(ownWords("TDW-002")), shared().paused, notes()], [[], 3, 3, false, []], "each one had it waiting for itself")
  remove("TDW-001", "TDW-002")
  same((await ended(copy("TDW-001"), copy("TDW-002"))).map((one) => one.code), [0, 0], "two that start at once")
  same([wrong, shared().paused, notes()], [[], false, []], "each one had it waiting for itself")
  remove("TDW-001", "TDW-002")
  ok("two copies at once: one waits for the other, and neither lets the shared one go on under the other")

  let one = copy("TDW-001")
  await begun("the copy to begin")
  base.unpause(base.container)
  lost(await one, "somebody lets the shared one go on")
  same([shared().on, shared().paused, berths(sharedWords())], [true, false, 3], "it goes on")

  base.pause(base.container)
  one = copy("TDW-001")
  await begun("the copy of one that the person has paused")
  base.unpause(base.container)
  lost(await one, "the person lets go on the one they had paused")
  base.pause(base.container)
  same((await copy("TDW-001")).code, 0, "one that the person has paused is copied")
  same(shared().paused, true, "and it stays paused")
  base.unpause(base.container)
  same(berths(ownWords("TDW-001")), 3, "with its data")
  remove("TDW-001")

  base.stop(base.container)
  one = copy("TDW-001")
  await begun("the copy of one that is off")
  base.start(base.container)
  if (base.quick) base.stop(base.container)
  lost(await one, "somebody starts the shared one")
  if (base.quick) base.start(base.container)
  await until("the shared one to answer", async () => { try { return berths(sharedWords()) === 3 } catch { return false } }, 30_000)
  ok("a copy during which the shared one went on, was started or was let go is not given for good")

  one = copy("TDW-001")
  await begun("the copy to begin")
  const [name] = notes().filter((own) => own.endsWith(".json")), file = join(home, "environments", name)
  put(home, { [`environments/${name}`]: readText(file).replace(/"until":\s*\d+/, '"until":1') })
  lost(await one, "its time is over")
  same([shared().on, shared().paused, berths(sharedWords())], [true, false, 3], "and the shared one goes on")
  await base.slow(false)
  same((await copy("TDW-001")).code, 0, "the next one is made")
  remove("TDW-001")
  ok("one whose time is over is given up, and the next one is made")
}

/** The shared one on a remote server: an empty one is made from the image of the card. */
const remote = async ({ base, home, shop, tree, vstack, denied, ok, post, asAgent, view, starts, refused, stop, answer, app, phoneOn, serve, logOf, own }) => {
  put(shop, { ".env": "DATABASE_URL=harbourdb://office:far-away-password@db.harbour.example.test:7432/tidewater?sslmode=require\n" })
  await serve()
  const seen = (await view("TDW-001")).app.database
  same([seen.kind, seen.far, seen.options.map((one) => [one.choice, one.problem === null])], ["remote", "db.harbour.example.test", [["copy", false], ["empty", true], ["shared", true], ["none", true]]], "what can be chosen")
  assert(/remote/.test(seen.options[0].problem), "why not a copy", seen.options[0])
  denied(tree("TDW-001"), ["db", "copy"], "does not copy data from a remote server")

  await refused("TDW-001", await answer("TDW-001", "shared"), "database_far")
  await refused("TDW-001", await answer("TDW-001", "shared", { far: "db.harbour" }), "database_far")
  await phoneOn()
  await refused("TDW-001", await answer("TDW-001", "shared", { far: seen.far }), "accept_on_computer", "phone")
  same((await asAgent("/api/tasks/TDW-001/try/start", { database: (await answer("TDW-001", "shared", { far: seen.far })).database })).code !== undefined, true, "nor an agent")
  same((await view("TDW-001")).state, "idle", "nothing ran")
  ok("migrating a remote one needs its name, on the computer and by the person")

  base.change((state) => { state.images[FAKE_IMAGE].away = true })
  base.say("slow-pull", "800")
  const began = Date.now()
  await starts("TDW-001", await answer("TDW-001", "empty"))
  await until("it to say that it downloads", async () => (await view("TDW-001")).run?.databaseStep === "download", 20_000)
  const made = await app("TDW-001")
  same([made.berths, made.layers, made.at.startsWith("127.0.0.1:")], [2, true, true], `an empty one like it (${Date.now() - began} ms)`)
  const line = own("TDW-001")
  same([line.kind, line.name], ["empty", "tidewater_tdw_001"], "the one of the task")
  assert(![...await logOf("TDW-001"), readText(join(home, "logs/vstack.log"))].join("\n").includes(madeUp(home)[0]), "its password is not in the log")
  assert(!madeUp(home).includes("far-away-password"), "nor does it have the one of the server")
  same((await logOf("TDW-001")).filter((line) => line.endsWith(" pieces")).at(-1)?.endsWith("2 of 3 pieces"), true, "how far the download is")
  await stop("TDW-001")
  await starts("TDW-001", {})
  same((await app("TDW-001")).berths, 2, "it comes back with its data")
  await stop("TDW-001")
  ok("an empty one is made with the image of the card, its own password and its test data")
}

/** The app needs what the Compose file of the project says, the shared database too, and nobody has started any of it yet. */
const beside = async ({ base, shop, home, tree, vstack, ok, get, post, good, view, starts, stop, answer, settled, app, phoneOn, serve, logOf, own, container, removeTree }) => {
  const cache = await freePort(), SERVICES = "/api/environments/services", [DB, CACHE] = ["tidewater-db-1", "tidewater-cache-1"]
  const compose = (more = "") => `name: tidewater
services:
  db:
    image: ${FAKE_IMAGE}
    environment: { DB_USER: tide, DB_PASSWORD: "\${TIDE_WORD}", DB_NAME: tidewater }
    ports: ["127.0.0.1:${base.port}:7432"]
    volumes: ["berths:/data"]
  cache:
    image: tides:7
    ports: ["127.0.0.1:${cache}:6379"]
${more}volumes:
  berths: {}
`
  base.change((state) => { state.images["tides:7"] = {} })
  put(shop, { "compose.yaml": compose(), ".env": `${invented.harbourValues(base)}TIDE_WORD="${base.secret}"\n` })
  await serve()
  await phoneOn()
  const listed = () => good(get(`${SERVICES}?project=TDW`), "the services")
  const fails = async (key, body, words, seat) => {
    await starts(key, body, seat)
    const { reason } = await settled(key, "failed")
    assert(reason.code === "service_failed" && reason.message.includes(words), `${key} says ${words}`, reason)
  }

  const { fingerprint } = (await view("TDW-002")).app
  await fails("TDW-002", { accept: fingerprint }, "nobody has accepted compose.yaml")
  await fails("TDW-002", {}, "nobody has accepted compose.yaml", "phone")
  const last = (await view("TDW-002")).run.run
  vstack(tree("TDW-002"), ["try", "--no-open"], { more: AGENT })
  await until("the start of the agent", async () => (await view("TDW-002")).run.run !== last, 10_000)
  assert((await settled("TDW-002", "failed")).reason.message.includes("nobody has accepted compose.yaml"), "nor for an agent")
  same(base.all().containers, [], "nothing was made")
  const before = await listed()
  await good(post(`${SERVICES}/accept?project=TDW`, { seen: before.found.seen }), "the person accepts it")
  ok("an app does not start the services of a file that nobody has accepted, whoever asks")

  const seen = (await view("TDW-001")).app.database
  same([seen.kind, seen.server.state, seen.server.image, seen.options.map((one) => [one.choice, one.problem === null])], ["docker", "stopped", FAKE_IMAGE, [["copy", false], ["empty", true], ["shared", true], ["none", true]]], "what can be chosen")
  assert(seen.options[0].problem.includes("never been started"), "why not a copy", seen.options[0])
  await starts("TDW-001", await answer("TDW-001", "empty"))
  const made = await app("TDW-001"), { run } = await view("TDW-001")
  same([made.berths, made.layers, run.steps, run.services], [2, true, ["services", "create", "open", "migrate", "seed"], ["cache"]], "an empty one like the one of the file")
  same([container(CACHE).on, container(DB).on], [true, false], "the shared one stays as it is")
  assert((await logOf("TDW-001")).includes("starting cache of compose.yaml"), "the log says it", await logOf("TDW-001"))
  ok("with its own database it starts the services it needs, and not the shared one")

  await starts("TDW-002", {})
  same([(await app("TDW-002")).berths, (await view("TDW-002")).run.services, container(DB).on], [0, ["db"], true], "the one that uses the shared one starts it")
  const now = await listed()
  same(now.databases.map((one) => [one.name, one.key, one.title, one.about, one.state, one.address]), [["TDW-001", "TDW-001", "Harbour map with berth layers", "It started empty", "running", own("TDW-001").at]], "the databases of the tasks")
  same(now.services.map((one) => [one.name, one.state, one.users.length]), [["db", "running", 1], ["cache", "running", 2]], "and the services")
  assert((await good(get(`${SERVICES}/log?project=TDW&name=TDW-001&from=0`), "its log")).lines.length > 0, "the log of a database")
  ok("they are all in the list, with who uses each one")

  await stop("TDW-002")
  same([container(DB).on, container(CACHE).on], [true, true], "they go on when an app stops")
  put(shop, { "compose.yaml": compose("  # by hand\n") })
  await starts("TDW-002", {})
  await app("TDW-002")
  await stop("TDW-002")
  base.stop(CACHE)
  await fails("TDW-002", {}, "is not what you accepted")
  same(container(CACHE).on, false, "nothing started")
  ok("a file that has changed starts nothing, and what is on serves as it is")

  await stop("TDW-001")
  await until("its container to stop", () => own("TDW-001").state === "stopped", 20_000)
  base.say("off", "")
  await fails("TDW-002", {}, "Docker is not running, and the app needs cache and db")
  await starts("TDW-001", await answer("TDW-001", "none"))
  await settled("TDW-001")
  assert((await logOf("TDW-001")).some((line) => line.includes("Docker is not running, so cache and db did not start")), "it says what is missing", await logOf("TDW-001"))
  await stop("TDW-001")
  same((await listed()).databases.map((one) => [one.name, one.state]), [["TDW-001", "unknown"]], "nobody knows how it is")
  base.say("off", null)
  ok("with Docker off an app that needs them does not start, unless the person starts it without a database")

  await removeTree("TDW-001")
  same(vstack(shop, ["try", "status"]).status, 0, "vstack try status")
  const after = await listed()
  same([after.databases, after.deleted], [[], ["TDW-001 was deleted, and its database with it."]], "what was deleted")
  same(existsSync(join(home, "environments/services/TDW.busy.json")), false, "nobody is starting anything")
  ok("a database deleted with its worktree is told for a while")
}

const COMMAND = { files: invented.harbour, card: invented.harbourCard, values: invented.harbourValues, act: withCommand }
const ON_START = { files: invented.backend, card: invented.backendCard, values: invented.backendValues, act: onStart }
const slowFake = async (dir) => { const own = await fakeShared(dir); return { ...own, quick: true, slow: async (on) => own.say("slow-copy", on ? "3000" : null) } }
const IMAGE_CARD = `    image: ${FAKE_IMAGE}\n    imageEnv: { DB_USER: "{user}", DB_PASSWORD: "{password}", DB_NAME: "{name}" }\n`
const STORIES = [
  { name: "sqlite, command", shared: sqliteShared, ...COMMAND },
  { name: "sqlite, on start", shared: sqliteShared, ...ON_START },
  { name: "docker, command", shared: fakeShared, ...COMMAND },
  { name: "docker, on start", shared: fakeShared, ...ON_START },
  { name: "limits", shared: fakeShared, ...COMMAND, act: limits },
  { name: "pauses", alone: true, shared: slowFake, ...COMMAND, act: pauses },
  { name: "moves", alone: true, shared: slowFake, ...COMMAND, act: moves },
  { name: "services", shared: async (dir) => ({ ...await fakeShared(dir), make: null }), ...COMMAND, card: (own) => `${invented.harbourCard(own)}  services:\n    compose: compose.yaml\n    needs: [cache]\n`, act: beside },
  { name: "remote", shared: fakeShared, ...COMMAND, card: (own) => invented.harbourCard({ ...own, card: IMAGE_CARD }), act: remote },
]

/** A real engine: the copy, the empty one, whose is what is written, its life and its end; and how long each thing takes. */
const real = async (context) => {
  const { base, shop, tree, vstack, ok, starts, stop, answer, app, serve, sharedWords, ownWords, own, container, removeTree } = context
  const timed = async (work) => { const began = Date.now(); await work(); return `${((Date.now() - began) / 1000).toFixed(1)} s` }
  const memory = (name) => base.docker(["stats", "--no-stream", "--format", "{{.MemUsage}}", name]).split(" / ")[0]
  await serve()
  const writer = spawn(process.execPath, ["--no-warnings", "--env-file=.env", "--input-type=module", "-e", `import { add } from "./db.mjs"; for (let i = 0; ; i++) { await add("wave " + i); await new Promise((done) => setTimeout(done, 20)) }`], { cwd: shop, env: context.env, stdio: ["ignore", "ignore", "pipe"] })
  let trouble = ""
  writer.stderr.on("data", (data) => { trouble += data })
  await until("somebody to write in the shared one", () => sharedWords().some((word) => word.startsWith("wave ")), 20_000)
  const copyTook = await timed(async () => { await starts("TDW-001", await answer("TDW-001", "copy")); await app("TDW-001") })
  same([trouble, writer.exitCode], ["", null], "whoever writes in the shared one notices nothing")
  writer.kill()
  const copied = await app("TDW-001"), waves = copied.words.filter((word) => word.startsWith("wave ")).map((word) => Number(word.slice(5)))
  same([copied.berths, copied.layers, copied.at === `127.0.0.1:${base.port}`, sharedWords().includes(LAYER)], [3, true, false, false], "its copy has the data and the change, and the shared one has not")
  same(waves, waves.map((_, i) => i), "all that was written until the copy, without a gap")
  ok(`a copy with somebody writing, ready in ${copyTook}, with ${waves.length} of the words written meanwhile`)

  const emptyTook = await timed(async () => { await starts("TDW-003", await answer("TDW-003", "empty")); await app("TDW-003") })
  same([(await app("TDW-003")).berths, (await app("TDW-003")).words.includes(WAITING), sharedWords().includes(WAITING)], [2, true, false], "an empty one with its migrations and test data")
  ok(`an empty one, ready in ${emptyTook}`)
  ok(`memory: the shared one ${memory(base.container)}, the copy ${memory(own("TDW-001").container)}, the empty one ${memory(own("TDW-003").container)}`)

  same([ownWords("TDW-001", "berth", "Z9").includes("berth Z9"), sharedWords().includes("berth Z9")], [true, false], "what is written in the copy")
  same([sharedWords("berth", "S1").includes("berth S1"), ownWords("TDW-001").includes("berth S1")], [true, false], "what is written in the shared one")
  ok("a copy and the shared one do not see what the other writes")

  await stop("TDW-001")
  await until("its container to stop", () => own("TDW-001").state === "stopped", 30_000)
  const wakeTook = await timed(async () => { await starts("TDW-001", {}); await app("TDW-001") })
  same((await app("TDW-001")).words.includes("berth Z9"), true, "it keeps its data")
  ok(`it goes off with the app and comes back with its data in ${wakeTook}`)

  const kept = [own("TDW-001").container, own("TDW-003").container]
  for (const key of ["TDW-001", "TDW-003"]) { await stop(key); await removeTree(key) }
  same(vstack(shop, ["try", "status"]).status, 0, "vstack try status")
  same([kept.map((name) => container(name)), base.all().volumes, container(base.container).on], [[undefined, undefined].map(() => undefined), [base.container], true], "what is left")
  ok("a removed worktree leaves no container and no volume")
}
const slowReal = (name, docker) => async () => {
  const own = await realShared(name, docker), filler = "/var/lib/postgresql/data/filler"
  return { ...own, slow: async (on) => { docker(["exec", own.container, "sh", "-c", on ? `[ -f ${filler} ] || dd if=/dev/zero of=${filler} bs=1M count=3000` : `rm -f ${filler}`]) } }
}

const together = async (stories, many) => {
  const queue = stories.filter((one) => !only || one.name.includes(only))
  await Promise.all(Array.from({ length: many }, async () => { while (queue.length) await walk(queue.shift()) }))
}
if (process.argv.includes("--docker")) {
  const docker = realDocker(), asked = REAL_ENGINES.filter((name) => process.argv.includes(name))
  const left = () => [docker(["ps", "-aq", "--filter", `label=${PROBE}`]), docker(["volume", "ls", "-q", "--filter", `label=${PROBE}`])]
  same(left(), ["", ""], "something with the label of this check is there already, and it deletes nothing it did not make")
  // An image may ask for volumes of its own, which have no name and no label.
  const nameless = () => docker(["volume", "ls", "-q", "--filter", "label=com.docker.volume.anonymous"]).split(/\r?\n/).filter(Boolean), before = new Set(nameless())
  process.env.HARBOUR_CLIENTS = realClients(join(tmpdir(), "vstack-harbour-clients"))
  const stories = (asked.length ? asked : REAL_ENGINES).map((name) => ({ name, shared: () => realShared(name, docker), ...COMMAND, act: real }))
  if (!asked.length || asked.includes("postgres")) stories.push(...[["pauses", pauses], ["moves", moves]].map(([name, act]) => ({ name: `postgres, ${name}`, shared: slowReal("postgres", docker), ...COMMAND, act })))
  await together(stories, 1)
  same([left(), nameless().filter((one) => !before.has(one))], [["", ""], []], "nothing of it is left in Docker")
} else {
  // The others stop this program for seconds, and these look at what lasts as much.
  await together(STORIES.filter((one) => !one.alone), 3)
  await together(STORIES.filter((one) => one.alone), 1)
}
