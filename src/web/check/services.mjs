// node --no-warnings src/web/check/services.mjs VSTACK_EXE [--docker] [--only NAME] [--shots FOLDER] : the services of a project against the real program, with an invented
// harbour, a fake Docker (of Windows, and of WSL), a fake Tailscale and a home and ports of its own. It says who may do what, that nothing
// of a Compose file starts until the person has read it, and that no value of the project gets out.
// With --docker, a short walk with the Docker of this computer, which has to have `public.ecr.aws/supabase/mailpit:v1.30.2` already. All it
// makes is called `vstack-probe-s-…` and has that label, and it is deleted by its name at the end.
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { request } from "node:http"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { delimiter, dirname, join, resolve } from "node:path"
import { fakeTailscale, OWNER_LOGIN, TAILNET_HOST } from "./fake-tailscale.ts"
import { buildFakeDocker } from "../../board/fixtures/data-home.mjs"
import { change, dockerDaemon, emptyDocker, readDocker } from "../../board/fixtures/fake-docker.mjs"
import { start, stopAll } from "../../board/fixtures/servers.mjs"
import { launch, sleep, until } from "./browser.mjs"
import { assert, control, helpers, hit, option, same, seen } from "./person.mjs"

const exe = resolve(process.argv[2])
const PASSWORD = "anchor-and-rope-42", SALT = "low-tide-secret-7", LABEL = "vstack-probe-s"

const put = (root, files) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
}
const freePort = () => new Promise((done) => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address()
    probe.close(() => done(port))
  })
})

const APP = `import { createServer } from "node:http"
createServer((request, response) => response.end("harbour")).listen(process.env.PORT, "127.0.0.1", () => console.log("Harbour ready"))
`
const IMAGES = {
  "harbourdb:1": { database: true, Volumes: { "/data": {} } },
  "tides:7": {},
  "tides:8": {},
  "keeps:1": { sizeRw: 3 * 1024 * 1024 },
  "broken:1": { fails: ["starting", `cannot reach the harbour with ${SALT}`] },
}

const WORDS = { compose_not_accepted: "nobody has", compose_changed: "is not what you accepted", only_the_person: "is for the person", service_in_use: "using it now", docker_off: "Docker is" }

/** A home, a project and a board of their own. `wsl`: Docker is only inside a distribution. */
async function setUp(kind) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-sv-"))), tailscale = fakeTailscale(), port = await freePort()
  const home = join(dir, "home"), shop = join(dir, "tide water"), tree = join(dir, "wt/tdw-001"), docker = join(dir, "docker"), log = join(dir, "docker.log")
  put(dir, { "home/config.yaml": "serve:\n  autoStart: false\n", "local/.keep": "", "pi/.keep": "", "bin/gh.cmd": "@exit /b 1\r\n", "docker/state.json": JSON.stringify(emptyDocker(structuredClone(IMAGES))), "docker.log": "" })
  const env = {
    ...process.env, ...tailscale.env, VSTACK_HOME: home, NF_HOME: join(dir, "nf"), LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "nobody.sqlite"), NF_T3_STATE: join(dir, "nobody.sqlite"),
    VSTACK_PI_SESSIONS: join(dir, "pi"), NF_PI_SESSIONS: join(dir, "pi"), VSTACK_T3_CLI: join(dir, "bin/gh.cmd"), VSTACK_OFFLINE: "1", PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH}`,
  }
  for (const name of ["PORT", "DATABASE_URL", "DB_PASSWORD"]) delete env[name]
  let daemon = null
  // It sees nothing else of the Docker of this computer.
  if (kind === "real") env.VSTACK_DOCKER_LABEL = LABEL
  else {
    Object.assign(env, { VSTACK_FAKE_DOCKER_DIR: docker, VSTACK_FAKE_DOCKER_LOG: log })
    buildFakeDocker(join(dir, "bin"))
    env.VSTACK_DOCKER_CLI = join(dir, "bin/docker.exe")
    if (kind === "wsl") {
      env.VSTACK_WSL_CLI = buildFakeDocker(join(dir, "bin"), "wsl")
      env.VSTACK_DOCKER_CLI = join(dir, "bin/none.exe")
      put(docker, { distros: "Harbour on\nQuay off" })
    }
    daemon = dockerDaemon(docker)
  }
  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", ...args], { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  const said = []
  const vstack = (args, { agent = false, input = "", cwd = shop } = {}) => {
    const ran = spawnSync(exe, args, { cwd, env: agent ? { ...env, CLAUDECODE: "1" } : env, encoding: "utf8", input })
    said.push(ran.stdout, ran.stderr)
    return ran
  }
  const told = (args, options) => {
    const ran = vstack([...args, "--json"], options)
    assert(ran.status === 0, `vstack ${args.join(" ")}`, ran.stderr)
    return JSON.parse(ran.stdout)
  }
  /** Why the command refuses: a terminal says it with words, which are the ones of that code. */
  const code = (args, options) => {
    const ran = vstack(args, options)
    assert(ran.status !== 0, `vstack ${args.join(" ")} did it`, ran.stdout)
    return Object.keys(WORDS).find((one) => ran.stderr.includes(WORDS[one])) ?? ran.stderr
  }
  const far = `${TAILNET_HOST}:${port}`
  const seats = { here: { host: `localhost:${port}`, origin: `http://localhost:${port}` }, phone: { host: far, origin: `http://${far}`, "tailscale-user-login": OWNER_LOGIN } }
  let token = ""
  const send = (method, path, headers, body) => new Promise((done, failed) => {
    const sent = request({ host: "127.0.0.1", port, method, path, headers }, (response) => {
      const chunks = []
      response.on("data", (chunk) => chunks.push(chunk)).on("end", () => {
        const text = Buffer.concat(chunks).toString()
        said.push(text)
        done({ status: response.statusCode, text, json: /json/.test(response.headers["content-type"]) ? JSON.parse(text) : null })
      })
    })
    sent.on("error", failed).end(body)
  })
  const get = (path, seat = "here") => send("GET", path, seats[seat])
  const post = (path, body, seat = "here") => send("POST", path, { ...seats[seat], "x-vstack-board-token": token, "content-type": "application/json" }, JSON.stringify(body))
  const good = async (asked, what) => {
    const answer = await asked
    assert(answer.status === 200, what, [answer.status, answer.text])
    return answer.json
  }
  /** The same from a program that works for an agent. */
  const agentPost = (path, body) => {
    const script = `fetch("http://localhost:${port}${path}", { method: "POST", headers: { origin: "http://localhost:${port}", "x-vstack-board-token": ${JSON.stringify(token)}, "content-type": "application/json" }, body: ${JSON.stringify(JSON.stringify(body))} }).then(async (answer) => console.log(JSON.stringify([answer.status, (await answer.json()).code ?? ""])))`
    return JSON.parse(execFileSync(process.execPath, ["-e", script], { cwd: dir, env: { ...env, CLAUDECODE: "1" }, encoding: "utf8" }))
  }
  const SERVICES = "/api/environments/services"
  const view = (seat) => good(get(`${SERVICES}?project=TDW`, seat), "the services")
  const act = (action, names = [], more = {}, seat) => post(`${SERVICES}/do?project=TDW`, { action, names, ...more }, seat)
  const acts = (action, names, more, seat) => good(act(action, names, more, seat), `${action} ${names ?? ""}`)
  const accept = (seen, seat) => post(`${SERVICES}/accept?project=TDW`, { seen }, seat)
  const state = async (name) => (await view()).services.find((one) => one.name === name)?.state
  /** An order to the fake Docker that is not of VeinStack. */
  const byHand = (method, url, body) => {
    const text = body ? JSON.stringify(body) : ""
    execFileSync(join(dir, "bin/docker.exe"), ["system", "dial-stdio"], { env, input: `${method} ${url} HTTP/1.1\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}` })
  }
  const boxes = () => Object.values(readDocker(docker).containers)
  /** The container of a service in the fake Docker. */
  const boxOf = (name) => boxes().find((one) => one.Config.Labels["com.docker.compose.service"] === name)
  const refusedAll = async (wanted, action = "start") => {
    const before = kind === "real" ? 0 : boxes().length
    same((await act(action)).json.code, wanted, `${action} from the page`)
    same((await act(action, ["cache"])).json.code, wanted, `${action} of one from the page`)
    same(agentPost(`${SERVICES}/do?project=TDW`, { action, names: [] })[1], wanted, `${action} by an agent on the board`)
    same((await act(action, [], {}, "phone")).json.code, wanted, `${action} from the phone`)
    same(code(["services", action]), wanted, `${action} in a terminal`)
    same(code(["services", action], { agent: true }), wanted, `${action} by an agent in a terminal`)
    if (kind !== "real") same(boxes().length, before, "nothing was made")
  }
  const close = async () => {
    vstack(["try", "stop", "TDW-001"])
    await stopAll()
    daemon?.stdin.end()
    await sleep(100)
    for (const folder of [dir, tailscale.dir]) {
      for (let i = 0; i < 40 && existsSync(folder); i++) { try { rmSync(folder, { recursive: true, force: true }) } catch { await sleep(250) } }
      if (existsSync(folder)) console.log(`left: ${folder}`)
    }
  }
  put(shop, { ".gitignore": "node_modules\n.env\n", "package.json": JSON.stringify({ name: "tidewater", private: true, type: "module", scripts: { dev: "node app.mjs" } }), "app.mjs": APP })
  git(shop, "init", "-q", "-b", "main")
  git(shop, "add", "-A")
  git(shop, "commit", "-qm", "A harbour")
  told(["init", "--name", "Tidewater", "--prefix", "TDW"])
  const serve = async () => {
    await start(exe, ["serve", "--port", String(port)], { cwd: dir, env })
    token = /"token":"([^"]+)"/.exec((await get("/")).text)[1]
    put(home, { "serve/server.json": JSON.stringify({ port, pid: 0, version: "0.0.0" }) })
    await good(post("/api/phone/on", {}), "the way in from the phone")
  }
  return { dir, home, shop, tree, docker, log, env, port, git, said, vstack, told, code, get, post, good, agentPost, view, act, acts, accept, state, byHand, boxes, boxOf, refusedAll, close, serve, SERVICES }
}

const composeText = ({ db, cache }, more = "") => `name: tidewater
services:
  db:
    image: harbourdb:1
    environment:
      DB_USER: sailor
      DB_PASSWORD: \${DB_PASSWORD}
      DB_NAME: tidewater
    ports: ["127.0.0.1:${db}:5432"]
    volumes: ["berths:/data"]
  cache:
    image: tides:7
    ports: ["127.0.0.1:${cache}:6379"]
${more}volumes:
  berths: {}
`
const values = ({ db }, password = PASSWORD) => `DB_PASSWORD=${password}\nHARBOUR_SALT=${SALT}\nDATABASE_URL=postgres://sailor:${password}@localhost:${db}/tidewater\n`

/** What nobody may find where the program writes or answers. The variables that vstack writes for the worktrees are theirs. */
const noSecrets = (own) => {
  for (const secret of [PASSWORD, SALT, "another-rope-43"]) {
    assert(!own.said.some((text) => text.includes(secret)), `${secret} is in an answer`, own.said.find((text) => text.includes(secret))?.slice(0, 400))
    assert(!readFileSync(own.log, "utf8").includes(secret), `${secret} is in the line of an order`)
    const files = readdirSync(own.home, { recursive: true }).map((name) => join(own.home, name)).filter((name) => statSync(name).isFile() && readFileSync(name).includes(secret))
    same(files.map((name) => name.replaceAll("\\", "/")).filter((name) => !name.includes("/environments/") || name.includes("/environments/services/")), [], `${secret} in the home`)
  }
}

async function withWindows(ok) {
  const own = await setUp("windows"), ports = { db: await freePort(), cache: await freePort() }
  const { shop, home, docker, log, view, act, acts, accept, code, told, vstack, good, get, post, agentPost, byHand, boxOf, refusedAll, state, SERVICES } = own
  try {
    // The Compose file is there, and nobody has said anything of it.
    put(shop, { "compose.yaml": composeText(ports), ".env": values(ports) })
    await own.serve()
    const [first, ...others] = await Promise.all([view(), view(), view(), view()])
    same(others.map((one) => one.found.seen), others.map(() => first.found.seen), "whoever reads it first at the same time reads the same")
    same([first.docker, first.file, first.accepted, first.services, first.databases, first.change], ["running", null, false, [], [], null], "a file that waits")
    same([first.found.file, first.found.card.proposed, first.found.card.images, first.found.card.reaches], ["compose.yaml", true, "harbourdb:1, tides:7", "Only to this computer."], "what it does")
    assert(first.found.card.lines.includes("      DB_PASSWORD: ${DB_PASSWORD}") && first.found.card.reads.includes("DB_PASSWORD"), "its text is whole and names the variable", first.found.card)
    same([first.found.card.there, first.problem], [true, null], "it is there already")
    put(docker, { off: "" })
    const blind = await view()
    assert(blind.docker === "off" && blind.found === null && blind.problem.includes("compose.yaml"), "with Docker off it says which file waits", blind)
    rmSync(join(docker, "off"))
    await refusedAll("compose_not_accepted")
    same(agentPost(`${SERVICES}/accept?project=TDW`, { seen: first.found.seen }), [403, "only_the_person"], "an agent does not accept it")
    same((await accept(first.found.seen, "phone")).json.code, "env_on_computer", "nor does the phone")
    same((await accept("of another day")).json.code, "compose_changed", "nor one that was not read")
    const taken = await good(accept(first.found.seen), "the person accepts it")
    same([taken.accepted, taken.file, taken.found, taken.services.map((one) => [one.name, one.state, one.needed])], [true, "compose.yaml", null, [["db", "stopped", true], ["cache", "stopped", true]]], "accepted")
    assert(/services:\s+compose: compose.yaml/.test(readFileSync(join(home, "projects/TDW.yaml"), "utf8")), "the card names it", readFileSync(join(home, "projects/TDW.yaml"), "utf8"))
    ok("a file that nobody has accepted starts nothing, and only the person accepts it, on the computer")

    // Starting.
    const on = await acts("start")
    same(on.services.map((one) => [one.name, one.state, one.said, one.address, one.memory]), [["db", "running", "Running", `127.0.0.1:${ports.db}`, "32 MB"], ["cache", "running", "Running", `127.0.0.1:${ports.cache}`, "32 MB"]], "both run")
    assert(/^compose .*up -d --no-recreate --wait db cache$/m.test(readFileSync(log, "utf8")), "how Compose is asked", readFileSync(log, "utf8"))
    const made = own.boxes().map((one) => one.Id)
    same(told(["services", "start"]).names, [], "they are on already")
    same(agentPost(`${SERVICES}/do?project=TDW`, { action: "start", names: ["cache"] })[0], 200, "an agent starts what is accepted")
    same(own.boxes().map((one) => one.Id), made, "and nothing is made again")
    same(told(["services"], { agent: true }).services.length, 2, "an agent sees them")
    assert(vstack(["services"]).stdout.includes(`db     Running  127.0.0.1:${ports.db}`), "the list in a terminal", vstack(["services"]).stdout)
    for (const action of ["stop", "restart", "update"]) {
      same(agentPost(`${SERVICES}/do?project=TDW`, { action, names: ["cache"], confirmed: true }), [403, "only_the_person"], `an agent does not ${action} on the board`)
      same(code(["services", action, "cache"], { agent: true }), "only_the_person", `nor in a terminal`)
    }
    same(await state("cache"), "running", "it still runs")
    same((await act("start", ["nobody"])).json.code, "unknown_service", "one that does not exist")
    ok("they start once, an agent starts them and reads them, and does not stop, restart or update them")

    // Logs.
    const words = await good(get(`${SERVICES}/log?project=TDW&name=db&from=0`), "the log")
    same(words.lines.map((line) => line.text), ["ready for connections"], "what the database says")
    same((await good(get(`${SERVICES}/log?project=TDW&name=db&from=${words.next}`), "the rest")).lines, [], "it goes on from there")
    same(vstack(["services", "logs", "cache"], { agent: true }).stdout, "Ready to accept connections tcp\n", "an agent reads it")

    // One started by hand is the same one.
    await acts("stop", ["cache"])

    byHand("DELETE", `/containers/${boxOf("cache").Id}`)
    same(await state("cache"), "stopped", "nobody has it")
    execFileSync(own.env.VSTACK_DOCKER_CLI, ["compose", "up", "-d", "cache"], { cwd: shop, env: own.env, stdio: "ignore" })
    const hand = boxOf("cache").Id
    await until("the one started by hand", async () => (await state("cache")) === "running", 5000)
    await acts("start", ["cache"])
    same(boxOf("cache").Id, hand, "one started by hand is not made again")
    ok("one started by hand is the same one")

    // A value changes, then the file.
    await acts("stop", ["cache"])
    put(shop, { ".env": values(ports, "another-rope-43") })
    const other = await view()
    assert(other.change.values.includes("DB_PASSWORD") && !JSON.stringify(other).includes("another-rope"), "which variable changed, and not to what", other.change)
    await refusedAll("compose_changed")
    put(shop, { ".env": values(ports) })
    same((await view()).change, null, "as it was")
    const wide = composeText(ports, `  gulls:\n    image: tides:7\n    privileged: true\n    ports: ["9${String(ports.cache).slice(-4)}:6379"]\n    volumes: ["./nets:/nets"]\n`).replace("tides:7\n    ports", "tides:8\n    env_file: [harbour.env]\n    ports")
    put(shop, { "compose.yaml": wide, "harbour.env": "LANTERN=green\n" })
    const changed = await view()
    assert(changed.change.lines.some((line) => line.sign === "+" && line.text.includes("privileged: true")) && changed.change.lines.some((line) => line.sign === "-" && line.text.includes("tides:7")), "the lines", changed.change)
    for (const what of ["privileged", "other computers", "nets"]) assert(changed.change.more.includes(what), `it can do more: ${what}`, changed.change.more)
    same(changed.services.map((one) => [one.name, one.state]), [["db", "running"], ["cache", "stopped"]], "what runs goes on, and the new one is nobody's yet")
    await refusedAll("compose_changed")
    ok("a file or a value that changes starts nothing until it is read again, and it says what can do more than before")
    const now = await good(accept(changed.change.seen), "the person accepts the new one")
    same(now.services.map((one) => [one.name, one.older]), [["db", false], ["cache", true], ["gulls", false]], "which is of the old file")
    same(now.services[1].about, "tides:7 · Started with the old file", "with the image that it runs")
    await acts("start", ["cache"])
    same(boxOf("cache").Config.Image, "tides:7", "starting it leaves it as it is")
    const updated = await acts("update", ["cache"])
    same([updated.services[1].older, boxOf("cache").Config.Image, boxOf("db") !== undefined], [false, "tides:8", true], "Update makes it again")
    ok("one of the old file is said, and Update makes it again")
    for (const [name, was, text] of [[".env", values(ports), values(ports, "another-rope-43")], ["harbour.env", "LANTERN=green\n", "LANTERN=red\n"]]) {
      byHand("DELETE", `/containers/${boxOf("cache").Id}?force=true`)
      put(docker, { "write-later": JSON.stringify({ file: join(shop, name), text }) })
      same([(await act("start", ["cache"])).json.code, boxOf("cache")], ["compose_changed", undefined], `${name} changed after it was looked at`)
      put(shop, { [name]: was })
      await acts("start", ["cache"])
    }
    ok("a value that changes between looking and starting starts nothing")

    // An app uses them.
    own.git(shop, "worktree", "add", "-q", "-b", "feat/map", own.tree)
    told(["task", "add", "--title", "Harbour map", "--goal", "It says which berths are free.", "--acceptance", "Berths are easy to press", "--authorization", "{}"])
    told(["attempt", "start", "TDW-001", "--kind", "implementation", "--mechanism", "direct", "--provider", "codex", "--model", "some", "--override", "--reason", "a check"])
    told(["attempt", "update", "TDW-001-A1", "--worktree", own.tree, "--branch", "feat/map"])
    const trial = await good(get("/api/tasks/TDW-001/try"), "the app")
    await good(post("/api/tasks/TDW-001/try/start", { accept: trial.app.fingerprint }), "a start of the app")
    await until("the app", async () => (await good(get("/api/tasks/TDW-001/try"), "the app")).run?.state === "ready", 30_000)
    const used = await act("stop", ["db"])
    same([used.status, used.json.code, used.json.users], [409, "service_in_use", ["TDW-001"]], "an app is using it")
    same(code(["services", "restart", "db"]), "service_in_use", "a terminal says so too")
    same((await view()).services[0].users, ["TDW-001"], "the list says who uses it")
    // It is used and besides it keeps something that making it again deletes: knowing the first is not knowing the second.
    change((now) => { const one = now.containers[boxOf("cache").Id]; one.SizeRw = 3 * 1024 * 1024; one.Config.Labels["com.docker.compose.config-hash"] = "of the old file" }, docker)
    const both = await act("update", ["cache"]), had = boxOf("cache").Id
    same([both.status, both.json.code, both.json.users, both.json.loses], [409, "service_in_use", ["TDW-001"], [{ name: "cache", size: "3 MB" }]], "who uses it and what is lost, at once")
    const half = await act("update", ["cache"], { confirmed: true })
    same([half.status, half.json.code, half.json.loses, boxOf("cache").Id === had], [409, "service_loses_data", [{ name: "cache", size: "3 MB" }], true], "nobody has said that the data can go")
    same((await act("update", ["cache"], { losing: true })).json.code, "service_in_use", "nor, then, that the app can stay without it")
    const inTerminal = vstack(["services", "update", "cache"])
    assert(inTerminal.status !== 0 && inTerminal.stderr.includes("TDW-001") && inTerminal.stderr.includes("3 MB"), "a terminal says both too", inTerminal.stderr)
    await acts("update", ["cache"], { confirmed: true, losing: true })
    same(boxOf("cache").Id === had, false, "with both said, it is made again")
    ok("making again one in use that loses data asks for both things")
    const volumes = Object.keys(readDocker(docker).volumes)
    await acts("stop", [], { confirmed: true })
    same([await state("db"), await state("cache"), Object.keys(readDocker(docker).volumes), boxOf("db").Mounts[0].Name], ["stopped", "stopped", volumes, "tidewater_berths"], "stopping deletes nothing")
    assert(!/compose .*down|DELETE \/volumes/.test(readFileSync(log, "utf8")), "nothing was deleted", readFileSync(log, "utf8"))
    ok("one in use is stopped only when the person says so, and its volumes stay")

    // The phone.
    await acts("start", ["db"], {}, "phone")
    await acts("stop", ["db"], { confirmed: true }, "phone")
    same((await act("update", ["db"], { confirmed: true }, "phone")).json.code, "env_on_computer", "it is made again only on the computer")
    same([(await view("phone")).mayStart, (await view("phone")).mayAccept], [true, false], "what the phone may do")
    put(home, { "config.yaml": "serve:\n  autoStart: false\ntry:\n  fromPhone: false\n" })
    same((await act("start", ["db"], {}, "phone")).json.code, "not_from_phone", "when the settings say no")
    same((await view("phone")).mayStart, false, "and it says so")
    put(home, { "config.yaml": "serve:\n  autoStart: false\n" })
    ok("the phone starts and stops what is accepted, if the settings let it")

    // What is lost, one that fails, and a container of somebody else.
    put(shop, { "compose.yaml": composeText(ports, "  keeps:\n    image: keeps:1\n  broken:\n    image: broken:1\n    environment:\n      SALT: ${HARBOUR_SALT}\n      ROPE_KEY: ${ROPE_KEY:-another-rope-43}\n  quay:\n    build: quay\n"), "quay/Dockerfile": `FROM tides:7\nENV QUAY_LEVEL=high QUAY_TOKEN=${SALT}\nRUN MAIL_PASSWORD="${PASSWORD}" ./build\n` })
    const recipe = (await view()).change
    for (const text of ["ENV QUAY_LEVEL=high QUAY_TOKEN=", "RUN MAIL_PASSWORD="]) assert(recipe.lines.some((line) => line.text.startsWith(text)), `the recipe is read: ${text}`, recipe.lines)
    await good(accept(recipe.seen), "another file")
    const failed = await act("start", ["broken"])
    same(failed.json.code, "service_failed", "it says that it did not start")
    assert(failed.json.error.includes("cannot reach the harbour with") && !failed.text.includes(SALT), "with its last words and no value", failed.text)
    assert((await good(get(`${SERVICES}/log?project=TDW&name=broken&from=0`), "its log")).lines.length === 2, "its log")
    same(await state("broken"), "failed", "and the list too")
    await acts("start", ["keeps"])
    put(shop, { "compose.yaml": composeText(ports, "  keeps:\n    image: keeps:1\n    environment:\n      NETS: \"4\"\n") })
    const lost = await good(accept((await view()).change.seen), "a last one")
    same(lost.services.find((one) => one.name === "keeps").loses, "3 MB", "what it keeps outside its volumes")
    same((await act("update", ["keeps"])).json.code, "service_loses_data", "that is lost only when the person says so")
    same((await act("update", ["keeps"], { confirmed: true })).json.code, "service_loses_data", "and not when they answered another question")
    await acts("update", ["keeps"], { losing: true })
    await acts("start")
    byHand("POST", "/containers/create?name=tidewater-db-9", { Image: "tides:7", Labels: { "com.docker.compose.project": "tidewater", "com.docker.compose.service": "db", "com.docker.compose.project.working_dir": "C:\\another\\harbour" } })
    same((await act("stop", ["db"], { confirmed: true })).json.code, "services_elsewhere", "another folder has the same name")
    same((await view()).services.map((one) => one.state), ["unknown", "unknown", "unknown"], "and nothing is said of them")
    byHand("DELETE", "/containers/tidewater-db-9")
    ok("it says what is lost, why one did not start and that another folder has the same name")

    // Docker off.
    put(docker, { off: "" })
    const asleep = await view()
    same([asleep.docker, asleep.accepted, asleep.services.map((one) => [one.name, one.state, one.address])], ["off", true, [["db", "unknown", `127.0.0.1:${ports.db}`], ["cache", "unknown", `127.0.0.1:${ports.cache}`], ["keeps", "unknown", null]]], "Docker off")
    same([(await act("start")).json.code, code(["services", "start"])], ["docker_off", "docker_off"], "nothing starts then")
    assert(existsSync(join(docker, "off")), "looking turned nothing on")
    await good(post("/api/environments/docker/start", {}), "Start Docker")
    await until("Docker", async () => (await view()).docker === "running", 5000)
    ok("with Docker off they are listed, and Start Docker turns it on")

    noSecrets(own)
    ok("no value is in an answer, an error, a log or the line of an order")
  } finally { await own.close() }
}

/** An agent proposes the file, and Docker is inside WSL. */
async function withWsl(ok) {
  const own = await setUp("wsl"), ports = { db: await freePort(), cache: await freePort() }
  const { shop, docker, log, view, act, acts, accept, vstack, good, get, post, byHand, boxOf, SERVICES } = own
  const propose = (settings) => vstack(["try", "setup", "--propose", "-", "--json"], { agent: true, input: JSON.stringify({ try: settings }) })
  const proposed = async () => (await good(get("/api/environments/app?project=TDW"), "how it starts")).proposal
  try {
    put(shop, { ".env": values(ports) })
    await own.serve()
    same([(await view()).file, (await view()).found], [null, null], "a project without services")
    const text = composeText(ports), services = { compose: "compose.yaml", needs: ["db", "cache"], composeFile: text }
    const told = propose({ services: { ...services, composeFile: text.replace("${DB_PASSWORD}", PASSWORD) } })
    assert(told.status !== 0, "a password written in it is refused", told.stdout)
    own.said.splice(0, own.said.length, ...own.said.filter((one) => one !== told.stdout && one !== told.stderr))
    assert(!`${told.stdout}${told.stderr}`.includes(PASSWORD), "without repeating it")
    same(propose({ services, database: { variable: "DATABASE_URL", migrate: "node app.mjs" } }).status, 0, "an agent proposes a file")
    assert(!existsSync(join(shop, "compose.yaml")), "nothing is written yet")
    put(docker, { off: "" })
    const blind = await proposed()
    assert(!blind.seen.includes(".") && blind.compose.images === "Not known yet" && blind.compose.lines.includes("    image: harbourdb:1"), "with Docker off only its text is known, and accepting it does not accept what it does", blind)
    rmSync(join(docker, "off"))
    const waiting = await proposed()
    same([waiting.compose.file, waiting.compose.there, waiting.compose.needs, waiting.compose.images], ["compose.yaml", false, "db, cache", "harbourdb:1, tides:7"], "what it does")
    const foreseen = await good(get("/api/environments/app?project=TDW"), "how it starts")
    same([foreseen.known, foreseen.service, foreseen.image], [true, "db", "harbourdb:1"], "what the database would be, before it is there")
    assert(waiting.compose.lines.includes("    image: harbourdb:1") && /\./.test(waiting.seen), "its text, and the mark of what was read", waiting)
    same((await post("/api/environments/proposal/accept?project=TDW", { seen: `${waiting.seen.split(".")[0]}.0` })).json.code, "proposal_changed", "of what was read and nothing else")
    await good(post("/api/environments/proposal/accept?project=TDW", { seen: waiting.seen }), "the person accepts it")
    same(readFileSync(join(shop, "compose.yaml"), "utf8"), text, "and it is written")
    const after = await view()
    same([after.docker, after.accepted, after.file, after.found, after.services.map((one) => one.state)], ["running", true, "compose.yaml", null, ["stopped", "stopped"]], "accepted with the proposal")
    const clash = propose({ services: { ...services, composeFile: `${text}# more\n` } })
    assert(clash.status !== 0 && clash.stderr.includes("does not write over it"), "never over another one", clash.stderr)
    ok("an agent proposes a Compose file, and it is written and used once the person has read it")
    const on = await acts("start")
    same(on.services.map((one) => one.state), ["running", "running"], "they run inside WSL")
    same(boxOf("db").Config.Labels["com.docker.compose.project.working_dir"].slice(0, 5), "/mnt/", "as Docker calls the folder there")
    put(docker, { off: "", distros: "Harbour off\nQuay off" })
    const asleep = await view()
    same([asleep.docker, asleep.services.map((one) => one.state)], ["off", ["unknown", "unknown"]], "the distribution is off")
    same(readFileSync(join(docker, "distros"), "utf8"), "Harbour off\nQuay off", "and looking does not turn it on")
    await good(post("/api/environments/docker/start", {}), "Start Docker")
    await until("Docker", async () => (await view()).docker === "running", 5000)
    same(readFileSync(join(docker, "distros"), "utf8"), "Harbour on\nQuay off", "only the one with Docker")
    ok("inside WSL they are the same, and Start Docker turns on that distribution")
    // The shared database is in a container that no Compose file has.
    const loose = await freePort()
    byHand("POST", "/containers/create?name=old-harbour", { Image: "harbourdb:1", Env: [`DB_PASSWORD=${PASSWORD}`], HostConfig: { PortBindings: { "5432/tcp": [{ HostIp: "127.0.0.1", HostPort: String(loose) }] } } })
    byHand("POST", "/containers/create?name=somebody-else", { Image: "tides:7" })
    byHand("POST", "/containers/old-harbour/start")
    put(shop, { ".env": values({ db: loose }) })

    const listed = await view()
    same(listed.services.map((one) => [one.name, one.state]), [["db", "running"], ["cache", "running"], ["old-harbour", "running"]], "it is in the list, and nothing of anybody else")
    same(listed.services.map((one) => one.loose), [false, false, true], "and it says which one is not of the file")
    await acts("stop", ["db", "old-harbour"])
    same((await view()).services.map((one) => one.state), ["stopped", "running", "stopped"], "one that is not of the file stops with the others")
    await acts("start", ["old-harbour"])
    await acts("stop", ["old-harbour"])
    same((await act("update", ["old-harbour"])).json.code, "unknown_service", "nobody knows how to make it again")
    ok("a shared database that was started without Compose is in the list, and no other container")
    put(shop, { "compose.yaml": `${text}# by hand\n` })
    const changed = await view()
    await good(accept(changed.change.seen), "one more comment")
    noSecrets(own)
    assert(!/up .*--build|down/.test(readFileSync(log, "utf8")) && (await good(get(`${SERVICES}?project=TDW`), "the services")).accepted, "the end")
  } finally { await own.close() }
}

/** What the person does on the page, in a window and in a narrow one. */
async function withPage(ok) {
  const own = await setUp("windows"), ports = { db: await freePort(), cache: await freePort() }, shots = option("--shots")
  const { shop, docker, view, acts, boxOf, state } = own
  const chrome = await launch("chrome"), pages = []
  if (!chrome) throw Error("this check needs Chrome")
  const open = async (options) => {
    const page = await chrome.open(`http://localhost:${own.port}/?project=TDW&view=environments&tab=services`, { ...options, before: helpers })
    pages.push(page)
    return page
  }
  try {
    put(shop, { "compose.yaml": composeText(ports), ".env": values(ports) })
    await own.serve()
    const page = await open({ width: 1440, height: 900 }), narrow = await open({ width: 390, height: 844, scale: 2, touch: true })
    const shows = (words, ms = 9000) => until(`"${words}" to show`, () => seen(page, words), ms)
    const gone = (name) => until(`"${name}" to go`, async () => !(await control(page, name)), 9000)
    const picture = async (name) => { if (shots) for (const [size, one] of [["desk", page], ["narrow", narrow]]) await one.shot(join(shots, `services-${size}-${name}.png`)) }

    await shows("No services yet")
    await until("the narrow page", () => seen(narrow, "No services yet"), 9000)
    assert(await seen(page, "harbourdb:1, tides:7") && !(await control(page, "Copy the request")), "it is read there, and no agent is asked for one")
    await picture("found")
    await hit(page, "Accept compose.yaml")
    await hit(page, "Start all the services", 9000)
    await until("both to run", async () => (await state("db")) === "running" && (await state("cache")) === "running", 15_000)
    await until("the button to stop them", () => control(page, "Stop all the services"), 9000)
    await picture("running")
    ok("a file that the project has is read and accepted on the page, and its services start")

    await hit(page, "Logs of db")
    await shows("ready for connections")
    await picture("log")
    await hit(page, "Back to the services")
    await hit(page, "Stop cache", 9000)
    await until("cache to stop", async () => (await state("cache")) === "stopped", 9000)
    await hit(page, "Start cache", 9000)
    await until("cache to run", async () => (await state("cache")) === "running", 9000)
    ok("its log is followed, and a service that nobody uses stops at once")

    // An app starts between what the page knows and what the person orders.
    own.git(shop, "worktree", "add", "-q", "-b", "feat/map", own.tree)
    own.told(["task", "add", "--title", "Harbour map", "--goal", "It says which berths are free.", "--acceptance", "Berths are easy to press", "--authorization", "{}"])
    own.told(["attempt", "start", "TDW-001", "--kind", "implementation", "--mechanism", "direct", "--provider", "codex", "--model", "some", "--override", "--reason", "a check"])
    own.told(["attempt", "update", "TDW-001-A1", "--worktree", own.tree, "--branch", "feat/map"])
    const trial = await own.good(own.get("/api/tasks/TDW-001/try"), "the app")
    await own.good(own.post("/api/tasks/TDW-001/try/start", { accept: trial.app.fingerprint }), "a start of the app")
    await until("the app", async () => (await own.good(own.get("/api/tasks/TDW-001/try"), "the app")).run?.state === "ready", 30_000)
    await hit(page, "Stop db", 9000)
    await shows("Stop db?")
    await shows("TDW-001 is running and uses it.")
    await picture("stop")
    await hit(page, "Cancel")
    same(await state("db"), "running", "cancelled")
    await hit(page, "Stop db", 9000)
    await hit(page, "Stop it", 9000)
    await until("db to stop", async () => (await state("db")) === "stopped", 9000)
    await acts("start", ["db"])
    ok("one in use is stopped only after its question")

    put(shop, { "compose.yaml": composeText(ports).replace("tides:7", "tides:8") })
    await shows("compose.yaml changed")
    await picture("changed")
    await hit(page, "Accept the new compose.yaml")
    await hit(page, "Update cache", 9000)
    await hit(page, "Update it", 9000)
    await until("cache to be made again", () => boxOf("cache")?.Config.Image === "tides:8", 9000)
    await gone("Update cache")
    ok("a changed file is read against the one before, and Update makes the service again")

    put(docker, { off: "" })
    await shows("Docker is not running")
    await picture("off")
    await hit(page, "Start Docker")
    await until("Docker", async () => (await view()).docker === "running", 5000)
    await gone("Start Docker")
    await until("the services again", () => control(page, "Stop db"), 9000)
    ok("Start Docker turns it on, and the page notices")
    same([page.errors, narrow.errors], [[], []], "errors of the page")
    noSecrets(own)
  } catch (error) {
    if (shots) for (const one of pages) await one.shot(join(shots, `services-fail-${pages.indexOf(one)}.png`)).catch(() => {})
    throw error
  } finally {
    await chrome.close()
    await own.close()
  }
}

/** The Docker of this computer, only with what this makes: nothing else is looked into, stopped or deleted. */
async function withDocker(ok) {
  const own = await setUp("real"), mail = await freePort(), name = `${LABEL}-${process.pid}`
  const { shop, view, act, acts, accept, vstack, good, get, SERVICES } = own
  const image = "public.ecr.aws/supabase/mailpit:v1.30.2"
  const file = (more = "") => `name: ${name}
services:
  mail:
    image: ${image}
    environment:
      MP_UI_AUTH: "keeper:\${MAIL_PASSWORD}"
      MP_DATABASE: /data/mail.db${more}
    ports: ["127.0.0.1:${mail}:8025"]
    volumes: ["letters:/data"]
    labels: { ${LABEL}: "yes" }
    pull_policy: never
volumes:
  letters: { labels: { ${LABEL}: "yes" } }
networks:
  default: { labels: { ${LABEL}: "yes" } }
`
  const answers = () => new Promise((done) => request({ host: "127.0.0.1", port: mail, path: "/", timeout: 2000 }, (response) => { response.resume(); done(response.statusCode) }).on("error", () => done(0)).end())
  let place = null
  try {
    put(shop, { "compose.yaml": file(), ".env": `MAIL_PASSWORD=${PASSWORD}\n` })
    await own.serve()
    const first = await view()
    same([first.docker, first.found?.card.images], ["running", image], "the real Docker reads it")
    place = JSON.parse(readFileSync(join(own.home, "environments/docker.json"), "utf8")).place
    same((await act("start")).json.code, "compose_not_accepted", "nothing starts yet")
    await good(accept(first.found.seen), "accepted")
    const on = await acts("start")
    same([on.services.map((one) => [one.name, one.state, one.older, one.address])], [[["mail", "running", false, `127.0.0.1:${mail}`]]], "it runs")
    assert(/^\d+ MB$/.test(on.services[0].memory), "its memory", on.services[0])
    await until("the mailbox to answer", async () => (await answers()) === 401, 15_000)
    const log = await good(get(`${SERVICES}/log?project=TDW&name=mail&from=0`), "its log")
    assert(log.lines.length > 0, "its log", log)
    same((await good(get(`${SERVICES}/log?project=TDW&name=mail&from=${log.next}`), "the rest")).lines, [], "it goes on from there")
    await acts("restart", ["mail"])
    put(shop, { "compose.yaml": file("\n      MP_MAX_MESSAGES: \"50\"") })
    same((await act("restart", ["mail"])).json.code, "compose_changed", "a new file")
    const next = await good(accept((await view()).change.seen), "accepted again")
    same(next.services[0].older, true, "it is of the old one")
    same((await acts("update", ["mail"])).services[0].older, false, "Update makes it again")
    await acts("stop", ["mail"])
    same([(await view()).services[0].state, await answers()], ["stopped", 0], "it stops")
    same(vstack(["services", "start", "mail"], { agent: true }).status, 0, "an agent starts it")
    noSecrets(own)
    ok("with the Docker of this computer it is accepted, started, read, changed, made again and stopped")
  } finally {
    if (place) {
      const docker = (...args) => spawnSync(place.program, place.distro ? ["-d", place.distro, "--exec", "docker", ...args] : args, { encoding: "utf8" })
      docker("rm", "-f", "-v", `${name}-mail-1`)
      docker("volume", "rm", `${name}_letters`)
      docker("network", "rm", `${name}_default`)
      const left = ["ps -aq", "volume ls -q", "network ls -q"].map((what) => docker(...what.split(" "), "--filter", `label=${LABEL}`).stdout.trim()).filter(Boolean)
      if (left.length) console.log(`left in Docker with the label ${LABEL}: ${left.join(" ")}`)
    }
    await own.close()
  }
}

const walks = process.argv.includes("--docker") ? [["Docker of this computer", withDocker]] : [["Docker", withWindows], ["Docker in WSL", withWsl], ["the page", withPage]]
for (const [name, walk] of walks) {
  if (option("--only") && !name.endsWith(option("--only"))) continue
  try { await walk((what) => console.log(`ok   ${name}: ${what}`)) } catch (error) {
    console.log(`FAIL ${name}: ${error.stack.split("\n").slice(0, 6).join("\n")}`)
    process.exitCode = 1
  }
}
